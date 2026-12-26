export const cards={
 ts:["台新 Richart","台新 Point","Richart Life","https://web.taishinbank.com.tw/TSB/personal/credit/intro/overview/cg047/card001/"],
 es:["玉山 U Bear","現金","玉山 Wallet","https://www.esunbank.com/zh-tw/personal/credit-card/intro/bank-card/u-bear"],
 mo:["富邦 momo","現金","Fubon+","https://www.fubon.com/banking/personal/credit_card/all_card/momo/momo.htm"],
 da:["永豐 DAWHO 大戶","現金","DAWHO","https://bank.sinopac.com/sinopacBT/webevents/dawho/about/card/"],
 co:["富邦 Costco 聯名卡","好多金","Fubon+","https://www.fubon.com/banking/Personal/credit_card/all_card/Costco/costco.htm"],
 cu:["國泰世華 CUBE","小樹點","CUBE App","https://www.cathay-cube.com.tw/cathaybk/personal/product/credit-card/cards/cube-list"]
};
export type Card=keyof typeof cards;
export const own:Record<"me"|"husband",Card[]>={me:["ts","es","mo","da"],husband:["ts","co","cu"]};
export const catalog=[
 ["超商超市","cv","7-ELEVEN|7-11|統一超商|小七","全家|FamilyMart"],
 ["超商超市","othercv","萊爾富|Hi-Life","OK 超商|OKmart"],
 ["超商超市","px","全聯|PX Pay","大全聯"],
 ["超商超市","costco","好市多門市|Costco","好市多線上|Costco線上","好市多自助加油|Costco加油"],
 ["手搖咖啡","drink","50嵐|五十嵐","得正","五桐號","龜記","UG TEA","叮哥茶飲","CAFE!N","%Arabica","COMPOSE COFFEE"],
 ["手搖咖啡","tea","迷客夏","烏弄","星巴克","路易莎","可不可","一沐日"],
 ["餐飲外送","meal","一般餐廳|餐飲","必勝客","肯德基","麥當勞"],
 ["餐飲外送","delivery","Uber Eats","foodpanda|熊貓"],
 ["網路購物","shop","蝦皮|Shopee","momo|富邦媒","PChome|PChome24h","酷澎|Coupang","淘寶","Amazon","博客來"],
 ["交通加油","traffic","中油直營|台灣中油","全國加油","高鐵","台鐵","Uber 叫車|Uber","LINE GO","台灣大車隊"],
 ["藥妝生活","drug","寶雅|POYA","屈臣氏","康是美","丁丁藥局","大樹藥局","杏一"],
 ["服飾百貨","mall","UNIQLO","GU","ZARA","NET","漢神巨蛋","夢時代","新光三越","IKEA","宜得利","特力屋"],
 ["數位訂閱","ai","ChatGPT|OpenAI","Claude|Anthropic","Canva","Notion","Perplexity","Gemini|Google One"],
 ["遊戲影音","media","Steam","Nintendo","PlayStation","Netflix","Disney+","YouTube"],
 ["海外旅遊","travel","海外實體|國外實體","海外網購|國外網購","Agoda","Booking.com","Klook","KKday","Airbnb","指定航空公司|星宇航空|長榮航空|中華航空"],
 ["保費分期","insurance","保費一次付清|保險|人壽","保費分期"],
 ["行動支付","pay","LINE Pay","全盈＋PAY","台新 Pay","街口支付","icash Pay","全支付","Apple Pay","Google Pay"],
 ["家庭繳費","bill","水電瓦斯|水費|電費|瓦斯費","電信費|網路費","管理費|智生活","停車費","學費|教育","稅款|繳稅","醫療費"]
].flatMap(([category,type,...names])=>names.map(raw=>({category,type,name:raw.split("|")[0],aliases:raw.split("|")})));
export type Shop=typeof catalog[number];
export const norm=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[\s－-]/g,"");
export const defaults={level:false,cube:"2",daw:"0",paper:false,debit:false,holiday:false,sub:0,web:0,bonus:0,mo:0,gas:0};
export type Options=typeof defaults;
export const verified="2026-12-23";
const floor=(v:number)=>Math.floor(v+1e-8);
export const deadlines:Record<Card,string>={ts:"2027-12-31",es:"2027-02-28",da:"2027-06-30",cu:"2027-06-30",co:"2027-12-31",mo:"2026-12-31"};
export function dueRules(who:keyof typeof own,day:string){
 const rules=own[who].map(id=>({id,label:cards[id][0]+(id==="mo"?" 店外及保費":""),end:deadlines[id]}));
 rules.push({id:"ts",label:"台新 Chill刷 2.0 指定通路",end:"2027-03-31"});
 if(who==="me")rules.push({id:"mo",label:"momo 通路加碼上限（結帳月）",end:"2027-01-31"});
 return rules.filter(x=>Date.parse(x.end)-Date.parse(day)<=30*86400000).sort((a,b)=>a.end.localeCompare(b.end));
}
export function compare(shop:Shop,who:keyof typeof own,amt:number,opt:Options,day:string){
 const {type:t,name:n}=shop;
 const is=(...ns:string[])=>ns.includes(n);
 const kind=(...ts:string[])=>ts.includes(t);
 const abroad=is("海外實體","海外網購");
 const online=kind("shop","ai","media","delivery")||(t==="travel"&&!abroad)||is("高鐵","Uber 叫車","LINE GO");
 const direct=online?"官網或 App 直接綁卡":"直接刷卡";
 const offer=(id:Card)=>{
   let plan="免切換",pay=direct,rate=0,note="",unit=cards[id][1],end=deadlines[id],limit=Infinity,base=0,excluded=false;
   const set=(r:number,p:string,m:string,info:string)=>{rate=r;plan=p;pay=m;note=info};
   const ordinary="限符合一般消費資格，排除代收、分期及小額支付等。";
   const general=!kind("bill","costco","insurance","cv","othercv","px","pay","tea","drink")&&!is("肯德基","麥當勞");
   if(id==="ts"){
     const ts=(r:number,p:string,m:string,info:string)=>set(opt.level?r:1.3,p,m,info+(opt.level?"":" 未確認 Level 2，按 Level 1 試算。"));
     if(kind("cv","othercv")){
       if(amt>3000)note="超商台新 Pay 單筆上限 3,000 元。";
       else ts(3.8,"Pay著刷","台新 Pay 付款碼","在 Richart Life 開啟台新 Pay，選 Richart 卡並出示付款碼。帳單認 TS＊。超商 LINE Pay、實體卡不回饋；排除代收、儲值、菸品。"+(t==="cv"?" Level 2 也可天天刷搭台新 Pay 享 3.3%。":""));
     }else if(t==="px"){excluded=true;note="全聯、大全聯含線上交易均排除。"}
     else if(t==="costco")note="請確認好市多可用卡別。";
     else if(t==="insurance"){
       if(n==="保費分期")note="零利率分期無點數。請先查看保費活動及登錄期限。";
       else if(opt.holiday&&opt.level) set(2,"假日刷","保險公司直接扣繳","以銀行認列的節假日扣款為準，排除不適用保費。");
       else set(1.3,"免切換","保險公司直接扣繳","限合格保費一次付清，排除躉繳、投資型、國外及零利率分期。");
     }else if(is("台新 Pay","康是美","NET","IKEA","新光三越","麥當勞","大樹藥局"))
       ts(3.8,"Pay著刷",is("麥當勞","大樹藥局")?"台新 Pay 內選 TWQR":"台新 Pay 付款碼","限支援門市。TWQR 交易須從 Richart Life 台新 Pay 介面發起。");
     else if(day>="2027-01-01"&&day<="2027-03-31"&&is("路易莎","可不可","一沐日")){
       end="2027-03-31";ts(10,"Chill刷","LINE Pay 或直接刷卡","限指定獨立門市，商場代收、外送不適用。");
     }else if(is("LINE Pay","全盈＋PAY")||t==="tea")ts(2.3,"Pay著刷",t==="tea"?"LINE Pay":n,"限一般消費，排除超商、繳費及小額支付，先確認門市支援。");
     else if(t==="drink"||is("Netflix","Disney+")){
       end="2027-03-31";
       ts(t==="drink"?10:5,"Chill刷",t==="drink"?"LINE Pay 或直接刷卡":"官網直接綁卡","限指定獨立門市或官網，商場代收、外送不適用。");
     }else if(kind("traffic","drug")||is("管理費")){
       ts(3.3,"天天刷",is("管理費")?"智生活 App 直接綁卡":direct,is("管理費")?"僅限智生活合格交易，不含一般轉帳。":"中油限直營，勿用中油 Pay。叫車限指定國內通路。");

     }else if(kind("meal","delivery"))ts(3.3,"好饗刷",direct,"限臺灣合格餐飲，排除小額支付、商場代收及餐券。外送限指定平台臺幣交易。");
     else if(t==="mall")ts(3.3,"大筆刷",direct,"限指定品牌及百貨認列交易，勿透過 LINE Pay。");
     else if(kind("shop","ai","media")&&!is("YouTube","Gemini"))ts(3.3,"數趣刷",direct,"蝦皮限臺灣交易地與臺幣。票券、點數、平台代繳、特店分期不適用。");
     else if(t==="travel")ts(3.3,"玩旅刷",direct,"海外看交易國別或外幣；機票限指定航空直售，訂房由指定平台收款。");
     else if(general||is("Apple Pay","Google Pay"))set(opt.holiday&&opt.level?2:0.3,opt.holiday&&opt.level?"假日刷":"一般消費",t==="pay"?n:direct,ordinary);
   }
   if(id==="es"){
     const basic=(Number(opt.paper)+Number(opt.debit))*0.5;
     if(is("ChatGPT","Gemini","Netflix","Steam","Nintendo","PlayStation")){
       set(10,"指定數位訂閱 · 免切換","原平台直接綁卡","每期共用 100 元，不疊加基本回饋。排除第三方代扣，Gemini 須符合 Google One 或 Google Services 名稱。");
       limit=Math.max(0,100-opt.sub);
     }else if(general||is("LINE Pay","街口支付","全支付","icash Pay","全盈＋PAY")){
       const web=(online||t==="pay"||is("海外網購"))&&opt.paper;
       base=basic;
       set(basic+(web?2:0),web?"網路加碼 · 免切換":"基本回饋 · 免切換",t==="pay"?n:direct,web?"網路加碼 2% 每期上限 150 元，基本回饋另計。排除超商、代繳及小額支付。":"電子帳單、玉山臺幣戶成功自扣各 0.5%；電子帳單另享指定網路加碼。");
       if(web)limit=Math.max(0,150-opt.web);
     }else if(kind("cv","othercv"))note="超商不適用網購加碼，基本回饋未列入比較。";
   }
   if(id==="mo"||id==="co"){
     const co=id==="co";
     if(co&&t==="costco"){
       const gas=n.includes("加油");
       set(n.includes("門市")?2:3,"店內權益 · 免切換",n.includes("線上")?"好市多官網綁卡":"好市多聯名卡直接刷",gas?"加油基本 2%，另加 1% 每期上限 200 好多金。":"限台灣好市多指定交易。");
       if(gas){base=2;limit=Math.max(0,200-opt.gas)}
     }else if(!co&&n==="momo"){
       end="2027-01-31";unit="mo 幣";
       set(3,"momo 通路 · 免切換","momo 直接綁卡","2026/10 至 2027/01 結帳上限 2,000 mo 幣，跨期以實際結帳月為準。LINE Pay 視為店外。");
       limit=Math.max(0,(day<"2026-10-01"?1000:2000)-opt.mo);
     }else if(t==="insurance"){
       if(is("保費分期"))note="在 Fubon+ 的「所有服務」選信用卡，進入「開卡／服務設定」的「保費權益」。最高 12 期零利率，須確認門檻，與回饋擇一。";
       else set(0.5,"保費回饋","保險公司直接扣繳","須選回饋，與零利率分期擇一。結帳前確認 Fubon+ 保費權益。");
     }else if(kind("cv","othercv","px")){excluded=true;note="超商、全聯與大全聯排除。"}
     else if(general)set(1,"店外一般消費",direct,ordinary);
   }
   if(id==="da"&&kind("cv","othercv","px")){excluded=true;note="超商、全聯及大全聯不回饋。"}
   if(id==="da"&&general){
     base=abroad?2:1;
     const extra=Number(opt.daw);
     set(base+extra,"帳戶等級 · 免切換",direct,"國內 1%、國外 2%。完成任務後大戶加 2.5%（每期 400 元）、Plus 加 4%（每期 1,000 元）。分期不適用。");
     if(extra)limit=Math.max(0,(extra===4?1000:400)-opt.bonus);
   }
   if(id==="cu"){
     const fixed=opt.cube==="fixed",next=day>="2027-01-01";
     const wallet="實體卡或 Apple Pay、Google Pay 等";
     // Channels dropped from 2027 stop being recommended after the old period ends.
     const until2026=(...ns:string[])=>!next&&is(...ns);
     const tiered=until2026("淘寶")||is("蝦皮","momo","PChome","酷澎","ChatGPT","Claude","Canva","Notion","Perplexity","Gemini","Netflix","Disney+","YouTube")?"玩數位"
       :until2026("Booking.com","Airbnb")||is("海外實體","Agoda","Klook","KKday","高鐵","Uber 叫車","台灣大車隊","指定航空公司")?"趣旅行"
       :is("一般餐廳","必勝客","肯德基","麥當勞","Uber Eats","foodpanda","漢神巨蛋","夢時代","新光三越","屈臣氏","康是美")?"樂饗購":"";
     const flat=is("全聯","大全聯","全支付")?"全支付"
       :is("全家","中油直營")||until2026("IKEA")?"集精選"
       :is("7-ELEVEN","萊爾富")?"台塑家":"";
     if(until2026("淘寶","Booking.com","Airbnb","IKEA")&&!fixed)end="2026-12-31";
     if(fixed){
       if(general)set(n==="海外實體"?2.5:1.2,"固定回饋",direct,"固定回饋期間不得切換其他方案，僅已啟用者選用。超商、全聯等排除項目不回饋。");
     }else if(tiered){
       const extra=n==="YouTube"?"限 YouTube Premium。":n==="Uber 叫車"||n==="台灣大車隊"?"限短程叫車，不含機場接送與長租。":n==="指定航空公司"?"限指定航空臨櫃、官網或 App 購票。":t==="meal"?"不含餐券。":t==="mall"?"不含店中櫃。":n==="PChome"?"不含儲值與電子票券。":"";
       set(Number(opt.cube),tiered,online?"官網或 App 綁 CUBE 卡":wallet,extra+"須先在 CUBE App 切換方案並確認等級，排除第三方支付代收。");
     }else if(flat==="全支付"){
       set(2,flat,n==="全聯"?"全支付或 PXPay 綁 CUBE 卡":"全支付綁 CUBE 卡","須先在 CUBE App 切換到全支付方案。排除菸酒、禮券、儲值、繳費及繳稅"+(n==="全支付"?"，限國內合作通路。":"。"));
     }else if(flat){
       set(2,flat,wallet,"須先在 CUBE App 切換到"+flat+"方案，限實體門市"+(kind("cv","othercv")?"，排除菸品、代收代售、禮券及第三方支付。":"。"));
     }else if(general)set(0.3,"一般消費",direct,"此通路不在 CUBE 指定方案內。");
     else if(t==="othercv"){excluded=true;note="此超商不在 CUBE 指定方案內。"}
     if(!fixed&&(tiered||flat)&&day>="2027-03-01")note+="2027/3/1 起，每月適用方案回饋的刷卡金額上限改為信用額度加 20 萬元。";
   }
   const valid=day>=verified&&day<=end;
   let value=floor(amt*base/100)+Math.min(limit,floor(amt*(rate-base)/100));
   if(!valid)value=0;
   if(Number.isFinite(limit))note+=" 本次可用回饋額度 "+limit+"（未扣除未入帳交易）。";
   return {id,plan,pay,rate,note:note||"未確認此通路的適用資格，請查銀行公告。",unit,end,valid,value,excluded};
 };
 return own[who].map(offer).sort((a,b)=>b.value-a.value||Number(b.valid)*b.rate-Number(a.valid)*a.rate);
}