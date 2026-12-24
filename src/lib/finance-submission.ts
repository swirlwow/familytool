// One in-flight write per form. Reuse the same database request key after a
// lost response, but issue a fresh key after a confirmed save.
export class FinanceSubmission {
  private active = false;
  private pending = new Map<string, string>();
  start() {
    if (this.active) return null;
    this.active = true;
    let fingerprint = "";
    return {
      body: (payload: Record<string, unknown>) => {
        fingerprint = JSON.stringify(payload);
        const request_key =
          this.pending.get(fingerprint) ?? crypto.randomUUID();
        this.pending.set(fingerprint, request_key);
        return JSON.stringify({ ...payload, request_key });
      },
      committed: () => this.pending.delete(fingerprint),
      finish: () => {
        this.active = false;
      },
    };
  }
}
