// Key art for the README and the itch page, laid out on the real game table with the real pieces (muted, headless).
// node tools/keyart.mjs cover|banner|embed|bg   -> itch/page/raw/<name>.png (then scaled down by hand with ImageMagick)
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launch, sleep } from "./cdp.mjs";
const ROOT=join(import.meta.dirname, ".."), OUT=join(import.meta.dirname, "../itch/page/raw");
const all=(n)=>[...Array(n).keys()];
const N={
 cover:{w:630,h:500,d:4,img:"cafe/barista",n:35,seed:11,boxw:372,bx:315,by:318,
   out:[[5,-2.2,.1],[12,-2.15,1.45],[6,7.95,-.3],[20,8,1.05],[27,7.95,2.45]],
   logo:{x:315,y:24,s:98,t:24}, props:[["cat",-40,342,160],["mug",516,384,100]]},
 banner:{w:960,h:300,d:4,img:"cafe/barista",n:35,seed:11,boxw:330,bx:716,by:150,
   out:[[5,-1.75,-.1],[12,-1.95,1.4],[6,7.8,-.1],[20,7.85,1.5],[27,7.8,3.2]],
   logo:{x:246,y:46,s:100,t:25}, props:[["mug",44,202,84],["cat",392,176,140]]},
 embed:{w:960,h:600,d:2,img:"cafe/barista",n:35,seed:11,boxw:420,bx:480,by:372,ring:1,out:[],logo:{x:480,y:34,s:104,t:24},props:[["cat",20,420,180],["mug",806,444,118]]},
 bg:{w:2560,h:1440,d:1,img:"cafe/barista",n:70,cols:10,rows:7,seed:11,boxw:770,bx:1280,by:720,nobox:1,out:[]},
};
const name=process.argv[2], c={...N[name]};
if(c.ring)c.out=all(35).map(i=>[i,-100,0]).map((o,i)=>{const P=[[-4.1,-.9],[-2.4,-.5],[-3.9,.6],[-2.2,1.15],[7.85,-.5],[9.5,-.9],[8.0,1.05],[9.65,.65],[7.85,2.6],[9.6,2.2]],I=[8,5,12,19,13,6,20,27,26,33],k=I.indexOf(i);return k<0?o:[i,...P[k]]});
if(c.nobox){const cell=c.boxw*2048/2252/c.cols,X=[575,700,850,1000,1150];let k=0;const pos=[];for(let r=0;r<8;r++)for(const sg of[-1,1])X.forEach((x,j)=>{if((r+j+(sg>0))%2)return;k++;const jx=((k*37)%41-20)*1.1,jy=((k*53)%47-23)*1.3;pos.push([(sg*x+jx)/cell+c.cols/2-.5,(90+r*180+jy-720)/cell+c.rows/2-.5])});c.out=all(c.cols*c.rows).map(i=>{const q=(i*11)%70;return pos[q]?[i,...pos[q]]:[i,-100,0]})}
mkdirSync(OUT,{recursive:true});
const t=await launch({width:c.w,height:c.h,root:ROOT});
await t.send("Emulation.setDeviceMetricsOverride",{width:c.w,height:c.h,deviceScaleFactor:c.d,mobile:false});
try{
 await t.open(`?n=${c.n}&seed=${c.seed}&img=pack/${c.img}&new`);
 await t.ev(`document.getElementById('coach').hidden=true,1`);
 await t.ev(`(()=>{const s=document.createElement('style');s.textContent='.a-rail,.a-bar,.dock,.hud,#toast,#coach,.tools,#rail,.bar,.toast{display:none!important}';document.head.append(s)})(),1`);
 // everything home except the listed loose pieces; the pieces go in through the board itself
 const info=await t.ev(`(()=>{const s=pd.scene,b=s.board,out=new Map(${JSON.stringify(c.out.map(([i,x,y])=>[i,[x,y]]))});
  for(let i=0;i<s.puz.pieces.length;i++){const o=out.get(i);if(o){b.x[i]=(o[0])*b.cw;b.y[i]=(o[1])*b.ch}else{b.x[i]=(i%b.cols)*b.cw;b.y[i]=((i/b.cols)|0)*b.ch}}
  if(${!!c.nobox}){s.children.list.filter(o=>o.texture?.key==='box').forEach(o=>o.setVisible(false))} if(${!!c.nobox||!!c.ring})s.hint.setAlpha(${c.ring?.13:0}); s.lidImg.setVisible(${!!c.lid}); s.trays.length=0; (s.trayImgs??[]).forEach(x=>x.setVisible(false)); (s.trayTags??[]).forEach(x=>x.setVisible(false));
  const cam=s.cameras.main,z=${c.boxw}*pd.DPR/(s.puz.W+2*s.puz.rim);cam.setZoom(z);
  // box centre at (bx,by) css px
  cam.centerOn(s.puz.W/2-(${c.bx}-${c.w}/2)*pd.DPR/z, s.puz.H/2-(${c.by}-${c.h}/2)*pd.DPR/z);
  s.syncAll();return {cols:b.cols,rows:b.rows,W:s.puz.W,H:s.puz.H,DPR:pd.DPR,rim:s.puz.rim}})()`);
 console.log(info);
 await t.ev(`(()=>{const d=document.createElement('div');d.style.cssText='position:fixed;inset:0;z-index:99;pointer-events:none';
  const L=${JSON.stringify(c.logo??null)},P=${JSON.stringify(c.props??[])};
  d.innerHTML=P.map(([n,x,y,w,r=0,sx=1])=>'<img src="assets/art/'+n+'.webp" style="position:absolute;left:'+x+'px;top:'+y+'px;width:'+w+'px;transform:rotate('+r+'deg) scaleX('+sx+');filter:drop-shadow(0 '+(w*.03)+'px '+(w*.035)+'px rgba(80,45,25,.32))">').join('')
   +(L?'<div style="position:absolute;left:'+L.x+'px;top:'+L.y+'px;transform:translateX(-50%);text-align:center;white-space:nowrap;line-height:1;font-weight:700;color:#ff9db4;letter-spacing:.02em"><div style="font-size:'+L.s+'px;-webkit-text-stroke:'+L.s*.085+'px #7a4a2e;paint-order:stroke fill;text-shadow:0 '+L.s*.06+'px 0 rgba(122,74,46,.28)">Pieceful</div><div style="margin-top:'+L.s*.13+'px;font-size:'+L.t+'px;font-weight:600;letter-spacing:0;color:#5a3420;-webkit-text-stroke:'+L.t*.26+'px #fff8ee;paint-order:stroke fill">a cozy jigsaw café</div></div>':'');
  document.body.append(d);return Promise.all([...d.querySelectorAll('img')].map(i=>i.decode()))})().then(()=>1)`);
 await sleep(1200); await t.shot(`${OUT}/${name}.png`); console.log(t.errors);
}finally{t.close()}
