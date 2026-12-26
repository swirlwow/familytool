import {it,expect} from "vitest";
import {compare,catalog,defaults,verified} from "../src/app/cards/rewardRules";
const shop=(name:string)=>catalog.find(x=>x.name===name)!;
it("separates program and checkout instrument",()=>{
 const t=compare(shop("50嵐"),"husband",65,{...defaults,level:true},verified)[0];
 expect(t.plan).toBe("Chill刷");
 expect(t.pay).toContain("LINE Pay");
 expect(t.value).toBe(6);
});
it("recommends by remaining cap and expiry",()=>{
 const opts={...defaults,level:true};
 expect(compare(shop("ChatGPT"),"me",3465,opts,verified)[0].id).toBe("ts");
 expect(compare(shop("ChatGPT"),"me",600,opts,verified)[0].id).toBe("es");
 expect(compare(shop("ChatGPT"),"me",600,{...opts,sub:100},verified)[0].id).toBe("ts");
 expect(compare(shop("全家"),"me",100,opts,"2028-01-01").every(x=>!x.valid&&!x.value)).toBe(true);
});
it("limits each comparison to the holder's own cards",()=>{
 for(const s of catalog){
  expect(compare(s,"me",100,defaults,verified).map(r=>r.id).sort()).toEqual(["da","es","mo","ts"]);
  expect(compare(s,"husband",100,defaults,verified).map(r=>r.id).sort()).toEqual(["co","cu","ts"]);
 }
});

import {dueRules} from '../src/app/cards/rewardRules';
it('keeps verified 2027 offers, excludes expired rates, and warns ahead',()=>{
 const count=(day:string)=>catalog.filter(x=>compare(x,'me',1000,defaults,day).some(r=>r.value>0)).length;
 expect(count('2026-12-31')).toBe(82);
 expect(count('2027-01-01')).toBeGreaterThanOrEqual(82);
 expect(dueRules('me','2026-12-25').map(x=>x.id)).toEqual(['mo']);
 expect(compare(shop('PChome'),'me',1000,defaults,'2027-01-01').find(x=>x.id==='mo')?.valid).toBe(false);
 expect(compare(shop('PChome'),'husband',1000,defaults,'2027-07-01').find(x=>x.id==='cu')?.value).toBe(0)
});

it('follows the CUBE plans and drops the channels removed in 2027',()=>{
 const cube=(name:string,day:string,opt=defaults)=>compare(shop(name),'husband',1000,opt,day).find(x=>x.id==='cu')!;
 for(const name of ['全聯','大全聯'])expect(cube(name,'2027-01-01')).toMatchObject({plan:'全支付',rate:2,value:20});
 expect(cube('7-ELEVEN','2027-01-01')).toMatchObject({plan:'台塑家',rate:2});
 expect(cube('全家','2027-01-01')).toMatchObject({plan:'集精選',rate:2});
 expect(cube('Gemini','2027-01-01',{...defaults,cube:'3.3'})).toMatchObject({plan:'玩數位',rate:3.3});
 expect(cube('全聯','2027-01-01',{...defaults,cube:'3.3'}).rate).toBe(2);
 for(const [name,plan] of [['淘寶','玩數位'],['Booking.com','趣旅行'],['Airbnb','趣旅行']]){
  expect(cube(name,'2026-12-31')).toMatchObject({plan,rate:2,valid:true,end:'2026-12-31'});
  expect(cube(name,'2027-01-01')).toMatchObject({plan:'一般消費',rate:0.3,valid:true});
 }
 const fixed={...defaults,cube:'fixed'};
 expect(cube('海外實體','2027-01-01',fixed).rate).toBe(2.5);
 expect(cube('ChatGPT','2027-01-01',fixed).rate).toBe(1.2);
 expect(cube('全聯','2027-01-01',fixed).value).toBe(0);
 expect(compare(shop('全聯'),'husband',1000,defaults,'2027-01-01')[0].id).toBe('cu');
});
