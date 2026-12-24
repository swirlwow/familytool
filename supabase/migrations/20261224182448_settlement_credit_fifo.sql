-- Credits are the unallocated part of a real payment, not another cash flow.
alter table public.settlements add column carries_credit boolean not null default false;
alter table public.settlement_items add column from_credit boolean not null default false;

create function private.allocate_prepaid(w uuid,d uuid,c uuid,new_ids uuid[],budget numeric)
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
      where workspace_id=w and settlement_id=h.id;
    if available<=0 then continue; end if;
    for s in select l.id,l.amount from public.ledger_splits l
      join public.ledger_entries e on e.id=l.entry_id and e.workspace_id=l.workspace_id
      where l.workspace_id=w and l.payer_id=d and e.payer_id=c and e.type='expense'
        and e.entry_date between date '2000-01-01' and (now() at time zone 'Asia/Taipei')::date
        and (new_ids is null or l.id=any(new_ids))
      order by e.entry_date,l.id for update of l
    loop
      select least(available,budget,s.amount-coalesce(sum(amount),0)) into take_amount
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
revoke all on function private.allocate_prepaid(uuid,uuid,uuid,uuid[],numeric) from public,anon;
grant execute on function private.allocate_prepaid(uuid,uuid,uuid,uuid[],numeric) to authenticated;

create function private.allocate_on_new_splits() returns trigger
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare p record;
begin
  for p in select l.workspace_id w,l.payer_id d,e.payer_id c,array_agg(l.id) ids,sum(l.amount) cap
    from inserted_rows l join public.ledger_entries e on l.entry_id=e.id and l.workspace_id=e.workspace_id
    where e.type='expense' and l.payer_id<>e.payer_id
    group by l.workspace_id,l.payer_id,e.payer_id order by 1,2,3
  loop
    perform private.allocate_prepaid(p.w,p.d,p.c,p.ids,p.cap);
  end loop;
  return null;
end;
$$;
revoke all on function private.allocate_on_new_splits() from public,anon,authenticated;
create trigger apply_prepaid after insert on public.ledger_splits
  referencing new table as inserted_rows for each statement execute function private.allocate_on_new_splits();

create function public.receive_prepaid(p_workspace_id uuid,p_debtor_id uuid,p_creditor_id uuid,p_amount numeric,p_request_key text)
returns uuid language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  w uuid:=p_workspace_id;
  d uuid:=p_debtor_id;
  c uuid:=p_creditor_id;
  today date:=(now() at time zone 'Asia/Taipei')::date;
  existing public.settlements%rowtype;
  receipt uuid;
  due numeric;
  prior numeric;
begin
  perform private.assert_workspace_member(w);
  if p_amount is null or p_amount<=0 or p_amount>999999999 or round(p_amount,2)<>p_amount
     or d=c or coalesce(length(p_request_key),0)<16
     or (select count(*) from public.payers where workspace_id=w and id in(d,c))<>2 then
    raise exception 'invalid prepayment';
  end if;
  -- Serialize reciprocal receipts and ordinary single-split payments.
  perform pg_advisory_xact_lock(hashtextextended(w::text||':'||least(d,c)::text||':'||greatest(d,c)::text,0));
  perform pg_advisory_xact_lock(hashtextextended(w::text||':'||greatest(d,c)::text||':'||least(d,c)::text,0));
  select * into existing from public.settlements where workspace_id=w and request_key=p_request_key;
  if found then
    if existing.debtor_id<>d or existing.creditor_id<>c or existing.amount<>p_amount or not existing.carries_credit then
      raise exception 'request mismatch';
    end if;
    return existing.id;
  end if;
  select coalesce(sum(case when l.payer_id=d then l.amount else -l.amount end),0) into due
    from public.ledger_splits l join public.ledger_entries e on e.id=l.entry_id and e.workspace_id=l.workspace_id
    where l.workspace_id=w and e.type='expense' and e.entry_date between date '2000-01-01' and today
      and ((l.payer_id=d and e.payer_id=c) or (l.payer_id=c and e.payer_id=d));
  select coalesce(sum((case when h.debtor_id=d then 1 else -1 end)*
    case when h.carries_credit then (select coalesce(sum(i.amount),0) from public.settlement_items i
      where i.workspace_id=w and i.settlement_id=h.id) else h.amount end),0) into prior
    from public.settlements h where h.workspace_id=w and coalesce(h.note,'') not like '[DRAFT]%'
      and h.settled_date<=today and ((h.debtor_id=d and h.creditor_id=c) or (h.debtor_id=c and h.creditor_id=d));
  insert into public.settlements(workspace_id,debtor_id,creditor_id,amount,from_date,to_date,settled_date,
    note,from_payer_id,to_payer_id,request_key,carries_credit)
    values(w,d,c,p_amount,date '2000-01-01',today,today,'整筆還款（餘額跨月抵扣）',d,c,p_request_key,true)
    returning id into receipt;
  perform private.allocate_prepaid(w,d,c,null,greatest(0,due-prior));
  return receipt;
end;
$$;
revoke all on function public.receive_prepaid(uuid,uuid,uuid,numeric,text) from public,anon;
grant execute on function public.receive_prepaid(uuid,uuid,uuid,numeric,text) to authenticated;

-- A credit allocation is not a separate payment. The legacy single-item
-- undo reduces the receipt amount, so only allow reversal of the receipt.
create function private.guard_credit_item() returns trigger
language plpgsql security invoker set search_path=pg_catalog,public as $$
begin
  if old.from_credit and exists(select 1 from public.settlements where id=old.settlement_id and workspace_id=old.workspace_id) then
    raise exception 'reverse the receipt instead of a credit allocation';
  end if;
  return old;
end;
$$;
revoke all on function private.guard_credit_item() from public,anon,authenticated;
create trigger guard_credit_item before delete on public.settlement_items
  for each row when (old.from_credit) execute function private.guard_credit_item();
