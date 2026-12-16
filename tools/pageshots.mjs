// Screenshots for the README and the itch page (muted, headless), on a demo save.
// node tools/pageshots.mjs <tag> <W>x<H>[m] [play finish wall home options settings]   (m = touch phone) -> itch/page/raw/<tag>-<name>.png
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launch, sleep } from "./cdp.mjs";
const ROOT=join(import.meta.dirname, ".."), OUT=join(import.meta.dirname, "../itch/page/raw");
const [tag,size,...want]=process.argv.slice(2), mobile=size.endsWith("m"),[w,h]=size.replace("m","").split("x").map(Number);
const go=(k)=>!want.length||want.includes(k);
mkdirSync(OUT,{recursive:true});
const t=await launch({width:w,height:h,mobile,root:ROOT});
const shot=async(n)=>{await t.shot(`${OUT}/${tag}-${n}.png`);console.log(tag,n)};
const home=async()=>{await t.send("Page.navigate",{url:`http://localhost:${t.httpPort}/?home&mute`});await sleep(3800)};
const hideCoach=()=>t.ev("document.getElementById('coach').hidden=true,1");
const put=async(i)=>{if(await t.ev(`pd.scene.locked(${i})`))return;await t.drag(await t.ev(`pd.at(${i})`),await t.ev(`pd.home(${i})`))};
const park=()=>mobile?0:t.send("Input.dispatchMouseEvent",{type:"mouseMoved",x:w-3,y:h-3});
const finish=async(img,n,ms)=>{await t.open(`?n=${n}&seed=7&img=pack/${img}&new`);await hideCoach();await sleep(500);const N=(await t.ev("pd.state()")).n;
  for(let i=0;i<N-1;i++)await put(i);await t.ev(`pd.scene.clock.base=${ms},1`);await put(N-1);await sleep(5200);};
try{
 await t.send("Page.navigate",{url:`http://localhost:${t.httpPort}/?home&mute`});await sleep(2500);
 if(go("play")){
  await t.open(`?n=99&seed=21&img=pack/desk/study-desk&new`);await hideCoach();await sleep(700);await park();await shot("play0");
  await t.ev("pd.scene.edgesToTray(),1");await sleep(1500);
  const {cols,rows}=await t.ev("pd.state()");console.log(cols,rows);
  for(let i=0;i<cols*rows;i++){const r=(i/cols)|0,c=i%cols;if(r===0||c===0||(r<5&&c<cols-3-(r%2))||(r===rows-1&&c<5)||(c===cols-1&&r<3))await put(i)}
  await sleep(500);await t.ev("pd.scene.coloursToTray(),1");await sleep(1800);await park();await sleep(3500);await shot("play");
 }
 if(go("finish")){await finish("cafe/night-cafe",48,12*60e3+34e3);await shot("finish");}
 if(go("wall")){
  const L=[["cafe/storefront",12],["cafe/barista",12],["desk/book-stack-cat",12],["cafe/rainy-window",12],["cafe/pancakes",12]];
  const ids=await t.ev("pd.lib.loadPacks().then(p=>p.flatMap(q=>q.images.map(i=>q.id+'/'+i.id)))");console.log(ids.join(" "));
  for(const [im,n] of L){const id=ids.includes(im)?im:ids.find(x=>/book|cat/.test(x)&&x.startsWith("desk"))??ids[10];await finish(id,n,4*60e3+Math.random()*3e5);}
  await t.ev("document.getElementById('wallBtn').click(),1");await sleep(1800);await shot("wall");
 }
 if(go("home")){
  await t.ev(`(()=>{const p=JSON.parse(localStorage.getItem('puzzledesk.progress')??'{}');const d=new Date();p.days=[2,1].map(k=>{const x=new Date(d);x.setDate(d.getDate()-k);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0')});p.puzzles??=6;localStorage.setItem('puzzledesk.progress',JSON.stringify(p))})(),1`);
  await home();await shot("home");
 }
 if(go("options")){await home();await t.tap('.tile[data-ref="pack/cafe/rainy-window"]');await sleep(900);await t.ev("(()=>{const c=document.getElementById('countRange');const n=document.getElementById('count');n.value='150';n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}))})(),1");await sleep(900);await shot("options");}
 if(go("settings")){await home();await t.tap("#homeSettings");await sleep(600);await t.ev("pd.ui.tab('puzzle'),1");await sleep(400);await shot("settings");}
 console.log("errors",t.errors);
}finally{t.close()}
