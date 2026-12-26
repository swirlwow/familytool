"use client";
import {useMemo,useState,useEffect} from "react";
import {cards,catalog,compare,defaults,norm,own,dueRules,verified,type Options,type Shop,type Card} from "./rewardRules";
import type {Bill} from "./model";
import OfferNotice from "./OfferNotice";

type Custom={from:string,to:string,rate:number,plan:string,pay:string,limit:number|null,note:string,unit:string,disabled:boolean};
const symbols={
  plan:"M3 6h5m4 0h9M3 17h10m4 0h4M12 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  pay:"M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2M2 10h20M6 15h4",
  bank:"M2 9h20L12 3 2 9M5 12v6m5-6v6m4-6v6m5-6v6M2 21h20",
  gift:"M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9C1 9 5-3 12 9c7-12 11 0 0 0",
  search:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
  shop:"M4 11v10h16V11M2 10l2-7h16l2 7q-2 5-5 0-2 5-5 0-2 5-5 0-2 5-5 0M9 21v-6h6v6"
};
function Mark({icon}:{icon:keyof typeof symbols}){
 return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={symbols[icon]}/></svg>
}
type Who=Bill["holder"];
const groups=Array.from(new Set(catalog.map(x=>x.category)));
const title={me:"我",husband:"先生"};
const localDay=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Taipei"});

function frequent(rows:Bill[],who:Who){
 const labels=rows.filter(b=>b.holder===who).flatMap(b=>b.items.filter(x=>x[1]>0).map(x=>norm(x[0].slice(5))));
 return catalog.filter(x=>x.type!=="pay").map(shop=>{
   const codes=shop.aliases.map(norm).filter(x=>x.length>1&&x!=="gu");
   return {shop,count:labels.filter(l=>codes.some(c=>l.includes(c))).length};
 }).filter(x=>x.count).sort((a,b)=>b.count-a.count).slice(0,5);
}
export default function Rewards({rows,start,owner,onBack}:{rows:Bill[],start:Who,owner:string,onBack:(h:Who)=>void}){
 const [who,setWho]=useState(start);
 const [query,setQuery]=useState("");
 const [category,setCategory]=useState("");
 const [shop,setShop]=useState(catalog[1]);
 const [amount,setAmount]=useState("100");
 const [today,setToday]=useState(localDay);
 const [dateOverride,setDay]=useState("");
 const day=dateOverride||today;
 useEffect(()=>{const tick=()=>setToday(localDay());const timer=setInterval(tick,60000);window.addEventListener("focus",tick);return ()=>{clearInterval(timer);window.removeEventListener("focus",tick)}},[]);
 const reminders=dueRules(who,today);
 const [managing,setManaging]=useState(false);
 const [selected,setSelected]=useState<Card>("ts");
 const [notice,setNotice]=useState("");
 const [directory,setDirectory]=useState(false);
 const [warning,setWarning]=useState("");
 const storage="familytool.rewards.v1."+owner;
 const [config,setConfig]=useState<Record<Who,Options>>(()=>{
   const result={me:{...defaults},husband:{...defaults}};
   try{
    const saved=JSON.parse(localStorage.getItem(storage)||"{}");
    for(const h of ["me","husband"] as const){
     result[h]={...defaults,...saved[h],holiday:false,sub:0,web:0,bonus:0,mo:0,gas:0};
    }
   }catch{}
   return result;
 });
 const opt=config[who];
 function update(patch:Partial<Options>){
   const next={...config,[who]:{...opt,...patch}};
   setConfig(next);
   try{localStorage.setItem(storage,JSON.stringify(next))}catch{setWarning("瀏覽器未允許儲存，暫時只在本頁套用設定。")}
 }
 const frequentShops=useMemo(()=>frequent(rows,who),[rows,who]);
 const matches=catalog.filter(x=>(!category||category===x.category)&&x.aliases.some(a=>norm(a).includes(norm(query))));
 function choose(x:Shop){setShop(x);setQuery("");setCategory("");setDirectory(false)}
 const valid=Number.isSafeInteger(+amount)&&+amount>0&&+amount<=99999999;
 const ruleStore=storage+".rules";
 const [rules,setRules]=useState<Record<string,Custom>>(()=>{
  try{return JSON.parse(localStorage.getItem(ruleStore)||"{}")||{}}catch{return {}}
 });
 const ruleKey=(id:Card,x:Shop)=>[who,id,x.name].join("/");
 function changeRule(k:string,rule?:Custom){
   const next={...rules};
   if(rule)next[k]=rule;else delete next[k];
   try{localStorage.setItem(ruleStore,JSON.stringify(next));setRules(next);setWarning("");setNotice(rule?"已儲存自訂規則":"已還原銀行規則")}
   catch{setWarning("設定未儲存，請確認此瀏覽器允許本機儲存。")}
 }
 function offers(x:Shop){
   const amountNow=valid?+amount:0;
   return compare(x,who,amountNow,opt,day).map(r=>{
     const rule=rules[ruleKey(r.id,x)];
     if(!rule||day<rule.from||day>rule.to)return {...r,custom:false};
     const rate=rule.disabled?0:rule.rate;
     return {...r,plan:rule.plan,pay:rule.pay,rate,note:rule.disabled?"此通路已手動停用。":rule.note,unit:rule.unit,
       valid:true,custom:true,excluded:false,end:rule.to,value:Math.min(Math.floor(amountNow*rate/100+1e-8),rule.limit??Infinity)};
   }).sort((a,b)=>b.value-a.value||Number(b.valid)*b.rate-Number(a.valid)*a.rate)
 }
 const deals=offers(shop);
 const top=deals[0];
 const searching=!!(category||query);
 const toggles=(key:"level"|"paper"|"debit"|"holiday",label:string)=><label><input type="checkbox" checked={opt[key]} onChange={e=>update({[key]:e.target.checked})}/>{label}</label>;
 const used=(key:"sub"|"web"|"bonus"|"mo"|"gas",label:string)=><label>{label}<input type="number" min="0" value={opt[key]||""} placeholder="0" onChange={e=>update({[key]:Math.max(0,Math.floor(Number(e.target.value)))})}/></label>;
 const link=(id:Card)=><a href={cards[id][3]} target="_blank" rel="noreferrer"><Mark icon="bank"/>銀行權益</a>;
 const tabs=<nav className="ccviews" aria-label="持卡人">{(["me","husband"] as const).map(h=><button key={h} aria-pressed={who===h} onClick={()=>{setWho(h);setSelected("ts");setNotice("")}}>{title[h]} · {own[h].length} 張卡</button>)}</nav>;
 if(managing){
   const r=compare(shop,who,valid?+amount:100,opt,day||localDay()).find(x=>x.id===selected)!;
   const name=cards[selected][0],k=ruleKey(selected,shop),saved=rules[k];
   const entries=own[who].flatMap(id=>catalog.flatMap(place=>{
     const rule=rules[ruleKey(id,place)];
     return rule?[{id,place,rule}]:[];
   }));
   const now=localDay();
   return <section className="ccbook rw">
   <header><h1><Mark icon="plan"/>回饋規則管理</h1><button onClick={()=>{setManaging(false);choose(shop)}}>回消費回饋查詢</button></header>
   {tabs}
   <div className="rwbox">
    <h2>自訂規則（{entries.length}）</h2>
    {!entries.length&&<p>目前使用銀行規則。遇到個人加碼券或限時優惠時再新增即可。</p>}
    {entries.map(({id,place,rule})=><button className="rwentry" key={ruleKey(id,place)} aria-pressed={id===selected&&place.name===shop.name}
      onClick={()=>{setSelected(id);setShop(place);setNotice("")}}>
     <span>{place.name} · {cards[id][0]}</span>
     <span>{rule.to<now?"已到期":rule.from>now?"未開始":rule.disabled?"停用中":"生效中"} · {rule.disabled?"停用":rule.rate+"%"} · 至 {rule.to}</span>
    </button>)}
   </div>
   <div className="rwbox rwedit">
   <h2>{saved?"編輯":"新增"}自訂規則</h2>
   <div className="rwfields">
    <label>信用卡<select value={selected} onChange={e=>{setSelected(e.target.value as Card);setNotice("")}}>{own[who].map(id=><option key={id} value={id}>{cards[id][0]}</option>)}</select></label>
    <label>消費通路<select value={shop.name} onChange={e=>{setShop(catalog.find(x=>x.name===e.target.value)!);setNotice("")}}>{groups.map(g=><optgroup key={g} label={g}>{catalog.filter(x=>x.category===g).map(x=><option key={x.name}>{x.name}</option>)}</optgroup>)}</select></label>
   </div>
   <div className="rwline"><small>銀行規則 · {r.valid&&r.rate?r.rate+"%":"未列入試算"}</small>{link(selected)}</div>
   <div key={k+JSON.stringify(saved)}>
   <p>{title[who]} · {name} · {shop.name}。只在這台裝置生效。自訂期間取代原規則，結束後恢復有效的銀行規則。</p>
 <form onChange={()=>setNotice("")} onSubmit={e=>{
   e.preventDefault();
   const data=new FormData(e.currentTarget);
   const field=(key:string)=>String(data.get(key)??"").trim();
   if(field("from")>field("to")){alert("結束日不可早於開始日");return}
   changeRule(k,{from:field("from"),to:field("to"),rate:Number(field("rate")),plan:field("plan"),pay:field("pay"),unit:field("unit"),note:field("note"),limit:field("limit")?Number(field("limit")):null,disabled:data.has("disabled")});
 }}>
 <div className="rwfields">
 <label>回饋方案<input name="plan" required defaultValue={saved?.plan??r.plan}/></label>
 <label>付款方式<input name="pay" required defaultValue={saved?.pay??r.pay}/></label>
 <label>回饋率（%）<input name="rate" type="number" required min="0" max="100" step="0.01" defaultValue={saved?.rate??r.rate}/></label>
 <label>回饋單位<input name="unit" required defaultValue={saved?.unit??r.unit}/></label>
 <label>開始日<input type="date" name="from" required defaultValue={saved?.from??day}/></label>
 <label>結束日<input type="date" name="to" required defaultValue={saved?.to??(day>r.end?day:r.end)}/></label>
 <label>本筆回饋上限<input name="limit" type="number" min="0" placeholder="留空不設限" defaultValue={saved?.limit??""}/></label>
 <label>登錄條件與備註<input name="note" defaultValue={saved?.note??""}/></label>
 <label><input type="checkbox" name="disabled" defaultChecked={saved?.disabled}/>停用此卡於此通路</label>
 </div>
 <div className="rwflex"><button className="primary">儲存自訂規則</button>
 {saved&&<button type="button" onClick={()=>changeRule(k)}>還原銀行規則</button>}</div>
 </form>
   </div>
   <p role="status">{warning||notice}</p>
   </div></section>
 }
 return <section className="ccbook rw">
 <header><h1><Mark icon="gift"/>消費回饋查詢</h1><button onClick={()=>onBack(who)}>回信用卡管理</button></header>
 {tabs}
 <div className="rwbox">
 {reminders.length>0&&<details style={{background:"#fff5df",color:"#814308",padding:10,borderRadius:10}}>
 <summary>銀行權益提醒 · {reminders.length} 項已到期或將在 30 天內到期</summary>
 {reminders.map(x=><p key={x.label}><a href={cards[x.id][3]} target="_blank" rel="noreferrer">{x.label}</a>　{x.end} {x.end<today?"已到期，暫停試算":"到期"}</p>)}
 <p>依臺灣日期自動檢查期限。自訂規則依個別期間生效。</p></details>}
 <OfferNotice/>
 <form className="rwsearch" onSubmit={e=>{e.preventDefault();if(matches.length)choose(matches[0])}}>
 <label><Mark icon="search"/>商家或付款工具<input type="search" placeholder="搜尋全家、蝦皮、LINE Pay…" value={query} onChange={e=>{setQuery(e.target.value);setCategory("");setDirectory(false)}}/></label>
 <label>消費金額（元）<input type="number" min="1" max="99999999" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
 </form>
 <div className="rwflex rwtools"><select aria-label="通路分類" value={category} onChange={e=>{setCategory(e.target.value);setQuery("");setDirectory(false)}}><option value="">全部分類</option>{groups.map(g=><option key={g}>{g}</option>)}</select>
 <button onClick={()=>{setManaging(true);setNotice("");setSelected(top.id)}}>回饋規則管理</button>
 <button aria-pressed={directory} onClick={()=>{setDirectory(!directory);setQuery("");setCategory("")}}>各卡權益</button>
 <button onClick={()=>choose(catalog[0])}>超商</button>
 <button onClick={()=>{setQuery("");setCategory("行動支付");setDirectory(false)}}>行動支付</button></div>
 {!directory&&<div className="rwflex rwshops"><small>{searching?"選擇通路":"帳單常用"}</small>
 {(searching?matches:frequentShops.length?frequentShops.map(x=>x.shop):catalog.slice(0,4)).map(x=><button key={x.name} aria-pressed={shop.name===x.name} onClick={()=>choose(x)}>{x.name}</button>)}
 {searching&&(!matches.length?<p>查無此商家，請改選通路分類或查看銀行權益。</p>:null)}
 {searching&&<button onClick={()=>{setCategory("");setQuery("")}}>收起</button>}</div>}
 <details className="rwsettings"><summary>資格與額度設定 · 台新 Level {opt.level?2:1}</summary>
 <div className="rwfields">
 {toggles("level","已在 Richart Life 確認 Level 2（台新帳戶自扣已生效等）")}
 {toggles("holiday","本筆符合台新節假日資格")}
 <label>消費日<input type="date" value={day} onChange={e=>{setDay(e.target.value);update({holiday:false})}}/></label>
 {who==="me"?<>
 {toggles("paper","玉山已開啟電子帳單")}
 {toggles("debit","玉山臺幣帳戶成功自扣")}
 <label>永豐帳戶任務<select value={opt.daw} onChange={e=>update({daw:e.target.value})}><option value="0">未確認或未達標</option><option value="2.5">大戶已達標</option><option value="4">大戶 Plus 已達標</option></select></label>
 <p>永豐任務需數位戶扣繳卡費，並改用電子或行動帳單且取消紙本。</p>
 {used("sub","玉山訂閱已回饋（元）")}{used("web","玉山網購已加碼（元）")}{used("bonus","永豐已加碼（元）")}{used("mo","本期已得 mo 幣")}
 </>:<>{used("gas","好市多加油已加碼（好多金）")}<label>國泰 CUBE 權益<select value={opt.cube} onChange={e=>update({cube:e.target.value})}><option value="2">Level 1</option><option value="3">Level 2</option><option value="3.3">Level 3</option><option value="fixed">已選固定回饋</option></select></label></>}
 </div>
 <p>資格依持卡人記在此瀏覽器。當期已用回饋預設為 0，與節假日勾選僅供本次試算。</p>{warning}
 </details></div>
 {!directory&&!searching&&shop.type==="pay"&&<p>支付工具要搭配商家判斷。超商、全聯及繳費請改查實際通路。</p>}
 {directory?own[who].map(id=><details key={id} data-card={id} className="rwbox"><summary><span aria-hidden="true" className="rwmini"/>{cards[id][0]}　·　{cards[id][2]}</summary>
 <p>{cards[id][1]}　{link(id)}</p>
 {groups.map(g=>{
 const list=catalog.filter(x=>x.category===g&&offers(x).some(r=>r.id===id&&r.valid&&r.rate>0));
 return list.length?<div className="rwflex rwshops" key={g}><b>{g}</b>{list.map(x=><button key={x.name} onClick={()=>choose(x)}>{x.name}</button>)}</div>:null
 })}
 </details>):searching?null:!valid||!day?<p role="alert">請輸入消費日期與正整數金額。</p>:<>
 <header className="rwtitle"><h2><Mark icon="shop"/>{shop.name}</h2><small>{day}　NT$ {Number(amount).toLocaleString()}</small></header>
 {!top.value&&<p>目前沒有估計可取得至少 1 元或 1 點的方案。請查看資格、消費金額與活動期限。</p>}
 {deals.map((r,i)=>{
 const win=i===0&&r.value>0;
 const [name,,app]=cards[r.id];
 const k=ruleKey(r.id,shop);
 const saved=rules[k];
 const switching=(r.id==="ts"||r.id==="cu")&&!r.plan.includes("免切換")&&r.plan!=="一般消費";
 return <div data-card={r.id} className={"rwbox rwresult"+(win?" rwwin":"")} key={k+JSON.stringify(saved)}>
 <header><span aria-hidden="true" className="rwmini"/><h2>{win&&<small>試算最高</small>}{name}</h2>
 <b className={!r.valid||!r.rate&&!r.excluded?"rwunknown":r.excluded?"rwzero":""}>{!r.valid?"待更新":r.rate?r.rate+"%":r.excluded?"0%":"未列入試算"}</b></header>
 {r.valid&&r.rate>0&&<>
 <div className="rwsteps"><div><small><Mark icon="plan"/>回饋方案</small><strong>{r.plan}</strong></div><div><small><Mark icon="pay"/>付款方式</small><strong>{r.pay}</strong></div></div>
 <div className="rwline"><span>{switching?"方案 App":"查詢 App"}　{app}</span><b>約 {r.value.toLocaleString()} {r.unit==="現金"?"元":r.unit}</b></div>
 </>}
 <p>{r.custom&&<b>自訂規則　</b>}{r.valid?r.note:"查詢日期不在資料有效期間，請查看銀行公告。"}</p>
 {!r.custom&&r.id==="ts"&&switching&&r.valid&&r.rate>0&&<p>在 Richart Life 切換權益。每日限一次，以當天 23:59 的方案計算。{!opt.level&&" Level 2 符合條件時最高 "+compare(shop,who,+amount,{...opt,level:true},day).find(x=>x.id==="ts")?.rate+"%。"}</p>}
 {!r.custom&&r.id==="ts"&&r.valid&&r.rate>0&&["cv","othercv"].includes(shop.type)&&<details>
 <summary>比較超商付款方式</summary>
 <div className="rwline"><span>台新 Pay · Pay著刷</span><b>{opt.level?3.8:1.3}%</b></div>
 {shop.type==="cv"&&<div className="rwline"><span>台新 Pay · 天天刷</span><b>{opt.level?3.3:1.3}%</b></div>}
 <div className="rwline"><span>LINE Pay、全盈＋PAY、實體卡</span><b>0%</b></div>
 <a href="https://mkpcard.taishinbank.com.tw/tscccms/promotion/detail/WM_20251230213526683" target="_blank" rel="noreferrer">四大超商活動</a></details>}
 <div className="rwline rwsource"><small>查詢有效至 {r.end}</small>{link(r.id)}</div>

 </div>})}
 </>}
 <p>規則自 {verified} 起適用，2026-12-26 複核。依單筆估值排序，各銀行點數用途不同，未換算現金價值。未含領券、限量登錄、海外手續費及未確認優惠。到期後暫停推薦。</p>
 </section>
}
