"use client";
import {useEffect,useState} from "react";
import baseline from "./offerBaseline.json";
import {cards} from "./rewardRules";
import {diffOffer,lastVerified,offerCards,offerIds,type Offer,type OfferCard} from "./offerWatch";

type Entry={at:string,offer:Offer};
type Saved={seen:Partial<Record<OfferCard,Entry>>,checked:Partial<Record<OfferCard,Entry>>};
const store="familytool.offers.v1";
const base=baseline as {at:string,offers:Record<OfferCard,Offer>};
const day=(at:string|Date=new Date())=>new Date(at).toLocaleDateString("sv-SE",{timeZone:"Asia/Taipei"});
function read():Saved{
 try{
  const x=JSON.parse(localStorage.getItem(store)||"{}")||{};
  return {seen:x.seen??{},checked:x.checked??{}};
 }catch{return {seen:{},checked:{}}}
}
function write(x:Saved){try{localStorage.setItem(store,JSON.stringify(x))}catch{/* Checked again on the next visit. */}}
let running:Promise<boolean>|null=null;
/** One request per device per day. A failed card is tried again on the next visit. */
function check(){
 return running??=(async()=>{
  try{
   const response=await fetch("/api/card-offers",{cache:"no-store"});
   if(!response.ok)return false;
   const {offers}=await response.json() as {offers:Partial<Record<OfferCard,Offer>>};
   const saved=read(),at=new Date().toISOString();
   for(const id of offerCards){const offer=offers[id];if(offer)saved.seen[id]={at,offer}}
   write(saved);
   return offerCards.every(id=>offers[id]);
  }catch{return false}
  finally{running=null}
 })();
}
const changesOf=(saved:Saved,id:OfferCard,today:string)=>{
 const seen=saved.seen[id];
 if(!seen||seen.at<base.at)return [];
 const mine=saved.checked[id];
 return diffOffer(mine&&mine.at>base.at?mine.offer:base.offers[id],seen.offer,today);
};
export default function OfferNotice({brief=false}:{brief?:boolean}){
 const [saved,setSaved]=useState<Saved|null>(null);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  let active=true;
  const now=read(),today=day();
  setSaved(now);
  if(offerCards.every(id=>now.seen[id]&&day(now.seen[id].at)===today))return;
  check().then(ok=>{if(active){setSaved(read());setFailed(!ok)}});
  return ()=>{active=false};
 },[]);
 if(!saved)return null;
 const today=day();
 const changed=offerCards.map(id=>({id,changes:changesOf(saved,id,today)})).filter(x=>x.changes.length);
 if(brief)return changed.length?<a href="/cards#rewards" className="block rounded-xl border border-violet-200 bg-violet-50 p-4 font-bold text-violet-900">
  信用卡權益有異動：{changed.map(x=>cards[x.id][0]).join("、")}。請核對銀行公告。</a>:null;
 const dates=offerCards.map(id=>saved.seen[id]?.at??"").sort();
 const last=dates[0]?day(dates[0]):"";
 function confirm(id:OfferCard){
  const next=read(),seen=next.seen[id];
  if(!seen)return;
  next.checked[id]={at:new Date().toISOString(),offer:seen.offer};
  write(next);setSaved(next);
 }
 return <details className="rwoffers" open={changed.length>0||undefined}>
 <summary>{changed.length?`權益異動提醒 · ${changed.length} 張卡待核對`:failed?"權益異動檢查 · 今天未能完成":last?"權益異動檢查 · 沒有新異動":"權益異動檢查中…"}</summary>
 {changed.map(({id,changes})=><div key={id} className="rwoffer">
  <b>{cards[id][0]}</b>
  {changes.map(c=><div key={c.title}><p>{c.title}</p>{c.details.length>0&&<ul>{c.details.map(x=><li key={x}>{x}</li>)}</ul>}</div>)}
  <div className="rwflex"><a href={cards[id][3]} target="_blank" rel="noreferrer">銀行公告</a>
  <a href={"https://pay.elggum.com/cards/"+offerIds[id]+"/"} target="_blank" rel="noreferrer">資料來源</a>
  <button type="button" onClick={()=>confirm(id)}>已核對，不再提醒</button></div>
 </div>)}
 {changed.length>0&&<p>這些異動尚未套用到試算。核對後可在「回饋規則管理」自訂，或請人更新工具規則。</p>}
 {failed&&<p>暫時無法取得部分資料，試算照常使用工具內的規則。{last?`上次全部檢查成功：${last}。`:"尚未全部檢查成功過。"}</p>}
 {!failed&&last&&<p>上次檢查：{last}。各卡來源最後查證：{offerCards.map(id=>cards[id][0]+" "+lastVerified(saved.seen[id]!.offer)).join("、")}。</p>}
 <p>資料來源：<a href="https://pay.elggum.com" target="_blank" rel="noreferrer">台灣支付優惠站</a>（CC BY 4.0），可能有誤或延遲，以銀行公告為準。</p>
 </details>;
}
