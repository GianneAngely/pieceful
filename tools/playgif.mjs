// Frames for the gameplay GIF: the page runs on a virtual clock, 1/20 s per frame, so nothing is dropped (muted, headless).
// node tools/playgif.mjs   -> itch/page/raw/frames/0000.png ... (then ffmpeg palettegen/paletteuse and gifsicle)
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launch, sleep } from "./cdp.mjs";
const D=join(import.meta.dirname, "../itch/page/raw/frames"), FPS=20, dt=1000/FPS;
const CLOCK=`(()=>{let fz=false,now=0,raf=[],tm=[],id=1e9;const P=performance.now.bind(performance),R=requestAnimationFrame.bind(window),T=setTimeout.bind(window),CT=clearTimeout.bind(window),DN=Date.now,d0=DN();
performance.now=()=>fz?now:P();Date.now=()=>fz?d0+now:DN();
requestAnimationFrame=cb=>fz?(raf.push([++id,cb]),id):R(x=>fz?raf.push([++id,cb]):cb(x));
setTimeout=(cb,ms=0,...a)=>{if(fz){tm.push({id:++id,at:now+ms,cb,a});return id}const at=P()+ms;return T(()=>fz?tm.push({id:++id,at,cb,a}):cb(...a),ms)};
clearTimeout=i=>{tm=tm.filter(t=>t.id!==i);CT(i)};
window.__freeze=()=>{now=P();fz=true};
window.__step=ms=>{const end=now+ms;for(;;){const t=tm.filter(t=>t.at<=end).sort((a,b)=>a.at-b.at)[0];if(!t)break;tm=tm.filter(x=>x!==t);now=Math.max(now,t.at);t.cb(...t.a)}now=end;const q=raf;raf=[];for(const[,cb]of q)cb(now);
for(const a of document.getAnimations()){if(a.playState==='running')a.pause();try{a.currentTime=(a.currentTime??0)+ms}catch{}}return q.length}})()`;
mkdirSync(D,{recursive:true});
const t=await launch({width:960,height:600,root:join(import.meta.dirname, "..")});
await t.send("Page.addScriptToEvaluateOnNewDocument",{source:CLOCK});
const m=(type,x,y,b)=>t.send("Input.dispatchMouseEvent",{type,x,y,button:b||type!=="mouseMoved"?"left":"none",buttons:b,clickCount:1});
let f=0;
const step=async(n=1)=>{for(let i=0;i<n;i++){await t.ev(`__step(${dt})`);await t.shot(`${D}/${String(f++).padStart(4,"0")}.png`)}};
try{
 await t.open("?n=24&seed=5&img=pack/cafe/barista&new");await t.ev("document.getElementById('coach').hidden=true,1");await sleep(800);
 const {cols,rows}=await t.ev("pd.state()");
 const last=[8,9,15,14,16,22,23,17,11].filter(i=>i<cols*rows);
 for(let i=0;i<cols*rows;i++)if(!last.includes(i))await t.drag(await t.ev(`pd.at(${i})`),await t.ev(`pd.home(${i})`));
 await t.ev(`pd.scene.clock.base=${6*60e3},1`);
 await sleep(3500);await t.ev("__freeze(),1");await step(8);
 for(const i of last){const a=await t.ev(`pd.at(${i})`),b=await t.ev(`pd.home(${i})`);await m("mouseMoved",...a,0);await m("mousePressed",...a,1);await step(1);
  const N=11;for(let k=1;k<=N;k++){const u=k/N,e=u<.5?2*u*u:1-(-2*u+2)**2/2;await m("mouseMoved",a[0]+(b[0]-a[0])*e,a[1]+(b[1]-a[1])*e-Math.sin(u*Math.PI)*14,1);await step(1)}
  await m("mouseReleased",...b,0);await step(4);}
 await step(85);console.log(f,"frames",await t.ev("pd.state().done"),t.errors);
}finally{t.close()}
