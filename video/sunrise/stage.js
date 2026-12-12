// Each syllable has its own onset in the selected vocal take. The two
// illustrations in the return-key gag share one line of singing.
const cues = [
  [0,     'look',   '就这几行？', [0.18, 0.35, 0.71, 0.89]],
  [1.92,  'write',  '就这几行！', [2.08, 2.27, 2.57, 2.75]],
  [3.81,  'enter',  '一敲回车',   [3.94, 4.07, 4.43, 4.55]],
  [5.09,  'sing',   '全场开唱！', [5.15, 5.39, 6.11, 6.41]],
  [7.56,  'screen', '写个应用',   [7.73, 8.09, 8.51, 8.75]],
  [9.18,  'mobile', '装进口袋',   [9.35, 9.53, 9.83,10.01]],
  [11.32, 'game',   '写个游戏',   [11.45,11.81,12.11,12.35]],
  [12.84, 'fly',    '飞上云海',   [12.89,13.07,13.61,13.73]],
  [15,    'trio',   '赞赞赞',     [15.17,15.65,16.13]],
  [16.78, 'duet',   '就这几行！', [16.85,17.03,17.63,17.87]],
  [18.84, 'laptop', '一键发布',   [18.96,19.25,19.85,20.09]],
  [20.47, 'phone',  '多端开唱',   [20.57,20.75,21.29,21.59]],
  [22.51, 'bird',   '就这几行？', [22.73,22.85,23.15,23.39]],
  [24.39, 'girl',   '就这几行！', [24.59,24.77,25.07,25.25]],
  [26.25, 'small',  '小小几行',   [26.39,26.57,26.93,27.11]],
  [27.64, 'big',    '大大能量！', [27.77,28.01,28.61,28.79]]
];

function heading(text,t,onsets) {
  const length=text.length, sz=length===3?181:151, spacing=sz*1.04;
  const punctuation='！？'.includes(text.at(-1));
  const dx=punctuation?25:0;
  local(540+dx,438,()=>{
    const start=-(length-1)*spacing/2;
    const hi=length===3?0:length-2-(punctuation?1:0);
    local(start+hi*spacing-sz*.51,51,()=>{
      g.rotate(-.043);
      pill(0,0,(length===3?3:2)*spacing,38,19,gold);
    });
    for(let i=0;i<length;i++) {
      const onset=onsets[i] ?? onsets.at(-1);
      const bounce=clamp(1-Math.abs(t-onset-.03)/.14);
      const accent=length===3 ? i===max(0,onsets.findLastIndex(s=>s<=t)) : i>=hi;
      type(text[i],start+i*spacing,-bounce*18,sz,accent?blue:ink,sz*.028);
    }
  });
}
function sky(t) {
  const grad=g.createLinearGradient(0,600,0,1420);
  grad.addColorStop(0,'#75cdff'); grad.addColorStop(1,'#e1f8ff');
  g.fillStyle=grad; g.fillRect(0,480,1080,1120);
  oval(721,826,137,137,'#ffda55');
  for(let i=0;i<5;i++){
    const x=(i*329+t*48)%1440-160, y=890+[0,256,-67,333,135][i];
    oval(x,y,129,39,'white');oval(x-26,y-28,56,56,'white');oval(x+36,y-8,53,50,'white');
  }
}
function portrait(shot,t,age,beat) {
  g.save();
  g.beginPath(); g.arc(540,1043,455,0,PI*2); g.clip();
  if(cast[shot]) {
    const zoom=Math.min(age,2);
    const size=910+zoom*32;
    g.drawImage(cast[shot],540-size/2,1043-size/2,size,size);
  } else {
    sky(t);
    if(shot==='fly') {
      const flight=clamp(age/2.16);
      sprite('bird2',474+flight*130,1400-145*Math.sin(PI*flight)+16*cos(beat*PI),578);
    } else if(shot==='bird' || shot==='girl') {
      dancer(shot,540,1390,shot==='bird'?610:721,beat,true);
    }
  }
  g.restore();
}
function device(shot,age,beat) {
  // Keep the performance going on the same beat as it changes screens.
  const phone=shot==='phone';
  const phase=clamp((phone?age+.18:age-1.45)/.36);
  const progress=phase*phase*(3-2*phase);
  const w=922-467*progress, h=618+257*progress;
  const x=540-w/2, y=1030-h/2, r=36+28*progress;
  const push=shot==='laptop'?clamp(1-Math.abs(age-1.22)/.15):0;
  oval(540,y+h+29,w*.53,22,'#24357018');
  pill(x,y,w,h,r,ink);
  g.save(); g.beginPath(); g.roundRect(x+17,y+17,w-34,h-34,r-15); g.clip();
  sky(beat*.4);
  if(phone) {
    dancer('bird',540,1245,362,beat,true);
    pill(481,y+30,118,29,20,ink);
    pill(462,y+h-48,156,8,5,ink);
  } else {
    dancer('girl',660-progress*110,1247,461,beat,true);
    g.globalAlpha=1-clamp((age-1.36)*7);
    pill(159,948,235,110,28,'#d79410');
    pill(159,934+push*14,235,110,28,gold);
    type('发布',276,989+push*14,56,ink,2);
    const move=clamp(1-age/.98)**2;
    local(318-80*move,1009+175*move+push*14,()=>{
      const pointer=new Path2D('M0 0 L5 84 L26 65 L46 100 L66 88 L44 54 L73 49 Z');
      g.strokeStyle=ink; g.lineWidth=9; g.stroke(pointer); g.fillStyle='white'; g.fill(pointer);
    });
  }
  g.restore();
  if(progress<1) pill(x-40*(1-progress),y+h-16,w+80*(1-progress),40*(1-progress),[7,7,35,35],ink);
}
function riff(t,hits) {
  const notes=hits.filter(h=>h[1]==='goose').slice(0,3);
  const active=notes.findLastIndex(h=>h[0]<=t);
  const line=`Honk(${notes.map(h=>h[2]).join(', ')});`;
  const font='Consolas, monospace';
  type(line,540,1620,58,ink,0,font);
  if(active>=0 && t<1.74) {
    const w=g.measureText('0').width, x=540+(6+4*active-line.length/2)*w;
    pill(x-w*1.13,1584,w*2.26,72,10,blue);
    type(String(notes[active][2]),x,1620,58,'white',0,font);
  }
}
function frame(t,{bpm,hits}) {
  if(t>=29.86) t=0;
  const [start,scene,line,onsets]=cues.findLast(([s])=>s<=t), age=t-start;
  let shot=scene;
  if(scene==='enter' && t>=4.78) shot='burst';
  if(scene==='sing' && t>=6.29) shot='mic';
  const beat=(t-.105)*bpm/60+8;
  g.lineJoin='round'; g.fillStyle=cream; g.fillRect(0,0,1080,1920);
  sprite('logo',430,278,158);
  type('编程语言',693,203,47,ink,1);
  heading(line,t,onsets);
  if(shot==='laptop'||shot==='phone') device(shot,age,beat);
  else if(['duet','trio','small','big'].includes(shot)) {
    oval(540,1040,434,434,'#ffdd66');
    duet(beat,shot==='small' ? .59 : shot==='big' ? 1.045 : 1);
  } else portrait(shot,t,age,beat);
  if(['look','write','small'].includes(shot)) riff(t,hits);
  else {
    const last=hits.findLast(h=>h[0]<=t);
    const pulse=last?clamp(1-(t-last[0])*4):0;
    for(let i=-5;i<=5;i++) {
      const h=14+(1-Math.abs(i)/6)*(35+22*pulse)*(1+sin(i*2+beat*PI));
      pill(534+i*25,1620-h/2,13,h,7,Math.abs(i)<2?blue:gold);
    }
  }
}
