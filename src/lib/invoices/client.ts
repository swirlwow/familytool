import "server-only";
import { InvoiceFormatError, parseInvoicePage, type Invoice } from "./parse";

const ENDPOINT = "https://mdata-mcp.invos.com.tw/invoice/mcp";
const PROTOCOL = "2025-06-18";
const MAX_PAGES = 40;

export type InvoiceErrorCode =
  | "NOT_CONFIGURED" | "KEY_REJECTED" | "RATE_LIMITED" | "UNAVAILABLE" | "TOOL_FAILED" | "FORMAT" | "INCOMPLETE";

export class InvoiceServiceError extends Error {
  constructor(public readonly code: InvoiceErrorCode, public readonly fields: string[] = []) {
    super(code);
    this.name = "InvoiceServiceError";
  }
}

type Rpc = { id?: number; result?: Record<string, unknown>; error?: { code?: number } };

/** Streamable HTTP may answer a call as plain JSON or as an event stream. */
export function readRpc(contentType: string, body: string, id: number): Rpc {
  const messages: Rpc[] = [];
  const add = (source: string) => {
    const value = JSON.parse(source) as Rpc | Rpc[];
    messages.push(...(Array.isArray(value) ? value : [value]));
  };
  if (contentType.includes("text/event-stream")) {
    for (const event of body.split(/\r?\n\r?\n/)) {
      const data = event.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
      if (data) add(data);
    }
  } else add(body);
  const reply = messages.find(message => message.id === id);
  if (!reply) throw new InvoiceServiceError("UNAVAILABLE");
  return reply;
}

function toolPayload(result: Record<string, unknown>): unknown {
  if (result.structuredContent) return result.structuredContent;
  const content = Array.isArray(result.content) ? result.content : [];
  const block = content.find(item => item?.type === "text" && typeof item.text === "string");
  try {
    return JSON.parse(block.text);
  } catch {
    throw new InvoiceServiceError("FORMAT");
  }
}

/**
 * Reads every page of one invoice period. The key and the replies must never be logged:
 * the key opens the owner's purchase history, and the replies are that history.
 */
export async function fetchInvoices(period: string): Promise<{ invoices: Invoice[]; notes: string[] }> {
  const token = process.env.INVOS_MCP_TOKEN?.trim();
  if (!token) throw new InvoiceServiceError("NOT_CONFIGURED");
  const signal = AbortSignal.timeout(50_000);
  let session = "", version = "", nextId = 1;

  async function post(message: Record<string, unknown>) {
    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: "POST", cache: "no-store", redirect: "error", signal,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...(session ? { "Mcp-Session-Id": session } : {}),
          ...(version ? { "MCP-Protocol-Version": version } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", ...message }),
      });
    } catch {
      throw new InvoiceServiceError("UNAVAILABLE");
    }
    if (response.status === 401 || response.status === 403) throw new InvoiceServiceError("KEY_REJECTED");
    if (response.status === 429) throw new InvoiceServiceError("RATE_LIMITED");
    if (!response.ok) throw new InvoiceServiceError("UNAVAILABLE");
    return response;
  }

  async function call(method: string, params: Record<string, unknown>) {
    const id = nextId++;
    const response = await post({ id, method, params });
    session = response.headers.get("mcp-session-id") ?? session;
    let reply: Rpc;
    try {
      reply = readRpc(response.headers.get("content-type") ?? "", await response.text(), id);
    } catch {
      throw new InvoiceServiceError("UNAVAILABLE");
    }
    if (reply.error || !reply.result) throw new InvoiceServiceError("TOOL_FAILED");
    return reply.result;
  }

  const hello = await call("initialize", {
    protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "household-ledger", version: "1.0" },
  });
  version = typeof hello.protocolVersion === "string" ? hello.protocolVersion : PROTOCOL;
  await post({ method: "notifications/initialized" });

  const found = new Map<string, Invoice>();
  const notes = new Set<string>();
  let pages = 1, expected: number | null = null;
  for (let page = 1; page <= pages; page++) {
    const result = await call("tools/call", { name: "list_invoices", arguments: { period, page } });
    if (result.isError) throw new InvoiceServiceError("TOOL_FAILED");
    let parsed;
    try {
      parsed = parseInvoicePage(toolPayload(result));
    } catch (error) {
      if (error instanceof InvoiceFormatError) throw new InvoiceServiceError("FORMAT", error.fields);
      throw error;
    }
    pages = parsed.totalPages;
    expected = parsed.totalCount;
    if (pages > MAX_PAGES) throw new InvoiceServiceError("INCOMPLETE");
    parsed.notes.forEach(note => notes.add(note));
    for (const invoice of parsed.invoices) found.set(invoice.number, invoice);
  }
  // A short list would silently hide purchases, so refuse it instead of showing part of the period.
  if (expected !== null && found.size < expected) throw new InvoiceServiceError("INCOMPLETE");
  const invoices = [...found.values()].sort((a, b) => b.date.localeCompare(a.date) || a.number.localeCompare(b.number));
  return { invoices, notes: [...notes] };
}
