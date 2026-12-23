import { expect, it } from "vitest";
import { book, totals } from "../src/app/cards/model";

const row = {
  month: "2026-01", name: "測試卡", minimum:null, due:"", total:10000,
  interest:null,fee:null,future:3000,description:"",items:[],
  payments:[
    {kind:"paid",date:"2026-01-02",amount:1000,note:""},
    {kind:"paid",date:"2026-01-31",amount:2000,note:""},
    {kind:"plan",date:"",amount:4000,note:""}
  ]
};

it("sums multiple actual payments without deducting plans or adding future installments",()=>{
  expect(totals(book.parse([row]))).toEqual({total:10000,paid:3000,plan:4000,balance:7000});
});
it("isolates statement months and rejects duplicate cards in one month",()=>{
  expect(book.safeParse([row,row]).success).toBe(false);
  expect(book.safeParse([row,{...row,month:"2026-02"}]).success).toBe(true);
});it("keeps legacy cards personal and permits a matching card for the spouse",()=>{
 const pair=book.parse([row,{...row,holder:"husband",payments:[]}]);
 expect(pair.map(b=>b.holder)).toEqual(["me","husband"]);
 expect(totals(pair).balance).toBe(17000);
 expect(totals(pair.filter(b=>b.holder==="me")).balance).toBe(7000);
});
it("keeps credit on one account separate from other balances",()=>{
 const bills=book.parse([row,{...row,holder:"husband",total:-139,payments:[]}]);
 expect(totals(bills).balance).toBe(7000);
 expect(totals(bills).total).toBe(10000);
});
