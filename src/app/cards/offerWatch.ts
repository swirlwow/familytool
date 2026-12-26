// Compares the published card data with the copy that was last checked by hand.
// It only reports differences. The reward rules in rewardRules.ts are never changed from here.
export const offerIds={ts:"taishin-richart",es:"esun-ubear",mo:"fubon-momo",da:"sinopac-dawho",co:"fubon-costco",cu:"cathay-cube"} as const;
export type OfferCard=keyof typeof offerIds;
export const offerCards=Object.keys(offerIds) as OfferCard[];
export const offerUrl=(card:OfferCard)=>"https://pay.elggum.com/api/v1/cards/"+offerIds[card]+".json";
type Rule={label:string,rate:string,cap:string,from:string,to:string,places:string[],excludes:string[],terms:string};
type Version={from:string,to:string,verified:string,rules:Record<string,Rule>,exclusions:Record<string,string>};
export type Offer={versions:Record<string,Version>};
export type OfferChange={title:string,details:string[]};

type Json=Record<string,unknown>;
const isObject=(x:unknown):x is Json=>!!x&&typeof x==="object"&&!Array.isArray(x);
const text=(x:unknown)=>typeof x==="string"?x:"";
const list=(x:unknown)=>Array.isArray(x)?x.filter((v):v is string=>typeof v==="string").sort():[];
const isDay=(x:unknown):x is string=>typeof x==="string"&&/^\d{4}-\d\d-\d\d$/.test(x);
const percent=(x:number)=>x/100+"%";
const periods:Record<string,string>={month:"每月",statement:"每期",campaign:"活動期間"};

function rate(r:Json){
 if(typeof r.rate_bp==="number")return percent(r.rate_bp);
 if(!isObject(r.rate_by_tier))throw Error("缺少回饋率");
 const tiers=Object.entries(r.rate_by_tier);
 if(!tiers.length||tiers.some(([,v])=>typeof v!=="number"))throw Error("回饋率格式不符");
 return tiers.sort(([a],[b])=>a<b?-1:1).map(([k,v])=>k.replace(/^level/,"Level ")+" "+percent(v as number)).join("、");
}
/** Reads one card file. Throws when the format is not the one we know, so it is reported as a failed check. */
export function parseOffer(json:unknown,card:OfferCard):Offer{
 const c=isObject(json)?json.card:null;
 if(!isObject(c)||c.id!==offerIds[card]||!Array.isArray(c.term_versions)||!c.term_versions.length)throw Error("卡片格式不符");
 const versions:Offer["versions"]={};
 for(const v of c.term_versions){
  if(!isObject(v)||!text(v.id)||!isDay(v.valid_from)||!isDay(v.valid_to)||!Array.isArray(v.rules)||!v.rules.length)throw Error("權益版本格式不符");
  const rules:Version["rules"]={};
  for(const r of v.rules){
   if(!isObject(r)||!text(r.id))throw Error("回饋規則格式不符");
   if(r.eligibility==="new_cardholder")continue;
   const cap=typeof r.cap_amount_twd==="number"?r.cap_amount_twd:typeof r.cap_points_max==="number"?r.cap_points_max:null;
   rules[text(r.id)]={label:text(r.label_zh)||text(r.id),rate:rate(r),
    cap:cap===null?"無上限":(periods[text(r.cap_period)]??text(r.cap_period))+" "+cap.toLocaleString("en-US"),
    from:text(r.valid_from),to:text(r.valid_to),places:list(r.merchant_ids),excludes:list(r.exclude_merchant_ids),terms:text(r.conditions_zh)};
  }
  const exclusions:Version["exclusions"]={};
  for(const x of Array.isArray(v.exclusions)?v.exclusions:[])if(isObject(x)&&text(x.id))exclusions[text(x.id)]=text(x.label_zh)||text(x.id);
  versions[text(v.id)]={from:v.valid_from,to:v.valid_to,verified:text(v.verified_at).slice(0,10),rules,exclusions};
 }
 return {versions};
}
export const lastVerified=(o:Offer)=>Object.values(o.versions).map(v=>v.verified).sort().at(-1)||"";

function minus(a:string[],b:string[]){return a.filter(x=>!b.includes(x))}
function compareVersion(a:Version,b:Version,day:string){
 const out:string[]=[];
 const live=(r:Rule)=>!r.to||r.to>=day;
 for(const [id,r] of Object.entries(b.rules)){
  const old=a.rules[id];
  if(!old){if(live(r))out.push(`新增「${r.label}」${r.rate}，上限：${r.cap}`);continue}
  if(!live(old)&&!live(r))continue;
  const parts:string[]=[];
  if(old.rate!==r.rate)parts.push(`回饋率 ${old.rate} → ${r.rate}`);
  if(old.cap!==r.cap)parts.push(`上限 ${old.cap} → ${r.cap}`);
  if(old.from!==r.from||old.to!==r.to)parts.push(`期間改為 ${r.from||b.from} 至 ${r.to||b.to}`);
  const added=minus(r.places,old.places),gone=minus(old.places,r.places);
  if(added.length)parts.push("新增通路 "+added.join("、"));
  if(gone.length)parts.push("移除通路 "+gone.join("、"));
  if(old.excludes.join()!==r.excludes.join())parts.push("排除通路有變");
  if(!parts.length&&old.terms!==r.terms)parts.push("條件說明有更新："+r.terms);
  if(parts.length)out.push(`「${r.label}」${parts.join("；")}`);
 }
 for(const [id,r] of Object.entries(a.rules))if(!b.rules[id]&&live(r))out.push(`移除「${r.label}」${r.rate}`);
 for(const [id,label] of Object.entries(b.exclusions))if(!(id in a.exclusions))out.push("新增不回饋項目："+label);
 for(const [id,label] of Object.entries(a.exclusions))if(!(id in b.exclusions))out.push("取消不回饋項目："+label);
 return out;
}
/** Differences that still matter on the given day. Versions that have already ended are ignored. */
export function diffOffer(base:Offer,now:Offer,day:string):OfferChange[]{
 const out:OfferChange[]=[];
 for(const [id,v] of Object.entries(now.versions)){
  if(v.to<day)continue;
  const old=base.versions[id];
  if(!old){
   const previous=Object.values(base.versions).filter(x=>x.from<v.from).sort((a,b)=>a.from<b.from?1:-1)[0];
   const details=previous?compareVersion(previous,v,v.from):[];
   out.push({title:`公布新權益：${v.from} 至 ${v.to}`,details:details.length?details:["回饋內容和前一期相同，請確認到期日。"]});
   continue;
  }
  const details=compareVersion(old,v,day);
  if(old.from!==v.from||old.to!==v.to)details.unshift(`權益期間 ${old.from} 至 ${old.to} → ${v.from} 至 ${v.to}`);
  if(details.length)out.push({title:`${v.from} 至 ${v.to} 的權益有變`,details});
 }
 for(const [id,v] of Object.entries(base.versions))
  if(!now.versions[id]&&v.to>=day)out.push({title:`${v.from} 至 ${v.to} 的權益已從資料來源移除`,details:[]});
 return out;
}
