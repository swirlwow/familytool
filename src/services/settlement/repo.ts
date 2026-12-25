import { readAllPages } from '@/lib/read-all-pages';
// src/services/settlement/repo.ts
import { supabase } from "@/lib/supabaseClient";

export async function getSplitsInRange(params: { workspace_id: string; from: string; to: string }) {
  const { workspace_id, from, to } = params;

  const { data, error } = await readAllPages((pageFrom,pageTo)=>supabase
    .from("ledger_splits")
    .select(
      `
      id,
      amount,
      payer_id,
      entry_id,
      ledger_entries!inner(
        id,
        payer_id,
        entry_date,
        merchant, consumption_content, ledger_categories(name),
        type,
        workspace_id
      )
    `
    ,{count:'exact'}).eq("workspace_id", workspace_id)
    .gte("ledger_entries.entry_date", from)
    .lte("ledger_entries.entry_date", to).order("id").range(pageFrom,pageTo),row=>String(row.id)).then(data=>({data,error:null as {message:string}|null}));

  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getSettledItemsForUI(params: { workspace_id: string; to: string }) {
  const { workspace_id, to } = params;

  const { data, error } = await readAllPages((pageFrom,pageTo)=>supabase
    .from("settlement_items")
    .select(
      `
      id,
      amount,
      split_id,
      from_credit, route_step,
      created_at,
      settlements!inner(
        id,
        debtor_id,
        creditor_id,
        amount,
        note,
        created_at,
        settled_date,
        from_date,
        to_date
      )
    `
    ,{count:'exact'}).eq("workspace_id", workspace_id)
    .lte("settlements.settled_date", to)
    .order("created_at", { ascending: false }).order("id").range(pageFrom,pageTo),row=>String(row.id)).then(data=>({data,error:null as {message:string}|null}));

  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getRecentSettlementHeaders(params: { workspace_id: string; limit?: number }) {
  const { workspace_id, limit = 10 } = params;

  const { data, error } = await supabase
    .from("settlements")
    .select("id, debtor_id, creditor_id, amount, note, created_at, from_date, to_date")
    .eq("workspace_id", workspace_id)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);
  return (data ?? []).filter((row: any) => !String(row.note || "").startsWith("[DRAFT]"));
}

export async function getSettlementHeadersThroughDate(params: { workspace_id: string; to: string }) {
  const { workspace_id, to } = params;

  const { data, error } = await readAllPages((pageFrom,pageTo)=>supabase
    .from("settlements")
    .select("id, debtor_id, creditor_id, amount, note, created_at, settled_date, carries_credit",{count:'exact'}).eq("workspace_id", workspace_id)
    .lte("settled_date", to)
    .order("settled_date", { ascending: true })
    .order("created_at", { ascending: true }).order("id").range(pageFrom,pageTo),row=>String(row.id)).then(data=>({data,error:null as {message:string}|null}));

  if (error) throw new Error(error.message);
  return (data ?? []).filter((row: any) => !String(row.note || "").startsWith("[DRAFT]"));
}

export async function getSplitById(params: { workspace_id: string; split_id: string }) {
  const { workspace_id, split_id } = params;

  const { data, error } = await supabase
    .from("ledger_splits")
    .select(
      `
      id,
      amount,
      payer_id,
      entry_id,
      ledger_entries!inner(
        id,
        payer_id,
        entry_date,
        type,
        workspace_id
      )
    `
    )
    .eq("workspace_id", workspace_id)
    .eq("id", split_id)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data;
}

export async function listHistory(params: {
  workspace_id: string;
  fromDate: string;
  toDate: string;
  limit: number;
}) {
  const { workspace_id, fromDate, toDate, limit } = params;

  const { data, error } = await supabase
    .from("settlements")
    .select("id, workspace_id, debtor_id, creditor_id, amount, note, created_at, settled_date, from_date, to_date")
    .eq("workspace_id", workspace_id)
    .gte("settled_date", fromDate)
    .lte("settled_date", toDate)
    .order("settled_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);
  return data ?? [];
}
