const canvas = document.querySelector('canvas');
const g = canvas.getContext('2d', {alpha:false});
const face = '"Microsoft YaHei", "PingFang SC", sans-serif';
const blue = '#294ee6', ink = '#162247', gold = '#ffca39', cream = '#fffaec';
const cast = {};
const ready = Promise.all(Object.entries(window.score.art).map(([id, src]) => {
  const img = new Image();
  cast[id] = img;
  img.src = src;
  return img.decode();
}).concat(document.fonts.ready));
const {sin, cos, PI, min, max, floor} = Math;
const clamp = n => min(1, max(0, n));
function local(x, y, draw) {
  g.save(); g.translate(x, y); draw(); g.restore();
}
function pill(x,y,w,h,r,color) {
  g.fillStyle=color; g.beginPath(); g.roundRect(x,y,w,h,r); g.fill();
}
function oval(x,y,w,h,color) {
  g.fillStyle=color; g.beginPath(); g.ellipse(x,y,w,h,0,0,2*PI); g.fill();
}
function type(str,x,y,sz,color,weight=0,font=face) {
  g.textBaseline='middle'; g.textAlign='center'; g.font=`bold ${sz}px ${font}`;
  g.fillStyle=g.strokeStyle=color;
  if(weight){ g.lineWidth=weight; g.strokeText(str,x,y); }
  g.fillText(str,x,y);
}
function sprite(name,x,y,h) {
  const im=cast[name], w=h*im.width/im.height;
  g.drawImage(im,x-w/2,y-h,w,h);
}

// Four separately illustrated poses per performer. The supporting foot stays
// on the ground during each step. Only the jumping pose leaves the ground.
function dancer(who, x, ground, height, beat, solo=false) {
  const b=beat+(who==='bird' ? .13 : 0), tick=floor(b), phase=b-tick;
  const pose=[1,0,3,0,1,3,2,0][(tick+8)%8];
  const jump=pose===2 ? sin(PI*phase)*height*.16 : 0;
  const sway=height*(solo ? .06 : .033)*sin(b*PI/2);
  oval(x+sway,ground-3,height*.32-jump*.55,18,'#1d458524');
  sprite(who+pose,x+sway,ground-jump,height*(pose===0 ? .97 : 1));
}
function duet(beat,scale=1) {
  local(540,1110,()=>{
    g.scale(scale,scale);
    dancer('girl',-207,272,682,beat);
    dancer('bird',226,306,463,beat);
  });
}
