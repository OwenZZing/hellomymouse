// The Korean lab uses English instrument labels. Match the referring home page.
if (new URLSearchParams(location.search).get('lang') === 'en') {
  document.querySelectorAll('.seriesLink,.startBack').forEach(el=>el.href='/en#lab-simulator');
  document.querySelector('.startBack').innerHTML='<span aria-hidden="true">←</span> Lab Simulator';
  document.querySelector('.seriesLink').setAttribute('aria-label','Back to Lab Simulator');
  const homeLink=document.querySelector('.back');
  homeLink.href='/en#lab-simulator';
  homeLink.setAttribute('aria-label','Back to Lab Simulator');
  document.querySelectorAll('.release').forEach(b=>b.textContent='Beta');
  document.title='Confocal Lab · ZEN Blue v0.3 (Beta) | Hellomymouse';
}
// Reuse the existing professor portrait, but let the exercise start independently.
Promise.all([
  import('../surgery-trainer/dr-kim-welcome-223-a.js'),
  import('../surgery-trainer/dr-kim-welcome-223-b.js')
]).then(([a,b])=>{
  const uri=a.default+b.default;
  for (const image of document.querySelectorAll('.portrait img')) {
    image.src=uri;
    image.hidden=false;
  }
}).catch(()=>document.querySelectorAll('.portrait').forEach(el=>el.hidden=true));

// Fictional optical volume. All fields share one world coordinate system.
// The surface tilts with X and Y. The structure within it is deterministic.
function virtualFocus(col,row,scale=1) {
  return Math.round((2.5*col-2*row)*scale*10)/10;
}
function virtualSection(n,col,row,z,scale=1) {
  return opticalVolume(n,col,row,z,scale);
}
function makeField(n=640) {
  return {channels:virtualSection(n,0,0,0).slice().reverse(),focus:0};
}
const opticalVolume=(()=>{
  const span=512,planes=7,step=2,TAU=Math.PI*2;
  const cache=new Map(),limit=52*1024*1024;
  let used=0,last,working;
  const clamp=x=>Math.min(1,Math.max(0,x));
  function hash(x,y,k) {
    let a=Math.imul(x,0x45d9f3b)^Math.imul(y,0x7f4a7c15)^Math.imul(k,0x9e3779b1);
    a=Math.imul(a^(a>>>16),0x7feb352d);
    a=Math.imul(a^(a>>>15),0x846ca68b);
    return (a^(a>>>16))>>>0;
  }

  // Build a tile once, in depth coordinates relative to the local surface.
  // Each feature is seeded at its world anchor, not at a tile boundary.
  function build(n,ox,oy) {
    const s=n/span,margin=4,W=n+margin*2,N=W*W;
    const vox=new Uint16Array(3*planes*N);
    let seed=1;
    function random() {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return seed/4294967296;
    }
    const pick=(a,b)=>a+(b-a)*random();
    function scatter(pitch,border,key,emit) {
      const x0=Math.floor((ox/s-border)/pitch), x1=Math.floor(((ox+n)/s+border)/pitch);
      const y0=Math.floor((oy/s-border)/pitch), y1=Math.floor(((oy+n)/s+border)/pitch);
      for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++) {
        seed=hash(i,j,key);
        const x=(i+random())*pitch*s-ox+margin-.5;
        const y=(j+random())*pitch*s-oy+margin-.5;
        emit(x,y);
      }
    }
    // Deposit a smoothly tapered spot. Linear sharing between adjacent
    // depth planes avoids discontinuities along a branching fibre.
    function spot(c,x,y,z,width,gain) {
      const r=Math.max(1.23,width*s*2.65);
      if(x+r<0||y+r<0||x-r>=W||y-r>=W)return;
      const inv=1/(r*r),depth=Math.max(0,Math.min(5.99999,z/step+3));
      const k=depth|0,a=(c*planes+k)*N,b=a+N;
      const g=gain*1536*Math.min(1,width*s*2.65/r),g2=g*(depth-k),g1=g-g2;
      const x0=Math.max(0,Math.ceil(x-r)),x1=Math.min(W-1,Math.floor(x+r));
      const y0=Math.max(0,Math.ceil(y-r)),y1=Math.min(W-1,Math.floor(y+r));
      for(let v=y0;v<=y1;v++) {
        const d=1-(v-y)*(v-y)*inv;
        for(let u=x0;u<=x1;u++) {
          const f=d-(u-x)*(u-x)*inv;
          if(f>0){
            const w=f*f*f,m=v*W+u;
            vox[a+m]+=w*g1+.5;vox[b+m]+=w*g2+.5;
          }
        }
      }
    }
    function branch(c,x,y,z,angle,len,width,light,depth,haze=false) {
      // Isolate branch noise so culling never changes any other feature.
      const saved=seed;
      const bound=(len*(depth===2?1.51:depth===1?1.31:1)+width*5+8)*s+2;
      if(x+bound>=0&&y+bound>=0&&x-bound<W&&y-bound<W)
        trace(c,x,y,z,angle,len,width,light,depth,haze);
      seed=(Math.imul(saved,22695477)+1)>>>0;
    }
    function trace(c,x,y,z,angle,len,width,light,depth,haze) {
      const phase=random()*TAU,fork=pick(.3,.68)*len,dir=pick(-.036,.036);
      const glia=c===2&&!haze;
      let turn=0,bead=pick(3,12),split=false;
      for(let t=0;t<len;t+=.86) {
        if((t|0)%12===0){
          const radius=((len-t)+(depth&&!split?len*.61:0)+width*5+8)*s+2;
          if(x+radius<0||y+radius<0||x-radius>=W||y-radius>=W)return;
        }
        turn=turn*.87+(random()-.5)*(glia?.064:.026);
        angle+=turn+(random()-.5)*(glia?.25:.12);
        x+=.86*s*Math.cos(angle);y+=.86*s*Math.sin(angle);
        const level=z+dir*t+.54*Math.sin(t*.042+phase);
        const taper=1-.68*t/len;
        const size=Math.max(.44,width*taper*(1+.18*Math.sin(phase+t*.31)));
        const p=light*(.5+.5*taper)*pick(.66,1.34)*clamp((len-t)*.17);
        spot(c,x,y,level,size,p*.36/size);
        if(t>bead){
          const phi=angle+(random()<.5?-1.53:1.53),rad=size*s*pick(.5,1.9);
          const u=x+Math.cos(phi)*rad,v=y+Math.sin(phi)*rad;
          spot(c,u,v,level,pick(.48,1.03),light*pick(.3,.91));
          if(!haze&&!glia&&random()<.35)
            spot(2,u+pick(-2,2)*s,v+pick(-2,2)*s,level,pick(.5,1.12),pick(.24,.8));
          bead+=pick(3,glia?7:12);
        }
        if(depth>0&&t>=fork&&!split) {
          split=true;
          const side=random()<.5?1:-1;
          branch(c,x,y,level,angle+side*pick(.44,1.08),len*pick(.32,.62),
                 Math.max(.5,size*.72),light*pick(.56,.95),depth-1,haze);
          angle-=.1*side;
        }
      }
    }
    // A soma and its nucleus share a depth and an orientation. Texture is
    // seeded per sample to keep overlaps exact even when the crop changes.
    function body(c,x,y,z,r,axis,ratio,power) {
      const a=Math.cos(axis),b=Math.sin(axis),phase=random()*TAU;
      const d=Math.max(0,Math.min(5.99999,z/step+3)),k=d|0;
      const base=(c*planes+k)*N,amp=power*1536,g1=amp*(1+k-d),g2=amp*(d-k);
      const bound=r*s*1.42;
      const y0=Math.max(0,Math.ceil(y-bound)),y1=Math.min(W-1,Math.floor(y+bound));
      const x0=Math.max(0,Math.ceil(x-bound)),x1=Math.min(W-1,Math.floor(x+bound));
      for(let v=y0;v<=y1;v++)for(let u=x0;u<=x1;u++) {
        const dx=(u-x)/(r*s),dy=(v-y)/(r*s);
        const X=a*dx+b*dy,Y=(a*dy-b*dx)/ratio;
        const rho=Math.sqrt(X*X+Y*Y);
        if(rho>1.4)continue;
        const phi=Math.atan2(Y,X);
        const wavy=1+(c?.105:.054)*Math.sin(3*phi+phase)+.041*Math.sin(5*phi);
        const q=rho/wavy;
        const grain=.69+.62*hash(u+ox,v+oy,33+c)/4294967296;
        const ring=q-.78;
        const f=c
          ? clamp(3.4*(1.17-q))*(.14+.86*clamp((q-.38)*4))*
            (.77+.15*Math.cos(6*X+4*Y+phase)+.11*Math.sin(17*Y+6*X))
          : clamp((1.12-q)*4.5)*(.65+.14*Math.sin(Y*4+phase)+.29*Math.exp(-65*ring*ring));
        const j=base+v*W+u;
        vox[j]+=f*grain*g1+.5;vox[j+N]+=f*grain*g2+.5;
      }
    }
    function nucleus(x,y,z,r,axis,ratio,p) {
      body(0,x,y,z,r,axis,ratio,p);
      for(let j=0;j<r+1;j++){
        const dx=pick(-.59,.59)*r*s,dy=pick(-.5,.5)*r*s*ratio;
        spot(0,x+Math.cos(axis)*dx-Math.sin(axis)*dy,y+Math.sin(axis)*dx+Math.cos(axis)*dy,
             z,pick(.44,1.05),p*pick(.18,.65));
      }
    }
    function cell(c,x,y) {
      const glia=c===2,axis=pick(0,TAU),ratio=pick(.64,.94);
      const z=pick(-6.5,6.5),r=glia?pick(5.4,9.1):pick(9.4,16);
      const p=glia?pick(.62,1.15):pick(.74,1.29);
      const arms=glia?5+Math.floor(4*random()):4+Math.floor(3*random());
      body(c,x,y,z,r,axis,ratio,p);
      nucleus(x+.06*r*s,y-.06*r*s,z,r*(glia?.64:.51),axis,ratio,pick(.52,.98));
      for(let j=0;j<arms;j++) {
        const angle=axis+j*TAU/arms+pick(-.41,.41);
        const dx=Math.cos(angle-axis),dy=Math.sin(angle-axis)/ratio;
        const radius=r*s/Math.sqrt(dx*dx+dy*dy);
        const a=Math.cos(angle)*radius,b=Math.sin(angle)*radius;
        const trunk=!glia&&j===0;
        const len=glia?pick(19,48):trunk?pick(88,168):pick(40,109);
        const width=glia?pick(.7,1.6):trunk?pick(1.9,3.1):pick(1,2.46);
        const gain=p*pick(.59,1.06);
        spot(c,x+.84*a,y+.84*b,z,width*1.42,gain*.51);
        branch(c,x+.72*a,y+.72*b,z,angle,len,width,gain,trunk?2:1);
      }
      for(let i=0;i<1.6*r;i++) {
        const phi=random()*TAU,d=pick(.42,1.01)*r*s;
        spot(c,x+Math.cos(phi)*d,y+Math.sin(phi)*d*ratio,z,pick(.51,1.31),p*pick(.15,.69));
      }
    }

    scatter(76,307,1,(x,y)=>cell(1,x,y));
    scatter(59,94,2,(x,y)=>cell(2,x,y));
    scatter(20,19,3,(x,y)=>nucleus(x,y,pick(-6.6,6.6),pick(2.84,5.9),random()*TAU,pick(.56,.96),pick(.35,1.13)));
    scatter(31,175,4,(x,y)=>{
      const axis=random()<.55?pick(0,TAU):pick(-1.46,-.59),soft=random()<.3;
      branch(random()<.27?2:1,x,y,pick(-6,6),axis,pick(35,137),
             soft?pick(1.23,2.3):pick(.42,.9),soft?pick(.027,.085):pick(.058,.21),0,true);
    });
    scatter(6,14,5,(x,y)=>{
      spot(random()<.66?2:1,x,y,pick(-6,6),pick(.43,.92),Math.pow(random(),3)*.69);
    });
    // Compact the sparse layers to bytes after adding a diffuse fringe.
    const count=n*n,packed=new Uint8ClampedArray(3*planes*count);
    for(let layer=0;layer<planes*3;layer++){
      let i=layer*count;
      for(let y=0;y<n;y++){
        let j=layer*N+(y+margin)*W+margin;
        for(let x=0;x<n;x++,j++,i++){
          const halo=vox[j-2]+vox[j+2]+vox[j-2*W]+vox[j+2*W];
          packed[i]=(vox[j]+.031*halo)*.094;
        }
      }
    }
    return packed;
  }

  // Axial response table. The bright middle layers give way to sparse
  // structure toward both surfaces of the fictional section.
  const response=new Float32Array(planes*32768);
  for(let k=0;k<planes;k++){
    const h=step*(k-3);
    for(let j=0;j<32768;j++){
      const dz=(j-16384)/512-h;
      response[j*planes+k]=(1-.013*h*h)*(.83+.17*Math.exp(-Math.pow(dz+h,2)/7))*
        (.95*Math.exp(-dz*dz/3.6)+.055*Math.exp(-dz*dz/12))/161;
    }
  }
  // A sparse tile uses a presence bitmap and only the nonempty 4-byte
  // groups. Keep just the most recently used tile expanded for Z scrubbing.
  function pack(data) {
    const words=new Uint32Array(data.buffer,0,data.length>>>2);
    const bits=new Uint32Array(Math.ceil(words.length/32));
    let count=0;
    for(let i=0;i<words.length;i++)if(words[i]){bits[i>>>5]|=1<<(i&31);count++}
    const values=new Uint32Array(count);
    for(let i=0,j=0;i<words.length;i++)if(words[i])values[j++]=words[i];
    const tail=data.slice(words.length*4);
    return {bits,values,tail,length:data.length,byteLength:bits.byteLength+values.byteLength+tail.byteLength};
  }
  function unpack({bits,values,tail,length}) {
    const data=new Uint8ClampedArray(length),words=new Uint32Array(data.buffer,0,length>>>2);
    let j=0;
    for(let i=0;i<bits.length;i++){
      let m=bits[i];
      while(m) {
        words[i*32+31-Math.clz32(m&-m)]=values[j++];
        m&=m-1;
      }
    }
    data.set(tail,words.length*4);
    return data;
  }
  function section(n,col,row,z,scale) {
    const stride=Math.round(n*scale),ox=Math.round(col*stride),oy=Math.round(row*stride);
    const key=n+'/'+ox+'/'+oy;
    if(last&&key===last.key&&last.z===z)return last.rgb;
    if(!working||working.key!==key){
      let saved=cache.get(key);
      if(saved){
        cache.delete(key);
        working={key,data:unpack(saved)};
      }else{
        working={key,data:build(n,ox,oy)};
        saved=pack(working.data);
        used+=saved.byteLength;
        while(cache.size&&(used>limit||cache.size>=36)){
          const first=cache.keys().next().value;
          used-=cache.get(first).byteLength;cache.delete(first);
        }
      }
      cache.set(key,saved);
    }
    const data=working.data;
    const count=n*n,rgb=[new Float32Array(count),new Float32Array(count),new Float32Array(count)];
    const z0=(z+.25)*512+16384;
    const dX=new Int32Array(n);
    for(let x=0;x<n;x++)dX[x]=Math.round(1280*(ox+x+.5)/n);
    for(let y=0,i=0;y<n;y++){
      const rowZ=Math.round(z0+1024*(oy+y+.5)/n);
      for(let x=0;x<n;x++,i++){
        const j=rowZ-dX[x];
        if(j<9216||j>23552)continue;
        const k=j*planes;
        let m=i;
        for(let c=0;c<3;c++,m+=7*count) {
          const v=data[m]*response[k]+data[m+count]*response[k+1]
                 +data[m+2*count]*response[k+2]+data[m+3*count]*response[k+3]
                 +data[m+4*count]*response[k+4]+data[m+5*count]*response[k+5]
                 +data[m+6*count]*response[k+6];
          rgb[c][i]=v<.63?v:.63+.34*(1-Math.exp(-2.94*(v-.63)));
        }
      }
    }
    last={key,z,rgb};
    return rgb;
  }
  return section;
})();

// Stitch a row-major stream of square, three-channel tiles in place.
// Pixel centers share the overlap, with no hidden full-frame weight buffer.
const Mosaic = (() => {
  function build(n, cols, rows, overlapPct) {
    const stride = Math.round(n * (1 - overlapPct / 100));
    const width = n + (cols - 1) * stride, height = n + (rows - 1) * stride;
    const raw = Array.from({length:3}, () => new Uint8ClampedArray(width * height));
    return {n:width, h:height, stride, raw};
  }

  function place(mosaic, tileRaw, col, row) {
    const {n:width, h:height, stride, raw} = mosaic;
    const size = Math.sqrt(tileRaw[0].length), x0 = col * stride, y0 = row * stride;
    if (!Number.isInteger(size) || !Number.isInteger(row) || !Number.isInteger(col) ||
        col < 0 || row < 0 || x0 + size > width || y0 + size > height ||
        tileRaw.length !== 3 || tileRaw.some(a => a.length !== size * size)) {
      throw new RangeError('Invalid tile dimensions or position');
    }
    const overlap = size - stride, left = col ? overlap : 0, top = row ? overlap : 0;
    const right = x0 + size < width ? stride : size;
    for (let c = 0; c < 3; c++) {
      const src = tileRaw[c], dest = raw[c];
      for (let y = 0; y < size; y++) {
        const i = y * size, j = (y0 + y) * width + x0;
        const wy = y < top ? (y + .5) / top : 1;
        for (let x = 0; x < left; x++) {
          const weight = wy * (x + .5) / left;
          dest[j+x] += (src[i+x] - dest[j+x]) * weight;
        }
        if (y >= top) {
          dest.set(src.subarray(i + left, i + size), j + left);
          continue;
        }
        for (let x = left; x < right; x++) {
          dest[j+x] += (src[i+x] - dest[j+x]) * wy;
        }
        // At a four-tile junction the next column still owes wx * wy.
        // Normalize the current partial sum to keep constant fields constant.
        for (let x = right; x < size; x++) {
          const wx = (x - right + .5) / overlap;
          const weight = wy * (1 - wx) / (1 - wx * wy);
          dest[j+x] += (src[i+x] - dest[j+x]) * weight;
        }
      }
    }
    return mosaic;
  }

  function maxInto(destRaw, newRaw) {
    for (let c = 0; c < 3; c++) {
      const a = destRaw[c], b = newRaw[c];
      if (a.length !== b.length) throw new RangeError('Projection dimensions do not match');
      for (let i = 0; i < a.length; i++) a[i] = Math.max(a[i], b[i]);
    }
    return destRaw;
  }

  function measure(raw) {
    const hist = [], stats = [];
    for (const a of raw) {
      const bins = new Uint32Array(256);
      for (let i = 0; i < a.length; i++) bins[a[i]]++;
      let total = 0, high = 0;
      const limit = a.length * .998;
      while (high < 255 && (total += bins[high]) < limit) high++;
      hist.push(bins);
      stats.push({sat:bins[255] / a.length * 100, high});
    }
    return {hist, stats};
  }
  return {build, place, maxInto, measure};
})();

// A position in a scan is a center, never a live pointer to the focus slider.
const ScanPlan=(()=>{
 const initial=()=>({stack:false,tiles:false,first:null,last:null,interval:1,cols:3,rows:2,overlap:10,at:0,points:{}});
 const key=(x,y)=>String.fromCharCode(65+y)+(x+1);
 const list=p=>Array.from({length:p.tiles?p.rows*p.cols:1},(_,i)=>{
   const x=i%p.cols,y=Math.floor(i/p.cols),id=key(x,y);
   return {x,y,id,...(p.tiles?p.points[id]:{})};
 });
 function levels(p){
  if(!p.stack)return [0];
  if(![p.first,p.last].every(v=>Number.isFinite(v)&&Math.abs(v)<=25)||p.first===p.last||!Number.isFinite(p.interval)||p.interval<.1||p.interval>50)return [];
  // Hundredths of a micrometre as integers so a short final step never duplicates Last.
  const a=Math.round(p.first*100),b=Math.round(p.last*100),step=Math.sign(b-a)*Math.round(p.interval*100);
  if(!step)return [];
  const count=Math.ceil(Math.abs((b-a)/step));
  return Array.from({length:count+1},(_,i)=>i===count?b/100:(a+step*i)/100);
 }
 function build(p,n,z){
  const tiles=list(p),zs=levels(p),cols=p.tiles?p.cols:1,rows=p.tiles?p.rows:1;
  const step=Math.round(n*(1-p.overlap/100)),middle=p.stack?(p.first+p.last)/2:0;
  const relative=zs.map(v=>Math.round((v-middle)*100)/100);
  let missing=0,bad='';
  for(const t of tiles){
    if(!p.tiles)t.z=p.stack?middle:z;
    if(!Number.isFinite(t.z)){missing++;continue}
    t.zs=relative.map(j=>Math.round((t.z+j)*100)/100);
    if(!bad&&t.zs.some(v=>Math.abs(v)>25))bad=t.id;
  }
  const total=tiles.length*zs.length;
  const error=p.stack&&!zs.length?(p.first==null||p.last==null?'Set First와 Set Last를 모두 지정하세요.':p.first===p.last?'First와 Last의 Z 위치를 다르게 지정하세요.':'Interval은 0.1–50 µm로 지정하세요.'):
   missing?'Z 미지정 '+missing+'곳 · 시야를 골라 Set Z를 누르세요.':
   bad?bad+'의 범위가 ±25 µm를 넘어요. 중심 Z나 폭을 조정하세요.':
   total>640?'한 번에 최대 640장 · Interval을 늘리거나 타일 수를 줄이세요.':'';
  return {tiles,cols,rows,scale:p.tiles?1-p.overlap/100:1,zs,relative,total,missing,error,
          width:n+step*(cols-1),height:n+step*(rows-1),step,stack:p.stack,mapped:p.tiles,interval:p.interval,overlap:p.overlap};
 }
 // Fit a least-squares plane to explicit support positions. Retain all measured values.
 function surface(p){
  const tiles=list(p),anchors=tiles.filter(t=>t.kind==='manual'),k=anchors.length,one=p.cols===1||p.rows===1;
  if(k<(one?2:3))return one?'서로 다른 두 타일에서 Set Z를 눌러 주세요.':'한 직선 위에 있지 않은 세 곳 이상에서 Set Z를 눌러 주세요.';
  const avg=prop=>anchors.reduce((a,t)=>a+t[prop],0)/k;
  const X=avg('x'),Y=avg('y'),Z=avg('z');
  let xx=0,yy=0,xy=0,xz=0,yz=0;
  for(const a of anchors){
   const x=a.x-X,y=a.y-Y,z=a.z-Z;
   xx+=x*x;yy+=y*y;xy+=x*y;xz+=x*z;yz+=y*z;
  }
  const det=xx*yy-xy*xy;
  if(!one&&det<1e-8)return '기준점이 한 줄에 있어요. 다른 줄에도 기준점을 추가하세요.';
  const dx=one?(xx?xz/xx:0):(xz*yy-yz*xy)/det;
  const dy=one?(yy?yz/yy:0):(yz*xx-xz*xy)/det;
  const updates={};
  for(const t of tiles){
   if(t.kind==='manual')continue;
   const z=Math.round((Z+dx*(t.x-X)+dy*(t.y-Y))*10)/10;
   if(Math.abs(z)>25)return t.id+'의 예측값이 초점 범위를 벗어나요. 기준점을 다시 확인하세요.';
   updates[t.id]={z,kind:'fit'};
  }
  Object.assign(p.points,updates);return '';
 }
 return {initial,key,list,levels,build,surface};
})();

'use strict';
const $=id=>document.getElementById(id),all=q=>Array.from(document.querySelectorAll(q));
const icons={
 home:'M3 10l9-8 9 8v11h-6v-7H9v7H3z',
 camera:'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0a4 4 0 1 1 8 0',
 video:'M2 6h13v12H2z M15 10l7-4v12l-7-4z',
 cross:'M20 12a8 8 0 1 1-16 0a8 8 0 1 1 16 0 M12 1v6m0 10v6M1 12h6m10 0h6',
 rotate:'M4 11a8 8 0 1 1 1 6 M4 4v7h7',
 layers:'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
 folder:'M2 5h7l3 3h10v12H2z M2 11h20',save:'M12 3v12m-5-5 5 5 5-5 M3 15v5h18v-5',
 play:'M6 4v16l14-8z',stop:'M5 5h14v14H5z',tube:'M8 3h8M10 3v7L4 20h16l-6-10V3M8 14h8',
 book:'M12 6C8 3 5 4 2 4v15q6-2 10 1 4-3 10-1V4q-7-1-10 2v14',
 bulb:'M9 17h6c0-4 4-5 4-9A7 7 0 0 0 5 8c0 4 4 5 4 9M10 21h4'
};
const icon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[name]+'"/></svg>';
all('i[data-i]').forEach(i=>i.innerHTML=icon(i.dataset.i));
const clamp=(x,min=0,max=255)=>Math.max(min,Math.min(x,max)),copy=x=>JSON.parse(JSON.stringify(x));
const channel=['DAPI','AF488','AF568'],colors=['#679aff','#56eda1','#ff747c'],palette=[[.24,.43,1],[.12,1,.36],[1,.18,.20]],ids=[0,1,2];
const createCanvas=n=>{const c=document.createElement('canvas');c.width=c.height=n;return c};
let plan=ScanPlan.initial(),job=null,movie=null,scanToken=0,redrawFrame=0;
const defaults=()=>({n:512,speed:6,avg:1,z:0,enabled:[true,true,true],settings:ids.map(()=>({gain:50,laser:50,offset:0}))});
const appearance=()=>({shown:[true,true,true],single:false,index:0,range:false,black:0,gamma:1,white:255});
let setup=defaults(),look=appearance(),selected=1,mode='',docs=[],current,serial=0,timer,split=false,zoom=1,panX=0,panY=0,grip=null,stage=0,lesson=true,hints=0,mistakes=0,runSnaps=0;
let currentView='acq',toastTimer,feedbackPending=false;
const target=$('screen'),ctx=target.getContext('2d',{alpha:false}),area=$('area');
function toast(text){
 clearTimeout(toastTimer);$('toast').textContent=text;$('toast').hidden=false;
 toastTimer=setTimeout(()=>$('toast').hidden=true,3500);
}
function feedback(text){$('feedback').textContent=text;toast(text);feedbackPending=true}
function clearNote(){
 if(!feedbackPending)return;
 feedbackPending=false;$('toast').hidden=true;
 $('feedback').textContent=lesson?['지금은 화면에 보이는 채널과 원본의 채널 수를 비교해 보세요.','빨간 표시가 줄었는지 확인해 보세요.','세 채널을 한눈에 비교해 보세요.','초점을 옮기고 양 끝을 기록해 보세요.','여러 시야에서 초점을 각각 확인해 보세요.','실습 완료'][stage]:'설정을 바꿔서 다른 문서와 비교해 보세요.';
}
function pct(hist,f){let sum=0,total=0;for(const v of hist)total+=v;for(let j=0;j<256;j++){sum+=hist[j];if(sum>=total*f)return j}return 255}
// Repeatable detector noise lets a large stack be revisited without retaining every plane in memory.
function capture(cfg,n,pos,z,scale,seed,fast=false){
 const fields=virtualSection(n,pos.x,pos.y,z,scale),px=n*n,raw=[];
 const sigma=fast?4.3:(.6+cfg.speed*.46)/Math.sqrt(cfg.avg);
 let state=seed|0;
 for(const c of ids){
  const vals=new Uint8ClampedArray(px),s=cfg.settings[c],plane=fields[c];
  const mult=(s.laser/50)*Math.pow(2,(s.gain-50)/32)*248;
  if(cfg.enabled[c]){
   for(let i=0;i<px;i++){
    const light=plane[i]*mult;
    state=(Math.imul(1664525,state)+1013904223)|0;
    const noise=(((state>>>24)+((state>>>16)&255)+((state>>>8)&255))-382.5)/256;
    vals[i]=light+noise*sigma*(.7+Math.sqrt(light)*.19)+s.offset;
   }
  }
  raw.push(vals);
 }
 return raw;
}
function acquire(config,preview=''){
 const cfg=copy(config),n=preview==='live'?256:cfg.n;
 const pos=ScanPlan.list(plan)[plan.tiles?plan.at:0];
 const raw=capture(cfg,n,pos,cfg.z,plan.tiles?1-plan.overlap/100:1,Math.random()*4294967296,preview==='live');
 return {cfg,n,h:n,raw,...Mosaic.measure(raw),name:preview?'Preview':'',temp:!!preview,location:pos.id};
}
function visible(frame=current){return ids.filter(i=>frame.cfg.enabled[i]&&(look.single?look.index===i:look.shown[i]))}
function renderPlane(frame,indices,dest,display=look){
 const {n,h,raw}=frame;
 if(dest.width!==n||dest.height!==h){dest.width=n;dest.height=h}
 const paint=dest.getContext('2d'),img=paint.createImageData(n,h),a=img.data;
 const table=new Uint8ClampedArray(256),grey=display.range;
 for(let j=0;j<256;j++)table[j]=Math.pow(clamp((j-display.black)/(display.white-display.black),0,1),.83/display.gamma)*255;
 const use=ids.map(i=>indices.includes(i)&&frame.cfg.enabled[i]);
 for(let i=0,j=0;i<n*h;i++,j+=4){
  const b=use[0]?raw[0][i]:0,g=use[1]?raw[1][i]:0,r=use[2]?raw[2][i]:0;
  if(grey&&indices.length){
    const top=Math.max(b,g,r);
    if(top===0)a[j+2]=255;
    else if(top===255)a[j]=255;
    else a[j]=a[j+1]=a[j+2]=table[top];
  }else{
    const bi=use[0]?table[b]:0,gi=use[1]?table[g]:0,ri=use[2]?table[r]:0;
    a[j]=ri+bi*.24+gi*.12;a[j+1]=gi+bi*.43+ri*.18;a[j+2]=bi+gi*.36+ri*.20;
  }
  a[j+3]=255;
 }
 paint.putImageData(img,0,0);return dest;
}
const work=createCanvas(512);
function picture(frame,canvas,display=look,tiles=split){
 const {n,h}=frame,indices=visible(frame);
 if(!tiles){renderPlane(frame,indices,canvas,display);return}
 if(canvas.width!==n*2||canvas.height!==h*2){canvas.width=n*2;canvas.height=h*2}
 const paint=canvas.getContext('2d');paint.fillStyle='#030609';paint.fillRect(0,0,n*2,h*2);
 for(let c=0;c<4;c++){
   const x=(c%2)*n,y=(c>>1)*h,S=Math.min(n,h);
   const idx=c===3?indices:frame.cfg.enabled[c]?[c]:[];
   paint.drawImage(renderPlane(frame,idx,work,display),x+2,y+2,n-4,h-4);
   paint.font='600 '+Math.round(S*.054)+'px Segoe UI, sans-serif';
   const str=(channel[c]||'Merged')+(!idx.length?'  —':'');
   paint.fillStyle='#080c14cb';paint.fillRect(x+4,y+4,paint.measureText(str).width+24,S*.085);
   paint.fillStyle=colors[c]||'#eef4ff';paint.fillText(str,x+14,y+S*.066);
 }
}
function graph(){
 const h=$('hist'),p=h.getContext('2d'),w=h.width,v=h.height,idx=visible();
 p.clearRect(0,0,w,v);p.strokeStyle='#425068';p.lineWidth=1;
 for(let i=1;i<=3;i++){p.beginPath();p.moveTo(w*i/4,0);p.lineTo(w*i/4,v);p.moveTo(0,v*i/4);p.lineTo(w,v*i/4);p.stroke()}
 for(const i of idx){
  p.beginPath();p.moveTo(1,v);p.strokeStyle=colors[i];p.lineWidth=2;
  for(let k=0;k<256;k++){const y=v-1-Math.log1p(current.hist[i][k])/Math.log1p(current.n*current.h)*v;p.lineTo(2+(w-4)*k/255,y)}
  p.stroke();p.lineTo(w,v);p.fillStyle=colors[i]+'18';p.fill();
 }
 p.beginPath();p.strokeStyle='#e7effabd';p.lineWidth=1.7;
 for(let j=0;j<256;j++)p.lineTo(j*w/255,v-Math.pow(clamp((j-look.black)/(look.white-look.black),0,1),1/look.gamma)*v);
 p.stroke();$('histLegend').textContent=look.range?'0 Blue   /   255 Red':'0 – 255';
}
function fit(){
 const w=area.clientWidth,h=area.clientHeight,scale=Math.min(w/target.width,h/target.height)*zoom;
 const W=target.width*scale,H=target.height*scale;
 const x=Math.max(0,(W-w)/2),y=Math.max(0,(H-h)/2);
 panX=clamp(panX,-x,x);panY=clamp(panY,-y,y);
 const style={width:W+'px',height:H+'px',left:((w-W)/2+panX)+'px',top:((h-H)/2+panY)+'px'};
 Object.assign(target.style,style,{cursor:zoom>1?'grab':'crosshair'});
 Object.assign($('overlayGrid').style,style);
 $('zoomValue').textContent=Math.round(zoom*100)+'%';$('in').disabled=zoom>=8;$('out').disabled=zoom<=1;
}
function changeZoom(x){zoom=clamp(x,1,8);fit()}
function fitAll(){panX=panY=0;changeZoom(1)}
$('in').onclick=()=>changeZoom(zoom+.25);$('out').onclick=()=>changeZoom(zoom-.25);
$('fit').onclick=$('center').onclick=fitAll;
new ResizeObserver(fit).observe(area);
area.onwheel=e=>{if(e.ctrlKey)return;e.preventDefault();if(job)return;
 if(!e.shiftKey&&current.series?.stack&&!mode){browseStep(Math.sign(e.deltaY));return}
 if(!e.shiftKey&&(mode||current.temp)&&(plan.stack||plan.tiles)){wheelFocus(e);return}
 changeZoom(zoom+Math.sign(-e.deltaY)*.25)};
area.onpointerdown=e=>{grip=[e.clientX-panX,e.clientY-panY];area.setPointerCapture(e.pointerId)};
area.onpointerup=area.onpointercancel=()=>grip=null;
area.onpointermove=e=>{
 if(grip){panX=e.clientX-grip[0];panY=e.clientY-grip[1];fit()}
 const box=target.getBoundingClientRect(),x=(e.clientX-box.left)/box.width,y=(e.clientY-box.top)/box.height;
 if(Math.min(x,y)<0||Math.max(x,y)>=1||!current)return clearPoint();
 const {n,h}=current,X=Math.floor(x*(split?2:1)*n)%n,Y=Math.floor(y*(split?2:1)*h)%h;
 $('coords').textContent='X '+X+'  Y '+Y+pointLabel(X,Y);
 $('rgb').textContent=ids.map((i)=>current.cfg.enabled[i]?['B','G','R'][i]+' '+current.raw[i][Y*n+X]:'').join('  ');
};
function clearPoint(){$('coords').textContent='';$('rgb').textContent=''}
area.onpointerleave=clearPoint;
function summarize(frame){
 const stats=frame.stats[1],on=frame.cfg.enabled;
 const info=[['Image',frame.n+' × '+frame.h],['Acquired',on.filter(Boolean).length+' ch'],['Visible',visible().length+' ch'],['AF488 · 255',on[1]?stats.sat.toFixed(2)+'%':'—'],['AF488 · P99.8',on[1]?stats.high:'—']];
 if(frame.series){
  const p=frame.series;
  if(p.mapped)info.push(['Tiles',p.cols+' × '+p.rows+' · '+p.overlap+'%']);
  if(p.stack)info.push(['Z-Stack',p.zs.length+' Z · '+p.interval.toFixed(2)+' µm'+(shortTail(p)?' *':'')]);
  if(!p.mapped&&p.stack)info.push(['First / Last',fmtZ(p.zs[0])+' / '+fmtZ(p.zs.at(-1))]);
 }else if(!frame.ref)info.push(['Z · '+frame.location,fmtZ(frame.cfg.z)+' µm']);
 $('info').innerHTML=info.map(([k,v])=>'<div><span>'+k+'</span><b>'+v+'</b></div>').join('');
 if(lesson&&stage===1&&look.range&&mode&&frame.cfg.enabled[1]&&!feedbackPending){
   const sat='AF488 포화 '+stats.sat.toFixed(2)+'%';
   const tip=stats.sat>.1?'밝은 부분이 뭉개져요.':stats.high<155||Math.abs(frame.cfg.z)>2?'밝은 구조를 확인해 주세요.':'밝은 구조가 잘 보여요.';
   $('feedback').textContent=sat+' · '+tip;
 }
}
function render(){
 picture(current,target);graph();summarize(current);
 $('imgTitle').textContent=current.name;$('size').textContent=current.n+' × '+current.h+' · 8 bit';
 $('status').textContent=mode&&lesson&&stage===1&&look.range?'AF488 · '+(current.cfg.enabled[1]?current.stats[1].sat.toFixed(2)+'% 포화':'OFF'):mode?mode.toUpperCase():current.temp?'STOPPED':current.ref?'REFERENCE':current.series?current.series.mapped?'TILES':'Z-STACK':'SNAP';
 $('activity').textContent=mode?mode==='live'?'Live preview':'Continuous scan':current.temp?'Preview stopped':'Ready';
 $('runMark').classList.toggle('lit',!!mode);
 $('scanLabel').hidden=!mode;document.querySelector('.scan').hidden=!mode;
 if(mode)$('scanLabel').textContent=mode==='live'?'● LIVE':'● CONTINUOUS';
 syncViewer();fit();
}
function thumbs(){
 const list=$('docList');list.replaceChildren();
 for(const d of docs){
   const b=document.createElement('button');b.className='doc'+(current===d?' sel':'');b.setAttribute('aria-pressed',String(current===d));
   const pic=createCanvas(66);
   if(!d.thumb){
    d.thumb=createCanvas(66);
    const k=66/Math.max(d.n,d.h);
    d.thumb.getContext('2d').drawImage(renderPlane(d,ids,work,appearance()),(66-d.n*k)/2,(66-d.h*k)/2,d.n*k,d.h*k);
   }
   pic.getContext('2d').drawImage(d.thumb,0,0);
   b.append(pic);const s=document.createElement('span');s.textContent=d.name;
   const small=document.createElement('small');small.textContent=d.n+' × '+d.h+' · '+(d.series?.stack?d.series.zs.length+' Z':d.cfg.enabled.filter(Boolean).length+' ch');s.append(small);b.append(s);
   b.onclick=()=>openDoc(d);list.append(b);
 }
}
function stop(){
 clearTimeout(timer);mode='';refresh();render();
}
function openDoc(d){
 if(job)return;haltPlayback();
 clearNote();
 clearTimeout(timer);mode='';current=d;look=appearance();look.index=d.cfg.enabled.findIndex(Boolean);split=false;fitAll();refresh();thumbs();render();
}
function valid(){if(!setup.enabled.some(Boolean)){feedback('촬영할 Track이 하나도 선택되지 않았어요.');return false}return true}
function previewFrame(){
 clearTimeout(timer);cancelAnimationFrame(redrawFrame);if(!mode||job)return;
 current=acquire(setup,mode);render();
 const delay=mode==='live'?255:Math.min(2100,180+(10-setup.speed)*setup.avg*49*(setup.n/512)**2);
 document.querySelector('.scan').style.animationDuration=mode==='live'?'1s':delay/1000+'s';
 timer=setTimeout(previewFrame,delay);
}
function start(which){
 if(job)return;haltPlayback();
 clearNote();
 if(mode===which){stop();return}
 if(!valid())return;
 mode=which;split=false;fitAll();
 if(look.single&&!setup.enabled[look.index])look.index=setup.enabled.findIndex(Boolean);
 previewFrame();refresh();thumbs();
}
function shoot(){
 if(job)return;haltPlayback();
 clearNote();
 if(!valid())return;
 clearTimeout(timer);mode='';const d=acquire(setup);d.recipe=copy(plan);serial++;d.name='Image '+String(serial).padStart(2,'0');d.serial=serial;
 if(lesson)runSnaps++;
 current=d;docs.unshift(d);split=false;
 if(look.single&&!d.cfg.enabled[look.index])look.index=d.cfg.enabled.findIndex(Boolean);
 refresh();thumbs();render();$('docList').scrollTop=0;
 toast(d.name+' · '+d.cfg.enabled.filter(Boolean).length+'개 채널을 촬영했어요.');
}
function save(){
 if(job)return;haltPlayback();
 if(mode||current.temp){feedback('미리보기 이미지예요. Snap으로 문서를 먼저 만드세요.');return}
 const png=createCanvas(1);picture(current,png,{...look,range:false});
 const a=document.createElement('a');a.href=png.toDataURL('image/png');a.download='SIM_'+current.name.replaceAll(' ','_')+(current.series?.stack?(current.max?'_Max':'_Z'+(current.k+1)):'')+(split?'_Split':'')+'.png';a.click();
}

'use strict';
const focusBar=document.querySelector('.focusBar'),micron=x=>Math.round(x*10)/10;
const fmtZ=x=>x==null?'—':(x>0?'+':'')+x.toFixed(Math.abs(x*10-Math.round(x*10))>.001?2:1);
const shortTail=p=>p.stack&&p.zs.length>=2&&Math.abs(Math.abs(p.zs.at(-1)-p.zs.at(-2))-p.interval)>.001;
let focusStep=.5,wheelDebt=0,wheelLast=0,focusDelay,focusRepeat;
const activeTile=()=>ScanPlan.list(plan)[plan.tiles?plan.at:0];
const localFocus=()=>{const t=activeTile();return virtualFocus(t.x,t.y,plan.tiles?1-plan.overlap/100:1)};
function drawDiagram(){
 const c=$('stackDiagram'),g=c.getContext('2d'),f=plan.first,l=plan.last,z=setup.z;
 const low=Math.min(z,f??0,l??0,-4)-1,high=Math.max(z,f??0,l??0,4)+1;
 const y=v=>104-83*(v-low)/(high-low);
 g.setTransform(2,0,0,2,0,0);g.clearRect(0,0,88,123);
 function plane(v,fill,line){
   const h=y(v);
   g.beginPath();g.moveTo(9,h+2);g.lineTo(27,h-7);g.lineTo(78,h-3);g.lineTo(60,h+6);g.closePath();
   g.fillStyle=fill;g.fill();g.strokeStyle=line;g.lineWidth=.85;g.stroke();
 }
 const levels=ScanPlan.levels(plan);
 g.strokeStyle='#6881a1';g.setLineDash([2,3]);g.strokeRect(9,15,69,95);g.setLineDash([]);
 if(!levels.length)for(let j=0;j<7;j++)plane(low+(high-low)*j/6,'#23385740','#51729b');
 else for(let i=0;i<levels.length;i+=Math.ceil(levels.length/14))plane(levels[i],'#5089de29','#7593be');
 g.font='bold 10px Segoe UI';g.textAlign='center';
 if(f!=null){plane(f,'#58b7fd55','#72c1ff');g.fillStyle='#99d7ff';g.fillText('F',19,y(f)+4)}
 if(l!=null){plane(l,'#5ee2ab44','#5ee2ab');g.fillStyle='#9efedc';g.fillText('L',68,y(l)+2)}
 plane(z,'#ffcf6e44','#ffcf6e');g.fillStyle='#ffda88';g.beginPath();g.moveTo(1,y(z)-3);g.lineTo(8,y(z)+1);g.lineTo(1,y(z)+5);g.fill();
}
function showPlan(){
 const multi=plan.stack||plan.tiles;
 $('zOn').checked=plan.stack;$('tileOn').checked=plan.tiles;
 const home=multi?$('advanced'):$('normalFocus');
 if(focusBar.parentElement!==home)home.prepend(focusBar);
 $('advanced').hidden=!multi;$('planLine').hidden=!multi;
 $('stackBox').hidden=!plan.stack;$('tilesBox').hidden=!plan.tiles;
 $('focal').value=setup.z;
 if(document.activeElement!==$('zNumber'))$('zNumber').value=setup.z.toFixed(1);
 $('zDown').disabled=setup.z<=-25;$('zUp').disabled=setup.z>=25;
 $('previewBtn').textContent=mode?'Stop':'Live';toggle($('previewBtn'),!!mode);
 $('position').textContent=plan.tiles?activeTile().id:'';
 if(!multi)return;
 const p=ScanPlan.build(plan,setup.n,setup.z);
 const line=$('planLine');
 line.textContent=p.error||((p.mapped?p.cols+' × '+p.rows+' tiles · ':'')+(p.stack?p.zs.length+' Z · ':'')+p.width+' × '+p.height+' px');
 line.classList.toggle('waiting',!!p.error);line.title=p.error||p.total+'장 촬영';
 if(plan.stack){
  for(const key of ['First','Last']){
   const val=plan[key.toLowerCase()];
   $('go'+key).disabled=val==null;$('go'+key).textContent=val==null?'—':fmtZ(val)+' µm';
  }
  $('sliceSum').textContent=p.zs.length?p.zs.length+' slices':'';
  if(document.activeElement!==$('interval'))$('interval').value=plan.interval.toFixed(2);
  $('extent').textContent=p.zs.length?'Range '+Math.abs(plan.last-plan.first).toFixed(1)+' µm':'초점 이동 후 양 끝을 지정하세요.';
  $('tail').textContent=!p.zs.length?'':shortTail(p)?'끝 간격 '+Math.abs(p.zs.at(-2)-p.zs.at(-1)).toFixed(2)+' µm':p.zs.length+' slices';
  drawDiagram();
 }
 if(!plan.tiles)return;
 $('cols').value=plan.cols;$('rows').value=plan.rows;
 if(document.activeElement!==$('overlap'))$('overlap').value=plan.overlap;
 const t=p.tiles[plan.at],count=p.tiles.length;
 $('tileSum').textContent=(count-p.missing)+' / '+count;
 $('tileZ').textContent=t.id+'  '+fmtZ(t.z);
 const grid=$('tileGrid');
 grid.style.setProperty('--cols',plan.cols);
 grid.style.setProperty('--rows',plan.rows);
 if(grid.childElementCount!==count){
  grid.replaceChildren();
  for(let i=0;i<count;i++){
   const b=document.createElement('button');
   b.innerHTML='<b></b><span></span>';b.onclick=()=>selectTile(i);
   grid.append(b);
  }
 }
 for(const [i,tile] of p.tiles.entries()){
  const b=grid.children[i],kind=tile.kind||'';
  b.dataset.kind=kind;b.firstChild.textContent=tile.id;b.lastChild.textContent=fmtZ(tile.z);
  b.title=tile.id+' · '+(kind==='fit'?'보간값':kind==='manual'?'직접 지정':kind==='fill'?'일괄 지정':'미지정')+(tile.z==null?'':' '+fmtZ(tile.z)+' µm');
  toggle(b,i===plan.at);
 }
 $('eraseTile').disabled=t.z==null;$('nextTile').disabled=count===1;
 $('fillZ').disabled=!p.missing;
 $('localNote').textContent=(p.stack&&p.zs.length?(t.zs?'이 시야의 범위 '+fmtZ(t.zs[0])+' → '+fmtZ(t.zs.at(-1))+' µm':'각 타일의 Z가 스택의 중심이 됩니다.'):'시야 선택 → 초점 이동 → Set Z')+(p.tiles.some(v=>v.kind==='fit')?' · 보라색은 보간값':'');
}
function focusChange(z,immediate=false){
 if(job||!Number.isFinite(z))return;
 setup.z=micron(clamp(z,-25,25));clearNote();
 if(!mode&&setup.enabled.some(Boolean)){start('live');return}
 showPlan();
 if(mode){
  clearTimeout(timer);cancelAnimationFrame(redrawFrame);
  if(immediate)previewFrame();else redrawFrame=requestAnimationFrame(previewFrame);
 }
}
function wheelFocus(e){
 if(job||e.ctrlKey)return;
 e.preventDefault();
 const now=performance.now();
 if(now-wheelLast>160||Math.sign(wheelDebt)!==Math.sign(e.deltaY))wheelDebt=0;
 wheelLast=now;wheelDebt+=e.deltaY*(e.deltaMode?40:1);
 if(Math.abs(wheelDebt)<18)return;
 focusChange(setup.z-Math.sign(wheelDebt)*focusStep);wheelDebt=0;
}
function stopHold(){clearTimeout(focusDelay);clearInterval(focusRepeat)}
function bindFocus(){
 for(const id of ['cols','rows']){
  for(let i=1;i<=4;i++)$(id).append(new Option(i,i));
  $(id).onchange=()=>{
   const tile=activeTile();
   plan[id]=+$(id).value;
   plan.at=Math.min(tile.y,plan.rows-1)*plan.cols+Math.min(tile.x,plan.cols-1);
   const valid=new Set(ScanPlan.list(plan).map(t=>t.id));
   for(const k in plan.points)if(!valid.has(k))delete plan.points[k];
   removeFits();selectTile(plan.at);
  };
 }
 for(const [btn,step] of [[$('zUp'),1],[$('zDown'),-1]]){
  const nudge=()=>focusChange(setup.z+focusStep*step);
  btn.onpointerdown=e=>{
   if(e.button!==0)return;
   stopHold();btn.setPointerCapture(e.pointerId);nudge();
   focusDelay=setTimeout(()=>focusRepeat=setInterval(nudge,75),350);
  };
  btn.onpointerup=btn.onpointercancel=btn.onlostpointercapture=stopHold;
  btn.onclick=e=>{if(e.detail===0)nudge()};
 }
 window.addEventListener('blur',stopHold);
 $('focal').addEventListener('wheel',wheelFocus,{passive:false});
 all('[data-step]').forEach(b=>b.onclick=()=>{
  focusStep=+b.dataset.step;all('[data-step]').forEach(x=>toggle(x,x===b));
 });
 $('previewBtn').onclick=()=>mode?stop():start('live');
 $('focal').oninput=e=>focusChange(+e.target.value);$('focal').onchange=null;
 for(const [id,lo,hi] of [['zNumber',-25,25],['interval',.1,50],['overlap',0,25]]){
  const el=$(id);
  el.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();el.blur()}};
  el.onchange=()=>{
   const val=el.valueAsNumber,prior=id==='zNumber'?setup.z:plan[id];
   if(!Number.isFinite(val)||val<lo||val>hi||(id==='overlap'&&!Number.isInteger(val))){
    el.value=prior;toast(lo+' ~ '+hi+(id==='overlap'?'% 정수':' µm')+' 범위로 입력하세요.');return;
   }
   const x=id==='interval'?Math.round(val*100)/100:micron(val);el.value=x;
   if(id==='zNumber'){focusChange(x,true);return}
   clearNote();
   if(id==='overlap'&&x!==prior){
    plan.points=plan.points.A1?.kind==='manual'?{A1:plan.points.A1}:{};
    toast('시야 위치가 바뀌어 이동한 타일의 Z값을 비웠어요.');
   }
   plan[id]=x;showPlan();if(mode&&id==='overlap')previewFrame();
  };
 }
 for(const key of ['First','Last']){
  $('set'+key).onclick=()=>{
   clearNote();plan[key.toLowerCase()]=setup.z;showPlan();
  };
  $('go'+key).onclick=()=>focusChange(plan[key.toLowerCase()],true);
 }
 $('clearZ').onclick=()=>{plan.first=plan.last=null;clearNote();showPlan()};
 for(const [id,key] of [['zOn','stack'],['tileOn','tiles']]){
  $(id).onchange=e=>{
   clearNote();plan[key]=e.target.checked;
   if(e.target.checked){
    $(key==='stack'?'stackBox':'tilesBox').open=true;
    if(key==='tiles'&&plan.stack)$('stackBox').open=false;
    if(key==='stack'&&plan.tiles)$('tilesBox').open=false;
   }
   showPlan();
   if(mode)previewFrame();
   if(!mode&&e.target.checked&&setup.enabled.some(Boolean))start('live');
  };
 }
 $('markTile').onclick=()=>{
  const t=activeTile();
  removeFits();plan.points[t.id]={z:setup.z,kind:'manual'};
  clearNote();showPlan();
 };
 $('eraseTile').onclick=()=>{delete plan.points[activeTile().id];removeFits();clearNote();showPlan()};
 $('clearTiles').onclick=()=>{plan.points={};clearNote();showPlan()};
 $('nextTile').onclick=()=>{
  const tiles=ScanPlan.list(plan),n=tiles.length;
  for(let i=1;i<n;i++)if(tiles[(plan.at+i)%n].z==null)return selectTile((plan.at+i)%n);
  selectTile((plan.at+1)%n);
 };
 $('fillZ').onclick=()=>{
  for(const t of ScanPlan.list(plan))if(t.z==null)plan.points[t.id]={z:setup.z,kind:'fill'};
  clearNote();showPlan();
 };
 $('interpolate').onclick=()=>{
   const err=ScanPlan.surface(plan);
   if(err)return feedback(err);
   clearNote();selectTile(plan.at);toast('직접 지정한 기준점은 유지하고 나머지 위치를 계산했어요.');
 };
 $('run').onclick=runExperiment;$('cancelScan').onclick=abortExperiment;
 $('autoFocus').onclick=()=>focusChange(localFocus(),true);
}
function removeFits(){
 for(const k in plan.points)if(plan.points[k].kind==='fit')delete plan.points[k];
}
function selectTile(i){
 plan.at=i;
 const t=activeTile();focusChange(t.z??setup.z,true);fitAll();
}

// Series are immutable recipes plus a memory-bounded cache of actual planes.
// Paged-out slices are sampled with their original tile seed, independent of the current controls.
let frameCache=new Map(),cacheSize=0;
function expandImage(){
 const on=$('workspace').classList.toggle('expanded');
 $('enlarge').title=on?'원래 화면으로':'시야 확대';
 $('enlarge').setAttribute('aria-label',$('enlarge').title);
 for(const el of all('.settings,.docs,.top,.prompt,.dock,.bottom'))el.inert=on;
 fitAll();
}
$('enlarge').onclick=expandImage;
const budget=56*1024*1024;
function retain(key,raw){
 if(frameCache.has(key))return;
 const size=raw[0].length*3;
 while(cacheSize+size>budget&&frameCache.size){
  const oldest=frameCache.keys().next().value;
  cacheSize-=frameCache.get(oldest)[0].length*3;frameCache.delete(oldest);
 }
 frameCache.set(key,raw);cacheSize+=size;
}
function tileImage(d,tIndex,k){
 const p=d.series,t=p.tiles[tIndex];
 return capture(d.cfg,d.cfg.n,t,t.zs[k],p.scale,Math.imul(127*tIndex+1361*k+7039,d.seed));
}
function emptyPlane(d){
 const p=d.series;
 return Mosaic.build(d.cfg.n,p.cols,p.rows,p.overlap);
}
function readLayer(d,k){
 const key=d.uid+'_'+k;
 if(frameCache.has(key))return frameCache.get(key);
 const m=emptyPlane(d);
 d.series.tiles.forEach((t,i)=>Mosaic.place(m,tileImage(d,i,k),t.x,t.y));
 retain(key,m.raw);
 return m.raw;
}
function viewLayer(d,k,max=false){
 d.k=k;d.max=max;d.raw=max?d.projection:readLayer(d,k);
 Object.assign(d,Mosaic.measure(d.raw));
}
function setLock(busy){
 for(const el of all('.settings,.docs,.sidebar,.bottom,.top,.prompt,.dock,.imageBar'))el.inert=busy;
 $('progress').hidden=!busy;
 if(busy){
  clearPoint();$('browse').hidden=$('overlayGrid').hidden=$('livePos').hidden=$('scanLabel').hidden=true;
  $('runMark').classList.add('lit');$('status').textContent='SCANNING';
  $('activity').textContent='Acquiring…';$('imgTitle').textContent='Experiment';
  $('cancelScan').focus();
 }
 document.querySelector('.scan').hidden=!busy;
}
function abortExperiment(){
 if(!job)return;
 const last=job;
 job=null;scanToken++;split=last.split;
 setLock(false);fitAll();refresh();render();thumbs();toast('촬영 중단 · 이전 화면으로 돌아왔어요.');
}
async function runExperiment(){
 if(job||!valid())return;
 if(!plan.tiles&&!plan.stack)return shoot();
 const p=ScanPlan.build(plan,setup.n,setup.z);
 if(p.error){
  if(p.missing&&(!plan.stack||p.zs.length)){
    $('tilesBox').open=true;selectTile(p.tiles.findIndex(t=>!t.zs));
  }else if(plan.stack)$('stackBox').open=true;
  return feedback(p.error);
 }
 stopHold();haltPlayback();clearNote();clearTimeout(timer);cancelAnimationFrame(redrawFrame);
 mode='';const id=++scanToken;
 const d={uid:id,series:p,cfg:copy(setup),recipe:copy(plan),seed:Math.floor(Math.random()*2147483647)*2+1,n:p.width,h:p.height,k:0,max:false,grid:false};
 job={split};split=false;
 setLock(true);
 try{
  const ratio=Math.min(1,980/Math.max(d.n,d.h));
  target.width=Math.round(d.n*ratio);target.height=Math.round(d.h*ratio);
  ctx.fillStyle='#04080f';ctx.fillRect(0,0,target.width,target.height);fitAll();
  $('size').textContent=d.n+' × '+d.h+' · 8 bit';
  const m=emptyPlane(d),max=m.raw;
  let completed=0,lastTime=0;
  const label=(i,k)=>{
   $('progressName').textContent=(p.mapped?p.tiles[i].id+' · ':'')+(p.stack?'Z '+(k+1)+'/'+p.zs.length+' · ':'')+fmtZ(p.tiles[i].zs[k])+' µm';
   $('progressCount').textContent=completed+' / '+p.total;
   $('fraction').value=completed/p.total;
  };
  label(0,0);await pauseScan(38);
  const delay=Math.max(0,Math.min(140,1600/p.total));
  // Batch neighboring sections by tile; merge the overlaps before projecting.
  const perBatch=Math.max(1,Math.floor(budget/(d.n*d.h*3)));
  for(let first=0;first<p.zs.length;first+=perBatch){
   if(id!==scanToken)return;
   const batch=Array.from({length:Math.min(perBatch,p.zs.length-first)},()=>emptyPlane(d));
   for(const [i,t] of p.tiles.entries()){
    for(let a=0;a<batch.length;a++){
     if(id!==scanToken)return;
     const k=a+first,raw=tileImage(d,i,k);
     Mosaic.place(batch[a],raw,t.x,t.y);completed++;
     const now=performance.now();
     if(delay>25||now-lastTime>50||a===batch.length-1){
      const n=d.cfg.n;
      renderPlane({cfg:d.cfg,n,h:n,raw},ids,work,appearance());
      const x=t.x*m.stride*ratio,y=t.y*m.stride*ratio;
      ctx.drawImage(work,x,y,n*ratio,n*ratio);
      ctx.strokeStyle='#77c5ff88';ctx.lineWidth=1;ctx.strokeRect(x+.5,y+.5,n*ratio-1,n*ratio-1);
      label(i,k);lastTime=now;
      await pauseScan(delay);if(id!==scanToken)return;
     }
    }
   }
   for(let a=0;a<batch.length;a++){
    const raw=batch[a].raw;
    if(p.stack)Mosaic.maxInto(max,raw);
    retain(d.uid+'_'+(first+a),raw);
    if(performance.now()-lastTime>65){await pauseScan(0);lastTime=performance.now();if(id!==scanToken)return}
   }
  }
  if(id!==scanToken)return;
  if(p.stack)d.projection=max;
  viewLayer(d,Math.floor((p.zs.length-1)/2));
  d.serial=++serial;d.name=(p.mapped?(p.stack?'Tiles + Z ':'Tiles '):'Z-Stack ')+String(d.serial).padStart(2,'0');
  job=null;setLock(false);docs.unshift(d);
  if(lesson)runSnaps++;
  openDoc(d);$('docList').scrollTop=0;
  toast(d.name+' · '+(p.mapped?p.tiles.length+'개 시야 연결 · ':'')+(p.stack?p.zs.length+'개 단면':'촬영 완료'));
 }catch(err){
  if(id!==scanToken)return;
  abortExperiment();console.error(err);feedback('촬영을 완료하지 못했어요. 타일 수나 프레임 크기를 줄여 주세요.');
 }
}
function pauseScan(ms){return new Promise(resolve=>setTimeout(resolve,ms))}
function pointLabel(x,y){
 const p=current.series;
 if(!p?.mapped||job)return '';
 const n=current.cfg.n;
 const col=clamp(Math.round((x-n/2)/p.step),0,p.cols-1),row=clamp(Math.round((y-n/2)/p.step),0,p.rows-1);
 const t=p.tiles[row*p.cols+col];
 return '  '+t.id+' '+(current.max?'Zc ':'Z ')+fmtZ(t.zs[current.k]!==undefined&&!current.max?t.zs[current.k]:t.z);
}
function syncViewer(){
 const d=current,p=d.series,hasDepth=!!p?.stack,hasTiles=!!p?.mapped;
 $('livePos').hidden=!mode;
 if(mode)$('livePos').textContent=(plan.tiles?d.location+' · ':'')+'Z '+fmtZ(d.cfg.z)+' µm';
 $('browse').hidden=!p;$('depth').hidden=!hasDepth;$('showGrid').hidden=!hasTiles;
 const grid=$('overlayGrid');
 grid.hidden=!hasTiles||!d.grid||split;
 if(!p)return;
 if(hasDepth){
  $('slice').max=p.zs.length;$('slice').value=d.k+1;
  $('sliceName').textContent=d.max?'Max · '+p.zs.length:(d.k+1)+'/'+p.zs.length+'  '+(p.mapped?'Δ':'')+fmtZ(p.mapped?p.relative[d.k]:p.zs[d.k])+' µm';
  $('prevZ').disabled=!d.max&&d.k===0;$('nextZ').disabled=!d.max&&d.k===p.zs.length-1;
  toggle($('mip'),d.max);
 }
 if(hasTiles){
  $('showGrid').disabled=split;toggle($('showGrid'),d.grid&&!split);
  if(!grid.hidden){
   const half=(d.cfg.n-p.step)/2;
   grid.replaceChildren();
   for(const t of p.tiles){
    const label=document.createElement('div'),left=t.x===0?0:t.x*p.step+half,top=t.y===0?0:t.y*p.step+half;
    const right=t.x===p.cols-1?d.n:(t.x+1)*p.step+half,bottom=t.y===p.rows-1?d.h:(t.y+1)*p.step+half;
    Object.assign(label.style,{left:left/d.n*100+'%',top:top/d.h*100+'%',width:(right-left)/d.n*100+'%',height:(bottom-top)/d.h*100+'%'});
    const v=fmtZ(d.max?t.z:t.zs[d.k]);
    label.innerHTML='<span>'+t.id+'<br>'+(d.max?'Zc ':'Z ')+v+'</span>';
    grid.append(label);
   }
  }
 }
}
let sliceFrame=0;
function haltPlayback(){
 clearTimeout(movie);movie=null;cancelAnimationFrame(sliceFrame);
 $('playZ').textContent='▶';$('playZ').setAttribute('aria-label','Z 재생');$('playZ').title='Z 재생';
}
function jump(k,max=false){
 if(!current?.series?.stack||job)return;
 const d=current;
 viewLayer(d,clamp(k,0,d.series.zs.length-1),max);clearPoint();render();
}
function browseStep(by){
 haltPlayback();if(!current?.series?.stack)return;
 jump(current.k+by);
}
$('slice').oninput=e=>{
 haltPlayback();const k=+e.target.value-1;sliceFrame=requestAnimationFrame(()=>jump(k));
};
$('prevZ').onclick=()=>browseStep(-1);$('nextZ').onclick=()=>browseStep(1);
$('mip').onclick=()=>{haltPlayback();jump(current.k,!current.max)};
$('showGrid').onclick=()=>{current.grid=!current.grid;syncViewer();fit()};
$('playZ').onclick=()=>{
 if(movie!==null)return haltPlayback();
 const d=current;
 const tick=()=>{
  if(current!==d||mode||job)return haltPlayback();
  jump(d.k===d.series.zs.length-1?0:d.k+1);
  movie=setTimeout(tick,185);
 };
 $('playZ').textContent='Ⅱ';$('playZ').setAttribute('aria-label','Z 일시정지');$('playZ').title='Z 일시정지';
 tick();
};
document.addEventListener('visibilitychange',()=>{if(document.hidden){haltPlayback();stopHold()}});
document.addEventListener('keydown',e=>{
 if($('startScreen').open||$('intro').open)return;
 if(e.key==='Escape'&&job){abortExperiment();return}
 if(e.key==='Escape'&&$('workspace').classList.contains('expanded')){expandImage();return}
 if(e.target.matches('button,input,select,textarea,summary')||$('dialog').open||job)return;
 if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return;
 const step=e.key==='ArrowUp'?1:-1;
 if(current?.series?.stack){e.preventDefault();browseStep(step)}
 else if(plan.stack||plan.tiles){e.preventDefault();focusChange(setup.z+step*focusStep)}
});

// Schematic section of a research microscope. Z travel and glass thickness
// are enlarged for legibility. All optical components share the axis x=183.
function standDiagram({inverted=true,z=0,x=0,y=0,coverDown=true,light=false,part='stage',coarseAngle=0,fineAngle=0}={}){
 const id='stand'+(standDiagram.sequence=(standDiagram.sequence||0)+1)+'-';
 const bounded=(v,limit=1)=>Math.min(limit,Math.max(-limit,Number(v)||0));
 const Z=bounded(z,12),X=bounded(x),Y=bounded(y);
 const dx=+(13*X+5*Y).toFixed(2),dy=+(-4*Y).toFixed(2);
 const travel=+(Z*.39).toFixed(2),sign=inverted?1:-1;
 const axisY=inverted?225:86,tip=162+sign*29-travel;
 const sampleY=coverDown?167:156;
 const accent='#73ddff',gold='#ffce75',ink='#111f32';
 const map={objective:'대물렌즈',slide:'슬라이드',stage:'스테이지',xy:'XY 조절기',laser:'레이저',coarse:'조동 나사',fine:'미동 나사'};
 const gradient=(key,colors,v=false)=>`<linearGradient id="${id+key}" x2="${v?0:1}" y2="${v?1:0}">${colors.map((color,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${color}"/>`).join('')}</linearGradient>`;
 const paint=key=>'url(#'+id+key+')';
 const rim=key=>key===part?accent:ink;
 const group=(key,body)=>`<g data-part="${key}" role="button" aria-label="${map[key]}" aria-pressed="${key===part}" tabindex="0" style="cursor:pointer;outline:none"><title>${map[key]}</title>${body}</g>`;
 const lead=(key,left,mid,width,route,tx,ty)=>{
   const focus=part===key,line=focus?accent:'#99b3cf';
   return `<g class="sd-call"><path d="${route}" stroke="${line}" fill="none" stroke-width="${focus?1.9:1.25}"/>
    <circle cx="${tx}" cy="${ty}" r="2.9" fill="${line}" stroke="${ink}"/>
    <rect class="sd-label" x="${left}" y="${mid-13}" width="${width}" height="26" rx="6" stroke="${focus?'#bdf2ff':'#45607c'}" fill="${focus?accent:'#1e324b'}"/>
    <text y="${mid+4.5}" x="${left+width/2}" text-anchor="middle" font-size="13" font-weight="650" fill="${focus?'#0d2b40':'#f0f6ff'}">${map[key]}</text></g>`;
 };
 const marks=(n,outer,inner,major=5)=>Array.from({length:n},(_,i)=>
  `<path d="M0 ${-outer}V${-inner+(i%major===0?2:0)}" transform="rotate(${i*360/n})" stroke="${i%major===0?'#eff8ff':'#8091a8'}" stroke-width="${i%major===0?1.45:.85}"/>`).join('');
 const glass=`<g transform="translate(${dx} ${dy})">
  <path d="M109 166l22-12h126l-22 12z" fill="#9febfc" fill-opacity=".39" stroke="#c2f5ff" stroke-width="1.15"/>
  <path d="M109 166h126v4H109z" fill="#569ab9" stroke="#aaf1ff"/>
  <path d="M235 166l22-12v4l-22 12z" fill="#76d3ef" stroke="#aaf1ff"/>
  <path d="M117 165l17-9h20l-17 9z" fill="#e6f8fc" opacity=".9"/>
  <path d="M122 163h9m-6-2h13" stroke="#557998"/>
  <g transform="translate(183 ${sampleY})">
   <path d="M-33 4l16-8h50L17 4z" stroke="${gold}" fill="#fdb348" fill-opacity=".34"/>
   <path d="M-33 4h50l16-8" fill="none" stroke="${gold}" stroke-width="2"/>
   <ellipse rx="13" ry="2.8" fill="${light?'#81ffa0':'#d27189'}" stroke="${light?'#b0ffd7':'#f5a3b3'}"/>
  </g>
 </g>`;
 const topView=`<g transform="translate(343 11)">
  <rect width="109" height="83" rx="9" fill="#172940" stroke="${part==='slide'?accent:'#3a516e'}"/>
  <text x="54.5" y="18" font-size="12.3" font-weight="600" text-anchor="middle" fill="#e9f5ff">슬라이드 단면</text>
  <g transform="translate(0 ${coverDown?0:105}) scale(1 ${coverDown?1:-1})">
   <rect x="10" y="33" width="89" height="11" rx="1.5" fill="#699fbc" stroke="#c7f0ff"/>
   <path d="M14 36H95" stroke="#d8f6ff" opacity=".65"/>
   <path d="M39 48q14-5 31 0" stroke="#fd91a6" fill="none" stroke-width="4"/>
   <rect x="25" y="50" width="59" height="3" rx="1" fill="${gold}"/>
   <path d="M54 54v5" stroke="${gold}"/>
  </g>
  <text x="54.5" y="${coverDown?73:42}" text-anchor="middle" font-size="12.4" font-weight="650" fill="${gold}">커버글라스</text>
 </g>`;
 const ocular=(xx,yy)=>`<g transform="translate(${xx} ${yy}) rotate(-35)">
  <rect x="-10" y="-3" width="20" height="43" rx="4" fill="${paint('dark')}" stroke="#101825"/>
  <rect x="-11.5" y="-1" width="23" height="15" rx="3" fill="${paint('dark')}" stroke="#526579"/>
  <path d="M-10 16h20m-20 5h20" stroke="#8493a3" opacity=".8"/>
  <ellipse cy="0" rx="11" ry="4.4" fill="#0c1320" stroke="#738aa5"/>
  <ellipse cy="0" rx="7.3" ry="2.5" fill="#216279" stroke="#466592"/>
  <path d="M-4 -1h7" stroke="#b2f1ff"/>
 </g>`;
 // Fiber enters an enclosed scan head; the two configurations have
 // different relay heights. The overlaid ray is a schematic cutaway.
 const fiber=inverted?'M395 217H356Q348 217 348 222Q348 225 341 225H321':'M395 217H359Q342 217 342 197V108Q342 86 323 86H313';
 const ray=fiber+`H183V${tip}`;
 const stand=`
 <ellipse cx="230" cy="286" rx="135" ry="13" fill="#040b17" opacity=".72"/>
 <path d="M130 242h180l15 14-6 27-22 8H121l-9-16z" fill="#09101c"/>
 <path d="M107 259l26-19 146-6 50 9-31 22z" fill="#dee6f0" stroke="${ink}"/>
 <path d="M298 260l31-17v30l-31 13z" fill="#748598" stroke="${ink}"/>
 <path d="M105 256q1-8 10-8h176q10 0 10 10v23q0 6-7 6H113q-8 0-8-7z" fill="${paint('shell')}" stroke="#677f99"/>
 <path d="M109 277h188v6H109z" fill="#50647e"/>
 <rect x="196" y="257" width="39" height="12" rx="3" fill="#182b40" stroke="#4d6888"/>
 <path d="M202 263h12" stroke="#79f5be" stroke-width="2"/>
 <circle cx="227" cy="263" r="2.5" fill="#a8c1dc"/>
 <path d="M236 65l29-17h42q20 0 20 22v169l-29 18-27-27V105z" stroke="#20364d" fill="${paint('side')}"/>
 <path d="M230 62h47q23 0 23 21v161q0 11-13 11h-56l-6-23q34-4 34-26V119q0-23-31-25z" fill="${paint('shell')}" stroke="#75899d"/>
 <path d="M266 112v88q0 26-22 31" stroke="#ffffff" stroke-opacity=".56" stroke-width="3" fill="none"/>
 <path d="M292 111v98" stroke="#9baec1" stroke-width="2"/>
 <path d="M273 119h12v38h-12z" fill="#1d3146" stroke="#516780"/>
 <circle cx="279" cy="126" r="2.65" fill="#56e3bb"/>
 <path d="M276 136h6m-6 5h6m-6 5h6" stroke="#748ba4"/>
 <g transform="translate(310 118) skewY(-23)" stroke="#374960" stroke-width="2">
   <path d="M0 0h11M0 5h11M0 10h11M0 15h11M0 20h11M0 25h11M0 30h11"/>
 </g>
 <path d="M142 55l22-15h69l21 14-22 18H145z" fill="#a9b8c9" stroke="#536576"/>
 ${ocular(144,13)}${ocular(112,25)}
 <path d="M125 56l16-10h59q16 0 24 10l14 18h-94z" fill="${paint('shell')}" stroke="#596d81"/>
 <path d="M133 63l107-1 17 10h31v17H145q-11 0-12-11z" fill="${paint('shell')}" stroke="#687d92"/>
 <path d="M145 84h119" stroke="#7e97b3" stroke-width="2"/>
 <rect x="147" y="219" width="126" height="29" rx="10" fill="${paint('shell')}" stroke="#52617b"/>
 <rect x="171" y="225" width="71" height="13" rx="3" fill="#344359"/>
 <path d="M179 229h37m-37 5h26" stroke="#788da6"/>
 <g transform="translate(183 ${inverted?85:231}) scale(1 ${sign})">
  <rect x="-23" width="46" height="9" rx="3" fill="${paint('dark')}"/>
  <rect x="-13" y="9" width="26" height="17" fill="${paint('metal')}"/>
  <rect x="-18" y="19" width="36" height="8" rx="2" fill="${paint('dark')}"/>
  <path d="M-13 27h26l-4 15H-9z" fill="${paint('metal')}"/>
  <ellipse cy="42" rx="9" ry="2.8" fill="#163447" stroke="#a3bacf"/>
 </g>`;
 const optic=`<g transform="translate(183 ${tip}) scale(1 ${sign})">
   <path d="M-33 32l11-7h45l10 7v8h-66z" fill="${paint('dark')}" stroke="#0a1628"/>
   <rect x="-28" y="34" width="56" height="4" rx="2" fill="#51637b"/>
   <path d="M-8 0H8l8 11v18h-32V11z" stroke="${rim('objective')}" stroke-width="1.8" fill="${paint('metal')}"/>
   <path d="M-15 12h30v4h-30z" fill="#2385e8"/>
   <path d="M-15 22h30v3h-30z" fill="#344357"/>
   <path d="M-13 10h26m-25 8h20m-20 2h18" stroke="#455669" stroke-width=".85"/>
   <ellipse rx="8.2" ry="2.8" fill="#16293c" stroke="#879eb3"/>
   <ellipse rx="5" ry="1.9" fill="${light?'#73dfff':'#1a7d94'}"/>
 </g>`;
 const stage=`<g transform="translate(${dx*.24} ${dy*.3})">
   <path fill-rule="evenodd" d="M81 171l35-25h192l-34 25z M132 169l29-21h93l-29 21z" fill="#475367" stroke="${rim('stage')}" stroke-width="1.6"/>
   <path d="M81 171h193v14H81z" fill="${paint('deck')}" stroke="${rim('stage')}" stroke-width="1.5"/>
   <path d="M274 171l34-25v14l-34 25z" fill="#202c3d" stroke="${rim('stage')}"/>
   <path d="M88 175h180m-162-8 22-17h25m85 15 19-15h28" fill="none" stroke="#788da1"/>
   ${Array.from({length:31},(_,i)=>`<path d="M${98+5.2*i} 177v${i%5?2:5}" stroke="#9aaec3"/>`).join('')}
   <path d="M105 185h27v6h-27zm145-1h24v6h-24z" fill="#242f42"/>
 </g>`;
 const controller=`<path d="M116 265C79 266 100 246 107 241S117 225 117 188" fill="none" stroke="#52637a" stroke-width="3"/>
   <path d="M107 268l21-17h60l-20 17z" fill="#728398" stroke="${rim('xy')}"/>
   <path d="M168 268l20-17v20l-20 16z" fill="#222f40" stroke="${rim('xy')}"/>
   <rect x="107" y="268" width="61" height="20" rx="3" fill="${paint('deck')}" stroke="${rim('xy')}"/>
   <ellipse cx="141" cy="262" rx="15" ry="5.4" fill="#111b2b" stroke="#93a5b8"/>
   <path d="M141 262L${141+X*6} ${246-Y*3}" stroke="#1a2537" stroke-width="7"/>
   <ellipse cx="${141+X*6}" cy="${246-Y*3}" rx="10" ry="7.8" fill="${paint('dark')}" stroke="#a1b1c1"/>
   <circle cx="117" cy="278" r="3" fill="#6cddff"/><circle cx="128" cy="278" r="3" fill="#a6b4c9"/>
   <path d="M151 277h10m-5-5v10" stroke="#a6bece" stroke-width="1.5"/>`;
 const laser=`<path d="${fiber}" stroke="#405571" stroke-width="5" fill="none"/>
    <g transform="translate(352 203)">
      <path d="M0 10L14 0H95L81 10Z" fill="#6f849e" stroke="#b2c6d9"/>
      <path d="M81 10L95 0V46L81 56Z" fill="#263b52" stroke="#45607d"/>
      <rect y="10" width="81" height="46" rx="3" fill="${paint('deck')}" stroke="${rim('laser')}" stroke-width="1.6"/>
      <path d="M4 16H76" stroke="#89a7c6"/>
      <rect x="6" y="22" width="26" height="23" rx="4" fill="#101d31"/>
      <circle cx="19" cy="33.5" r="6" fill="${light?'#63d7fc':'#4b5a6f'}" stroke="#8697a8"/>
      <path d="M41 26h32M41 31h32M41 36h32M41 41h32" stroke="#8097af" stroke-width="2"/>
    </g>
    <g transform="translate(216 ${axisY-12})">
      <rect width="100" height="24" rx="5" fill="${paint('deck')}" stroke="${rim('laser')}"/>
      <path d="M12 5L23 18m10-13 10 13m17 0 11-13" stroke="#84bdde" stroke-width="3"/>
      <circle cx="88" cy="12" r="3" fill="${light?'#90f7cb':'#73849a'}"/>
    </g>`;
 return `<svg xmlns="http://www.w3.org/2000/svg" class="sd-stand" viewBox="0 0 460 336" width="100%" role="group" aria-label="${inverted?'도립':'정립'} 현미경 구조" font-family="Segoe UI,Malgun Gothic,Apple SD Gothic Neo,sans-serif" stroke-linecap="round" stroke-linejoin="round" style="display:block;max-width:100%">
  <defs>
   ${gradient('shell',['#f1f6fb','#c9d7e5','#90a4bb'],true)}
   ${gradient('metal',['#66778b','#dceaf3','#fbfeff','#acbbcf','#536980'])}
   ${gradient('dark',['#162034','#4b5c73','#26354b','#101827'])}
   ${gradient('deck',['#485b73','#233045','#152137'],true)}
   ${gradient('side',['#a3b4c9','#52647c','#7187a0'])}
   <radialGradient id="${id}glow"><stop stop-color="#9cffd5" stop-opacity=".85"/><stop offset="1" stop-color="#53f6b4" stop-opacity="0"/></radialGradient>
   <style>.sd-stand g[data-part]:hover .sd-label,.sd-stand g[data-part]:focus-visible .sd-label{stroke:#fbdd92;stroke-width:2.4}</style>
  </defs>
  ${stand}
  ${group('objective',optic+lead('objective',6,inverted?210:111,77,`M83 ${inverted?210:111}H139L171 ${tip+sign*17}`,171,tip+sign*17))}
  ${group('stage',stage+lead('stage',6,169,75,'M81 169L98 178',98,178))}
  ${group('slide',glass+topView+lead('slide',6,inverted?133:202,75,`M81 ${inverted?133:202}H96L${122+dx} ${161+dy}`,122+dx,161+dy))}
  ${group('laser',laser+lead('laser',361,172,78,'M400 185V207',400,207))}
  ${group('xy',controller+lead('xy',6,276,82,'M88 276H119',119,276))}
  ${group('coarse',`<g transform="translate(276 257)">
    <circle cx="5" cy="-3" r="29" fill="#172437" stroke="#243245" stroke-width="3"/>
    <circle r="29" fill="${paint('dark')}" stroke="${rim('coarse')}" stroke-width="2"/>
    <circle r="24" fill="#202c40" stroke="#52657c"/>
    <g transform="rotate(${coarseAngle})">${marks(36,27,23,6)}<path d="M0-28v8" stroke="${gold}" stroke-width="2.5"/></g>
   </g>`+lead('coarse',306,313,86,'M349 300V294L297 273',297,273))}
  ${group('fine',`<g transform="translate(272 258)">
    <circle r="16.5" fill="${paint('metal')}" stroke="${rim('fine')}" stroke-width="2"/>
    <circle r="13.4" fill="#253449"/>
    <g transform="rotate(${fineAngle})">${marks(20,12,10)}<path d="M0-12v6" stroke="${gold}" stroke-width="2"/></g>
    <circle r="4.2" fill="${paint('metal')}"/>
   </g>`+lead('fine',174,313,86,'M217 300V294L264 263',264,263))}
  ${light?`<g pointer-events="none">
    <path d="${ray}" stroke="#68caff" opacity=".24" fill="none" stroke-width="7"/>
    <path d="${ray}" stroke="#77e3ff" fill="none" stroke-width="2"/>
    <path d="M178 ${tip}L183 ${sampleY+dy}L188 ${tip}z" fill="#74d7ff" opacity=".85"/>
    <ellipse cx="183" cy="${sampleY+dy}" rx="21" ry="11" fill="${paint('glow')}"/>
    <circle cx="183" cy="${sampleY+dy}" r="2.7" fill="#f0ffda"/>
  </g>`:''}
 </svg>`;
}

// The two introductory panels are self-contained. Navigation replaces the
// host children, which also removes their event handlers and SVG animations.
function teachOptics(host,index) {
  if(index===0) {
    host.innerHTML=`
      <div class="optics">
        <div class="opx-pair">
          <div class="opx-image">
            <canvas aria-label="일반 형광 현미경에서 여러 깊이의 신호가 겹친 합성 영상"></canvas>
            <div class="opx-caption">일반 형광 <span>Widefield</span></div>
          </div>
          <div class="opx-image">
            <canvas aria-label="공초점 현미경의 가상 광학 단면"></canvas>
            <div class="opx-caption">공초점 <span>Confocal</span></div>
          </div>
        </div>
        <label class="opx-focus">
          <span>초점 Z</span>
          <span class="opx-end">−6</span>
          <input type="range" min="-6" max="6" step="0.5" value="0" aria-label="두 영상의 공통 초점 Z" />
          <span class="opx-end">+6</span>
          <output>0.0 µm</output>
        </label>
        <div class="opx-note">이번에 다룰 <b>컨포칼(공초점) 현미경</b>은 레이저로 한 점씩 훑어 원하는 깊이의 얇은 단면을 보여 줘요. <b>초점 Z</b>를 바꿔 보세요. 왼쪽 일반 형광 영상에는 다른 깊이에서 온 빛도 겹쳐요.</div>
      </div>`;
    const slider=host.querySelector('.opx-focus input');
    const readout=host.querySelector('.opx-focus output');
    const n=384,count=n*n;
    const contexts=Array.from(host.querySelectorAll('.opx-image canvas'),canvas=>{
      canvas.width=canvas.height=n;
      return canvas.getContext('2d',{alpha:false});
    });
    const frame=contexts[0].createImageData(n,n);
    const pixels=frame.data;
    const lut=Uint8ClampedArray.from({length:1024},(_,i)=>255*Math.pow(Math.min(1,i/512),.83));
    function draw(context,rgb) {
      for(let i=0,j=0;i<count;i++,j+=4){
        const b=lut[Math.min(1023,Math.round(rgb[0][i]*512))];
        const g=lut[Math.min(1023,Math.round(rgb[1][i]*512))];
        const r=lut[Math.min(1023,Math.round(rgb[2][i]*512))];
        pixels[j]=r+b*.24+g*.12;
        pixels[j+1]=g+b*.43+r*.18;
        pixels[j+2]=b+g*.36+r*.2;
        pixels[j+3]=255;
      }
      context.putImageData(frame,0,0);
    }
    // Simulated widefield adds defocused contributions from nearby and
    // distant planes of the same virtual volume. No new cell positions.
    const bank=new Map(),temp=new Float32Array(count);
    function plane(z) {
      if(!bank.has(z))bank.set(z,virtualSection(n,0,0,z));
      return bank.get(z);
    }
    function blurAdd(src,dst,r,weight) {
      const inv=1/(2*r+1);
      for(let y=0;y<n;y++){
        const off=y*n;
        let sum=0;
        for(let x=-r;x<=r;x++)sum+=src[off+Math.max(0,x)];
        for(let x=0;x<n;x++){
          temp[off+x]=sum*inv;
          sum+=src[off+Math.min(n-1,x+r+1)]-src[off+Math.max(0,x-r)];
        }
      }
      for(let x=0;x<n;x++){
        let sum=0;
        for(let y=-r;y<=r;y++)sum+=temp[x+n*Math.max(0,y)];
        for(let y=0;y<n;y++){
          dst[x+n*y]+=sum*inv*weight;
          sum+=temp[x+n*Math.min(n-1,y+r+1)]-temp[x+n*Math.max(0,y-r)];
        }
      }
    }
    const wide=Array.from({length:3},()=>new Float32Array(count));
    function paint() {
      const z=+slider.value;
      const f=virtualSection(n,0,0,z);
      for(let c=0;c<3;c++){
        const dest=wide[c];
        for(let i=0;i<count;i++)dest[i]=.89*f[c][i];
        for(let slice=-6;slice<=6;slice+=3){
          const dist=Math.abs(z-slice);
          const mix=Math.min(1,dist/2.5);
          if(mix)blurAdd(plane(slice)[c],dest,Math.round(1+dist*1.45),mix*.71);
        }
        for(let i=0;i<count;i++)dest[i]=dest[i]/(1+.32*dest[i]);
      }
      draw(contexts[0],wide);
      draw(contexts[1],f);
    }
    let ticket=0;
    slider.oninput=()=>{
      const z=+slider.value;
      readout.value=(z>0?'+':'')+z.toFixed(1)+' µm';
      slider.setAttribute('aria-valuetext',readout.value);
      if(!ticket)ticket=requestAnimationFrame(()=>{
        ticket=0;
        if(host.contains(slider))paint();
      });
    };
    paint();
    return;
  }

  // One horizontal optical axis, split across two adjacent viewBoxes so
  // the illumination and detection halves can be stacked on phones.
  host.innerHTML=`
    <div class="optics opx-light">
      <div class="opx-switch">
        <div class="opx-pinhole" role="group" aria-label="핀홀 비교">
          <button type="button" aria-pressed="true" class="on">핀홀 사용</button>
          <button type="button" aria-pressed="false">핀홀 제거</button>
        </div>
        <div class="opx-key">
          <span>레이저</span><span>초점 형광</span><span>초점 밖 형광</span>
        </div>
      </div>
      <div class="opx-drawing" role="img" aria-label="레이저가 이색 거울에서 반사돼 대물렌즈를 거쳐 시료에 모이고, 형광은 되돌아와 이색 거울을 통과해 검출기로 향합니다.">
        <svg viewBox="0 0 460 270" aria-hidden="true">
          <defs>
            <linearGradient id="opxObjective" x2="1" y2="0">
              <stop stop-color="#558fbc"/><stop offset=".4" stop-color="#badff9"/><stop offset="1" stop-color="#41719c"/>
            </linearGradient>
          </defs>
          <path class="opx-axis" d="M25 145H460"/>
          <rect x="26" y="51" width="144" height="168" fill="#263b54" stroke="#506885" rx="9"/>
          <path d="M45 57V213M64 57V213M105 57V213M150 57V213" stroke="#537495" stroke-opacity=".35" stroke-dasharray="2 3"/>
          <rect x="79" y="52" width="10" height="166" fill="#53f2b5" fill-opacity=".14"/>
          <path d="M84 52V219" stroke="#59dda9" stroke-opacity=".5"/>
          <path d="M128 52V219" stroke="#fbb066" stroke-opacity=".5" stroke-dasharray="4 4"/>
          <g fill="#7895b8" fill-opacity=".32">
            <ellipse cx="62" cy="80" rx="9" ry="6"/><ellipse cx="108" cy="107" rx="5" ry="9"/>
            <ellipse cx="138" cy="77" rx="10" ry="7"/><ellipse cx="54" cy="121" rx="7" ry="8"/>
            <ellipse cx="49" cy="191" rx="11" ry="6"/><ellipse cx="155" cy="195" rx="8" ry="8"/>
            <ellipse cx="113" cy="189" rx="9" ry="7"/><ellipse cx="38" cy="94" rx="4" ry="7"/>
          </g>
          <path d="M220 77Q187 145 220 213Q253 145 220 77Z" fill="url(#opxObjective)" fill-opacity=".48" stroke="#bddbff"/>
          <rect x="288" y="70" width="28" height="150" fill="#405476" stroke="#92acd3" rx="5"/>
          <path d="M295 80H309M295 210H309" stroke="#afc4e6" stroke-width="3"/>
          <rect x="359" y="11" width="70" height="35" rx="6" fill="#215199" stroke="#74baff"/>
          <path d="M373 46H415V124L373 166H302V124H373Z" fill="#3b9cff" opacity=".19"/>
          <path d="M394 46V145H302" class="opx-blue"/>
          <path d="M394 46V145H302" class="opx-flow"/>
          <path d="M332 207L456 83" stroke="#c5e9ff" stroke-width="8" opacity=".52"/>
          <path d="M329 204L453 80" stroke="#86c9ec" stroke-width="2"/>
          <g class="opx-sweep">
            <path d="M302 124H220L84 145L220 166H302Z" fill="#409eff" opacity=".26"/>
            <path d="M302 145H84" class="opx-blue"/>
            <path d="M302 145H84" class="opx-flow"/>
            <path d="M84 145L220 106H302M84 145L220 184H302" class="opx-green"/>
            <path d="M128 145L220 106L302 94.75M128 145L220 184L302 195.25" class="opx-amber"/>
            <circle cx="84" cy="145" r="14" fill="#58edb2" opacity=".24"/>
            <circle cx="84" cy="145" r="6" fill="#5effaf" stroke="#d8ffee" stroke-width="2"/>
            <circle cx="128" cy="145" r="10" fill="#ff9b42" opacity=".22"/>
            <circle cx="128" cy="145" r="4" fill="#ffad5a" stroke="#fff2d8"/>
          </g>
          <path d="M302 106H460M302 184H460" class="opx-green"/>
          <path d="M302 94.75L460 73.09M302 195.25L460 216.91" class="opx-amber"/>
          <g class="opx-labels">
            <text x="98" y="34">시료</text>
            <text x="220" y="55">대물렌즈</text>
            <text x="302" y="55">스캐너</text>
            <text x="394" y="34" fill="#f2faff">레이저</text>
            <text x="80" y="245" fill="#74e8ba">초점</text>
            <text x="140" y="245" fill="#ffbf81">초점 밖</text>
            <text x="390" y="245">이색 거울</text>
          </g>
          <path d="M344 99l8 7-8 7M344 177l8 7-8 7" stroke="#65e5ad" stroke-width="2" fill="none"/>
        </svg>
        <svg viewBox="460 0 460 270" aria-hidden="true">
          <path class="opx-axis" d="M460 145H861"/>
          <path d="M550 44Q506 145 550 246Q594 145 550 44Z" fill="url(#opxObjective)" fill-opacity=".48" stroke="#bddbff"/>
          <rect x="834" y="73" width="44" height="144" rx="6" fill="#36536b" stroke="#9dbbda"/>
          <rect x="832" y="83" width="9" height="124" rx="2" fill="#64eabb" opacity=".8"/>
          <path d="M460 106H550L689 145L834 185.68M460 184H550L689 145L834 104.32" class="opx-green"/>
          <path d="M460 73.09L550 60.74L689 125.94M460 216.91L550 229.26L689 164.06" class="opx-amber"/>
          <path d="M689 125.94L834 193.95M689 164.06L834 96.05" class="opx-amber opx-passes"/>
          <path d="M460 106H550L689 145L834 185.68M460 184H550L689 145L834 104.32" class="opx-flow"/>
          <g class="opx-gate" stroke="#becce1" fill="#879bb6">
            <rect x="685" y="53" width="10" height="85" rx="2"/>
            <rect x="685" y="152" width="10" height="85" rx="2"/>
          </g>
          <g class="opx-blocked">
            <circle cx="684" cy="123.6" r="5" fill="#ffb364"/>
            <circle cx="684" cy="166.4" r="5" fill="#ffb364"/>
          </g>
          <g class="opx-passes">
            <circle cx="834" cy="193.95" r="5" fill="#ffb364"/>
            <circle cx="834" cy="96.05" r="5" fill="#ffb364"/>
          </g>
          <circle cx="689" cy="145" r="4" fill="#98ffd0"/>
          <circle cx="834" cy="185.68" r="4" fill="#98ffd0"/>
          <circle cx="834" cy="104.32" r="4" fill="#98ffd0"/>
          <g class="opx-labels">
            <text x="550" y="30">결상 렌즈</text>
            <text x="689" y="36" class="opx-gate-text">핀홀</text>
            <text x="854" y="56">검출기</text>
          </g>
        </svg>
      </div>
      <div class="opx-note" aria-live="polite"></div>
    </div>`;
  const root=host.querySelector('.opx-light');
  const buttons=root.querySelectorAll('.opx-pinhole button');
  function gate(enabled) {
    root.classList.toggle('opx-no-gate',!enabled);
    buttons.forEach((b,i)=>{
      const chosen=enabled===(i===0);
      b.classList.toggle('on',chosen);
      b.setAttribute('aria-pressed',String(chosen));
    });
    root.querySelector('.opx-gate-text').textContent=enabled?'핀홀':'핀홀 제거';
    root.querySelector('.opx-note').innerHTML=enabled
      ?'레이저로 한 점을 비추면 시료가 형광을 내요. 초점에서 나온 형광은 <b>핀홀</b>이라는 작은 구멍을 통과하고, 초점 밖에서 온 빛은 대부분 막혀요.'
      :'핀홀을 빼면 <b>주황색 점선</b>으로 표시한 빛도 검출기에 도착해요. 여러 깊이의 신호가 겹쳐서 한 층만 구별하기 어려워져요.';
  }
  buttons[0].onclick=()=>gate(true);
  buttons[1].onclick=()=>gate(false);
  gate(true);
}


const introPages=[
 ['원리 비교','컨포칼로 보면 뭐가 다를까요?'],
 ['빛의 경로','초점 밖의 빛은 어디로 갈까요?'],
 ['장비 명칭','어느 부분이 무슨 일을 할까요?'],
 ['슬라이드','커버글라스는 어느 쪽을 향할까요?'],
 ['직접 조작','이제 시야를 옮기고 초점을 잡아 볼까요?']
];
const parts={
 stage:['스테이지','Stage','슬라이드를 고정하는 받침대예요. 가운데 열린 부분을 통해 대물렌즈가 시료를 봅니다.'],
 xy:['XY 조절기','Stage control','스테이지를 좌우와 앞뒤로 움직여 다른 구역을 찾아요. 여러 시야를 이어 붙이는 Tiles에서도 이 두 축을 써요.'],
 objective:['대물렌즈','Objective','시료에 가까운 렌즈예요. 레이저 빛을 작은 점에 모으고, 시료에서 나온 형광을 다시 모읍니다.'],
 slide:['슬라이드와 커버글라스','Slide & coverslip','두꺼운 슬라이드가 시료를 받쳐요. 그 위에 얇은 커버글라스가 덮여 있고 대물렌즈는 이 얇은 쪽을 통해 시료를 봐요.'],
 coarse:['조동나사','Coarse focus','한 번에 Z를 크게 바꿔 시료가 보이는 깊이를 찾아요. 이 모형에서는 대물렌즈가 위아래로 움직입니다.'],
 fine:['미동나사','Fine focus','같은 Z축을 더 조금씩 움직여 원하는 구조가 잘 보이는 단면을 찾아요. 깊이를 바꿔 단면을 모으면 Z-Stack이 돼요.'],
 laser:['레이저','Excitation laser','형광 물질이 빛을 내도록 자극하는 광원이에요. 레이저를 켜고 끄면서 검출되는 형광이 어떻게 바뀌는지 살펴보세요.']
};
let lessonPage=0, demoState, demoHold=null, demoDelay=null;
$('introPortrait').append(document.querySelector('.prompt img').cloneNode());
for(const [i,a] of introPages.entries()){
 const b=document.createElement('button');
 b.innerHTML='<span>0'+(i+1)+'</span>'+a[0];b.onclick=()=>introPage(i);$('introTabs').append(b);
}
function introOpen(i=0){
 $('introExit').textContent=$('startScreen').open?'바로 실습하기 ↗':'연습실로 돌아가기';
 haltPlayback();if(mode)stop();
 demoState={inverted:true,coverDown:false,part:'stage',x:-.5,y:.25,z:-8.5,light:false,coarseAngle:0,fineAngle:0};
 if(!$('intro').open)$('intro').showModal();
 introPage(i);
}
function introPage(i){
 demoStop();lessonPage=i;
 const host=$('introHost');
 host.replaceChildren();$('introTitle').textContent=introPages[i][1];
 $('introPrev').disabled=i===0;
 $('introCount').textContent=(i+1)+' / '+introPages.length;
 $('introNext').textContent=i===4?($('startScreen').open?'실습 시작 ›':'연습실로 ›'):'다음 ›';
 all('#introTabs button').forEach((b,k)=>toggle(b,k===i));
 document.querySelector('.introScroll').scrollTop=0;
 if(i<2)return teachOptics(host,i);
 const state=demoState;
 host.innerHTML='<div class="labTour"><div id="standView"></div><div class="tourSide"></div></div>';
 const aside=host.querySelector('.tourSide');
 const diagram=$('standView');
 const paintStand=()=>{
   const stateDraw=i===2?{...state,x:0,y:0,z:0,coverDown:state.inverted,light:state.part==='laser'||state.part==='objective'}:
   i===3?{...state,x:0,y:0,z:0,part:'slide',light:false}:{...state,coverDown:state.inverted};
   diagram.innerHTML=standDiagram(stateDraw);
   if(i!==2)diagram.querySelectorAll('[data-part]').forEach(g=>{g.removeAttribute('tabindex');g.removeAttribute('role');g.style.pointerEvents='none'});
 };
 if(i===2){
  aside.innerHTML='<div class="tourKicker">그림의 부품이나 아래 이름을 눌러 보세요.</div><div id="partsList">'+Object.keys(parts).map(key=>'<button data-pick="'+key+'">'+(key==='slide'?'슬라이드':parts[key][0])+'</button>').join('')+'</div><div class="learnText" id="detailPart" aria-live="polite"></div>';
  function pick(key){
   if(!parts[key])return;
   state.part=key;paintStand();
   const [name,nameEn,desc]=parts[key];
   $('detailPart').innerHTML='<strong>'+name+'</strong><small>'+nameEn+'</small><p>'+desc+'</p>';
   all('[data-pick]').forEach(b=>toggle(b,b.dataset.pick===key));
  }
  diagram.onclick=e=>pick(e.target.closest('[data-part]')?.dataset.part);
  diagram.onkeydown=e=>{
   if(e.key!=='Enter'&&e.key!==' ')return;
   e.preventDefault();const key=e.target.closest('[data-part]')?.dataset.part;
   pick(key);diagram.querySelector('[data-part="'+key+'"]')?.focus();
  };
  all('[data-pick]').forEach(b=>b.onclick=()=>pick(b.dataset.pick));
  pick(state.part);
 }else if(i===3){
  aside.innerHTML='<div class="tourKicker">대물렌즈의 위치부터 확인해 보세요.</div><div class="seg instrument"><button id="inv">도립형 · Inverted</button><button id="up">정립형 · Upright</button></div><div id="slideStatus" class="learnText" aria-live="polite"></div><button class="flip" id="flipGlass">↕　슬라이드 뒤집기</button><p class="tourMinor">커버글라스를 덮은 표본과 그에 맞는 대물렌즈를 가정한 모형이에요. 실제 장비마다 초점 구동부와 홀더가 달라요.</p>';
  function slide(){
   paintStand();toggle($('inv'),state.inverted);toggle($('up'),!state.inverted);
   const correct=state.coverDown===state.inverted;
   $('slideStatus').innerHTML='<strong class="'+(correct?'tourOK':'tourWait')+'">'+(correct?'✓ 커버글라스가 렌즈를 향해요.':'두꺼운 슬라이드가 렌즈 쪽에 있어요.')+'</strong><p>대물렌즈가 '+(state.inverted?'아래':'위')+'에 있어요. 얇은 커버글라스가 '+(state.inverted?'아래':'위')+'로 향해야 시료와 렌즈 사이에 두꺼운 유리가 끼지 않아요.</p>';
  }
  $('inv').onclick=()=>{state.inverted=true;slide()};$('up').onclick=()=>{state.inverted=false;slide()};
  $('flipGlass').onclick=()=>{state.coverDown=!state.coverDown;slide()};
  slide();
 }else{
  state.part='laser';
  aside.innerHTML='<div class="tourKicker">레이저를 켜고 XY와 Z를 각각 0으로 맞춰 보세요.</div>'+
  '<div class="demoGrid"><div class="demoScope"><canvas id="demoCanvas" width="216" height="216" aria-label="합성 형광 시야"></canvas><span id="demoCross"></span></div>'+
  '<div class="demoControls"><button id="beam">Laser OFF</button><div class="dpad"><button data-move="y,-0.25" aria-label="스테이지 위로">↑</button><button data-move="x,-0.25" aria-label="스테이지 왼쪽으로">←</button><button id="demoCenter" title="시야 가운데로">XY</button><button data-move="x,0.25" aria-label="스테이지 오른쪽으로">→</button><button data-move="y,0.25" aria-label="스테이지 아래로">↓</button></div></div></div>'+
  '<div class="demoRead"><span id="demoXY"></span><span id="demoZ"></span></div>'+
  '<div class="demoKnobs"><div><span>조동 · 2 µm</span><button data-move="coarse,-2" aria-label="조동 빼기">−</button><button data-move="coarse,2" aria-label="조동 더하기">+</button></div><div><span>미동 · 0.5 µm</span><button data-move="fine,-0.5" aria-label="미동 빼기">−</button><button data-move="fine,0.5" aria-label="미동 더하기">+</button></div></div>'+
  '<div class="tourHelp" id="demoFeedback" aria-live="polite"></div>';
  function paintControl(){
   paintStand();const {light,x,y,z}=state,b=$('beam');
   toggle(b,light);b.textContent='Laser '+(light?'ON':'OFF');
   const g=$('demoCanvas').getContext('2d');
   g.fillStyle='#03060b';g.fillRect(0,0,216,216);
   if(light){
    const image=virtualSection(256,0,0,z);
    const patch=g.createImageData(216,216),a=patch.data;
    for(let row=0;row<216;row++){
     let k=((20+row-y*20)*256+20-x*20);
     for(let j=0;j<216;j++,k++){
      const offset=(row*216+j)*4;
      const v=image[0][k],w=image[1][k],r=image[2][k];
      a[offset]=(r+v*.24+w*.12)*365;a[offset+1]=(w+v*.43+r*.18)*365;a[offset+2]=(v+w*.36+r*.2)*365;a[offset+3]=255;
     }
    }
    g.putImageData(patch,0,0);
   }
   $('demoXY').textContent='X '+x.toFixed(2)+'   Y '+y.toFixed(2);
   $('demoZ').textContent='Z '+fmtZ(z)+' µm';
   const text=!light?'Laser를 켜면 형광 물질이 빛을 내요.':x||y?'화살표로 시야를 옮겨 보세요. XY를 누르면 중앙으로 돌아와요.':Math.abs(z)>1?'조동나사로 Z를 크게 바꿔요. 보이는 단면이 달라지죠?':z?'미동나사로 남은 거리를 조금씩 좁혀 보세요.':'✓ 중심 단면에 도착했어요. 이제 Z를 바꿔 다른 층도 찾아보세요.';
   $('demoFeedback').textContent=text;
  }
  $('beam').onclick=()=>{state.light=!state.light;state.part='laser';paintControl()};
  $('demoCenter').onclick=()=>{state.x=state.y=0;state.part='stage';paintControl()};
  all('[data-move]').forEach(b=>{
   const [key,s]=b.dataset.move.split(',');
   const click=()=>{
    if(key==='x'||key==='y'){state.part='xy';state[key]=clamp(state[key]+Number(s),-1,1)}
    else{state.part=key;const z=clamp(state.z+Number(s),-12,12);state[key+'Angle']+=(z-state.z)*(key==='coarse'?16:64);state.z=z}
    paintControl();
   };
   b.onpointerdown=e=>{
    if(e.button!==0)return;demoStop();b.setPointerCapture(e.pointerId);click();
    demoDelay=setTimeout(()=>demoHold=setInterval(click,130),400);
   };
   b.onpointerup=b.onpointercancel=b.onlostpointercapture=demoStop;
   b.onclick=e=>{if(e.detail===0)click()};
  });
  paintControl();
 }
}
function demoStop(){clearInterval(demoHold);clearTimeout(demoDelay)}
window.addEventListener('blur',demoStop);
$('intro').onclose=()=>{if(!$('intro').open){demoStop();$('introHost').replaceChildren()}};
$('introExit').onclick=tutorialToLab;
$('introPrev').onclick=()=>introPage(lessonPage-1);
$('introNext').onclick=()=>lessonPage<4?introPage(lessonPage+1):tutorialToLab();
$('introJump').onclick=()=>{$('intro').close();selectLesson()};
$('basics').onclick=()=>introOpen(0);

const tasks=['화면과 원본 구분','포화된 신호 찾기','채널별 촬영 결과 확인','Z-Stack · 깊이 탐색','Tile Scan · 구역별 초점'];
const finished=new Set();
const objectives=[
 '원본 세 채널은 그대로 두고, 화면에 파란 핵만 남겨 볼까요?',
 '초록 신호가 너무 밝아요. Live에서 AF488의 포화를 확인하고 줄여 보세요.',
 '세 채널을 한 장에 담고, 채널별 모습과 합친 모습을 나란히 보여 주세요.',
 'Live에서 Z −4.0부터 +4.0 µm까지, 간격 1.0 µm로 9개 단면을 찍어 볼까요?',
 '기울어진 시료예요. 2 × 2 시야의 중심 Z를 각각 맞추고, 각 9개 단면을 이어 보세요.',
 '좋아요. 이제 다른 조건을 시험하고, 촬영한 이미지를 비교해 보세요.'
];
let snapStart=0;
function toggle(el,on){el.classList.toggle('on',on);el.setAttribute('aria-pressed',String(on))}
function sheet(title,html,acts=[]){
 $('dtitle').textContent=title;$('body').innerHTML=html;$('actions').replaceChildren();
 for(const [label,fn,cls] of acts){const b=document.createElement('button');b.textContent=label;b.className=cls||'';b.onclick=()=>{$('dialog').close();if(fn)fn()};$('actions').append(b)}
 if(!$('dialog').open)$('dialog').showModal();
}
$('close').onclick=()=>$('dialog').close();
$('guide').onclick=()=>sheet('Confocal Lab · ZEN Blue 연습실',
 '<p>실제 장비에 연결되지 않는 비공식 연습용 게임입니다. 김경리 교수님의 과제를 풀거나 자유롭게 조작해 보세요.</p>'+
 '<p><strong>Acquisition</strong>에서 촬영할 Track을 고릅니다. Live는 빠른 미리보기, Continuous는 반복 촬영, Snap은 한 장 촬영입니다.</p>'+
 '<p><strong>Z-Stack</strong>을 켜고 Live에서 초점을 이동하며 Set First와 Set Last로 양 끝을 저장하세요. Interval로 간격을 정해요. 마지막 간격만 짧아질 수 있어요.</p>'+
 '<p><strong>Tiles</strong>에서 타일을 선택하고 초점을 맞춘 뒤 Set Z로 저장하세요. 직접 지정한 세 곳 이상을 바탕으로 나머지 중심 Z를 평면으로 보간할 수 있어요. 일렬 배치는 두 곳이면 돼요.</p>'+
 '<p>둘 다 켜면 First/Last의 폭과 방향을 유지하고 각 중심 Z로 옮겨요. <strong>Start Experiment</strong>로 촬영하세요. Snap은 현재 시야 한 장만 찍어요. 한 번에 최대 640장, 4 × 4 시야까지 연습할 수 있어요.</p>'+
 '<p>미리보기의 휠은 초점을, 촬영 후 휠은 단면을 바꿔요. Shift + 휠은 확대입니다. <strong>Max</strong>는 채널별 최대 강도 투영, Grid는 타일별 Z를 보여줘요. Δ는 각 중심에서의 거리, Zc는 중심이에요.</p>'+
 '<p><strong>Dimensions</strong>는 보이는 채널을, <strong>Display</strong>는 보이는 밝기를 바꿉니다. Images and Documents에서 촬영한 문서를 다시 선택할 수 있어요.</p>'+
 '<p>이미지는 합성 데이터입니다. 초점·밝기·노이즈·점수 기준은 게임용 모형입니다. 이 연습판은 문서를 매번 새로 만들며 PNG로 저장할 수 있어요. 새로고침하면 기록은 사라집니다.</p>'+
 '<p><small>ZEN Blue의 일부 기능을 재구성했습니다. 실제 메뉴는 버전과 장비에 따라 다릅니다. ZEISS의 공식 제품이 아닙니다.</small></p>'+
 '<small>화면 구성 참고 · <a target="_blank" rel="noopener noreferrer" href="https://imb.uq.edu.au/files/143204/Confocal6.pdf#page=8">UQ IMB</a> · <a target="_blank" rel="noopener noreferrer" href="https://www.biotech.cornell.edu/sites/default/files/2025-06/Zeiss_980_manual.pdf#page=16">ZEISS LSM 980/900 가이드</a> · <a target="_blank" rel="noopener noreferrer" href="https://confocal.bwh.harvard.edu/Documents/ZENFullGuide.pdf#page=49">ZEN Blue · Tiles</a></small><br><small>기초 원리 · <a href="https://microscopy.duke.edu/introduction-microscopy" target="_blank" rel="noopener noreferrer">Duke</a> · <a href="https://www.zeiss.com/microscopy/en/products/light-microscopes/confocal-microscopes.html" target="_blank" rel="noopener noreferrer">ZEISS</a> · <a href="https://micro.magnet.fsu.edu/primer/anatomy/stand.html" target="_blank" rel="noopener noreferrer">FSU</a> · <a href="https://research.uky.edu/sites/default/files/leica-sp5-user-manual.pdf#page=97" target="_blank" rel="noopener noreferrer">슬라이드 방향</a></small>',[['기초 튜토리얼',()=>introOpen(0)],['돌아가기',null,'primary']]);
function taskUI(){
 toggle($('lesson'),lesson);toggle($('free'),!lesson);
 $('summary').hidden=$('replay').hidden=!lesson;
 $('taskNum').textContent=!lesson?'자유 연습':stage===5?(finished.size===5?'실습 완료':'과제 '+finished.size+' / 5 완료'):('0'+(stage+1)+' / 05   ·   '+tasks[stage]);
 $('goal').textContent=!lesson?'원하는 설정으로 촬영하고 문서 목록에서 결과를 비교해 보세요.':objectives[stage];
 $('hint').hidden=!lesson||stage===5;$('judge').hidden=!lesson;$('judge').textContent=stage===5?'결과':'확인';
 $('summary').innerHTML=tasks.map((t,i)=>'<li class="'+(i===stage&&lesson?'current':finished.has(i)?'done':'')+'"><span>'+(finished.has(i)?'✓':i+1)+'</span>'+t+'</li>').join('');
}
function setPanel(p){
 $('workspace').dataset.panel=p;all('.dock button').forEach(b=>toggle(b,b.dataset.panel===p));
}
function page(p){currentView=p;all('[data-page]').forEach(b=>{toggle(b,b.dataset.page===p);$(b.dataset.page).hidden=b.dataset.page!==p})}
function goStep(i,reset=false){
 if(job)return;haltPlayback();clearTimeout(timer);cancelAnimationFrame(redrawFrame);mode='';
 if(reset){hints=mistakes=runSnaps=0;finished.clear()}
 plan=ScanPlan.initial();
 if(i===2&&(!lesson||stage!==1)){setup=defaults();selected=1}

 feedbackPending=false;document.querySelector('.scroll').scrollTop=0;
 stage=i;lesson=true;page('acq');setPanel(i===0?'view':'acq');$('toast').hidden=true;
 if(i===0){
   setup=defaults();selected=1;
   openDoc(docs.find(d=>d.ref));$('feedback').textContent='어디서 바꾸는지 모르겠다면 힌트를 눌러 보세요.';
 }else if(i===1){
   setup=defaults();setup.settings[1].gain=88;selected=1;split=false;look=appearance();look.index=1;
   openDoc(docs.find(d=>d.ref));
   $('tracks').open=true;$('param').open=false;refresh();render();
   $('feedback').textContent='새 촬영 조건을 불러왔어요. 빨간 포화 픽셀을 찾아보세요.';
 }else if(i===2){
   snapStart=serial;look=appearance();split=false;stop();$('feedback').textContent='세 채널을 한눈에 비교할 수 있는 보기를 찾아보세요.';
 }else if(i===3||i===4){
   snapStart=serial;setup=defaults();look=appearance();split=false;
   plan.stack=true;plan.tiles=i===4;
   plan.rows=plan.cols=2;
   if(i===4){plan.first=-4;plan.last=4}
   $('stackBox').open=i===3;$('tilesBox').open=true;
   $('param').open=$('tracks').open=false;
   start('live');
   $('feedback').textContent=i===3?'시야에서 휠을 굴려 초점을 옮겨 보세요. 두 끝을 정하면 Start Experiment로 촬영해요.':'각 시야를 골라 초점을 맞춘 뒤 Set Z로 저장해요. 기준점 세 곳으로 나머지를 보간할 수도 있어요.';
 }
 taskUI();refresh();
}
let markerTimer;
function locateHint(){
 let tab='view',el;
 const showChannels=()=>{tab='acq';$('tracks').open=true;return all('.track input').find(b=>!b.checked)};
 if(stage===0){
  if(!current.ref){tab='docs';el=all('.doc').find(b=>b.innerText.includes('Reference'))}
  else if(!setup.enabled.every(Boolean))el=showChannels();
  else if(split)el=$('twoD');
  else if(look.range)el=$('range');
  else if(!look.single&&visible().length!==1)el=$('single');
  else if(!visible().includes(0))el=all('#colorList button')[0];
 }else if(stage===1){
  if(!setup.enabled.every(Boolean))el=showChannels();
  else if(mode!=='live'){tab='acq';el=$('live')}
  else if(!look.single)el=$('single');
  else if(look.index!==1)el=all('#colorList button')[1];
  else if(!look.range)el=$('range');
  else if(selected!==1){tab='acq';$('tracks').open=true;el=all('.track button')[1]}
  else if(Math.abs(setup.z)>2){tab='acq';el=$('autoFocus')}
  else if(current.stats[1].sat>.1||current.stats[1].high<155){tab='acq';$('tracks').open=true;el=$('gain')}
 }else if(stage===2){
  if(!setup.enabled.every(Boolean))el=showChannels();
  else if(!(current.serial>snapStart)||!current.cfg.enabled.every(Boolean)){tab='acq';el=$('snap')}
  else if(look.single)el=$('single');
  else if(look.range)el=$('range');
  else if(visible().length!==3)el=all('#colorList button').find((b,i)=>!look.shown[i]);
  else if(!split)el=$('split');
 }else if(stage===3||stage===4){
  tab='acq';
  if(current.serial>snapStart&&current.series)return setPanel('view'),$('judge').focus();
  if(!plan.stack)el=$('zOn');
  else if(stage===4&&!plan.tiles)el=$('tileOn');
  else if(!mode)el=$('live');
  else if(stage===3){
   $('stackBox').open=true;
   if(plan.first==null||Math.abs(plan.first)!==4)el=Math.abs(setup.z)===4?$('setFirst'):$('zNumber');
   else if(plan.last!==-plan.first)el=setup.z===-plan.first?$('setLast'):$('zNumber');
   else if(plan.interval!==1)el=$('interval');
   else el=$('run');
  }else{
   $('tilesBox').open=true;
   const t=activeTile(),next=ScanPlan.list(plan).findIndex(t=>t.z==null);
   if(plan.cols!==2||plan.rows!==2)el=$(plan.cols!==2?'cols':'rows');
   else if(next===-1)el=$('run');
   else if(t.z==null)el=Math.abs(setup.z-localFocus())<=1.5?$('markTile'):$('autoFocus');
   else el=$('tileGrid').children[next];
  }
 }
 if(tab==='acq')page('acq');
 setPanel(tab);
 const tip=el||$('judge');
 clearTimeout(markerTimer);all('.spot').forEach(e=>e.classList.remove('spot'));
 requestAnimationFrame(()=>{
   tip.scrollIntoView({block:'nearest',inline:'nearest'});
   const mark=tip.closest('.check,.ctl,.track')||tip;
   mark.classList.add('spot');markerTimer=setTimeout(()=>mark.classList.remove('spot'),4500);
 });
}
document.addEventListener('pointerdown',()=>all('.spot').forEach(e=>e.classList.remove('spot')));
function viewHint(){
 hints++;
 const hs=[
  ['Dimensions','이미지 아래에서 <strong>Single Channel</strong>을 켜고 <strong>DAPI</strong>를 누르세요. AF488과 AF568만 화면에서 꺼도 돼요. 왼쪽 Track 체크는 유지하세요.'],
  ['Live와 Range Indicator','<strong>Acquisition → Live</strong>를 누르고, Dimensions에서 <strong>Single Channel → AF488</strong>과 <strong>Range Indicator</strong>를 켜세요. 왼쪽 Channels에서 AF488 행을 선택해 Master Gain을 낮춰 보세요. 빨간 표시가 거의 사라져도 밝은 구조는 남아야 해요.'],
  ['Snap과 Split','세 Track을 켜고 <strong>Snap</strong>으로 촬영한 다음 이미지 왼쪽의 <strong>Split</strong>을 누르세요. Single Channel과 Range Indicator를 끄고 세 채널을 모두 표시하세요.'],
  ['Z-Stack · First / Last','<strong>Z</strong>에 −4.0을 입력하거나 휠로 맞추고 <strong>Set First</strong>를 누르세요. +4.0에서 <strong>Set Last</strong>를 누르고 Interval을 1.0 µm로 맞춘 후 <strong>Start Experiment</strong>를 누르세요. 두 끝의 순서는 바뀌어도 돼요.'],
  ['Tiles · Local Z','왼쪽 격자에서 타일을 하나씩 선택하세요. 각 시야에서 초점을 조절하거나 <strong>Find Focus</strong>로 중심을 찾은 뒤 <strong>Set Z</strong>를 누르세요. 세 곳을 저장하면 나머지는 <strong>초점면 보간</strong>으로 채울 수 있어요. Z-Stack은 폭 8 µm, 간격 1 µm를 유지하고 <strong>Start Experiment</strong>로 촬영하세요.']
 ];
 sheet(hs[stage][0],'<p>'+hs[stage][1]+'</p>',[['직접 찾기'],['위치 보기',locateHint,'primary']]);
}
function wrong(msg){mistakes++;feedback(msg)}
function result(){
 sheet('실습 기록','<p><strong>과제 '+finished.size+' / 5 완료</strong> · 촬영 '+runSnaps+'회 · 힌트 '+hints+'회 · 재확인 '+mistakes+'회</p><p>“한 시야의 초점만 맞추면 다 잘 나올 줄 알았죠? 이제 넓은 시야도 자신 있겠네요.”</p><p>촬영 문서 아래에서 Z를 넘겨 보고, Max로 전체 층의 신호를 합쳐 보세요. Grid를 켜면 구역별 Z도 비교할 수 있어요.</p><small>김경리 교수 · Confocal Lab</small>',
 [['과제 선택',selectLesson],['다시 연습',()=>goStep(0,true)],['자유 연습',free,'primary']]);
}
function selectLesson(){
 const html='<div class="taskList">'+tasks.map((t,i)=>'<button data-task="'+i+'"><span>'+(finished.has(i)?'✓':'0'+(i+1))+'</span>'+t+'<b>›</b></button>').join('')+'</div>';
 sheet('실습할 과제를 골라 주세요',html,[['기초 튜토리얼',()=>introOpen(0)],['자유 연습',free,'primary']]);
 all('[data-task]').forEach(b=>b.onclick=()=>{$('dialog').close();enterLab();goStep(+b.dataset.task)});
}
function grade(){
 const vis=visible();
 if(stage===0){
   if(!current.ref)return wrong('Images and Documents에서 Reference를 다시 열어 보세요.');
   if(!setup.enabled.every(Boolean))return wrong('위쪽 Track을 끄면 다음 촬영에서 채널이 빠져요. Track을 모두 켜고 표시만 바꿔 보세요.');
   if(split||look.range||vis.length!==1||vis[0]!==0)return wrong('2D에서 DAPI만 파랗게 보이도록 만들어요. 원본은 그대로예요.');
   finished.add(0);taskUI();sheet('01 · 화면과 원본 구분','<p>맞아요. <strong>화면에는 1개, 원본에는 3개</strong>가 있어요. 나머지 두 색도 언제든 다시 볼 수 있어요.</p>',[['다음 과제',()=>goStep(1),'primary']]);
 }else if(stage===1){
   if(mode!=='live')return wrong('Live를 눌러 현재 촬영 조건을 확인하세요.');
   if(!current.cfg.enabled[1])return wrong('AF488 Track이 꺼져 있어요. 다시 포함해야 해요.');
   if(!look.range||vis.length!==1||vis[0]!==1)return wrong('AF488만 골라 Range Indicator로 원본의 포화를 확인하세요.');
   const s=current.stats[1];
   if(s.sat>.1)return wrong('AF488의 '+s.sat.toFixed(2)+'%가 포화됐어요. Display 밝기를 낮춰도 원본의 포화는 남아요.');
   if(s.high<155||Math.abs(setup.z)>2)return wrong('신호가 너무 어둡거나 초점이 벗어났어요. 밝은 구조가 보이게 조절하세요.');
   if(!setup.enabled.every(Boolean))return wrong('다음 과제에 쓸 다른 두 Track도 다시 켜 주세요.');
   finished.add(1);taskUI();sheet('02 · 포화된 신호 찾기','<p>AF488의 포화 픽셀은 <strong>'+s.sat.toFixed(2)+'%</strong>예요. 원본을 확인했으니 이제 미리보기를 멈추고 촬영해 볼까요?</p><small>이 판정 기준은 가상 시야에만 적용돼요.</small>',[['다음 과제',()=>goStep(2),'primary']]);
 }else if(stage===2){
   if(!(current.serial>snapStart))return wrong('이번 과제에서 새로 촬영한 문서를 선택하세요. Live 화면은 미리보기예요.');
   if(!current.cfg.enabled.every(Boolean))return wrong('이 이미지에는 빠진 채널이 있어요. 세 Track을 켜고 다시 촬영하세요.');
   if(current.stats[1].sat>.1||current.stats[1].high<155||Math.abs(current.cfg.z)>2)return wrong('촬영한 AF488이 너무 밝거나 어두워요. 조건을 다시 확인하고 새로 찍어 주세요.');
   if(!split||look.range||vis.length!==3)return wrong('모든 색이 켜진 합성 영상과 각 채널을 Split에서 함께 보여 주세요.');
   if(current.series)return wrong('이 과제에서는 Snap으로 단일 시야를 촬영하세요.');
   finished.add(2);taskUI();
   sheet('03 · 채널별 촬영 결과 확인','<p>세 채널을 한눈에 확인했어요. 이번엔 깊이를 바꿔 여러 단면을 모아 볼까요?</p>',[['다음 과제',()=>goStep(3),'primary']]);
 }else if(stage===3||stage===4){
   const p=current.series;
   if(!p||!(current.serial>snapStart)||!p.stack)return wrong('이번 과제에서 Z-Stack을 켠 뒤 Start Experiment로 촬영한 문서를 선택하세요.');
   if(p.zs.length!==9||p.interval!==1||Math.abs(Math.abs(p.zs[0]-p.zs.at(-1))-8)>.0001)return wrong('폭 8.0 µm, 간격 1.0 µm로 양 끝을 포함해 9개 단면을 담아 보세요.');
   if(stage===3){
    if(p.mapped||Math.abs(p.zs[0])!==4)return wrong('Tiles를 끄고 −4.0과 +4.0 µm를 양 끝에 지정해 보세요.');
    finished.add(3);taskUI();
    return sheet('04 · Z-Stack','<p>두 끝을 모두 포함하면 8개 간격에 <strong>9개 단면</strong>이 생겨요. 촬영한 문서의 단면을 넘기거나 Max로 합쳐 볼 수 있어요.</p>',[['결과 둘러보기'],['다음 과제',()=>goStep(4),'primary']]);
   }
   if(!p.mapped||p.rows!==2||p.cols!==2)return wrong('Tiles에서 X와 Y를 각각 2로 설정한 뒤 4개 시야를 이어 보세요.');
   const bad=p.tiles.find(t=>Math.abs(t.z-virtualFocus(t.x,t.y,p.scale))>1.5);
   if(bad)return wrong(bad.id+'의 중심을 다시 찾아보세요. 시야 선택 → Find Focus → Set Z로 조정할 수 있어요.');
   if(p.tiles.filter(t=>t.kind==='manual').length<3)return wrong('서로 다른 세 곳 이상은 직접 중심을 맞추고 Set Z로 저장해 보세요.');
   finished.add(4);stage=5;taskUI();$('feedback').textContent='과제 완료 · 촬영한 문서는 PNG로 내보낼 수 있어요.';result();
 }else result();
}
function free(){enterLab();lesson=false;setPanel('acq');page('acq');taskUI();$('feedback').textContent='촬영과 표시 설정을 자유롭게 비교해 보세요. 과제 실습으로 돌아가면 해당 과제를 다시 불러옵니다.'}
$('free').onclick=free;$('lesson').onclick=selectLesson;
$('replay').onclick=()=>sheet('처음부터 연습할까요?','<p>과제 기록만 초기화됩니다. 촬영한 문서는 남아요.</p>',[['취소'],['다시 시작',()=>goStep(0,true),'primary']]);
$('judge').onclick=grade;$('hint').onclick=viewHint;
all('[data-page]').forEach(b=>b.onclick=()=>page(b.dataset.page));$('toAcq').onclick=()=>page('acq');
all('.dock button').forEach(b=>b.onclick=()=>setPanel(b.dataset.panel));
$('openDocs').onclick=()=>setPanel('docs');
for(const i of ids){
 const row=document.createElement('div');row.className='track';row.style.setProperty('--ink',colors[i]);
 row.innerHTML='<input type="checkbox" aria-label="Track '+(i+1)+' '+channel[i]+' 촬영"><button><span>Track '+(i+1)+'</span><em>Confocal</em><span>'+channel[i]+'</span><span class="swatch"></span></button>';
 $('trackList').append(row);
 row.querySelector('input').onchange=e=>{
   setup.enabled[i]=e.target.checked;
   if(mode&&!setup.enabled.some(Boolean)){setup.enabled[i]=true;feedback('미리보기에는 최소 한 개의 Track이 필요해요.')}
   else if(!setup.enabled[i]&&!mode)toast('다음 촬영에서 '+channel[i]+' 채널이 빠집니다. 현재 문서는 그대로예요.');
   if(mode&&look.single&&!setup.enabled[look.index])look.index=setup.enabled.findIndex(Boolean);
   changed();
 };
 row.querySelector('button').onclick=()=>{selected=i;refresh()};
 const b=document.createElement('button');b.textContent=channel[i];b.style.setProperty('--ink',colors[i]);b.title=channel[i]+' 표시';
 b.onclick=()=>{
   if(look.single)look.index=i;
   else{look.shown[i]=!look.shown[i];if(look.shown[i])look.index=i}
   updateView();
 };
 $('colorList').append(b);
}
function refresh(){
 const vis=visible();
 all('.track').forEach((row,i)=>{
   row.classList.toggle('selected',i===selected);row.querySelector('input').checked=setup.enabled[i];
   row.querySelector('button').setAttribute('aria-pressed',String(i===selected));
 });
 $('channelName').innerHTML='<b style="--ink:'+colors[selected]+'"><span class="swatch"></span>'+channel[selected]+'</b>';
 for(const id of ['gain','laser','offset','speed','focal']){
   const val=id==='speed'?setup.speed:id==='focal'?setup.z:setup.settings[selected][id];
   $(id).value=val;$(id).nextElementSibling.value=val;
 }
 $('pixels').value=setup.n;
 all('[data-avg]').forEach(b=>toggle(b,+b.dataset.avg===setup.avg));
 for(const key of ['live','continuous']){
   const on=mode===key;toggle($(key),on);
   $(key).querySelector('span').textContent=on?'Stop':key==='live'?'Live':'Continuous';
   $(key).querySelector('i').innerHTML=icon(on?'stop':key==='live'?'play':'video');
 }
 all('#colorList button').forEach((b,i)=>{b.setAttribute('aria-pressed',String(vis.includes(i)));b.disabled=!current.cfg.enabled[i]});
 for(const id of ['single','range'])$(id).checked=look[id];
 for(const id of ['black','gamma','white'])$(id).value=look[id];
 toggle($('twoD'),!split);toggle($('split'),split);
 $('split').disabled=!!mode;$('split').title=mode?'촬영을 멈추면 Split을 쓸 수 있어요.':'채널별로 나눠 보기';
 $('reuse').disabled=!!current.temp;
 showPlan();
 $('notice').textContent=mode?'미리보기에 현재 설정을 적용하고 있어요.':'Snap은 한 장, Start Experiment는 선택한 전체 범위를 촬영해요.';
}
function changed(){
 clearNote();
 if(mode)previewFrame();refresh();
}
function updateView(){clearNote();refresh();render()}
for(const id of ['gain','laser','offset','speed','focal']){
 $(id).oninput=e=>{
  const value=+e.target.value;
  if(id==='speed')setup.speed=value;else if(id==='focal')setup.z=value;else setup.settings[selected][id]=value;
  changed();
 };
 $(id).onchange=()=>{if(!mode)toast('기존 이미지는 바뀌지 않아요. Live로 새 설정을 확인하세요.')};
}
$('pixels').onchange=e=>{setup.n=+e.target.value;changed()};
all('[data-avg]').forEach(b=>b.onclick=()=>{setup.avg=+b.dataset.avg;changed()});
$('single').onchange=e=>{
 look.single=e.target.checked;
 if(look.single&&!current.cfg.enabled[look.index])look.index=current.cfg.enabled.findIndex(Boolean);
 updateView();
};
$('range').onchange=e=>{look.range=e.target.checked;updateView();if(look.range)toast('원본 신호의 최솟값은 파랑, 최댓값은 빨강으로 표시돼요.')};
for(const key of ['black','gamma','white'])$(key).onchange=e=>{
 const v=Number.parseFloat(e.target.value);
 if(Number.isFinite(v))look[key]=key==='black'?clamp(Math.round(v),0,look.white-1):key==='white'?clamp(Math.round(v),look.black+1,255):Math.round(clamp(v,.2,3)*10)/10;
 updateView();
};
$('best').onclick=()=>{look.black=0;look.white=Math.max(1,...visible().map(i=>pct(current.hist[i],.992)));look.gamma=1;updateView();toast('화면 대비만 바뀌었어요. 원본 신호는 같아요.')};
$('resetDisp').onclick=()=>{Object.assign(look,{black:0,white:255,gamma:1});updateView()};
$('reset').onclick=()=>{setup=defaults();plan=ScanPlan.initial();changed();toast('촬영 설정을 기본값으로 되돌렸어요.')};
$('reuse').onclick=()=>{haltPlayback();setup=copy(current.cfg);plan=current.recipe?copy(current.recipe):ScanPlan.initial();$('tilesBox').open=plan.tiles;$('stackBox').open=plan.stack&&!plan.tiles;changed();setPanel('acq');page('acq');toast('이 문서의 촬영 설정을 불러왔어요.')};
$('autoFocus').onclick=()=>{setup.z=0;changed();toast('가상 초점을 중앙에 맞췄어요.')};
$('live').onclick=()=>start('live');$('continuous').onclick=()=>start('continuous');$('snap').onclick=shoot;
$('save').onclick=$('export').onclick=save;
$('twoD').onclick=()=>{split=false;fitAll();updateView()};
$('split').onclick=()=>{if(!mode){split=true;fitAll();updateView()}};
// Keep the lesson picker and tutorial above the title screen until a mode
// is chosen. Closing either dialog returns to the screen that opened it.
const home=$('startScreen');
function openStart(){
 if(job||home.open)return;
 haltPlayback();stopHold();clearNote();
 if(mode)stop();
 home.showModal();
 home.scrollTop=0;
}
function enterLab(){
 if(!home.open)return;
 home.close();
 $('resumeLab').hidden=false;
 $('openStart').focus({preventScroll:true});
}
function tutorialToLab(){
 $('intro').close();
 if(home.open) {
  const next=tasks.findIndex((_,i)=>!finished.has(i));
  enterLab();
  goStep(next<0?0:next);
 }
}
$('openStart').onclick=openStart;
$('resumeLab').onclick=enterLab;
home.oncancel=e=>{if($('resumeLab').hidden)e.preventDefault()};
$('startIntro').onclick=()=>introOpen(0);
$('startLessons').onclick=selectLesson;
$('startFree').onclick=free;
$('introHome').onclick=()=>{$('intro').close();openStart()};

// Only the preview depth changes here. Never modify a user's acquisition.
function initStartField(){
 const slider=$('startZ'),canvas=$('startSlice'),n=canvas.width;
 const paint=canvas.getContext('2d',{alpha:false});
 const image=paint.createImageData(n,n);
 const lut=Uint8ClampedArray.from({length:1024},(_,i)=>255*Math.pow(Math.min(1,i/420),.83));
 let pending=0;
 function draw(){
  pending=0;
  const rgb=virtualSection(n,0,0,Number(slider.value));
  const pixels=image.data;
  for(let i=0,j=0;i<n*n;i++,j+=4){
   const b=lut[Math.min(1023,Math.round(rgb[0][i]*512))];
   const g=lut[Math.min(1023,Math.round(rgb[1][i]*512))];
   const r=lut[Math.min(1023,Math.round(rgb[2][i]*512))];
   pixels[j]=r+b*.24+g*.12;pixels[j+1]=g+b*.43+r*.18;
   pixels[j+2]=b+g*.36+r*.2;pixels[j+3]=255;
  }
  paint.putImageData(image,0,0);
 }
 slider.oninput=()=>{
  const z=Number(slider.value);
  $('startDepth').value=(z>0?'+':'')+z.toFixed(1)+' µm';
  slider.setAttribute('aria-valuetext',$('startDepth').value);
  if(!pending)pending=requestAnimationFrame(draw);
 };
 draw();
}

bindFocus();
const ref=acquire({...defaults(),avg:4});ref.name='Reference';ref.ref=true;docs.push(ref);goStep(0);
// The open attribute paints the menu during module loading. Make it modal
// once initialized so the workbench underneath is inert and out of tab order.
home.close();
openStart();
initStartField();
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else if(mode)previewFrame()});
