"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import Cards from "./Cards";
import { book, type Bill } from "./model";
import "./cards.css";

export default function Page(){
  const [initial,setInitial]=useState<{rows:Bill[],owner:string,revision:number}>();
  const [error,setError]=useState("");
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
  return <Cards owner={owner} initial={initial.rows} save={async rows=>{
    const table=supabase.from("card_books");
    const query=revision
      ? table.update({bills:rows,revision:revision+1}).eq("owner",owner).eq("revision",revision)
      : table.insert({owner,bills:rows});
    const {error}=await query.select("revision").single();
    if(error) throw error;
    setInitial({owner,rows,revision:revision+1});
  }}/>;
}