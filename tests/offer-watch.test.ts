import {it,expect} from "vitest";
import {diffOffer,offerCards,parseOffer,type Offer} from "../src/app/cards/offerWatch";
import baseline from "../src/app/cards/offerBaseline.json";
const rule=(extra={})=>({id:"base",label_zh:"一般消費",rate_bp:100,cap_period:"none",...extra});
const version=(extra={},rules:object[]=[rule()])=>({id:"v1",valid_from:"2026-07-01",valid_to:"2026-12-31",verified_at:"2026-10-31",rules,exclusions:[],...extra});
const offer=(...term_versions:object[])=>parseOffer({card:{id:"fubon-momo",term_versions}},"mo");
const day="2026-12-26";

it("ships a readable baseline for every card and reports nothing against itself",()=>{
 for(const id of offerCards){
  const o=(baseline.offers as Record<string,Offer>)[id];
  expect(Object.keys(o.versions).length).toBeGreaterThan(0);
  expect(diffOffer(o,structuredClone(o),day)).toEqual([]);
 }
});
it("reports rate, cap, period and channel changes",()=>{
 const changes=diffOffer(offer(version({},[rule({merchant_ids:["a","b"]})])),
  offer(version({valid_to:"2027-06-30"},[rule({rate_bp:200,merchant_ids:["b","c"],cap_period:"statement",cap_amount_twd:1000})])),day);
 expect(changes).toHaveLength(1);
 const all=changes[0].details.join("\n");
 for(const part of ["2027-06-30","1% → 2%","無上限 → 每期 1,000","新增通路 c","移除通路 a"])expect(all).toContain(part);
});
it("announces a new period with what differs from the previous one",()=>{
 const old=version(),next=version({id:"v2",valid_from:"2027-01-01",valid_to:"2027-06-30"},[rule({rate_bp:50})]);
 expect(diffOffer(offer(old),offer(old,next),day)).toEqual([{title:"公布新權益：2027-01-01 至 2027-06-30",details:["「一般消費」回饋率 1% → 0.5%"]}]);
});
it("ignores ended periods, new-customer offers and re-verification",()=>{
 const base=offer(version());
 expect(diffOffer(base,offer(version({verified_at:"2026-12-26"},[rule(),rule({id:"n",eligibility:"new_cardholder"})])),day)).toEqual([]);
 expect(diffOffer(base,offer(version({},[rule({rate_bp:900})])),"2027-01-01")).toEqual([]);
 const dated=(rate_bp:number)=>offer(version({valid_to:"2027-12-31"},[rule(),rule({id:"x",rate_bp,valid_to:"2026-12-01"})]));
 expect(diffOffer(dated(100),dated(900),day)).toEqual([]);
});
it("treats an unknown format as a failed check",()=>{
 expect(()=>parseOffer({},"mo")).toThrow();
 expect(()=>parseOffer({card:{id:"cathay-cube",term_versions:[version()]}},"mo")).toThrow();
 expect(()=>offer(version({},[{id:"base"}]))).toThrow();
 expect(()=>offer(version({valid_to:"soon"}))).toThrow();
});
