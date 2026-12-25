import {it,expect} from 'vitest';
import {BACKUP_TABLES,makeBackup} from '../src/lib/backup-format';
import {previewRows,readBackup} from '../src/lib/restore-preview';
import {dueText,reminders,reminderSection,upcomingPayments} from '../src/app/reminders/model';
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
 const invoice={template_id:null,period:"2026-12",due_date:"2026-12-26",name_snapshot:"water",amount_due:50,paid_total:5,payment_mode:"ledger",status:"partial"};
 const card={holder:"husband",due:"2026-12-29",name:"test",total:80,payments:[{kind:"paid",amount:20},{kind:"plan",amount:60}]} as Bill;
 const rows=reminders("2026-12-26",[invoice,{...invoice,status:"paid"},{...invoice,due_date:"2027-02-01"}],[card]);
 expect(rows.filter(r=>r.kind==="帳單").map(r=>r.amount)).toEqual([45]);
 expect(rows.find(r=>r.kind==="信用卡")).toMatchObject({amount:60,days:3});
 expect(rows.some(r=>r.kind==="回饋"&&r.days===5)).toBe(true);
});
const bill={template_id:"t",period:"2026-09",due_date:"2026-09-30",name_snapshot:"助聽器",amount_due:3128,paid_total:0,payment_mode:"ledger",status:"unpaid"};
const list=(rows:ReturnType<typeof reminders>)=>rows.filter(r=>r.kind!=="回饋").map(r=>[r.name,reminderSection(r),r.amount]);
it("keeps unpaid and incomplete invoices past 30 days and leaves out exempt ones",()=>{
 const rows=reminders("2026-12-26",[
  bill,
  {...bill,name_snapshot:"partial",status:"partial",paid_total:128},
  {...bill,name_snapshot:"phone",amount_due:null,status:"awaiting_details"},
  {...bill,name_snapshot:"no date",due_date:null,status:"awaiting_details"},
  {...bill,name_snapshot:"today",due_date:"2026-12-26"},
  {...bill,name_snapshot:"exempt",amount_due:0},
  {...bill,name_snapshot:"exempt card",amount_due:0,payment_mode:"status_only"},
  {...bill,name_snapshot:"paid",status:"paid"},
 ],[]);
 expect(list(rows)).toEqual([
  ["助聽器","已逾期未繳",3128],["partial","已逾期未繳",3000],["phone","待補資料",undefined],
  ["today","今天到期",3128],["no date","待補資料",3128],
 ]);
});
it("reminds only the latest card statement, even when its due date is missing",()=>{
 const card=(month:string,due:string,total=100,holder="me")=>({holder,name:"玉山",month,due,total,payments:[]}) as unknown as Bill;
 expect(list(reminders("2026-12-26",[],[card("2026-10","2026-10-30"),card("2026-11","2026-11-30"),card("2026-09","2026-09-30",50,"husband")])))
  .toEqual([["先生 · 玉山","已逾期未繳",50],["我 · 玉山","已逾期未繳",100]]);
 expect(list(reminders("2026-12-26",[],[card("2026-11","2026-11-30"),card("2026-12","",120)]))).toEqual([["我 · 玉山","待補資料",120]]);
 expect(list(reminders("2026-12-26",[],[card("2026-11","2026-11-30"),card("2026-12","2026-12-30",-5)]))).toEqual([]);
});
it("drops an older card invoice only once the next month is filled in",()=>{
 const card={...bill,name_snapshot:"台新信用卡",payment_mode:"status_only",period:"2026-11",due_date:"2026-11-15"};
 const blank={...card,period:"2026-12",due_date:"2026-12-17",amount_due:null,status:"awaiting_details"};
 expect(list(reminders("2026-12-26",[card,blank],[]))).toHaveLength(2);
 expect(list(reminders("2026-12-26",[card,{...blank,amount_due:13000,paid_total:13000,status:"paid"}],[]))).toEqual([]);
 expect(list(reminders("2026-12-26",[card,{...blank,template_id:"other",amount_due:5,status:"paid"}],[]))).toHaveLength(1);
 // Other invoices are separate debts, so a later month never hides them.
 expect(list(reminders("2026-12-26",[bill,{...bill,period:"2026-10",status:"paid"}],[]))).toHaveLength(1);
});
it("still hides rewards 30 days after they expire",()=>{
 const rule=(to:string)=>({"me/ts/shop":{to}});
 const has=(to:string)=>reminders("2026-12-26",[],[],rule(to)).some(r=>r.name.includes("自訂"));
 expect([has("2026-11-26"),has("2026-11-25")]).toEqual([true,false]);
});
it("lists payments for the home page by urgency, without rewards",()=>{
  const row=(name:string,days:number|null,extra={})=>({name,days,date:"",href:"",kind:"帳單" as const,...extra});
  const rows=upcomingPayments([
    row("待補",null),row("已繳最低",-9,{minimumMet:true}),row("回饋",0,{kind:"回饋"}),row("今天",0),row("逾期",-3),row("下週",7)
  ]);
  expect(rows.map(r=>r.name)).toEqual(["逾期","今天","下週","待補","已繳最低"]);
  expect(rows.map(dueText)).toEqual(["已過截止日 3 天","今天到期","剩 7 天","","已過截止日 9 天"]);
});
