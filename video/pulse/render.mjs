import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,appendFileSync,mkdirSync,unlinkSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';

const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const read=p=>readFileSync(p,'utf8');
const run=(cmd,args,options={})=>execFileSync(cmd,args,{stdio:'inherit',...options});
const out=resolve('export');
const work=resolve('../../build/zan-pulse');
const root=resolve('../..');
const command=process.argv[2];
const tall=process.argv.includes('tall');
const dest=join(out,tall?'Zan-Pulse-Mobile':'Zan-Pulse');
mkdirSync(out,{recursive:true});
mkdirSync(work,{recursive:true});
const data=join(work,'pulse.json');
const track=join(work,'score.m4a');
const ffmpeg=args=>run('ffmpeg',['-y','-loglevel','error',...args]);

function prepare(){
  run('pwsh',['-File','scripts/build_gate.ps1','-Status'],{cwd:root});
  run('pwsh',['-File','scripts/build_gate.ps1','-Command',
    'build/zanc.exe video/pulse/Pulse.zan --auto-stdlib -o build/zan-pulse/pulse.exe'],{cwd:root});
  run('pwsh',['-File','scripts/build_gate.ps1','-Command',
    'build/zanc.exe video/pulse/Pulse.zan --auto-stdlib --target wasm32 -o build/zan-pulse/pulse.wasm'],{cwd:root});
  measure();
}

function measure(){
  const exe=join(work,'pulse.exe');
  const curve=execFileSync(exe,{cwd:work,encoding:'utf8'}).trim().split(/\s+/).map(s=>Number(s)/1e6);
  if(curve.length!==120||curve.some((v,j)=>!Number.isFinite(v)||Math.abs(v-1-.2*Math.sin(j*Math.PI/60))>1e-6)){
    throw Error('Pulse.zan must produce exactly one two-second cycle at 60 fps');
  }
  const wasm=execFileSync(process.execPath,['tests/wasm32/wasi_run.mjs',join(work,'pulse.wasm')],
    {cwd:root,encoding:'utf8'}).trim().split(/\s+/).map(s=>Number(s)/1e6);
  const matched=curve.filter((n,j)=>wasm[j]===n).length;
  console.log('Windows / WASI matches',matched,'of',curve.length);
  if(matched!==curve.length||wasm.length!==curve.length)throw Error('Pulse mismatch');
  writeFileSync(data,JSON.stringify({curve,wasm}));
  const wav=join(work,'score.wav');
  run('python',['score.py',wav]);
  ffmpeg(['-i',wav,'-af','volume=-2.3dB','-c:a','aac','-b:a','256k',track]);
}

function pack(){
  const img=file=>'data:image/svg+xml;base64,'+readFileSync('../../assets/brand/logo/zan-'+file+'.svg').toString('base64');
  const assets=['wordmark-white','wordmark','logo-horizontal-dark'].map(img);
  assets.push('data:image/png;base64,'+
    readFileSync('../../assets/brand/mascot/zanzi-hero.png').toString('base64'));
  const audio='data:audio/mp4;base64,'+readFileSync(track).toString('base64');
  const pageText=read('film.html').replace('FRAGMENT_SOURCE',()=>read('scene.frag').trim())
    .replace('DEFAULT_RATIO',tall?'9:16':'16:9').replace('BRAND_MARKS',JSON.stringify(assets))
    .replace('PULSE_DATA',read(data)).replace('AUDIO_URL',audio);
  const html=dest+'.html';
  writeFileSync(html,pageText);
  return html;
}

async function render(){
  const final=command==='export';
  const html=pack();
  const raw=join(work,tall?'mobile.h264':'wide.h264');
  const browser=await chromium.launch({channel:'chrome',args:['--enable-gpu','--use-angle=d3d11',
    '--ignore-gpu-blocklist','--force-high-performance-gpu','--disable-background-timer-throttling']});
  try{
    const page=await browser.newPage();
    page.on('console',m=>console.log(m.text()));page.on('pageerror',console.error);
    const width=tall?(final?1440:720):(final?2560:1280);
    await page.goto(pathToFileURL(html).href+'?shot=0&w='+width,{waitUntil:'domcontentloaded',timeout:180000});
    await page.evaluate(()=>window.ready);
    if(final){
      writeFileSync(raw,'');
      await page.exposeFunction('packet',b=>appendFileSync(raw,Buffer.from(b,'base64')));
      await page.evaluate(()=>encode());
    }else{
      const times=process.argv.slice(3).filter(v=>v!=='tall').map(Number);
      for(const t of times.length?times:[.6,2.5,5.5,7.6,10.5,12.5,14.6,17.6,19.4,23.5,28.5,32.5,36.5,40.5,45.5]){
        const b=await page.evaluate(t=>{seek(t);return screenCanvas.toDataURL('image/png').split(',')[1]},t);
        writeFileSync(join(work,(tall?'m':'')+t+'.png'),Buffer.from(b,'base64'));
      }
    }
  }finally{await browser.close()}
  if(!final)return;
  const video=dest+'.mp4';
  ffmpeg(['-fflags','+genpts','-r','60','-i',raw,'-i',track,'-c','copy','-movflags','+faststart',
    '-metadata','title=Zan · 让灵感运行',video]);
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-of','json','-show_streams',video]));
  const [v,a]=probe.streams;
  console.log(v.width,v.height,v.nb_frames,v.r_frame_rate,v.duration,a.codec_name,a.duration);
  if(+v.nb_frames!==2880||v.duration!=48||v.width!==(tall?1440:2560)||v.height!==(tall?2560:1440)||
    v.r_frame_rate!=='60/1'||a.codec_name!=='aac'||Math.abs(a.duration-48)>.024)throw Error('Invalid output');
  ffmpeg(['-ss',tall?'24.5':'2.25','-i',video,'-frames:v','1','-q:v','1',dest+'.jpg']);
  if(!tall)ffmpeg(['-ss','45.5','-i',video,'-frames:v','1','-q:v','1',join(out,'Zan-Duo.jpg')]);
  unlinkSync(raw);
  if(!tall)ffmpeg(['-i',video,'-vf','scale=1920:1080:flags=lanczos','-c:v','libx264','-threads','5',
    '-preset','fast','-crf','19','-pix_fmt','yuv420p','-c:a','copy','-movflags','+faststart',dest+'-1080p.mp4']);
}

if(command==='prepare')prepare();
else if(command==='measure')measure();
else if(command==='export'||command==='proof')await render();
else throw Error('Usage: node render.mjs prepare | measure | export [tall] | proof [tall] [seconds ...]');
