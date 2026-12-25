-- Reconcile only the affected household. Never generate a second cash receipt.
alter table public.settlement_items add column route_step integer not null default 0 check (route_step>=0);

create or replace function private.match_offsets(w uuid,x uuid,y uuid) returns void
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
 from spans a join spans b on a.payer=d and b.payer=c and a.hi>b.hi-b.bal and b.hi>a.hi-a.bal
 on conflict(workspace_id,a_id,b_id) do update
 set amount=public.settlement_offsets.amount+excluded.amount;
end $$;

create function private.refresh_pairs(w uuid) returns void language plpgsql security definer
set search_path=pg_catalog,public as $$
declare p record;
begin
 perform private.assert_workspace_member(w);
 for p in select distinct least(l.payer_id,e.payer_id) a,greatest(l.payer_id,e.payer_id) b
 from public.ledger_splits l join public.ledger_entries e on e.workspace_id=w and e.id=l.entry_id
 where l.workspace_id=w and l.payer_id<>e.payer_id and e.type='expense' order by 1,2 loop
  perform private.match_offsets(w,p.a,p.b);
 end loop;
end $$;
revoke all on function private.refresh_pairs(uuid) from public,anon;
grant execute on function private.refresh_pairs(uuid) to authenticated;

create function private.detach_entry(w uuid,entry uuid) returns void language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
 perform private.assert_workspace_member(w);
 perform 1 from public.ledger_entries where workspace_id=w and id=entry for update;
 perform 1 from public.ledger_splits where workspace_id=w and entry_id=entry order by id for update;
 delete from public.settlement_offsets o using public.ledger_splits l
 where o.workspace_id=w and l.workspace_id=w and l.entry_id=entry and l.id in(o.a_id,o.b_id);
end $$;
revoke all on function private.detach_entry(uuid,uuid) from public,anon;
grant execute on function private.detach_entry(uuid,uuid) to authenticated;

-- Only the RPC may return a credit allocation to the original receipt.
create or replace function private.guard_credit_item() returns trigger
language plpgsql security invoker set search_path=pg_catalog,public as $$
begin
 if old.from_credit and exists(select 1 from public.settlements where id=old.settlement_id and workspace_id=old.workspace_id)
 and current_setting('familytool.release_item',true) is distinct from old.id::text then
  raise exception 'reverse the receipt instead of a credit allocation';
 end if;
 return old;
end $$;

create or replace function public.update_ledger_entry_atomic(
  p_workspace_id uuid,
  p_entry_id uuid,
  p_entry_date date,
  p_type text,
  p_amount numeric,
  p_category_id uuid,
  p_pay_method text,
  p_merchant text,
  p_note text,
  p_payer_id uuid,
  p_splits jsonb
)
returns void
language plpgsql
security invoker
set search_path = pg_catalog, public, private
as $$
declare
  v_locked_id uuid;
  v_split_total numeric;
begin
  perform private.assert_workspace_member(p_workspace_id);

  select id into v_locked_id
  from public.ledger_entries
  where id = p_entry_id and workspace_id = p_workspace_id
  for update;

  if v_locked_id is null then
    raise exception 'ledger entry not found';
  end if;

  if exists (
    select 1
    from public.ledger_splits ls
    join public.settlement_items si
      on si.workspace_id = ls.workspace_id and si.split_id = ls.id
    where ls.workspace_id = p_workspace_id and ls.entry_id = p_entry_id
  ) then
    raise exception 'settled ledger entry cannot be edited';
  end if;

  if p_entry_date is null or p_type not in ('expense', 'income') or p_amount <= 0 then
    raise exception 'invalid ledger entry';
  end if;

  if p_category_id is not null and not exists (
    select 1 from public.ledger_categories
    where id = p_category_id and workspace_id = p_workspace_id
  ) then
    raise exception 'category does not belong to workspace';
  end if;

  if p_payer_id is not null and not exists (
    select 1 from public.payers
    where id = p_payer_id and workspace_id = p_workspace_id
  ) then
    raise exception 'payer does not belong to workspace';
  end if;

  select coalesce(sum(x.amount), 0)
    into v_split_total
  from jsonb_to_recordset(coalesce(p_splits, '[]'::jsonb))
    as x(payer_id uuid, amount numeric);

  if v_split_total > 0 and (
    p_type <> 'expense' or p_payer_id is null or v_split_total > p_amount
  ) then
    raise exception 'invalid split allocation';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(coalesce(p_splits, '[]'::jsonb))
      as x(payer_id uuid, amount numeric)
    where x.payer_id is null
      or x.payer_id = p_payer_id
      or x.amount <= 0
      or not exists (
        select 1 from public.payers p
        where p.id = x.payer_id and p.workspace_id = p_workspace_id
      )
  ) then
    raise exception 'invalid split participant';
  end if;

  perform private.detach_entry(p_workspace_id,p_entry_id);
  update public.ledger_entries
  set entry_date = p_entry_date,
      type = p_type,
      amount = p_amount,
      category_id = p_category_id,
      pay_method = p_pay_method,
      merchant = p_merchant,
      note = p_note,
      payer_id = p_payer_id
  where id = p_entry_id and workspace_id = p_workspace_id;

  delete from public.ledger_splits
  where workspace_id = p_workspace_id and entry_id = p_entry_id;

  insert into public.ledger_splits (workspace_id, entry_id, payer_id, amount)
  select p_workspace_id, p_entry_id, x.payer_id, x.amount
  from jsonb_to_recordset(coalesce(p_splits, '[]'::jsonb))
    as x(payer_id uuid, amount numeric);
  perform private.refresh_pairs(p_workspace_id);
end;
$$;

create or replace function public.delete_ledger_entry_atomic(
  p_workspace_id uuid,
  p_entry_id uuid
)
returns void
language plpgsql
security invoker
set search_path = pg_catalog, public, private
as $$
begin
  perform private.assert_workspace_member(p_workspace_id);

  if exists (
    select 1
    from public.ledger_splits ls
    join public.settlement_items si
      on si.workspace_id = ls.workspace_id and si.split_id = ls.id
    where ls.workspace_id = p_workspace_id and ls.entry_id = p_entry_id
  ) then
    raise exception 'settled ledger entry cannot be deleted';
  end if;

  perform private.detach_entry(p_workspace_id,p_entry_id);
  delete from public.ledger_entries
  where workspace_id = p_workspace_id and id = p_entry_id;

  if not found then
    raise exception 'ledger entry not found';
  end if;
  perform private.refresh_pairs(p_workspace_id);
end;
$$;

-- A settled entry's financial fields and split allocation stay immutable, but
-- descriptive fields do not affect settlement totals and may be corrected.
create or replace function public.update_ledger_entry_with_details(
  p_workspace_id uuid, p_entry_id uuid, p_entry_date date, p_type text, p_amount numeric,
  p_category_id uuid, p_pay_method text, p_merchant text, p_note text,
  p_payer_id uuid, p_splits jsonb, p_consumption_content text
) returns void language plpgsql security invoker
set search_path = pg_catalog, public, private as $$
declare
  v_entry public.ledger_entries%rowtype;
  v_is_settled boolean;
  v_existing_splits jsonb;
  v_requested_splits jsonb;
begin
  perform private.assert_workspace_member(p_workspace_id);

  if char_length(p_consumption_content) > 1000 then
    raise exception 'consumption content too long';
  end if;

  if coalesce(jsonb_typeof(p_splits), 'array') <> 'array' then
    raise exception 'splits must be an array';
  end if;

  select * into v_entry
  from public.ledger_entries
  where id = p_entry_id and workspace_id = p_workspace_id
  for update;

  if v_entry.id is null then
    raise exception 'ledger entry not found';
  end if;

  select exists (
    select 1
    from public.ledger_splits ls
    join public.settlement_items si
      on si.workspace_id = ls.workspace_id and si.split_id = ls.id
    where ls.workspace_id = p_workspace_id and ls.entry_id = p_entry_id
  ) into v_is_settled;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('payer_id', ls.payer_id, 'amount', ls.amount)
      order by ls.payer_id, ls.amount
    ),
    '[]'::jsonb
  ) into v_existing_splits
  from public.ledger_splits ls
  where ls.workspace_id = p_workspace_id and ls.entry_id = p_entry_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('payer_id', x.payer_id, 'amount', x.amount)
      order by x.payer_id, x.amount
    ),
    '[]'::jsonb
  ) into v_requested_splits
  from jsonb_to_recordset(coalesce(p_splits, '[]'::jsonb))
    as x(payer_id uuid, amount numeric);

  if p_entry_date is distinct from v_entry.entry_date
     or p_type is distinct from v_entry.type
     or p_amount is distinct from v_entry.amount
     or p_category_id is distinct from v_entry.category_id
     or p_pay_method is distinct from v_entry.pay_method
     or p_payer_id is distinct from v_entry.payer_id
     or v_requested_splits is distinct from v_existing_splits then
    if not v_is_settled then
      perform public.update_ledger_entry_atomic(
        p_workspace_id, p_entry_id, p_entry_date, p_type, p_amount,
        p_category_id, p_pay_method, p_merchant, p_note, p_payer_id, p_splits
      );
      update public.ledger_entries
      set consumption_content = nullif(btrim(p_consumption_content), '')
      where id = p_entry_id and workspace_id = p_workspace_id;
      return;
    end if;
    raise exception 'settled ledger entry financial fields cannot be edited';
  end if;

  update public.ledger_entries
  set merchant = p_merchant,
      note = p_note,
      consumption_content = nullif(btrim(p_consumption_content), '')
  where id = p_entry_id and workspace_id = p_workspace_id;
end;
$$;

notify pgrst, 'reload schema';

create or replace function public.undo_settlement_item_atomic(
  p_workspace_id uuid,
  p_item_id uuid
)
returns uuid
language plpgsql
security invoker
set search_path = pg_catalog, public, private
as $$
declare
  v_item public.settlement_items%rowtype;
  v_header public.settlements%rowtype;
  v_next_amount numeric;
begin
  perform private.assert_workspace_member(p_workspace_id);

  select * into v_item
  from public.settlement_items
  where id = p_item_id and workspace_id = p_workspace_id
  for update;
  if v_item.id is null then
    raise exception 'settlement item not found';
  end if;

  select * into v_header
  from public.settlements
  where id = v_item.settlement_id and workspace_id = p_workspace_id
  for update;

  if v_item.route_step>0 then raise exception 'routed repayment'; end if;
  if v_item.from_credit then
    perform set_config('familytool.release_item',v_item.id::text,true);
    delete from public.settlement_items where workspace_id=p_workspace_id and id=v_item.id;
    perform set_config('familytool.release_item','',true);
    update public.settlements set carries_credit=true where id=v_header.id and workspace_id=p_workspace_id;
    perform private.refresh_pairs(p_workspace_id);
    return v_header.id;
  end if;
  delete from public.settlement_items
  where id = v_item.id and workspace_id = p_workspace_id;

  v_next_amount := round(v_header.amount - v_item.amount, 2);
  if v_next_amount <= 0 then
    delete from public.settlements
    where id = v_header.id and workspace_id = p_workspace_id;
  else
    update public.settlements
    set amount = v_next_amount
    where id = v_header.id and workspace_id = p_workspace_id;
  end if;

  perform private.refresh_pairs(p_workspace_id);
  return v_header.id;
end;
$$;

create or replace function public.delete_settlement_atomic(
  p_workspace_id uuid,
  p_settlement_id uuid
)
returns void
language plpgsql
security invoker
set search_path = pg_catalog, public, private
as $$
begin
  perform private.assert_workspace_member(p_workspace_id);

  delete from public.settlements
  where id = p_settlement_id and workspace_id = p_workspace_id;
  if not found then
    raise exception 'settlement not found';
  end if;
  perform private.refresh_pairs(p_workspace_id);
end;
$$;

create or replace function private.allocate_prepaid(w uuid,d uuid,c uuid,new_ids uuid[],budget numeric)
returns void language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  h record;
  s record;
  available numeric;
  take_amount numeric;
begin
  if budget<=0 or d=c then return; end if;
  -- Same lock as create_settlement_atomic. Acquire before reading either balance.
  perform pg_advisory_xact_lock(hashtextextended(w::text||':'||d::text||':'||c::text,0));
  for h in select id,amount from public.settlements
    where workspace_id=w and debtor_id=d and creditor_id=c and carries_credit
      and coalesce(note,'') not like '[DRAFT]%' and settled_date <= (now() at time zone 'Asia/Taipei')::date
    order by settled_date,created_at,id for update
  loop
    select h.amount-coalesce(sum(amount),0) into available from public.settlement_items
      where workspace_id=w and settlement_id=h.id and route_step<=1;
    if available<=0 then continue; end if;
    for s in select l.id,l.amount from public.ledger_splits l
      join public.ledger_entries e on e.id=l.entry_id and e.workspace_id=l.workspace_id
      where l.workspace_id=w and l.payer_id=d and e.payer_id=c and e.type='expense'
        and e.entry_date between date '2000-01-01' and (now() at time zone 'Asia/Taipei')::date
        and (new_ids is null or l.id=any(new_ids))
      order by e.entry_date,l.id for update of l
    loop
      select least(available,budget,s.amount-private.offset_used(w,s.id)-coalesce(sum(amount),0)) into take_amount
        from public.settlement_items where workspace_id=w and split_id=s.id;
      if take_amount>0 then
        insert into public.settlement_items(workspace_id,settlement_id,split_id,amount,from_credit)
        values(w,h.id,s.id,take_amount,true);
        available:=available-take_amount;
        budget:=budget-take_amount;
      end if;
      if budget<=0 then return; end if;
      exit when available<=0;
    end loop;
  end loop;
end;
$$;

-- Funds used on a path are counted once on its first leg.
create or replace function public.receive_prepaid(p_workspace_id uuid,p_debtor_id uuid,p_creditor_id uuid,p_amount numeric,p_request_key text)
returns uuid language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
 w uuid:=p_workspace_id; d uuid:=p_debtor_id; c uuid:=p_creditor_id;
 today date:=(now() at time zone 'Asia/Taipei')::date;
 existing public.settlements%rowtype; receipt uuid; path uuid[]; capacity numeric;
 remaining numeric:=p_amount; step int; leg numeric; item record; part numeric; hop int;
begin
 perform private.assert_workspace_member(w);
 if p_amount is null or p_amount<=0 or p_amount>999999999 or round(p_amount,2)<>p_amount or d=c
  or coalesce(length(p_request_key),0)<16 or (select count(*) from public.payers where workspace_id=w and id in(d,c))<>2
 then raise exception 'invalid prepayment'; end if;
 perform pg_advisory_xact_lock(hashtextextended(w::text||':receipts',0));
 select * into existing from public.settlements where workspace_id=w and request_key=p_request_key;
 if found then
  if existing.debtor_id<>d or existing.creditor_id<>c or existing.amount<>p_amount or not existing.carries_credit then raise exception 'request mismatch'; end if;
  return existing.id;
 end if;
 perform 1 from public.ledger_splits where workspace_id=w order by id for update;
 insert into public.settlements(workspace_id,debtor_id,creditor_id,amount,from_date,to_date,settled_date,note,from_payer_id,to_payer_id,request_key,carries_credit)
 values(w,d,c,p_amount,date '2000-01-01',today,today,'整筆還款（餘額跨月抵扣）',d,c,p_request_key,true) returning id into receipt;
 while remaining>0 loop
  with recursive edges as (
   select l.payer_id src,e.payer_id dst,sum(l.amount-private.offset_used(w,l.id)-coalesce((select sum(i.amount) from public.settlement_items i where i.workspace_id=w and i.split_id=l.id),0)) bal
   from public.ledger_splits l join public.ledger_entries e on e.id=l.entry_id and e.workspace_id=w
   where l.workspace_id=w and e.type='expense' and e.entry_date between date '2000-01-01' and today and l.payer_id<>e.payer_id
   group by 1,2
  ), paths(nodes,endpoint,cap) as (
   select array[d],d,remaining
   union all
   select p.nodes||a.dst,a.dst,least(p.cap,a.bal) from paths p join edges a on a.src=p.endpoint
   where p.endpoint<>c and a.bal>0 and not a.dst=any(p.nodes)
  )
  select nodes,cap into path,capacity from paths where endpoint=c order by cardinality(nodes),nodes limit 1;
  exit when path is null;
  for step in 1..cardinality(path)-1 loop
   leg:=capacity;
   hop:=case when cardinality(path)=2 then 0 else step end;
   for item in select l.id,l.amount-private.offset_used(w,l.id)-coalesce((select sum(i.amount) from public.settlement_items i where i.workspace_id=w and i.split_id=l.id),0) bal
    from public.ledger_splits l join public.ledger_entries e on e.id=l.entry_id and e.workspace_id=w
    where l.workspace_id=w and l.payer_id=path[step] and e.payer_id=path[step+1] and e.type='expense'
    and e.entry_date between date '2000-01-01' and today order by e.entry_date,l.id
   loop
    part:=least(leg,item.bal);
    if part>0 then
     insert into public.settlement_items(workspace_id,settlement_id,split_id,amount,from_credit,route_step)
     values(w,receipt,item.id,part,true,hop);
     leg:=leg-part;
    end if;
    exit when leg=0;
   end loop;
   if leg<>0 then raise exception 'settlement exceeds split remaining amount'; end if;
  end loop;
  remaining:=remaining-capacity;
 end loop;
 return receipt;
end $$;

-- Catch up on scheduled splits. A released credit must not immediately reattach to an old split.
create function private.daily_pairs() returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare p record; today date:=(now() at time zone 'Asia/Taipei')::date;
begin
 for p in select l.workspace_id w,l.payer_id d,e.payer_id c,
   array_agg(l.id) filter(where e.entry_date=today and (e.created_at at time zone 'Asia/Taipei')::date<today) ids
  from public.ledger_splits l join public.ledger_entries e on e.workspace_id=l.workspace_id and e.id=l.entry_id
  where e.type='expense' and l.payer_id<>e.payer_id and e.entry_date<=today group by 1,2,3 order by 1,2,3
 loop
  if p.ids is not null then perform private.allocate_prepaid(p.w,p.d,p.c,p.ids,999999999999); end if;
 end loop;
 for p in select distinct l.workspace_id w,least(l.payer_id,e.payer_id) a,greatest(l.payer_id,e.payer_id) b
  from public.ledger_splits l join public.ledger_entries e on e.workspace_id=l.workspace_id and e.id=l.entry_id
  where e.type='expense' and l.payer_id<>e.payer_id and e.entry_date<=today order by 1,2,3
 loop
  perform private.match_offsets(p.w,p.a,p.b);
 end loop;
end $$;
revoke all on function private.daily_pairs() from public,anon,authenticated;
select cron.schedule('familytool-daily-pairs','5 16 * * *','select private.daily_pairs()');
