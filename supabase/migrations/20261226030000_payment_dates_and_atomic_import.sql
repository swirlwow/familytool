-- Additive and safe to apply before the matching app release. Existing rows are not changed.

-- M3: an itemised settlement before 08:00 in Taiwan was dated the previous day.
alter table public.settlements
  alter column settled_date set default ((now() at time zone 'Asia/Taipei')::date);

-- M4: a bill is paid on the date of its latest linked payment, not when it was entered.
create or replace function public.pay_bill_to_ledger_atomic(
  p_workspace_id uuid,
  p_bill_instance_id uuid,
  p_pay_amount numeric,
  p_entry_date date,
  p_payer_id uuid,
  p_pay_method text,
  p_category_id uuid,
  p_merchant text,
  p_note text,
  p_splits jsonb,
  p_request_key text
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public, private
as $$
declare
  v_bill public.bill_instances%rowtype;
  v_entry_id uuid;
  v_next_paid numeric;
  v_next_status text;
begin
  perform private.assert_workspace_member(p_workspace_id);

  if p_request_key is null or length(p_request_key) < 16 then
    raise exception 'request key is required';
  end if;

  select * into v_bill
  from public.bill_instances
  where id = p_bill_instance_id and workspace_id = p_workspace_id
  for update;

  if v_bill.id is null then
    raise exception 'bill not found';
  end if;

  if v_bill.payment_mode = 'status_only' then
    raise exception 'status-only bill cannot create ledger entry';
  end if;

  select id into v_entry_id
  from public.ledger_entries
  where workspace_id = p_workspace_id and request_key = p_request_key;

  if v_entry_id is not null then
    return jsonb_build_object(
      'ledger_entry_id', v_entry_id,
      'bill_instance_id', v_bill.id,
      'paid_total', v_bill.paid_total,
      'status', v_bill.status,
      'remaining', greatest(coalesce(v_bill.amount_due, 0) - v_bill.paid_total, 0),
      'already_processed', true
    );
  end if;

  if p_pay_amount <= 0
     or v_bill.amount_due is null
     or p_pay_amount > v_bill.amount_due - v_bill.paid_total then
    raise exception 'invalid payment amount';
  end if;

  v_entry_id := public.create_ledger_entry_with_details(
    p_workspace_id,
    p_entry_date,
    'expense',
    p_pay_amount,
    p_category_id,
    p_pay_method,
    p_merchant,
    p_note,
    p_bill_instance_id,
    p_payer_id,
    p_splits,
    p_request_key,
    left('Bill payment: ' || v_bill.name_snapshot, 1000)
  );

  v_next_paid := round(v_bill.paid_total + p_pay_amount, 2);
  v_next_status := case
    when v_next_paid >= v_bill.amount_due then 'paid'
    else 'partial'
  end;

  update public.bill_instances
  set paid_total = v_next_paid,
      status = v_next_status,
      paid_at = case when v_next_status = 'paid' then (
        select max(entry_date)::timestamp at time zone 'Asia/Taipei' from public.ledger_entries
        where workspace_id = p_workspace_id and bill_instance_id = v_bill.id
      ) else paid_at end
  where id = v_bill.id and workspace_id = p_workspace_id;

  return jsonb_build_object(
    'ledger_entry_id', v_entry_id,
    'bill_instance_id', v_bill.id,
    'paid_total', v_next_paid,
    'status', v_next_status,
    'remaining', greatest(v_bill.amount_due - v_next_paid, 0),
    'already_processed', false
  );
end;
$$;

create or replace function private.sync_linked_payment() returns trigger
language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  bill public.bill_instances%rowtype;
  previous numeric;
  next_total numeric;
  replacement numeric := 0;
  paid_day date;
begin
  if tg_op = 'UPDATE' then
    if old.bill_instance_id is distinct from new.bill_instance_id then
      raise exception 'linked payment cannot be reassigned';
    end if;
    if old.bill_instance_id is null then return new; end if;
    if new.workspace_id is distinct from old.workspace_id or new.type is distinct from 'expense'
       or new.amount is null or new.amount <= 0 then
      raise exception 'invalid linked payment';
    end if;
    if old.amount is not distinct from new.amount then
      if old.entry_date is distinct from new.entry_date then
        select max(entry_date) into paid_day from public.ledger_entries
          where workspace_id=old.workspace_id and bill_instance_id=old.bill_instance_id and id<>old.id;
        update public.bill_instances
          set paid_at=greatest(paid_day,new.entry_date)::timestamp at time zone 'Asia/Taipei'
          where workspace_id=old.workspace_id and id=old.bill_instance_id and status='paid';
      end if;
      return new;
    end if;
    replacement := new.amount;
  end if;
  if old.bill_instance_id is null then return old; end if;
  select * into bill from public.bill_instances
    where workspace_id=old.workspace_id and id=old.bill_instance_id for update;
  if not found or bill.payment_mode='status_only' or bill.amount_due is null then
    raise exception 'linked bill unavailable';
  end if;
  select coalesce(sum(amount),0) into previous from public.ledger_entries
    where workspace_id=old.workspace_id and bill_instance_id=old.bill_instance_id;
  if round(previous,2) is distinct from bill.paid_total then
    raise exception 'linked bill balance mismatch';
  end if;
  next_total := round(previous-old.amount+replacement,2);
  if next_total<0 or next_total>bill.amount_due then raise exception 'invalid linked payment'; end if;
  select max(entry_date) into paid_day from public.ledger_entries
    where workspace_id=old.workspace_id and bill_instance_id=old.bill_instance_id and id<>old.id;
  if tg_op='UPDATE' then paid_day:=greatest(paid_day,new.entry_date); end if;
  update public.bill_instances set
    paid_total=next_total,
    status=case when next_total=0 then 'unpaid' when next_total=amount_due then 'paid' else 'partial' end,
    paid_at=case when next_total=amount_due then paid_day::timestamp at time zone 'Asia/Taipei' else null end
    where workspace_id=old.workspace_id and id=old.bill_instance_id;
  if not found then raise exception 'linked bill unavailable'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
drop trigger sync_linked_payment on public.ledger_entries;
create trigger sync_linked_payment before delete or update of amount,type,bill_instance_id,workspace_id,entry_date
on public.ledger_entries for each row execute function private.sync_linked_payment();

-- M12: every row of a CSV import is written, or none is. Row level security still applies.
create function public.import_investments_atomic(p_workspace_id uuid,p_accounts jsonb,p_securities jsonb,p_transactions jsonb)
returns integer language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  imported integer;
  started timestamptz := date_trunc('second', clock_timestamp());
begin
  perform private.assert_workspace_member(p_workspace_id);
  insert into public.investment_accounts(id,workspace_id,name,currency)
    select x.id,p_workspace_id,x.name,x.currency
    from jsonb_to_recordset(p_accounts) as x(id uuid,name text,currency text);
  insert into public.investment_securities(id,workspace_id,symbol,name,market,currency)
    select x.id,p_workspace_id,x.symbol,x.name,x.market,x.currency
    from jsonb_to_recordset(p_securities) as x(id uuid,symbol text,name text,market text,currency text);
  -- Same-day trades are replayed by created_at, so keep the file order in it.
  insert into public.investment_transactions(workspace_id,account_id,security_id,transaction_type,trade_date,
      quantity,price,fee,tax,cash_amount,settlement_amount,order_number,currency,source,note,created_at)
    select p_workspace_id,x.account_id,x.security_id,x.transaction_type,x.trade_date,
      x.quantity,x.price,x.fee,x.tax,x.cash_amount,x.settlement_amount,x.order_number,x.currency,x.source,x.note,
      started + t.position * interval '1 microsecond'
    from jsonb_array_elements(p_transactions) with ordinality as t(value,position)
    cross join lateral jsonb_to_record(t.value) as x(account_id uuid,security_id uuid,transaction_type text,trade_date date,
      quantity numeric,price numeric,fee numeric,tax numeric,cash_amount numeric,settlement_amount numeric,
      order_number text,currency text,source text,note text);
  get diagnostics imported = row_count;
  return imported;
end;
$$;
revoke all on function public.import_investments_atomic(uuid,jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.import_investments_atomic(uuid,jsonb,jsonb,jsonb) to authenticated;

notify pgrst, 'reload schema';
