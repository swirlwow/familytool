"use client";
import Rewards from "./Rewards";
import {useRef,useState,useEffect} from "react";
import {useModalGuard} from "@/hooks/useModalGuard";
import {book,key,credit,rolledOver,totals,type Bill} from "./model";

const money=(n:number)=>"$"+n.toLocaleString("zh-TW");
const fields={total:"本期應繳",minimum:"最低應繳",interest:"循環利息",fee:"違約金",future:"未到期分期"};
const labels={plan:"預計繳款",paid:"實際繳款"};
const today=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Taipei"});
type Editor={b:Bill,kind:"bill"|"plan"|"paid",index?:number};


const views={me:"我的信用卡",husband:"先生信用卡"};
type View=keyof typeof views;
function Merchant({label}:{label:string}){
  const short=label.normalize("NFKC").replace(/\s+/g," ").trim()
    .replace(/(TAIPEI|SINGAP|SEOUL)$/i,"")
    .replace(/^元大人壽保險股份有限公司LV$/,"元大人壽")
    .replace(/^全球人壽 700004$/,"全球人壽")
    .replace(/^PCHOME1$/,"PChome")
    .replace(/^GOOGLE\*CLOUD .+$/,"Google Cloud")
    .replace(/^SHOPEEPAY \(FOR SHOPEE\)$/,"ShopeePay")
    .replace(/^樂購蝦皮-/,"蝦皮 · ")
    .replace(/^全家-TS\*台新PAY$/,"全家 · 台新 Pay");
  if(!short||short===label)return <>{label}</>;
  return <details className="ccmerchant"><summary>{short}</summary><small>{label}</small></details>;
}

function StatementDetails({b}:{b:Bill}) {
  const entries=b.items.map(([raw,amount])=>{
    const date=raw.match(/^\d{2}\/\d{2}/)?.[0]??"";
    const text=raw.slice(date.length).trim();
    const term=text.match(/第\s*0*(\d+)\/0*(\d+)期/);
    const label=term?text.replace(term[0],"").replace(/\s*\/TW$/,"").trim():text;
    return {date,label,amount,term:term?term[1]+"/"+term[2]+" 期":""};
  });
  const groups=[
    {title:"本期分期",rows:entries.filter(x=>x.term)},
    {title:"消費與其他交易",rows:entries.filter(x=>!x.term)}
  ];
  return <details className="ccstatement">
    <summary>帳單明細與分期</summary>
    <dl>{(["interest","fee","future"] as const).map(k=>
      <div key={k}><dt>{fields[k]}</dt><dd>{b[k]===null?"待確認":money(b[k])}</dd></div>
    )}</dl>
    {b.description&&<details className="ccmemo"><summary>上期帳款與備註</summary><p>{b.description}</p></details>}
    {groups.map(({title,rows})=>rows.length>0&&
      <table key={title}>
        <caption>{title}<small>{rows.length} 筆</small></caption>
        <colgroup><col/><col/><col/></colgroup>
        <thead><tr><th>日期</th><th>項目</th><th>金額</th></tr></thead>
        <tbody>{rows.map(({date,label,amount,term},i)=>
          <tr key={i}><td>{date||"—"}</td><td><Merchant label={label}/>{term&&<span>{term}</span>}</td>
          <td className={amount<0?"credit":""}>{amount<0?"−"+money(-amount):money(amount)}</td></tr>
        )}</tbody>
      </table>
    )}
  </details>;
}
export default function Cards({initial,save,husbandCards=[],dues={},owner="local"}:{owner?:string,dues?:Record<string,string>,initial:Bill[],husbandCards?:string[],save:(rows:Bill[])=>Promise<void>}){
 const [rewards,setRewards]=useState(false);
 useEffect(()=>{
   const change=()=>setRewards(location.hash==="#rewards");
   change();
   window.addEventListener("hashchange",change);
   return ()=>window.removeEventListener("hashchange",change);
 },[]);
 const [rows,setRows]=useState(initial);
 const [asked]=useState(()=>new URLSearchParams(typeof location==="undefined"?"":location.search));
 const [month,setMonth]=useState(()=>/^\d{4}-(0[1-9]|1[012])$/.test(asked.get("month")??"")?asked.get("month")!:initial.map(b=>b.month).sort().pop()||today().slice(0,7));
 const [edit,setEdit]=useState<Editor>();
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const dialog=useRef<HTMLDialogElement>(null);
 const [view,setView]=useState<View>(asked.get("holder")==="husband"?"husband":"me");
 const current=rows.filter(b=>b.month===month&&b.holder===view);
 const [holder,setHolder]=useState<Bill["holder"]>("me");
 const [cardName,setCardName]=useState("");
 const names=Array.from(new Set([...(holder==="husband"?husbandCards:[]),...rows.filter(b=>b.holder===holder).map(b=>b.name)]));
 const sums=totals(current);
 const touched=useRef(false);
 function closeEditor(){dialog.current?.close();setEdit(undefined);setError("")}
 const requestClose=useModalGuard({open:!!edit,isDirty:()=>touched.current,onClose:closeEditor,busy});
 function open(e:Editor){touched.current=false;setHolder(e.b.holder);setCardName(e.b.name);setError("");setEdit(e);dialog.current?.showModal()}
 async function commit(next:Bill[],period:string){
   if(!book.safeParse(next).success){setError("請確認金額、月份及卡片名稱，同月同卡不可重複。");return}
   setBusy(true);setError("");
   try{await save(next);setRows(next);setMonth(period);if(edit?.kind==="bill")setView(holder);dialog.current?.close();setEdit(undefined)}
   catch{setError("儲存失敗，請確認連線或重新整理以取得最新資料。")}
   finally{setBusy(false)}
 }
 function update(b:Bill,updated:Bill){
   const next=rows.includes(b)?rows.map(r=>r===b?updated:r):[...rows,updated];
   return commit(next,updated.month);
 }
 const existing=edit?.index===undefined?undefined:edit.b.payments[edit.index];
 const blank:Bill={holder:view,month,name:"",total:0,minimum:null,due:"",fee:null,future:null,interest:null,description:"",payments:[],items:[]};
 if(rewards)return <Rewards rows={rows} owner={owner} start={view} onBack={h=>{setView(h);location.hash="cards"}}/>;
 return <section className="ccbook">
 <header><h1><svg width="24" height="24" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h5"/></svg>信用卡管理</h1><button onClick={()=>{location.hash="rewards"}}>消費回饋查詢</button><input aria-label="帳單月份" type="month" value={month} onChange={e=>setMonth(e.target.value)}/>
 <button disabled={busy} className="primary" onClick={()=>open({b:blank,kind:"bill"})}>＋ 新增帳單</button></header>
 <nav className="ccviews" aria-label="持卡人">{(Object.keys(views) as View[]).map(v=>
 <button key={v} aria-pressed={view===v} onClick={()=>{setView(v);setError("")}}>{views[v]}</button>)}</nav>
 <div className="ccsummary">{([["本期應繳",sums.total],["預計繳款",sums.plan],["實際繳款",sums.paid],["帳單未繳",sums.balance]] as const).map(([label,n])=><div key={label}>{label}<strong>{money(n)}</strong></div>)}</div>
 {credit(current)>0&&<p className="cccredit">溢繳餘額 {money(credit(current))}，不抵扣其他卡片。</p>}
 <p>僅實際繳款會扣抵帳單。未到期分期另列。</p>
 {view==="husband"&&husbandCards.length>0&&<div className="ccchoices">{husbandCards.map(name=>{
   const found=current.find(b=>b.name===name);
   return <button key={name} disabled={busy} onClick={()=>open({b:found??{...blank,name},kind:"bill"})}>{name} · {found?"編輯":"新增"}帳單</button>
 })}</div>}
 {error&&!edit&&<p role="alert">{error}</p>}

 {!current.length&&<div className="ccempty"><p>{view==="husband"?"先生":"我"}本月尚無帳單</p>
 <button onClick={()=>open({b:blank,kind:"bill"})}>＋ 新增{view==="husband"?"先生":"我的"}帳單</button></div>}
 {current.map(b=>{
   const t=totals([b]);
   const bank=b.name.includes("玉山")?"esun":b.name.includes("富邦")?"fubon":b.name.includes("台新")?"taishin":b.name.includes("國泰")?"cathay":b.name.includes("永豐")?"sinopac":"other";
   const suffix=b.name.match(/\s*·\s*(\d{4})$/);
   return <article key={key(b)} className="ccbank" data-bank={bank}>
   <header className="ccbankhead"><span className="rwmini" aria-hidden="true"/>
     <h2>{suffix?b.name.slice(0,suffix.index):b.name}{suffix&&<span>•••• {suffix[1]}</span>}</h2>
     <button onClick={()=>open({b,kind:"bill"})}>編輯帳單</button>
   </header>
   <div className="ccnumbers">{[t.total,t.plan,t.paid,t.balance].map((n,i)=><div key={i}>{["本期應繳","預計繳款","實際繳款","帳單未繳"][i]}<strong>{money(n)}</strong></div>)}</div>
   {credit([b])>0&&<p className="cccredit">{b.total<0?"結帳溢繳":"繳款後溢繳"} {money(credit([b]))}</p>}
   {t.balance>0&&rolledOver(b,rows)&&<p>已併入下期，未繳餘額請以最新一期帳單為準。</p>}
   <p>截止日 {b.due||(dues[key(b)]?dues[key(b)]+"（取自帳單管理）":"待確認")}　最低應繳 {b.minimum===null?"待確認":money(b.minimum)}</p>
   <StatementDetails b={b}/>
   {b.payments.map((p,i)=><div className="ccrow" key={i}>
   <b className={p.kind}>{labels[p.kind]}</b><span>{p.date||"日期待補"}　{p.note}</span><strong>{money(p.amount)}</strong>
   <button disabled={busy} onClick={()=>open({b,index:i,kind:p.kind})}>編輯</button>
   {p.kind==="plan"&&<button disabled={busy} onClick={()=>open({b,index:i,kind:"paid"})}>確認實繳</button>}
   </div>)}
   <footer>{(["plan","paid"] as const).map(kind=><button disabled={busy} key={kind} onClick={()=>open({b,kind})}>＋ {labels[kind]}</button>)}</footer>
   </article>
 })}

 <footer><button disabled={busy} onClick={()=>{
   const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(rows)],{type:"application/json"}));a.download="信用卡帳務.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 }}>匯出全部帳單</button>
 <label>匯入帳單（僅新增）<input type="file" accept=".json" disabled={busy} onChange={async e=>{
   const f=e.target.files?.[0];e.target.value="";if(!f)return;
   try{
     const raw=JSON.parse(await f.text());
     const fallback=view;
     const data=book.parse(Array.isArray(raw)?raw.map(b=>({holder:fallback,...b})):raw);
     const add=data.filter(b=>!rows.some(r=>key(r)===key(b)));
     if(!add.length){setError("沒有新帳單，同月同卡已略過。");return}
     const mine=add.filter(b=>b.holder==="me").length;
     if(confirm("新增我的 "+mine+" 張、先生 "+(add.length-mine)+" 張帳單？已存在的帳單將保留。")){
       const target=add.find(b=>b.holder===view)??add[0];
       await commit([...rows,...add],target.month);
       setView(target.holder);
     }
   }catch{setError("無法匯入，請使用信用卡帳務 JSON 檔。")}
 }}/></label></footer>
 <dialog ref={dialog} onInput={()=>{touched.current=true}} onCancel={e=>{e.preventDefault();requestClose()}}
  // Browsers may force a repeated Esc through; reopen so the draft is not lost.
  onClose={()=>{if(edit&&!dialog.current?.open)dialog.current?.showModal()}}>
 {edit&&<form onSubmit={e=>{
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    const str=(k:string)=>String(data.get(k)??"").trim();
    const {b,index,kind}=edit;
    const next={...b};
    if(kind==="bill"){
      Object.assign(next,{holder,name:cardName.trim(),month:str("month"),due:str("due"),description:str("description")});
      for(const k of Object.keys(fields))Object.assign(next,{[k]:str(k)?Number(str(k)):null});
    }else{
      next.payments=[...b.payments];
      next.payments[index??next.payments.length]={kind,date:str("date"),note:str("note"),amount:Number(str("amount"))};
    }
    void update(b,next)
 }}>
 <h2>{edit.kind==="bill"?"帳單資料":views[edit.b.holder]+" · "+edit.b.name+" · "+labels[edit.kind]}</h2>
 {edit.kind==="bill"?<>
 <label>持卡人<select value={holder} onChange={e=>{setHolder(e.target.value as Bill["holder"]);if(!rows.includes(edit.b))setCardName("")}}>
 <option value="me">我</option><option value="husband">先生</option></select></label>
 <label>卡片名稱與末四碼<input required name="name" list="knownCards" placeholder="選擇既有卡片或輸入新卡名" value={cardName} onChange={e=>setCardName(e.target.value)}/></label>
 <datalist id="knownCards">{names.map(n=><option key={n} value={n}/>)}</datalist>
 <label>帳單月份<input required type="month" name="month" defaultValue={edit.b.month}/></label>
 <label>繳款截止日<input type="date" name="due" defaultValue={edit.b.due||dues[key(edit.b)]||""}/></label>
 {(Object.keys(fields) as (keyof typeof fields)[]).map(k=><label key={k}>{fields[k]}<input type="number" min={k==="total"?undefined:0} required={k==="total"} name={k} defaultValue={edit.b[k]??""}/></label>)}
 <p>若帳單顯示溢繳，請在本期應繳輸入負數。</p>
 <label>消費及分期備註<textarea name="description" defaultValue={edit.b.description}/></label>
 </>:<>
 <label>{edit.kind==="paid"?"實際":"預計"}繳款日期<input name="date" type="date" max={edit.kind==="paid"?today():undefined} defaultValue={existing?.kind===edit.kind?existing.date:edit.kind==="paid"?today():""}/></label>
 <label>金額<input type="number" name="amount" required min="1" defaultValue={existing?.amount}/></label>
 <label>繳款方式或備註<input name="note" defaultValue={existing?.note}/></label>
 {existing?.kind==="plan"&&edit.kind==="paid"&&<p>儲存後會將這筆預計改為實繳，請確認實際日期及金額。</p>}
 </>}
 {error&&<p role="alert">{error}</p>}
 <footer>{existing&&existing.kind===edit.kind&&<button disabled={busy} type="button" onClick={()=>{
 if(confirm("刪除這筆繳款紀錄？"))void update(edit.b,{...edit.b,payments:edit.b.payments.filter((_,i)=>i!==edit.index)})
 }}>刪除紀錄</button>}
 <button type="button" disabled={busy} onClick={closeEditor}>取消</button>
 <button disabled={busy} className="primary">儲存</button></footer>
 </form>}
 </dialog>
 </section>
}
