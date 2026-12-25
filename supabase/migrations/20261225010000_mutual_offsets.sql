-- One row per matched portion, no synthetic cash receipts.
create table public.settlement_offsets (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null,
 a_id uuid not null,
 b_id uuid not null,
 amount numeric(18,2) not null check(amount>0),
 effective_date date not null,
 created_at timestamptz not null default now(),
 foreign key(workspace_id,a_id) references public.ledger_splits(workspace_id,id) on delete restrict,
 foreign key(workspace_id,b_id) references public.ledger_splits(workspace_id,id) on delete restrict,
 check(a_id<>b_id), unique(workspace_id,a_id,b_id)
);
create index offsets_b on public.settlement_offsets(workspace_id,b_id);
alter table public.settlement_offsets enable row level security;
revoke all on public.settlement_offsets from public,anon,authenticated;
grant select on public.settlement_offsets to authenticated;
create policy offsets_read on public.settlement_offsets for select to authenticated
 using(workspace_id in (select workspace_id from public.user_workspaces where user_id=(select auth.uid())));

create function private.offset_used(w uuid,s uuid) returns numeric
language sql stable security invoker set search_path=pg_catalog,public as $$
 select coalesce(sum(amount),0) from public.settlement_offsets where workspace_id=w and (a_id=s or b_id=s)
$$;
revoke all on function private.offset_used(uuid,uuid) from public,anon;
grant execute on function private.offset_used(uuid,uuid) to authenticated;

-- Keep the existing request keys, validation, and locking on both cash paths.
do $patch$
declare f text;
begin
 f:=pg_get_functiondef('private.allocate_prepaid(uuid,uuid,uuid,uuid[],numeric)'::regprocedure);
 if strpos(f,'s.amount-coalesce(sum(amount),0)')=0 then raise exception 'unexpected prepaid definition'; end if;
 execute replace(f,'s.amount-coalesce(sum(amount),0)','s.amount-private.offset_used(w,s.id)-coalesce(sum(amount),0)');
 f:=pg_get_functiondef('public.create_settlement_atomic(uuid,date,date,uuid,uuid,numeric,text,uuid,text)'::regprocedure);
 if strpos(f,'ls.amount - coalesce((')=0 then raise exception 'unexpected settlement definition'; end if;
 execute replace(f,'ls.amount - coalesce((', 'ls.amount - private.offset_used(p_workspace_id,ls.id) - coalesce((');
end $patch$;

create function private.match_offsets(w uuid,x uuid,y uuid) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
declare d uuid:=least(x,y); c uuid:=greatest(x,y);
begin
 if x=y or x is null or y is null then return; end if;
 perform pg_advisory_xact_lock(hashtextextended(w::text||':'||d::text||':'||c::text,0));
 perform pg_advisory_xact_lock(hashtextextended(w::text||':'||c::text||':'||d::text,0));
 -- Only open balances participate. Overlapping cumulative intervals give FIFO portions.
 with open_lines as (
  select s.id,e.entry_date dt,s.payer_id payer,
   s.amount-private.offset_used(w,s.id)-coalesce((select sum(i.amount) from public.settlement_items i
    join public.settlements h on h.workspace_id=i.workspace_id and h.id=i.settlement_id
    where i.workspace_id=w and i.split_id=s.id and coalesce(h.note,'') not like '[DRAFT]%'),0) bal
  from public.ledger_splits s join public.ledger_entries e on e.workspace_id=w and e.id=s.entry_id
  where s.workspace_id=w and e.type='expense' and e.entry_date between date '2000-01-01' and (now() at time zone 'Asia/Taipei')::date
  and ((s.payer_id=d and e.payer_id=c) or (s.payer_id=c and e.payer_id=d))
 ), spans as (
  select *,sum(bal) over(partition by payer order by dt,id) hi from open_lines where bal>0
 )
 insert into public.settlement_offsets(workspace_id,a_id,b_id,amount,effective_date)
 select w,a.id,b.id,least(a.hi,b.hi)-greatest(a.hi-a.bal,b.hi-b.bal),greatest(a.dt,b.dt)
 from spans a join spans b on a.payer=d and b.payer=c and a.hi>b.hi-b.bal and b.hi>a.hi-a.bal;
end $$;
revoke all on function private.match_offsets(uuid,uuid,uuid) from public,anon,authenticated;

-- Lock both directions before the prepaid trigger. Apply prepaid first and match the rest.
create function private.offset_new_splits() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
declare p record;
begin
 for p in select distinct l.workspace_id w,least(l.payer_id,e.payer_id) d,greatest(l.payer_id,e.payer_id) c
  from inserted_rows l join public.ledger_entries e on e.workspace_id=l.workspace_id and e.id=l.entry_id
  where e.type='expense' and l.payer_id<>e.payer_id order by 1,2,3
 loop
  if tg_name='acquire_offset_locks' then
   perform pg_advisory_xact_lock(hashtextextended(p.w::text||':'||p.d::text||':'||p.c::text,0));
   perform pg_advisory_xact_lock(hashtextextended(p.w::text||':'||p.c::text||':'||p.d::text,0));
  else
   perform private.match_offsets(p.w,p.d,p.c);
  end if;
 end loop;
 return null;
end $$;
revoke all on function private.offset_new_splits() from public,anon,authenticated;
create trigger acquire_offset_locks after insert on public.ledger_splits referencing new table as inserted_rows
 for each statement execute function private.offset_new_splits();
create trigger match_offsets after insert on public.ledger_splits referencing new table as inserted_rows
 for each statement execute function private.offset_new_splits();
create function private.guard_offset() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
declare s public.ledger_splits%rowtype; used numeric;
begin
 if tg_table_name='settlement_items' then
  select * into strict s from public.ledger_splits where workspace_id=new.workspace_id and id=new.split_id for update;
  used:=private.offset_used(s.workspace_id,s.id);
  if used>0 and new.amount+used+coalesce((select sum(amount) from public.settlement_items
    where workspace_id=s.workspace_id and split_id=s.id and id<>new.id),0)>s.amount then
    raise exception 'split already offset';
  end if;
 elsif tg_table_name='ledger_splits' then
  if private.offset_used(old.workspace_id,old.id)>0 then raise exception 'split already offset'; end if;
 elsif exists(select 1 from public.ledger_splits l where l.workspace_id=old.workspace_id and l.entry_id=old.id
  and private.offset_used(l.workspace_id,l.id)>0) then raise exception 'entry already offset';
 end if;
 return new;
end $$;
revoke all on function private.guard_offset() from public,anon,authenticated;
create trigger guard_offset_payment before insert or update on public.settlement_items for each row execute function private.guard_offset();
create trigger guard_offset_split before update on public.ledger_splits for each row
 when (old.amount is distinct from new.amount or old.entry_id is distinct from new.entry_id or old.payer_id is distinct from new.payer_id)
 execute function private.guard_offset();
create trigger guard_offset_entry before update on public.ledger_entries for each row
 when (old.entry_date is distinct from new.entry_date or old.payer_id is distinct from new.payer_id or old.type is distinct from new.type or old.amount is distinct from new.amount)
 execute function private.guard_offset();

create function public.export_family_backup_v5(p_workspace_id uuid) returns jsonb
 language sql stable security invoker set search_path=pg_catalog,public as $$
 select public.export_family_backup_v4(p_workspace_id) || jsonb_build_object('settlement_offsets',
 (select coalesce(jsonb_agg(to_jsonb(o) order by o.id),'[]'::jsonb) from public.settlement_offsets o where o.workspace_id=p_workspace_id))
$$;
revoke all on function public.export_family_backup_v5(uuid) from public,anon;
grant execute on function public.export_family_backup_v5(uuid) to authenticated;
