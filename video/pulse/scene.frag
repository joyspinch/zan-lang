#version 300 es
precision highp float;
out vec4 frag;
uniform vec2 res;
uniform float t, pulse;
uniform int scene;
uniform sampler2D hud, mascot;
const vec3 blue = vec3(.11,.34,1.), ice = vec3(.54,.8,1.), sun = vec3(1.,.62,.13);
const float PI = 3.14159265;
float sat(float x){return clamp(x,0.,1.);}
float sq(float x){return x*x;}
float gauss(float a){return exp(-a*a);}
float hash(vec2 p){
    vec3 q=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
    q+=dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
}
float ease(float a,float b,float x){return smoothstep(a,b,x);}
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
float box(vec2 p,vec2 b,float r){
    vec2 q=abs(p)-b+r;
    return min(max(q.x,q.y),0.)+length(max(q,0.))-r;
}
float slab(vec3 p,vec3 b,float r){
    vec3 q=abs(p)-b+r;
    return min(max(q.x,max(q.y,q.z)),0.)+length(max(q,0.))-r;
}
float segment(vec2 p,vec2 a,vec2 b){
    vec2 v=b-a;
    return length(p-a-v*sat(dot(p-a,v)/dot(v,v)));
}
float logo(vec2 p){
    p=p*vec2(1.,-1.)*320.+vec2(318.,160.);
    float d=min(segment(p,vec2(19,85),vec2(191,85)),segment(p,vec2(191,85),vec2(19,235)));
    d=min(d,segment(p,vec2(19,235),vec2(191,235)));
    d=min(d,abs(length(p-vec2(338,160))-75.));
    d=min(d,segment(p,vec2(413,85),vec2(413,235)));
    d=min(d,segment(p,vec2(485,85),vec2(485,235)));
    d=min(d,abs(length(vec2(p.x-548.,min(0.,p.y-148.)))-63.)+max(0.,p.y-235.));
    return (d-19.)/320.;
}
// Reflected strips of a virtual studio light box.
vec3 studio(vec3 r){
    float y=r.y+.24*r.x;
    vec3 c=vec3(.025,.045,.105)+.07*r.y;
    c+=ice*(.19+.43*gauss(3.*(y-.26)))*smoothstep(-.23,.36,y);
    c+=vec3(1.45)*gauss(9.*(y-.41));
    c+=vec3(.89,.97,1.2)*gauss(38.*(y+.54));
    c+=blue*.86*gauss(4.*(y+.72));
    c+=vec3(1.65,1.7,2.)*gauss(11.*(r.x-.75+.1*r.z));
    c+=ice*1.1*gauss(9.*(r.x+.68-.24*r.y));
    return c;
}
float dust(vec2 p,float s,float time){
    p=p*s+vec2(time*.29,time*.09);
    vec2 cell=floor(p);
    float seed=hash(cell);
    vec2 o=vec2(seed,hash(cell+6.))*.86+.07;
    float d=length(fract(p)-o);
    return (.28+.68*sq(sin(time*1.4+seed*200.)))*gauss(d*mix(18.,54.,seed))*smoothstep(.62,.97,seed);
}
// Thin-film interference on a stack of curved sheets.
vec3 silk(vec2 p,float time){
    vec3 c=vec3(.009,.018,.058)+vec3(.02,.06,.18)*gauss(length(p-vec2(.55,.08))*1.92);
    c+=vec3(.1,.18,.48)*gauss(3.6*(p.y+.14+.16*cos(p.x*2.1+time*.32)));
    c+=ice*(dust(p,19.,time)*.65+dust(p,9.,time)*.7+dust(p,53.,time)*.22);
    for(int i=0;i<8;i++){
        float k=float(i), f=k/7.;
        float x=p.x+f*.23;
        float y=p.y+.32+.074*k-(.21+.08*k)*sin(2.95*x-.64+time*.24+k*.12)-.063*sin(7.3*x-time*.53+k*.9);
        if(i>4) y=.46-p.y+.058*(k-5.)-.21*sin(3.*x+time*.28-k*.47)-.19*x;
        float edge=gauss(y*510.)+.32*gauss(y*142.)+.23*gauss(y*36.);
        float v=sin(4.7*x+time*.65+k*1.67+8.*y);
        vec3 hue=mix(vec3(.085,.11,.91),vec3(.21,.63,1.),.5+.5*v);
        float foil=.7*gauss((y+.053)*17.)+.42*gauss((y+.018)*31.);
        float line=pow(.5+.5*sin(1350.*y+22.*sin(18.*y+k)),8.);
        vec3 surf=.26*hue*foil+vec3(.01,.014,.058)+hue*(.54*gauss(86.*(y+.031))+.09*line)*foil;
        surf+=vec3(.86,.85,1.)*gauss((y+.039)*54.)*pow(sat(v),4.)*.7;
        c=mix(c,surf,.86*(1.-smoothstep(-.002,.0,y)));
        c+=edge*(.22+.75*sq(v))*(hue+vec3(.46,.4,.38));
    }
    return c;
}
float sparkle(vec2 p){
    p=abs(p);
    if(p.y>p.x)p=p.yx;
    return (segment(p,vec2(.247,.247),vec2(1.,0.)))*sign(.247*p.x+.753*p.y-.247);
}
float starSdf(vec3 p){
    float d=sparkle(p.xy);
    vec2 q=vec2(d+.025,abs(p.z)+.17*(abs(p.x)+abs(p.y))-.174);
    return min(max(q.x,q.y),0.)+length(max(q,0.))-.017;
}
vec3 star(vec3 c,vec2 uv,float a,float b,float time,float wire){
    float l=length(uv);
    if(l>2.5)return c;
    c+=(sun*.22*gauss(2.6*l)+blue*.09*gauss(l*1.2))*(1.-wire);
    c+=sun*.21*gauss(uv.y*85.)*gauss(uv.x*1.1);
    if(l>1.1)return c;
    vec3 p=vec3(uv,1.3),r=vec3(0,0,-1);
    p.xy=rot(.085*sin(time*2.))*p.xy;
    p.xz=rot(a)*p.xz; r.xz=rot(a)*r.xz;
    p.yz=rot(b)*p.yz; r.yz=rot(b)*r.yz;
    float d=0.;
    for(int i=0;i<54;i++){
        d=starSdf(p);
        if(d<.0008||d>3.)break;
        p+=r*d*.90;
    }
    if(d>.001)return c;
    vec2 e=vec2(.005,0.);
    vec3 n=normalize(vec3(starSdf(p+e.xyy)-starSdf(p-e.xyy),starSdf(p+e.yxy)-starSdf(p-e.yxy),starSdf(p+e.yyx)-starSdf(p-e.yyx)));
    vec3 refl=reflect(r,n);
    float fr=pow(1.-sat(-dot(n,r)),3.);
    float h=dot(p,vec3(.6,.5,.85))+.34*sin(time*2.1);
    float rim=gauss((sparkle(p.xy)+.044)*114.);
    vec3 metal=vec3(.64,.24,.009)+sun*.48*(n.y*.69+.55);
    metal+=vec3(1.,.79,.39)*studio(refl)*.72;
    metal+=vec3(.63,.44,.24)*gauss(8.*h)+vec3(1.,.82,.54)*(rim*.9+fr);
    metal+=.075*gauss(12.*sin(233.*length(p.xy)));
    vec2 f=abs(fract(p.xy*20.)-.5);
    float net=gauss(min(f.x,f.y)*21.)+.8*gauss(length(f)*9.);
    vec3 lattice=c*.4+vec3(.04,.19,.58)+ice*(.59*net+fr+rim)+.27*studio(refl);
    return mix(metal,lattice,wire);
}

vec2 closer(vec2 a,float d,float id){return a.x<d?a:vec2(d,id);}

// One cutout from the official illustration for both the stage and the monitor.
vec3 portrait(vec3 c,vec2 uv){
    vec4 art=texture(mascot,uv*vec2(1.,-1.)+.5);
    return mix(c,art.rgb,art.a);
}
vec3 stage(vec3 c,vec2 q,float u){
    float ring=length(vec2(q.x,(q.y+.436)*6.));
    c+=blue*(.51*gauss(ring*3.)+.21*gauss((ring-.363)*25.));
    c+=ice*.69*gauss((ring-.363)*100.);
    c+=ice*.22*gauss((ring-.427)*120.);
    c+=blue*.29*gauss(length(q)*2.8);
    return portrait(c,q-vec2(0.,.009*sin(3.14159*u)));
}

// Chip package. Z=0 is the board. In its local coordinates, x and y follow the buses.
float chipSdf(vec3 p){
    float d=slab(p-vec3(0,0,.072),vec3(.92,.92,.07),.024);
    d=min(d,slab(p-vec3(0,0,.172),vec3(.78,.78,.036),.026));
    d=min(d,slab(p-vec3(0,0,.278),vec3(.735,.735,.066),.038));
    return min(d,slab(p-vec3(0,0,.349),vec3(.678,.678,.012),.011));
}
vec3 chip(vec2 uv,float time){
    float zoom=1.+1.5*exp(-time*4.)+.065*time+1.9*pow(smoothstep(3.46,4.1,time),3.);
    vec3 p=vec3((uv-vec2(.372,.005))*3.45/zoom,2.5),r=vec3(0,0,-1);
    float a=.79+.18*cos(time*.94),b=-.42-.11*time;
    p.yz=rot(a)*p.yz;r.yz=rot(a)*r.yz;
    p.xy=rot(b)*p.xy;r.xy=rot(b)*r.xy;
    p+=r*(.37-p.z)/r.z;
    float d=1.;
    for(int i=0;i<45;i++){
        d=chipSdf(p);
        if(d<.0006||p.z<.0)break;
        p+=r*d;
    }
    vec3 col=vec3(.008,.013,.031);
    if(p.z<.001||d>.001){
        p-=r*p.z/r.z;
        vec2 q=abs(p.xy);
        if(q.y>q.x)q=q.yx;
        float id=floor(q.y*22.);
        float route=q.y-.41*max(0.,q.x-1.08)*floor(id/6.)*.5;
        float lane=abs(fract(route*22.)-.5);
        float phase=hash(vec2(floor(route*22.),sign(p.x)+sign(p.y)));
        float track=gauss(lane*6.5);
        float path=fract(.33*q.x-time*.9+phase);
        float light=gauss(12.*(path-.44));
        vec3 tint=mix(blue,sun,step(.92,phase));
        float dist=box(p.xy,vec2(.925),.05);
        col+=tint*(track*(.21+light*1.54)+.15*light+.11*gauss(3.4*dist));
        col+=ice*.72*gauss((lane-.38)*24.)*light;
        col+=vec3(.94,.94,1.)*gauss(85.*(dist-.053))*.31;
        col+=blue*(.5*gauss(19.*dist)+.11*gauss(2.*dist));
        col+=sun*gauss(lane*5.)*gauss((dist-.04)*32.);
        vec2 cell=fract(p.xy*5.)-.5;
        vec2 idx=floor(p.xy*5.);
        float part=box(cell,vec2(.39,.2),.044);
        if(hash(idx)>.64&&dist>.18){
            col*=.24+.76*smoothstep(-.001,.02,part);
            col+=ice*gauss(40.*part)*(.25+.3*cell.y)+.28*ice*gauss(27.*(abs(cell.x)-.29))*gauss(cell.y*6.);
        }
        col*=.37+.65*gauss(dist*.95);
    }else{
        vec2 e=vec2(.002,0.);
        vec3 n=normalize(vec3(chipSdf(p+e.xyy)-chipSdf(p-e.xyy),chipSdf(p+e.yxy)-chipSdf(p-e.yxy),chipSdf(p+e.yyx)-chipSdf(p-e.yyx)));
        vec3 refl=reflect(r,n);
        col=studio(refl)*.97+ice*.07;
        vec2 q=abs(p.xy);if(q.y>q.x)q=q.yx;
        if(p.z<.148){
            col*=.18;
            col+=vec3(.96,.69,.31)*(1.-smoothstep(.009,.018,abs(mod(q.y,.041)-.0205)))*step(.806,q.x)*step(q.y,.78);
        }
        if(p.z>.148&&p.z<.207)col=blue*.94+ice*gauss(100.*(p.z-.17));
        if(p.z>.35){
            float sweep=gauss(4.*(p.x+.51*p.y+.63*sin(time*1.59)));
            col=vec3(.026,.04,.082)+vec3(.12,.18,.28)*sweep+ice*.09*q.x;
            col+=blue*.39*gauss(25.*(q.x-.651))+ice*.8*gauss(224.*(q.x-.64));
            col+=.04*hash(floor(p.xy*260.));
            float ink=logo(p.xy/.5);
            col=mix(col,ice*.89+.49*sweep,1.-smoothstep(-.005,.005,ink));
            col+=sun*.91*gauss(70.*length(p.xy-vec2(-.553,.55)));
            col+=.36*ice*gauss(156.*(p.y+.48))*step(.25,p.x)*step(p.x,.546)*step(.43,fract(p.x*84.));
        }
    }
    return col;
}
// ARC. Polished orbital tracks with individual nodes on different inclinations.
vec3 orbit(vec3 p,float i,float time){
    p.xy=rot(.3*time+.81*i)*p.xy;
    p.yz=rot(1.14+.2*sin(time+i))*p.yz;
    return p;
}
vec2 mechanism(vec3 p,float time){
    vec2 result=vec2(4.,0.);
    for(int i=0;i<4;i++){
        float k=float(i),a=time*(1.4+.15*k)+k*1.52;
        vec3 q=orbit(p,k,time);
        float rad=.66+k*.138;
        float track=length(vec2(length(q.xy)-rad,q.z))-(i==1?.021:.013);
        if(track<result.x)result=vec2(track,k);
        float size=1.-smoothstep(2.23+.28*k,2.55+.28*k,time);
        float bead=length(q-vec3(rad*cos(a),rad*sin(a),0))-.115*size;
        if(bead<result.x)result=vec2(bead,5.+k);
    }
    return result;
}
vec3 arc(vec2 uv,float time){
    vec2 v=(uv-vec2(-.397,0.))*2.93/(1.+.42*exp(-3.*time));
    float l=length(v);
    vec3 c=vec3(.009,.015,.042)+blue*.39*gauss(l*.97)+ice*(dust(uv,36.,time)*.7+dust(uv,13.,time)*.45);
    c=star(c,v/(.4*pulse),.46*sin(time*2.),.2,time,0.);
    if(l>1.45)return c;
    vec3 p=vec3(v,1.32);
    vec2 s;
    float nearD=1.;
    for(int i=0;i<66;i++){
        s=mechanism(p,time);
        nearD=min(nearD,s.x);
        if(s.x<.001||p.z< -1.3)break;
        p.z-=s.x;
    }
    if(s.x<.001){
        if(l<.3&&p.z<0.)return c;
        vec2 e=vec2(.002,0.);
        vec3 n=normalize(vec3(mechanism(p+e.xyy,time).x,mechanism(p+e.yxy,time).x,mechanism(p+e.yyx,time).x)-s.x);
        vec3 refl=reflect(vec3(0,0,-1),n);
        vec3 chrome=studio(refl)+blue*.18+ice*pow(1.-sat(n.z),2.);
        if(s.y>4.)chrome=chrome*vec3(1.,.76,.42)+sun*.71;
        c=mix(c,chrome,smoothstep(-1.75,.0,p.z));
    }else c+=blue*.45*gauss(nearD*20.);
    return c;
}
vec3 device(vec3 c,vec2 p,vec2 center,vec2 size,float radius,float yaw,float clock,int id){
    vec2 q=p-center;
    q.x/=cos(yaw);
    q.y-=q.x*.025*sin(yaw);
    float frame=box(q,size,radius);
    float side=box(q+vec2(.017*sin(yaw),.001),size,radius);
    c*=1.-.32*gauss(39.*(frame-.013))*(1.-smoothstep(-.03,.035,q.y));
    if(side<0.) c=vec3(.12,.135,.19)+.74*gauss(39.*(abs(q.y)-size.y+.021));
    if(frame>0.)return c;
    c=vec3(.018,.022,.035)+vec3(.67,.72,.82)*gauss(450.*(frame+.0018));
    float edge=box(q,size-.011,max(.005,radius-.009));
    if(edge<0.){
        vec2 v=q/(2.*size.y);
        c=silk(v,clock+float(id)*.23);
        if(id==0){
            vec2 coord=q/.459;
            c=stage(c,coord,clock);
            c=star(c,(coord-vec2(.405,.302))/(.113*pulse),.14,.09,clock,0.);
        }else c=star(c,q/(min(size.x,size.y)*.595*pulse),.22*sin(clock*2.),.16,clock,0.);
        c+=(id==0?.033:.13)*gauss(6.*(v.x+.46*v.y+.42+.5*cos(clock*.87)));
        if(id==2&&box(q-vec2(0,size.y-.022),vec2(.021,.0055),.005)<0.)c=vec3(.002);
    }
    return c;
}
vec3 devices(vec2 p,float time){
    vec3 c=mix(vec3(.73,.81,.945),vec3(.99,1.,1.),smoothstep(-.44,.44,p.y));
    c+=.1*gauss(9.*(p.y+.29));
    float grow=ease(-.1,1.15,time);
    float open=ease(.7,2.05,time),phone=ease(1.34,2.64,time);
    float y=-.313-.46*(1.-grow);
    float shift=.16*(1.-open);
    p*=1.02-.012*time;
    c-=.47*gauss((p.y-y)*62.)*gauss(p.x*1.6)+.12*gauss(16.*(p.y-y))*gauss(p.x*1.7);
    vec2 foot=p-vec2(-.02,y+.013);
    if(box(foot,vec2(.185,.013),.011)<0.||box(foot-vec2(0,.05),vec2(.085,.043),.002)<0.){
        c=vec3(.43,.48,.55)+.27*gauss((foot.y-.008)*63.)-.25*gauss(foot.x*12.)+.17*gauss((foot.x-.078)*80.);
    }
    c=device(c,p,vec2(-.02,y+.331),vec2(.461,.264),.022,.88*(1.-grow)+.065*sin(time),time,0);
    c=device(c,p,vec2(-.451-shift,y+.141-.44*(1.-open)),vec2(.21,.141),.022,-.32-.93*(1.-open)+.14*sin(time),time,1);
    c=device(c,p,vec2(.431+.27*(1.-phone),y+.178-.4*(1.-phone)),vec2(.088,.178),.026,.29+1.04*(1.-phone)+.2*sin(time+.5),time,2);
    return c;
}
vec3 compiler(vec2 p,float time){
    vec3 c=vec3(.011,.035,.102)+blue*.67*gauss(length(p-vec2(.48,.21))*1.9);
    vec2 q=p-vec2(.386,-.138);
    q.y/= .56+.11*sin(.76*time);
    q=rot(-.51-.16*sin(time))*q;
    for(int i=0;i<7;i++){
        float f=float(i)/6.;
        float lift=f*(.49+.073*sin(1.9*time))-.3*(1.-ease(.052*float(i),.64+.08*float(i),time));
        vec2 pt=q-rot(-.51-.16*sin(time))*vec2(0,lift);
        float edge=box(pt,vec2(.338),.069);
        vec3 glass=vec3(.014,.035,.142)+blue*(.28+.19*sin(f*7.+time*3.));
        glass+=ice*.36*gauss(10.*(pt.x-.5*pt.y+.16*sin(time*2.2+f)));
        glass+=ice*.26*gauss(58.*edge);
        c=mix(c,glass,(.62+.34*f)*(1.-smoothstep(-.002,0.,edge)));
        float line=logo(pt/.236);
        c+=ice*gauss(800.*edge)+blue*.51*gauss(101.*edge);
        c+=vec3(.38,.6,1.)*gauss(110.*line);
        if(i==6)c=mix(c,vec3(1.),1.-smoothstep(-.007,.004,line));
    }
    return c;
}
// Exploded CAD view. A brushed gear, spoke plate, kingpin and collar.
float band(vec3 p,float radius,float halfWidth,float height){
    vec2 a=vec2(abs(length(p.xy)-radius)-halfWidth,abs(p.z)-height)+.012;
    return min(max(a.x,a.y),0.)+length(max(a,0.))-.012;
}
vec3 repeatAngle(vec3 p,float count){
    float stepA=2.*PI/count;
    float a=stepA*floor(atan(p.y,p.x)/stepA+.5);
    p.xy=rot(-a)*p.xy;
    return p;
}
vec2 gearSdf(vec3 p,float lift){
    float base=band(p,.653,.103,.097);
    vec3 tooth=repeatAngle(p,24.);
    tooth.y*=1.+1.73*(tooth.x-.75);
    base=min(base,slab(tooth-vec3(.772,0,0),vec3(.081,.063,.097),.015));
    vec3 spoke=repeatAngle(p,6.);
    base=min(base,slab(spoke-vec3(.409,0,0),vec3(.183,.072,.053),.022));
    base=min(base,band(p,.23,.07,.104));
    vec2 obj=vec2(base,0.);
    obj=closer(obj,band(p-vec3(0,0,.036+lift*.88),.267,.102,.057),1.);
    obj=closer(obj,band(p-vec3(0,0,.092+lift*1.46),.227,.065,.024),2.);
    obj=closer(obj,band(p+vec3(0,0,.076+lift),.54,.178,.053),1.);
    obj=closer(obj,band(p+vec3(0,0,.088+lift*1.33),.588,.043,.009),2.);
    obj=closer(obj,band(p+vec3(0,0,.122+lift*.72),.108,.039,.314),0.);
    vec3 post=spoke-vec3(.642,0,.173+lift*1.09);
    obj=closer(obj,band(post,.044,.024,.045),2.);
    return obj;
}
vec3 cad(vec2 uv,float u){
    vec2 v=(uv-vec2(.386,0))*2.29;
    float lift=.056+.374*ease(.25,1.53,u)*(1.-ease(2.68,3.74,u));
    vec3 bg=vec3(.009,.021,.068)+blue*.46*gauss(length(v)*.97);
    vec2 g=abs(fract(v*6.)-.5);
    bg+=ice*(.052*gauss(min(g.x,g.y)*71.)+.124*gauss(length(g)*24.));
    if(length(v)>1.32)return bg;
    vec3 p=vec3(v,1.43),ray=vec3(0,0,-1);
    float angle=.51+.47*ease(0.,1.28,u)-.33*ease(2.84,4.,u);
    p.xy=rot(.34*sin(u))*p.xy;
    p.yz=rot(angle)*p.yz;ray.yz=rot(angle)*ray.yz;
    p.xy=rot(-u)*p.xy;ray.xy=rot(-u)*ray.xy;
    vec2 sd;
    for(int j=0;j<91;j++){
        sd=gearSdf(p,lift);
        if(sd.x<.001||p.z< -1.25||length(p)>2.1)break;
        p+=ray*.77*sd.x;
    }
    if(sd.x>.001)return bg;
    vec2 e=vec2(.002,0);
    vec3 n=normalize(vec3(gearSdf(p+e.xyy,lift).x,gearSdf(p+e.yxy,lift).x,gearSdf(p+e.yyx,lift).x)-sd.x);
    float ao=clamp(gearSdf(p+n*.11,lift).x/.11,.18,1.);
    vec3 refl=reflect(ray,n);
    float shade=.5+.25*sin(10.*length(p.xy)+4.*p.x+u)+.22*sin(9.*p.x+u);
    vec3 c=studio(refl)*.72+vec3(.92,.94,1.)*shade*(.4+.45*n.z);
    if(sd.y==1.)c=c*vec3(.092,.34,.88)+blue*.21;
    if(sd.y==2.)c=c*vec3(1.,.61,.15)+sun*.34;
    c=c*(.43+.57*ao)+.12*ice*gauss(n.z*5.);
    c+=.054*gauss(sin(length(p.xy)*576.)*1.6);
    float scan=p.y+.83-1.79*ease(.1,1.64,u);
    return mix(c,bg+.44*ice*gauss(min(g.x,g.y)*34.)+ice*.36,smoothstep(.0,.02,scan))+ice*gauss(scan*49.);
}

void main(){
    vec2 st=gl_FragCoord.xy/res;
    bool tall=res.y>res.x;
    vec2 v=(gl_FragCoord.xy-.5*res)/min(res.x,res.y);
    vec2 p=v;
    if(tall){
        if(scene==1)p+=vec2(.38,-.29);
        if(scene==2)p=(p-vec2(0,.345))/1.33+vec2(.486,.053);
        if(scene==3)p=(p-vec2(0,.30))/.93+vec2(.372,.005);
        if(scene==4)p+=vec2(-.397,-.30);
        if(scene==5)p=(p-vec2(0,.01))/.714;
        if(scene==7)p=(p-vec2(0,.305))/.885+vec2(.386,0);
        if(scene==9)p=(p-vec2(0,.29))/.86+vec2(.386,.0);
    }
    vec3 c=vec3(0);
    if(scene==0||scene==10){
        float u=scene==0?t:t-42.;
        float lead=scene==0?ease(.55,1.68,u):0.;
        float loop=scene==0?t:t-48.;
        float reveal=scene==0?ease(0.,.86,u):1.-ease(4.94,6.,u);
        if(tall)p+=vec2(.373*lead,-.365*lead);
        vec2 pos=p-vec2(.373*lead,.015);
        c=silk(p,loop)*(.32+.68*reveal);
        c*=tall?1.:1.-.76*lead*(1.-ease(-.31,.28,p.x));
        if(scene==0){
            float flash=gauss((u-.46)*5.);
            c+=vec3(1.,.79,.39)*gauss(p.y*205.)*gauss(p.x*2.)*flash;
        }
        float k=.296;
        float twist=scene==0?2.85*(1.-ease(.05,1.,u)):1.54*(1.-ease(0.,.95,u));
        float settle=scene==10?ease(.74,1.96,u):0.;
        if(scene==10){
            // The star travels to the exact center of the spark in the brand SVG.
            vec2 target=tall?vec2(-116.5,-57.8)/1080.:vec2(-580.,233.2)/1080.;
            vec2 start=tall?vec2(0.,.063):vec2(0.);
            pos=p-mix(start,target,settle)-vec2(.12,.14)*sin(PI*settle);
            k=mix(.329,tall?.0186:.0219,settle);
            c*=1.-.68*settle*gauss(length(v)*1.31);
            twist+=sin(PI*settle)*1.63;
        }
        if(scene==0){
            float rise=ease(.48,1.38,u);
            vec2 coord=(pos-vec2(0.,-.21*(1.-rise)+.026*sin(PI*rise)))/(.73*(.71+.29*rise));
            c=mix(c,stage(c,coord,u),rise);
            vec2 spark=vec2(.293,.212)*rise+vec2(0.,.21*sin(PI*rise)+.012*sin(PI*u));
            c=star(c,(pos-spark)/(mix(.207,.069,rise)*pulse),twist+.16*sin(u*3.),.12,u,0.);
        }else c=star(c,pos/(k*mix(pulse*(tall?.91:1.),1.,settle)),twist+(1.-settle)*.41*sin(u*1.9),.25*cos(u*1.8)*(1.-settle),u,0.);
        if(scene==10)c+=sun*gauss((u-2.)*6.)*(gauss(length(pos)*12.)+gauss(pos.y*302.)*gauss(pos.x*3.));
        c*=reveal;
    }else if(scene==1){
        vec2 q=p-vec2(.38,.008);
        c=vec3(.01,.022,.069)+blue*.32*gauss(3.*length(q));
        c+=ice*(.3*dust(p,38.,t)+.62*dust(p,14.,t));
        vec2 dots=fract(p*31.5)-.5;
        c+=.17*ice*gauss(17.*length(dots));

    }else if(scene==2){
        c=vec3(.946,.965,.998)-vec3(.054,.024,0.)*gauss(length(p-vec2(.46,.0))*2.3);
        c=star(c,(p-vec2(.486,.053))/(.205*pulse),.32*sin(t*2.),.17,t,0.);
    }else if(scene==3){
        c=chip(p,t-12.);
        c=mix(vec3(.006,.014,.04),c,smoothstep(-.69,.089,p.x));
    }else if(scene==4){
        c=arc(p,t-16.);
    }else if(scene==5){
        c=devices(p,t-20.);
    }else if(scene==6){
        c=vec3(.006,.012,.049)+blue*.24*gauss(length(v)*1.8)+ice*.55*dust(v,32.,t);
    }else if(scene==7){
        c=cad(p,t-30.);
    }else if(scene==8){
        c=mix(vec3(.815,.881,.996),vec3(.98,.99,1.),smoothstep(-.62,.62,v.y));
    }else if(scene==9){
        c=compiler(p,t-38.);
    }
    if(tall&&scene!=5&&scene!=2&&scene!=8&&scene!=6&&scene!=10)c=mix(c,vec3(.006,.012,.036),(1.-smoothstep(-.29,.14,v.y))*(scene==0?ease(.50,1.55,t):1.));
    c*=1.-.14*dot(v,v);
    if(scene==10)c*=1.-ease(5.1,5.97,t-42.);
    c+=(hash(gl_FragCoord.xy+floor(t*30.))-.5)*.018;
    vec4 ink=texture(hud,vec2(st.x,1.-st.y));
    c=mix(clamp(c,0.,1.),ink.rgb,ink.a);
    if(scene==1&&t>4.8){
        vec2 aim=tall?vec2(815.,586.):vec2(1645.,480.);
        vec2 offset=(gl_FragCoord.xy/ min(res.x,res.y))*1080.-vec2(aim.x,(tall?1920.:1080.)-aim.y);
        offset.y-=4.*sin((t-4.)*3.14);
        float r=ease(6.98,7.93,t);
        offset-=mix(vec2(0),vec2(-241.,-8.),r);
        c=mix(c,star(c,offset/(mix(56.,212.,r)*pulse),.25*sin(t*2.),.1,t,1.-ease(5.,6.,t)),ease(4.8,5.07,t)*(1.-ease(7.79,8.,t)));
    }
    frag=vec4(c,1.);
}
