import { z } from "zod";

const amount = z.number().int().min(0).max(999999999);
const date = z.string().regex(/^$|^\d{4}-\d\d-\d\d$/);
const payment = z.object({
  kind:z.enum(["plan","paid"]), date, amount:amount.positive(), note:z.string()
});
export const bill = z.object({
  holder:z.enum(["me","husband"]).default("me"),
  name:z.string().trim().min(1), month:z.string().regex(/^\d{4}-(0[1-9]|1[012])$/),
  total:z.number().int().min(-999999999).max(999999999), minimum:amount.nullable(), due:date, interest:amount.nullable(),
  fee:amount.nullable(), future:amount.nullable(), description:z.string(),
  items:z.array(z.tuple([z.string(),z.number().int()])), payments:z.array(payment)
});
export type Bill=z.infer<typeof bill>;
export const key=(b:Pick<Bill,"holder"|"month"|"name">)=>(b.holder??"me")+"/"+b.month+"/"+b.name;
export const book=z.array(bill).refine(rows=>new Set(rows.map(key)).size===rows.length);
export function totals(rows:Bill[]){
  let total=0,plan=0,paid=0,balance=0;
  for(const b of rows){
    total+=Math.max(b.total,0);
    const paidBefore=paid;
    for(const p of b.payments){
      if(p.kind==="paid") paid+=p.amount;
      else plan+=p.amount;
    }
    balance+=Math.max(0,b.total-(paid-paidBefore));
  }
  return {total,plan,paid,balance};
}
export function credit(rows:Bill[]){
 return rows.reduce((sum,b)=>sum+Math.max(0,totals([b]).paid-b.total),0);
}
/** An unpaid balance rolls into the card's next statement, so only the latest one is still owed. */
export function rolledOver(b:Bill,rows:Bill[]){
 return rows.some(r=>r.holder===b.holder&&r.name===b.name&&r.month>b.month);
}
