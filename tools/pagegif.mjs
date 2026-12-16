// Frames of real play for the itch page panels: the game on a virtual clock, its UI hidden (muted, headless).
// node tools/pagegif.mjs click|trays|finish [every]   -> itch/page/raw/<name>/0000.png ... (tools/pageart.mjs lays them into the page art)
import { mkdirSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { launch, sleep } from "./cdp.mjs";
const ROOT=join(import.meta.dirname, ".."), FPS=20, dt=1000/FPS;
const CLOCK=readFileSync(join(import.meta.dirname,"playgif.mjs"),"utf8").match(/const CLOCK=`([\s\S]*?)`;/)[1];
const S={   // w x h = the panel in tools/pageart.html plus 60 px around it, for its tabs
 click:{w:695,h:465,n:24,seed:5,desk:"#f4d9e0",z:348,at:[112,102],home:[0,1,2,3,4,5,6,12,18],go:[7,8,13,14],loose:{7:[6.75,.1],8:[7.8,.95],13:[6.8,1.9],14:[7.75,2.85]}},
 trays:{w:695,h:465,n:48,seed:5,desk:"#d3e2cc"},
 finish:{w:680,h:430,n:12,seed:7,desk:"#e6dcf0",z:360,at:[160,80],home:[0,1,2,3,4,6,7,8,9,10,11],go:[5],loose:{5:[3.6,2.2]}},
};
const name=process.argv[2], every=+(process.argv[3]??1), c=S[name], D=join(ROOT,"itch/page/raw",name);
rmSync(D,{recursive:true,force:true});mkdirSync(D,{recursive:true});
const t=await launch({width:c.w,height:c.h,root:ROOT});
await t.send("Page.addScriptToEvaluateOnNewDocument",{source:CLOCK});
const m=(type,x,y,b)=>t.send("Input.dispatchMouseEvent",{type,x,y,button:b||type!=="mouseMoved"?"left":"none",buttons:b,clickCount:1});
let f=0,k=0;
const step=async(n=1)=>{for(let i=0;i<n;i++){await t.ev(`__step(${dt})`);if(k++%every===0)await t.shot(`${D}/${String(f++).padStart(4,"0")}.png`)}};
try{
 await t.open(`?n=${c.n}&seed=${c.seed}&img=pack/cafe/barista&new`);
 await t.ev(`(()=>{document.getElementById('coach').hidden=true;const s=document.createElement('style');s.textContent='.a-rail,.a-bar,.dock,.hud,#coach,.tools,#rail,.bar,#light,#done,#card,.card,#finish,.confetti,#confetti,body>canvas.conf{display:none!important}#toast{opacity:0!important}body{background-image:none!important}';document.head.append(s);
  pd.scene.setDesk({color:${JSON.stringify(c.desk)}});return 1})()`);
 if(c.z)await t.ev(`(()=>{const s=pd.scene,b=s.board,L=${JSON.stringify(c.loose)},H=${JSON.stringify(c.home)};
  for(let i=0;i<s.puz.pieces.length;i++){const o=L[i],h=H.includes(i);b.x[i]=o?o[0]*b.cw:h?(i%b.cols)*b.cw:-99999;b.y[i]=o?o[1]*b.ch:h?((i/b.cols)|0)*b.ch:0}
  s.lidImg.setVisible(false);s.trays.length=0;(s.trayImgs??[]).forEach(x=>x.setVisible(false));(s.trayTags??[]).forEach(x=>x.setVisible(false));
  s.fit=()=>{};const cam=s.cameras.main,z=${c.z}*pd.DPR/s.puz.W;cam.setZoom(z);cam.centerOn((${c.w}/2-${c.at?.[0]})*pd.DPR/z,(${c.h}/2-${c.at?.[1]})*pd.DPR/z);s.syncAll();return 1})()`);
 if(name==="trays")await t.ev("(()=>{const s=pd.scene,c=s.cameras.main;s.fit=()=>{};const r=s.tableRect(),x0=r.x0??r.x,y0=r.y0??r.y,x1=r.x1??r.right,y1=r.y1??r.bottom;c.setZoom(Math.min(520/(x1-x0),300/(y1-y0))*pd.DPR);c.centerOn((x0+x1)/2,(y0+y1)/2);return 1})()");
 console.log(await t.ev("({c:pd.scene.board.cols,r:pd.scene.board.rows,style:pd.scene.style})"));
 await sleep(1500);await t.ev("__freeze(),1");await step(6);
 for(const i of c.go??[]){const a=await t.ev(`pd.at(${i})`),b=await t.ev(`pd.home(${i})`);await m("mouseMoved",...a,0);await m("mousePressed",...a,1);await step(2);
  const N=14;for(let q=1;q<=N;q++){const u=q/N,e=u<.5?2*u*u:1-(-2*u+2)**2/2;await m("mouseMoved",a[0]+(b[0]-a[0])*e,a[1]+(b[1]-a[1])*e-Math.sin(u*Math.PI)*20,1);await step(1)}
  await m("mouseReleased",...b,0);await step(9);}
 if(name==="trays"){await step(6);await t.ev("pd.scene.edgesToTray(),1");await step(28);await t.ev("pd.scene.coloursToTray(),1");await step(44);}
 if(name==="finish")await step(70);
 console.log(f,"frames",await t.ev("pd.state().done"),t.errors);
}finally{t.close()}
