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
