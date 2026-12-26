-- Correct a mistyped amount on a paid bill together with its single payment and splits.
create function public.correct_paid_bill_atomic(
  p_workspace_id uuid,
  p_bill_instance_id uuid,
  p_expected_amount numeric,
  p_amount numeric,
  p_splits jsonb
) returns void
language plpgsql security invoker
set search_path = pg_catalog, public, private as $$
declare
  bill public.bill_instances%rowtype;
  entry public.ledger_entries%rowtype;
begin
  perform private.assert_workspace_member(p_workspace_id);
  if p_amount is null or p_amount <= 0 or p_amount > 999999999 or round(p_amount,2) <> p_amount then
    raise exception 'invalid corrected amount';
  end if;

  -- Same lock order as a ledger edit: payment first, then its bill.
  perform 1 from public.ledger_entries
    where workspace_id=p_workspace_id and bill_instance_id=p_bill_instance_id order by id for update;
  select * into bill from public.bill_instances
    where workspace_id=p_workspace_id and id=p_bill_instance_id for update;
  if not found then raise exception 'bill not found'; end if;
  if bill.status is distinct from 'paid' or bill.amount_due is distinct from p_expected_amount
     or bill.paid_total is distinct from bill.amount_due then
    raise exception 'bill changed';
  end if;

  if bill.payment_mode = 'status_only' then
    if exists (select 1 from public.bill_templates
      where workspace_id=p_workspace_id and id=bill.template_id and card_name is not null) then
      raise exception 'card bill correction';
    end if;
    update public.bill_instances set amount_due=p_amount, paid_total=p_amount
      where workspace_id=p_workspace_id and id=bill.id;
    return;
  end if;

  if (select count(*) from public.ledger_entries
    where workspace_id=p_workspace_id and bill_instance_id=bill.id) <> 1 then
    raise exception 'bill has several payments';
  end if;
  select * into entry from public.ledger_entries
    where workspace_id=p_workspace_id and bill_instance_id=bill.id;

  -- Amounts may change here, but not who shares the cost.
  if (select coalesce(array_agg(payer_id order by payer_id),'{}') from public.ledger_splits
      where workspace_id=p_workspace_id and entry_id=entry.id)
     is distinct from
     (select coalesce(array_agg(x.payer_id order by x.payer_id),'{}')
      from jsonb_to_recordset(coalesce(p_splits,'[]'::jsonb)) as x(payer_id uuid, amount numeric)) then
    raise exception 'bill changed';
  end if;

  update public.bill_instances set amount_due=p_amount
    where workspace_id=p_workspace_id and id=bill.id;
  -- Rejects settled splits, rebuilds offsets, and syncs the bill's paid total and status.
  perform public.update_ledger_entry_atomic(
    p_workspace_id, entry.id, entry.entry_date, entry.type::text, p_amount, entry.category_id,
    entry.pay_method, entry.merchant, entry.note, entry.payer_id, p_splits
  );
end;
$$;
revoke all on function public.correct_paid_bill_atomic(uuid,uuid,numeric,numeric,jsonb) from public, anon;
grant execute on function public.correct_paid_bill_atomic(uuid,uuid,numeric,numeric,jsonb) to authenticated;
notify pgrst, 'reload schema';
