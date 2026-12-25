import {it,expect} from 'vitest';
import {BACKUP_TABLES,makeBackup} from '../src/lib/backup-format';
import {previewRows,readBackup} from '../src/lib/restore-preview';
import {reminders} from '../src/app/reminders/model';
import type {Bill} from '../src/app/cards/model';
it("compares by row ID and refuses invalid or unrelated backup files",async()=>{
 const empty=Object.fromEntries(BACKUP_TABLES.family.map(t=>[t,[]]));
 const saved=await makeBackup("family","mine",{...empty,ledger_entries:[{id:"a",amount:2},{id:"b"}]});
 const current=await makeBackup("family","mine",{...empty,ledger_entries:[{amount:3,id:"a"},{id:"c"}]});
 const blob=()=>new Blob([JSON.stringify(saved)]);
 expect(previewRows(await readBackup(blob(),"mine"),current).find(r=>r.table==="ledger_entries")).toMatchObject({added:1,changed:1,onlyLive:1});
 await expect(readBackup(blob(),"wrong")).rejects.toThrow();
 saved.tables.ledger_entries[0].amount=8;
 await expect(readBackup(blob(),"mine")).rejects.toThrow();
});
it("keeps planned payments separate, omits fully paid invoices and respects the reminder window",()=>{
 const invoice={due_date:"2026-12-26",name_snapshot:"water",amount_due:50,paid_total:5,payment_mode:"ledger",status:"partial"};
 const card={holder:"husband",due:"2026-12-29",name:"test",total:80,payments:[{kind:"paid",amount:20},{kind:"plan",amount:60}]} as Bill;
 const rows=reminders("2026-12-26",[invoice,{...invoice,status:"paid"},{...invoice,due_date:"2027-02-01"}],[card]);
 expect(rows.filter(r=>r.kind==="帳單").map(r=>r.amount)).toEqual([45]);
 expect(rows.find(r=>r.kind==="信用卡")).toMatchObject({amount:60,days:3});
 expect(rows.some(r=>r.kind==="回饋"&&r.days===5)).toBe(true);
});
