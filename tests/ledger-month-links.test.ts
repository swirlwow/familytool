import {expect,it,vi} from "vitest";
import {allocationsForSplits} from "../src/services/settlement/split-links";

const {calls}=vi.hoisted(()=>({calls:[] as string[][]}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{
 from(table:string){
  let column="",ids:string[]=[];
  const query={
   select:()=>query,
   eq:(key:string,value:string)=>{expect([key,value]).toEqual(["workspace_id","w"]);return query},
   in:(key:string,values:string[])=>{column=key;ids=values;calls.push(values);return query},
   order:()=>query,
   range:async()=>{
    const rows:Record<string,unknown>[] = table==="settlement_items"?[
     {id:"payment",amount:20,split_id:"0",settlements:{id:"previous-month"}},
     {id:"draft",amount:50,split_id:"0",settlements:{id:"draft",note:"[DRAFT]"}},
     {id:"outside",amount:80,split_id:"not-selected",settlements:{id:"other"}}
    ]:[{id:"offset",a_id:"0",b_id:"40",amount:10.5}];
    const data=rows.filter(r=>ids.includes(String(r[column])));
    return {data,error:null,count:data.length};
   }
  };
  return query;
 }
}}));
it("restricts both queries to selected splits and counts a cross-batch match just once",async()=>{
 await allocationsForSplits("w",[]);
 expect(calls).toHaveLength(0);
 const result=await allocationsForSplits("w",Array.from({length:41},(_,i)=>String(i)));
 expect(calls).toHaveLength(6);
 expect(calls.every(batch=>batch.length<=40)).toBe(true);
 expect(result.get("0")).toBe(30.5);
 expect(result.get("40")).toBe(10.5);
 expect(result.has("not-selected")).toBe(false);
});
