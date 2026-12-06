// drive the REAL spinEvent.js against an in-memory System store: simulate the whole event and count rewards
const Module=require('module');const orig=Module._load;
const store=new Map();
const System={findOne:(q)=>({lean:async()=>store.has(q.key)?{key:q.key,value:JSON.parse(store.get(q.key))}:null}),
 updateOne:async(q,u)=>{if(u.$set)store.set(q.key,JSON.stringify(u.$set.value))},
 findOneAndUpdate:(q,u)=>({lean:async()=>{const cur=store.has(q.key)?JSON.parse(store.get(q.key)):{n:0};cur.n=(cur.n||0)+((u.$inc||{})['value.n']||0);store.set(q.key,JSON.stringify(cur));return{key:q.key,value:cur}}})};
Module._load=function(r,p,...a){if(/models\/System$/.test(r))return System;if(/\.\/spinWheel$/.test(r))return{};return orig.call(this,r,p,...a)};
const se=require('/home/claude/whatsapp-bot/core/rpg/systems/cards/spinEvent.js');
const RealDate=Date;let NOW=RealDate.UTC(2026,11,6,11,0,0);
global.Date=class extends RealDate{constructor(...a){if(a.length)super(...a);else super(NOW)}static now(){return NOW}};
Date.UTC=RealDate.UTC;
const seed=Number(process.argv[2]||1);let st=seed*2654435761%4294967296;const rnd=()=>{st=(st*1664525+1013904223)%4294967296;return st/4294967296};
Math.random=rnd;
const PL=40,G=3,cardOf=(id)=>({id,name:id}),grant=async()=>({});
(async()=>{
 const END=RealDate.UTC(2026,11,31,23,59,59);const log=[];let spins=0,tokens=0,over=false;
 const diurnal=(h)=>0.35+0.9*Math.exp(-((h-19)**2)/18)+0.25*Math.exp(-((h-12)**2)/20);
 for(;NOW<END+3600000*3;NOW+=600000){ // 10-minute ticks
   const hr=new RealDate(NOW).getUTCHours();
   // per tick: spawns across G GCs (avg 1 per 20min per GC -> 0.5 per 10 min) scaled by activity
   for(let gc=0;gc<G;gc++){ if(rnd()<0.5*diurnal(hr)/0.8*0.8){ const pl='p'+Math.floor(rnd()*PL); const r=await se.onClaim({senderJid:pl,chatId:'gc'+gc,prefix:'.'}); if(r.kinds.includes('spin'))tokens++; }}
   // players spin when they hold tokens (random order)
   for(let k=0;k<4;k++){const pl='p'+Math.floor(rnd()*PL);const r=await se.spin({senderJid:pl,name:pl,cardOf,grant,prefix:'.'});
     if(r.out){spins++;if(r.out.tier){log.push([NOW,pl,r.out.tier,r.legendary?'LEG':r.out.via]);}}}
 }
 const t5=log.filter(x=>x[2]==='5'),t6=log.filter(x=>x[2]==='6');
 const d=(t)=>new RealDate(t).toISOString().slice(5,16);
 const winners=log.map(x=>x[1]);
 console.log('seed',seed,'| tokens dropped',tokens,'| spins',spins,'| T5 wins',t5.length,'(legendary',t5.filter(x=>x[3]==='LEG').length+')','| T6 wins',t6.length,'| unique winners',new Set(winners).size,'of',winners.length,'| T6 at',t6.map(x=>d(x[0])).join(','),'| T5 at',t5.map(x=>d(x[0])).join(' '));
 process.exit(0)})().catch(e=>{console.error(e);process.exit(1)});
