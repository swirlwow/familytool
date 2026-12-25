"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import Cards from "./Cards";
import { WORKSPACE_ID } from "@/lib/appConfig";
import type { LinkedBill } from "@/lib/card-link";
import { book, key, type Bill } from "./model";
import "./cards.css";

export default function Page(){
  const [initial,setInitial]=useState<{rows:Bill[],owner:string,revision:number}>();
  const [error,setError]=useState("");
  const [dues,setDues]=useState<Record<string,string>>({});
  useEffect(()=>{
    // Only fills in missing dates, so the card book still opens when this fails.
    let active=true;
    async function load(){
      if(!WORKSPACE_ID)return;
      const response=await fetch("/api/bills?"+new URLSearchParams({workspace_id:WORKSPACE_ID,scope:"reminders"}),{cache:"no-store"});
      if(!response.ok)return;
      const {data}=await response.json() as {data:LinkedBill<{due_date:string|null}>[]};
      if(active)setDues(Object.fromEntries(data.flatMap(b=>b.card&&!b.card.due&&b.due_date?[[key(b.card),b.due_date]]:[])));
    }
    load().catch(()=>{});
    return ()=>{active=false};
  },[]);
  useEffect(()=>{
    let active=true;
    async function load(){
      const {data:{user}}=await supabase.auth.getUser();
      if(!user) throw Error();
      const {data,error}=await supabase.from("card_books").select("revision,bills").eq("owner",user.id).maybeSingle();
      if(error) throw error;
      if(active) setInitial({rows:book.parse(data?.bills??[]),revision:data?.revision??0,owner:user.id});
    }
    load().catch(()=>{if(active)setError("無法讀取信用卡帳務，請確認登入狀態與資料表設定後重新整理。")});
    return ()=>{active=false};
  },[]);
  if(!initial) return <p role="status">{error||"讀取帳單中…"}</p>;
  const {owner,revision}=initial;
  return <Cards dues={dues} owner={owner} initial={initial.rows} save={async rows=>{
    const table=supabase.from("card_books");
    const query=revision
      ? table.update({bills:rows,revision:revision+1}).eq("owner",owner).eq("revision",revision)
      : table.insert({owner,bills:rows});
    const {error}=await query.select("revision").single();
    if(error) throw error;
    setInitial({owner,rows,revision:revision+1});
  }}/>;
}