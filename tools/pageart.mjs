// The itch page art, laid out with the game's art, piece cutter and box (headless). Run tools/pagegif.mjs click, trays and finish first.
// node tools/pageart.mjs a|b|c    -> itch/page/mockups/<name>.png at 2x (a is the one in use)
// node tools/pageart.mjs panels   -> itch/page/panels/: the page cut into stacked slices, 3 of them as GIF frames (then ffmpeg, see below)
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { launch, sleep } from "./cdp.mjs";
const ROOT=join(import.meta.dirname, ".."), mode=process.argv[2]??"a", OUT=join(ROOT,"itch/page",mode==="panels"?"panels":"mockups");
// slices in page px: the moving bands hold no words, so text always stays in the sharp 2x slices
const CUT=[["1-start",0,664],["2-click",664,1164,"click"],["3-pieces",1164,2044],["4-trays",2044,2576,"trays"],["5-pictures",2576,3680],["6-controls",3680,4400],["7-finish",4400,5180,"finish"],["8-wall",5180,5980]];
mkdirSync(OUT,{recursive:true});
const t=await launch({width:920,height:900,root:ROOT});
const grab=async(y,h,scale,file,format="png")=>{const r=await t.send("Page.captureScreenshot",{format,captureBeyondViewport:true,clip:{x:0,y,width:920,height:h,scale}});writeFileSync(file,Buffer.from(r.result.data,"base64"))};
try{
 await t.send("Page.navigate",{url:t.url(`tools/pageart.html?d=${mode==="panels"?"a":mode}`)});
 let h;for(let i=0;i<120&&!(h=await t.ev("window.READY"));i++)await sleep(250);
 await sleep(300);console.log(mode,h,t.errors);
 if(mode!=="panels")await grab(0,h,1,join(OUT,mode+".png"));
 else for(const[name,y,y2,scene]of CUT){
  if(process.argv[3]&&!process.argv[3].split(",").includes(name[0]))continue;
  if(!scene){const p=join(OUT,name+".png");await grab(y,y2-y,1,p);execFileSync("magick",[p,"-strip","-sampling-factor","4:4:4","-quality","88",join(OUT,name+".jpg")]);rmSync(p);continue}
  const D=join(OUT,name);rmSync(D,{recursive:true,force:true});mkdirSync(D);
  const n=readdirSync(join(ROOT,"itch/page/raw",scene)).length;let k=0;
  for(let f=0;f<n;f+=2){await t.ev(`band(${JSON.stringify(scene)},${f},${y},${y2-y})`);await grab(y,y2-y,.5,join(D,String(k++).padStart(3,"0")+".png"))}
  execFileSync("ffmpeg",["-v","error","-y","-framerate","10","-i",join(D,"%03d.png"),"-filter_complex","split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle",join(OUT,name+".gif")]);
  const last=`#${k-1}`;execFileSync("gifsicle",["-b","-O3","--lossy=25","--no-warnings",join(OUT,name+".gif"),"-d10",`#0-${k-2}`,"-d200",last]);rmSync(D,{recursive:true});
  console.log(name,k,"frames",t.errors);
 }
}finally{t.close()}
process.exit(0)
