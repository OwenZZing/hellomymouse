// The Korean lab uses English instrument labels. Match the referring home page.
const englishHome = new URLSearchParams(location.search).get('lang') === 'en';
if (englishHome) {
  document.querySelectorAll('.seriesLink,.startBack').forEach(el=>el.href='/en#lab-simulator');
  document.querySelector('.startBack').innerHTML='<span aria-hidden="true">←</span> Lab Simulator';
  document.querySelector('.seriesLink').setAttribute('aria-label','Back to Lab Simulator');
  const homeLink=document.querySelector('.back');
  homeLink.href='/en#lab-simulator';
  homeLink.setAttribute('aria-label','Back to Lab Simulator');
  document.querySelectorAll('.release').forEach(b=>b.textContent='Beta');
  document.title='Confocal Lab · ZEN Blue v0.14.6 (Beta) | Hellomymouse';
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
function virtualSection(n,col,row,z,scale=1,au=1) {
  return opticalVolume(n,col,row,z,scale,au);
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
  function build(n,ox,oy,unit,low,height=n) {
    const s=unit/span,margin=4,W=n+margin*2,H=height+margin*2,N=W*H;
    const vox=new Uint16Array(3*planes*N);
    let seed=1;
    function random() {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return seed/4294967296;
    }
    const pick=(a,b)=>a+(b-a)*random();
    function scatter(pitch,border,key,emit) {
      // Keep the detector-pixel halo around every low-power edge, even
      // if a narrow strip is sampled at less than one pixel per feature.
      if(low)border+=4/s;
      const x0=Math.floor((ox/s-border)/pitch), x1=Math.floor(((ox+n)/s+border)/pitch);
      const y0=Math.floor((oy/s-border)/pitch), y1=Math.floor(((oy+height)/s+border)/pitch);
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
      if(x+r<0||y+r<0||x-r>=W||y-r>=H)return;
      const inv=1/(r*r),depth=Math.max(0,Math.min(5.99999,z/step+3));
      const k=depth|0,a=(c*planes+k)*N,b=a+N;
      const g=gain*1536*Math.min(1,width*s*2.65/r),g2=g*(depth-k),g1=g-g2;
      const x0=Math.max(0,Math.ceil(x-r)),x1=Math.min(W-1,Math.floor(x+r));
      const y0=Math.max(0,Math.ceil(y-r)),y1=Math.min(H-1,Math.floor(y+r));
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
      if(x+bound>=0&&y+bound>=0&&x-bound<W&&y-bound<H){
        if(low)overview(c,x,y,z,angle,len,width,light,depth);
        else trace(c,x,y,z,angle,len,width,light,depth,haze);
      }
      seed=(Math.imul(saved,22695477)+1)>>>0;
    }
    // The low-power overview resolves cell bodies and primary fibres.
    // Integrate each unresolved run into a wider spot instead of tracing
    // every subpixel bead. Branch seeds and cell centres remain unchanged.
    function overview(c,x,y,z,angle,len,width,light,depth) {
      const phase=random()*TAU,fork=pick(.3,.68)*len,dir=pick(-.036,.036);
      const step=Math.max(1.4,1/s),advance=step*s;
      let split=false;
      for(let t=0;t<len;t+=step){
        const a=angle+.27*Math.sin(t*.086+phase);
        x+=advance*Math.cos(a);y+=advance*Math.sin(a);
        const q=1-.68*t/len, size=Math.max(.48/s,width*q);
        const level=z+dir*t+.54*Math.sin(t*.042+phase);
        const energy=light*step*.36*width*q*(.5+.5*q)/(size*size);
        spot(c,x,y,level,size,energy);
        if(depth&&!split&&t>=fork){
          split=true;
          overview(c,x,y,level,a+(phase>3?-.74:.74),len*.38,width*.56,light*.74,0);
        }
      }
    }
    function trace(c,x,y,z,angle,len,width,light,depth,haze) {
      const phase=random()*TAU,fork=pick(.3,.68)*len,dir=pick(-.036,.036);
      const glia=c===2&&!haze;
      let turn=0,bead=pick(3,12),split=false;
      for(let t=0;t<len;t+=.86) {
        if((t|0)%12===0){
          const radius=((len-t)+(depth&&!split?len*.61:0)+width*5+8)*s+2;
          if(x+radius<0||y+radius<0||x-radius>=W||y-radius>=H)return;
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
      const y0=Math.max(0,Math.ceil(y-bound)),y1=Math.min(H-1,Math.floor(y+bound));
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
    if(!low)scatter(31,175,4,(x,y)=>{
      const axis=random()<.55?pick(0,TAU):pick(-1.46,-.59),soft=random()<.3;
      branch(random()<.27?2:1,x,y,pick(-6,6),axis,pick(35,137),
             soft?pick(1.23,2.3):pick(.42,.9),soft?pick(.027,.085):pick(.058,.21),0,true);
    });
    if(!low)scatter(6,14,5,(x,y)=>{
      spot(random()<.66?2:1,x,y,pick(-6,6),pick(.43,.92),Math.pow(random(),3)*.69);
    });
    // Compact the sparse layers to bytes after adding a diffuse fringe.
    const count=n*height,packed=new Uint8ClampedArray(3*planes*count);
    for(let layer=0;layer<planes*3;layer++){
      let i=layer*count;
      for(let y=0;y<height;y++){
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
  const curves=new Map();
  function responseFor(au){
    if(curves.has(au))return curves.get(au);
    const response=new Float32Array(planes*32768);
    const width=au===1?1:au<1?.82:1.28;
    for(let k=0;k<planes;k++){
      const h=step*(k-3);
      for(let j=0;j<32768;j++){
        const delta=(j-16384)/512-h, dz=delta/width;
        response[j*planes+k]=(1-.013*h*h)*(.83+.17*Math.exp(-Math.pow(delta+h,2)/7))*
          (.95*Math.exp(-dz*dz/3.6)+.055*Math.exp(-dz*dz/12))/161;
      }
    }
    curves.set(au,response);return response;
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
  // A single-axis pad move often exposes only a narrow strip. Reuse
  // overlapping voxels, including their depth planes, rather than redrawing.
  function translated(n,ox,oy,unit,low) {
    const prev=working;
    if(!prev||prev.n!==n||prev.unit!==unit)return build(n,ox,oy,unit,low);
    const dx=ox-prev.ox,dy=oy-prev.oy,d=Math.abs(dx||dy);
    if(dx&&dy||d>=n*.6||!d)return build(n,ox,oy,unit,low);
    const strip=build(dx?d:n,dx>0?ox+n-d:ox,dy>0?oy+n-d:oy,unit,low,dy?d:n);
    const a=prev.data,b=new Uint8ClampedArray(a.length);
    const block=dx?n:n*n,extra=dx?d:n*d,keep=block-extra;
    for(let i=0,j=0;i<b.length;i+=block,j+=extra){
      if(dx>0||dy>0){
        b.set(a.subarray(i+extra,i+block),i);
        b.set(strip.subarray(j,j+extra),i+keep);
      }else{
        b.set(strip.subarray(j,j+extra),i);
        b.set(a.subarray(i,i+keep),i+extra);
      }
    }
    return b;
  }
  function section(n,col,row,z,scale,au=1,unit=n,x=0,y=0) {
    const response=responseFor(au);
    // "unit" is the number of detector pixels spanning one 20× field.
    // Keep the same world-space centre when changing the objective.
    // Integer strides preserve identical coordinates throughout the overlap.
    const stride=Math.round(n*scale), inset=(unit-n)*.5;
    const ox=Math.round(inset+x*unit+col*stride),oy=Math.round(inset+y*unit+row*stride);
    const low=unit<n;
    const key=unit+'/'+n+'/'+ox+'/'+oy;
    if(last&&key===last.key&&last.z===z&&last.au===au)return last.rgb;
    if(!working||working.key!==key){
      let saved=cache.get(key);
      if(saved){
        cache.delete(key);
        working={key,n,unit,ox,oy,data:unpack(saved)};
      }else{
        working={key,n,unit,ox,oy,data:translated(n,ox,oy,unit,low)};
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
    for(let x=0;x<n;x++)dX[x]=Math.round(1280*(ox+x+.5)/unit);
    for(let y=0,i=0;y<n;y++){
      const rowZ=Math.round(z0+1024*(oy+y+.5)/unit);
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
    last={key,z,au,rgb};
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
// Keep the in-memory lab session open while the home page hosts the review form.
const gameReview = '<a class="gameReview" target="_blank" rel="noopener noreferrer" href="'+
 (englishHome?'/en':'/')+'#reviews-confocal-lab-write">'+
 '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.7l2.9 6 6.6 1-4.8 4.6 1.1 6.6-5.8-3.1-5.8 3.1 1.1-6.6-4.8-4.6 6.6-1z"/></svg>'+
 (englishHome?'Review the game':'게임 후기 남기기')+'</a>';
$('homeReview').innerHTML=gameReview;
const icons={
 search:'M16.5 16.5 22 22 M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M10 6v5 M10 14v.1',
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
const defaults=()=>({x:0,y:0,mag:20,n:512,speed:6,avg:1,sequential:false,pinhole:1,z:0,enabled:[true,true,true],settings:ids.map(()=>({gain:50,laser:50,offset:0}))});
const appearance=()=>({shown:[true,true,true],single:false,index:0,range:false,black:0,gamma:1,white:255});
let setup=defaults(),look=appearance(),selected=1,mode='',docs=[],current,serial=0,timer,split=false,zoom=1,panX=0,panY=0,grip=null,stage=0,lesson=true,hints=0,mistakes=0,runSnaps=0;
let infoShowing=false,previewFilter=null;
let currentView='acq',toastTimer,feedbackPending=false;
const target=$('screen'),ctx=target.getContext('2d',{alpha:false}),area=$('area');
function toast(text){
 text=programText(text);
 clearTimeout(toastTimer);$('toast').textContent=text;$('toast').hidden=false;
 toastTimer=setTimeout(()=>$('toast').hidden=true,3500);
}
function feedback(text){text=programText(text);$('feedback').textContent=text;toast(text);feedbackPending=true}
function clearNote(){
 if(!feedbackPending)return;
 feedbackPending=false;$('toast').hidden=true;
 $('feedback').textContent=lesson?['지금은 화면에 보이는 채널과 원본의 채널 수를 비교해 보세요.','빨간 표시가 줄었는지 확인해 보세요.','세 채널을 한눈에 비교해 보세요.','초점을 옮기고 양 끝을 기록해 보세요.','여러 시야에서 초점을 각각 확인해 보세요.','실습 완료'][stage]:'설정을 바꿔서 다른 문서와 비교해 보세요.';
}
function pct(hist,f){let sum=0,total=0;for(const v of hist)total+=v;for(let j=0;j<256;j++){sum+=hist[j];if(sum>=total*f)return j}return 255}
// Repeatable detector noise lets a large stack be revisited without retaining every plane in memory.
function capture(cfg,n,pos,z,scale,seed,fast=false){
 const fields=faultOptics(stageSection(cfg,n,pos,z,scale),cfg,n,pos,z,scale),px=n*n,raw=[];
 // Dwell and averaging reduce noise in this intensity-normalized image.
 const sigma=(fast?4.3:3.36)*Math.sqrt(2/(dwellUs[cfg.speed]*cfg.avg));
 const throughput=cfg.pinhole<1?.74:cfg.pinhole>1?1.16:1;
 let state=seed|0;
 for(const c of ids){
  const vals=new Uint8ClampedArray(px),s=cfg.settings[c],plane=fields[c];
  const gainFactor=Math.pow(2,(s.gain-50)/32);
   const mult=(s.laser/50)*gainFactor*248*throughput;
  if(cfg.enabled[c]&&cfg.stains?.[c]!==false){
   for(let i=0;i<px;i++){
    const light=plane[i]*mult;
    state=(Math.imul(1664525,state)+1013904223)|0;
    const noise=(((state>>>24)+((state>>>16)&255)+((state>>>8)&255))-382.5)/256;
    vals[i]=light+noise*sigma*gainFactor*(.7+Math.sqrt(light/gainFactor)*.19)+s.offset;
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
function visible(frame=current,display=look){return ids.filter(i=>frame.cfg.enabled[i]&&(display.single?display.index===i:display.shown[i]))}
function renderPlane(frame,indices,dest,display=look){
 const {n,h}=frame;
 if(dest.width!==n||dest.height!==h){dest.width=n;dest.height=h}
 putPlane(dest.getContext('2d'),frame,indices,display,0,0);
 return dest;
}
// Convert the 256 possible detector readings once per display adjustment.
// Build the word views from clamped RGBA bytes, preserving rounding and byte
// order on both the lookup and destination sides.
let planeLUT,planeScratch;
function planeColors({black,white,gamma}){
 if(planeLUT&&planeLUT.black===black&&planeLUT.white===white&&planeLUT.gamma===gamma)return planeLUT;
 const table=new Uint8ClampedArray(256);
 for(let j=0;j<256;j++)table[j]=Math.pow(clamp((j-black)/(white-black),0,1),.83/gamma)*255;
 const channels=[...palette,[1,1,1]].map(([r,g,b],c)=>{
  const bytes=new Uint8ClampedArray(256*4);
  for(let i=0;i<256;i++){
   const v=table[i],j=i*4;
   bytes[j]=v*r;bytes[j+1]=v*g;bytes[j+2]=v*b;bytes[j+3]=255;
  }
  if(c===3){ // Range indicator uses the raw detector extrema.
   bytes.set([0,0,255,255],0);bytes.set([255,0,0,255],255*4);
  }
  return new Uint32Array(bytes.buffer);
 });
 planeLUT={black,white,gamma,table,channels};
 return planeLUT;
}
// putImageData copies pixels synchronously. Reuse one fully overwritten
// buffer for previews and split panels, never pinning more than 4 MiB.
function putPlane(paint,frame,indices,display,x,y){
 const {n,h,raw}=frame,count=n*h;
 const img=planeScratch?.width===n&&planeScratch.height===h?planeScratch:paint.createImageData(n,h);
 if(count<=1024*1024)planeScratch=img;
 const a=img.data,{table,channels}=planeColors(display);
 const use=ids.map(i=>indices.includes(i)&&frame.cfg.enabled[i]);
 const single=use.indexOf(true),grey=display.range&&indices.length;
 if(grey||single>=0&&single===use.lastIndexOf(true)){
  const out=new Uint32Array(a.buffer,a.byteOffset,count);
  if(grey){
   const lut=channels[3];
   for(let i=0;i<count;i++)out[i]=lut[Math.max(use[0]?raw[0][i]:0,use[1]?raw[1][i]:0,use[2]?raw[2][i]:0)];
  }else{
   const lut=channels[single],src=raw[single];
   for(let i=0;i<count;i++)out[i]=lut[src[i]];
  }
 }else{
  // Merge before rounding so the composite retains the original precision.
  for(let i=0,j=0;i<count;i++,j+=4){
   const bi=use[0]?table[raw[0][i]]:0,gi=use[1]?table[raw[1][i]]:0,ri=use[2]?table[raw[2][i]]:0;
   a[j]=ri+bi*.24+gi*.12;a[j+1]=gi+bi*.43+ri*.18;a[j+2]=bi+gi*.36+ri*.20;a[j+3]=255;
  }
 }
 paint.putImageData(img,x,y);
}
const work=createCanvas(512);
const splitGap=({n,h})=>clamp(4096-2*Math.max(n,h),0,4);
// Use the channels saved with this image, even after the controls change.
// Fit two channels plus Merge in a single row or column without a spare slot.
function splitColumns({n,h},count){
 if(count===4)return 2;
 return count===3&&area.clientWidth*h>=area.clientHeight*n?3:1;
}
function picture(frame,canvas,display=look,tiles=split){
 const {n,h}=frame,indices=visible(frame,display);
 if(!tiles){renderPlane(frame,indices,canvas,display);return '형광 이미지'}
 const acquired=ids.filter(i=>frame.cfg.enabled[i]);
 const panels=acquired.map(i=>[i]);
 if(panels.length>1)panels.push(indices);
 const cols=splitColumns(frame,panels.length),rows=panels.length/cols;
 const gap=splitGap(frame),w=cols*n+(cols-1)*gap,height=rows*h+(rows-1)*gap;
 if(canvas.width!==w||canvas.height!==height){canvas.width=1;canvas.height=height;canvas.width=w}
 const paint=canvas.getContext('2d');
 if(gap){
  paint.fillStyle='#1c2736';
  for(let i=1;i<cols;i++)paint.fillRect(i*(n+gap)-gap,0,gap,height);
  for(let i=1;i<rows;i++)paint.fillRect(0,i*(h+gap)-gap,w,gap);
 }
 for(const [i,channels] of panels.entries()){
  putPlane(paint,frame,channels,display,(i%cols)*(n+gap),Math.floor(i/cols)*(h+gap));
 }
 const names=acquired.map(i=>channel[i]);
 if(names.length===1)return '형광 이미지. '+names[0];
 const order=cols===2?'왼쪽 위부터 가로 순서로 ':cols===3?'왼쪽부터 ':'위부터 ';
 return '형광 이미지 분할 보기. '+order+names.join(', ')+', 표시 채널 합성';
}
function drawScreen(){
 target.setAttribute('aria-label',picture(current,target));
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
new ResizeObserver(()=>{
 // Repaint only if the viewer changed orientation for a three-panel image.
 if(split&&current&&channelCount(current.cfg)===2){
  const horizontal=splitColumns(current,3)===3;
  if(horizontal!==(target.width>current.n)){clearPoint();drawScreen()}
 }
 fit();
}).observe(area);
area.onwheel=e=>{if(e.ctrlKey)return;e.preventDefault();if(job)return;
 if(!e.shiftKey&&current.series?.stack&&!mode){browseStep(Math.sign(e.deltaY));return}
 if(!e.shiftKey&&(mode||current.temp)&&(plan.stack||plan.tiles)){wheelFocus(e);return}
 changeZoom(zoom+Math.sign(-e.deltaY)*.25)};
area.onpointerdown=e=>{if(job)return;grip=[e.clientX-panX,e.clientY-panY];area.setPointerCapture(e.pointerId)};
area.onpointerup=area.onpointercancel=()=>grip=null;
area.onpointermove=e=>{
 if(job)return;
 if(grip){panX=e.clientX-grip[0];panY=e.clientY-grip[1];fit()}
 const box=target.getBoundingClientRect(),x=(e.clientX-box.left)/box.width,y=(e.clientY-box.top)/box.height;
 if(Math.min(x,y)<0||Math.max(x,y)>=1||!current)return clearPoint();
 const {n,h}=current,gap=split?splitGap(current):0;
 const X=Math.floor(x*target.width)%(n+gap),Y=Math.floor(y*target.height)%(h+gap);
 if(X>=n||Y>=h)return clearPoint();
 $('coords').textContent='X '+X+'  Y '+Y+pointLabel(X,Y);
 $('rgb').textContent=ids.map((i)=>current.cfg.enabled[i]?['B','G','R'][i]+' '+current.raw[i][Y*n+X]:'').join('  ');
};
function clearPoint(){$('coords').textContent='';$('rgb').textContent=''}
area.onpointerleave=clearPoint;
function summarize(frame){
 if(currentView==='process')describePhoto(frame);
 const stats=frame.stats[1],on=frame.cfg.enabled;
 if(infoShowing)$('infoHeading').textContent=frame.name+' · Image Info';
 const info=[['Image',frame.n+' × '+frame.h],['Acquired',on.filter(Boolean).length+' ch'],['Visible',visible().length+' ch'],['AF488 · 255',on[1]?stats.sat.toFixed(2)+'%':'—'],['AF488 · P99.8',on[1]?stats.high:'—']];
 info.push(['대물렌즈',lensName(frame.cfg)],['XY',xyText(frame.cfg)]);
 if(infoShowing){
  const c=frame.cfg;
  info.push(['핀홀',c.pinhole.toFixed(1)+' AU'],['픽셀 체류 시간',dwellUs[c.speed]+' µs'],['평균',c.avg+'회']);
  if(!frame.timing)info.push(['촬영 방식',scanLabel(c)]);
  for(const i of ids)if(on[i])info.push([channel[i],'Laser '+c.settings[i].laser+'% · Gain '+c.settings[i].gain]);
 }
 if(frame.cfg.fault)info.push(['돌발 상황',frame.cfg.fault.key==='crush'?'압박 손상':'점검 전']);
 if(frame.timing)info.push(['모의 시간',fmtTime(frame.timing.seconds)],['촬영',scanLabel(frame.cfg)+' · '+frame.timing.passes+'회/장']);
 if(frame.series){
  const p=frame.series;
  if(p.mapped)info.push(['Tiles',p.cols+' × '+p.rows+' · '+p.overlap+'%']);
  if(p.stack)info.push(['Z-Stack',p.zs.length+' Z · '+p.interval.toFixed(2)+' µm'+(shortTail(p)?' *':'')]);
  if(!p.mapped&&p.stack)info.push(['First / Last',fmtZ(p.zs[0])+' / '+fmtZ(p.zs.at(-1))]);
 }else if(!frame.ref)info.push(['Z · '+frame.location,fmtZ(frame.cfg.z)+' µm']);
 if(infoShowing)$('info').innerHTML=info.map(([k,v])=>'<div><span>'+k+'</span><b>'+v+'</b></div>').join('');
 if(lesson&&stage===1&&look.range&&mode&&frame.cfg.enabled[1]&&!feedbackPending){
   const sat='AF488 포화 '+stats.sat.toFixed(2)+'%';
   const tip=stats.sat>.1?'밝은 부분이 뭉개져요.':stats.high<155||Math.abs(frame.cfg.z-stageFocus(frame.cfg))>2?'밝은 구조를 확인해 주세요.':'밝은 구조가 잘 보여요.';
   $('feedback').textContent=sat+' · '+tip;
 }
}
function render(){
 if(!infoShowing)drawScreen();
 graph();summarize(current);
 $('imgTitle').textContent=current.name;$('size').textContent=current.n+' × '+current.h+' · 8 bit';
 $('status').textContent=mode&&lesson&&stage===1&&look.range?'AF488 · '+(current.cfg.enabled[1]?current.stats[1].sat.toFixed(2)+'% 포화':'OFF'):mode?mode.toUpperCase():current.temp?'STOPPED':current.ref?'REFERENCE':current.series?current.series.mapped?'TILES':'Z-STACK':las?'IMAGE':'SNAP';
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
   b.append(pic);const s=document.createElement('span');s.textContent=d.name+(d.cfg.fault?.key==='crush'?' · 압박 손상':d.cfg.fault?' · 점검 전':'');
   const small=document.createElement('small');small.textContent=d.n+' × '+d.h+' · '+(d.series?.stack?d.series.zs.length+' Z':d.cfg.enabled.filter(Boolean).length+' ch');s.append(small);b.append(s);
   b.onclick=()=>openDoc(d);list.append(b);
 }
}
function stop(){
 FaultGame.pause();
 cancelPreview();mode='';refresh();render();
}
function openDoc(d){
 closeDesk();
 if(job)return;haltPlayback();
 clearNote();
 cancelPreview();mode='';infoShowing=false;previewFilter=null;current=d;look=appearance();look.index=d.cfg.enabled.findIndex(Boolean);split=false;fitAll();refresh();thumbs();render();
}
function valid(){if(!setup.enabled.some(Boolean)){feedback('촬영할 채널이 하나도 선택되지 않았어요.');return false}return true}
function cancelPreview(){
 clearTimeout(timer);cancelAnimationFrame(redrawFrame);redrawFrame=0;
}
function previewFrame(){
 cancelPreview();
 if(!mode||job||document.hidden)return;
 FaultGame.tick();
 if(!mode)return;
 const started=performance.now();
 const cfg=mode==='live'?{...setup,n:256,avg:1}:setup;
 const cadence=Math.max(125,scanTiming(cfg,1).waitMs);
 current=acquire(FaultGame.stamp({...cfg}),mode);render();
 document.querySelector('.scan').style.animationDuration=cadence+'ms';
 timer=setTimeout(previewFrame,Math.max(16,cadence-(performance.now()-started)));
}
function start(which){
 if(job||FaultGame.blocked())return;standSF=false;lamp=true;haltPlayback();
 clearNote();
 if(mode===which){stop();return}
 if(!valid())return;
 resetImageView();mode=which;fitAll();
 if(look.single&&!setup.enabled[look.index])look.index=setup.enabled.findIndex(Boolean);
 if(!visible({cfg:setup}).length)look.shown=setup.enabled.slice();
 previewFrame();refresh();thumbs();
}
async function shoot(activeOnly=false){
 if(job||!valid())return;
 const cfg=copy(setup),recipe=copy(plan);
 const captureLabel=las?(activeOnly?'Capture Image':'Start'):'Snap';
 if(las&&activeOnly&&cfg.sequential){
  const seq=chosenSeq();cfg.enabled=ids.map(i=>i===seq);
 }
 if(!FaultGame.beforeShot(cfg))return;
 FaultGame.stamp(cfg);
 const scan=beginCapture(cfg,1);
 let d;
 try{
  $('imgTitle').textContent=captureLabel;
  updateClock(scan,0,captureLabel);
  await pauseScan(scan,0);
  if(job!==scan)return;
  d=acquire(cfg);d.recipe=recipe;d.timing=scan.timing;
  await planeDeadline(scan,0,captureLabel);
  if(job!==scan)return;
 }catch(err){
  if(job!==scan)return;
  abortExperiment();console.error(err);feedback('촬영을 완료하지 못했어요. 설정을 확인하고 다시 시도하세요.');return;
 }
 job=null;setLock(false);
 d.serial=++serial;d.name='Image '+String(serial).padStart(2,'0');
 if(lesson)runSnaps++;
 resetImageView();current=d;docs.unshift(d);
 if(look.single&&!d.cfg.enabled[look.index])look.index=d.cfg.enabled.findIndex(Boolean);
 if(!visible(d).length)look.shown=d.cfg.enabled.slice();
 refresh();thumbs();render();$('docList').scrollTop=0;
 toast(d.name+' · '+d.cfg.enabled.filter(Boolean).length+'개 채널 · 모의 촬영 '+fmtTime(d.timing.seconds));
 onCaptureSaved(d);
}

'use strict';
const focusBar=document.querySelector('.focusBar'),micron=x=>Math.round(x*10)/10;
const fmtZ=x=>x==null?'—':(x>0?'+':'')+x.toFixed(Math.abs(x*10-Math.round(x*10))>.001?2:1);
const shortTail=p=>p.stack&&p.zs.length>=2&&Math.abs(Math.abs(p.zs.at(-1)-p.zs.at(-2))-p.interval)>.001;
let focusStep=.5,wheelDebt=0,wheelLast=0,focusDelay,focusRepeat;
const activeTile=()=>ScanPlan.list(plan)[plan.tiles?plan.at:0];
const localFocus=()=>{const t=activeTile();return stageFocus(setup,t,plan.tiles?1-plan.overlap/100:1)};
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
 queueCue();
 queueTileCoach();
 $('volPreset').hidden=!plan.stack||(lesson&&!tileLesson())||first>=0;
 $('volPreset').textContent=tileLesson()?'9장 설정 · 중심 ±4 µm / 1 µm 간격':'3D용 9장 설정 · 1 µm 간격';
 syncLas();
 deskRead();
 updateEstimate();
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
 line.textContent=programText(p.error)||((p.mapped?p.cols+' × '+p.rows+' tiles · ':'')+(p.stack?p.zs.length+' Z · ':'')+p.width+' × '+p.height+' px');
 line.classList.toggle('waiting',!!p.error);line.title=programText(p.error)||p.total+'장 촬영';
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
 if(job||FaultGame.blocked()||!Number.isFinite(z))return;
 infoShowing=false;setup.z=micron(clamp(z,-25,25));clearNote();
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
   clearNote();selectTile(plan.at);if(!tileLesson()||!tileGuiding)toast('직접 지정한 기준점은 유지하고 나머지 위치를 계산했어요.');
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
 for(const el of all('#lasNav,#controlPad,.settings,.docs,.top,.prompt,.dock,.bottom'))el.inert=on;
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
 queueCue();
 for(const el of all('#lasNav,#controlPad,.settings,.docs,.imageTabs,.bottom,.top,.prompt,.dock,.imageBar'))el.inert=busy;
 $('progress').hidden=!busy;
 if(busy){
  clearPoint();$('browse').hidden=$('overlayGrid').hidden=$('livePos').hidden=$('scanLabel').hidden=true;
  $('runMark').classList.add('lit');$('status').textContent='SCANNING';
  $('activity').textContent='Acquiring…';$('imgTitle').textContent='Experiment';
  $('cancelScan').focus();
 }
 document.querySelector('.scan').hidden=!busy;
}
// A single deadline per frame keeps rendering costs inside the simulated
// acquisition time. The current job owns its own interruptible wait.
function beginCapture(cfg,count){
 FaultGame.pause();standSF=false;lamp=true;deskRead();
 endDrive();stopHold();haltPlayback();clearNote();cancelPreview();
 mode='';grip=null;$('toast').hidden=true;
 const timing=scanTiming(cfg,count),now=performance.now();
 job={id:++scanToken,split,infoShowing,timing,count,started:now,yielded:now,
      sequential:cfg.sequential,channels:channel.filter((_,i)=>cfg.enabled[i])};
 split=false;infoShowing=false;syncViewTabs();$('padMask').hidden=true;setLock(true);
 document.querySelector('.scan').style.animationDuration=
  Math.max(120,timing.waitMs/count/timing.passes)+'ms';
 return job;
}
function pauseScan(scan,ms){
 return new Promise(resolve=>{
  const wake=()=>{clearTimeout(handle);scan.wake=null;scan.yielded=performance.now();resolve()};
  const handle=setTimeout(wake,ms);
  scan.wake=wake;
 });
}
function updateClock(scan,completed,label){
 const {count,timing,started,channels}=scan;
 const elapsed=performance.now()-started,unit=timing.waitMs/count;
 const partial=unit>0?clamp(elapsed/unit-completed,0,1):1;
 const pass=Math.min(timing.passes-1,Math.floor(partial*timing.passes));
 const track=channels.length===1?channels[0]:scan.sequential?
  '순차 '+(pass+1)+'/'+timing.passes+' '+channels[pass]:'동시 '+channels.length+'채널';
 $('progressName').textContent=label;
 $('progressCount').textContent=(completed+1)+' / '+count;
 $('fraction').value=(completed+partial)/count;
 $('progressTime').textContent=track+' · 경과 '+fmtTime(elapsed/1000)+' · '+
   (elapsed>timing.waitMs+80?'영상 처리 중':'남음 '+fmtTime(Math.max(0,timing.waitMs-elapsed)/1000));
}
async function planeDeadline(scan,completed,label){
 const end=scan.started+scan.timing.waitMs*(completed+1)/scan.count;
 while(job===scan){
  updateClock(scan,completed,label);
  const now=performance.now(),remaining=end-now;
  if(remaining<=0){
   if(now-scan.yielded>45)await pauseScan(scan,0);
   return;
  }
  await pauseScan(scan,Math.min(60,Math.ceil(remaining)));
 }
}
function abortExperiment(){
 if(!job)return;
 const last=job;
 job=null;scanToken++;last.wake?.();split=last.split;infoShowing=last.infoShowing;
 setLock(false);fitAll();refresh();render();thumbs();toast('촬영 중단 · 이전 화면으로 돌아왔어요.');
}
async function runExperiment(){
 if(job||!valid())return;
 if(tileLesson()&&tileGuiding){
  const step=nextTileStep();
  if(step.id!=='run'&&step.id!=='judge'){locateTileStep();return}
 }
 if(!plan.tiles&&!plan.stack)return shoot();
 const p=ScanPlan.build(plan,setup.n,setup.z);
 if(p.error){
  if(p.missing&&(!plan.stack||p.zs.length)){
    $('tilesBox').open=true;selectTile(p.tiles.findIndex(t=>!t.zs));
  }else if(plan.stack)$('stackBox').open=true;
  return feedback(p.error);
 }
 if(!FaultGame.beforeShot())return;
 const cfg=FaultGame.stamp(copy(setup)),scan=beginCapture(cfg,p.total),id=scan.id;
 const d={uid:id,capturedAt:Date.now(),series:p,cfg,platform:las?'LAS X':'ZEN Blue',timing:scan.timing,recipe:copy(plan),seed:Math.floor(Math.random()*2147483647)*2+1,n:p.width,h:p.height,k:0,max:false,grid:false};
 try{
  // Only completed, fully merged planes are committed to a display volume.
  const volume=p.stack?createStackVolume(d):null;
  const ratio=Math.min(1,980/Math.max(d.n,d.h));
  target.width=Math.round(d.n*ratio);target.height=Math.round(d.h*ratio);
  ctx.fillStyle='#04080f';ctx.fillRect(0,0,target.width,target.height);fitAll();
  $('size').textContent=d.n+' × '+d.h+' · 8 bit';
  const m=emptyPlane(d),max=m.raw;
  let completed=0,lastTime=0;
  const label=(t,k)=>(p.mapped?t.id+' · ':'')+(p.stack?'Z '+(k+1)+'/'+p.zs.length+' · ':'')+fmtZ(t.zs[k])+' µm';
  updateClock(scan,0,label(p.tiles[0],0));
  await pauseScan(scan,0);
  // Batch neighboring sections by tile; merge the overlaps before projecting.
  const perBatch=Math.max(1,Math.floor(budget/(d.n*d.h*3)));
  for(let first=0;first<p.zs.length;first+=perBatch){
   if(id!==scanToken)return;
   const batch=Array.from({length:Math.min(perBatch,p.zs.length-first)},()=>emptyPlane(d));
   for(const [i,t] of p.tiles.entries()){
    for(let a=0;a<batch.length;a++){
     if(id!==scanToken)return;
     const k=a+first,raw=tileImage(d,i,k);
     Mosaic.place(batch[a],raw,t.x,t.y);
     await planeDeadline(scan,completed,label(t,k));
     if(job!==scan)return;
     completed++;
     const now=performance.now();
     if(now-lastTime>40||a===batch.length-1){
      const n=d.cfg.n;
      renderPlane({cfg:d.cfg,n,h:n,raw},ids,work,appearance());
      const x=t.x*m.stride*ratio,y=t.y*m.stride*ratio;
      ctx.drawImage(work,x,y,n*ratio,n*ratio);
      ctx.strokeStyle='#77c5ff88';ctx.lineWidth=1;ctx.strokeRect(x+.5,y+.5,n*ratio-1,n*ratio-1);
      lastTime=now;
     }
    }
   }
   for(let a=0;a<batch.length;a++){
    const raw=batch[a].raw;
    if(p.stack)Mosaic.maxInto(max,raw);
    if(volume)packStackPlane(volume,raw,first+a);
    retain(d.uid+'_'+(first+a),raw);
    if(performance.now()-scan.yielded>45){await pauseScan(scan,0);if(job!==scan)return}
   }
  }
  if(id!==scanToken)return;
  if(p.stack)d.projection=max;
  viewLayer(d,Math.floor((p.zs.length-1)/2));
  d.serial=++serial;d.name=(p.mapped?(p.stack?'Tiles + Z ':'Tiles '):'Z-Stack ')+String(d.serial).padStart(2,'0');
  if(volume)cacheStackVolume(d,volume);
  job=null;setLock(false);docs.unshift(d);
  if(lesson)runSnaps++;
  openDoc(d);$('docList').scrollTop=0;
  toast(d.name+' · '+(p.mapped?p.tiles.length+'개 시야 연결 · ':'')+(p.stack?p.zs.length+'개 단면 · 3D 보기 가능 · ':'')+'모의 촬영 '+fmtTime(d.timing.seconds));
 }catch(err){
  if(id!==scanToken)return;
  abortExperiment();console.error(err);feedback('촬영을 완료하지 못했어요. 타일 수나 프레임 크기를 줄여 주세요.');return;
 }
 onCaptureSaved(d);
}
function pointLabel(x,y){
 const p=current.series;
 if(!p?.mapped||job)return '';
 const n=current.cfg.n;
 const col=clamp(Math.round((x-n/2)/p.step),0,p.cols-1),row=clamp(Math.round((y-n/2)/p.step),0,p.rows-1);
 const t=p.tiles[row*p.cols+col];
 return '  '+t.id+' '+(current.max?'Zc ':'Z ')+fmtZ(t.zs[current.k]!==undefined&&!current.max?t.zs[current.k]:t.z);
}
function syncViewer(){
 syncViewTabs();
 const d=current,p=d.series,hasDepth=!!p?.stack,hasTiles=!!p?.mapped;
 const ready=hasDepth&&p.zs.length>=2&&!job&&!mode;
 $('photoOpen').hidden=!!(d.temp||d.ref||job||mode);
 $('volOpen').disabled=$('volProcess').hidden=!ready;
 $('volOpen').title=ready?'3D 보기 · 회전과 분석':'두 단면 이상 촬영한 Z-Stack에서 3D를 열 수 있어요.';
 $('volHint').hidden=ready;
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
 if($('startScreen').open||$('intro').open||$('volDialog').open||$('photoDialog').open)return;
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

const focusMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
function focusPlayback(button,playing){
  button.setAttribute('aria-pressed',String(playing));
  button.title=playing?'Z축 일시정지':'Z축 재생';
}

// The comparison has its own depth. Only redraw a new slice while visible.
function compareFocus(host,slider,readout,paint){
  const button=$('startAuto').cloneNode(true);
  button.id='compareAuto';
  slider.parentNode.prepend(button);
  let playing=!focusMotion.matches,frame=0,stamp=0,angle=0,last=null;
  function update(){
    const z=Number(slider.value);
    if(z===last)return;
    last=z;
    const text=(z>0?'+':'')+z.toFixed(1)+' µm';
    readout.value=text;
    slider.setAttribute('aria-valuetext',text);
    paint();
  }
  function tick(now){
    frame=0;
    if(!$('intro').open||!host.contains(slider))return;
    if(!playing){update();return}
    if(!document.hidden&&now-stamp>=66){
      angle=(angle+Math.min(120,now-stamp)*2*Math.PI/12000)%(2*Math.PI);
      stamp=now;
      slider.value=(6*Math.sin(angle)).toFixed(1);
      update();
    }
    frame=requestAnimationFrame(tick);
  }
  function setPlaying(on){
    playing=on;
    focusPlayback(button,on);
    cancelAnimationFrame(frame);
    if(on){
      const start=Math.asin(Number(slider.value)/6);
      angle=Math.cos(angle)<0?Math.PI-start:start;
      stamp=performance.now();
    }
    frame=requestAnimationFrame(tick);
  }
  const reduce=e=>{if(e.matches)setPlaying(false)};
  focusMotion.addEventListener?.('change',reduce);
  slider.oninput=()=>setPlaying(false);
  button.onclick=()=>setPlaying(!playing);
  update();
  setPlaying(playing);
  return ()=>{
    cancelAnimationFrame(frame);
    focusMotion.removeEventListener?.('change',reduce);
  };
}

let releaseComparison=null;
function stopComparison(){
  releaseComparison?.();
  releaseComparison=null;
}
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
        <div class="opx-focus">
          <label for="compareZ">초점 Z</label>
          <span class="opx-end">−6</span>
          <input id="compareZ" type="range" min="-6" max="6" step="0.1" value="0" aria-label="두 영상의 공통 초점 Z" />
          <span class="opx-end">+6</span>
          <output for="compareZ" aria-live="off">0.0 µm</output>
        </div>
        <div class="opx-note">두 영상의 <b>초점 Z</b>가 함께 움직여요. 왼쪽 일반 형광 영상에는 여러 깊이의 빛이 겹치고, 오른쪽 <b>컨포칼(공초점)</b> 영상에는 초점이 맞는 얇은 단면이 보여요. Z 바를 움직여 같은 깊이에서 비교해 보세요.</div>
      </div>`;
    const slider=host.querySelector('.opx-focus input');
    const readout=host.querySelector('.opx-focus output');
    const n=host.clientWidth<600?256:384,count=n*n;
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
    // Cache only the widefield haze at 1 µm intervals (13 planes at most).
    // Both images still use the exact same section at the indicated depth.
    const haze=new Map();
    function background(z){
      if(haze.has(z))return haze.get(z);
      const result=Array.from({length:3},()=>new Float32Array(count));
      for(let slice=-6;slice<=6;slice+=3){
        const dist=Math.abs(z-slice);
        const mix=Math.min(1,dist/2.5);
        if(!mix)continue;
        const src=plane(slice);
        for(let c=0;c<3;c++)blurAdd(src[c],result[c],Math.round(1+dist*1.45),mix*.71);
      }
      haze.set(z,result);
      return result;
    }
    const wide=Array.from({length:3},()=>new Float32Array(count));
    function paint() {
      const z=+slider.value;
      const f=virtualSection(n,0,0,z);
      const lo=background(Math.floor(z)),hi=background(Math.ceil(z)),t=z-Math.floor(z);
      for(let c=0;c<3;c++){
        const dest=wide[c],a=lo[c],b=hi[c],sharp=f[c];
        for(let i=0;i<count;i++){
          const value=.89*sharp[i]+a[i]+(b[i]-a[i])*t;
          dest[i]=value/(1+.32*value);
        }
      }
      draw(contexts[0],wide);
      draw(contexts[1],f);
    }
    releaseComparison=compareFocus(host,slider,readout,paint);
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
 objective:['대물렌즈','Objective','이 연습실의 5×·10×·20×는 건식, 40×는 물, 63×는 오일 침지 렌즈예요. 실제로는 배율과 별개로 렌즈의 매질 표기를 확인해요.  레이저 빛을 작은 점에 모으고, 시료에서 나온 형광을 다시 모읍니다.'],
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
 stopComparison();demoStop();lessonPage=i;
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
$('intro').onclose=()=>{if(!$('intro').open){stopComparison();demoStop();$('introHost').replaceChildren()}};
$('introExit').onclick=tutorialToLab;
$('introPrev').onclick=()=>introPage(lessonPage-1);
$('introNext').onclick=()=>lessonPage<4?introPage(lessonPage+1):tutorialToLab();
$('introJump').onclick=()=>{$('intro').close();selectLesson()};
$('basics').onclick=()=>introOpen(0);

const tasks=['화면과 원본 구분','포화된 신호 찾기','채널별 촬영 결과 확인','Z-Stack · 깊이 탐색','Tile Scan · 따라 찍기'];
const finished=new Set();
const objectives=[
 '원본 세 채널은 그대로 두고, 화면에 파란 핵만 남겨 볼까요?',
 '초록 신호가 너무 밝아요. Live에서 AF488의 포화를 확인하고 줄여 보세요.',
 '세 채널을 한 장에 담고, 채널별 모습과 합친 모습을 나란히 보여 주세요.',
 'Live에서 Z −4.0부터 +4.0 µm까지, 간격 1.0 µm로 9개 단면을 찍어 볼까요?',
 '시야마다 초점 높이가 달라요. 2 × 2 타일의 중심 Z를 저장하고 타일마다 9장씩 찍어 보세요.',
 '넓은 시야까지 찍었어요. 이제 정리 버튼으로 다음 사용자를 맞을 준비를 해 볼까요?'
];
let snapStart=0;
function toggle(el,on){el.classList.toggle('on',on);el.setAttribute('aria-pressed',String(on))}
function sheet(title,html,acts=[]){
 title=programText(title);html=programText(html);
 $('dialog').scrollTop=0;
 $('dtitle').textContent=title;$('body').innerHTML=html;$('actions').replaceChildren();
 for(const [label,fn,cls] of acts){const b=document.createElement('button');b.textContent=label;b.className=cls||'';b.onclick=()=>{$('dialog').close();if(fn)fn()};$('actions').append(b)}
 if(!$('dialog').open)$('dialog').showModal();
}
$('close').onclick=()=>$('dialog').close();
$('guide').onclick=()=>las?helpLas():sheet('Confocal Lab · ZEN Blue 연습실',
 '<p>처음이라면 <strong>과제 실습 → 첫 사진 따라 찍기</strong>에서 시작하세요. 표시된 조작을 하면 <strong>다음</strong>으로 넘어갈 수 있어요.</p>'+
 '<p><strong>Locate</strong>에서 시야를 찾고 <strong>Acquisition</strong>에서 촬영해요. <strong>Processing</strong>에서는 결과를 확인하고 내보내요. 예상 시간을 누르면 계산 방법을 볼 수 있어요.</p>'+
 '<p><strong>컨트롤 패드</strong>에서 대물렌즈와 형광 조명을 선택하세요. 조이스틱을 밀어 XY를 옮기고, 오른쪽 다이얼을 돌리거나 중앙을 위아래로 밀면 Z를 조절할 수 있어요. 조동과 미동은 아래 버튼으로 전환해요. 작은 화면에서 렌즈 · 패드를 누르면 배율과 조명 버튼도 보여요.</p>'+
 '<p><strong>Surface · Spots</strong> · 3D 보기에서 Surface를 누르면 밝은 신호를 표면으로 만들어요. Spots는 DAPI 핵 후보를 찾아 세포 수를 추정해요. 밝기 기준과 예상 지름을 바꾸고 다시 세어 보세요. 점 검토에서 잘못 잡힌 점을 눌러 제외하거나 복원할 수 있어요. 이미지와 분석 채널은 따로 선택해요.</p><p><strong>Colocalization</strong> · DAPI, AF488, AF568을 함께 촬영하고 3D 보기에서 Coloc을 누르세요. 각 핵 주변의 두 색을 따로 판정해요. 이중 양성은 초록·빨강 양성 수에 각각 포함되고, 분모는 검토에서 제외한 핵을 뺀 DAPI 후보 수예요.</p><p><strong>피겨 만들기</strong> · 3D 보기에서 네 장의 사진과 전체 Z-stack 정량 그래프를 PNG나 SVG로 저장하세요. 스케일바는 가상 길이 또는 원본 픽셀 수로 표시하거나 숨길 수 있어요. Export ZIP으로 피겨·범례·정량 표를 묶어 저장해요. Figure legend에서 영문 범례를 복사할 수 있어요. 세 채널을 모두 촬영했다면 <strong>보고서 PDF</strong>를 눌러 실습자 이름과 함께 촬영 조건, 분석 결과, 그림과 범례를 저장하세요.</p>'+
 '<p><strong>3D 보기</strong> · 자유연습에서 Z-Stack을 켜고 3D용 9장 설정을 누른 뒤 Start Experiment로 촬영하세요. 가운데 영상 위의 3D 탭을 누르고 드래그해 보세요. 슬라이더로 Z 범위를 잘라 내부를 볼 수 있어요.</p>'+
 '<p><strong>자유연습 · 돌발 상황</strong>을 누르면 자동 발생을 끄거나 한 건씩 시작할 수 있어요. 증상이 나타나면 원인 찾기에서 가상 점검 영상을 비교하고 단서를 찾은 뒤 원인과 조치를 선택하세요. 이전 사진은 그대로 남아요. <strong>슬라이드 닦기 연습</strong>에서는 유리를 가볍게 쓸어 보세요. 오래 누르면 조직이 손상돼요.</p>'+
 '<p><strong>트러블슈팅</strong>에서 문제가 생긴 사진과 정상 예시를 비교해 보세요. <a href="https://www.zeiss.com/content/dam/rms/countries/united-states/service-support/the-clean-microscope-carl-zeiss.pdf/_jcr_content/renditions/original./the-clean-microscope-carl-zeiss.pdf#page=4" rel="noopener noreferrer" target="_blank">ZEISS 청소 안내</a> · <a href="https://scmsadmin.thermofisher.com/us/en/home/technical-resources/technical-reference-library/cell-analysis-support-center/cell-structure-analysis-icc-ihc-if-support/cell-structure-analysis-icc-ihc-if-support-troubleshooting.html" rel="noopener noreferrer" target="_blank">면역형광 문제 해결</a></p>'+
 '<p><strong>정리</strong>에서는 렌즈에 남은 물과 오일 제거, SF 대기 전환, 스테이지 복귀와 다음 예약에 따른 종료 판단을 연습해요. 이곳의 30분 기준과 SF 표시는 가상 연습실용이에요.</p>'+
 '<p><strong>표본 이동과 배율</strong>은 오른쪽 아래 패드에서 바꿔요. 조이스틱을 원하는 방향으로 밀어 보세요. 원점 버튼을 누르면 처음 위치로 돌아가요. 5×~63× 아래의 매질을 누르면 건식과 물·오일 침지 설명을 볼 수 있어요.</p>'+
 '<p><strong>Acquisition</strong>에서 촬영할 채널을 고릅니다. Live는 빠른 미리보기, Continuous는 반복 촬영, Snap은 한 장 촬영입니다.</p>'+
 '<p><strong>Z-Stack</strong>을 켜고 Live에서 초점을 이동하며 Set First와 Set Last로 양 끝을 저장하세요. Interval로 간격을 정해요. 마지막 간격만 짧아질 수 있어요.</p>'+
 '<p><strong>Tiles</strong>에서 타일을 선택하고 초점을 맞춘 뒤 Set Z로 저장하세요. 직접 지정한 세 곳 이상을 바탕으로 나머지 중심 Z를 평면으로 보간할 수 있어요. 일렬 배치는 두 곳이면 돼요.</p>'+
 '<p>둘 다 켜면 First/Last의 폭과 방향을 유지하고 각 중심 Z로 옮겨요. <strong>Start Experiment</strong>로 촬영하세요. Snap은 현재 시야 한 장만 찍어요. 한 번에 최대 640장, 4 × 4 시야까지 연습할 수 있어요.</p>'+
 '<p>미리보기의 휠은 초점을, 촬영 후 휠은 단면을 바꿔요. Shift + 휠은 확대입니다. <strong>Max</strong>는 채널별 최대 강도 투영, Grid는 타일별 Z를 보여줘요. Δ는 각 중심에서의 거리, Zc는 중심이에요.</p>'+
 '<p><strong>Dimensions</strong>는 보이는 채널을, <strong>Display</strong>는 보이는 밝기를 바꿉니다. Images and Documents에서 촬영한 문서를 다시 선택할 수 있어요.</p>'+
 '<p>이미지는 합성 데이터입니다. 초점·밝기·노이즈·점수 기준은 게임용 모형입니다. 새로고침하면 기록이 사라지니 사진이나 실습 보고서를 먼저 저장하세요.</p>'+
 '<p><small>ZEN Blue의 일부 기능을 재구성했습니다. 실제 메뉴는 버전과 장비에 따라 다릅니다. ZEISS의 공식 제품이 아닙니다.</small></p>'+
 '<small>화면 구성 참고 · <a target="_blank" rel="noopener noreferrer" href="https://imb.uq.edu.au/files/143204/Confocal6.pdf#page=8">UQ IMB</a> · <a target="_blank" rel="noopener noreferrer" href="https://www.biotech.cornell.edu/sites/default/files/2025-06/Zeiss_980_manual.pdf#page=16">ZEISS LSM 980/900 가이드</a> · <a target="_blank" rel="noopener noreferrer" href="https://confocal.bwh.harvard.edu/Documents/ZENFullGuide.pdf#page=49">ZEN Blue · Tiles</a></small><br><small>기초 원리 · <a href="https://microscopy.duke.edu/introduction-microscopy" target="_blank" rel="noopener noreferrer">Duke</a> · <a href="https://www.zeiss.com/microscopy/en/products/light-microscopes/confocal-microscopes.html" target="_blank" rel="noopener noreferrer">ZEISS</a> · <a href="https://micro.magnet.fsu.edu/primer/anatomy/stand.html" target="_blank" rel="noopener noreferrer">FSU</a> · <a href="https://research.uky.edu/sites/default/files/leica-sp5-user-manual.pdf#page=97" target="_blank" rel="noopener noreferrer">슬라이드 방향</a></small>',[['트러블슈팅',caseList],['촬영 설정',cameraGuide],['기초 튜토리얼',()=>introOpen(0)],['돌아가기',null,'primary']]);
// TILE STEPS START
function ninePlanes(p){
 return p.stack&&p.zs.length===9&&p.interval===1&&Math.abs(Math.abs(p.zs[0]-p.zs.at(-1))-8)<.0001;
}
function tileInFocus(t,cfg,scale){
 return Number.isFinite(t.z)&&Math.abs(t.z-stageFocus(cfg,t,scale))<=1.5;
}
function nextTileStep(){
 const step=(phase,id,msg,index)=>({phase,id,msg,index});
 const doc=current?.series;
 if(current?.serial>snapStart&&doc?.mapped&&doc.cols===2&&doc.rows===2&&ninePlanes(doc)&&
    doc.tiles.filter(t=>t.kind==='manual').length>=3&&doc.tiles.every(t=>tileInFocus(t,current.cfg,doc.scale))){
   return step(5,'judge','넓은 단면 9장이 완성됐어요. 확인을 눌러 결과를 살펴보세요.');
 }
 if(!plan.tiles)return step(1,'tileOn','여러 시야를 이어 넓게 찍어요. 노란 테두리의 '+(las?'Tile Scan':'Tiles')+'를 켜세요.');
 if(plan.cols!==2)return step(2,'cols','X는 가로 시야 수예요. X를 2로 바꾸세요.');
 if(plan.rows!==2)return step(2,'rows','Y는 세로 시야 수예요. Y를 2로 바꿔 네 구역을 만들어요.');
 if(!setup.enabled.some(Boolean))return step(3,'ch0','Channels에서 촬영할 채널을 하나 이상 켜세요.');
 const p=ScanPlan.build(plan,setup.n,setup.z),here=p.tiles[plan.at];
 const ok=t=>tileInFocus(t,setup,p.scale);
 const manual=p.tiles.filter(t=>ok(t)&&t.kind==='manual');
 const needs=t=>!ok(t)||(manual.length<3&&t.kind!=='manual');
 const next=p.tiles.findIndex(needs);
 if(next!==-1){
  if(!mode)return step(3,'live','각 시야의 초점을 확인하려면 Live를 켜세요.');
  if(!needs(here)){
   if(manual.length===3&&!['manual','fit'].includes(p.tiles[next].kind))return step(3,'interpolate','세 곳을 저장했어요. 초점면 보간을 눌러 '+p.tiles[next].id+'의 Z를 계산하거나 직접 맞춰 보세요.');
   const t=p.tiles[next];
   return step(3,'tileGrid',t.kind?t.id+'의 중심 Z를 다시 확인해요. 격자에서 '+t.id+'를 누르세요.':here.id+' 저장 완료! 격자에서 '+t.id+'를 눌러 시야를 옮기세요.',next);
  }
  if(Math.abs(setup.z-stageFocus(setup,here,p.scale))>1.5)
   return step(3,'autoFocus',here.id+'의 초점을 맞춰요. '+(las?'Autofocus':'Find Focus')+'를 누르거나 Z를 직접 조절하세요.');
  return step(3,'markTile',here.id+'의 초점이 맞았어요. Set Z를 눌러 이 시야의 중심 높이를 저장하세요.');
 }
 if(!plan.stack)return step(4,las?'lasMode':'zOn','네 시야의 중심을 저장했어요. 깊이도 찍도록 '+(las?'Scan Mode에서 XYZ를 선택하세요.':'Z-Stack을 켜세요.'));
 if(!ninePlanes(p))return step(4,'volPreset','9장 설정을 눌러 각 중심에서 위아래 4 µm를 1 µm 간격으로 담아요.');
 // A saved center can be out of range after a large stage move.
 if(p.error)return step(4,'tileGrid',p.error,Math.max(0,p.tiles.findIndex(t=>t.zs?.some(z=>Math.abs(z)>25))));
 return step(5,'run','4개 시야 × 9장 = 총 36장. '+(las?'Start':'Start Experiment')+'를 눌러 촬영하세요.');
}
// TILE STEPS END

// Guide the real controls. Progress follows the current scan plan, so users
// can work out of order, correct a saved point or return after cancelling.
let tileGuiding=true,tileFrame=0,tileMarked=null;
const tileLesson=()=>lesson&&stage===4&&first<0;
function clearTileCoach(){
 cancelAnimationFrame(tileFrame);tileFrame=0;
 tileMarked?.classList.remove('tileTarget');tileMarked=null;
 document.querySelector('.prompt').classList.remove('tileTutor','tileDone');
}
function queueTileCoach(){
 if(tileLesson()&&tileGuiding&&!tileFrame)tileFrame=requestAnimationFrame(()=>{
  tileFrame=0;
  if(tileLesson()&&tileGuiding&&!job)updateTileCoach();
 });
}
function updateTileCoach(reveal=false){
 queueCue();
 const step=nextTileStep(),done=step.id==='judge';
 const banner=document.querySelector('.prompt');
 banner.classList.add('tileTutor');banner.classList.toggle('tileDone',done);
 const title=['시작','영역','초점','깊이','촬영'][step.phase-1];
 $('taskNum').textContent='Tile Scan · '+step.phase+'/5 '+title;
 if($('goal').textContent!==step.msg)$('goal').textContent=step.msg;
 $('judge').textContent=done?'확인':'위치 보기';
 if(reveal&&!done){
  if($('workspace').classList.contains('expanded'))expandImage();
  setPanel('acq');page('acq');
 }
 const el=step.id==='tileGrid'?$('tileGrid').children[step.index]:$(step.id);
 const ring=el.closest('.track,label')||el;
 const changed=tileMarked!==ring;
 if(changed){
  tileMarked?.classList.remove('tileTarget');tileMarked=ring;
  ring.classList.add('tileTarget');
 }
 if((!changed&&!reveal)||done)return;
 const details=ring.closest('details');
 if(details)details.open=true;
 const scroller=ring.closest('.scroll');
 if(!scroller||!scroller.clientHeight)return;
 // Scroll the settings pane only. In the LAS X layout Start is outside it.
 const r=ring.getBoundingClientRect(),bounds=scroller.getBoundingClientRect();
 if(reveal||r.top<bounds.top+7||r.bottom>bounds.bottom-7){
  scroller.scrollTop+=r.top-bounds.top-(bounds.height-r.height)/2;
 }
}
function locateTileStep(){
 if(job||!tileLesson())return;
 tileGuiding=true;
 updateTileCoach(true);
}
function tileHelp(){
 const guide=tileLesson(),tiles=las?'Tile Scan':'Tiles',depth=las?'Scan Mode → XYZ':'Z-Stack';
 const actions=[['대각선 띠 예시',()=>showCase(casesLab.findIndex(c=>c.key==='tilt'),true)]];
 if(guide&&tileGuiding)actions.push(['안내 끄기',()=>{tileGuiding=false;clearTileCoach();taskUI()}]);
 if(guide)actions.push([tileGuiding?'위치 보기':'안내 켜기',locateTileStep,'primary']);
 else actions.push(['돌아가기',null,'primary']);
 sheet('Tile Scan · 타일 스캔 찍는 법',
  '<div class="tileHow"><p>한 화면에 다 담기지 않는 영역을 여러 시야로 나눠 찍고, 겹치는 부분을 맞춰 한 장으로 이어요.</p>'+
  '<ol><li><strong>'+(las?'Acquire':'Acquisition')+' → '+tiles+'</strong>를 켜세요. X는 가로, Y는 세로 시야 수예요. 2 × 2는 네 곳이에요. Overlap 10%면 이웃 사진이 가장자리에서 10%씩 겹쳐요.</li>'+
  '<li><strong>Live</strong>에서 A1을 선택하고 <strong>Find Focus</strong>로 초점을 맞춰요. <strong>Set Z</strong>를 눌러 이 위치의 중심 높이를 저장하세요.</li>'+
  '<li><strong>A2 → B1 → B2</strong>에서도 반복해요. 세 곳을 직접 저장하면 <strong>초점면 보간</strong>으로 마지막 높이를 계산할 수도 있어요.</li>'+
  '<li>한 높이씩만 찍으려면 바로 <strong>Start Experiment</strong>를 누르세요. 05 과제는 깊이도 담으니 <strong>'+depth+'</strong>를 켜고 <strong>9장 설정</strong> 후 촬영하세요. 네 곳에서 9장씩 총 36장을 찍어요.</li></ol>'+
  '<p class="tileTip"><strong>한 시야에서 대각선 띠만 선명한가요?</strong><br>Set Z는 타일마다 높이 하나를 저장해요. 한 시야 안에서 초점이 기울어 보이면 촬영을 멈추고 슬라이드가 평평하게 놓였는지 먼저 확인하세요.</p></div>',actions);
}
$('tileHelp').onclick=tileHelp;

function taskUI(){
 cueBar.classList.remove("stepReady");queueCue(true);
 clearTileCoach();
 $('hint').textContent=tileLesson()?'찍는 법':'힌트';
 queueTileCoach();
 $('volPreset').hidden=!plan.stack||(lesson&&!tileLesson())||first>=0;
 $('volPreset').textContent=tileLesson()?'9장 설정 · 중심 ±4 µm / 1 µm 간격':'3D용 9장 설정 · 1 µm 간격';
 toggle($('lesson'),lesson);toggle($('free'),!lesson);
 $('summary').hidden=$('replay').hidden=!lesson;
 $('taskNum').textContent=!lesson?'자유 연습':stage===5?(finished.size===5?(tidyDone?'실습 완료':'촬영 완료'):'과제 '+finished.size+' / 5 완료'):('0'+(stage+1)+' / 05   ·   '+tasks[stage]);
 $('goal').textContent=!lesson?'원하는 설정으로 촬영하고 문서 목록에서 결과를 비교해 보세요.':objectives[stage];
 $('hint').hidden=!lesson||stage===5;$('judge').hidden=!lesson;$('judge').textContent=stage===5?'결과':'확인';
 $('summary').innerHTML=tasks.map((t,i)=>'<li class="'+(i===stage&&lesson?'current':finished.has(i)?'done':'')+'"><span>'+(finished.has(i)?'✓':i+1)+'</span>'+t+'</li>').join('');
}
function setPanel(p){
 closeDesk();
 $('workspace').dataset.panel=p;all('.dock button[data-panel]').forEach(b=>toggle(b,b.dataset.panel===p));
}
function page(p){if(currentView!==p)document.querySelector('.scroll').scrollTop=0;currentView=p;if(p==='process')describePhoto(current);syncLas();all('[data-page]').forEach(b=>{toggle(b,b.dataset.page===p);$(b.dataset.page).hidden=b.dataset.page!==p})}
function goStep(i,reset=false){
 if(reset)stepHints=true;
 if(job)return;FaultGame.leave();endFirst();haltPlayback();clearTimeout(timer);cancelAnimationFrame(redrawFrame);mode='';
 if(reset){hints=mistakes=runSnaps=0;tidyDone=false;finished.clear()}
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
   snapStart=serial;look=appearance();split=infoShowing=false;previewFilter=null;stop();$('feedback').textContent='세 채널을 한눈에 비교할 수 있는 보기를 찾아보세요.';
 }else if(i===3||i===4){
   snapStart=serial;setup=defaults();look=appearance();split=false;
   if(i===3){plan.stack=true;plan.rows=plan.cols=2}
   else{tileGuiding=true;setup.z=-3}
   $('stackBox').open=i===3;$('tilesBox').open=true;
   $('param').open=$('tracks').open=false;
   start('live');
   $('feedback').textContent=i===3?'시야에서 휠을 굴려 초점을 옮겨 보세요. 두 끝을 정하면 '+(las?'Start':'Start Experiment')+'로 촬영해요.':'노란 테두리를 따라가세요. 버튼을 놓치면 위치 보기, 한 시야에 대각선 띠만 보이면 찍는 법을 누르세요.';
 }
 taskUI();refresh();
}
// One instruction per operation. Read the same state as grade(), including
// completed work and corrections. Navigation never performs the task.
function lessonCue(){
 const cue=(el,msg)=>({el:typeof el==='string'?$(el):el,msg:programText(msg)});
 const complete=msg=>cue('judge',msg+' 확인을 눌러 주세요.');
 const vis=visible(),fresh=current.serial>snapStart;
 const colors=all('#colorList button');
 if(stage===0&&!current.ref)
  return cue(all('.doc').find(el=>el.textContent.includes('Reference')),'문서 목록에서 세 채널이 담긴 Reference를 열어요.');
 if(stage<3&&!setup.enabled.every(Boolean)){
  const i=setup.enabled.indexOf(false);
  return cue('ch'+i,channel[i]+' 촬영 체크를 다시 켜세요. 화면에 보일 색은 따로 골라요.');
 }
 if(stage===0){
  if(split||infoShowing||previewFilter)return cue('twoD','Preview를 눌러 원본 사진으로 돌아와요.');
  if(look.range)return cue('range','Range Indicator를 꺼서 실제 표시 색을 확인해요.');
  if(vis.length===1&&vis[0]===0)return complete('원본은 세 채널, 화면에는 파란 핵만 남았어요.');
  if(!look.single)return cue('single','Single Channel을 켜요. 원본은 그대로 두고 한 색만 볼 수 있어요.');
  return cue(colors[0],'DAPI를 눌러 파란 핵만 남겨 보세요.');
 }
 if(stage===1){
  if(mode!=='live')return cue('live','Live를 눌러 현재 설정에서 신호가 얼마나 밝은지 살펴봐요.');
  if(infoShowing||previewFilter)return cue('twoD','Preview에서 초록 신호의 밝기를 확인해요.');
  if(!look.single)return cue('single','Single Channel을 켜면 한 채널의 밝기만 확인할 수 있어요.');
  if(look.index!==1)return cue(colors[1],'AF488을 눌러 초록 신호만 표시해요.');
  if(!look.range)return cue('range','Range Indicator를 켜세요. 빨간 부분은 너무 밝아 세부가 사라진 곳이에요.');
  if(selected!==1)return cue('editChannel1','AF488 이름을 눌러 초록 채널의 검출 설정을 열어요.');
  if(Math.abs(setup.z-localFocus())>2)return cue('autoFocus','Find Focus로 초점을 먼저 맞춰요.');
  const s=current.stats[1];
  if(s.sat>.1)return cue('gain','빨간 포화 표시가 거의 사라질 때까지 '+(las?'Gain':'Master Gain')+'을 낮춰요.');
  if(s.high<155)return cue('gain','신호가 너무 약해요. 밝은 구조가 보이도록 Gain을 조금 올려요.');
  return complete('밝은 구조가 남고 포화가 줄었어요.');
 }
 if(stage===2){
  if(plan.stack)return cue(las?'lasMode':'zOn',las?'Scan Mode를 XY로 바꿔 한 단면만 촬영해요.':'한 단면을 찍도록 Z-Stack을 꺼 주세요.');
  if(plan.tiles)return cue('tileOn','타일 촬영을 끄고 한 시야만 담아요.');
  if(Math.abs(setup.z-localFocus())>2)return cue('autoFocus','Find Focus로 초점을 맞춰요.');
  const bad=fresh&&(current.stats[1].sat>.1||current.stats[1].high<155||Math.abs(current.cfg.z-stageFocus(current.cfg))>2);
  if(bad&&setup.settings[1].gain!==50){
   if(selected!==1)return cue('editChannel1','AF488을 선택해 초록 채널의 밝기를 조절해요.');
   return cue('gain','이 표본에서는 Gain을 50으로 되돌린 뒤 다시 찍어 볼게요.');
  }
  if(!fresh||bad||current.series||!current.cfg.enabled.every(Boolean))
   return las?cue('run','Start를 눌러 세 채널을 한 문서에 기록해요.'):cue('snap','Snap을 눌러 지금 시야의 세 채널을 한 문서에 담아요.');
  if(look.single)return cue('single','Single Channel을 꺼서 세 색을 함께 봐요.');
  if(look.range)return cue('range','원래 색으로 비교하도록 Range Indicator를 끄세요.');
  if(vis.length!==3){
   const i=look.shown.indexOf(false);return cue(colors[i],channel[i]+'을 다시 표시해 세 색을 모아요.');
  }
  if(!split||infoShowing)return cue('split','Split을 눌러 채널별 사진과 합친 사진을 비교해요.');
  return complete('세 채널과 Merge를 한눈에 볼 수 있어요.');
 }
 const p=current.series;
 if(fresh&&p&&!p.mapped&&ninePlanes(p)&&Math.abs(p.zs[0])===4)return complete('시작과 끝을 포함해 아홉 단면을 담았어요.');
 if(plan.tiles)return cue('tileOn','이번에는 한 위치에서 높이만 바꿔요. 타일 촬영을 꺼 주세요.');
 if(!plan.stack)return cue(las?'lasMode':'zOn',las?'Scan Mode에서 XYZ를 선택해요.':'Z-Stack을 켜서 여러 높이를 촬영해요.');
 if(!setup.enabled.some(Boolean))return cue('ch0','DAPI를 체크해 촬영할 채널을 켜요.');
 if(!mode)return cue('live','Live로 높이마다 선명한 곳이 어떻게 달라지는지 확인해요.');
 if(Math.abs(plan.first)!==4)
  return Math.abs(setup.z)===4?cue('setFirst','Set First를 눌러 지금 높이를 시작점으로 저장하세요.'):cue('zNumber','Z에 −4를 입력해 첫 단면의 높이를 정해요.');
 if(plan.last!==-plan.first)
  return setup.z===-plan.first?cue('setLast','Set Last를 눌러 반대쪽 끝을 저장하세요.'):cue('zNumber','이번에는 Z에 '+(-plan.first)+'를 입력해 반대쪽 끝으로 이동해요.');
 if(plan.interval!==1)return cue('interval','Interval을 1 µm로 설정해요. 양 끝을 포함해 총 9장이에요.');
 return cue('run','Start Experiment를 눌러 1 µm 간격으로 아홉 단면을 촬영해요.');
}

function revealCue(el){
 if(!el||el===$('judge'))return;
 if($('workspace').classList.contains('expanded'))expandImage();
 if(el.closest('.settings')){
  if($('workspace').dataset.panel!=='acq'||$('workspace').classList.contains('padLarge'))setPanel('acq');
  if(currentView!=='acq')page('acq');
 }else if(el.closest('.bottom'))setPanel('view');
 else if(el.closest('.docs'))setPanel('docs');
 const group=el.closest('details');if(group)group.open=true;
}
function scrollCue(el){
 const scroller=el.closest('.scroll,.bottom,#controlPad,.docList');
 if(!scroller||!el.getClientRects().length)return;
 const r=el.getBoundingClientRect(),s=scroller.getBoundingClientRect();
 const inset=scroller.id==='controlPad'&&$('workspace').classList.contains('padLarge')?
  scroller.querySelector('.deskTop').offsetHeight:0;
 if(r.top<s.top+inset+6||r.bottom>s.bottom-6)
  scroller.scrollTop+=r.top-s.top-inset-(s.height-inset-r.height)/2;
}
function locateHint(){
 if(first>=0)return showLocation();
 if(tileLesson())return locateTileStep();
 if(!lesson||stage>3)return;
 stepHints=true;queueCue(true);
}

// Place the live instruction next to the highlighted control, keeping the
// image, target and fixed toolbar clear. Narrow layouts use the top rail.
let stepHints=true,cueFrame=0,cueTarget=null,cueReveal=false;
const cueBar=document.querySelector('.prompt'),cueText=$('goal'),cueSwitch=$('stepSwitch');
function queueCue(reveal=false){
 cueReveal=cueReveal||reveal===true;
 if(!cueFrame)cueFrame=requestAnimationFrame(()=>{
  cueFrame=0;const force=cueReveal;cueReveal=false;
  updateCue(force);
 });
}
function clearCue(){
 if(cueTarget){
  cueTarget.classList.remove('cueTarget');
  if(cueTarget.getAttribute('aria-describedby')==='goal')cueTarget.removeAttribute('aria-describedby');
  cueTarget=null;
 }
 cueText.removeAttribute('data-point');
}
function updateCue(force){
 const practice=first>=0||lesson&&stage<5,enabled=tileLesson()?tileGuiding:stepHints;
 cueSwitch.hidden=!practice;
 cueBar.classList.toggle('walkthrough',practice);
 cueBar.classList.toggle('solo',practice&&!enabled);
 if(practice){
  cueSwitch.textContent=enabled?'안내 끄기':'안내 켜기';
  cueSwitch.setAttribute('aria-pressed',String(enabled));
 }
 if(!practice||!enabled||job||home.open||$('workspace').classList.contains('expanded')){
  clearCue();return;
 }
 let el;
 if(first>=0){
  if(!cueBar.classList.contains('guideReady')){
   el=document.querySelector('.firstTarget');
   // Rotating a tablet can collapse the lens panel into the small XY pad.
   if(force&&el?.closest('#controlPad')&&!el.getClientRects().length)expandDesk();
  }
 }else if(tileLesson()){
  el=tileMarked;
 }else{
  const cue=lessonCue();
  el=cue.el;
  if(cueText.textContent!==cue.msg)cueText.textContent=cue.msg;
  cueBar.classList.toggle('stepReady',el===$('judge'));
  $('judge').textContent=el===$('judge')?'확인':'위치 보기';
  if(force||!(cueTarget===el||cueTarget?.contains(el)))revealCue(el);
 }
 if(!el||el===$('judge')){clearCue();return}
 // The colored channel name and its capture checkbox do different things.
 if(el.matches('input[type=checkbox]'))el=el.closest('label')||el;
 else if(el.classList.contains('track'))el=el.querySelector('.trackCheck')||el;
 const change=el!==cueTarget;
 if(change){
  clearCue();cueTarget=el;
  el.classList.add('cueTarget');
  if(!el.hasAttribute('aria-describedby'))el.setAttribute('aria-describedby','goal');
 }
 if(change||force)scrollCue(el);
 positionCue(el);
}
function positionCue(el){
 const dock=()=>cueText.removeAttribute('data-point');
 if(innerWidth<744||innerHeight<510||!el.getClientRects().length)return dock();
 const room=$('workspace').getBoundingClientRect(),r=el.getBoundingClientRect();
 const box=el.closest('.scroll,.bottom,#controlPad,.docList')?.getBoundingClientRect();
 if(box&&(r.top<box.top-1||r.bottom>box.bottom+1))return dock();
 if(r.top<room.top-1||r.bottom>room.bottom+1)return dock();
 const panel=el.closest('.settings,.bottom,#controlPad,.docs')?.getBoundingClientRect();
 const left=Math.max(12,(panel?.left??0)+10),right=Math.min(innerWidth-12,(panel?.right??innerWidth)-10);
 const w=Math.min(410,right-left);
 if(w<240)return dock();
 const center=(r.left+r.right)/2,x=Math.max(left,Math.min(center-w/2,right-w));
 cueText.style.setProperty('--tip-w',w+'px');
 cueText.style.setProperty('--tip-x',x+'px');
 cueText.style.setProperty('--arrow-x',Math.min(w-22,Math.max(22,center-x))+'px');
 cueText.dataset.point='above';
 const h=cueText.offsetHeight,view=$('area').getBoundingClientRect();
 const anchor=el.getBoundingClientRect(),bounds=$('workspace').getBoundingClientRect();
 for(const [dir,y] of [['above',anchor.top-h-18],['below',anchor.bottom+18]]){
  if(y<bounds.top+5||y+h>bounds.bottom-5)continue;
  if(x<view.right&&x+w>view.left&&y<view.bottom&&y+h>view.top)continue;
  cueText.style.setProperty('--tip-y',Math.round(y)+'px');
  cueText.dataset.point=dir;return;
 }
 dock();
}
cueSwitch.onclick=()=>{
 if(tileLesson()){
  tileGuiding=!tileGuiding;
  if(tileGuiding)locateTileStep();else taskUI();
 }else{
  stepHints=!stepHints;
  if(first>=0){if(stepHints)showLocation();else all('.firstTarget').forEach(el=>el.classList.remove('firstTarget'))}
  else if(!stepHints)taskUI();
 }
 queueCue(true);
};
document.addEventListener('scroll',()=>{if(cueTarget)queueCue()},true);
window.addEventListener('resize',()=>queueCue(true));
document.addEventListener('close',()=>queueCue(true),true);
for(const type of ['click','change','input','toggle'])document.addEventListener(type,()=>{
 if(first>=0||lesson&&stage<5)queueCue();
},true);

function viewHint(){
 if(first>=0)return explainFirst();
 if(tileLesson()){hints++;return tileHelp()}
 hints++;
 const hs=[
  ['Dimensions','이미지 아래에서 <strong>Single Channel</strong>을 켜고 <strong>DAPI</strong>를 누르세요. AF488과 AF568만 화면에서 꺼도 돼요. 왼쪽 Channels의 체크는 유지하세요.'],
  ['Live와 Range Indicator','<strong>Acquisition → Live</strong>를 누르고, Dimensions에서 <strong>Single Channel → AF488</strong>과 <strong>Range Indicator</strong>를 켜세요. 왼쪽 Channels에서 AF488 행을 선택해 Master Gain을 낮춰 보세요. 빨간 표시가 거의 사라져도 밝은 구조는 남아야 해요.'],
  ['Snap과 Split','세 채널을 켜고 <strong>Snap</strong>으로 촬영한 다음 이미지 위의 <strong>Split</strong>을 누르세요. Single Channel과 Range Indicator를 끄고 세 채널을 모두 표시하세요.'],
  ['Z-Stack · First / Last','<strong>Z</strong>에 −4.0을 입력하거나 휠로 맞추고 <strong>Set First</strong>를 누르세요. +4.0에서 <strong>Set Last</strong>를 누르고 Interval을 1.0 µm로 맞춘 후 <strong>Start Experiment</strong>를 누르세요. 두 끝의 순서는 바뀌어도 돼요.'],
 ];
 if(las&&stage===2)hs[stage]=['Start와 Split','세 채널을 켜고 Z-Stack과 타일은 끈 뒤 Start를 누르세요. 촬영 후 Split을 누르고 세 채널을 모두 표시하세요.'];
 sheet(hs[stage][0],'<p>'+hs[stage][1]+'</p>',[['직접 찾기'],['위치 보기',locateHint,'primary']]);
}
function wrong(msg){mistakes++;feedback(msg)}
let showPracticeFigure;
function reportAction(){
 const d=current;
 return !job&&!mode&&d?.series?.stack&&d.series.zs.length>=2&&d.cfg.enabled.every(Boolean)?
  [['피겨 · 보고서',showPracticeFigure]]:[];
}
function result(){
 sheet('실습 기록','<p><strong>촬영 과제 '+finished.size+' / 5 완료</strong> · 정리 '+(tidyDone?'완료':'미완료')+'</p><p>촬영 '+runSnaps+'회 · 힌트 '+hints+'회 · 재확인 '+mistakes+'회</p><p>'+(tidyDone?'“렌즈부터 다음 예약까지 꼼꼼하게 확인했네요.”':'“촬영을 마치면 다음 사람을 위해 장비도 정리해 주세요.”')+'</p><small>김경리 교수 · Confocal Lab</small><div class="reviewRow">'+gameReview+'</div>',
 [...reportAction(),['과제 선택',selectLesson],["다시 연습",()=>{enterLab();goStep(0,true)}],tidyDone?['자유 연습',free,'primary']:['촬영 후 정리',cleanup,'primary']]);
}
function selectLesson(){
 const html='<button id="firstPhoto" class="firstCard"><i data-i="camera">'+icon('camera')+'</i><span><b>'+(firstComplete?'첫 사진 다시 찍기':'첫 사진 따라 찍기')+'</b><small>초점 · 배율 · 물과 오일 · 채널 선택부터 촬영까지</small></span><strong>›</strong></button><div class="lessonCaption">과제 선택</div><div class="taskList">'+tasks.map((t,i)=>'<button data-task="'+i+'"><span>'+(finished.has(i)?'✓':'0'+(i+1))+'</span>'+t+'<b>›</b></button>').join('')+'<button id="wrapLesson"><span>'+(tidyDone?'✓':'끝')+'</span>촬영 후 정리<b>›</b></button></div>';
 sheet('촬영 실습',html,[['트러블슈팅',caseList],['기초 튜토리얼',()=>introOpen(0)],['자유 연습',free,'primary']]);
 $('wrapLesson').onclick=cleanup;
 $('firstPhoto').onclick=()=>{$('dialog').close();startFirst()};
 all('[data-task]').forEach(b=>b.onclick=()=>{$('dialog').close();enterLab();goStep(+b.dataset.task)});
}
function grade(){
 if(first>=0)return advanceFirst();
 if(tileLesson()&&tileGuiding&&nextTileStep().id!=='judge')return locateTileStep();
 const vis=visible();
 if(lesson&&stage<4&&stepHints&&lessonCue().el!==$('judge'))return locateHint();
 if(stage===0){
   if(!current.ref)return wrong('Images and Documents에서 Reference를 다시 열어 보세요.');
   if(!setup.enabled.every(Boolean))return wrong('위쪽 채널 체크를 풀면 다음 촬영에서 채널이 빠져요. Track을 모두 켜고 표시만 바꿔 보세요.');
   if(split||infoShowing||look.range||vis.length!==1||vis[0]!==0)return wrong('Preview에서 DAPI만 파랗게 보이도록 만들어요. 원본은 그대로예요.');
   finished.add(0);taskUI();sheet('01 · 화면과 원본 구분','<p>맞아요. <strong>화면에는 1개, 원본에는 3개</strong>가 있어요. 나머지 두 색도 언제든 다시 볼 수 있어요.</p>',[['다음 과제',()=>goStep(1),'primary']]);
 }else if(stage===1){
   if(mode!=='live')return wrong('Live를 눌러 현재 촬영 조건을 확인하세요.');
   if(!current.cfg.enabled[1])return wrong('AF488 채널이 꺼져 있어요. 다시 포함해야 해요.');
   if(!look.range||vis.length!==1||vis[0]!==1)return wrong('AF488만 골라 Range Indicator로 원본의 포화를 확인하세요.');
   const s=current.stats[1];
   if(s.sat>.1)return wrong('AF488의 '+s.sat.toFixed(2)+'%가 포화됐어요. Display 밝기를 낮춰도 원본의 포화는 남아요.');
   if(s.high<155||Math.abs(setup.z-localFocus())>2)return wrong('신호가 너무 어둡거나 초점이 벗어났어요. 밝은 구조가 보이게 조절하세요.');
   if(!setup.enabled.every(Boolean))return wrong('다음 과제에 쓸 다른 두 채널도 다시 켜 주세요.');
   finished.add(1);taskUI();sheet('02 · 포화된 신호 찾기','<p>AF488의 포화 픽셀은 <strong>'+s.sat.toFixed(2)+'%</strong>예요. 원본을 확인했으니 이제 미리보기를 멈추고 촬영해 볼까요?</p><small>이 판정 기준은 가상 시야에만 적용돼요.</small>',[['다음 과제',()=>goStep(2),'primary']]);
 }else if(stage===2){
   if(!(current.serial>snapStart))return wrong('이번 과제에서 새로 촬영한 문서를 선택하세요. Live 화면은 미리보기예요.');
   if(!current.cfg.enabled.every(Boolean))return wrong('이 이미지에는 빠진 채널이 있어요. 세 채널을 켜고 다시 촬영하세요.');
   if(current.stats[1].sat>.1||current.stats[1].high<155||Math.abs(current.cfg.z-stageFocus(current.cfg))>2)return wrong('촬영한 AF488이 너무 밝거나 어두워요. 조건을 다시 확인하고 새로 찍어 주세요.');
   if(!split||infoShowing||look.range||vis.length!==3)return wrong('모든 색이 켜진 합성 영상과 각 채널을 Split에서 함께 보여 주세요.');
   if(current.series)return wrong('이 과제에서는 Snap으로 단일 시야를 촬영하세요.');
   finished.add(2);taskUI();
   sheet('03 · 채널별 촬영 결과 확인','<p>세 채널을 한눈에 확인했어요. 이번엔 깊이를 바꿔 여러 단면을 모아 볼까요?</p>',[['다음 과제',()=>goStep(3),'primary']]);
 }else if(stage===3||stage===4){
   const p=current.series;
   if(!p||!(current.serial>snapStart)||!p.stack)return wrong('이번 과제에서 Z-Stack을 켠 뒤 Start Experiment로 촬영한 문서를 선택하세요.');
   if(!ninePlanes(p))return wrong('폭 8.0 µm, 간격 1.0 µm로 양 끝을 포함해 9개 단면을 담아 보세요.');
   if(stage===3){
    if(p.mapped||Math.abs(p.zs[0])!==4)return wrong('Tiles를 끄고 −4.0과 +4.0 µm를 양 끝에 지정해 보세요.');
    finished.add(3);taskUI();
    return sheet('04 · Z-Stack','<p>두 끝을 모두 포함하면 8개 간격에 <strong>9개 단면</strong>이 생겨요. 촬영한 문서의 단면을 넘기거나 Max로 합쳐 볼 수 있어요.</p>',[['결과 둘러보기'],...reportAction(),['다음 과제',()=>goStep(4),'primary']]);
   }
   if(!p.mapped||p.rows!==2||p.cols!==2)return wrong('Tiles에서 X와 Y를 각각 2로 설정한 뒤 4개 시야를 이어 보세요.');
   const bad=p.tiles.find(t=>!tileInFocus(t,current.cfg,p.scale));
   if(bad)return wrong(bad.id+'의 중심을 다시 찾아보세요. 시야 선택 → Find Focus → Set Z로 조정할 수 있어요.');
   if(p.tiles.filter(t=>t.kind==='manual').length<3)return wrong('서로 다른 세 곳 이상은 직접 중심을 맞추고 Set Z로 저장해 보세요.');
   finished.add(4);stage=5;taskUI();$('feedback').textContent='촬영 완료 · Export에서 채널과 스케일바를 골라 저장해요.';
   sheet('05 · Tile Scan 완료','<p>시야 4곳에서 9장씩, 총 36장을 찍었어요. 각 시야의 중심에서 같은 상대 높이(ΔZ)에 있는 사진끼리 이어 <strong>넓은 단면 9장</strong>을 만들었어요.</p><p>Grid로 타일 경계를 확인하고 3D로 돌려 보세요.</p><p><strong>마지막은 장비 정리예요.</strong> 렌즈를 닦고 다음 예약에 맞춰 전원 상태를 결정해 보세요.</p>',[['결과 둘러보기'],...reportAction(),['촬영 후 정리',cleanup,'primary']]);
 }else result();
}
function benchStage(mounted,colors=[]){
 const id=mounted?'slideIn':'slideOut';
 const pins=colors.filter(c=>/^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(c)).slice(0,3);
 const screw=(x,y,r=6)=>`<g transform="translate(${x} ${y}) scale(${r/6})">
  <circle cy=".6" r="7" fill="#0a1220" stroke="#576579"/>
  <circle r="5.5" fill="url(#${id}Steel)"/>
  <path d="M-3 0l1.5-2.6h3L3 0 1.5 2.6h-3Z" fill="#243243"/>
 </g>`;
 const glass=`<rect x="89" y="31" width="282" height="94" rx="2" fill="url(#${id}Glass)" stroke="#b9dfec" stroke-width="1.4"/>
 <path d="M91 122H369M368 33V122" fill="none" stroke="#6499ac" stroke-width="1.5"/>
 <path d="M92 33H368M91 33V121" stroke="#e1f9ff" stroke-opacity=".8"/>
 <rect x="92" y="33" width="65" height="89" fill="#d3e4e8" opacity=".91"/>
 <path d="M106 46H144M106 52H134" stroke="#798d9e" stroke-width="2" stroke-linecap="round"/>
 ${pins.map((color,i)=>`<circle cx="${124+(i-(pins.length-1)/2)*16}" cy="76" r="6.5" fill="${color}" stroke="#405568" stroke-width="1.25"/>`).join('')}
 <path d="M106 99v11m3-11v11m6-11v11m7-11v11m3-11v11m8-11v11m5-11v11m4-11v11" stroke="#627489" stroke-width="2"/>
 <path d="M112 99v11m6-11v11m11-11v11m6-11v11" stroke="#627489"/>
 <rect x="207" y="36" width="84" height="84" rx="1" stroke="#d4eff6" stroke-opacity=".75" fill="#95c9e4" fill-opacity=".13"/>
 <path d="M227 61C236 51 246 51 251 57C257 50 270 54 276 68C285 86 268 104 256 100Q247 94 241 102C222 104 210 78 227 61Z" fill="#ac859e" stroke="#dac0cb" stroke-width="1.1"/>
 <g fill="none" stroke-linecap="round">
  <path d="M228 75C231 65 243 60 248 68M255 69Q263 56 272 76M231 85Q242 99 245 81M255 82Q260 97 269 84" stroke="#cfaab9" stroke-width="3"/>
  <path d="M248 77L240 73M253 77l9-5M250 62Q253 73 250 89" stroke="#7b5e7d" stroke-width="2"/>
  <path d="M211 116V40H286" stroke="#effcff" stroke-opacity=".58"/>
 </g>
 <path d="M173 32H187L158 112V73ZM196 32H201L168 122H163ZM328 32H348L316 122H296Z" fill="white" opacity=".12"/>`;
 return `<svg viewBox="0 0 460 156" width="100%" role="img" aria-label="${mounted?'스테이지의 홀더에 슬라이드가 고정되어 있고 표본이 관찰 구멍 위에 놓여 있어요.':'빈 스테이지예요. 점선은 슬라이드를 놓을 자리예요.'}" xmlns="http://www.w3.org/2000/svg">
 <defs>
  <linearGradient id="${id}Steel" x2="0" y2="1"><stop stop-color="#e2ebf5"/><stop offset=".25" stop-color="#afc1d4"/><stop offset=".65" stop-color="#73889e"/><stop offset="1" stop-color="#a5b9c9"/></linearGradient>
  <linearGradient id="${id}Glass" x2=".85" y2="1"><stop stop-color="#c2eafa" stop-opacity=".56"/><stop offset=".55" stop-color="#9cd5ef" stop-opacity=".23"/><stop offset="1" stop-color="#8bccdf" stop-opacity=".47"/></linearGradient>
 </defs>
 <rect x=".75" y=".75" width="458.5" height="154.5" rx="12" fill="#202b3b" stroke="#546275"/>
 <rect x="38" y="7" width="384" height="142" rx="9" stroke="#101724" stroke-width="3" fill="#37465a"/>
 <rect x="40" y="9" width="380" height="138" rx="7" fill="none" stroke="#65748a"/>
 <rect x="76" y="24" width="308" height="108" rx="7" fill="#111d2e" stroke="#65768b"/>
 <rect x="85" y="29" width="290" height="98" rx="4" fill="#263448"/>
 <path d="M105 28H355M105 128H355" stroke="url(#${id}Steel)" stroke-width="5"/>
 <path d="M105 26H355M105 129H355" stroke="#8296ab" stroke-width="3"/>
 <path d="M105 25H355M105 128H355" stroke="#c1ccdb"/>
 <path d="${Array.from({length:51},(_,i)=>'M'+(105+i*5)+' 10v'+(i%5?4:9)).join('')}" stroke="#a3b6cb"/>
 <path d="M225 144l5-7 5 7Z" fill="#7bcfe8"/>
 <circle cx="249" cy="78" r="46" fill="#131e2c" stroke="#657991"/>
 <circle cx="249" cy="78" r="42" fill="url(#${id}Steel)"/>
 <circle cx="249" cy="78" r="39" fill="#070f1a" stroke="#283848" stroke-width="2"/>
 <path d="M218 70A32 32 0 0 1 241 47" fill="none" stroke="#233c54" stroke-width="2"/>
 ${[19,441].map(x=>screw(x,20)+screw(x,136)+'<rect x="'+(x-5)+'" y="43" width="10" height="70" rx="5" fill="#111b29" stroke="#3c4b60"/>').join('')}
 ${mounted?glass:`<rect x="89" y="31" width="282" height="94" rx="2" fill="#68d1ff" fill-opacity=".06" stroke="#87deff" stroke-width="2" stroke-dasharray="7 5"/>
 <path d="M249 63V93M234 78H264" stroke="#87deff" stroke-width="2" stroke-linecap="round"/>`}
 <g fill="url(#${id}Steel)" stroke="#151f30">
  <path d="M68 47H91V60H82V96H91V109H68Z"/>
  <path d="M52 62H69V94H52Q47 78 52 62Z"/>
  <path d="M${mounted?360:377} 57h15l14 12v18l-14 12h-15v-9l8-5V71l-8-5Z"/>
  <rect x="${mounted?378:395}" y="66" width="${mounted?33:16}" height="24" rx="4"/>
 </g>
 ${screw(60,78,7)+screw(402,78,5)}
 <path d="M${mounted?365:382} 61v4m0 26v4" stroke="#dce8ef" stroke-width="4" stroke-linecap="round"/>
 </svg>`;
}

// A draft slide has its own settings. The active document and all previous
// captures stay intact until the student finishes the eyepiece & scan setup.
const sampleLibrary=[
 {name:'단일 염색',ids:[0]},
 {name:'이중 염색',ids:[0,1]},
 {name:'이중 염색',ids:[0,2]},
 {name:'삼중 염색',ids:[0,1,2]}
];
const stainNames=cfg=>channel.filter((_,i)=>cfg.stains?.[i]).join(' + ');
function free(){
 if(job)return;
 if(FaultGame.blocked()){enterLab();FaultGame.show();return}
 endDrive();stopHold();haltPlayback();if(mode)stop();
 const dlg=$('dialog'),acq=las?'Acquire':'Acquisition';
 const cfg=defaults();cfg.mag=10;cfg.z=5;
 let sample,ocular=0,method=null;
 const display=appearance(),chosen=()=>ids.filter(i=>cfg.enabled[i]);
 const button=(id,label,primary=false)=>'<button type="button" id="'+id+'"'+(primary?' class="primary"':'')+'>'+label+'</button>';
 const nav=(back,next,name)=>'<div class="setupNav">'+button(back,'‹ 이전')+button(next,name,true)+'</div>';
 function pageTitle(k,name,body){
  sheet('자유연습 · '+k+' / 4　'+name,'<div class="slideSetup">'+body+'</div>');
 }
 function preview(canvas,c,frameSize,indices){
  const raw=capture(c,frameSize,{x:0,y:0},c.z,1,3129);
  renderPlane({cfg:c,n:frameSize,h:frameSize,raw},indices,canvas,display);
 }
 function select(){
  pageTitle(1,'표본 선택','<p>염색 조합을 고르세요. 슬라이드에 있는 색 중에서 촬영할 채널을 선택할 수 있어요.</p>'+
   '<div class="sampleShelf">'+sampleLibrary.map((s,i)=>'<button id="slidePick'+i+'"><canvas id="spec'+i+'" aria-hidden="true"></canvas><b>'+s.name+'</b><span>'+s.ids.map(j=>channel[j]).join(' + ')+'</span></button>').join('')+'</div>'+
   '<small>같은 가상 조직의 염색 예시예요. 세 색의 공발현 분석과 피겨·보고서는 삼중 염색을 선택하세요.</small>');
  const ref=defaults(),n=164,raw=capture(ref,n,{x:0,y:0},0,1,3176);
  sampleLibrary.forEach((s,i)=>{
   renderPlane({cfg:ref,n,h:n,raw},s.ids,$('spec'+i),display);
   $('slidePick'+i).onclick=()=>{
    sample=s;cfg.stains=ids.map(j=>s.ids.includes(j));cfg.enabled=[false,false,false];
    cfg.z=5;cfg.mag=10;cfg.speed=6;cfg.pinhole=1;cfg.settings=defaults().settings;ocular=0;method=null;mount(false);
   };
  });
 }
 function mount(placed){
  pageTitle(2,'슬라이드 장착','<p><strong>'+sample.name+'</strong>　'+stainNames(cfg)+'</p>'+
   '<div id="stageSketch">'+benchStage(placed,sample.ids.map(i=>colors[i]))+'</div>'+
   '<p>'+(placed?'관찰할 영역이 중앙에 있고 슬라이드가 홀더에 평평하게 고정됐어요.':'슬라이드를 올려 관찰할 곳을 가운데에 맞춰요. 홀더에 비스듬히 걸리지 않게 놓아요.')+'</p>'+
   nav('slideBack','slideMount',placed?'접안렌즈로 보기 ›':'슬라이드 올리기'));
  $('slideBack').onclick=select;
  $('slideMount').onclick=()=>placed?eyepiece():mount(true);
 }
 function eyepiece(){
  pageTitle(3,'접안렌즈로 초점 찾기','<p>핵이나 가지가 선명해지도록 Z를 움직여 보세요. 이 화면은 눈으로 확인하는 연습용 시야예요.</p>'+
   '<div class="ocularBench"><div class="ocularField"><canvas id="eyeImage" aria-label="접안렌즈로 본 가상 형광 시야"></canvas></div>'+
   '<div class="eyeControls"><div class="eyeLabel">건식 대물렌즈</div><div class="setupRow">'+[5,10,20].map(m=>button('eyeMag'+m,m+'×')).join('')+'</div>'+
   '<div class="eyeLabel">관찰할 색</div><div class="setupRow">'+sample.ids.map(i=>button('eyeCh'+i,channel[i])).join('')+'</div>'+
   '<div class="eyeLabel"><label for="eyeZ">초점 Z</label><output id="eyeZText"></output></div>'+
   '<div class="eyeRange">'+button('eyeMinus','−')+'<input type="range" id="eyeZ" min="-7" max="7" step="0.25">'+button('eyePlus','+')+'</div>'+
   '<div id="eyeTip" role="status"></div></div></div>'+nav('eyeBack','eyeCheck','초점 확인 · '+acq+' ›'));
  const range=$('eyeZ'),canvas=$('eyeImage');
  function draw(){
   range.value=cfg.z;$('eyeZText').value=fmtZ(cfg.z)+' µm';
   for(const i of sample.ids)toggle($('eyeCh'+i),i===ocular);
   for(const m of [5,10,20])toggle($('eyeMag'+m),m===cfg.mag);
   const focus=Math.abs(cfg.z-virtualFocus(cfg.x,cfg.y));
   preview(canvas,{...cfg,enabled:cfg.stains},236,[ocular]);
   canvas.style.filter='blur('+Math.min(4,focus*.72)+'px)';
   $('eyeTip').textContent=focus<=.75?'✓ 선명해졌어요. 초점을 확인해 보세요.':focus<2?'거의 맞았어요. 조금씩 움직여 보세요.':'흐릿해요. 양쪽을 비교해 보세요.';
  }
  for(const m of [5,10,20])$('eyeMag'+m).onclick=()=>{cfg.mag=m;draw()};
  for(const i of sample.ids)$('eyeCh'+i).onclick=()=>{ocular=i;draw()};
  $('eyeMinus').onclick=()=>{cfg.z=Math.max(-7,cfg.z-.25);draw()};
  $('eyePlus').onclick=()=>{cfg.z=Math.min(7,cfg.z+.25);draw()};
  range.oninput=()=>{cfg.z=+range.value;draw()};
  $('eyeBack').onclick=()=>mount(true);
  $('eyeCheck').onclick=()=>{
   if(Math.abs(cfg.z-virtualFocus(cfg.x,cfg.y))>.75){
    $('eyeTip').textContent='이 시야에서는 Z를 0 µm 근처로 옮겨 다시 확인해 보세요.';range.focus();return;
   }
   prepare();
  };
  draw();
 }
 function prepare(){
  const labels=sample.ids.map(i=>'<div class="setupChannel" style="--dye:'+colors[i]+'"><label><input type="checkbox" id="enableDye'+i+'"><b>'+channel[i]+'</b></label>'+
   '<input id="setPower'+i+'" type="range" min="0" max="100" aria-label="'+channel[i]+' 레이저 세기"><output id="powerRead'+i+'" for="setPower'+i+'"></output></div>').join('');
  pageTitle(4,acq+' · 촬영 조건','<div class="sampleLine">'+stainNames(cfg)+'　·　'+cfg.mag+'× Dry　·　Z '+fmtZ(cfg.z)+' µm</div>'+
   '<div class="prepHead"><b>촬영 채널</b><span>레이저 세기</span></div>'+labels+
   '<div id="scanOptions"><div class="eyeLabel">채널 촬영 방식</div><div class="setupRow">'+button('together','동시 촬영')+button('apart',las?'SEQ · 순차 촬영':'순차 촬영')+'</div></div>'+
   '<div id="scanTip" role="status"></div>'+
   '<div class="prepSelect"><label>핀홀<select id="prepHole">'+[.6,1,1.5].map(v=>'<option value="'+v+'">'+v.toFixed(1)+' AU</option>').join('')+'</select></label>'+
   '<label>노출 · Pixel Dwell<select id="prepDwell">'+dwellUs.map((v,i)=>i?'<option value="'+i+'">'+v+' µs / 픽셀</option>':'').join('')+'</select></label></div>'+
   '<div class="prepTime"><span>512 × 512　·　한 단면</span><strong id="prepEstimate"></strong></div>'+
   nav('prepBack','prepStart','설정 적용 · Live ›')+
   '<small>핀홀은 단면 두께와 밝기에, 픽셀 체류 시간은 이미지의 잡음과 촬영 시간에 영향을 줘요. 촬영 전에도 설정을 바꿀 수 있어요.</small>');
  function update(){
   const count=chosen().length;
   for(const i of sample.ids){
    $('enableDye'+i).checked=cfg.enabled[i];
    $('setPower'+i).disabled=!cfg.enabled[i];
    $('powerRead'+i).value=cfg.enabled[i]?cfg.settings[i].laser+'%':'—';
   }
   $('scanOptions').hidden=count<2;
   toggle($('together'),method==='together');toggle($('apart'),method==='apart');
   const ready=count&&(count===1||method);
   cfg.sequential=count>1&&method==='apart';
   $('prepStart').disabled=!ready;
   const t=seq=>fmtTime(scanTiming({...cfg,sequential:seq}).seconds);
   $('prepEstimate').textContent=ready?t(cfg.sequential):'—';
   $('scanTip').textContent=!count?'체크박스로 촬영할 색을 골라 주세요.':count===1?'한 채널을 한 번 스캔해요.':
    method==='apart'?count+'회 스캔해요. 색을 따로 기록해 신호 섞임을 줄일 수 있어요.':method==='together'?'한 번에 스캔해요. 시간이 짧지만 색이 섞여 보일 수 있어요.':
    '동시 '+t(false)+' · 순차 '+t(true)+' 중 하나를 선택하세요.';
  }
  for(const i of sample.ids){
   $('enableDye'+i).onchange=e=>{cfg.enabled[i]=e.target.checked;update()};
   $('setPower'+i).value=cfg.settings[i].laser;
   $('setPower'+i).oninput=e=>{cfg.settings[i].laser=+e.target.value;update()};
  }
  for(const k of ['together','apart'])$(k).onclick=()=>{method=k;update()};
  for(const [el,key] of [['prepHole','pinhole'],['prepDwell','speed']]){
   $(el).value=cfg[key];$(el).onchange=e=>{cfg[key]=+e.target.value;update()};
  }
  $('prepBack').onclick=eyepiece;
  $('prepStart').onclick=()=>{
   if(!chosen().length||chosen().length>1&&!method)return;
   dlg.close();enterLab();FaultGame.leave();endFirst();closeDesk();cancelPreview();
   mode='';lesson=false;plan=ScanPlan.initial();look=appearance();setup=copy(cfg);
   selected=look.index=chosen()[0];split=false;feedbackPending=false;$('toast').hidden=true;
   $('tracks').open=$('opticsBox').open=true;$('param').open=false;
   setPanel('acq');page('acq');taskUI();fitAll();
   FaultGame.enter();start('live');document.querySelector('.scroll').scrollTop=0;
   $('feedback').textContent=stainNames(setup)+' · '+(las?'Start':'Snap')+'로 촬영하세요. 자유 연습을 다시 누르면 다른 슬라이드로 시작해요.';
  };
  update();
 }
 select();
}

$('slideSummary').onclick=free;
function continueWithPhoto(){if(job)return;enterLab();endFirst();lesson=false;setPanel('acq');page('acq');taskUI();FaultGame.enter();$('feedback').textContent='오른쪽 아래의 XY 조이스틱과 Z 다이얼로 시야를 찾아보세요. 촬영 후에는 정리까지 연습할 수 있어요.'}
$('free').onclick=free;$('lesson').onclick=selectLesson;
$('replay').onclick=()=>sheet('처음부터 연습할까요?','<p>과제 기록만 초기화됩니다. 촬영한 문서는 남아요.</p>',[['취소'],['다시 시작',()=>goStep(0,true),'primary']]);
$('judge').onclick=grade;$('hint').onclick=viewHint;
all('[data-page]').forEach(b=>b.onclick=()=>{if(las)setPanel('acq');page(b.dataset.page)});$('toAcq').onclick=()=>page('acq');
all('.dock button[data-panel]').forEach(b=>b.onclick=()=>setPanel(b.dataset.panel));
$('openDocs').onclick=()=>setPanel('docs');
for(const i of ids){
 const row=document.createElement('div');row.className='track';row.style.setProperty('--ink',colors[i]);
 row.innerHTML='<label class="trackCheck"><input id="ch'+i+'" type="checkbox" aria-label="'+channel[i]+' 촬영"></label><button><span>Track 1</span><em>Confocal</em><span>'+channel[i]+'</span><span class="swatch"></span></button>';
 $('trackList').append(row);
 row.querySelector('input').onchange=e=>{
   if(setup.stains?.[i]===false){e.target.checked=false;return}
   if(mode)resetImageView();
   setup.enabled[i]=e.target.checked;
   if(mode&&!setup.enabled.some(Boolean)){setup.enabled[i]=true;feedback('미리보기에는 최소 한 개의 채널이 필요해요.')}
   else if(!setup.enabled[i]&&!mode)toast('다음 촬영에서 '+channel[i]+' 채널이 빠집니다. 현재 문서는 그대로예요.');
   if(mode&&look.single&&!setup.enabled[look.index])look.index=setup.enabled.findIndex(Boolean);
   changed();
 };
 row.querySelector('button').id='editChannel'+i;
 row.querySelector('button').onclick=()=>{selected=i;refresh()};
 const b=document.createElement('button');b.textContent=channel[i];b.style.setProperty('--ink',colors[i]);b.title=channel[i]+' 표시';
 b.onclick=()=>{
   previewFilter=null;infoShowing=false;
   if(look.single)look.index=i;
   else{look.shown[i]=!look.shown[i];if(look.shown[i])look.index=i}
   updateView();
 };
 $('colorList').append(b);
}
function refresh(){
 settingsUI();stageUI();
 const summary=$('slideSummary');
 summary.hidden=!setup.stains;
 if(setup.stains)summary.innerHTML=stainNames(setup)+'<span>표본 교체 ›</span>';
 const vis=visible();
 all('.track').forEach((row,i)=>{
   const absent=setup.stains?.[i]===false;
   row.classList.toggle('absent',absent);
   row.querySelector('input').disabled=row.querySelector('button').disabled=absent;
   row.title=absent?'이 표본에는 해당 염색이 없어요.':'';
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
 syncViewTabs();
 $('reuse').disabled=!!current.temp;
 showPlan();
 $('notice').textContent=las?'Live는 미리보기예요. SEQ의 모든 순서를 저장하려면 Start를 눌러요.':mode==='live'?'Live는 256 × 256, 평균 1회로 미리 봐요.':mode?'Continuous는 선택한 설정으로 반복 스캔해요.':'Snap은 한 장, Start Experiment는 선택한 전체 범위를 촬영해요.';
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
 previewFilter=null;infoShowing=false;
 look.single=e.target.checked;
 if(look.single&&!current.cfg.enabled[look.index])look.index=current.cfg.enabled.findIndex(Boolean);
 updateView();
};
$('range').onchange=e=>{infoShowing=false;previewFilter=null;look.range=e.target.checked;updateView();if(look.range)toast('원본 신호의 최솟값은 파랑, 최댓값은 빨강으로 표시돼요.')};
for(const key of ['black','gamma','white'])$(key).onchange=e=>{
 const v=Number.parseFloat(e.target.value);
 if(Number.isFinite(v))look[key]=key==='black'?clamp(Math.round(v),0,look.white-1):key==='white'?clamp(Math.round(v),look.black+1,255):Math.round(clamp(v,.2,3)*10)/10;
 updateView();
};
$('best').onclick=()=>{look.black=0;look.white=Math.max(1,...visible().map(i=>pct(current.hist[i],.992)));look.gamma=1;updateView();toast('화면 대비만 바뀌었어요. 원본 신호는 같아요.')};
$('resetDisp').onclick=()=>{Object.assign(look,{black:0,white:255,gamma:1});updateView()};
function settingsForSlide(cfg){
 const stains=setup.stains;
 if(!stains){delete cfg.stains;return cfg}
 cfg.stains=stains.slice();
 cfg.enabled=cfg.enabled.map((on,i)=>on&&stains[i]);
 if(!cfg.enabled.some(Boolean))cfg.enabled=stains.slice();
 selected=cfg.enabled.findIndex(Boolean);
 if(look.single&&!cfg.enabled[look.index])look.index=selected;
 return cfg;
}
$('reset').onclick=()=>{setup=settingsForSlide(defaults());plan=ScanPlan.initial();changed();toast('촬영 설정을 기본값으로 되돌렸어요.')};
$('reuse').onclick=()=>{haltPlayback();setup=settingsForSlide(copy(current.cfg));delete setup.fault;delete setup.specimen;plan=current.recipe?copy(current.recipe):ScanPlan.initial();$('tilesBox').open=plan.tiles;$('stackBox').open=plan.stack&&!plan.tiles;changed();setPanel('acq');page('acq');toast('이 문서의 촬영 설정을 불러왔어요.')};
$('live').onclick=()=>start('live');$('continuous').onclick=()=>start('continuous');$('snap').onclick=()=>shoot(true);
// Preview keeps the selected display channels. Merge temporarily shows the
// complete capture. Neither view edits the stored pixels or scan settings.
function resetImageView(){
 if(previewFilter?.owner===look)Object.assign(look,previewFilter.saved);
 previewFilter=null;split=false;infoShowing=false;
}
function syncViewTabs(){
 const tab=infoShowing?'infoView':split?'split':previewFilter?'mergeView':'twoD';
 for(const id of ['twoD','split','mergeView','infoView'])toggle($(id),id===tab);
 const multiple=channelCount(current.cfg)>1;
 $('mergeView').disabled=!multiple;
 $('mergeView').title=multiple?'촬영된 채널을 모두 합쳐 보기':'두 채널 이상인 영상에서 합쳐 볼 수 있어요.';
 $('imageDetails').hidden=!infoShowing;
 area.inert=infoShowing;
}
function selectImageView(id){
 if(job||!current||$(id).disabled)return;
 clearPoint();
 if(id==='infoView'){
  haltPlayback();
  infoShowing=true;
  $('imageDetails').scrollTop=0;
 }else{
  infoShowing=false;
  if(id==='twoD')resetImageView();
  if(id==='mergeView'){
   if(!previewFilter)previewFilter={owner:look,saved:{shown:look.shown.slice(),single:look.single,index:look.index,range:look.range}};
   look.shown=current.cfg.enabled.slice();look.single=false;look.range=false;
  }
  split=id==='split';
  fitAll();
 }
 updateView();
}
for(const id of ['twoD','split','mergeView','infoView'])$(id).onclick=()=>selectImageView(id);

// Keep the lesson picker and tutorial above the title screen until a mode
// is chosen. Closing either dialog returns to the screen that opened it.
const home=$('startScreen');
function openStart(){
 if(job||home.open)return;closeDesk();
 haltPlayback();stopHold();clearNote();
 if(mode)stop();
 home.showModal();
 home.scrollTop=0;
}
function enterLab(){
 queueCue(true);
 if(!home.open)return;
 home.close();
 $('resumeLab').hidden=false;
 $('openStart').focus({preventScroll:true});
}
function tutorialToLab(){
 $('intro').close();
 if(home.open) {
  if(!firstComplete&&!finished.size)return startFirst();
  const next=tasks.findIndex((_,i)=>!finished.has(i));
  enterLab();goStep(next<0?0:next);
 }
}
$('openStart').onclick=openStart;
$('resumeLab').onclick=()=>{
 enterLab();
 if(first>=0){if(!photoReview()&&!photoCapture()&&!mode&&setup.enabled.some(Boolean))start('live');firstReady();markFirst()}
};
home.oncancel=e=>{if($('resumeLab').hidden)e.preventDefault()};
$('startIntro').onclick=()=>introOpen(0);
$('startLessons').onclick=selectLesson;
$('startFree').onclick=free;
$('introHome').onclick=()=>{$('intro').close();openStart()};

// The silent title film and its interactive renderer use this same focus path
// and the simulator's seven-plane fluorescent volume, independent of setup.z.
const focusDuration=11;
function focusAt(t){
 const ease=(v)=>.5-.5*Math.cos(Math.PI*v);
 if(t<3.25)return -5.8+8.2*ease(t/3.25);
 if(t<4.8)return 2.4-2.9*ease((t-3.25)/1.55);
 if(t<5.6)return -.5+.5*ease((t-4.8)/.8);
 if(t<8.6)return 0;
 return -5.8*ease((t-8.6)/2.4);
}
function focusRenderer(n,pixels){
 const lut=Uint8ClampedArray.from({length:1024},(_,i)=>255*Math.pow(Math.min(1,i/425),.805));
 // Spread faint light around the fluorescent structures. Smoothly vary the
 // defocus radius while the individual structures cross the focal plane.
 const tmp=new Uint8ClampedArray(n*n*4),soft=new Uint8ClampedArray(n*n*4);
 function spread(src,dst,r,horizontal){
  const dx=horizontal?4:n*4,dy=horizontal?n*4:4,m=1/(2*r+1);
  for(let line=0;line<n;line++){
   const start=line*dy;
   let red=0,green=0,blue=0;
   for(let k=-r;k<=r;k++){
    const idx=start+Math.max(0,k)*dx;
    red+=src[idx];green+=src[idx+1];blue+=src[idx+2];
   }
   for(let j=0,i=start;j<n;j++,i+=dx){
    dst[i]=red*m;dst[i+1]=green*m;dst[i+2]=blue*m;
    const lo=start+Math.max(0,j-r)*dx,hi=start+Math.min(n-1,j+r+1)*dx;
    red+=src[hi]-src[lo];green+=src[hi+1]-src[lo+1];blue+=src[hi+2]-src[lo+2];
   }
  }
 }
 return z=>{
  const rgb=virtualSection(n,0,0,z);
  for(let i=0,j=0;i<n*n;i++,j+=4){
   const b=lut[Math.round(rgb[0][i]*512)],g=lut[Math.round(rgb[1][i]*512)],r=lut[Math.round(rgb[2][i]*512)];
   pixels[j]=r+b*.30+g*.075;
   pixels[j+1]=g+b*.50+r*.17;
   pixels[j+2]=b+g*.51+r*.37;
   pixels[j+3]=255;
  }
  spread(pixels,tmp,3,true);spread(tmp,soft,3,false);
  const d=Math.min(1,Math.abs(z)/5.8),mix=Math.pow(d,1.7)*.98;
  const detail=1-mix,halo=.21+1.22*mix;
  for(let i=0;i<pixels.length;i+=4){
   pixels[i]=pixels[i]*detail+soft[i]*halo+1;
   pixels[i+1]=pixels[i+1]*detail+soft[i+1]*halo+3;
   pixels[i+2]=pixels[i+2]*detail+soft[i+2]*halo+10;
  }
  return pixels;
 };
}

// The workbench and title have independent depths. The film is the default
// renderer. Manual control takes over at its displayed Z, without a seek.
function initStartField(){
 const slider=$('startZ'),canvas=$('startSlice'),movie=$('startMovie');
 const lens=$('startOptics'),ring=$('focusRing'),button=$('startAuto');
 const paint=canvas.getContext('2d',{alpha:false});
 const image=paint.createImageData(canvas.width,canvas.height);
 const render=focusRenderer(canvas.width,image.data);
 const motion=focusMotion;
 let auto=!motion.matches,active=false,frame=0,session=0,grip=null;
 let adjusted=false,atHome=home.open,suspended=false;
 let fallback=false,time=0,prevStamp=0,lastPaint=-1,lastAdvance=0,lastZ=null;
 const visible=()=>!suspended&&home.open&&!$('dialog').open&&!$('intro').open&&!document.hidden;
 function indicate(z,t){
  const val=Math.round(z*10)/10;
  if(val!==lastZ){
   lastZ=val;slider.value=val.toFixed(1);
   const text=(val>0?'+':'')+val.toFixed(1)+' µm';
   $('startDepth').value=text;slider.setAttribute('aria-valuetext',text);
  }
  const locked=auto&&t>=5.55&&t<=8.6;
  const phase=auto?(locked?'lock':'seek'):'manual';
  if(lens.dataset.phase!==phase)lens.dataset.phase=phase;
  const angle=(-149+z*8).toFixed(2);
  $('focusScale').setAttribute('transform','rotate('+angle+' 210 210)');
  lens.style.setProperty('--frame-size',(.78+Math.min(1,Math.abs(z)/5.8)*.86).toFixed(3));
  const scan=t<3.25?t/3.25:t<5.6?(5.6-t)/2.35:t>8.6?(11-t)/2.4:0;
  lens.style.setProperty('--scan-y',(-13+114*scan).toFixed(2)+'%');
 }
 function draw(z){
  render(z);paint.putImageData(image,0,0);
  lens.classList.remove('filmReady');
 }
 function showMode(){
  lens.dataset.mode=auto?'auto':'manual';
  focusPlayback(button,auto);
 }
 function useCanvas(){
  if(!active||fallback)return;
  fallback=true;movie.pause();lastPaint=-1;
 }
 function tick(now){
  frame=0;
  if(!active)return;
  if(!visible()){sync();return}
  if(!fallback){
   const t=movie.currentTime;
   if(t!==time&&movie.readyState>=2){
    time=t;lastAdvance=now;
    lens.classList.add('filmReady');
    indicate(focusAt(time),time);
   }else if(now-lastAdvance>650)useCanvas();
  }
  if(fallback){
   time=(time+Math.min(120,now-prevStamp)/1000)%focusDuration;
   if(lastPaint<0||now-lastPaint>=50){
    const z=focusAt(time);
    if(lastPaint<0||z!==0||lastZ!==0)draw(z);
    indicate(z,time);lastPaint=now;
   }
  }
  prevStamp=now;
  frame=requestAnimationFrame(tick);
 }
 function sync(){
  const running=visible()&&auto;
  if(running===active)return;
  active=running;
  const id=++session;
  cancelAnimationFrame(frame);frame=0;
  if(!running){movie.pause();return}
  lastAdvance=prevStamp=performance.now();
  if(!fallback){
   movie.muted=true;movie.playsInline=true;
   try{
    movie.play()?.catch(()=>{if(id===session)useCanvas()});
   }catch{useCanvas()}
  }
  frame=requestAnimationFrame(tick);
 }
 function manual(){
  adjusted=true;
  if(auto){auto=false;sync();showMode()}
  const z=Number(slider.value);
  indicate(z,time);
  cancelAnimationFrame(frame);
  frame=requestAnimationFrame(()=>{frame=0;if(!auto)draw(Number(slider.value))});
 }
 function replay(){
  if(auto)return;
  cancelAnimationFrame(frame);frame=0;
  auto=true;grip=null;lastPaint=-1;
  if(adjusted){
   adjusted=false;time=0;fallback=Boolean(movie.error);
   try{movie.currentTime=0}catch{fallback=true}
  }
  showMode();indicate(focusAt(time),time);draw(focusAt(time));sync();
 }
 function pause(){
  auto=false;sync();showMode();indicate(Number(slider.value),time);
 }
 // A touch on the field or a vertical scroll over the slider isn't a Z edit.
 slider.oninput=manual;
 button.onclick=()=>auto?pause():replay();
 ring.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  ring.setPointerCapture(e.pointerId);
  grip={id:e.pointerId,y:e.clientY,z:null,scale:12/(ring.getBoundingClientRect().height*.8)};
 };
 ring.onpointermove=e=>{
  if(!grip||grip.id!==e.pointerId)return;
  if(grip.z===null){
   if(Math.abs(e.clientY-grip.y)<5)return;
   grip.z=Number(slider.value);
  }
  const z=Math.min(6,Math.max(-6,grip.z+(grip.y-e.clientY)*grip.scale));
  slider.value=z.toFixed(1);manual();
 };
 ring.onlostpointercapture=ring.onpointerup=ring.onpointercancel=e=>{
  if(e.pointerId===grip?.id)grip=null;
 };
 const observer=new MutationObserver(()=>{
  const returned=!atHome&&home.open;
  atHome=home.open;
  if(returned&&adjusted&&!motion.matches)replay();
  else sync();
 });
 for(const dialog of [home,$('intro'),$('dialog')])observer.observe(dialog,{attributes:true,attributeFilter:['open']});
 document.addEventListener('visibilitychange',sync);
 window.addEventListener('pagehide',()=>{suspended=true;sync()});
 window.addEventListener('pageshow',()=>{suspended=false;sync()});
 motion.addEventListener?.('change',e=>{if(e.matches&&auto)pause()});
 movie.addEventListener('error',useCanvas);
 const initial=auto?focusAt(0):0;
 showMode();indicate(initial,0);draw(initial);sync();
}

// Scan speed and dwell are two views of the same simulated setting.
// The model excludes scanner retrace, mechanical travel and setup overhead.
const dwellUs=[0,12,9,6,4,3,2,1.5,1,.5];
function fmtTime(seconds){
 if(seconds<60)return seconds.toFixed(2)+'초';
 const tenths=Math.round(seconds*10);
 return Math.floor(tenths/600)+'분 '+((tenths%600)/10).toFixed(1)+'초';
}
function scanTiming(cfg,count=1){
 const channels=cfg.enabled.filter(Boolean).length;
 const passes=cfg.sequential?channels:Number(channels>0);
 const seconds=cfg.n*cfg.n*dwellUs[cfg.speed]*cfg.avg*passes*count/1e6;
 // Keep short exposures in real time. Compress long waits without hiding
 // differences between settings. Show both numbers in the UI.
 const waitMs=Math.round(1000*(seconds<=2?seconds:2+2*Math.log(seconds/2)));
 return {seconds,waitMs,passes};
}
const scanCount=()=>ScanPlan.levels(plan).length*ScanPlan.list(plan).length;
const scanLabel=cfg=>cfg.sequential?'순차':'동시';
const channelCount=cfg=>cfg.enabled.filter(Boolean).length;
function updateEstimate(){
 const count=scanCount(),mult=plan.tiles||plan.stack;
 const one=scanTiming(setup),t=scanTiming(setup,count);
 $('timeMode').textContent=las?'Start 예상':mult?'전체 예상':'Snap 예상';
 $('timeValue').textContent=!one.passes?'채널 선택':!count?'Z 범위 지정':count>640?'장수 초과':fmtTime(t.seconds);
 const kind=scanLabel(setup)+' '+one.passes+'회';
 const qty=mult?' · '+count+'장':'';
 $('timeSummary').textContent=!one.passes?'Channels에서 색을 체크하세요.':
   !count||count>640?'Snap '+fmtTime(one.seconds)+' · '+kind:
    kind+qty+(t.seconds>2?' · 게임 약 '+fmtTime(t.waitMs/1000):mult?' · Snap '+fmtTime(one.seconds):' · '+dwellUs[setup.speed]+' µs/픽셀');
 if(las&&one.passes){
  const single=scanTiming({...setup,sequential:false});
  $('timeSummary').textContent=kind+qty+' · 한 단면 '+fmtTime(single.seconds)+(t.seconds>2?' · 게임 '+fmtTime(t.waitMs/1000):'');
 }
}
function timingSheet(){
 const count=scanCount(),n=channelCount(setup),one=scanTiming(setup),allTime=scanTiming(setup,count);
 const row=(title,value)=>'<div><span>'+title+'</span><b>'+value+'</b></div>';
 const comparison=n?row('동시 · 한 번에',fmtTime(scanTiming({...setup,sequential:false}).seconds))+
  row('순차 · 한 색씩',fmtTime(scanTiming({...setup,sequential:true}).seconds)):'<p>촬영할 채널을 하나 이상 선택해 주세요.</p>';
 const scale=count&&count<=640&&n?row('전체 예상 · '+count+'장',fmtTime(allTime.seconds))+row('게임에서 기다리는 시간','약 '+fmtTime(allTime.waitMs/1000)):'';
 sheet('촬영 시간이 어떻게 달라질까요?',
  '<p>같은 크기로 한 장을 찍을 때 '+n+'개 채널의 촬영 방식을 비교해 보세요.</p><div class="calcRows">'+comparison+'</div>'+
  '<p><strong>가로 × 세로 픽셀 수 × 픽셀 체류 시간 × 평균 횟수 × 스캔 횟수</strong></p>'+
  '<p>'+setup.n+' × '+setup.n+' × '+dwellUs[setup.speed]+' µs × '+setup.avg+' × '+one.passes+' = '+fmtTime(one.seconds)+'</p>'+
  '<div class="calcRows">'+row('Z 단면 × 시야',ScanPlan.levels(plan).length+' × '+ScanPlan.list(plan).length)+scale+'</div>'+
  '<p>레이저 세기·게인·핀홀은 밝기나 단면에 영향을 줘요. 스캔 조건이 같으면 소요 시간은 같아요.</p>'+
  '<small>가상 점주사 모델입니다. 이동·준비 시간은 제외했어요. 2초를 넘는 촬영은 게임에서 단축하며 기기 성능에 따라 더 걸릴 수 있어요. Live는 256 × 256, 평균 1회로 미리 봐요.</small>',
  [['촬영 설정 보기',cameraGuide],['닫기',null,'primary']]);
}
function cameraGuide(){
 sheet('한 장을 찍기 전에',
 '<div class="cameraGuide"><p><strong>Locate · 위치와 초점</strong>어떤 구조를 비교할지 정하고, 관심 부위가 선명하게 보이는지 확인해요.</p>'+
 '<p><strong>Acquisition · 촬영할 색</strong>Channels에서 저장할 색을 체크하세요. 동시는 한 번에 여러 색을 읽어요. 순차는 색별로 나눠 훑어서 더 오래 걸리고 채널 간 신호 섞임을 줄일 수 있어요. 이 모형은 색 간 누출을 계산하지 않아요.</p>'+
 '<p><strong>밝기와 포화</strong>Laser Power는 시료에 비추는 빛의 세기예요. 너무 강하면 실제 표본은 형광이 바랠 수 있어요. Gain은 검출한 신호와 잡음을 함께 키워요. Offset이 너무 낮으면 약한 신호가 잘려요.</p>'+
 '<p><strong>Live · 촬영 전 확인</strong>Range Indicator에서 빨강은 최댓값, 파랑은 0이에요. 중요한 구조가 빨갛게 뭉개지거나 어두운 바탕에 묻히지 않는지 살펴보세요.</p>'+
 '<p><strong>Pinhole · 단면 두께</strong>작게 닫으면 초점 밖의 빛을 더 걸러 내지만 영상이 어두워져요. AU는 핀홀 크기를 나타내는 에어리 단위예요.</p>'+
 '<p><strong>노출과 시간</strong>점주사 방식은 카메라의 노출 시간에 해당하는 값을 한 픽셀에 머무는 시간(Pixel Dwell)으로 봐요. Scan Speed를 낮추면 체류 시간이 늘어나 잡음이 줄어들지만 시간과 빛에 노출되는 양은 늘어요.</p>'+
 '<p><strong>Frame Size · Averaging</strong>픽셀을 늘리면 더 촘촘히 훑어요. 여러 번 스캔해 평균을 내면 잡음이 줄지만 시간도 늘어나요. 비교할 사진들은 촬영 조건을 같게 유지하세요.</p>'+
 '<p><strong>Processing · 촬영 후</strong>Snap으로 한 장을 찍고 Split으로 채널을 확인하세요. 화면 밝기를 조절해도 이미 포화된 원본의 세부 정보는 돌아오지 않아요.</p></div>'+
 '<small>교육용 가상 모델 · <a target="_blank" rel="noopener noreferrer" href="https://microscopy.duke.edu/manuals/zeiss-880-inverted-confocal-manual">Duke LMCF</a> · <a target="_blank" rel="noopener noreferrer" href="https://biosciencecores.umd.edu/uploads/1/1/0/3/110331541/lsm_980_quick_guide_oct2019_from_zeiss_edited.pdf">ZEISS LSM 980 안내서</a></small>',
 [['시간 비교',timingSheet],['돌아가기',null,'primary']]);
}
function settingsUI(){
 toggle($('simul'),!setup.sequential);toggle($('seq'),setup.sequential);
 $('dwell').value=String(setup.speed);
 all('[data-au]').forEach(b=>toggle(b,+b.dataset.au===setup.pinhole));
 $('sectionNote').textContent=setup.pinhole<1?'작은 핀홀 · 더 얇고 어두운 단면':setup.pinhole>1?'큰 핀홀 · 더 밝지만 이웃 단면의 빛도 겹쳐요.':'기준 핀홀 · 빛의 양과 단면 두께를 비교해 보세요.';
 const n=channelCount(setup);
 $('trackHint').textContent=!n?'촬영할 채널을 골라 주세요.':setup.sequential?
  n+'채널을 한 색씩 '+n+'회 스캔해요. 실제 촬영에서 색 간 신호 섞임을 줄일 수 있어요.':n+'채널을 한 트랙에서 한 번에 스캔해요.';
 if(las){
  $('lasSeqInfo').textContent=setup.sequential?'SEQ · Between Frames':'Simultaneous';
  $('trackHint').textContent=n?(setup.sequential?'SEQ · 한 색씩 따로 스캔해요. 순서를 고른 뒤 Capture Image로 하나만, Start로 모두 찍어요.':'선택한 채널을 한 번에 스캔해요.'):'채널을 골라 주세요.';
 }
 let track=0;
 all('.track button').forEach((b,i)=>{
   b.firstElementChild.textContent=!setup.enabled[i]?'OFF':(las?'Seq. ':'Track ')+(setup.sequential?++track:1);
   if(las)b.querySelector('em').textContent=[405,488,561][i]+' nm';
   else b.querySelector('em').textContent='Confocal';
 });
}
function describePhoto(d){
 const cfg=d.cfg,el=$('photoSummary');
 $('inspectPhoto').disabled=!!mode||d.temp;
 $('inspectPhoto').textContent=split&&!infoShowing?(channelCount(d.cfg)>1?'합쳐 보기 · Merge':'Preview로 돌아가기'):'채널별 보기 · Split';
 if(d.temp){el.textContent=las?'미리보기예요. Acquire에서 Start로 촬영해 보세요.':'미리보기예요. Acquisition에서 Snap을 눌러 사진을 먼저 찍으세요.';return}
 const names=ids.filter(i=>cfg.enabled[i]);
 el.innerHTML='<b>'+d.name+' · '+names.length+'채널</b><p>'+lensName(cfg)+' · '+xyText(cfg)+'<br>'+scanLabel(cfg)+' · '+cfg.n+' × '+cfg.n+'<br>'+dwellUs[cfg.speed]+' µs/픽셀 · 평균 '+cfg.avg+'회<br>핀홀 '+cfg.pinhole.toFixed(1)+' AU'+(d.timing?'<br>모의 촬영 시간 '+fmtTime(d.timing.seconds):'')+'</p>'+
   names.map(i=>'<div>'+channel[i]+' · Laser '+cfg.settings[i].laser+' · Gain '+cfg.settings[i].gain+'</div>').join('');
}
function bindAcquisition(){
 for(let i=1;i<=9;i++)$('dwell').append(new Option(dwellUs[i]+' µs',i));
 $('dwell').onchange=e=>{setup.speed=+e.target.value;changed()};
 $('simul').onclick=()=>{setup.sequential=false;changed()};
 $('seq').onclick=()=>{setup.sequential=true;changed()};
 all('[data-au]').forEach(b=>b.onclick=()=>{setup.pinhole=+b.dataset.au;changed()});
 $('findSample').onclick=()=>{fitAll();focusChange(localFocus(),true)};
 $('timeDetails').onclick=timingSheet;
 $('acqGuide').onclick=cameraGuide;
 $('inspectPhoto').onclick=()=>{if(!mode&&!current.temp)selectImageView(split&&!infoShowing?(channelCount(current.cfg)>1?'mergeView':'twoD'):'split')};
}

// Guided first photo. It uses the real controls but never consumes a graded
// attempt. Switching to any of the five independent lessons remains possible.
let first=-1,firstShot=null,firstComplete=false;
const zenSteps=[
 ['Locate · 시야 찾기','findSample','파란 핵과 초록색 가지가 흐릿하죠? Find Focus로 초점을 맞춰 보세요.',
  '어디를 찍을지 먼저 정해요. Locate는 표본에서 관심 부위를 찾는 탭이에요. 처음에는 일부러 초점을 벗어나게 해 뒀어요. 이 연습에서는 초점을 자동으로 맞출 수 있어요.',
  ()=>Math.abs(setup.z-localFocus())<.1],
 ['Acquisition · 촬영 준비','acqTab','Acquisition 탭을 눌러 볼까요? 어떤 색을 어떻게 기록할지 정하는 곳이에요.',
  'Live는 빠른 미리보기, Continuous는 설정한 화질로 반복 스캔, Snap은 한 장 촬영이에요. 지금 보이는 Live 영상은 아직 저장되지 않았어요.',
  ()=>currentView==='acq'],
 ['Channels · 촬영할 색','ch2','빨간 AF568의 체크를 풀어 파란 DAPI와 초록 AF488만 남겨요.',
  '왼쪽 Channels에서 체크한 색만 새 사진에 기록돼요. 색 이름을 누르면 그 채널의 설정을 편집해요. 이미지 아래의 색 버튼은 이미 찍은 사진을 보는 방법만 바꿔요.',
  ()=>setup.enabled[0]&&setup.enabled[1]&&!setup.enabled[2]],
 ['동시와 순차','seq','두 색을 한 번에 찍을 때의 시간을 보고, 순차 촬영을 눌러 비교해 보세요.',
  '동시는 한 번 훑으며 여러 색을 받아요. 순차는 이 게임에서 한 색씩 따로 훑어요. 두 색이면 두 번이죠. 실제 장비에서는 신호 섞임을 줄이는 데 유리할 수 있어요. 두 방식 모두 한 문서에 채널별 데이터가 남아요.',
  ()=>setup.sequential],
 ['Laser Power · 밝기','laser','초록색 AF488의 Laser Power를 50보다 조금 낮추고 밝기 변화를 보세요.',
  'Laser Power는 표본에 비추는 빛의 세기예요. 빛이 강하면 신호가 커지지만 실제 표본의 형광이 더 빨리 바랠 수 있어요. Master Gain은 검출 신호와 잡음을 함께 증폭해요. 밝기만 바꿔서는 한 장을 훑는 시간이 달라지지 않아요.',
  ()=>setup.settings[1].laser<50&&setup.settings[1].laser>0],
 ['Pinhole · 얇은 단면','auWide','핀홀을 1.5 AU로 열어 보세요. 빛이 더 들어오면서 다른 깊이의 구조도 겹쳐 보여요.',
  '핀홀은 초점에서 벗어난 빛을 걸러요. 작게 닫으면 단면이 얇아지고 어두워져요. AU는 핀홀의 상대적인 크기예요. 이 모형에서는 모든 채널에 같은 값을 써요.',
  ()=>setup.pinhole===1.5],
 ['Pixel Dwell · 노출','dwell','한 픽셀에 머무는 시간을 2 µs보다 길게 바꿔 보세요. Scan Speed와 예상 시간도 바뀌어요.',
  '카메라는 한 장의 노출 시간을 정하지만 여기서는 레이저가 한 점씩 훑어요. Pixel Dwell이 길면 빛을 더 오래 모을 수 있어요. 이 모형은 평균 밝기를 유지하며 잡음 차이를 보여 줘요.',
  ()=>dwellUs[setup.speed]>2],
 ['Averaging · 잡음과 시간','averageTwo','평균을 2×로 바꾸고 예상 시간을 확인해 보세요. 같은 곳을 두 번 훑어요.',
  '여러 번 스캔한 값을 평균 내면 무작위 잡음이 줄어요. Live는 빠르게 확인하도록 평균 1회만 보여 줘요. 최종 평균 효과는 Snap이나 Continuous에서 확인해요. 가로와 세로 픽셀 수가 각각 두 배면 훑을 점은 네 배예요.',
  ()=>setup.avg===2],
 ['Range Indicator · 밝기 확인','range','Range Indicator를 켜고 밝은 구조가 빨간색으로 뭉개지는 곳이 있는지 살펴보세요.',
  '8비트에서 빨강은 최댓값 255, 파랑은 0이에요. 관심 부위가 포화되면 미세한 밝기 차이가 사라져요. 필요하면 레이저나 게인을 낮추세요. 다음 단계에서는 원래 색으로 돌아가요.',
  ()=>look.range],
 ['Snap · 첫 사진','snap','이제 Snap을 눌러 한 장 찍어요. 촬영이 끝나면 문서 목록에 사진이 생겨요.',
  '예상 시간은 선택한 프레임 크기, 픽셀 체류 시간, 평균 횟수와 스캔 횟수를 반영해요. 2초보다 긴 대기 시간은 줄여서 보여 줘요. Stop으로 취소하면 문서는 만들어지지 않아요.',
  ()=>firstShot!==null],
 ['Processing · 결과 확인','processTab','Processing 탭을 열어 방금 찍은 사진과 촬영 조건을 확인해 보세요.',
  'Processing은 촬영을 마친 뒤 결과를 확인하고 처리하는 탭이에요. 비교할 사진이라면 촬영할 때 사용한 설정도 함께 확인해요. 여기서는 채널별 보기와 PNG 내보내기를 지원해요.',
  ()=>currentView==='process'],
 ['Split · 채널 비교','inspectPhoto','영상 위의 Split 탭을 눌러 파랑, 초록, 두 색을 합친 이미지(Merge)를 비교해 보세요.',
  '순차 촬영으로 만든 두 채널을 합쳐 보거나 나눠 볼 수 있어요. 촬영하지 않은 채널은 표시 설정만 바꿔서 되살릴 수 없어요. 이 차이가 다음 과제의 핵심이에요.',
  ()=>split&&!infoShowing&&current===firstShot]
];
let firstSteps=zenSteps;
const lasSteps=zenSteps.map(step=>step.slice());
Object.assign(lasSteps[0],{0:'Acquire · 시야 찾기',2:'Autofocus로 초점을 찾아보세요.',3:'시야 찾기는 이 연습실의 보조 화면이에요. Acquire에서 Live를 켜고 관심 영역을 찾을 수 있어요.'});
Object.assign(lasSteps[1],{3:'Live는 미리보기, Capture Image는 한 단면, Start는 모든 순서와 전체 범위를 촬영해요.'});
Object.assign(lasSteps[3],{0:'SEQ · 순차 촬영',2:'SEQ · 순차 촬영을 켜고 Start 예상 시간을 비교해 보세요.'});
Object.assign(lasSteps[7],{3:'Frame Average를 늘리면 여러 번 스캔해 평균을 내요. 최종 이미지는 Start로 확인하세요.'});
Object.assign(lasSteps[9],{0:'Start · 첫 사진',1:'run',2:'Start로 두 순서를 모두 촬영하세요. 결과는 Projects에 나타나요.',3:'이 연습실의 Capture Image는 SEQ에서 현재 순서만 찍어요. DAPI와 AF488을 순차로 모두 기록하려면 Start를 사용하세요.'});
// Both instruments use the same objective rail and channel controls.
for(const steps of [zenSteps,lasSteps]){
 steps.splice(3,0,['채널 설정 · AF488','editChannel1','체크는 그대로 두고 초록색 AF488 이름을 누르세요. 이 채널의 설정을 바꿀 수 있어요.',
  '체크박스는 촬영할 색을 정해요. 채널 이름이 있는 줄을 누르면 그 색의 Laser Power와 Gain을 조절할 수 있어요.',
  ()=>selected===1&&setup.enabled[1]]);
 steps.splice(1,0,
  ['패드 · 배율 바꾸기','mag20','컨트롤 패드에서 20×를 눌러 10×와 시야를 비교해 보세요.',
   '여기서는 5×·10×·20×가 건식이에요. 낮은 배율에서 관심 영역을 찾은 뒤 배율을 올리면 같은 중심이 더 크게 보여요. 화면 확대와 달리 실제로 담기는 범위가 바뀌어요.',()=>setup.mag===20],
  ['40× W · 물 침지','mag40','40×를 눌러 렌즈의 W 표기를 확인하고 맞는 매질을 골라 보세요.',
   '이 연습실의 40×는 W로 표시된 물 침지 렌즈예요. 배율만으로 매질을 정할 수 없어요. 렌즈 각인을 확인해요.',()=>setup.mag===40],
  ['63× Oil · 오일 침지','mag63','63×를 눌러 물을 정리하고 Oil 렌즈에 맞는 매질을 골라 보세요.',
   '물과 오일은 섞지 않아요. 사용한 렌즈와 커버글라스 바깥면을 각각 정리한 다음 새 매질을 적용해요.',()=>setup.mag===63],
  ['20× · 건식으로 복귀','mag20','20×를 눌러 오일을 정리한 뒤 건식 렌즈로 돌아와요.',
   '건식 렌즈에 오일이 묻지 않도록 먼저 남은 액체를 정리해요. 실제 장비는 해당 시설의 세척 지침을 따라요.',()=>setup.mag===20]);
}
const photoControl=()=>firstSteps[first]?.[1];
const photoCapture=()=>['snap','run'].includes(photoControl());
const photoReview=()=>['processTab','inspectPhoto'].includes(photoControl());
function endFirst(){
 clearCue();cueBar.classList.remove("stepReady");
 clearTileCoach();
 first=-1;firstShot=null;
 all('.firstTarget').forEach(e=>e.classList.remove('firstTarget'));
 $('hint').textContent='힌트';
 document.querySelector('.prompt').classList.remove('guided','guideReady');
}
function startFirst(){
 stepHints=true;
 if(job)return;FaultGame.leave();
 enterLab();endFirst();haltPlayback();cancelPreview();mode='';
 plan=ScanPlan.initial();setup=defaults();setup.mag=10;setup.z=5;selected=1;lesson=false;first=0;
 $('tracks').open=$('param').open=$('opticsBox').open=true;
 look=appearance();split=false;fitAll();
 $('toast').hidden=true;feedbackPending=false;
 start('live');showFirst();
}
function firstReady(){
 queueCue();
 if(first<0||job)return;
 const ready=firstSteps[first][4]();
 const last=first===firstSteps.length-1;
 $('judge').textContent=ready?(last?'완료 ✓':'다음 ›'):'위치 보기';
 document.querySelector('.prompt').classList.toggle('guideReady',ready);
 const d=firstStepResult();
 $('goal').textContent=programText(ready?'✓ '+d:firstSteps[first][2]);
 $('feedback').textContent=programText(firstSteps[first][3]);
}
function firstStepResult(){
 const t=scanTiming(setup),secs=fmtTime(t.seconds);
 return [
  '초점을 맞췄어요. 이제 배율을 바꿔 볼게요.',
  '20×에서는 10×보다 시야 폭이 절반으로 줄었어요.',
  '40× W에 물을 적용했어요. 더 좁은 영역을 자세히 볼 수 있어요.',
  '물을 정리하고 63× Oil로 바꿨어요.',
  '오일을 정리했어요. 이제 20× 건식으로 촬영해 볼게요.',
  'Live는 미리보기예요. 아직 사진을 찍지는 않았어요.',
  '두 색을 동시에 찍는 시간은 '+fmtTime(scanTiming({...setup,sequential:false}).seconds)+'예요.',
  'AF488을 선택했어요. 이제 이 채널의 레이저와 Gain을 바꿀 수 있어요.',
  '동시 '+fmtTime(scanTiming({...setup,sequential:false}).seconds)+' → 순차 '+secs+'. 색마다 한 번씩 훑어요.',
  '초록 신호가 약해졌어요. 스캔 시간은 그대로예요.',
  '더 밝아졌지만 단면은 두꺼워졌어요. 촬영 시간은 같아요.',
  dwellUs[setup.speed]+' µs씩 머물러요. 한 장에 '+secs+'가 걸려요.',
  '두 번 훑어 평균을 내요. 한 장 예상 시간은 '+secs+'예요.',
  '빨강은 255, 파랑은 0이에요. 다음으로 가면 표시를 끌게요.',
  (firstShot?.name||'사진')+' 촬영 완료! 처리 화면에서 결과를 살펴봐요.',
  '사진에 저장된 채널과 촬영 시간을 볼 수 있어요.',
  '파랑과 초록 두 채널이 잘 담겼어요. 마지막 이미지가 두 색을 합친 Merge예요.'
 ][first];
}
function markFirst(){
 queueCue(true);
 if(first<0||job)return;
 all('.firstTarget').forEach(e=>e.classList.remove('firstTarget'));
 const target=firstSteps[first][1];
 const view=target==='range';
 setPanel(view?'view':'acq');
 if(target==='findSample')page('locate');
 else if(target==='inspectPhoto')page('process');
 else if(!view&&!['acqTab','processTab'].includes(target)&&!target.startsWith('mag'))page('acq');
 if(target.startsWith('mag'))expandDesk();
 if(['ch2','editChannel1','seq','laser'].includes(target))$('tracks').open=true;
 if(target==='auWide')$('opticsBox').open=true;
 if(target==='averageTwo'||target==='dwell')$('param').open=true;
 if(target==='laser'&&selected!==1){selected=1;refresh()}
 let el=target.startsWith('mag')?$('padMag'+target.slice(3)):target==='inspectPhoto'?$('split'):$(target);
 if(target==='ch2'&&(!setup.enabled[0]||!setup.enabled[1])){
  el=$(setup.enabled[0]?'ch1':'ch0');
  $('goal').textContent='파란 DAPI와 초록 AF488은 체크해 두고, 빨간 AF568만 꺼 주세요.';
 }
 if(target==='editChannel1'&&!setup.enabled[1]){
  el=$('ch1');$('goal').textContent='먼저 AF488을 다시 체크한 뒤 초록색 이름을 눌러요.';
 }
 const ring=target==='editChannel1'&&el.id===target?el:el.closest('.track,.ctl,.check')||el;
 if(!stepHints)return;
 ring.classList.add('firstTarget');
 requestAnimationFrame(()=>{
   if(!ring.classList.contains('firstTarget'))return;
   const scroller=ring.closest('.scroll,.bottom,#controlPad');
   if(scroller){
    const r=ring.getBoundingClientRect(),s=scroller.getBoundingClientRect();
    const pinned=!$('acq').hidden&&ring.closest('.scroll')&&!ring.closest('.expModes')?document.querySelector('.expModes').offsetHeight:0;
    const room=s.height-pinned;
    // Snap lives above the sticky time panel. Bring the panel back with it.
    if(target==='snap')scroller.scrollTop=0;
    else if(r.top<s.top+pinned+4||r.bottom>s.bottom-6)
      scroller.scrollTop+=r.top-s.top-pinned-Math.max(6,(room-r.height)/2);
   }
 });
}
function showFirst(){
 const key=photoControl();
 if(key==='findSample')page('locate');
 if(key==='editChannel1'){selected=0;refresh()}
 if(key==='acqTab')document.querySelector('.scroll').scrollTop=0;
 if(key==='ch2'){setup.enabled=[true,true,true];setup.sequential=false;changed()}
 if(key==='seq'){setup.sequential=false;changed()}
 if(key==='laser'){selected=1;setup.settings[1].laser=50;changed()}
 if(key==='auWide'){setup.pinhole=1;changed()}
 if(key==='dwell'){$('param').open=true;setup.speed=6;changed()}
 if(key==='averageTwo'){setup.avg=1;changed()}
 if(key==='range'){look.range=false;updateView()}
 if(photoCapture()){look.range=false;
   if(las){plan.tiles=plan.stack=false;showPlan()}
   if(!setup.enabled[0]||!setup.enabled[1]||setup.enabled[2]||!setup.sequential){setup.enabled=[true,true,false];setup.sequential=true;changed()}
   updateView()}
 if(key==='processTab'&&firstShot){openDoc(firstShot);page('acq')}
 if(key==='inspectPhoto'&&firstShot){openDoc(firstShot);page('process')}
 if(!photoReview()&&key!=='findSample'&&key!=='acqTab'&&!mode&&setup.enabled.some(Boolean))start('live');
 if(!photoReview()&&key!=='findSample'&&key!=='acqTab'&&current.temp&&mode==='continuous')start('live');
 document.querySelector('.prompt').classList.add('guided');
 $('lesson').setAttribute('aria-pressed','true');$('lesson').classList.add('on');toggle($('free'),false);
 $('hint').hidden=$('judge').hidden=false;$('hint').textContent='설명';
 $('taskNum').textContent=(first+1)+' / '+firstSteps.length+' · '+programText(firstSteps[first][0]);
 $('replay').hidden=$('summary').hidden=true;
 $('toast').hidden=true;
 firstReady();markFirst();
}
function advanceFirst(){
 if(first<0||job)return;
 if(!firstSteps[first][4]()){showLocation();return}
 if(first<firstSteps.length-1){first++;showFirst();return}
 const shot=firstShot;
 firstComplete=true;continueWithPhoto();page('process');
 sheet('첫 사진을 찍었어요!',
  '<p><strong>'+shot.name+' · DAPI + AF488</strong><br>한 색씩 순차 촬영 · '+fmtTime(shot.timing.seconds)+'</p><p>이미지 아래에서 색을 끄면 표시만 바뀌어요. 방금 촬영에서 제외한 AF568은 원본에도 없어요.</p><p>첫 과제에서는 세 색이 모두 담긴 예시 사진을 열고 파란 핵만 화면에 남겨 볼 거예요.</p>',
  [['사진 더 보기'],['과제 선택',selectLesson],['첫 과제 시작',()=>goStep(0),'primary']]);
}
function showLocation(){
 stepHints=true;queueCue(true);
 if(photoControl()==='inspectPhoto'&&firstShot&&(current!==firstShot||mode))openDoc(firstShot);
 if(!photoReview()&&photoControl()!=='findSample'&&photoControl()!=='acqTab'&&!mode&&setup.enabled.some(Boolean))start('live');
 firstReady();markFirst();
}
function explainFirst(){
 const currentStep=firstSteps[first];
 sheet(currentStep[0],'<p class="stepExplanation">'+currentStep[3]+'</p><p><strong>'+currentStep[2]+'</strong></p>',
  [['과제 선택',selectLesson],['위치 보기',showLocation,'primary']]);
}
function onCaptureSaved(d){
 FaultGame.saved(d);
 if(d.series?.stack&&!lesson&&first<0){
  setPanel('view');
  $('feedback').textContent='3D 보기에서 Surface, Spots, Coloc으로 분석하세요. 피겨 만들기에서 그림과 영문 범례, 실습 보고서 PDF를 저장할 수 있어요.';
 }
 if(!photoCapture())return;
 if(d.series||!d.cfg.sequential||!d.cfg.enabled[0]||!d.cfg.enabled[1]||d.cfg.enabled[2]){
  $('toast').hidden=true;
  $('goal').textContent=las?'Start로 DAPI와 AF488 두 순서를 모두 촬영해 주세요.':'이번엔 DAPI와 AF488만 켜고 순차 촬영으로 Snap을 눌러 볼게요.';
  setup.enabled=[true,true,false];setup.sequential=true;plan=ScanPlan.initial();refresh();markFirst();return;
 }
 firstShot=d;$('toast').hidden=true;firstReady();
}
function checkFirstInput(e){
 if(first<0||job||$('intro').open||$('dialog').open||home.open)return;
 const el=e.target;
 if(el.closest('.prompt,.top,.dock'))return;
 firstReady();
 if(['ch2','editChannel1'].includes(photoControl())&&el.closest('.track'))markFirst();
}
document.addEventListener('change',checkFirstInput);
document.addEventListener('click',checkFirstInput);
document.addEventListener('input',checkFirstInput);

// Rasterise the same synthetic specimen at the objective's field width.
// The saved document's cfg is authoritative, including during stack replay.
function stageSection(cfg,n,pos,z,scale=1){
 const unit=n*(cfg.mag??20)/20;
 // Offset fresh practice fields along a level contour of virtualFocus.
 const sample=cfg.specimen||0;
 return opticalVolume(n,pos.x,pos.y,z,scale,cfg.pinhole,unit,(cfg.x??0)+4*sample,(cfg.y??0)+5*sample);
}

// The stage position is the displacement of tile A1 in widths of a 20×
// field. It is independent of Display zoom and of the title-screen film.
const lenses={
 5:['건식','Dry','표본을 넓게 훑고 관찰할 구역을 찾을 때 좋아요.'],
 10:['건식','Dry','주변 구조를 보면서 관심 영역을 가운데로 옮겨 보세요.'],
 20:['건식','Dry','세포가 모여 있는 모습과 가지의 분포를 함께 볼 수 있어요.'],
 40:['물 침지','W','물과 굴절률이 비슷한 수용성 표본의 내부를 볼 때 유용해요.'],
 63:['오일 침지','Oil','커버글라스 가까이의 작은 구조를 자세히 관찰하기에 좋아요.']
};
function stageXY(cfg,t={x:0,y:0},scale=1){
 const span=scale*20/cfg.mag;
 return [cfg.x+t.x*span,cfg.y+t.y*span];
}
function stageFocus(cfg,t,scale){return virtualFocus(...stageXY(cfg,t,scale))}
function xyText(cfg){
 const fmt=v=>Number(v.toFixed(2)).toString().replace('-','−');
 return 'X '+fmt(cfg.x)+' · Y '+fmt(cfg.y);
}
function lensName(cfg){return cfg.mag+'× '+lenses[cfg.mag][0]}
function stageUI(){deskRead()}
function showLenses(){
 const [name,mark,note]=lenses[setup.mag];
 sheet('대물렌즈와 이멀전',
 '<div class="lensLesson"><div class="lensCurrent"><b>'+setup.mag+'× '+mark+' · '+name+'</b><p>'+note+'</p>'+
 '20× 기준 시야 폭의 '+(20/setup.mag).toFixed(2)+'배예요. 배율을 높이면 같은 중심에서 더 좁은 구역을 찍어요.</div>'+
 '<div class="lensPractice"><p><b>'+setup.mag+'× '+mark+'</b> 렌즈에 맞는 매질을 골라 보세요.</p>'+
 '<div><button id="tryAir">건식</button><button id="tryW">물</button><button id="tryOil">오일</button></div>'+
 '<div class="lensAnswer" id="lensAnswer" role="status">렌즈에 적힌 Dry, W, Oil을 확인해요.</div></div>'+
 '<p><strong>침지(immersion)</strong>는 전용 대물렌즈와 커버글라스 사이를 지정된 액체로 채우는 방식이에요. 굴절률이 달라지면 렌즈가 모을 수 있는 빛과 초점의 선명도가 달라져요.</p>'+
 '<div class="lensList"><b>5× · 10× · 20×</b><span>Dry · 건식<br>액체 없이 넓은 영역부터 찾아요.</span>'+
 '<b>40× W</b><span>Water · 물 침지<br>수용성 표본 안쪽에서 굴절률 차이로 생기는 흐림을 줄이는 데 유리해요.</span>'+
 '<b>63× Oil</b><span>Oil · 오일 침지<br>유리와 굴절률이 가까운 전용 오일로 큰 각도의 빛도 모을 수 있어요.</span></div>'+
 '<p><strong>배율만으로 물과 오일을 고를 수는 없어요.</strong> 같은 40×에도 다른 종류가 있어요. 실제로는 렌즈 각인과 장비 지침을 확인해요. 첫 사진 실습과 새 슬라이드로 시작한 자유연습에서는 침지액 선택과 정리를 연습해요. 그 외 과제에서는 자동으로 적용해요.</p>'+
 '<small>이 모형은 배율에 따른 시야 변화를 보여 줘요. 실제 렌즈의 개구수·굴절 수차는 계산하지 않아요. <a target="_blank" rel="noopener noreferrer" href="https://www.zeiss.com/microscopy/en/resources/insights-hub/foundational-knowledge/oil-immersion-refractive-index-and-lens-design.html">ZEISS 원리 설명</a></small></div>',
 [['돌아가기',null,'primary']]);
 for(const [id,code] of [['tryAir','Dry'],['tryW','W'],['tryOil','Oil']]){
  $(id).onclick=()=>{
   const right=mark===code;
   for(const k of ['tryAir','tryW','tryOil'])toggle($(k),right&&k===id);
   $('lensAnswer').textContent=right?'✓ 맞아요. '+setup.mag+'× '+mark+'에는 '+name+' 방식을 사용해요.':'다시 골라 보세요. 이 렌즈의 표기는 '+mark+'예요. 매질을 서로 바꿔 쓰지 않아요.';
  };
 }
}
function applyStage(x,y,mag,cleared=false,origin=false){
 if(job||FaultGame.blocked())return;
 const round=v=>Math.round(clamp(v,-2,2)*1e5)/1e5;
 x=round(x);y=round(y);
 const switching=mag!==setup.mag;
 if(x===setup.x&&y===setup.y&&!switching&&!plan.at&&mode)return;
 if(Object.keys(plan.points).length&&!cleared){
  endDrive();
  return sheet('타일의 촬영 영역을 바꿀까요?',
   '<p>위치나 배율이 달라지면 이전 타일의 중심 Z가 맞지 않을 수 있어요. 바꾸면 현재 계획에 저장한 Set Z 기준점만 비워요. 촬영한 문서는 그대로 남아요.</p>',
   [['취소'],['기준점 비우고 변경',()=>applyStage(x,y,mag,true,origin),'primary']]);
 }
 if(cleared)plan.points={};
 if(origin)plan.at=0;
 if(switching&&plan.tiles){
  const [cx,cy]=stageXY(setup,activeTile(),1-plan.overlap/100);
  const t=activeTile(),s=(1-plan.overlap/100)*20/mag;
  x=cx-t.x*s;y=cy-t.y*s;
  if(Math.abs(x)>2||Math.abs(y)>2){plan.at=0;x=round(cx);y=round(cy)}
 }
 infoShowing=false;Object.assign(setup,{x,y,mag});
 if(currentView==='process')page('locate');
 fitAll();
 if(standSF||!lamp)refresh();
 else if(!mode&&setup.enabled.some(Boolean))start('live');
 else changed();
 if(!setup.enabled.some(Boolean))toast('채널을 하나 이상 켜고 Live로 확인해 보세요.');
 else if(switching)toast(lensName(setup)+' · '+(mag===40?'W 렌즈에 물을 적용했어요.':mag===63?'Oil 렌즈에 전용 오일을 적용했어요.':lenses[mag][2]));
 if(first>=0)firstReady();
}
function bindStage(){
 $('lensLearn').onclick=showLenses;
}

// A standalone end-of-session exercise. These controls affect the fictional
// station, never the stored image data. The 30 minute rule is local to it.
let tidyDone=false;
const reservationCases=[30,45,null];
const keepReady=minutes=>minutes!==null&&minutes<=30;
function cleaningLens(water,done){
 const color=water?'#68caff':'#ffc56a';
 return '<svg viewBox="0 0 120 98" aria-hidden="true"><path d="M29 11h62v37l-10 9v19H39V57l-10-9Z" fill="#74869e" stroke="#dceaff" stroke-width="2"/>'+
  '<path d="M35 12h12v39l-12-7Z" fill="#c4d4e7"/><path d="M73 12h14v32l-14 9Z" fill="#475974"/>'+
  '<path d="M29 19h62v24H29Z" fill="#18273d"/><path d="M30 47h60" stroke="'+color+'" stroke-width="5"/>'+
  '<text x="60" y="36" font-size="14" font-weight="bold" fill="white" text-anchor="middle">'+(water?'40× W':'63× Oil')+'</text>'+
  '<ellipse cx="60" cy="77" rx="21" ry="6" fill="#a9e4fe" stroke="#132641" stroke-width="3"/>'+
  (done?'<circle cx="96" cy="65" r="15" fill="#94efd0"/><path d="m89 65 5 5 9-11" stroke="#0a4939" stroke-width="4" fill="none"/>':
  '<path d="M41 76Q60 82 79 76Q73 94 60 94Q47 94 41 76Z" fill="'+color+'"/><path d="M50 82q3 5 9 6" fill="none" stroke="white" stroke-width="2"/>')+'</svg>';
}
function cleanup(){
 if(job||FaultGame.blocked())return;closeDesk();
 endDrive();stopHold();haltPlayback();if(mode)stop();
 let water=false,oil=false,sf=false,parked=false,round=0,corrections=0;
 const start=stageXY(setup,activeTile(),plan.tiles?1-plan.overlap/100:1);
 const example=start.every(v=>v===0);
 const clearMarks=!home.open&&(setup.x!==0||setup.y!==0)&&Object.keys(plan.points).length>0;
 const [x,y]=example?[.75,-.50]:start;
 function pane(k,heading,inner){
  const nav=['렌즈','SF','스테이지','예약 확인'].map((s,i)=>'<span class="'+(k===i?'now':k>i?'past':'')+'">'+(i<k?'✓ ':'0'+(i+1)+' ')+s+'</span>').join('');
  sheet('촬영 후 정리','<div class="checkoutLab"><div class="checkoutSteps">'+nav+'</div><h4>'+heading+'</h4>'+inner+
    '<small>가상 실습실 규칙이에요. 실제 장비는 해당 시설의 청소·종료 지침을 따라요.</small></div>');
  $('body').querySelector('button:not([disabled])')?.focus({preventScroll:true});
 }
 const next=title=>'<button id="tidyNext" class="checkoutNext">'+title+'</button>';
 function wipe(){
  const lens=(w,done)=>'<button id="'+(w?'wipeWater':'wipeOil')+'" '+(done?'disabled':'')+'>'+cleaningLens(w,done)+(w?'물':'오일')+(done?' 제거 완료':' 닦기')+'</button>';
  pane(0,'두 렌즈에 남은 액체를 닦아 주세요.',
   '<p>스캔을 멈추고 표본을 치운 뒤예요. 이번 예시에서는 물 침지와 오일 침지 렌즈를 모두 썼어요. 렌즈마다 새 렌즈 페이퍼로 남은 액체를 가볍게 흡수해요.</p>'+
   '<div id="cleanTools">'+lens(true,water)+lens(false,oil)+'</div>'+
   (water&&oil?next('렌즈 정리 완료 · 다음'):'<p role="status">'+(water||oil?'다른 렌즈에는 새 페이퍼를 사용해요.':'두 렌즈를 각각 눌러 보세요.')+'</p>'));
  $('wipeWater').onclick=()=>{water=true;wipe()};
  $('wipeOil').onclick=()=>{oil=true;wipe()};
  if(water&&oil)$('tidyNext').onclick=standby;
 }
 function standby(){
  pane(1,'현미경을 SF로 전환해요.',
   '<div class="checkoutDiagram"><b>'+(sf?'SF · 대기 상태':'관찰 상태')+'</b><span>'+(sf?(las?'형광 조명 꺼짐 · 가상 대기 설정':'형광 조명 꺼짐 · 광로에 대물렌즈 없음'):'형광 조명 켜짐 · 대물렌즈 선택됨')+'</span></div>'+
   (las?'<p>담당자가 지정한 대기 설정을 적용하는 연습이에요. 실제 장비의 절차는 시설 지침을 확인하세요.</p>':'<p>이 가상 화면은 SF를 대기 상태로 가정한 예시예요. 렌즈를 직접 분리할 필요는 없어요. SF의 실제 기능은 장비 설정을 확인하세요.</p>')+
   next(sf?'스테이지 정리로':'SF로 전환'));
  $('tidyNext').onclick=()=>{if(sf)park();else{sf=true;standby()}};
 }
 function park(){
  const dx=parked?0:Math.sign(x)*Math.min(55,Math.abs(x)*60),dy=parked?0:Math.sign(y)*Math.min(30,Math.abs(y)*40);
  pane(2,'스테이지를 원래 위치로 돌려요.',
   '<div class="checkoutDiagram"><svg viewBox="0 0 270 130" role="img" aria-label="스테이지와 원점 표시">'+
   '<rect x="5" y="4" width="260" height="122" rx="12" fill="#253857" stroke="#637ca1"/><path d="M135 8v114M12 65h246" stroke="#a4c7f2" stroke-dasharray="6 5"/>'+
   '<g transform="translate('+dx+' '+dy+')"><rect x="68" y="35" width="134" height="60" rx="6" stroke="#dcecff" stroke-width="2" fill="#506481"/><rect x="82" y="43" width="106" height="44" rx="4" fill="#0e1d32"/><circle cx="135" cy="65" r="15" stroke="#a5d8ff" stroke-width="2" fill="none"/></g>'+
   '<path d="M135 55v20m-10-10h20" stroke="'+(parked?'#70ffce':'#ffcf78')+'" stroke-width="3"/></svg><b>'+
   (parked?'✓ X 0 · Y 0':xyText({x,y}))+'</b></div>'+
   '<p>'+(parked?'원점에 도착했어요. 이제 다음 예약을 확인하세요.':(example?'연습용으로 스테이지를 옮겨 두었어요. ':'')+'가운데 표시가 원점이에요. 이 실습에서는 X와 Y를 0으로 되돌려요.')+'</p>'+
   (clearMarks&&!parked?'<p>원점으로 옮기면 이전 위치의 Set Z 기준점은 초기화돼요. 촬영한 문서와 그 안의 설정은 남아요.</p>':'')+
   next(parked?'예약 확인하기':'스테이지 원점 복귀'));
  $('tidyNext').onclick=()=>{
   if(parked){quiz();return}
   parked=true;
   // Preserve any collected tile anchors in the photographed document.
   // The saved recipe is an independent copy available through Reuse.
   if(!home.open){
    if(clearMarks)plan.points={};
    setup.x=setup.y=0;plan.at=0;refresh();if(first>=0)firstReady();
   }
   park();
  };
 }
 function quiz(){
  const minutes=reservationCases[round],hold=keepReady(minutes);
  pane(3,'다음 사용자가 언제 오나요?',
   '<div class="checkoutPrompt">예약 예시 '+(round+1)+' / '+reservationCases.length+'<b class="badgeMode">'+(minutes===null?'다음 예약 없음':'다음 예약까지 '+minutes+'분')+'</b></div>'+
   '<p>다음 사용자가 <strong>30분 이내</strong>에 오면 시스템은 켜 둔 채 대기해요. 30분이 넘거나 다음 예약이 없으면 레이저를 포함해 시스템을 모두 종료해요.</p>'+
   '<div class="checkoutChoices"><button id="keepOn">켜 둔 채 대기</button><button id="powerOff">레이저 포함<br>전체 종료</button></div>'+
   '<div class="quizFeedback" id="powerFeedback" role="status">이 경우에 맞는 전원 상태를 선택하세요.</div>'+
   '<button class="checkoutNext" id="tidyNext" hidden>'+(round===reservationCases.length-1?'정리 마치기':'다음 예약 예시')+'</button>');
  function answer(choice){
   const msg=$('powerFeedback');
   if(choice!==hold){
    corrections++;msg.className='quizFeedback retry';
    msg.textContent=hold?'딱 30분도 포함해요. 다음 사람이 사용할 수 있게 대기해 보세요.':'30분 안에 올 사용자가 없어요. 레이저 전원도 확인하세요.';
    return;
   }
   msg.className='quizFeedback positive';
   msg.textContent=hold?'✓ 시스템 켜짐 · 스캔 정지 · 다음 사용자 대기':'✓ 레이저 꺼짐 · 시스템 종료 완료';
   $(hold?'keepOn':'powerOff').setAttribute('aria-pressed','true');
   $('keepOn').disabled=$('powerOff').disabled=true;
   $('tidyNext').hidden=false;$('tidyNext').focus();
  }
  $('keepOn').onclick=()=>answer(true);$('powerOff').onclick=()=>answer(false);
  $('tidyNext').onclick=()=>{if(++round<reservationCases.length)quiz();else complete()};
 }
 function complete(){
  tidyDone=true;
  if(lesson&&stage===5){taskUI();$('goal').textContent='촬영 후 정리까지 마쳤어요. 결과에서 실습 기록을 확인하세요.'}
  sheet('정리 완료',
   '<div class="checkoutLab"><h4>“이제 다음 사람이 바로 시작할 수 있겠네요.”</h4><p>김경리 교수</p>'+
   '<div class="checkoutPrompt"><b class="positive">✓ 물·오일 제거 &nbsp; ✓ SF 전환 &nbsp; ✓ 원점 복귀</b><p>다음 예약 30분 이내 → 스캔을 멈추고 전원 유지<br>30분 초과 또는 예약 없음 → 레이저 포함 전체 종료</p></div>'+
   '<p>예약 판단 3건 완료 · 다시 확인한 횟수 '+corrections+'회</p><small>세 가지 예약 상황을 연습했어요. 촬영 문서는 연습실에 남아 있어요.</small><div class="reviewRow">'+gameReview+'</div></div>',
   [['다시 정리',cleanup],['실습 기록',result],['첫 화면',openStart,'primary']]);
 }
 wipe();
}
$('finishLab').onclick=cleanup;

// A teaching handset, separate from the laser and acquisition settings.
// It controls the real simulated stage and focuses the same live view.
let standSF=false,lamp=true,stickGrip=null,dialGrip=null,driveTimer=0;
const compactPad=window.matchMedia('(max-width:970px)');
const padExpanded=()=>$('workspace').classList.contains('padLarge');
function deskRead(){
 const dark=standSF||!lamp;
 $('padMask').hidden=!dark||!current?.temp||!!job;
 $('padMask').textContent=standSF?(las?'':'SF · ')+'대기 중\n대물렌즈를 선택해 관찰을 시작하세요.':'형광 조명 꺼짐\n조명 버튼으로 다시 켜세요.';
 $('padReadout').title='20× 한 시야 폭을 1로 둔 상대 위치 · 타일은 A1 기준';
 $('padReadout').value=xyText(setup)+'  ·  Z '+fmtZ(setup.z)+' µm';
 for(const mag in lenses)toggle($('padMag'+mag),!standSF&&Number(mag)===setup.mag);
 toggle($('padSF'),standSF);toggle($('padLight'),!dark);
 $('padMedia').textContent=standSF?(las?'대기':'SF · 대기'):lensName(setup);
 $('padStep').textContent=(focusStep<.5?'미동 ':'조동 ')+focusStep.toFixed(1)+' µm';
 $('focusDial').style.setProperty('--rotation',(setup.z*48)+'deg');
 $('focusDial').setAttribute('aria-valuenow',String(setup.z));
 $('focusDial').setAttribute('aria-valuetext',fmtZ(setup.z)+' µm');
 $('padLight').textContent=dark?'조명 OFF':'조명 ON';
 $('padLight').title=lamp?'형광 조명 끄기':'형광 조명 켜기';
}
function endDrive(){
 clearTimeout(driveTimer);driveTimer=0;
 stickGrip=null;dialGrip=null;
 $('stickCap').style.setProperty('--sx','0px');
 $('stickCap').style.setProperty('--sy','0px');
}
function closeDesk(){
 endDrive();
 $('workspace').classList.remove('padLarge');
 $('openPad').setAttribute('aria-expanded','false');
 $('controlPad').scrollTop=0;
}
function expandDesk(){
 if(!compactPad.matches||job||FaultGame.blocked())return;
 endDrive();stopHold();
 $('workspace').classList.add('padLarge');
 $('openPad').setAttribute('aria-expanded','true');
 $('controlPad').scrollTop=0;
}
function standPreview(){
 if(job)return;
 if(standSF||!lamp){if(mode)stop()}
 else if(!mode&&setup.enabled.some(Boolean))start('live');
 deskRead();
}
function switchDesk(){
 if(padExpanded())closeDesk();else expandDesk();
}
function immersionView(mag,phase){
 const oil=Number(mag)===63,ink=oil?'#ffc264':'#63dff8',fluid=oil?'오일':'물',lens=oil?'63× Oil':'40× W';
 const bridge=phase==='bridge',clean=phase==='clean',residue=phase==='residue',done=phase==='done';
 const caption={dry:'빈 공간',drop:fluid+' 한 방울',bridge:fluid+'로 연결',residue:'남은 '+fluid,clean:'새 렌즈 페이퍼',done:'정리 완료'}[phase]||'';
 const detail={dry:'렌즈와 유리 사이에 공간이 있어요.',drop:fluid+' 한 방울이 커버글라스 바깥면에 놓여 있어요.',bridge:'렌즈와 유리가 직접 닿지 않고 '+fluid+'로 이어져 있어요.',residue:'분리한 렌즈와 유리에 '+fluid+'이 남아 있어요.',clean:'각 면에 새 렌즈 페이퍼를 대서 남은 액체를 흡수해요.',done:'렌즈와 유리에 액체가 남지 않았어요.'}[phase]||'';
 const marker=done?'#9ff4cf':clean||phase==='dry'?'#d4e4f8':ink;
 const tip={dry:'178 91',drop:'197 105',bridge:'187 110',residue:'184 74',clean:'213 74',done:'185 87'}[phase]||'178 91';
 return `<svg viewBox="0 0 350 155" width="100%" role="img" aria-label="${lens} 대물렌즈. ${detail}" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,sans-serif" font-size="13" font-weight="600">
  <rect width="350" height="155" rx="12" fill="#101e33"/>
  <path d="M175 0V145" stroke="#426182" stroke-dasharray="3 5"/>
  <g transform="translate(0 ${bridge?34:0})">
   <path d="M126 -35H224V35L205 54H145L126 35Z" fill="#6f87a2" stroke="#becfe2"/>
   <path d="M130 -35H144V35L154 53H147L130 34Z" fill="#c0d1e1"/>
   <path d="M198 -35H220V34L204 53H192L198 35Z" fill="#405772"/>
   <rect x="122" y="5" width="106" height="30" rx="5" fill="#273b53" stroke="#879cbb"/>
   <path d="M129 38H221L216 43H134Z" fill="${ink}"/>
   <text x="175" y="25" text-anchor="middle" fill="${ink}" font-size="16" font-weight="750">${lens}</text>
   <rect x="144" y="52" width="62" height="10" rx="3" fill="#97adc0" stroke="#c7d7e4"/>
   <path d="M156 61Q175 73 194 61Z" fill="#5b8eab" stroke="#bcecff" stroke-width="1.6"/>
   <path d="M17 21H54L86 21H119" stroke="#a7bbd4" fill="none"/>
   <text x="17" y="16" fill="#dcecff">대물렌즈</text>
  </g>
  <rect x="19" y="135" width="312" height="10" rx="2" stroke="#6c8fa9" fill="#314f69"/>
  <path d="M77 134Q110 126 142 129T209 128T275 134Z" fill="#977da5"/>
  <rect x="44" y="118" width="262" height="7" rx="2" fill="#80bcd4" stroke="#c8ecff"/>
  <text x="14" y="98" fill="#dcecff">커버글라스</text>
  <path d="M15 103H83L98 117" stroke="#a7bbd4" fill="none"/>
  <g fill="${ink}" fill-opacity=".76" stroke="${ink}" stroke-width="1.5">
   ${phase==='drop'?'<path d="M142 117C150 86 200 86 208 117Z"/><path d="M151 109Q155 101 166 99" stroke="white" fill="none" stroke-linecap="round"/>':''}
   ${bridge?'<path d="M155 96Q175 108 195 96Q189 108 209 117H141Q161 108 155 96Z"/><path d="M160 102L160 109 154 114" stroke="white" fill="none"/>':''}
   ${residue||clean?'<path d="M159 64Q175 71 191 64Q176 89 159 64Z"/><path d="M151 117Q168 104 197 117Z"/>':''}
  </g>
  ${clean?'<g stroke="#b3cde4" fill="#f2f5f9"><path d="M124 72L223 67 219 83 132 87Z"/><path d="M135 99L219 104 214 117 134 112Z"/></g><g fill="'+ink+'" opacity=".76"><ellipse cx="175" cy="73" rx="12" ry="4"/><ellipse cx="174" cy="111" rx="14" ry="3"/></g>':''}
  ${done?'<circle cx="175" cy="88" r="13" fill="#18453f"/><path d="M168 88l5 5 9-10" fill="none" stroke="#9ff4cf" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>':''}
  <path d="M335 77H233L${tip}" fill="none" stroke="${marker}"/>
  <text x="335" y="71" text-anchor="end" fill="${marker}">${caption}</text>
 </svg>`;
}
// A medium change is staged in a diagram. Closing it never commits half a
// lens change or edits the user's saved photos.
function practiceMedium(next){
 const old=setup.mag,imm=mag=>mag===40||mag===63;
 const wasLive=!!mode;
 endDrive();stopHold();haltPlayback();
 if(wasLive)stop();
 let mag=imm(old)?old:next,phase=imm(old)?'residue':'dry',committed=false;
 const dialog=$('dialog');
 sheet('렌즈 교체 · 이멀전 연습','<div class="mediumTrainer"><div id="mediumScene"></div>'+
   '<div id="mediumStep" role="status"></div><div id="mediumActions"></div>'+
   '<small>가상 정립 현미경의 예시예요. 실제 매질과 세척법은 렌즈 표기와 장비실 지침을 확인하세요.</small></div>');
 function cancel(){
  if(!committed&&wasLive&&(first>=0||setup.stains)&&!job&&!home.open&&!mode)start('live');
 }
 dialog.addEventListener('close',cancel,{once:true});
 function commit(){
  committed=true;dialog.close();
  setObjective(next);
  $('toast').hidden=true;
  firstReady();
 }
 function draw(state){
  phase=state;
  const oil=mag===63,key=oil?'Oil':'W',fluid=oil?'전용 오일':'물';
  $('mediumScene').innerHTML=immersionView(mag,phase);
  const text=$('mediumStep'),actions=$('mediumActions');
  actions.replaceChildren();
  function button(id,label,fn,main=false){
   const b=document.createElement('button');
   b.type='button';b.id=id;b.textContent=label;b.onclick=fn;
   if(main)b.className='primary';
   actions.append(b);
  }
  if(phase==='dry'){
   text.textContent='렌즈에 적힌 '+mag+'× '+key+'를 확인해요. 어떤 매질을 쓸까요?';
   for(const [id,label] of [['Dry','건식'],['W','물'],['Oil','오일']])button('medium'+id,label,()=>{
    if(id!==key){
     text.textContent=key+' 표기를 다시 볼까요? 이 렌즈는 '+fluid+'을 사용해요. 배율이 같아도 매질은 다를 수 있어요.';
     return;
    }
    draw('drop');
   });
  }else if(phase==='drop'){
   text.textContent='커버글라스 바깥에 '+fluid+' 한 방울을 놓았어요. 렌즈와 유리 사이를 액체가 잇는 모습을 보세요.';
   button('mediumLink','침지 상태 보기',()=>draw('bridge'),true);
  }else if(phase==='bridge'){
   text.textContent='유리와 렌즈 사이가 '+(oil?'오일로':'물로')+' 이어졌어요. 유리가 렌즈에 직접 닿거나 기포가 끼지 않아야 해요.';
   button('mediumUse',mag+'× '+key+'로 관찰하기',commit,true);
  }else if(phase==='residue'){
   text.textContent='관찰을 멈추고 렌즈와 표본을 분리했어요. '+next+'×로 바꾸기 전에 남은 '+fluid+'을 정리해요.';
   button('mediumAbsorb','새 렌즈 페이퍼로 흡수하기',()=>draw('clean'),true);
  }else if(phase==='clean'){
   text.textContent='렌즈와 커버글라스 바깥면에 각각 새 렌즈 페이퍼를 써요. 조직을 누르거나 렌즈를 세게 문지르지 않아요.';
   button('mediumCheck','남은 액체 확인',()=>draw('done'),true);
  }else{
   text.textContent='남은 액체를 정리했어요. '+(imm(next)?'물과 오일이 섞이지 않도록 확인한 뒤 매질을 바꿔요.':'건식 렌즈에 액체가 묻지 않도록 확인해요.');
   button('mediumChange',next+'× '+lenses[next][1]+'로 교체',()=>{if(imm(next)){mag=next;draw('dry')}else commit()},true);
  }
 }
 draw(phase);
}
function chooseLens(n){
 if(job)return;
 if((first>=0||setup.stains)&&n!==setup.mag&&[n,setup.mag].some(m=>m===40||m===63))return practiceMedium(n);
 setObjective(n);
}
function setObjective(n){
 if(job)return;
 standSF=false;lamp=true;
 applyStage(setup.x,setup.y,n);deskRead();
}
function padZ(z){
 if(job||FaultGame.blocked())return;
 if(standSF||!lamp){
  setup.z=micron(clamp(z,-25,25));showPlan();
 }else focusChange(z);
 deskRead();if(first>=0)firstReady();
}
function bindDesk(){
 $('openPad').onclick=switchDesk;
 $('padClose').onclick=()=>{closeDesk();$('openPad').focus({preventScroll:true})};
 compactPad.addEventListener?.('change',closeDesk);
 window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&padExpanded()&&!document.querySelector('dialog[open]')&&!$('workspace').classList.contains('expanded'))closeDesk();
 });
 for(const key in lenses){
  $('padMag'+key).onclick=()=>chooseLens(Number(key));
 }
 $('padMedia').onclick=()=>standSF?toast(las?'배율을 선택하면 관찰로 돌아가요.':'SF는 이 가상 실습실의 대기 표시예요. 배율을 선택하면 관찰로 돌아가요.'):showLenses();
 $('padHome').onclick=()=>applyStage(0,0,setup.mag,false,true);
 $('padSF').onclick=()=>{
  if(job)return;
  standSF=!standSF;lamp=!standSF;standPreview();
 };
 $('padLight').onclick=()=>{
  if(job)return;
  if(standSF){toast(las?'대기 중이에요. 대물렌즈를 먼저 선택하세요.':'SF 대기 중이에요. 사용할 대물렌즈를 먼저 선택해 주세요.');return}
  lamp=!lamp;standPreview();
 };
 $('padFocus').onclick=()=>{
  if(standSF||!lamp){toast('렌즈를 고르고 형광 조명을 켜 주세요.');return}
  fitAll();focusChange(localFocus(),true);deskRead();if(first>=0)firstReady();
 };
 $('padMinus').onclick=()=>padZ(setup.z-focusStep);
 $('padPlus').onclick=()=>padZ(setup.z+focusStep);
 $('padStep').onclick=()=>{
  focusStep=focusStep<.5?.5:.1;
  all('[data-step]').forEach(b=>toggle(b,+b.dataset.step===focusStep));
  deskRead();
 };
 const move=(dx,dy,amount=1)=>{
  const step=(2.5/setup.mag)*amount;
  applyStage(setup.x+dx*step,setup.y+dy*step,setup.mag);
 };
 const base=$('stickBase'),cap=$('stickCap'),dial=$('focusDial');
 const pointStick=e=>{
  const g=stickGrip;
  if(!g||g.id!==e.pointerId)return;
  const x=e.clientX-g.cx,y=e.clientY-g.cy,d=Math.hypot(x,y),mag=Math.min(1,d/g.r);
  const ux=d?x/d:0,uy=d?y/d:0;
  g.dx=ux;g.dy=uy;g.mag=mag;
  cap.style.setProperty('--sx',(ux*mag*g.r)+'px');cap.style.setProperty('--sy',(uy*mag*g.r)+'px');
 };
 const drive=()=>{
  const g=stickGrip;
  if(!g||job||home.open||document.hidden||$('intro').open||$('dialog').open||$('workspace').classList.contains('expanded')){endDrive();return}
  if(g.mag>.2)move(g.dx,g.dy,g.mag);
  if(stickGrip)driveTimer=setTimeout(drive,g.mag>.2?135:50);
 };
 base.onpointerdown=e=>{
  if(job||e.button!==0||!e.isPrimary)return;
  endDrive();const r=base.getBoundingClientRect();
  stickGrip={cx:r.left+r.width/2,cy:r.top+r.height/2,id:e.pointerId,r:r.width*.24};
  base.setPointerCapture(e.pointerId);pointStick(e);drive();
 };
 base.onpointermove=e=>{
  if(!stickGrip||e.pointerId!==stickGrip.id)return;
  const idle=stickGrip.mag<=.2;pointStick(e);
  if(idle&&stickGrip.mag>.2){clearTimeout(driveTimer);drive()}
 };
 base.onpointerup=base.onpointercancel=base.onlostpointercapture=e=>{if(stickGrip?.id===e.pointerId)endDrive()};
 base.onkeydown=e=>{
  const cmd={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
  if(cmd){e.preventDefault();e.stopPropagation();move(...cmd)}
 };
 dial.onpointerdown=e=>{
  if(job||e.button!==0||!e.isPrimary)return;
  endDrive();const r=dial.getBoundingClientRect();
  const cx=r.left+r.width/2,cy=r.top+r.height/2;
  dialGrip={id:e.pointerId,cx,cy,z:setup.z,start:e.clientY,angle:Math.atan2(e.clientY-cy,e.clientX-cx),
    linear:Math.hypot(e.clientY-cy,e.clientX-cx)<r.width*.28,turn:0};
  dial.setPointerCapture(e.pointerId);
 };
 dial.onpointermove=e=>{
  const g=dialGrip;
  if(!g||e.pointerId!==g.id)return;
  const angle=Math.atan2(e.clientY-g.cy,e.clientX-g.cx),delta=angle-g.angle;
  g.turn+=Math.atan2(Math.sin(delta),Math.cos(delta));g.angle=angle;
  const change=g.linear?(g.start-e.clientY)/9:g.turn*12/Math.PI;
  const z=micron(clamp(g.z+Math.round(change)*focusStep,-25,25));
  if(z!==setup.z)padZ(z);
 };
 dial.onpointerup=dial.onpointercancel=dial.onlostpointercapture=e=>{if(dialGrip?.id===e.pointerId)endDrive()};
 dial.onkeydown=e=>{
  if(!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  padZ(setup.z+(['ArrowUp','ArrowRight'].includes(e.key)?1:-1)*focusStep);
 };
 window.addEventListener('blur',endDrive);document.addEventListener('visibilitychange',endDrive);
}

// All comparison pairs use the same field, depth and deterministic texture.
// Artefacts belong to these teaching previews only, never to a saved scan.
function paintCase(canvas,key,normal=false,plane=0){
 const n=352;
 canvas.width=canvas.height=n;
 const ctx=canvas.getContext('2d'),image=ctx.createImageData(n,n),px=image.data;
 const kind=normal?'clear':key;
 const original=virtualSection(n,0,0,0);
 const [blue,green,red]=equipmentArtifact(original,n,kind);
 let seed=58431;
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const smooth=t=>Math.min(1,Math.max(0,t));
 const noise=(x,y)=>Math.sin(x*.043+y*.017)+.8*Math.sin(y*.069-x*.029)+.46*Math.cos(x*.104+y*.075);
 for(let y=0,i=0;y<n;y++){
  const tear=169+30*Math.sin(.021*y)+14*Math.sin(.052*y)+3.5*Math.sin(.32*y)+noise(y,7)*2;
  const gap=Math.max(0,17+14*Math.sin(.032*y)+5*Math.sin(.12*y))*smooth((310-y)/80);
  const shift=Math.round(14*Math.sin(y*.031)+7*Math.sin(y*.139)+5*(y>148));
  for(let x=0;x<n;x++,i++){
   let b=blue[i],g=green[i],r=red[i];
   const grain=rand(),tex=noise(x,y),v=.5+.5*Math.sin(.015*x+.9*Math.cos(.032*y));
   switch(kind){
    case 'bleach':{
     const d=Math.hypot(x-173,y-177);
     g*=.23+.77*smooth((d-88)/11);
     break;
    }
    case 'fade':g*=.24;break;
    case 'antibody':g=.002*grain;break;
    case 'old':{
     const patch=.065+.58*smooth(.42*tex+.34*v+.1);
     b*=.36+.49*patch;r*=.8*patch;g*=patch;
     g+=.032*grain*v;r+=.021*grain*v;
     break;
    }
    case 'tissue':{
     const dist=x-tear;
     const edge=Math.abs(dist)-gap-3*grain;
     const fold=x-(69+.37*y+12*Math.cos(y*.041));
     const shade=y<310?smooth((edge+2)/4):1;
     const ridge=Math.exp(-Math.pow((edge-3)/3.8,2))*smooth((310-y)/45);
     const f=Math.exp(-Math.pow(fold/8,2));
     const gain=shade*(1+1.8*f+ridge);
     b=(b+.16*ridge+.13*f)*gain;
     g=(g+.11*ridge+.065*f)*gain;
     r=(r+.12*ridge+.06*f)*gain;
     if(f>.02&&y>10&&x>13){
      const j=i-10*n-13;
      b+=blue[j]*f;g+=green[j]*f;r+=red[j]*f;
     }
     break;
    }
    case 'loose':{
     const col=Math.min(n-1,Math.max(0,x+shift));
     const j=y*n+col,k=Math.max(0,y-6)*n+Math.max(0,col-15);
     b=.64*blue[j]+.55*blue[k];g=.64*green[j]+.55*green[k];r=.64*red[j]+.55*red[k];
     break;
    }
    case 'junk':g+=.065*grain*(1+v);break;
   }
   const fog=2+4*grain;
   px[i*4]=fog+300*r+41*b+14*g;
   px[i*4+1]=fog+336*g+86*b+16*r;
   px[i*4+2]=fog+4+347*b+68*g+71*r;
   px[i*4+3]=255;
  }
 }
 ctx.putImageData(image,0,0);
 if(kind==='bleach')markExposure(canvas,173,177,94);
 // Thin-section example. A tilted surface has a different focal height at
 // each point. A level control falls out of focus uniformly at either end.
 if(key==='tilt'&&(!normal||plane!==0)){
  const low=createCanvas(60),blur=low.getContext('2d');
  blur.imageSmoothingQuality='high';
  blur.drawImage(canvas,0,0,60,60);
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(low,0,0,n,n);
  const hazy=ctx.getImageData(0,0,n,n).data;
  for(let y=0,i=0;y<n;y++)for(let x=0;x<n;x++,i+=4){
   const height=normal?0:4.0*((x+.8*y)/n-.9);
   const d=height-plane;
   const sharp=Math.exp(-4.8*d*d),haze=(1-sharp)*(.12+.4*Math.exp(-1.35*d*d));
   for(let k=i;k<i+3;k++)px[k]=px[k]*sharp+hazy[k]*haze+3*(1-sharp);
  }
  ctx.putImageData(image,0,0);
 }
 // Downsample and interpolate so the soft lens effect also works without
 // CanvasRenderingContext2D.filter in tablet browsers.
 if(kind==='contact'||kind==='dirt'){
  const size=kind==='contact'?28:132;
  const low=createCanvas(size),c=low.getContext('2d');
  c.imageSmoothingQuality='high';c.drawImage(canvas,0,0,size,size);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.fillStyle='#030814';ctx.fillRect(0,0,n,n);
  ctx.globalAlpha=kind==='contact'?.98:.68;
  ctx.drawImage(low,0,0,n,n);ctx.globalAlpha=1;
 }
 function halo(x,y,r,color,opacity){
  const p=ctx.createRadialGradient(x,y,0,x,y,r);
  p.addColorStop(0,'rgba('+color+','+opacity+')');
  p.addColorStop(.32,'rgba('+color+','+opacity*.78+')');
  p.addColorStop(1,'rgba('+color+',0)');
  ctx.fillStyle=p;ctx.fillRect(x-r,y-r,r*2,r*2);
 }
 if(kind==='dirt'){
  for(const [x,y,r] of [[134,139,77],[245,263,42],[291,68,19]]){
   const p=ctx.createRadialGradient(x,y,0,x,y,r);
   for(const [s,col] of [[0,'#40618e22'],[.72,'#86bad52b'],[.84,'#000006cd'],[.9,'#b2cde260'],[1,'#57879a00']])p.addColorStop(s,col);
   ctx.fillStyle=p;ctx.fillRect(x-r,y-r,2*r,2*r);
  }
  for(let j=0;j<16;j++)halo(rand()*n,rand()*n,4+rand()*13,'0,1,8',.98);
  for(let j=0;j<12;j++)halo(rand()*n,rand()*n,2+rand()*5,'235,255,222',.96);
 }
 if(kind==='junk'){
  ctx.globalCompositeOperation='lighter';
  for(let j=0;j<30;j++){
   const x=rand()*n,y=rand()*n,r=3+rand()*13;
   halo(x,y,2*r,'47,238,57',.3);
   for(let k=0;k<15;k++){
    const a=rand()*6.283,d=r*rand();
    halo(x+Math.cos(a)*d,y+.7*Math.sin(a)*d,1+rand()*r*.57,'119,255,47',.92);
   }
  }
  ctx.globalCompositeOperation='source-over';
 }
}

// Both the case viewer and the simulated scan use the same field transform.
// Never overwrite cached section data. Frozen phase and seed reproduce a scan.
function equipmentArtifact(fields,n,key,phase=0,seed=0){
 if(key==='laser'){
  const green=new Float32Array(n*n),input=fields[1];
  // Intermittent loss of one excitation line during successive raster rows.
  const origin=(seed>>>0)/4294967296+phase*.13;
  for(let y=0;y<n;y++){
   const t=(origin+(y+.5)/n)%1;
   const dropout=(t>.13&&t<.215)||(t>.24&&t<.25)||(t>.46&&t<.495)||
               (t>.53&&t<.68)||(t>.83&&t<.87)||(t>.91&&t<.925);
   const gain=dropout ? .02+.055*Math.sin(t*200)**2 : 1;
   for(let i=y*n,end=i+n;i<end;i++)green[i]=input[i]*gain;
  }
  return [fields[0],green,fields[2]];
 }
 if(key!=='drift')return fields;
 // Constant lateral travel. Interpolate the moving field at subpixel offsets
 // and integrate a one-sided, exponentially fading trail in a single pass.
 const shift=n*(phase*.018%2),decay=Math.exp(-1/(n*.043));
 const lo=new Int32Array(n+1);
 const base=Math.floor(shift),frac=shift-base;
 for(let x=-1;x<n;x++){
  const col=(x-base+2*n)%(2*n);
  lo[x+1]=col<n?col:2*n-1-col;
 }
 return fields.map(input=>{
  const out=new Float32Array(n*n);
  for(let row=0;row<n*n;row+=n){
   let trail=0;
   for(let x=n-1;x>=0;x--){
    const light=input[row+lo[x+1]]*(1-frac)+input[row+lo[x]]*frac;
    trail=trail*decay+light*(1-decay);
    out[row+x]=.22*light+.78*trail;
   }
  }
  return out;
 });
}

// Educational annotation on the comparison canvases only. No pixel in a
// capture, exported image or analysis buffer is changed by this overlay.
function markExposure(canvas,x,y,r){
 const ctx=canvas.getContext('2d');
 ctx.save();
 const wash=ctx.createRadialGradient(x,y,0,x,y,r+2);
 wash.addColorStop(0,'rgba(175,179,185,.30)');
 wash.addColorStop(.94,'rgba(175,179,185,.30)');
 wash.addColorStop(1,'rgba(175,179,185,0)');
 ctx.fillStyle=wash;ctx.fillRect(x-r-2,y-r-2,2*r+4,2*r+4);
 ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
 ctx.lineWidth=1.25;ctx.strokeStyle='rgba(219,225,230,.65)';ctx.stroke();
 ctx.restore();
}

// Illustrative pairs from the same synthetic field. Comparing examples never
// edits a captured document or suggests that bleached signal was recovered.
const caseSolved=new Set();
const casesLab=[
 {key:'dirt',group:'표면과 초점',title:'뿌연 얼룩과 반짝이는 점',tag:'먼지 · 물때',
 clue:'가장자리에 둥근 물자국이 보이고, 예상하지 못한 곳에서 밝은 점이 튀어요. 표본을 옮기니 얼룩도 따라와요.',
 choices:['슬라이드와 커버글라스 바깥면을 확인한다','게인을 바꿔 얼룩이 안 보이게 한다'],ok:0,
 retry:'표시를 어둡게 해도 빛을 흩뜨리는 오염은 남아요.',
 why:'먼지나 마른 물자국이 빛을 산란시킬 수 있어요. 표본을 옮겨도 같은 자리에 남는 점은 광학계 쪽 오염일 수도 있어요.',
 fix:'관찰을 멈추고, 밀봉된 커버글라스나 슬라이드의 노출된 유리 바깥면만 깨끗한 렌즈 페이퍼로 살살 닦아 주세요. 조직이 뭉개지지 않도록 누르지 말고, 노출된 조직이나 들뜬 커버글라스는 닦지 마세요.'},
 {key:'contact',group:'표면과 초점',title:'Z를 바꿔도 전혀 안 보여요',tag:'높이 · 렌즈 접촉',
 clue:'높이를 조절한 뒤 초점이 잡히지 않고, 옆에서 보니 렌즈 끝과 슬라이드가 맞닿은 것 같아요.',
 choices:['화면에서 밝은 구조를 더 찾아본다','움직임과 스캔을 멈추고 간격을 확인한다'],ok:1,
 retry:'렌즈와 유리가 닿았을 가능성이 있으면 장비와 표본 보호가 먼저예요.',
 why:'침지액이 두 면을 잇는 상태와 렌즈가 유리를 직접 누르는 상태는 달라요. 흐린 사진만으로 접촉을 판단할 수는 없어요.',
 fix:'Z를 더 밀거나 자동 초점을 반복하지 마세요. 높이, 슬라이드 방향과 안착 상태를 옆에서 확인하세요. 접촉이나 저항이 의심되면 조작을 멈추고 담당자에게 알려 주세요.'},
 {key:'loose',group:'표면과 초점',title:'맞췄던 초점이 자꾸 풀려요',tag:'스테이지 · 홀더',
 clue:'선명했던 핵이 잠시 뒤 어긋나고 구조가 두 겹으로 보여요. 위치를 옮길 때마다 결과가 달라져요.',
 choices:['평균 횟수만 늘려 한 장을 더 오래 찍는다','스테이지와 홀더가 안정적으로 고정됐는지 확인한다'],ok:1,
 retry:'움직이는 동안 여러 번 찍어 평균을 내면 구조가 더 겹쳐 보일 수 있어요.',
 why:'슬라이드가 한쪽에 걸렸거나 홀더가 들떠 있으면 시야와 초점이 같이 흔들릴 수 있어요. 진동이나 온도 변화도 후보예요.',
 fix:'스캔을 멈추고 렌즈 간격부터 확인해요. 슬라이드가 평평하게 놓였는지, 고정 클립과 스테이지 인서트가 제대로 안착했는지 살펴요. 스테이지 자체가 흔들리면 사용을 중단하고 담당자에게 알려요.'},
 {key:'bleach',group:'빛에 노출된 시간',title:'형광이 동그랗게 비었어요',tag:'국소 광퇴색',
 clue:'오래 비춘 자리만 초록 신호가 약해졌어요. 회색 원은 노출 범위를 표시한 거예요. 정상 예시와 번갈아 보며 원 안의 파란 핵과 가지를 비교해 보세요.',
 choices:['초록색이 없는 부위라고 바로 기록한다','조명을 멈추고 이전에 빛을 비춘 범위와 비교한다'],ok:1,
 retry:'오래 빛을 받은 영역과 경계가 일치하는지 먼저 확인해요.',
 why:'빛을 오래 받은 곳의 형광이 약해지는 광퇴색일 수 있어요. 조명 범위에 따라 원형이나 사각형으로 나타나요. 기포나 조직 손상도 구별해야 해요.',
 fix:'불필요한 Live와 형광 조명을 끄고, 처음 찍은 사진이나 덜 노출된 인접 영역과 같은 설정에서 비교하세요. 이미 잃은 형광 정보는 게인을 올려도 복원되지 않아요.'},
 {key:'fade',group:'빛에 노출된 시간',title:'같은 시야가 갈수록 어두워져요',tag:'반복 노출 · 광퇴색',
 clue:'첫 사진은 선명했는데 Live와 촬영을 반복하니 화면 전체의 초록색이 약해졌어요.',
 choices:['촬영을 잠시 멈추고 첫 프레임과 촬영 조건을 비교한다','반복 촬영을 계속하면서 레이저 세기만 올린다'],ok:0,
 retry:'추가 노출은 퇴색을 더 빠르게 만들 수 있어요.',
 why:'시간에 따라 신호가 줄면 광퇴색을 의심해요. 초점이나 표시 범위가 달라져도 어두워 보일 수 있어요.',
 fix:'같은 Z와 표시 범위인지 확인하고 채널별 원본을 비교해요. 다음에는 관찰할 때만 조명을 켜고 필요한 화질 안에서 세기, 픽셀 체류 시간, 평균 횟수와 반복 촬영을 줄여요.'},
 {key:'tissue',group:'표본과 염색',title:'구조가 찢어지거나 겹쳐 보여요',tag:'조직 상태',
 clue:'여러 채널에서 같은 경계를 따라 구조가 끊겨요. 옆에는 유난히 밝고 두꺼운 띠도 있어요.',
 choices:['낮은 배율에서 접힘·찢김·들뜸을 확인한다','밝기가 고르게 보일 때까지 표시 범위를 좁힌다'],ok:0,
 retry:'밝기 표시를 조절해도 손상된 조직의 구조는 돌아오지 않아요.',
 why:'조직이 접히면 신호가 겹쳐 밝아지고 찢기거나 떨어진 곳은 비어 보일 수 있어요. 가장자리와 다른 채널에도 같은 흔적이 있는지 봐요.',
 fix:'5×나 10×에서 전체 형태를 보고 손상 범위를 기록하세요. 정량에 포함할지는 미리 정한 품질 기준에 따라 판단하고, 필요하면 다른 절편과 비교해요.'},
 {key:'old',group:'표본과 염색',title:'오래 보관한 슬라이드가 희미해요',tag:'염색 시점 · 보관',
 clue:'오늘 처음 켠 시야부터 신호가 약해요. 같은 슬라이드의 예전 사진에서는 더 잘 보였어요.',
 choices:['염색 날짜와 보관 조건, 예전 촬영 설정을 대조한다','지금 켠 Live가 원인이라고 결론 낸다'],ok:0,
 retry:'처음부터 어두웠다면 오늘의 노출 전 상태도 확인해야 해요.',
 why:'염색 뒤 시간이 지나거나 보관 중 빛에 노출되면 형광이 약해질 수 있어요. 사진 밝기만으로 염색의 수명을 판단할 수는 없어요.',
 fix:'염색일, 보관·봉입 기록과 예전 원본의 렌즈, 채널, 게인, 레이저 설정을 확인해요. 신호가 확인된 비교 슬라이드도 약하면 장비 설정부터 살펴요.'},
 {key:'antibody',group:'표본과 염색',title:'핵은 보이는데 표적 신호가 없어요',tag:'항체 적합성 · 채널',
 clue:'파란 핵은 잘 보이지만 예상한 초록색 구조가 거의 없어요. 표적 신호가 있어야 할 양성 대조에서도 약해요.',
 choices:['표적이 발현되지 않는다고 기록한다','채널과 대조군을 확인하고 항체의 적합성을 검토한다'],ok:1,
 retry:'양성 대조에서도 안 보이면 신호 자체를 검출할 수 있었는지 알기 어려워요.',
 why:'핵이 선명해도 표적 채널이 꺼졌거나 형광체와 검출 채널이 다를 수 있어요. 항체가 해당 표본이나 검출 방식에 맞지 않을 수도 있어요.',
 fix:'먼저 원본에 해당 채널이 있는지 봐요. 양성 대조와 제품 자료에서 표적 종과 면역형광 검증 여부, 1차 항체의 유래 종과 2차 항체의 인식 대상, 형광체와 채널의 일치를 확인해요.'},
 {key:'junk',group:'표본과 염색',title:'밝은 점이 너무 많아요',tag:'비특이 신호 · 자가형광',
 clue:'세포 모양과 상관없는 알갱이가 보여요. 일부 점은 여러 채널에서 같은 위치에 나타나요.',
 choices:['밝은 점을 모두 표적 신호로 센다','무염색·음성 대조와 단일 채널 영상을 대조한다'],ok:1,
 retry:'밝기만으로 표적과 배경을 구별하기는 어려워요.',
 why:'정크 시그널에는 먼지, 침전이나 응집, 비특이 결합, 조직 자가형광과 채널 간 신호 섞임이 포함될 수 있어요.',
 fix:'무염색 대조에서도 보이면 자가형광을, 1차 항체를 뺀 대조에도 남으면 배경을 확인해요. 단일 염색 대조로 채널 간 겹침을 살피고 표적 위치와 형태가 일치하는지 검토해요.'},
 {key:'tilt',group:'Z 단면 비교',title:'한 시야에서 대각선 띠만 선명해요',tag:'슬라이드 기울기',
 clue:'시야는 그대로 두고 Z를 아래 → 가운데 → 위로 바꿔 보세요. 길고 선명한 띠가 움직이나요? 같은 높이로 돌아와 위치를 비교해 보세요.',
 choices:['시야 양쪽에서 초점이 맞는 높이와 슬라이드 기울기를 확인한다','띠 바깥에는 표적 신호가 없다고 기록한다'],ok:0,
 retry:'다른 Z 단면에서 띠 바깥의 구조가 보이는지 비교해 보세요.',
 why:'이 예시는 기울어진 얇은 절편과 초점면이 만나는 부분만 띠처럼 선명해요. Z를 바꾸면 띠가 이동해요. 타일별 Set Z로는 한 시야 안의 기울기를 바로잡을 수 없어요. 조직 자체의 굴곡이나 접힘도 살펴보세요.',
 fix:'스캔을 멈추고 렌즈와 유리 사이에 충분한 여유가 있는지 먼저 확인해요. 슬라이드가 홀더에 평평하게 놓였는지 살펴보세요. 억지로 누르지 말고, 접촉이 의심되면 조작을 멈추고 담당자에게 알려 주세요.'},
 {key:'laser',group:'장비 이상',title:'한 채널에만 어두운 가로줄이 생겨요',tag:'레이저 출력 불안정 의심',
 clue:'초록색만 줄무늬처럼 약해져요. 같은 시야를 찍은 다른 프레임에서는 줄의 위치가 바뀌고, 장비 기록에 레이저 출력 경고가 남아 있어요.',
 choices:['신호가 약한 채널의 세기부터 올린다','촬영을 멈추고 경고 기록과 채널별 원본을 확인한다'],ok:1,
 retry:'출력이 불안정한 상태에서 세기만 올려도 프레임 간 밝기를 비교하기 어려워요.',
 why:'이 예시는 초록색 채널에 쓰는 레이저의 출력이 불안정했던 상황이에요. 가로줄만으로는 레이저, 검출기, 스캔 문제를 구분하기 어려워요.',
 fix:'촬영을 중단하고 해당 채널과 시간, 원본 파일과 경고 내용을 장비 담당자에게 전달하세요. 이상이 있던 구간은 따로 표시해 두고 점검 결과를 확인하세요.'},
 {key:'drift',group:'장비 이상',title:'상이 한쪽으로 길게 끌려요',tag:'스테이지 이동 지속',
 clue:'핵과 가느다란 가지에 같은 방향의 꼬리가 보여요. XY 조작을 멈췄는데도 스테이지 위치 표시가 계속 바뀌어요.',
 choices:['촬영과 이동을 멈추고 XY 위치 기록을 확인한다','평균 횟수를 늘려 계속 촬영한다'],ok:0,
 retry:'시야가 움직인 채로 여러 장을 합치면 같은 구조가 서로 다른 위치에 겹칠 수 있어요.',
 why:'이 예시에서는 스테이지가 한 방향으로 계속 움직여 상이 길게 끌려요. 홀더가 흔들려 상이 두 겹으로 보이거나, 기울어진 슬라이드에서 한 띠만 선명한 경우와 비교해 보세요.',
 fix:'촬영을 중단하고 이동 명령과 위치 기록을 확인해요. 조작을 멈춰도 이동이 계속되면 손으로 붙잡지 말고 담당자에게 점검을 요청하세요.'}
];
function caseList(){
 if(job)return;
 endDrive();stopHold();haltPlayback();
 let group='';
 const list=casesLab.map((c,i)=>{
  const header=c.group!==group?'<h4>'+c.group+'</h4>':'';
  group=c.group;
  return header+'<button class="caseItem" id="case'+i+'"><span>'+(caseSolved.has(c.key)?'✓':String(i+1).padStart(2,'0'))+'</span>'+c.title+'<b>›</b></button>';
 }).join('');
 sheet('트러블슈팅 · '+caseSolved.size+' / '+casesLab.length,
 '<div class="caseIndex"><p>겪고 있는 증상을 골라 보세요. 가상 사진을 비교하고 가장 먼저 확인할 것을 찾아요.</p>'+list+'</div>',
 [['닫기'],[caseSolved.size===casesLab.length?'처음부터 보기':'이어서 풀기',()=>showCase(Math.max(0,casesLab.findIndex(c=>!caseSolved.has(c.key)))),'primary']]);
 casesLab.forEach((c,i)=>$('case'+i).onclick=()=>showCase(i));
}
function showCase(i,fromTiles=false){
 const c=casesLab[i];
 let reference=false,solved=false,plane=1;
 const levels=['아래','가운데','위'];
 const slices=c.key==='tilt'?'<div class="caseSlices" role="group" aria-label="Z 단면 선택"><span>Z 단면</span>'+
  levels.map((label,k)=>'<button id="sliceZ'+k+'" aria-pressed="'+(k===plane)+'">'+label+'</button>').join('')+'</div>':'';
 const finalCase=i===casesLab.length-1;
 sheet('트러블슈팅 · '+(i+1)+' / '+casesLab.length,
  '<div class="caseLab"><div class="casePhoto"><canvas width="352" height="352" id="caseImage" aria-label="'+c.title+' 가상 예시"></canvas>'+
  slices+'<div class="caseVisual"><span id="caseView">이상 예시</span><button id="compareCase" aria-pressed="false">정상 예시 보기</button></div></div>'+
  '<div class="caseText"><h4>'+c.title+'</h4><p>'+c.clue+'</p><b>먼저 무엇을 확인할까요?</b>'+
  c.choices.map((v,k)=>'<button class="casePick" id="pick'+k+'"><span>'+(k===0?'A':'B')+'</span>'+v+'</button>').join('')+
  '<div id="caseNote" role="status"></div></div></div>'+
  '<div class="caseNav"><button id="caseBack">'+(fromTiles?'← 타일 스캔 찍는 법':'증상 목록')+'</button>'+(c.key==='dirt'?'<button id="caseWipe" hidden>슬라이드 닦기 연습</button>':'')+'<button id="caseNext" hidden>'+(finalCase?'학습 기록':'다음 사례 →')+'</button></div>'+
  '<small class="caseDisclaimer">가상 비교 사진이에요. 정상 예시는 원본을 보정한 결과가 아니에요. 접촉이나 장비 이상이 의심되면 조작을 멈추고 담당자에게 알려 주세요.</small>');
 const view=$('caseImage');
 function drawCase(){
  paintCase(view,c.key,reference,plane-1);
  const name=reference?'같은 시야의 정상 비교 예시':c.title+' 가상 예시';
  view.setAttribute('aria-label',slices?name+' · Z '+levels[plane]+' 단면':name);
 }
 drawCase();
 if(slices)levels.forEach((_,k)=>{
  $('sliceZ'+k).onclick=()=>{
   $('sliceZ'+plane).setAttribute('aria-pressed','false');
   plane=k;
   $('sliceZ'+plane).setAttribute('aria-pressed','true');
   drawCase();
  };
 });
 $('compareCase').onclick=()=>{
  reference=!reference;
  drawCase();
  $('caseView').textContent=reference?'정상 예시':'이상 예시';
  $('compareCase').textContent=reference?'이상 예시 보기':'정상 예시 보기';
  $('compareCase').setAttribute('aria-pressed',String(reference));
 };
 $('caseBack').onclick=fromTiles?tileHelp:caseList;
 if(c.key==='dirt')$('caseWipe').onclick=FaultGame.wipeDemo;
 for(let k=0;k<2;k++)$('pick'+k).onclick=()=>{
  if(solved)return;
  const note=$('caseNote');
  if(c.ok!==k){
   note.className='tryAgain';note.textContent=c.retry+' 다시 골라 보세요.';return;
  }
  solved=true;caseSolved.add(c.key);
  $('pick'+k).classList.add('correct');$('pick'+(1-k)).hidden=true;
  note.className='explained';note.innerHTML='<strong>✓ '+c.tag+'</strong><p>'+c.why+'</p><strong>확인과 대처</strong><p>'+c.fix+'</p>';
  if(c.key==='dirt')$('caseWipe').hidden=false;
  $('caseNext').hidden=false;
  note.scrollIntoView({block:'nearest'});
 };
 $('caseNext').onclick=()=>{
  if(!solved)return;
  if(!finalCase)return showCase(i+1);
  const left=casesLab.findIndex(q=>!caseSolved.has(q.key));
  sheet('트러블슈팅 기록','<div class="caseIndex"><h4>'+caseSolved.size+' / '+casesLab.length+'개 사례 확인</h4>'+
   '<p>언제부터, 어느 위치에서, 어떤 채널에만 문제가 보였나요? 촬영 조건과 원본, 대조군을 함께 확인하세요.</p></div>',
   [['증상 목록',caseList],left<0?['마치기',null,'primary']:['남은 사례 풀기',()=>showCase(left),'primary']]);
 };
}
$('homeCases').onclick=caseList;

// The incident is frozen in the acquisition configuration. Replaying a saved
// tile must never advance the simulation or modify the optical volume cache.
function faultOptics(fields,cfg,n,pos,z,scale=1){
 const f=cfg.fault;
 if(!f)return fields;
 const {key,phase=0}=f,N=n*n;
 if(key==='drift'||key==='laser')return equipmentArtifact(fields,n,key,phase,f.seed);
 const onlyGreen=key==='bleach'||key==='fade'||key==='antibody';
 const out=fields.map((src,c)=>onlyGreen&&c!==1?src:new Float32Array(N));
 const [blue,green,red]=out;
 const src=fields[1];
 if(key==='antibody'||key==='fade'){
  const gain=key==='antibody'?.006:.29/(1+.12*Math.min(25,phase));
  for(let i=0;i<N;i++)green[i]=src[i]*gain;
  return out;
 }

 // One unit is the width of the original field. Match the integer detector
 // origins in opticalVolume so panning, objective changes and tiles agree.
 const unit=n*cfg.mag/20,stride=Math.round(n*scale),inset=(unit-n)*.5;
 const span=unit*20/f.mag,step=1/span;
 const left=(Math.round(inset+cfg.x*unit+pos.x*stride)+.5-unit*(.5+f.x))*step;
 const top=(Math.round(inset+cfg.y*unit+pos.y*stride)+.5-unit*(.5+f.y))*step;
 let seed=f.seed|0;
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const offset=rand()*6.28;
 if(key==='crush'){
  // Pressure damage stays at the original contact point in slide coordinates.
  // Re-sample into the edges of the compressed patch, with streaks and a
  // ragged discontinuity within it. Never write to the source volume.
  const cx=(f.u??0)-left,cy=(f.v??0)-top;
  const x0=Math.max(0,Math.ceil((cx-.37)*span)),x1=Math.min(n-1,Math.floor((cx+.37)*span));
  const y0=Math.max(0,Math.ceil((cy-.26)*span)),y1=Math.min(n-1,Math.floor((cy+.26)*span));
  for(let c=0;c<3;c++)out[c].set(fields[c]);
  if(x1<x0||y1<y0)return out;
  for(let y=y0;y<=y1;y++){
   const v=y*step-cy;
   const shear=.06*Math.sin(v*12+offset)+.014*Math.sin(v*91+offset);
   for(let x=x0;x<=x1;x++){
    const u=x*step-cx,t=v+.31*u+.018*Math.sin(21*u+offset)+.006*Math.sin(82*u);
    const q=12*u*u+34*t*t;
    if(q>=1)continue;
    const p=1-q,dx=Math.round((shear-.38*u)*p*span),dy=Math.round(-.57*t*p*span);
    const i=y*n+x,row=n*Math.min(n-1,Math.max(0,y+dy));
    const sx=x+dx,w=Math.round(span*.023*p);
    const a=row+Math.min(n-1,Math.max(0,sx));
    const b=row+Math.min(n-1,Math.max(0,sx-w));
    const d=row+Math.min(n-1,Math.max(0,sx+w));
    const lip=Math.max(0,1-6*Math.abs(q-.65));
    const split=Math.max(0,1-60*Math.abs(t+.009*Math.sin(133*u+offset)))*p;
    const gain=(1-.81*p+1.35*lip)*(1-split);
    for(let c=0;c<3;c++){
     const input=fields[c];
     out[c][i]=(input[a]*(1-.6*p)+.3*p*(input[b]+input[d]))*gain+.063*lip;
    }
   }
  }
  return out;
 }

 if(key==='bleach'){
  const u=.13*rand()-.065,v=.13*rand()-.065;
  for(let y=0,i=0;y<n;y++){
   const dy=top+y*step-v;
   for(let x=0;x<n;x++,i++){
    const dx=left+x*step-u;
    const edge=Math.min(1,Math.max(0,(dx*dx+dy*dy-.057)*58));
    green[i]=src[i]*(.008+.992*edge);
   }
  }
  return out;
 }
 if(key==='loose'){
  // Anchoring errors affect both scan axes and all channels together.
  const drift=phase*4+offset;
  // Reflect the narrow edge strip instead of smearing the outermost pixel.
  const mirror=v=>v<0?-v-1:v>=n?2*n-1-v:v;
  for(let y=0,i=0;y<n;y++){
   const t=drift+(top+y*step)*7;
   const dx=Math.round(n*(.029*Math.sin(t)+.009*Math.cos(4*t)));
   const dy=Math.round(n*.022*Math.cos(t));
   const row=mirror(y+dy)*n;
   const row2=mirror(y+dy+Math.round(n*.022))*n;
   const ghost=dx+Math.round(n*.055);
   for(let x=0;x<n;x++,i++){
    const a=row+mirror(x+dx),b=row2+mirror(x+ghost);
    for(let c=0;c<3;c++)out[c][i]=.61*fields[c][a]+.39*fields[c][b];
   }
  }
  return out;
 }
 if(key==='tissue'||key==='old'){
  for(let y=0,i=0;y<n;y++){
   const v=top+y*step;
   const tear=.11*Math.sin(v*8+offset)+.035*Math.sin(v*20)+.012*Math.sin(v*129+offset);
   const width=.057+.031*Math.cos(19*v+offset)+.015*Math.sin(v*33)+.006*Math.cos(v*152);
   const fold=-.25+.24*v+.03*Math.cos(v*15+offset);
   for(let x=0;x<n;x++,i++){
    const u=left+x*step;
    if(key==='old'){
     const q=.18+.065*Math.sin(12*u+6*v+offset)+.05*Math.cos(9*v-5*u);
     blue[i]=fields[0][i]*(.21+q);green[i]=src[i]*q;red[i]=fields[2][i]*q;
    }else{
     const d=Math.abs(u-tear)-width;
     const lip=Math.max(0,1-Math.abs(d-.004)*115);
     const ridge=Math.max(0,1-Math.abs(u-fold)*31);
     const gain=Math.min(1,Math.max(0,d*130+.5))*(1+1.4*lip+2*ridge);
     const scatter=.11*lip+.15*ridge*ridge;
     for(let c=0;c<3;c++)out[c][i]=fields[c][i]*gain+scatter;
    }
   }
  }
  return out;
 }

 // Defocus with separable running sums. Cost is linear in frame area,
 // regardless of the apparent blur width. Scratch storage is shared.
 if(key==='tilt'||key==='contact'||key==='dirt'){
  const r=Math.max(1,Math.round(n/(key==='contact'?24:key==='tilt'?80:128)));
  const buf=new Float32Array(N),weight=1/(2*r+1);
  for(let c=0;c<3;c++){
   const a=fields[c],b=out[c];
   for(let y=0;y<N;y+=n){
    let sum=a[y]*r;
    for(let x=0;x<=r;x++)sum+=a[y+x];
    for(let x=0;x<n;x++){
     buf[y+x]=sum*weight;
     sum+=a[y+Math.min(n-1,x+r+1)]-a[y+Math.max(0,x-r)];
    }
   }
   for(let x=0;x<n;x++){
    let sum=buf[x]*r;
    for(let y=0;y<=r;y++)sum+=buf[x+y*n];
    for(let y=0;y<n;y++){
     b[x+y*n]=Math.max(0,sum*weight);
     sum+=buf[x+Math.min(n-1,y+r+1)*n]-buf[x+Math.max(0,y-r)*n];
    }
   }
  }
  if(key==='contact')return out;
  if(key==='tilt'){
   // A thin inclined section intersects the focal plane in a strip.
   for(let y=0,i=0;y<n;y++){
    const depth=z-f.z-6.0*(left+.8*(top+y*step));
    for(let x=0;x<n;x++,i++){
     const d=depth-6.0*x*step;
     const sharp=1/(1+5*d*d*d*d),haze=(1-sharp)*(.11+.40/(1+d*d));
     for(let c=0;c<3;c++)out[c][i]=fields[c][i]*sharp+out[c][i]*haze;
    }
   }
   return out;
  }
  for(let c=0;c<3;c++)for(let i=0;i<N;i++)out[c][i]=.79*out[c][i]+.21*fields[c][i]+.012;
 }else if(key==='junk'){
  for(let c=0;c<3;c++)out[c].set(fields[c]);
 }else return fields;

 // Seeded particulate clusters and water marks stay fixed on the slide.
 function mark(u,v,r,amp,ring=false){
  const x0=Math.max(0,Math.ceil((u-r-left)*span)),x1=Math.min(n-1,Math.floor((u+r-left)*span));
  const y0=Math.max(0,Math.ceil((v-r-top)*span)),y1=Math.min(n-1,Math.floor((v+r-top)*span));
  for(let y=y0;y<=y1;y++){
   const dy=(top+y*step-v)/r;
   for(let x=x0;x<=x1;x++){
    const dx=(left+x*step-u)/r,q=dx*dx+dy*dy;
    if(q>=1)continue;
    const i=x+y*n;
    if(ring){
     const rim=Math.max(0,1-Math.abs(q-.84)*7);
     const shadow=.7-.64*Math.max(0,1-Math.abs(q-.68)*5);
     for(let c=0;c<3;c++)out[c][i]=out[c][i]*shadow+amp*rim+.018;
    }else{
     const p=amp*(1-q)*(1-q);
     if(p<0){for(let c=0;c<3;c++)out[c][i]*=1+p}
     else{
      blue[i]+=p*(key==='junk'?.38:.94);
      green[i]+=p;red[i]+=p*.88;
     }
    }
   }
  }
 }
 if(key==='dirt'){
  mark(-.23,.20,.21,.18,true);mark(.31,-.25,.14,.15,true);
  for(let k=0;k<31;k++)mark(rand()-.5,rand()-.5,.019+.042*rand(),-.99);
  for(let k=0;k<20;k++)mark(rand()-.5,rand()-.5,.006+.011*rand(),.65+rand());
 }else{
  for(let k=0;k<42;k++){
   const u=rand()-.5,v=rand()-.5;
   mark(u,v,.045,.16);
   for(let j=0;j<13;j++)mark(u+.073*(rand()-.5),v+.073*(rand()-.5),.005+.008*rand(),.33+rand());
  }
 }
 return out;
}

// These are simulated inspection records, separate from the player's scan settings.
const diagnosticChecks=[
 {title:'유리 표면',clear:'바깥 유리에 얼룩이나 작은 입자가 보이지 않아요.'},
 {title:'렌즈 간격',clear:'옆에서 보니 렌즈 끝이 유리를 누르지 않아요.'},
 {title:'스테이지·수평',clear:'슬라이드가 평평하게 놓여 있고 홀더도 흔들리지 않아요.'},
 {title:'조명 이력',clear:'이 시야를 오래 비추거나 반복해서 촬영한 기록이 없어요.'},
 {title:'절편·보관 기록',clear:'저배율 사진에서 조직은 온전하고 보관 기록도 양호해요.'},
 {title:'채널·대조군',clear:'채널 설정이 기록과 일치하고 대조군도 예상대로 보여요.'},
 {title:'광원 상태',clear:'기록에 레이저 출력 경고가 없고 비교 영상에서도 밝기가 일정해요.'},
 {title:'XY 이동 기록',clear:'이동 명령이 끝난 뒤 스테이지의 XY 위치가 그대로예요.'}
];

const faultCatalog={
 dirt:{
  name:'먼지·물때',symptom:'시야가 뿌옇고 작은 점들이 반짝여요.',check:0,
  finding:'밀봉된 커버글라스 바깥쪽에 마른 물방울 자국과 작은 알갱이가 보여요.',
  hint:'조직보다 바깥에 있는 유리부터 살펴볼까요?',
  actions:['바깥 유리만 렌즈 페이퍼로 살살 닦기','화면의 검은색 기준만 높이기','얼룩이 있는 곳을 꾹 눌러 닦기'],
  why:'유리 위 입자가 빛을 흩뜨려요. 조직이 뭉개지지 않게 누르거나 노출된 조직을 닦지 않아요.',
  after:'바깥 유리를 닦은 뒤 얼룩과 반짝이던 점이 사라졌어요.'
 },
 contact:{
  name:'렌즈 접촉 의심',symptom:'시야 전체가 흐려서 구조가 거의 보이지 않아요.',check:1,
  finding:'옆에서 보니 렌즈 끝이 유리에 닿은 듯해요. 조작을 멈춘 채 간격을 확인해야 해요.',
  hint:'초점을 더 움직이지 말고 렌즈와 유리 사이를 살펴보세요.',
  actions:['조작을 멈춘 채 담당자에게 안전 점검 요청하기','저장된 사진의 밝기만 높이기','미리보기에서 채널 색상만 바꾸기'],
  why:'유리와 렌즈가 직접 닿으면 둘 다 손상될 수 있어요. 담당자가 확인하기 전까지 움직이거나 촬영하지 않아요.',
  after:'담당자가 장비와 표본을 점검하고 안전한 간격을 확보했어요.'
 },
 loose:{
  name:'스테이지 흔들림',symptom:'같은 구조가 어긋나서 두 겹으로 보여요.',check:2,
  finding:'같은 Z에서 찍은 사진마다 구조의 위치가 달라요. 홀더 한쪽에 유격이 있어요.',
  hint:'같은 높이에서도 위치가 변한다면 무엇이 표본을 지탱하는지 확인해요.',
  actions:['담당자에게 홀더 고정과 스테이지 점검 요청하기','겹친 사진을 평균 내기','표시할 채널을 하나만 남기기'],
  why:'촬영 도중 표본이 움직이면 여러 위치의 상이 겹쳐요. 평균을 내도 흔들림은 남아요.',
  after:'담당자가 홀더를 고정한 뒤 같은 위치에서 상이 안정됐어요.'
 },
 bleach:{
  name:'국소 광퇴색',symptom:'초록색 신호가 한 곳만 동그랗게 비어 보여요.',check:3,
  finding:'처음 사진에는 초록색 구조가 있어요. 비어 보이는 원은 앞서 오래 비춘 범위와 일치해요.',
  hint:'어둡게 보이는 부분의 경계를 이전 조명 범위와 비교해요.',
  actions:['해당 위치를 기록하고 빛을 받지 않은 동등한 시야로 옮기기','같은 사진의 초록색 표시만 밝게 하기','원 안쪽을 확대해서 보기'],
  why:'한 곳을 오래 비추면 그 부분의 형광이 약해져요. 이미 잃은 신호는 밝기를 올려도 돌아오지 않아요.',
  after:'처음 관찰하는 다른 시야에서는 초록색 구조가 이어져 보여요.'
 },
 fade:{
  name:'시야 전체 광퇴색',symptom:'시야 전반에서 초록색 신호가 희미해요.',check:3,
  finding:'같은 설정의 연속 사진을 보니 첫 장은 밝았고, 촬영을 거듭할수록 초록색이 약해졌어요.',
  hint:'첫 장부터 어두웠는지, 촬영을 반복하며 변했는지 확인해요.',
  actions:['반복 노출을 줄이고 빛을 받지 않은 동등한 시야로 바꾸기','마지막 사진의 감마만 조절하기','어두워진 사진끼리 평균 내기'],
  why:'반복 노출로 형광이 약해졌어요. 이미 잃은 정보는 복원할 수 없어 다음 시야의 노출을 줄여요.',
  after:'새 시야에서 짧게 관찰하니 초록색 구조가 뚜렷해요.'
 },
 tissue:{
  name:'조직 접힘·손상',symptom:'구조가 끊긴 곳 옆에 두껍고 밝은 띠가 보여요.',check:4,
  finding:'촬영 전 저배율 사진에서도 같은 자리에 틈이 있고, 옆에는 조직 두 층이 겹쳐 있어요.',
  hint:'촬영 전 절편의 전체 모양을 먼저 살펴보세요.',
  actions:['손상 범위를 기록하고 담당자와 온전한 비교 절편으로 교체하기','같은 사진의 대비만 줄이기','밝은 띠만 잘라서 확대하기'],
  why:'조직이 겹치면 밝아지고 찢어진 곳은 비어 보여요. 화면 설정으로 조직 모양을 되돌릴 수 없어요.',
  after:'비교 절편에서 구조가 끊기거나 겹치지 않고 이어져요.'
 },
 old:{
  name:'보관 중 형광 약화',symptom:'형광 신호가 약하고 밝기도 고르지 않아요.',check:4,
  finding:'오래전에 염색한 슬라이드예요. 같은 설정의 예전 사진은 밝지만 오늘은 첫 장부터 흐려요.',
  hint:'염색 시점과 보관 기록을 예전 사진과 대조해요.',
  actions:['담당자와 최근에 신호를 확인한 비교 슬라이드로 교체하기','같은 사진에서 색상표만 바꾸기','어두운 부분의 표시 범위만 좁히기'],
  why:'보관 중에도 형광이 약해질 수 있어요. 비교 표본을 같은 설정으로 보면 장비 문제인지 가늠할 수 있어요.',
  after:'교체한 비교 슬라이드에서는 같은 설정으로도 신호가 잘 보여요.'
 },
 antibody:{
  name:'항체 부적합',symptom:'초록색 채널에서 기대한 구조가 거의 안 보여요.',check:5,
  finding:'AF488 채널은 맞지만 양성 대조도 어두워요. 항체의 검증 대상과 표본의 종이 달라요.',
  hint:'신호가 나와야 하는 대조군과 항체의 검증 기록을 확인해요.',
  actions:['담당자와 검증된 항체를 쓴 양성 대조 슬라이드로 교체하기','기존 사진에서 초록색만 확대하기','화면 대비만 바꾸기'],
  why:'양성 대조에서도 신호가 약하면 표적이 없다고 결론 내리기 어려워요. 먼저 검출이 가능한지 확인해요.',
  after:'새 양성 대조에서 초록색 구조를 확인했어요. 원래 표본은 별도 검토가 필요해요.'
 },
 junk:{
  name:'비특이 신호·자가형광',symptom:'구조와 무관한 밝은 알갱이가 곳곳에 보여요.',check:5,
  finding:'표적을 염색하지 않은 대조군에도 비슷한 점이 보여요. 일부는 여러 채널에 겹쳐요.',
  hint:'대조군에서 같은 점이 보이는지 살펴보세요.',
  actions:['배경 신호를 기록하고 담당자와 배경이 낮은 비교 표본으로 교체하기','가장 밝은 점만 표적으로 세기','원본에서 점이 많은 부분만 잘라내기'],
  why:'자가형광이나 비특이 신호도 밝게 보여요. 점의 밝기만으로 표적과 배경을 구별하기 어려워요.',
  after:'새 비교 표본에서는 배경이 낮아 구조를 구분하기 쉬워졌어요.'
 },
 tilt:{
  name:'슬라이드 기울기',symptom:'한 시야에서 긴 대각선 띠만 선명해요.',check:2,
  finding:'슬라이드 한쪽이 홀더에 걸려 들떠 있어요. 같은 Z로 돌아오면 선명한 띠도 제자리로 와요.',
  hint:'Z를 달리한 사진에서 띠가 어느 방향으로 이동하는지 보세요.',
  actions:['담당자에게 슬라이드가 홀더에 평평하게 놓이도록 요청하기','가장 밝은 띠만 확대하기','한 단면의 표시 밝기만 높이기'],
  why:'기울어진 얇은 절편과 촬영면이 만나는 곳만 길게 보여요. Z에 따라 선명한 위치가 달라져요.',
  after:'담당자가 수평을 맞춘 뒤 같은 단면에서 양쪽 구조가 함께 보여요.'
 },
 laser:{
  name:'레이저 출력 불안정',symptom:'초록 채널에만 밝기가 뚝 떨어진 가로줄이 보여요.',check:6,
  finding:'한 채널의 줄 위치가 프레임마다 바뀌고, 그 시간에 해당 레이저의 출력 경고가 기록됐어요.',
  hint:'어느 채널에 줄이 생겼는지, 그 시각의 장비 경고가 무엇인지 대조해 보세요.',
  actions:['촬영을 멈추고 원본과 출력 경고를 담당자에게 전달하기','어두운 줄이 사라지도록 표시 대비만 높이기','같은 조건으로 촬영을 반복하며 평균 내기'],
  why:'이 상황에서는 줄이 생긴 시각과 출력 경고가 일치해요. 사진 한 장만으로 레이저 이상을 단정하지 않아요.',
  after:'담당자가 광원을 점검한 뒤 비교 영상에서 밝기가 고르게 나타나요.'
 },
 drift:{
  name:'스테이지 이동 지속',symptom:'핵과 세포 가지가 한 방향으로 길게 끌려 보여요.',check:7,
  finding:'조이스틱에서 손을 뗐고 이동 명령도 끝났는데, 같은 시야의 XY 좌표가 한 방향으로 계속 바뀌어요.',
  hint:'선명한 띠의 위치가 변하는지, 시야 전체가 한쪽으로 움직이는지 살펴보세요.',
  actions:['촬영을 중지하고 이동이 멈추지 않으면 담당자에게 점검 요청하기','평균 횟수만 늘려 다시 촬영하기','초점만 바꾸면서 같은 곳을 계속 촬영하기'],
  why:'이 상황에서는 촬영 중 스테이지가 계속 이동했어요. 한쪽으로 이어진 잔상과 XY 좌표 변화를 함께 확인해요.',
  after:'점검 후 XY가 고정되자 핵과 세포 가지가 더 이상 끌리지 않아요.'
 }
};

// The challenge uses the gallery's paired images and the bench's case notes.
// Its deck, answers and score are private to this page, separate from all
// guided practice, the case index and any live free-practice incident.
function installCaseChallenge(){
 const btn=$('startChallenge'),caption=$('challengeInfo'),initial=caption.textContent;
 const names=Object.keys(faultCatalog),levels=['아래','가운데','위'];
 const similar={
  dirt:['junk','contact','bleach'],contact:['loose','tilt','dirt'],loose:['drift','tilt','contact'],
  bleach:['fade','tissue','antibody'],fade:['laser','old','antibody'],tissue:['tilt','bleach','dirt'],
  old:['fade','antibody','laser'],antibody:['laser','old','fade'],junk:['dirt','tissue','old'],
  tilt:['loose','drift','tissue'],laser:['fade','antibody','loose'],drift:['loose','tilt','laser']
 };
 let bag=[],items=[],index=0,review=false;
 function shuffled(list){
  const a=list.slice();
  for(let i=a.length-1;i>0;i--){
   const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];
  }
  return a;
 }
 function drawFive(){
  const keys=[];
  while(keys.length<5){
   if(!bag.length)bag=shuffled(names);
   // A new deck may begin mid-quiz. Keep all five questions distinct.
   const next=bag.findIndex(k=>!keys.includes(k));
   keys.push(bag.splice(next,1)[0]);
  }
  return keys;
 }
 function start(keys,repeat=false){
  review=repeat;index=0;
  items=keys.map(key=>({
   key,causes:shuffled([key,...similar[key]]),actions:shuffled([0,1,2]),
   cause:null,action:null,pick:null,plane:1,normal:false,notes:false
  }));
  render();
 }
 const points=q=>(q.cause===q.key?10:0)+(q.action===0?10:0);
 const score=()=>items.reduce((s,q)=>s+points(q),0);
 const name=k=>faultCatalog[k].name;
 function heading(label){
  return '<div class="huntHeader"><b>'+label+'</b><div class="huntMarks" aria-hidden="true">'+items.map((q,i)=>
   '<i class="'+(q.action!==null?(points(q)===20?'full':'partial'):i===index?'now':'')+'"></i>').join('')+
   '</div><b class="huntScore">'+score()+' / '+(20*items.length)+'점</b></div>';
 }
 const verdict=(ok,answer)=>'<div class="huntVerdict '+(ok?'right':'miss')+'">'+
  (ok?'✓ 정답 · +10점':'다시 확인 · 0점')+'<b>'+answer+'</b></div>';
 function focusStep(){
  const el=$('huntStep');
  if(!el)return;
  el.focus({preventScroll:true});
  if(el.getBoundingClientRect().bottom>$('dialog').getBoundingClientRect().bottom-105)
   el.scrollIntoView({block:'start'});
 }
 function render(){
  if(index===items.length)return results();
  const q=items[index],c=faultCatalog[q.key],cause=q.cause===null,done=q.action!==null;
  const options=cause?q.causes:q.actions;
  const label=(review?'오답 재도전':'문제')+' '+(index+1)+' / '+items.length;
  caption.textContent='이어서 풀기 · '+label+' · '+score()+'점';
  const task=cause?'어떤 원인이 가장 의심되나요?':done?'이 상황에서 기억할 점':'어떻게 대처할까요?';
  const photo='<div class="fxField">'+
   '<canvas id="huntImage" width="352" height="352"></canvas>'+
   '<div class="fxBar"><b id="huntView"></b><button type="button" id="huntCompare"></button></div>'+
   (q.key==='tilt'?'<div class="fxZ" aria-label="Z 단면 비교" role="group">Z'+levels.map((s,i)=>'<button type="button" id="huntZ'+i+'">'+s+'</button>').join('')+'</div>':'')+
   (q.key==='bleach'?'<div class="fxSmall" id="huntMark">회색 원은 빛을 비춘 범위를 표시해요.</div>':'')+
   '</div>';
  const info='<details class="huntClue" id="huntClue"'+(q.notes?' open':'')+'><summary>점검 기록</summary><p>'+c.finding+'</p></details>';
  const answers=options.map((v,i)=>'<button type="button" id="huntPick'+i+'" aria-pressed="'+(q.pick===v)+'"><span>'+
    'ABCD'[i]+'</span>'+(cause?name(v):c.actions[v])+'</button>').join('');
  const panel='<div class="fxPanel"><div class="huntSymptom">'+c.symptom+'</div>'+
   (done?'':info)+
   '<h4 id="huntStep" tabindex="-1">'+task+'</h4>'+
   (cause?'':verdict(q.cause===q.key,'원인 · '+c.name))+
   (done?verdict(q.action===0,'대처 · '+c.actions[0])+
     '<p class="huntWhy">'+c.why+'</p><p class="huntAfter">'+c.after+'</p>':
    '<div class="huntAnswers '+(cause?'fxGrid':'fxActions')+'" role="group" aria-labelledby="huntStep">'+answers+'</div>')+
   '<button type="button" class="fxMain" id="huntSubmit" '+(!done&&q.pick===null?'disabled':'')+'>'+
    (done?(index===items.length-1?'결과 보기':'다음 문제 →'):cause?'원인 확인':'대처법 확인')+'</button></div>';
  sheet('트러블슈팅 퀴즈','<div class="fxBoard hunt">'+heading(label)+
   '<div class="fxColumns">'+photo+panel+'</div><div class="huntPrompt">'+
   (index===0&&cause?'원인과 대처법을 맞히면 각각 10점이에요. 점검 기록은 감점 없이 열어 볼 수 있어요.':
    '가상 사례예요. 창을 닫아도 이 페이지에서 이어서 풀 수 있어요.')+'</div></div>');
  function paint(){
   const title=q.normal?'정상 예시':'문제 사진';
   const canvas=$('huntImage');
   paintCase(canvas,q.key,q.normal,q.plane-1);
   canvas.setAttribute('aria-label',title+(q.key==='tilt'?' · Z '+levels[q.plane]:'')+(q.normal?'':' · '+c.symptom));
   $('huntView').textContent=title;
   $('huntCompare').textContent=q.normal?'문제 사진 보기':'정상 예시 보기';
   $('huntCompare').setAttribute('aria-pressed',String(q.normal));
   if(q.key==='bleach')$('huntMark').hidden=q.normal;
   if(q.key==='tilt')levels.forEach((_,i)=>$('huntZ'+i).setAttribute('aria-pressed',String(q.plane===i)));
  }
  paint();
  $('huntCompare').onclick=()=>{q.normal=!q.normal;paint()};
  if(q.key==='tilt')levels.forEach((_,i)=>$('huntZ'+i).onclick=()=>{q.plane=i;paint()});
  if(!done){
   const clue=$('huntClue');
   clue.ontoggle=()=>{if(clue.isConnected)q.notes=clue.open};
   options.forEach((v,i)=>$('huntPick'+i).onclick=()=>{
    q.pick=v;
    options.forEach((option,j)=>$('huntPick'+j).setAttribute('aria-pressed',String(option===v)));
    $('huntSubmit').disabled=false;
   });
  }
  const submit=$('huntSubmit');
  submit.onclick=()=>{
   if(submit!==$('huntSubmit')||(!done&&q.pick===null))return;
   submit.disabled=true;
   if(done)index++;
   else{
    q.notes=$('huntClue').open;
    if(cause)q.cause=q.pick;else q.action=q.pick;
    q.pick=null;
   }
   render();
   if(!done)focusStep();
  };
 }
 function results(){
  const missed=items.filter(q=>points(q)<20).map(q=>q.key);
  caption.textContent=initial;
  const rows=items.map((q,i)=>{
   const c=faultCatalog[q.key],ok=points(q)===20;
   return '<details class="huntReview"><summary><span>'+(i+1)+'. '+c.name+'</span><b class="'+(ok?'right':'miss')+'">'+points(q)+' / 20점</b></summary>'+
    '<div><p>'+c.symptom+'</p>'+
    (q.cause===q.key?'':'<p>선택한 원인 · '+name(q.cause)+'</p>')+
    (q.action===0?'':'<p>선택한 대처 · '+c.actions[q.action]+'</p>')+
    '<p><strong>단서</strong> '+c.finding+'</p><p><strong>대처</strong> '+c.actions[0]+'</p></div></details>';
  }).join('');
  sheet('트러블슈팅 퀴즈 · 결과','<div class="fxHub hunt">'+heading(review?'오답 재도전':'최종 점수')+
   '<h4 tabindex="-1" id="huntStep">'+(missed.length?items.length+'문제 중 '+(items.length-missed.length)+'문제에서 원인과 대처법을 모두 맞혔어요.':'모든 원인과 대처법을 맞혔어요!')+'</h4>'+
   '<p class="fxSmall">항목을 펼치면 내가 고른 오답과 해결 방법을 볼 수 있어요.</p>'+rows+
   '<div class="huntEnd">'+(missed.length?'<button type="button" id="huntRetry">틀린 문제 '+missed.length+'개 다시 풀기</button>':'')+
   '<button type="button" id="huntNew" class="fxMain">새 퀴즈 풀기</button></div><button type="button" class="fxLink" id="huntExit">첫 화면으로</button></div>');
  if(missed.length)$('huntRetry').onclick=()=>start(shuffled(missed),true);
  $('huntNew').onclick=()=>start(drawFive());
  $('huntExit').onclick=()=>$('dialog').close();
  focusStep();
 }
 btn.onclick=()=>{
  if(job||!home.open)return;
  if(!items.length||index===items.length)start(drawFive());
  else render();
 };
}
installCaseChallenge();

// The free bench owns the current incident. Only a snapshot of its optical
// parameters travels with each saved document, including uncached Z planes.
const FaultGame=(()=>{
 const keys=casesLab.map(v=>v.key),greenOnly=['bleach','fade','antibody','laser'];
 const replace=['bleach','fade','old','tissue','antibody','junk'];
 const found=new Set(),button=$('faultBtn');
 let damagedSlides=0;
 let enabled=true,incident=null,round=null,solved=0,tried=0,skips=0;
 let bag=[],previous='',specimen=0,remaining=0,shots=0,limit=0,last=null;
 const freeMode=()=>!lesson&&first<0;
 const blocked=()=>incident?.key==='contact';
 const empty=()=>!home.open&&!$('intro').open&&!$('dialog').open&&!document.hidden;
 function shuffle(input){
  const a=input.slice();
  for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}
  return a;
 }
 function arm(){
  last=null;shots=0;
  remaining=solved+skips+damagedSlides?18+Math.random()*17:7+Math.random()*7;
  limit=(solved+skips+damagedSlides?2:1)+Math.floor(Math.random()*2);
 }
 function choose(cfg=setup){
  const green=cfg.enabled[1]&&cfg.settings[1].laser>0&&(look.single?look.index===1:look.shown[1]);
  const fits=k=>green||!greenOnly.includes(k);
  if(!bag.some(fits))bag=shuffle(keys);
  let i=bag.findIndex(k=>fits(k)&&k!==previous);
  if(i<0)i=bag.findIndex(fits);
  return bag.splice(i,1)[0];
 }
 function sync(){
  button.hidden=!freeMode();
  $('workspace').inert=!!blocked();
  $('openPad').disabled=!!blocked();
  $('finishLab').disabled=!!blocked();
  if(!freeMode())return;
  button.dataset.state=incident?'alert':enabled?'on':'off';
  if(incident?.key==='crush'){
   button.textContent='손상 확인';
   $('taskNum').textContent='자유 연습 · 압박 손상';
   $('goal').textContent='누른 곳의 조직이 뭉개졌어요. 손상을 확인하고 비교 절편으로 교체하세요.';
   return;
  }
  button.textContent=incident?(blocked()?'안전 점검':'원인 찾기'):'돌발 상황 '+(enabled?'ON':'OFF');
  $('taskNum').textContent=incident?'돌발 상황 · '+String(tried).padStart(2,'0'):'자유 연습'+(solved?' · 해결 '+solved+'건':'');
  $('goal').textContent=incident?faultCatalog[incident.key].symptom+(blocked()?' 안전을 위해 조작을 멈췄어요.':' 원인을 찾아보세요.'):
   enabled?'촬영 중 이상이 생기면 직접 점검해 보세요.':'자동 발생을 껐어요. 원하는 설정으로 촬영해 보세요.';
 }
 function enter(){if(!incident)arm();sync()}
 function leave(){
  // Never carry an incident or a replacement specimen into a guided task.
  incident=round=null;specimen=0;last=null;button.hidden=true;
  $('workspace').inert=false;$('openPad').disabled=$('finishLab').disabled=false;
  if(current?.temp&&(current.cfg.fault||current.cfg.specimen))current=docs.find(v=>v.ref);
 }
 function stamp(cfg){
  if(freeMode()){
   if(incident)cfg.fault={...incident};
   if(specimen)cfg.specimen=specimen;
  }
  return cfg;
 }
 function freeze(){
  endDrive();stopHold();haltPlayback();closeDesk();
  if($('workspace').classList.contains('expanded'))expandImage();
  if(mode)stop();
 }
 function spawn(key,cfg=setup){
  if(!freeMode()||job||incident||!empty())return false;
  if(!key)key=choose(cfg);
  const [x,y]=stageXY(setup,activeTile(),plan.tiles?1-plan.overlap/100:1);
  incident={key,x,y,z:localFocus(),mag:setup.mag,stains:setup.stains?.slice(),seed:1+Math.floor(Math.random()*2147483646),phase:0};
  previous=key;tried++;
  round={seen:new Set(),selected:-1,step:0,miss:0,hint:false,plane:0,reference:false,actions:shuffle([0,1,2])};
  if(blocked()){
   freeze();
   if(setup.enabled.some(Boolean)){
    current=acquire(stamp({...setup}),'live');refresh();thumbs();render();
   }
  }
  sync();
  toast(blocked()?'자동 정지 · 안전 점검을 열어 주세요.':'돌발 상황 · 화면 위의 원인 찾기를 눌러 보세요.');
  return true;
 }
 function tick(){
  if(!freeMode()||!empty()||job||$('workspace').classList.contains('expanded')){last=null;return}
  const now=performance.now(),dt=last===null?0:clamp((now-last)/1000,0,2);
  last=now;
  if(incident)incident.phase+=dt;
  else if(enabled&&(remaining-=dt)<=0)spawn();
 }
 function beforeShot(cfg=setup){
  if(!freeMode())return true;
  if(!incident&&enabled&&shots>=limit)spawn(undefined,cfg);
  return !blocked();
 }
 function saved(d){
  if(!freeMode())return;
  if(!incident)shots++;
  else if(d.cfg.fault)incident.phase+=Math.min(15,d.timing?.seconds||1);
 }
 function btn(id,text,cls='',attrs=''){
  return '<button type="button" id="'+id+'" class="'+cls+'" '+attrs+'>'+text+'</button>';
 }
 function close(){$('dialog').close()}
 function toggleAuto(){
  enabled=!enabled;arm();sync();show();
 }
 function autoButton(){
  return btn('faultToggle','자동 발생 '+(enabled?'ON':'OFF'),'fxAuto','aria-pressed="'+enabled+'"');
 }
 function idle(){
  sheet('자유연습 · 돌발 상황','<div class="fxHub"><div class="fxBar"><strong>랜덤 트러블슈팅</strong>'+autoButton()+'</div>'+
   '<p>Live나 Continuous로 관찰하거나 여러 번 촬영하면 가끔 이상이 생겨요. 화면 위의 <b>원인 찾기</b>를 눌러 점검 기록을 살펴보세요.</p>'+
   '<div class="fxTotals"><div><b>'+found.size+' / '+keys.length+'</b>찾아낸 원인</div><div><b>'+solved+'건</b>해결</div><div><b>'+skips+'건</b>건너뜀</div></div>'+
   (found.size?'<p class="fxHistory">'+[...found].map(k=>'✓ '+faultCatalog[k].name).join('　')+'</p>':'')+
   (damagedSlides?'<div class="fxSmall">압박 손상으로 교체한 절편 '+damagedSlides+'개</div>':'')+
   btn('wipePractice','슬라이드 닦기 연습 <span>먼지·물때</span>','wipeEntry')+
   '<p class="fxSmall">기록은 이번 접속 동안만 남아요. 자동 발생을 꺼도 한 건씩 도전할 수 있어요.</p>'+
   '<div class="fxBar">'+btn('faultReturn','연습으로')+btn('faultNext','지금 한 건 시작 →','fxMain')+'</div></div>');
  $('wipePractice').onclick=startWipe;
  $('faultToggle').onclick=toggleAuto;$('faultReturn').onclick=close;
  $('faultNext').onclick=()=>{
   if(!setup.enabled.some(Boolean)){close();feedback('채널을 하나 이상 켜고 다시 시작해 주세요.');return}
   close();
   if(!spawn())return;
   if(!blocked()){if(!mode)start('live');else previewFrame()}
  };
 }
 // The inspector uses a virtual test series. Looking through it never
 // moves the stage, drives the focus or exposes the actual practice field.
 function image(id,fault,source,sample,delta=0){
  const n=256,cfg={...defaults(),x:source.x,y:source.y,mag:source.mag,z:source.z+delta,specimen:sample,enabled:source.stains||[true,true,true]};
  if(fault)cfg.fault=fault;
  const raw=capture(cfg,n,{x:0,y:0},cfg.z,1,source.seed);
  renderPlane({cfg,n,h:n,raw},ids,$(id),appearance());
  $(id).title='';
  if(fault?.key==='bleach'){
   // Match the two seeded offsets in faultOptics, with a centered test field.
   let seed=fault.seed|0;
   const next=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
   next();
   markExposure($(id),n*(.435+.13*next()),n*(.435+.13*next()),.25*n);
   $(id).title='회색 원은 빛을 오래 비춘 영역을 나타내는 설명용 표시예요.';
  }
 }
 function feedbackLine(message){
  const note=$('fxNotice');note.textContent=message;
  note.scrollIntoView?.({block:'nearest'});
 }
 const canvas=(id,alt)=>'<canvas id="'+id+'" width="256" height="256" aria-label="'+alt+'"></canvas>';
 function report(c,i){
  return i===c.check?c.finding:diagnosticChecks[i].clear;
 }
 function show(){
  if(job||!freeMode()||home.open||$('intro').open)return;
  freeze();
  if(!incident)return idle();
  if(incident.key==='crush')return damageReport();
  if(incident.key==='dirt'&&round.cleaning)return wipeAction();
  const a=incident,c=faultCatalog[a.key],r=round;
  const tabs=['단서 찾기','원인 선택','조치하기'];
  const steps='<div class="fxSteps">'+tabs.map((s,i)=>'<span '+(i===r.step?'aria-current="step"':'')+'>'+(i<r.step?'✓':i+1)+' '+s+'</span>').join('')+'</div>';
  const levels=['아래','가운데','위'];
  const scope='<div class="fxField">'+canvas('fxPhoto','점검용 가상 영상')+
   '<div class="fxBar"><b id="fxView"></b>'+btn('fxReference','기준 보기')+'</div>'+
   (blocked()?'<div class="fxSafe">자동 정지 · 촬영 및 이동 잠김</div>':'<div class="fxZ" role="group" aria-label="점검 영상 Z 단면">Z'+levels.map((l,i)=>btn('fxZ'+i,l)).join('')+'</div>')+
   '<div class="fxSmall">가상 점검 기록 · '+a.mag+'× · 표준 설정</div></div>';
  const checkButtons=diagnosticChecks.map((item,i)=>btn('inspect'+i,(r.seen.has(i)?'✓ ':'')+item.title,'','aria-pressed="'+(r.selected===i)+'"')).join('');
  const checks='<div class="fxGrid">'+checkButtons+'</div><div id="fxFindingText" class="fxFinding" role="status">'+(r.selected<0?'확인할 항목을 눌러 단서를 모으세요.':report(c,r.selected))+'</div>'+
   '<div class="fxBar">'+btn('fxHelp','힌트')+btn('toDiagnose','원인 선택 →','fxMain',r.seen.size?'':'disabled')+'</div>';
  const back=btn('fxBack','← 단서 다시 보기','fxLink');
  const diagnosis='<div class="fxGrid">'+keys.map((k,i)=>btn('cause'+i,faultCatalog[k].name)).join('')+'</div>'+back;
  const fix='<div class="fxFinding">✓ '+c.name+' · 어떤 조치를 할까요?</div><div class="fxActions">'+r.actions.map((a,i)=>btn('repair'+i,c.actions[a])).join('')+'</div>'+back;
  sheet('돌발 상황 '+String(tried).padStart(2,'0')+' · 현미경 점검',
   '<div class="fxBoard">'+steps+'<div class="fxColumns">'+scope+
    '<div class="fxPanel"><h4>'+c.symptom+'</h4>'+(r.step===0?checks:r.step===1?diagnosis:fix)+
    '<p id="fxNotice" role="status">'+(r.hint&&r.step===0?c.hint:'')+'</p></div></div>'+
   '<div class="fxBottom">'+autoButton()+btn('fxPass','이번 건 건너뛰기','fxLink')+'</div></div>');
  function paint(){
   image('fxPhoto',r.reference?null:a,a,specimen,r.plane*1.5);
   $('fxPhoto').setAttribute('aria-label',(r.reference?'기준':'이상')+' 영상 · '+levels[r.plane+1]);
   $('fxView').textContent=r.reference?'기준 영상':a.key==='bleach'?'회색 원 · 노출 범위':'이상 영상';
   $('fxReference').textContent=r.reference?'이상 보기':'기준 보기';
   $('fxReference').setAttribute('aria-pressed',String(r.reference));
   if(!blocked())levels.forEach((_,i)=>$('fxZ'+i).setAttribute('aria-pressed',String(r.plane===i-1)));
  }
  $('fxReference').onclick=()=>{r.reference=!r.reference;paint()};
  if(!blocked())levels.forEach((_,i)=>$('fxZ'+i).onclick=()=>{r.plane=i-1;paint()});
  paint();
  $('faultToggle').onclick=toggleAuto;
  $('fxPass').onclick=()=>finish(false);
  if(r.step===0){
   diagnosticChecks.forEach((_,i)=>$('inspect'+i).onclick=()=>{
    r.seen.add(i);r.selected=i;
    diagnosticChecks.forEach((ch,j)=>{
     $('inspect'+j).setAttribute('aria-pressed',String(j===i));
     $('inspect'+j).textContent=(r.seen.has(j)?'✓ ':'')+ch.title;
    });
    $('fxFindingText').textContent=report(c,i);
    $('toDiagnose').disabled=false;
   });
   $('fxHelp').onclick=()=>{r.hint=true;feedbackLine(c.hint)};
   $('toDiagnose').onclick=()=>{if(r.seen.size){r.step=1;show()}};
  }else{
   $('fxBack').onclick=()=>{r.step=0;show()};
   if(r.step===1)keys.forEach((k,i)=>$('cause'+i).onclick=()=>{
    if(!r.seen.has(c.check)){feedbackLine('아직 결정적인 단서가 없어요. 다른 항목도 점검해 보세요.');return}
    if(k!==a.key){
     r.miss++;feedbackLine('다시 생각해 볼까요? '+report(c,c.check));return;
    }
    r.step=2;show();
   });
   if(r.step===2)r.actions.forEach((v,i)=>$('repair'+i).onclick=()=>{
    if(a.key==='dirt'){
     if(v===0)return wipeAction();
     if(v===2)return crush();
    }
    if(v){r.miss++;feedbackLine('증상이 그대로예요. '+c.why);return}
    finish(true);
   });
  }
 }
 function finish(success){
  const a=incident,r=round;
  if(!a)return;
  const c=faultCatalog[a.key],prior=specimen,newField=replace.includes(a.key);
  if(success){solved++;found.add(a.key)}else skips++;
  if(newField||!success)specimen++;
  incident=round=null;arm();sync();
  if(current.temp&&setup.enabled.some(Boolean)){
   current=acquire(stamp({...setup}),'live');refresh();thumbs();render();
  }
  if(!success){close();toast('이번 건을 건너뛰고 연습 환경을 새로 준비했어요.');return}
  const resultLabel=newField?(a.key==='bleach'||a.key==='fade'?'새 시야':'비교 표본'):'조치 후';
  sheet('점검 완료 · '+c.name,'<div class="fxHub"><div class="fxCompare"><div>'+canvas('fxBefore','점검 전')+'점검 전</div><div>'+canvas('fxAfter',resultLabel)+resultLabel+'</div></div>'+
   '<h4>'+c.after+'</h4><p>'+c.why+'</p><div class="fxSmall">점검 '+r.seen.size+'곳 · 재시도 '+r.miss+'회 · '+(r.hint?'힌트 사용':'힌트 없이 해결')+'<br>가상 점검 결과예요. 이미 촬영한 문서는 그대로 남아요.</div>'+
   '<div class="fxBar"><strong>해결 '+solved+'건</strong>'+btn('faultDone','연습 계속 →','fxMain')+'</div></div>');
  image('fxBefore',a,a,prior);image('fxAfter',null,a,specimen);
  $('faultDone').onclick=close;
 }
 // The hold meter represents time, never hardware pressure. Touch, pen and
 // mouse share the same rules. Only the practice canvas accepts gestures.
 function wipeScreen(a,sample,complete){
  sheet('슬라이드 닦기 · 먼지와 물때',
   '<div class="fxBoard wipeBoard"><div class="fxColumns">'+
    '<div class="fxField"><div class="wipeGlass"><canvas width="256" height="256" id="wipeGlass" aria-label="가상 커버글라스. 가볍게 쓸어 닦으세요. 길게 누르면 조직이 손상됩니다."></canvas>'+
     '<span id="wipeTip" hidden></span></div><div class="wipeReadout"><span>닦기 진행률</span><b id="wipeCount">0%</b></div></div>'+
    '<div class="fxPanel"><h4>유리 위를 가볍게 쓸어보세요.</h4>'+
     '<p>손가락이나 마우스로 얼룩 위를 지나가세요. 한곳을 꾹 누르면 아래 조직이 뭉개질 수 있어요.</p>'+
     '<div class="wipeMeter"><div class="wipeReadout"><strong>가상 압력</strong><b id="wipeStatus" role="status">대기 중</b></div>'+
      '<div class="wipeTrack"><i id="wipeLevel"></i></div><div class="fxSmall">한곳에서 1.5초간 누르면 손상돼요. 경고가 뜨면 손을 떼세요.</div></div>'+
     '<div class="wipeKeys" role="group" aria-label="동작을 버튼으로 선택">'+btn('wipeGentle','살살 닦기','fxMain')+btn('wipeHard','꾹 누르기')+'</div>'+
     '<div class="fxSmall">드래그 대신 버튼으로도 연습할 수 있어요.</div></div></div>'+
    '<div class="wipeGuide">관찰을 멈춘 상태예요. 밀봉된 커버글라스 바깥면만 다뤄요. 노출된 조직이나 들뜬 유리는 닦지 않아요.</div></div>');
  image('wipeGlass',a,a,sample);
  const glass=$('wipeGlass'),tip=$('wipeTip'),g=glass.getContext('2d'),clean=createCanvas(256);
  const opt={...defaults(),x:a.x,y:a.y,mag:a.mag,z:a.z,specimen:sample,enabled:a.stains||[true,true,true]};
  renderPlane({cfg:opt,n:256,h:256,raw:capture(opt,256,{x:0,y:0},a.z,1,a.seed)},ids,clean,appearance());
  const cells=new Uint8Array(16*16),dlg=$('dialog'),status=$('wipeStatus'),level=$('wipeLevel');
  let count=0,id=null,timer=null,start=0,anchor,lastPoint,ended=false;
  const present=()=>!ended&&dlg.open&&$('wipeGlass')===glass;
  function meter(p,text){
   level.style.width=Math.round(p*100)+'%';
   level.dataset.warn=status.dataset.warn=String(p>=.4);
   if(status.textContent!==text)status.textContent=text;
  }
  function stopTouch(){
   clearInterval(timer);timer=null;
   const old=id;id=null;tip.hidden=true;
   if(old!==null&&glass.hasPointerCapture?.(old))glass.releasePointerCapture(old);
   if(!ended)meter(0,count?'계속 닦기':'대기 중');
  }
  function release(){stopTouch()}
  function cancel(){if(!dlg.open||$('wipeGlass')!==glass)dispose()}
  function dispose(){
   ended=true;stopTouch();
   dlg.removeEventListener?.('close',cancel);
   window.removeEventListener?.('blur',release);
   document.removeEventListener?.('visibilitychange',release);
  }
  function done(damaged,pt={x:.5,y:.5}){
   if(!present())return;
   dispose();complete(damaged,pt.x-.5,pt.y-.5);
  }
  function point(e){
   const box=glass.getBoundingClientRect();
   return {x:clamp((e.clientX-box.left)/box.width,0,1),y:clamp((e.clientY-box.top)/box.height,0,1)};
  }
  function cursor(p){
   tip.hidden=false;tip.style.left=(p.x*100)+'%';tip.style.top=(p.y*100)+'%';
  }
  function pressure(){
   if(!present()){dispose();return}
   if(id===null||document.hidden){stopTouch();return}
   const f=Math.min(1,(performance.now()-start)/1500);
   meter(f,f>=.4?'손을 떼세요!':'가볍게 이동');
   tip.dataset.warn=String(f>=.4);
   if(f>=1)done(true,anchor);
  }
  function brush(a,b){
   // Clip the clean reference to the actual path. Coverage counts each
   // location only once, so scrubbing the same spot never earns progress.
   const dx=b.x-a.x,dy=b.y-a.y,dd=dx*dx+dy*dy;
   if(dd<.00001)return;
   const angle=Math.atan2(dy,dx),r=.145;
   g.save();g.beginPath();
   g.arc(a.x*256,a.y*256,r*256,angle+Math.PI/2,angle+Math.PI*1.5);
   g.arc(b.x*256,b.y*256,r*256,angle-Math.PI/2,angle+Math.PI/2);
   g.closePath();g.clip();g.drawImage(clean,0,0);g.restore();
   for(let i=0;i<cells.length;i++)if(!cells[i]){
    const x=(i%16+.5)/16-a.x,y=((i>>4)+.5)/16-a.y;
    const k=clamp((x*dx+y*dy)/dd,0,1);
    if((x-k*dx)**2+(y-k*dy)**2<r*r){cells[i]=1;count++}
   }
   const pct=Math.min(100,Math.floor(count*100/176));
   $('wipeCount').textContent=pct+'%';
   if(pct===100)done(false);
  }
  glass.oncontextmenu=e=>e.preventDefault();
  glass.onpointerdown=e=>{
   if(!present()||id!==null||e.isPrimary===false||e.button!==0)return;
   e.preventDefault();id=e.pointerId;glass.setPointerCapture(id);
   lastPoint=anchor=point(e);start=performance.now();cursor(anchor);
   timer=setInterval(pressure,40);pressure();
  };
  glass.onpointermove=e=>{
   if(id!==e.pointerId||!present())return;
   const p=point(e);
   if(Math.hypot(p.x-anchor.x,p.y-anchor.y)>.025){anchor=p;start=performance.now();pressure()}
   if(Math.hypot(p.x-lastPoint.x,p.y-lastPoint.y)>.008){
    cursor(p);brush(lastPoint,p);lastPoint=p;
   }
  };
  glass.onpointerup=e=>{if(id===e.pointerId){pressure();if(!ended)stopTouch()}};
  glass.onpointercancel=glass.onlostpointercapture=e=>{if(id===e.pointerId)stopTouch()};
  window.addEventListener('blur',release);
  document.addEventListener('visibilitychange',release);
  dlg.addEventListener('close',cancel);
  $('wipeGentle').onclick=()=>done(false);
  $('wipeHard').onclick=()=>done(true);
 }
 function showPressure(a,sample,replaceSlide){
  sheet('압박 손상 · 조직이 뭉개졌어요',
   '<div class="fxHub wipeDamage"><div class="fxCompare"><div>'+canvas('wipeBefore','닦기 전 얼룩이 있는 시야')+'닦기 전</div>'+
    '<div>'+canvas('wipeAfter','꾹 누른 자리에 손상된 조직')+'꾹 누른 뒤</div></div>'+
    '<h4>얼룩은 사라졌지만, 조직도 눌렸어요.</h4>'+
    '<p>누른 자리에서 구조가 찌그러지고 신호가 끊겼어요. 다시 닦거나 초점을 조절해도 원래대로 돌아오지 않아요.</p>'+
    '<div class="fxSmall">손상된 위치를 기록하고 담당자와 상의해 비교 절편을 사용하세요.</div>'+
    '<div class="fxBar">'+btn('wipeView',replaceSlide?'손상된 시야 보기':'다시 닦아 보기')+btn('wipeReplace',replaceSlide?'기록 후 비교 절편으로 교체':'증상 목록','fxMain')+'</div></div>');
  image('wipeBefore',{...a,key:'dirt'},a,sample);
  image('wipeAfter',a,a,sample);
  $('wipeView').onclick=replaceSlide?close:wipeDemo;
  $('wipeReplace').onclick=replaceSlide||caseList;
 }
 function wipeDemo(){
  const a={key:'dirt',x:0,y:0,z:virtualFocus(0,0),mag:20,seed:8175,phase:0};
  wipeScreen(a,0,(damaged,u,v)=>{
   if(damaged)return showPressure({...a,key:'crush',u,v},0,null);
   sheet('슬라이드 닦기 · 완료','<div class="fxHub"><div class="fxCompare"><div>'+canvas('fxBefore','먼지·물때')+'닦기 전</div><div>'+canvas('fxAfter','깨끗해진 시야')+'닦은 뒤</div></div>'+
    '<h4>조직은 그대로, 유리만 깨끗해졌어요.</h4><div class="fxBar">'+btn('wipeAgain','다시 연습')+btn('wipeReturn','증상 목록','fxMain')+'</div></div>');
   image('fxBefore',a,a,0);image('fxAfter',null,a,0);
   $('wipeAgain').onclick=wipeDemo;$('wipeReturn').onclick=caseList;
  });
 }
 function updateField(){
  if(!setup.enabled.some(Boolean))return;
  current=acquire(stamp({...setup}),'live');
  if(!visible(current).length){
   look.index=setup.enabled.findIndex(Boolean);
   look.shown[look.index]=true;
  }
  refresh();thumbs();render();
 }
 function wipeAction(){
  const a=incident;
  round.cleaning=true;
  wipeScreen(a,specimen,(damaged,u,v)=>{
   if(incident!==a)return;
   if(!damaged)return finish(true);
   crush(u,v);
  });
 }
 function crush(u=0,v=0){
  // Replace, never mutate, an incident already referenced by a photograph.
  incident={...incident,key:'crush',u,v};
  sync();updateField();damageReport();
 }
 function damageReport(){
  const a=incident;
  showPressure(a,specimen,()=>{
   if(incident!==a)return;
   const prior=specimen++;
   damagedSlides++;
   incident=round=null;arm();sync();updateField();
   sheet('비교 절편으로 교체했어요','<div class="fxHub"><div class="fxCompare"><div>'+canvas('fxBefore','압박 손상')+'손상된 절편</div><div>'+canvas('fxAfter','새 비교 절편')+'비교 절편</div></div>'+
    '<h4>손상된 절편을 기록하고 새 표본을 준비했어요.</h4><p>다음에는 유리 바깥면을 누르지 말고 가볍게 쓸어 주세요.</p>'+
    '<div class="fxSmall">압박 손상 '+damagedSlides+'건 · 이번 건은 해결 점수에 포함되지 않아요. 기존 사진은 그대로 남아요.</div>'+
    '<div class="fxBar">'+btn('wipeRetry','새 표본으로 다시 연습')+btn('faultDone','연습 계속 →','fxMain')+'</div></div>');
   image('fxBefore',a,a,prior);image('fxAfter',null,a,specimen);
   $('wipeRetry').onclick=startWipe;$('faultDone').onclick=close;
  });
 }
 function startWipe(){
  if(incident||job)return;
  if(!setup.enabled.some(Boolean)){close();feedback('채널을 하나 이상 켜고 다시 시작해 주세요.');return}
  close();
  if(spawn('dirt')){updateField();wipeAction()}
 }
 button.onclick=show;
 return {wipeDemo,enter,leave,tick,stamp,beforeShot,saved,show,spawn,blocked,pause:()=>{last=null},
  active:()=>incident,score:()=>solved,enabled:()=>enabled};
})();

// Both training benches share their virtual specimen, saved documents and
// stage. Only the software controls, commands and guided prompts change.
let las=false;
function programText(text){
 if(!las||typeof text!=='string')return text;
 return text.replaceAll('Start Experiment','Start').replaceAll('Set First','Begin').replaceAll('Set Last','End')
  .replaceAll('First','Begin').replaceAll('Last','End').replaceAll('Interval','Z-Step Size')
  .replaceAll('Find Focus','Autofocus').replaceAll('Processing','Process')
  .replaceAll('Range Indicator','Over/Under').replaceAll('Images and Documents','Projects')
  .replaceAll('Averaging','Frame Average').replaceAll('Scan Speed','Speed').replaceAll('Frame Size','Format')
  .replaceAll('Snap으로','Capture Image로').replaceAll('Snap은','Capture Image는')
  .replaceAll('Snap을','Capture Image를').replaceAll('Snap과','Capture Image와').replaceAll('Snap','Capture Image')
  .replaceAll('Track','Seq.').replaceAll('SF로','대기 모드로').replaceAll('SF · 대기','대기').replaceAll('SF','대기')
  .replaceAll('Locate','시야 찾기').replaceAll('ZEN Blue','LAS X')
  .replaceAll('Live나 Continuous로','Live로').replaceAll('Continuous','연속 보기');
}
const lasGuide='<div class="lasGuide"><h4>Leica · LAS X 공통 연습</h4>'+
 '<p><strong>Configuration</strong>에서 채널과 장비 상태를 살펴보세요. <strong>Acquire</strong>에서 시야 찾기와 Autofocus로 초점을 잡고 Acquisition으로 돌아와 촬영 조건을 정해요.</p>'+
 '<p><strong>Live</strong>는 미리보기예요. <strong>Capture Image</strong>는 현재 단면 한 장을 찍어요. 이 연습실의 SEQ에서는 선택한 순서 하나만 찍어요. <strong>Start</strong>는 켜 둔 모든 순서와 Z 범위, 타일을 촬영해요.</p>'+
 '<p><strong>XYZ</strong>로 바꾸면 Z-Stack이 켜져요. 양 끝을 Begin과 End로 지정하고 Z-Step Size를 정한 뒤 Start를 누르세요. 여러 구역은 Tile Scan을 켜고 시야별 Set Z를 기록해요.</p>'+
 '<p><strong>Projects</strong>에서 촬영한 문서를 열거나 Apply로 설정을 불러오세요. <strong>Process</strong>에서는 채널 분리와 PNG 내보내기, <strong>Quantify</strong>에서는 현재 영상의 채널별 수치를 확인해요.</p>'+
 '<p><strong>Surface · Spots</strong> · 3D 보기에서 Surface를 누르면 밝은 신호를 표면으로 만들어요. Spots는 DAPI 핵 후보를 찾아 세포 수를 추정해요. 밝기 기준과 예상 지름을 바꾸고 다시 세어 보세요. 점 검토에서 잘못 잡힌 점을 눌러 제외하거나 복원할 수 있어요. 이미지와 분석 채널은 따로 선택해요.</p><p><strong>Colocalization</strong> · DAPI, AF488, AF568을 함께 촬영하고 3D 보기에서 Coloc을 누르세요. 각 핵 주변의 두 색을 따로 판정해요. 이중 양성은 초록·빨강 양성 수에 각각 포함되고, 분모는 검토에서 제외한 핵을 뺀 DAPI 후보 수예요.</p><p><strong>피겨 만들기</strong> · 3D 보기에서 네 장의 사진과 전체 Z-stack 정량 그래프를 PNG나 SVG로 저장하세요. 스케일바는 가상 길이 또는 원본 픽셀 수로 표시하거나 숨길 수 있어요. Export ZIP으로 피겨·범례·정량 표를 묶어 저장해요. Figure legend에서 영문 범례를 복사할 수 있어요. 세 채널을 모두 촬영했다면 <strong>보고서 PDF</strong>를 눌러 실습자 이름과 함께 촬영 조건, 분석 결과, 그림과 범례를 저장하세요.</p>'+
 '<p><strong>3D 보기</strong> · 자유연습에서 XYZ를 선택하고 3D용 9장 설정을 누른 뒤 Start로 촬영하세요. 가운데 영상 위의 3D 탭을 누르면 손가락으로 돌려 볼 수 있어요.</p>'+
 '<p>자유연습의 돌발 상황은 원인 찾기로 점검할 수 있어요. 슬라이드 닦기 연습에서 유리를 오래 누르면 조직이 손상돼요. 조작 패드와 정리 순서는 연습용으로 두 장비가 공유해요.</p>'+
 '<small>LAS X 공통 기능을 단순화한 비공식 모형입니다. 실제 메뉴·검출기·수치는 설치에 따라 달라요. <a target="_blank" rel="noopener noreferrer" href="https://obc.bio.uci.edu/leica-sp8/">UC Irvine 사용 안내</a></small></div>';
function syncLas(){
 if(!las)return;
 $('lasNav').hidden=false;
 toggle($('lasAcquire'),currentView!=='process');
 $('lasStrip').hidden=currentView!=='acq';
 $('lasMode').value=plan.stack?'xyz':'xy';
 $('lasProjectCount').textContent=docs.length-1;
 const one=chosenSeq(),multi=setup.sequential&&channelCount(setup)>1;
 $('snap').title=multi?'현재 순서만 촬영 · '+channel[one]:'현재 Z 단면 촬영';
 $('lasHint').textContent=multi?'Capture Image · '+channel[one]+'만  /  Start · 전체 순서':'Capture Image · 한 단면  /  Start · 전체';
 $('padMedia').title=standSF?'가상 대기 모드':'침지 매질과 렌즈 안내';
}
function chosenSeq(){return setup.enabled[selected]?selected:setup.enabled.findIndex(Boolean)}
function selectInstrument(useLas){
 if(job||!home.open||las===useLas)return;
 las=useLas;
 document.body.classList.toggle('las',las);
 toggle($('chooseLas'),las);toggle($('chooseZen'),!las);
 $('lasNav').hidden=$('lasStrip').hidden=$('lasProject').hidden=$('lasSetup').hidden=!las;
 $('scopeTag').textContent=las?'LAS X 연습실':'ZEN Blue 연습실';
 $('scopeName').textContent=las?'LEICA · LAS X':'ZEISS · ZEN BLUE';
 document.title='Confocal Lab · '+$('scopeTag').textContent+' v0.14.6 (베타) | Hellomymouse';
 // Move the original controls to keep shortcuts, accessible state and all
 // existing click handlers, including the step-by-step onboarding targets.
 if(las){
  $('lasProcess').append($('processTab'));
  $('lasKeys').append($('live'),$('snap'),$('run'));
  $('expRow').append($('autoFocus'));
 }else{
  $('benchTabs').append($('processTab'));
  $('benchFly').append($('autoFocus'),$('live'),$('continuous'),$('snap'));
  $('expRow').append($('run'));
 }
 for(const el of all('[data-las-label]')){
  if(el.dataset.zenLabel===undefined)el.dataset.zenLabel=el.textContent;
  el.textContent=las?el.dataset.lasLabel:el.dataset.zenLabel;
 }
 for(const id of ['padSF','clearZ','goFirst','goLast','pixels']){
  const el=$(id);
  for(const attr of ['title','aria-label']){
   const old=el.getAttribute(attr);
   if(old){
    const key=attr==='title'?'startTitle':'startAria';
    el.dataset[key]??=old;
    el.setAttribute(attr,las?(id==='padSF'?'대기 모드':programText(el.dataset[key])):el.dataset[key]);
   }
  }
 }
 $('processTab').innerHTML=las?'Process':'<i>'+icon('layers')+'</i>Processing';
 $('locateTab').innerHTML='<i>'+icon('cross')+'</i>'+(las?'시야 찾기':'Locate');
 $('autoFocus').innerHTML='<i>'+icon('cross')+'</i>'+(las?'Autofocus':'Find Focus');
 $('run').innerHTML='<i>'+icon('play')+'</i>'+(las?'Start':'Start Experiment');
 $('snap').innerHTML='<i>'+icon('camera')+'</i>'+(las?'Capture Image':'Snap');
 if(!las)$('snap').title='Snap';
 $('findSample').innerHTML='<i>'+icon('cross')+'</i> '+(las?'Autofocus':'Find Focus')+' · 초점 찾기';
 $('reuse').innerHTML='<i>'+icon('rotate')+'</i> '+(las?'Apply':'Reuse');
 $('labDocs').innerHTML='<i>'+icon('folder')+'</i> '+(las?'Projects':'Images and Documents');
 $('padFocus').textContent=las?'Autofocus':'Find Focus';
 $('padSF').textContent=las?'대기':'SF';
 $('seq').textContent=las?'SEQ · 순차 촬영':'순차 촬영';
 $('setFirst').textContent=las?'Begin':'Set First';
 $('setLast').textContent=las?'End':'Set Last';
 $('acqGuide').innerHTML=las?'<b>Acquire</b> · LAS X 사용법 <span>ⓘ</span>':'<b>Acquisition</b> · 촬영 설정 알아보기 <span>ⓘ</span>';
 $('firstLast').textContent=las?'Begin / End':'First / Last';
 $('stepLabel').textContent=las?'Z-Step Size':'Interval';
 $('acqGuide').onclick=las?helpLas:cameraGuide;
 firstSteps=las?lasSteps:zenSteps;
 if(first>=0){
  $('taskNum').textContent=(first+1)+' / '+firstSteps.length+' · '+firstSteps[first][0];
  firstReady();
 }else if(lesson)taskUI();
 refresh();render();
}
function helpLas(){
 sheet('LAS X · 촬영과 분석',lasGuide,[['트러블슈팅',caseList],['촬영 원리',cameraGuide],['돌아가기',null,'primary']]);
}
function bindInstruments(){
 $('chooseLas').onclick=()=>selectInstrument(true);
 $('chooseZen').onclick=()=>selectInstrument(false);
 $('lasAcquire').onclick=()=>{setPanel('acq');page('acq')};
 $('lasMode').onchange=()=>{
  const box=$('zOn');box.checked=$('lasMode').value==='xyz';box.onchange({target:box});
 };
 for(const [id,fn] of [['lasConfig',lasConfig],['lasQuant',lasQuantify],['lasProject',lasProjects]]){
  $(id).onclick=()=>{
   if(job||FaultGame.blocked())return;
   endDrive();stopHold();haltPlayback();if(mode)stop();
   fn();
  };
 }
}

// LAS X practice panels use the same controls, raw measurements and saved frames as the main bench.
function lasConfig(){
 if(job||FaultGame.blocked())return;
 endDrive();stopHold();haltPlayback();
 const lines=[405,488,561];
 const lens=standSF?'대기 중 · 렌즈 선택 전':lensName(setup);
 const rows=ids.map(i=>
  '<button type="button" class="lasLine" id="lasLine'+i+'" style="--las-dye:'+colors[i]+'">'+
  '<span><b>'+channel[i]+'</b> '+lines[i]+' nm</span><span>Laser '+setup.settings[i].laser+'%</span>'+
  '<b id="lasState'+i+'"></b></button>').join('');
 sheet('Configuration · 장비 설정',
  '<div class="lasPanel"><div class="lasRow"><div><span class="lasCaption">Objective · 대물렌즈</span><h4>'+lens+'</h4></div>'+
  '<button type="button" id="lasLensHelp">침지 안내</button></div>'+
  '<p>'+(standSF?'컨트롤 패드에서 대물렌즈를 선택하면 관찰을 시작할 수 있어요.':lenses[setup.mag][2])+'</p>'+
  '<span class="lasCaption">Excitation · 가상 레이저와 채널</span>'+rows+
  '<p id="lasChannelStatus" role="status"></p>'+
  '<small>교육용 설정이에요. 실제 레이저와 화면 구성은 장비에 따라 달라요. '+
  '<a href="https://obc.bio.uci.edu/leica-sp8/" target="_blank" rel="noopener noreferrer">UC Irvine 사용 예시 ↗</a></small></div>',
  [['닫기'],['Acquire로',()=>{setPanel('acq');page('acq')},'primary']]);
 $('lasLensHelp').onclick=showLenses;
 function reflect(note){
  for(const i of ids){
   $('lasLine'+i).disabled=setup.stains?.[i]===false;
   $('lasLine'+i).setAttribute('aria-pressed',String(setup.enabled[i]));
   $('lasState'+i).textContent=setup.stains?.[i]===false?'미염색':setup.enabled[i]?'ON':'OFF';
  }
  const n=channelCount(setup);
  $('lasChannelStatus').textContent=note||(n?n+'개 채널 선택 · Acquire에서 레이저 출력과 검출기 이득을 조절해요.':'촬영할 채널을 하나 이상 선택하세요.');
 }
 for(const i of ids)$('lasLine'+i).onclick=()=>{
  if(job||FaultGame.blocked())return;
  if(mode&&setup.enabled[i]&&channelCount(setup)===1){
   reflect('미리보기에는 채널이 하나 이상 필요해요. 다른 채널을 먼저 켜세요.');return;
  }
  $('ch'+i).click();
  reflect();
 };
 reflect();
}

function lasQuantify(){
 if(job||FaultGame.blocked())return;
 endDrive();stopHold();haltPlayback();
 const d=current,px=d.n*d.h;
 const plane=d.series?.stack?(d.max?' · 최대 강도 투영':' · Z '+(d.k+1)+' / '+d.series.zs.length):'';
 const rows=ids.filter(i=>d.cfg.enabled[i]).map(i=>{
  const h=d.hist[i],m=d.stats[i];
  let total=0;
  for(let k=1;k<256;k++)total+=k*h[k];
  // Group four intensity levels per bar. Log counts keep the tails legible.
  const bins=Array.from({length:64},(_,k)=>Math.log1p(h[k*4]+h[k*4+1]+h[k*4+2]+h[k*4+3]));
  const scale=48/Math.max(1,...bins);
  const path=bins.map((v,k)=>v?'M'+(4*k+1)+' 49v-'+(v*scale).toFixed(2):'').join('');
  const sat=h[255]&&m.sat<.01?'&lt;0.01':m.sat.toFixed(2);
  return '<div class="lasMeasure" style="--las-dye:'+colors[i]+'"><div><b>'+channel[i]+'</b>'+
   '<svg viewBox="0 0 256 51" aria-hidden="true"><path stroke="currentColor" stroke-width="3" d="'+path+'"/></svg></div>'+
   '<div>평균<b>'+(total/px).toFixed(2)+'</b></div><div>P99.8<b>'+m.high+'</b></div>'+
   '<div>포화<b>'+sat+'%</b></div></div>';
 }).join('');
 sheet('Quantify · 신호 정량',
  '<div class="lasPanel"><span class="lasCaption">Intensity · 8 bit</span><h4>'+d.name+plane+'</h4>'+
  '<p>'+d.n+' × '+d.h+' px · '+px.toLocaleString('ko-KR')+'픽셀'+(d.temp?' · 미리보기 한 장':'')+'</p>'+
  (rows||'<p>이 화면에는 측정할 채널이 없어요.</p>')+
  '<p>화면에서 숨긴 채널도 촬영했다면 측정해요. 표시 밝기와 확대는 측정값을 바꾸지 않아요.</p>'+
  '<small>그래프는 밝기 0부터 255까지의 픽셀 수를 채널별 로그 눈금으로 표시해요. P99.8은 밝기의 99.8백분위수, 포화는 최댓값 255인 픽셀의 비율이에요.</small></div>',
  mode?[['다시 측정',lasQuantify],['닫기',null,'primary']]:[['닫기',null,'primary']]);
}

function lasProjects(){
 if(job||FaultGame.blocked())return;
 endDrive();stopHold();haltPlayback();
 if(docs.some(d=>!d.thumb))thumbs();
 const rows=docs.map((d,i)=>{
  const series=d.series?.stack?' · '+d.series.zs.length+' Z':'';
  const label=d.ref?'참고 영상':lensName(d.cfg);
  return '<div class="lasProject"><button type="button" id="lasOpen'+i+'"'+(d===current?' aria-current="true"':'')+'>'+
   '<canvas id="lasThumb'+i+'" width="66" height="66" aria-hidden="true"></canvas>'+
   '<span><b>'+d.name+'</b>'+label+' · '+channelCount(d.cfg)+'채널'+series+'</span></button>'+
   '<button type="button" id="lasApply'+i+'" aria-label="'+d.name+' 설정 적용 · Apply">Apply</button></div>';
 }).join('');
 sheet('Open projects · 촬영 문서',
  '<div class="lasPanel"><p>문서를 눌러 열어 보세요. <b>Apply</b>는 그 문서의 촬영 설정도 함께 불러와요.</p>'+
  '<div class="lasProjectList">'+rows+'</div>'+
  '<small>새로고침하면 문서가 사라져요. Export에서 선택한 채널과 Merge를 PNG나 ZIP으로 저장할 수 있어요. 원본 스택이나 LIF 프로젝트는 저장되지 않아요.</small></div>',
  [['닫기',null,'primary']]);
 docs.forEach((d,i)=>{
  if(d.thumb)$('lasThumb'+i).getContext('2d').drawImage(d.thumb,0,0);
  function load(apply){
   if(job||FaultGame.blocked())return;
   $('dialog').close();
   openDoc(d);
   if(apply)$('reuse').click();else setPanel('view');
  }
  $('lasOpen'+i).onclick=()=>load(false);
  $('lasApply'+i).onclick=()=>load(true);
 });
}

// A display copy for 3D only. Source planes, projections and measurements
// always stay at their acquired resolution. Each voxel is RGBA, X fastest.
const stackPackLimit=16*1024*1024,stackCacheLimit=2*stackPackLimit;
const stackPackState=new WeakMap(),stackVolumes=new Map();
let stackVolumeBytes=0;

function createStackVolume(d){
 const p=d?.series,sourceW=d?.n,sourceH=d?.h;
 if(!p?.stack||!Number.isSafeInteger(sourceW)||sourceW<=0||
    !Number.isSafeInteger(sourceH)||sourceH<=0||sourceW*sourceH>0xffffffff)return;
 const levels=p.mapped?p.relative:p.zs;
 if(!Array.isArray(levels)||levels.length<2||levels.length>640||levels.length!==p.zs?.length)return;
 // Keep acquisition order, even for descending ranges and short final steps.
 const zs=Array.from(levels),depth=zs.length;
 if(!zs.every(Number.isFinite))return;
 const area=Math.floor(stackPackLimit/(depth*4));
 const scale=Math.min(1,512/Math.max(sourceW,sourceH),Math.sqrt(area/(sourceW*sourceH)));
 let w=Math.max(1,Math.round(sourceW*scale)),h=Math.max(1,Math.round(sourceH*scale));
 if(w*h>area){
  if(w/sourceW>=h/sourceH)w=Math.floor(area/h);
  else h=Math.floor(area/w);
 }
 let data;
 try{data=new Uint8Array(4*w*h*depth)}catch{return}
 const vol={w,h,depth,sourceW,sourceH,zs,data};
 // Disjoint bins cover every pixel, including the last row and column.
 const edges=(n,m)=>Uint32Array.from({length:m+1},(_,i)=>Math.round(i*n/m));
 stackPackState.set(vol,{doc:d,seen:new Uint8Array(depth),count:0,
   xs:edges(sourceW,w),ys:edges(sourceH,h)});
 return vol;
}

function packStackPlane(vol,raw,k){
 const state=stackPackState.get(vol);
 if(!state||!Number.isInteger(k)||k<0||k>=vol.depth||state.seen[k]||
    !Array.isArray(raw)||raw.length!==3)return;
 const {w,h,sourceW,sourceH,data}=vol,{xs,ys}=state;
 if(data.length!==w*h*vol.depth*4)return;
 const pixels=sourceW*sourceH;
 for(const channel of raw){
  if(!(channel instanceof Uint8Array||channel instanceof Uint8ClampedArray)||channel.length!==pixels)return;
 }
 const [blue,green,red]=raw;
 let dest=k*w*h*4;
 if(w===sourceW&&h===sourceH){
  for(let i=0;i<pixels;i++){
   data[dest++]=red[i];data[dest++]=green[i];data[dest++]=blue[i];data[dest++]=255;
  }
 }else{
  // Blend the bin mean with a little peak intensity to retain thin features.
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const x0=xs[x],x1=xs[x+1],y0=ys[y],y1=ys[y+1];
   let r=0,g=0,b=0,rMax=0,gMax=0,bMax=0;
   for(let row=y0;row<y1;row++){
    const end=row*sourceW+x1;
    for(let i=row*sourceW+x0;i<end;i++){
     const ri=red[i],gi=green[i],bi=blue[i];
     r+=ri;g+=gi;b+=bi;
     if(ri>rMax)rMax=ri;
     if(gi>gMax)gMax=gi;
     if(bi>bMax)bMax=bi;
    }
   }
   const weight=.75/((x1-x0)*(y1-y0));
   data[dest++]=Math.round(weight*r+.25*rMax);
   data[dest++]=Math.round(weight*g+.25*gMax);
   data[dest++]=Math.round(weight*b+.25*bMax);
   data[dest++]=255;
  }
 }
 state.seen[k]=1;state.count++;
 return vol;
}

// The LRU is independent of readLayer's full-size frame cache. Canceled
// scans never enter it. Eviction leaves only the original document in docs.
function cacheStackVolume(d,vol){
 const state=stackPackState.get(vol);
 if(!state||state.doc!==d||state.count!==vol.depth||!vol.data.byteLength)return;
 const old=stackVolumes.get(d);
 if(old){stackVolumeBytes-=old.data.byteLength;stackVolumes.delete(d)}
 while(stackVolumeBytes+vol.data.byteLength>stackCacheLimit&&stackVolumes.size){
  const [key,expired]=stackVolumes.entries().next().value;
  stackVolumes.delete(key);stackVolumeBytes-=expired.data.byteLength;
 }
 stackVolumes.set(d,vol);stackVolumeBytes+=vol.data.byteLength;
 stackPackState.delete(vol);
 return vol;
}

function getStackVolume(d){
 const vol=stackVolumes.get(d);
 if(!vol)return;
 stackVolumes.delete(d);stackVolumes.set(d,vol);
 return vol;
}

// Software ray caster for browsers without volume texture support. All
// interpolations read the acquired channels and leave the stack untouched.
function renderStackCPU(canvas,vol,state,fast){
 const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height;
 if(!W||!H||!ctx)return;
 const image=ctx.createImageData(W,H),dst=image.data;
 const {w,h,depth,data,zs}=vol;
 const {right,down,eye,box,span,channels,threshold,density,clip,mip}=state;
 const [ex,ey,ez]=eye,[bx,by,bz]=box;
 const ax=bx*.5,ay=by*.5,az=bz*.5,high=bz*Math.min(1,clip)-az;
 if(!(clip>0)||threshold>=255||!channels.some(Boolean)){
  ctx.fillStyle='rgb(4,9,18)';ctx.fillRect(0,0,W,H);return;
 }
 const stride=4*w,slice=stride*h,wx=w/bx,hy=h/by;
 const sx=channels[0]/(255-threshold),sy=channels[1]/(255-threshold),sz=channels[2]/(255-threshold);
 const ix=Math.abs(ex)>1e-9?1/ex:0,iy=Math.abs(ey)>1e-9?1/ey:0,iz=Math.abs(ez)>1e-9?1/ez:0;
 const nx=ex>0?ax:-ax,ny=ey>0?ay:-ay,nz=ez>0?high:-az,fz=ez>0?-az:high;
 const px=span/H,px0=(1-W)*.5-(state.panX||0)/px,py0=(1-H)*.5*px-(state.panY||0);
 const rx=right[0]*px,ry=right[1]*px,rz=right[2]*px;
 // March from the frontmost intersection. Sort lookup distances along the
 // viewing direction, never reorder the data. Even a short last Z interval
 // is interpolated according to measured depth, in either acquisition order.
 const asc=zs[depth-1]>zs[0],reverse=(ez>=0)===asc;
 const sign=ez>=0?-1:1,full=Math.abs(zs[depth-1]-zs[0])||1;
 const positions=new Float64Array(depth),invGap=new Float64Array(depth);
 const offsets=new Int32Array(depth);
 for(let k=0;k<depth;k++){
  const i=reverse?depth-1-k:k;
  offsets[k]=i*slice;
  positions[k]=Math.abs(zs[i]-zs[reverse?depth-1:0])*bz/full;
  if(k)invGap[k-1]=1/(positions[k]-positions[k-1]||1);
 }
 const cross=Math.min(ex?bx/Math.abs(ex):Infinity,ey?by/Math.abs(ey):Infinity,ez?bz/Math.abs(ez):Infinity);
 const steps=Math.min((fast?48:160)/cross,Math.max(Math.abs(ex)*wx,Math.abs(ey)*hy,
  Math.abs(ez)*Math.max(1,depth-1)*(fast?1.25:2.5)/bz));
 const rgbLUT=new Float32Array(4097);
 for(let i=0;i<=4096;i++)rgbLUT[i]=Math.pow(i/4096,.83);
 // Interpolate intensity within the two adjacent planes before thresholding.
 for(let row=0,di=0;row<H;row++){
  const rowStep=py0+row*px,start=px0;
  let ox=rowStep*down[0]+start*rx,oy=rowStep*down[1]+start*ry,oz=rowStep*down[2]+start*rz;
  for(let col=0;col<W;col++,di+=4,ox+=rx,oy+=ry,oz+=rz){
   dst[di]=4;dst[di+1]=9;dst[di+2]=18;dst[di+3]=255;
   if((!ix&&Math.abs(ox)>ax)||(!iy&&Math.abs(oy)>ay)||(!iz&&(oz< -az||oz>high)))continue;
   const near=Math.min(ix?(nx-ox)*ix:Infinity,iy?(ny-oy)*iy:Infinity,iz?(nz-oz)*iz:Infinity);
   const far=Math.max(ix?(-nx-ox)*ix:-Infinity,iy?(-ny-oy)*iy:-Infinity,iz?(fz-oz)*iz:-Infinity);
   if(near<=far)continue;
   const length=near-far,count=Math.max(fast?6:12,Math.ceil(length*steps)),dl=length/count,t=near-.5*dl;
   let x=(ox+t*ex+ax)*wx-.5,y=(oy+t*ey+ay)*hy-.5,z=az+sign*(oz+t*ez);
   const dx=-ex*wx*dl,dy=-ey*hy*dl,dz=Math.abs(ez)*dl,tau=8*density*dl/bz;
   let rr=0,gg=0,bb=0,tr=1,k=0;
   // A side-on ray can enter anywhere in the stack.
   if(depth>2&&z>=positions[1]){
    let end=depth-1;
    while(k+1<end){const mid=(k+end)>>1;if(z>=positions[mid])k=mid;else end=mid}
   }
   for(let j=0;j<count;j++,x+=dx,y+=dy,z+=dz){
    while(k<depth-2&&z>positions[k+1])k++;
    const l=Math.min(Math.max(x,0),w-1),m=Math.min(Math.max(y,0),h-1);
    const a=l|0,b=m|0,u=l-a,v=m-b,f=(z-positions[k])*invGap[k];
    const p=a*4+b*stride,im=p+offsets[k],ip=p+offsets[depth===1?0:k+1];
    const du=a<w-1?4:0,dv=b<h-1?stride:0;
    const w0=(1-u)*(1-v),w1=u*(1-v),w2=(1-u)*v,w3=u*v;
    const r=sx?Math.max(0,
     (data[im]*w0+data[im+du]*w1+data[im+dv]*w2+data[im+dv+du]*w3)*(1-f)+
     (data[ip]*w0+data[ip+du]*w1+data[ip+dv]*w2+data[ip+dv+du]*w3)*f-threshold)*sx:0;
    const g=sy?Math.max(0,
     (data[im+1]*w0+data[im+du+1]*w1+data[im+dv+1]*w2+data[im+dv+du+1]*w3)*(1-f)+
     (data[ip+1]*w0+data[ip+du+1]*w1+data[ip+dv+1]*w2+data[ip+dv+du+1]*w3)*f-threshold)*sy:0;
    const bl=sz?Math.max(0,
     (data[im+2]*w0+data[im+du+2]*w1+data[im+dv+2]*w2+data[im+dv+du+2]*w3)*(1-f)+
     (data[ip+2]*w0+data[ip+du+2]*w1+data[ip+dv+2]*w2+data[ip+dv+du+2]*w3)*f-threshold)*sz:0;
    if(mip){rr=Math.max(rr,r);gg=Math.max(gg,g);bb=Math.max(bb,bl)}
    else{
     const peak=Math.max(r,g,bl);
     if(peak>0){
      const alpha=tr*(1-Math.exp(-peak*tau));
      rr+=alpha*r;gg+=alpha*g;bb+=alpha*bl;tr-=alpha;
      if(tr<.005)break;
     }
    }
   }
   // The tint matrix is linear, so apply it once after compositing.
   const gain=mip?4096*density:4096;
   dst[di]=4+251*rgbLUT[Math.min(4096,Math.round(gain*(rr+.24*bb+.12*gg)))];
   dst[di+1]=9+246*rgbLUT[Math.min(4096,Math.round(gain*(gg+.43*bb+.18*rr)))];
   dst[di+2]=18+237*rgbLUT[Math.min(4096,Math.round(gain*(bb+.36*gg+.20*rr)))];
  }
 }
 ctx.putImageData(image,0,0);
}

// Orthographic volume ray casting. Intersect the (optionally clipped) box in
// object coordinates, then march each ray from the viewer to its far side.
const stackVertex=`#version 300 es
void main(){
  vec2 p=vec2(gl_VertexID==1?3.0:-1.0, gl_VertexID==2?3.0:-1.0);
  gl_Position=vec4(p,0.0,1.0);
}`;
const stackFragment=`#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler3D volume;
uniform vec3 rightAxis,downAxis,eye,boxSize,channels,voxels;
uniform vec2 screenSize,pan;
uniform float span,threshold,density,clipZ,stepZ,rangeZ,direction,quality,stepLimit;
uniform bool mip;
out vec4 result;
const vec3 bg=vec3(4.,9.,18.)/255.;
vec3 tint(vec3 v){return vec3(v.r+.24*v.b+.12*v.g, v.g+.43*v.b+.18*v.r, v.b+.36*v.g+.2*v.r);}
float layerAt(float p){
  float d=(direction>0.?p:1.-p)*rangeZ;
  float k=voxels.z-2.;
  // Interval is uniform except for the possibly shorter final acquisition.
  float z=d<k*stepZ?d/stepZ:k+(d-k*stepZ)/max(.00001,rangeZ-k*stepZ);
  return (z+.5)/voxels.z;
}
void main(){
  vec2 uv=(gl_FragCoord.xy-screenSize*.5)*vec2(1.,-1.)*(span/screenSize.y)-pan;
  vec3 o=rightAxis*uv.x+downAxis*uv.y;
  vec3 inv=1./mix(-eye,vec3(1.e-7),lessThan(abs(eye),vec3(1.e-7)));
  vec3 a=(-.5*boxSize-o)*inv;
  vec3 b=(vec3(.5,.5,clipZ-.5)*boxSize-o)*inv;
  vec3 lo=min(a,b),hi=max(a,b);
  float begin=max(lo.x,max(lo.y,lo.z)),end=min(hi.x,min(hi.y,hi.z));
  if(begin>=end){result=vec4(bg,1.);return;}
  vec3 walk=abs(eye)*(end-begin)*voxels/boxSize;
  int steps=int(clamp(ceil(max(walk.x,max(walk.y,walk.z))*quality),12.,stepLimit));
  float ds=(end-begin)/float(steps);
  vec3 delta=-eye*ds/boxSize;
  vec3 p=.5+(o-eye*(begin+.5*ds))/boxSize;
  float transmission=1.;
  vec3 color=vec3(0.);
  for(int j=0;j<768;j++){
    if(j>=steps)break;
    vec3 raw=texture(volume,vec3(p.xy,layerAt(p.z))).rgb;
    vec3 v=clamp((raw-threshold)/(1.-threshold),0.,1.)*channels;
    if(mip)color=max(color,v);
    else{
      float alpha=1.-exp(-max(v.r,max(v.g,v.b))*density*8.*ds/boxSize.z);
      color+=transmission*alpha*tint(v);
      transmission*=1.-alpha;
      if(transmission<.005)break;
    }
    p+=delta;
  }
  if(mip)color=tint(color)*density;
  result=vec4(bg+(1.-bg)*pow(clamp(color,0.,1.),vec3(.83)),1.);
}`;
let stackGLCanvas;
function uploadStackGL(vol){
 const screen=stackGLCanvas??=createCanvas(1);
 const gl=screen.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false});
 if(!gl||gl.isContextLost()||Math.max(vol.w,vol.h,vol.depth)>gl.getParameter(gl.MAX_3D_TEXTURE_SIZE))return null;
 const program=gl.createProgram(),tex=gl.createTexture();
 function dispose(){
  gl.deleteTexture(tex);gl.deleteProgram(program);
  screen.width=screen.height=1;
 }
 try{
  for(const [type,source] of [[gl.VERTEX_SHADER,stackVertex],[gl.FRAGMENT_SHADER,stackFragment]]){
   const shader=gl.createShader(type);
   gl.shaderSource(shader,source);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){
    const message=gl.getShaderInfoLog(shader);gl.deleteShader(shader);throw Error(message);
   }
   gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const target=gl.TEXTURE_3D;
  gl.bindTexture(target,tex);
  for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R])gl.texParameteri(target,key,gl.CLAMP_TO_EDGE);
  for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(target,key,gl.LINEAR);
  gl.texImage3D(target,0,gl.RGBA8,vol.w,vol.h,vol.depth,0,gl.RGBA,gl.UNSIGNED_BYTE,vol.data);
  if(gl.getError()!==gl.NO_ERROR)throw Error('Stack texture allocation');
  const locations={},loc=k=>locations[k]??=gl.getUniformLocation(program,k);
  gl.uniform1i(loc('volume'),0);
  gl.uniform3f(loc('voxels'),vol.w,vol.h,vol.depth);
  const zs=vol.zs,extent=zs.at(-1)-zs[0];
  gl.uniform1f(loc('stepZ'),Math.abs(zs[1]-zs[0]));
  gl.uniform1f(loc('rangeZ'),Math.abs(extent));
  gl.uniform1f(loc('direction'),Math.sign(extent));
  function draw(canvas,state,fast){
   if(gl.isContextLost())throw Error('Context lost');
   const w=canvas.width,h=canvas.height;
   if(screen.width!==w||screen.height!==h){screen.width=w;screen.height=h}
   gl.viewport(0,0,w,h);
   gl.uniform2f(loc('screenSize'),w,h);
   gl.uniform2f(loc('pan'),state.panX,state.panY);
   gl.uniform3fv(loc('rightAxis'),state.right);
   gl.uniform3fv(loc('downAxis'),state.down);
   for(const k of ['eye','channels'])gl.uniform3fv(loc(k),state[k]);
   gl.uniform3fv(loc('boxSize'),state.box);
   gl.uniform1f(loc('span'),state.span);
   gl.uniform1f(loc('threshold'),state.threshold/255);
   gl.uniform1f(loc('density'),state.density);
   gl.uniform1f(loc('clipZ'),state.clip);
   gl.uniform1f(loc('quality'),fast?.72:1.35);
   gl.uniform1f(loc('stepLimit'),fast?100:768);
   gl.uniform1i(loc('mip'),+state.mip);
   gl.drawArrays(gl.TRIANGLES,0,3);
   if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('Volume draw failed');
   canvas.getContext('2d').drawImage(screen,0,0);
  }
  return {draw,dispose};
 }catch(e){dispose();throw e}
}

// Display state is separate from the selected document, 2D LUTs, projection
// and current slice. Local-Z mosaics are shown relative to each tile center.
// Detect in acquired signal, never in a projection or the rendered colors.
// Analysis coordinates are pixel indices, while Z retains recorded units.
function detectVolumeSpots(vol,{channel=0,threshold=55,diameter=9,zGap=2.5}={}){
 const {w,h,depth,zs,data}=vol,n=w*h,total=n*depth;
 const spots=[],result={spots,truncated:false};
 if(!Number.isInteger(channel)||channel<0||channel>2||!Number.isInteger(total)||total<1||
    total>4194304||data.length!==total*4||zs.length!==depth)throw RangeError('Invalid spot volume');
 const d=Math.max(2,Math.min(40,diameter)),gap=Math.max(.1,Math.min(10,zGap));
 const limit=Math.max(1,Math.min(255,threshold)),offset=2-channel;
 const r=Math.floor(d*.25),radius=Math.floor(d*.44);
 // Two separable box passes approximate a Gaussian. Normalize truncated
 // kernels at the edges and keep sub-byte values for comparing neighbours.
 const field=new Uint16Array(total),a=new Float32Array(n),b=new Float32Array(n);
 function blur(src,dst,length,lines,step,lineStep){
  for(let line=0,p=0;line<lines;line++,p+=lineStep){
   let sum=0;
   for(let j=0;j<r&&j<length;j++)sum+=src[p+j*step];
   for(let j=0;j<length;j++){
    if(j+r<length)sum+=src[p+(j+r)*step];
    if(j>r)sum-=src[p+(j-r-1)*step];
    dst[p+j*step]=sum/(1+Math.min(j,r)+Math.min(length-1-j,r));
   }
  }
 }
 // Sweep physical Z in ascending order for reproducible plateau tie breaks.
 const reverse=zs[0]>zs[depth-1],zAt=k=>zs[reverse?depth-1-k:k];
 const base=k=>((reverse?depth-1-k:k)*n)*4+offset;
 let max=0,min=255;
 for(let k=0;k<depth;k++){
  let high=0;
  for(let i=0,p=base(k);i<n;i++,p+=4){
   const v=data[p];a[i]=v;if(v>high)high=v;if(v<min)min=v;
  }
  if(high>max)max=high;
  if(high<limit)continue;
  if(r)for(let pass=0;pass<2;pass++){
   blur(a,b,w,h,1,w);blur(b,a,h,w,w,1);
  }
  for(let i=0,q=k*n;i<n;i++)field[q+i]=Math.round(a[i]*256);
 }
 if(max<limit||max===min)return result;
 // Within each plane a 2×2 block can contain at most one local maximum.
 // The volume packer bounds indices to 22 bits, leaving 10 for strength.
 const peaks=new Uint32Array(Math.ceil(w/2)*Math.ceil(h/2)*depth);
 let count=0;
 const support=Math.max(1,Math.ceil(256*limit*.6));
 for(let k=0;k<depth;k++){
  const before=k>0&&zAt(k)-zAt(k-1)<=gap+1e-8?k-1:k;
  const after=k+1<depth&&zAt(k+1)-zAt(k)<=gap+1e-8?k+1:k;
  for(let y=0;y<h;y++){
   const y0=Math.max(0,y-1),y1=Math.min(h-1,y+1);
   scan:for(let x=0,i=k*n+y*w;x<w;x++,i++){
    const v=field[i];
    if(v<support)continue;
    const x0=Math.max(0,x-1),x1=Math.min(w-1,x+1);
    for(let l=before;l<=after;l++)for(let row=y0;row<=y1;row++){
     const start=l*n+row*w;
     for(let j=start+x0;j<=start+x1;j++){
      if(field[j]>v||(field[j]===v&&j<i))continue scan;
     }
    }
    peaks[count++]=((1020-(v>>>6))<<22)|i;
   }
  }
 }
 peaks.subarray(0,count).sort();
 // Stronger maxima suppress nearby duplicates, including detections on
 // adjacent sections. A different peak outside the Z gap can share XY.
 const separation=.83*d,cols=Math.ceil(w/separation),rows=Math.ceil(h/separation);
 const grid=new Int32Array(cols*rows),next=new Int32Array(5000);
 function suppressed(x,y,z,distance2){
  const bx=Math.floor(x/separation),by=Math.floor(y/separation);
  for(let r=Math.max(0,by-1);r<=Math.min(rows-1,by+1);r++){
   for(let c=Math.max(0,bx-1);c<=Math.min(cols-1,bx+1);c++){
    for(let j=grid[r*cols+c]-1;j>=0;j=next[j]-1){
     const p=spots[j];
     if(Math.abs(z-p.z)<=gap+1e-8&&(x-p.x)**2+(y-p.y)**2<distance2)return true;
    }
   }
  }
  return false;
 }
 const half=Array.from({length:2*radius+1},(_,k)=>Math.floor(Math.sqrt(radius*radius-(k-radius)**2)));
 for(let t=0;t<count;t++){
  const i=peaks[t]&4194303,k=Math.floor(i/n),z=zAt(k);
  const cx=i%w,cy=Math.floor((i%n)/w),src=base(k);
  // Dense textures can yield thousands of small maxima within one
  // exclusion zone. Reject near duplicates before refining the center.
  if(radius&&suppressed(cx,cy,z,.49*separation*separation))continue;
  let mass=0,sx=0,sy=0,peak=0;
  for(let y=Math.max(0,cy-radius);y<=Math.min(h-1,cy+radius);y++){
   const width=half[y-cy+radius],end=Math.min(w-1,cx+width);
   for(let x=Math.max(0,cx-width);x<=end;x++){
    const raw=data[src+4*(y*w+x)];
    if(raw>peak)peak=raw;
    const weight=Math.max(0,raw-limit*.45)**2;
    mass+=weight;sx+=x*weight;sy+=y*weight;
   }
  }
  if(peak<limit||!mass)continue;
  const x=sx/mass,y=sy/mass,bx=Math.floor(x/separation),by=Math.floor(y/separation);
  if(suppressed(x,y,z,separation*separation))continue;
  if(spots.length>=5000){result.truncated=true;break}
  const key=by*cols+bx;
  next[spots.length]=grid[key];grid[key]=spots.push({x,y,z,peak});
 }
 return result;
}

// Segment an independent mask in ascending physical Z. Six-face connectivity
// keeps regions touching at only a corner separate. minSize is in grid voxels.
function createStackSurface(vol,{channel=0,threshold=60,minSize=20}={}){
 const {w,h,depth,zs,data}=vol,wh=w*h,total=wh*depth;
 if(!Number.isInteger(channel)||channel<0||channel>2||depth<2||zs.length!==depth||
    !(total>0)||total>4194304||data.length!==4*total)throw Error('Invalid stack surface');
 const cut=Math.max(1,Math.ceil(threshold)),keep=Math.max(1,Math.ceil(minSize));
 const mask=new Uint8Array(total),bounds=new Float64Array(depth+1);
 const asc=zs[0]<zs[depth-1],low=asc?zs[0]:zs[depth-1],range=Math.abs(zs[depth-1]-zs[0]);
 bounds[depth]=1;
 let occupied=0,last=0;
 for(let k=0;k<depth;k++){
  const plane=asc?k:depth-1-k,z=(zs[plane]-low)/range;
  if(!Number.isFinite(z)||(k&&z<=last))throw Error('Invalid Z ordering');
  if(k)bounds[k]=.5*(z+last);
  last=z;
  let offset=4*wh*plane+2-channel;
  for(let i=k*wh,end=i+wh;i<end;i++,offset+=4){
   if(data[offset]>=cut){mask[i]=1;occupied++}
  }
 }
 let count=0,voxels=0;
 if(occupied>=keep){
  // Each occupied voxel enters a queue once, even on a saturated stack.
  const list=new Uint32Array(occupied);
  for(let i=0;i<total;i++){
   if(mask[i]!==1)continue;
   let n=1;
   list[0]=i;mask[i]=2;
   for(let j=0;j<n;j++){
    const p=list[j],x=p%w,row=p%wh;
    if(x>0&&mask[p-1]===1){mask[p-1]=2;list[n++]=p-1}
    if(x+1<w&&mask[p+1]===1){mask[p+1]=2;list[n++]=p+1}
    if(row>=w&&mask[p-w]===1){mask[p-w]=2;list[n++]=p-w}
    if(row+w<wh&&mask[p+w]===1){mask[p+w]=2;list[n++]=p+w}
    if(p>=wh&&mask[p-wh]===1){mask[p-wh]=2;list[n++]=p-wh}
    if(p+wh<total&&mask[p+wh]===1){mask[p+wh]=2;list[n++]=p+wh}
   }
   if(n>=keep){count++;voxels+=n}
   else for(let j=0;j<n;j++)mask[list[j]]=0;
  }
 }else mask.fill(0);
 // For deep stacks, pack 32 layers per word to jump across empty Z runs.
 // Extra storage is bounded by the mask size / 8 plus a partial word.
 let words=null;
 if(depth>=40&&voxels){
  words=new Uint32Array(wh*Math.ceil(depth/32));
  for(let k=0;k<depth;k++){
   const target=(k>>>5)*wh,bit=1<<(k&31),src=k*wh;
   for(let i=0;i<wh;i++)if(mask[src+i])words[target+i]|=bit;
  }
 }
 return {w,h,depth,channel,count,voxels,mask,bounds,words};
}

// Cast parallel rays to the *first* exposed voxel face. A grid traversal
// follows all crossed faces, including the short final Z interval. No mesh,
// per-voxel geometry or copy of the original intensity array is retained.
function drawStackSurface(canvas,surface,state,fast=false){
 const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height;
 if(!W||!H||!ctx)return;
 const {w,h,depth,voxels,mask,bounds,words}=surface,wh=w*h;
 const {right,down,eye,box,span,clip=1,panX=0,panY=0}=state;
 if(!voxels||!(clip>0)){ctx.clearRect(0,0,W,H);return}
 const [bx,by,bz]=box,high=bz*Math.min(1,clip),px=span/H;
 const ix=eye[0],iy=eye[1],iz=eye[2];
 const sx=Math.abs(ix)<1e-9?0:ix>0?-1:1,sy=Math.abs(iy)<1e-9?0:iy>0?-1:1,sz=Math.abs(iz)<1e-9?0:iz>0?-1:1;
 const ax=sx?-1/ix:0,ay=sy?-1/iy:0,az=sz?-1/iz:0;
 const nx=sx>0?0:bx,ny=sy>0?0:by,nz=sz>0?0:high;
 const vx=bx/w,vy=by/h,dx=Math.abs(vx*ax),dy=Math.abs(vy*ay);
 const edges=Float64Array.from(bounds,f=>f*bz);
 const image=ctx.createImageData(W,H),rgba=image.data;
 // A one-pixel border permits uniform normal estimation on cropped views.
 const origin=1+Math.hypot(bx,by,bz);
 const stride=W+2,zbuf=new Float32Array((H+2)*stride);
 const x0=px*(1-W)*.5-panX,rx=px*right[0],ry=px*right[1],rz=px*right[2];
 for(let row=0;row<H;row++){
  const y0=px*(row+(1-H)*.5)-panY;
  let ox=bx*.5+x0*right[0]+y0*down[0],oy=by*.5+x0*right[1]+y0*down[1],oz=bz*.5+x0*right[2]+y0*down[2];
  for(let q=(row+1)*stride+1,end=q+W;q<end;q++,ox+=rx,oy+=ry,oz+=rz){
   if((!sx&&(ox<0||ox>bx))||(!sy&&(oy<0||oy>by))||(!sz&&(oz<0||oz>high)))continue;
   let t=Math.max(sx?(nx-ox)*ax:-Infinity,sy?(ny-oy)*ay:-Infinity,sz?(nz-oz)*az:-Infinity);
   const far=Math.min(sx?(bx-nx-ox)*ax:Infinity,sy?(by-ny-oy)*ay:Infinity,sz?(high-nz-oz)*az:Infinity);
   if(t>=far)continue;
   let x=Math.max(0,Math.min(w-1,((ox-ix*t)/vx)|0)),y=Math.max(0,Math.min(h-1,((oy-iy*t)/vy)|0));
   const z0=oz-iz*t;
   let k=0,hi=depth;
   while(k+1<hi){
    const mid=(k+hi)>>1;
    if(z0>edges[mid]||(z0===edges[mid]&&sz>=0))k=mid;else hi=mid;
   }
   let tx=sx?((x+(sx>0))*vx-ox)*ax:Infinity,ty=sy?((y+(sy>0))*vy-oy)*ay:Infinity;
   let tz=sz?(edges[k+(sz>0)]-oz)*az:Infinity;
   let p=x+w*y+wh*k;
   while(t<far){
    if(mask[p]){zbuf[q]=origin-t;break}
    if(tx<=ty&&tx<=tz){
     if((x+=sx)<0||x>=w)break;
     t=tx;tx+=dx;p+=sx;
    }else if(ty<=tz){
     if((y+=sy)<0||y>=h)break;
     t=ty;ty+=dy;p+=sy*w;
    }else if(words){
     // Find the first occupied slice in this word along the incoming ray.
     // If X or Y changes first, stop there and locate the new depth.
     const word=words[(k>>>5)*wh+x+w*y];
     const bits=word&(sz>0?(-1<<(k&31)):(0xffffffff>>>(31-(k&31))));
     const dst=(k&~31)+(sz>0?(bits?31-Math.clz32(bits&-bits):32):31-Math.clz32(bits));
     const jump=dst<0||dst>=depth?Infinity:(edges[dst+(sz<0)]-oz)*az;
     const stop=Math.min(tx,ty);
     if(Math.min(stop,jump)>=far)break;
     if(jump<stop){k=dst;t=jump}
     else{
      t=stop;
      if(tx<=ty){if((x+=sx)<0||x>=w)break;tx+=dx}
      else{if((y+=sy)<0||y>=h)break;ty+=dy}
      const z=oz-iz*t;
      let lower=Math.max(0,Math.min(k,dst)),upper=Math.min(depth,Math.max(k,dst)+1);
      while(lower+1<upper){
       const mid=(lower+upper)>>1;
       if(z>edges[mid]||(z===edges[mid]&&sz>=0))lower=mid;else upper=mid;
      }
      k=lower;
     }
     p=x+w*y+wh*k;
     tz=(edges[k+(sz>0)]-oz)*az;
    }else{
     if((k+=sz)<0||k>=depth)break;
     t=tz;tz=(edges[k+(sz>0)]-oz)*az;p+=sz*wh;
    }
   }
  }
 }
 // Estimate view-space normals from the visible depth map. Limit gradients
 // across silhouettes so occluded structures cannot dominate the lighting.
 const radius=fast?1:2,limit=px*radius*1.75,slope=.5/(radius*px);
 const reach=.5*(bx*Math.abs(ix)+by*Math.abs(iy)+bz*Math.abs(iz));
 for(let row=0,di=0;row<H;row++){
  const ry0=Math.min(radius,row+1,H-row)*stride;
  for(let col=0,q=(row+1)*stride+1;col<W;col++,q++,di+=4){
   const d=zbuf[q];
   if(!d)continue;
   const rx0=Math.min(radius,col+1,W-col);
   const l=Math.max(-limit,Math.min(limit,zbuf[q-rx0]-d)),r=Math.max(-limit,Math.min(limit,zbuf[q+rx0]-d));
   const u=Math.max(-limit,Math.min(limit,zbuf[q-ry0]-d)),b=Math.max(-limit,Math.min(limit,zbuf[q+ry0]-d));
   const x=(l-r)*slope,y=(u-b)*slope,n=1/Math.sqrt(1+x*x+y*y);
   const diffuse=Math.max(0,(.76-.4*x-.51*y)*n);
   const spec=Math.pow(Math.max(0,(.938-.214*x-.27*y)*n),18);
   const light=(.82+.18*(d-origin)/reach)*(.33+.67*diffuse);
   rgba[di]=19+49*light+124*spec;
   rgba[di+1]=25+210*light+60*spec;
   rgba[di+2]=64+184*light+70*spec;
   rgba[di+3]=255;
  }
 }
 ctx.putImageData(image,0,0);
}

// Sample a disk centered on each retained or reviewable DAPI candidate.
// Each captured voxel inside the requested Z window contributes once.
// Sliding sums visit each plane at most twice, even for overlapping disks.
function measureCellSignals(vol,spots,{radius=6,zRadius=1}={}){
 const {w,h,depth,zs,data}=vol,n=w*h;
 if(!Number.isFinite(radius)||radius<1||!Number.isFinite(zRadius)||zRadius<0||
    !Number.isSafeInteger(n)||n<1||depth<1||n*depth>4194304||
    zs.length!==depth||data.length!==n*depth*4)throw RangeError('Invalid measurement window');
 if(!spots.length)return [];
 const scores=new Array(spots.length),order=spots.map((_,i)=>i).sort((i,j)=>spots[i].z-spots[j].z);
 const ascending=zs[0]<=zs[depth-1],index=k=>ascending?k:depth-1-k;
 const red=new Uint32Array(n),green=new Uint32Array(n),epsilon=1e-7;
 function add(k,sign){
  for(let i=0,p=index(k)*n*4;i<n;i++,p+=4){
   red[i]+=sign*data[p];green[i]+=sign*data[p+1];
  }
 }
 let low=0,high=0;
 for(const i of order){
  const {x,y,z}=spots[i],start=z-zRadius-epsilon,end=z+zRadius+epsilon;
  while(low<high&&zs[index(low)]<start)add(low++,-1);
  // Skip gaps between distant candidates without reading unrelated planes.
  if(low===high){
   while(low<depth&&zs[index(low)]<start)low++;
   high=low;
  }
  while(high<depth&&zs[index(high)]<=end)add(high++,1);
  let r=0,g=0,pixels=0;
  const y0=Math.max(0,Math.ceil(y-radius-1e-12)),y1=Math.min(h-1,Math.floor(y+radius+1e-12));
  for(let row=y0;row<=y1;row++){
   const half=Math.sqrt(Math.max(0,radius*radius+1e-10-(row-y)**2));
   const left=Math.max(0,Math.ceil(x-half)),right=Math.min(w-1,Math.floor(x+half));
   if(left>right)continue;
   pixels+=right-left+1;
   for(let pos=row*w+left,stop=row*w+right;pos<=stop;pos++){
    r+=red[pos];g+=green[pos];
   }
  }
  const samples=pixels*(high-low);
  if(!samples)throw RangeError('Spot outside captured stack');
  scores[i]={green:g/samples,red:r/samples};
 }
 return scores;
}

// Panels always show the complete acquired field at the lab's default LUT.
// The same scratch surface can be reused in any order, regardless of changes
// to Display, the 3D camera, review markers or the analysis-grid resolution.
function makeFigureRaster(raw,w,h,outW,outH){
 if(![w,h,outW,outH].every(n=>Number.isSafeInteger(n)&&n>0)||
    raw?.length!==3||!raw.every(a=>a?.length===w*h))throw RangeError('Invalid figure plane');
 const W=Math.min(w,outW),H=Math.min(h,outH);
 const expand=W!==outW||H!==outH;
 const temp=expand?createCanvas(1):null;
 if(temp){temp.width=W;temp.height=H}
 const [blue,green,red]=raw;
 const table=new Uint8ClampedArray(256);
 for(let j=0;j<256;j++)table[j]=Math.pow(j/255,.83)*255;
 let image;
 return function paintFigureChannel(canvas,index){
  if(!Number.isInteger(index)||index<0||index>3)throw RangeError('Invalid figure channel');
  if(canvas.width!==outW)canvas.width=outW;
  if(canvas.height!==outH)canvas.height=outH;
  const dst=(temp||canvas).getContext('2d');
  image??=dst.createImageData(W,H);
  const rgba=image.data,B=index===0||index===3,G=index===1||index===3,R=index===2||index===3;
  if(W===w&&H===h){
   for(let i=0,j=0;i<w*h;i++,j+=4){
    const b=B?table[blue[i]]:0,g=G?table[green[i]]:0,r=R?table[red[i]]:0;
    rgba[j]=r+b*.24+g*.12;rgba[j+1]=g+b*.43+r*.18;rgba[j+2]=b+g*.36+r*.20;rgba[j+3]=255;
   }
  }else{
   // Pixel-area filtering of the rendered colors. Integer subpixel edges
   // include partial pixels at both ends, including the far edge of a tile.
   // No full-resolution mosaic canvas or four-panel buffer is needed.
   const rgb=new Uint8ClampedArray(3),area=w*h;
   for(let y=0,j=0;y<H;y++){
    const top=y*h,bottom=top+h,y0=Math.floor(top/H),y1=Math.ceil(bottom/H);
    for(let x=0;x<W;x++,j+=4){
     const left=x*w,right=left+w,x0=Math.floor(left/W),x1=Math.ceil(right/W);
     let sr=0,sg=0,sb=0;
     for(let v=y0;v<y1;v++){
      const dy=Math.min(bottom,(v+1)*H)-Math.max(top,v*H);
      for(let u=x0,i=v*w+x0;u<x1;u++,i++){
       const weight=dy*(Math.min(right,(u+1)*W)-Math.max(left,u*W));
       const b=B?table[blue[i]]:0,g=G?table[green[i]]:0,r=R?table[red[i]]:0;
       rgb[0]=r+b*.24+g*.12;rgb[1]=g+b*.43+r*.18;rgb[2]=b+g*.36+r*.20;
       sr+=weight*rgb[0];sg+=weight*rgb[1];sb+=weight*rgb[2];
      }
     }
     rgba[j]=sr/area;rgba[j+1]=sg/area;rgba[j+2]=sb/area;rgba[j+3]=255;
    }
   }
  }
  dst.putImageData(image,0,0);
  if(temp){
   const c=canvas.getContext('2d');c.save();
   c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';
   c.imageSmoothingEnabled=true;c.imageSmoothingQuality='low';
   c.drawImage(temp,0,0,outW,outH);c.restore();
  }
  return canvas;
 };
}

// Canvas encoders often write 96 dpi or omit print density altogether.
// Keep the compressed pixel data intact when adding density and a description.
async function figurePrintBlob(canvas,dpi=300,caption=''){
 const ppm=Math.round(dpi/.0254);
 if(!Number.isFinite(dpi)||ppm<1||ppm>0xffffffff)throw RangeError('Invalid print resolution');
 if(!canvas?.width||!canvas.height)throw Error('Empty figure');
 let file;
 if(typeof canvas.toBlob==='function'){
  try{file=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))}
  catch(e){if(typeof canvas.toDataURL!=='function')throw e}
 }
 if(!file?.size){
  const uri=canvas.toDataURL?.('image/png'),prefix='data:image/png;base64,';
  if(!uri?.startsWith(prefix))throw Error('PNG encoding failed');
  file=new Blob([Uint8Array.from(atob(uri.slice(prefix.length)),s=>s.charCodeAt(0))],{type:'image/png'});
 }
 const buf=typeof file.arrayBuffer==='function'?await file.arrayBuffer():await new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);
  reader.onabort=()=>reject(Error('PNG read canceled'));reader.readAsArrayBuffer(file);
 });
 const src=new DataView(buf);
 if(src.byteLength<45||src.getUint32(0)!==0x89504e47||src.getUint32(4)!==0x0d0a1a0a||
    src.getUint32(8)!==13||src.getUint32(12)!==0x49484452)throw Error('Invalid PNG header');
 function chunk(type,body){
  const end=body.length+8,bytes=new Uint8Array(end+4),view=new DataView(bytes.buffer);
  view.setUint32(0,body.length);view.setUint32(4,type);
  bytes.set(body,8);
  let crc=0xffffffff;
  for(let i=4;i<end;i++){
   crc^=bytes[i];
   for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  view.setUint32(end,crc^0xffffffff);
  return bytes;
 }
 const density=new Uint8Array(9),view=new DataView(density.buffer);
 view.setUint32(0,ppm);view.setUint32(4,ppm);density[8]=1;
 const parts=[file.slice(0,33),chunk(0x70485973,density)];
 // Uncompressed international text, empty language and translated keyword.
 // UTF-8 preserves µ, Δ, × and ≥ exactly as they appear in the legend.
 if(caption)parts.push(chunk(0x69545874,new TextEncoder().encode('Description\0\0\0\0\0'+caption)));
 let start=33,hasImage=false;
 for(let pos=33;pos+12<=src.byteLength;){
  const size=src.getUint32(pos),type=src.getUint32(pos+4),end=pos+12+size;
  if(end>src.byteLength)break;
  if(type===0x70485973){
   if(start<pos)parts.push(file.slice(start,pos));
   start=end;
  }
  if(type===0x49444154)hasImage=true;
  if(type===0x49454e44){
   if(!hasImage||size!==0)break;
   parts.push(file.slice(start));
   return new Blob(parts,{type:'image/png'});
  }
  pos=end;
 }
 throw Error('Incomplete PNG');
}

// A 20× field in opticalVolume spans 512 simulated world units. For the
// educational figure only, define one such unit as one virtual micrometre.
// Never infer a real microscope's XY calibration from its magnification.
function paperGeometry(d,scale,manual){
 const ratio=d.n/d.h;
 // Each image has the same aspect and field as the captured mosaic.
 // Arrange elongated tiles as strips, without cropping or stretching them.
 const cols=ratio>=1.84?1:ratio<=.56?4:2;
 const cell=Math.round(cols===2?clamp(310*Math.sqrt(ratio),258,362):
  cols===1?clamp(166*ratio,396,715):clamp(616*ratio,147,190));
 const height=Math.round(cell/ratio*100)/100,gutter=7;
 const imageW=cols*cell+(cols-1)*gutter,imageH=4/cols*height+(4/cols-1)*gutter;
 const chartW=510,pad=30,top=92,chartX=pad+imageW+48,W=chartX+chartW+pad,H=top+imageH+83;
 const perPx=scale==='px'?1:512*20/(d.cfg.n*d.cfg.mag);
 const field=perPx*d.n,goal=field*.205;
 const base=Math.pow(10,Math.floor(Math.log10(goal)));
 const steps=[.5,1,2,5,10].map(v=>v*base).filter(v=>v<=field*.3);
 const value=Number(manual)>=field*.042&&Number(manual)<=field*.45?Number(manual):steps.reduce((best,v)=>Math.abs(Math.log(v/goal))<Math.abs(Math.log(best/goal))?v:best);
 const barW=cell*value/field,barLabel=scale==='off'?'':value+(scale==='px'?' px':' µm');
 return {cols,cell,height,gutter,imageW,imageH,chartW,pad,top,chartX,W,H,barW,barLabel,perPx,field};
}
function paperGroups(exclusive){
 const groups=exclusive?['GreenOnly','RedOnly','Double','Neither']:['Green','Red','Double'];
 const names=exclusive?['AF488 only','AF568 only','Double+','Neither']:['AF488+','AF568+','Double+'];
 return {groups,names};
}
function drawPaperFigure(canvas,d,report,opts,vector=false,caption=''){
 const {counts,total,base,settings,grid}=report,p=d.series,k=opts.slice;
 const max=opts.source==='max',pct=opts.unit==='pct',exclusive=opts.group==='exclusive';
 const raw=max?d.projection:readLayer(d,k),geom=paperGeometry(d,opts.scale,opts.length);
 const {cols,cell,height,gutter,imageW,imageH,chartW,pad,top,chartX,W,H,barW,barLabel}=geom;
 const factor=2400/W,outH=Math.round(H*factor);
 const scratch=createCanvas(1);
 const raster=makeFigureRaster(raw,d.n,d.h,Math.round(cell*factor),Math.round(height*factor));
 const svg=[];
 const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 const f=n=>Number(n.toFixed(3));
 const ink='#131d2c',muted='#475465',fine='#d4dbe1',white='#ffffff';
 const dataLabel='SIMULATED DATA';
 const family='Arial, Helvetica, sans-serif';
 const c=canvas.getContext('2d');
 if(vector){
  svg.push('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="8in" height="'+f(8*H/W)+'in" viewBox="0 0 '+W+' '+f(H)+'">',
   '<title>Simulated fluorescence and DAPI-based marker quantification</title>');
  if(caption)svg.push('<desc>'+esc(caption)+'</desc>');
 }else{
  if(canvas.width!==2400)canvas.width=2400;
  if(canvas.height!==outH)canvas.height=outH;
 }
 c.save();c.setTransform(factor,0,0,factor,0,0);
 function rect(x,y,w,h,color,opacity=1){
  if(!(w>0&&h>0))return;
  if(vector)svg.push('<rect x="'+f(x)+'" y="'+f(y)+'" width="'+f(w)+'" height="'+f(h)+'" fill="'+color+'" fill-opacity="'+opacity+'"/>');
  else{c.fillStyle=color;c.globalAlpha=opacity;c.fillRect(x,y,w,h);c.globalAlpha=1}
 }
 function label(value,x,y,size,weight=400,color=ink,align='left',rotate=false,limit=Infinity){
  const str=String(value);
  c.font=weight+' '+size+'px '+family;
  const measured=c.measureText(str).width;
  if(measured>limit){size*=limit/measured;c.font=weight+' '+size+'px '+family}
  if(vector){
   const anchor=align==='left'?'start':align==='center'?'middle':'end';
   svg.push('<text transform="translate('+f(x)+' '+f(y)+')'+(rotate?' rotate(-90)':'')+'" text-anchor="'+anchor+'" font-family="'+family+'" font-size="'+f(size)+'" font-weight="'+weight+'" fill="'+color+'">'+esc(str)+'</text>');
  }else{
   c.save();c.translate(x,y);if(rotate)c.rotate(-Math.PI*.5);
   c.textAlign=align;c.textBaseline='alphabetic';c.fillStyle=color;c.fillText(str,0,0);c.restore();
  }
 }
 function panel(letter,title,x,subtitle,width){
  label(letter,x,53,38,700);
  label(title,x+43,41,23,700,ink,'left',false,width-45);
  label(subtitle,x+43,68,16.5,400,muted,'left',false,width-45);
 }
 const zName=(p.mapped?'ΔZ':'Z')+' = '+Number((p.mapped?p.relative[k]:p.zs[k]).toFixed(2))+' µm';
 const desc=max?'Max. intensity projection, '+p.zs.length+' planes':'Plane '+(k+1)+' of '+p.zs.length+'   ·   '+zName;
 const sampleInfo=d.cfg.mag+'×   ·   '+desc;
 const number=v=>v.toLocaleString('en-US');
 const stackInfo=number(total)+' DAPI+ nuclei   ·   Full stack, '+p.zs.length+' planes';
 rect(0,0,W,Math.max(H,outH/factor),white);
 panel('A','Fluorescence imaging',pad,sampleInfo,imageW);
 panel('B',exclusive?'Expression groups':'Marker positivity',chartX,stackInfo,chartW);
 const tags=['DAPI','AF488','AF568','Merge'],tones=['#96baff','#7af1aa','#ff908e',white];
 const fs=clamp(Math.min(height,cell)*.068,15,21),offset=clamp(Math.min(height,cell)*.034,6,12);
 for(let i=0;i<4;i++){
  const x=pad+(i%cols)*(cell+gutter),y=top+Math.floor(i/cols)*(height+gutter);
  raster(scratch,i);
  if(vector)svg.push('<g id="'+tags[i]+'"><image x="'+f(x)+'" y="'+f(y)+'" width="'+cell+'" height="'+f(height)+'" preserveAspectRatio="none" xlink:href="'+scratch.toDataURL('image/png')+'"/>');
  else{
   // The raster is already panel-sized. Snapshot it before the next LUT
   // pass and use device pixels since putImageData bypasses the transform.
   const panelPixels=scratch.getContext('2d').getImageData(0,0,scratch.width,scratch.height);
   c.putImageData(panelPixels,Math.round(x*factor),Math.round(y*factor));
  }
  const tag=tags[i];c.font='700 '+fs+'px '+family;
  const tagW=Math.ceil(c.measureText(tag).width+fs*.82);
  rect(x+offset,y+offset,tagW,fs*1.43,'#000308',.8);
  label(tag,x+offset+fs*.4,y+offset+fs*1.056,fs,700,tones[i]);
  if(barLabel){
   const size=clamp(fs*.79,12,16),thick=clamp(fs*.21,3,4.7);
   const cap=Math.max(barW+size,barLabel.length*size*.65+size*.7);
   const center=x+cell-offset-cap*.5,bottom=y+height-offset;
   rect(center-cap*.5,bottom-size*2.27,cap,size*2.27,'#030609',.73);
   label(barLabel,center,bottom-size*1.06,size,700,white,'center');
   rect(center-barW/2,bottom-size*.61,barW,thick,white);
  }
  if(vector)svg.push('</g>');
 }
 scratch.width=scratch.height=1;
 // A descriptive bar chart of one simulated stack. The zero baseline and
 // numerator/denominator are shared with the reviewed Coloc results.
 const {groups,names}=paperGroups(exclusive);
 const hues=['#16835a','#ca4a55','#d59720','#7286a1'];
 const vals=groups.map(g=>pct?(total?100*counts[g]/total:0):counts[g]);
 const peak=Math.max(...vals),desired=Math.max(pct?5:4,peak*1.16),rough=desired/4;
 const exp=Math.pow(10,Math.floor(Math.log10(rough)));
 let step=[1,1.5,2,2.5,3,4,5,6,8,10].map(m=>m*exp).find(t=>t>=rough&&(pct||Number.isInteger(t)))||Math.ceil(rough);
 if(pct&&step>=25)step=25;
 const high=step*4;
 const chartLeft=chartX+82,chartRight=chartX+chartW-6,cw=chartRight-chartLeft;
 const lowY=top+imageH,plotTop=top+clamp(imageH*.119,55,100);
 const baseline=lowY-clamp(imageH*.265,114,163),plotH=baseline-plotTop;
 const dx=cw/groups.length,bw=dx*(exclusive ? .56 : .54);
 const font=clamp(imageH/29,16,21);
 if(vector)svg.push('<g id="quantification">');
 for(let i=0;i<=4;i++){
  const y=baseline-plotH*i/4;
  if(i)rect(chartLeft,y-.6,cw,1.2,fine);
  rect(chartLeft-6,y-.9,6,1.8,ink);
  label(Number((step*i).toFixed(2)),chartLeft-12,y+5.5,16,400,muted,'right');
 }
 rect(chartLeft-1,plotTop-1,2,plotH+2,ink);
 label(pct?'DAPI+ nuclei (%)':'Nuclei (count)',chartX+17,(baseline+plotTop)/2,18.5,700,ink,'center',true,plotH+20);
 for(let i=0;i<groups.length;i++){
  const v=vals[i],n=counts[groups[i]],rate=total?(100*n/total).toFixed(1)+'%':'—';
  const x=chartLeft+dx*(i+.5),bar=plotH*v/high,above=baseline-bar;
  rect(x-bw/2,above,bw,bar,hues[i]);
  if(total){
   // Leave the two value labels legible when a grid line crosses them.
   rect(x-dx*.43,above-31-font,dx*.86,font+26,white);
   label(pct?rate:number(n),x,above-29,font,700,ink,'center');
   label(pct?'n = '+number(n):rate,x,above-9,15.3,400,muted,'center');
  }
  label(names[i],x,baseline+28,exclusive?16.5:18.5,600,ink,'center',false,dx-6);
 }
 rect(chartLeft-1,baseline-1,cw+2,2,ink);
 if(!total){
  rect(chartLeft+6,(plotTop+baseline)*.5-23,cw-12,46,white);
  label('No retained DAPI+ nuclei',chartLeft+cw*.5,(plotTop+baseline)*.5+6,18,600,muted,'center');
 }
 if(vector)svg.push('</g>');
 const gap=clamp(imageH*.042,19,25);
 const note=exclusive?'Each nucleus is assigned to one group.':'Double+ nuclei are included in both marker totals.';
 const footSize=clamp(imageH*.038,14,16);
 label(note,chartX+2,lowY-gap*2-5,footSize,600,ink);
 label('Mean intensity cutoffs   AF488 ≥ '+settings.green+'   ·   AF568 ≥ '+settings.red+'   (8-bit)',chartX+2,lowY-gap-5,footSize,400,muted);
 label('Radius '+settings.radius+' grid px   ·   '+(settings.zRadius?'Z ±'+settings.zRadius+' µm':'Center plane only')+'   ·   Grid '+grid.w+' × '+grid.h,chartX+2,lowY-5,footSize,400,muted);
 rect(pad,lowY+24,W-2*pad,1.4,'#aebbc5');
 const scaleNote=opts.scale==='off'?'':opts.scale==='px'?'Scale bars in source pixels':'Virtual scale   ·   512 µm per 20× field';
 label(dataLabel,pad,lowY+55,15.4,700,'#38475d');
 label('Confocal Lab',pad+174,lowY+55,15.4,400,muted);
 const flags=[base.result.truncated?'5,000-candidate limit':'',base.omit.size?number(base.omit.size)+' excluded':'',
  p.mapped?p.cols+' × '+p.rows+' tiles':'',scaleNote].filter(Boolean);
 label(flags.join('   ·   '),W-pad,lowY+55,15.4,400,muted,'right',false,W-2*pad-300);
 c.restore();
 return {svg:vector?svg.join('')+'</svg>':'',width:2400,height:outH,scale:barLabel,description:desc};
}

// Describe the immutable acquisition and the exact set behind panel B.
// No experiment metadata, sample identities or replicates are inferred.
function figureLegend(d,report,opts,meta){
 const {cfg,series:p}=d,{counts,total,base,settings,grid}=report;
 const {threshold,diameter,zGap}=base.options;
 const format=n=>n.toLocaleString('en-US');
 const join=xs=>xs.length<3?xs.join(' and '):xs.slice(0,-1).join(', ')+', and '+xs.at(-1);
 const nPhrase=n=>format(n)+(n===1?' DAPI+ nucleus':' DAPI+ nuclei');
 const pix=n=>n+(n===1?' grid pixel':' grid pixels');
 const z=p.mapped?p.relative:p.zs,depth=z.length,delta=p.mapped?'ΔZ':'Z';
 const step=i=>Number(Math.abs(z[i]-z[i-1]).toFixed(2));
 const short=depth>2&&step(depth-1)!==step(1);
 const spacing=depth===2?'('+step(1)+' µm apart)':
   'at '+step(1)+' µm intervals'+(short?' with a final step of '+step(depth-1)+' µm':'');
 const medium={Dry:'dry',W:'water-immersion',Oil:'oil-immersion'}[lenses[cfg.mag][1]];
 const method=cfg.sequential?'sequentially':'simultaneously';
 const label='DAPI (blue), AF488 (green), and AF568 (red)';
 const a=[opts.source==='max'?
   '(A) Maximum intensity projections show '+label+' separately and merged.':
   '(A) Individual and merged images show '+label+' at plane '+(opts.slice+1)+' of '+depth+' ('+delta+' = '+z[opts.slice]+' µm).'];
 a.push('Channels were acquired '+method+' in Confocal Lab ('+d.platform+' mode, '+cfg.mag+'× '+medium+' objective).');
 const frame=cfg.n+' × '+cfg.n+' pixels';
 if(p.mapped){
  a.push('A '+p.cols+' × '+p.rows+' mosaic was assembled from tiles ('+frame+' each, '+p.overlap+'% overlap) aligned to their individual focal centers.');
 }
 a.push('The stack comprised '+depth+' planes ('+d.n+' × '+d.h+' pixels, 8-bit) from '+delta+' = '+z[0]+' to '+z.at(-1)+' µm '+spacing+'.');
 a.push('The scan took '+d.timing.seconds.toFixed(2)+' s with a '+cfg.pinhole.toFixed(1)+' AU pinhole, a pixel dwell time of '+dwellUs[cfg.speed]+' µs, and '+
   (cfg.avg===1?'no averaging':cfg.avg+'× averaging')+'.');
 if(d.platform==='LAS X')a.push('Simulated excitation wavelengths were 405 nm for DAPI, 488 nm for AF488, and 561 nm for AF568.');
 const values=cfg.settings.map(s=>s.laser+'%, '+s.gain+', and '+s.offset);
 a.push('Laser power, gain, and offset were '+(values.every(x=>x===values[0])?values[0]+' for all channels':
  join(cfg.settings.map((s,i)=>s.laser+'%/'+s.gain+'/'+s.offset+' for '+channel[i])))+'.');
 if(meta.scale)a.push('Scale bars represent '+(opts.scale==='px'?meta.scale+' in the source image':meta.scale+' (virtual scale of 512 µm per 20× field)')+'.');
 if(cfg.fault)a.push('A simulated imaging problem was active during acquisition and may affect these measurements.');

 const exclusive=opts.group==='exclusive',pct=opts.unit==='pct';
 const b=['(B) The Spots algorithm identified nuclear candidates across the full Z-stack by detecting local DAPI peaks (intensity ≥ '+threshold+'/255, estimated diameter '+pix(diameter)+').'];
 if(grid.w!==d.n||grid.h!==d.h)b.push('Each plane was reduced to a '+grid.w+' × '+grid.h+' analysis grid using 75% of the mean and 25% of the maximum intensity in each bin.');
 b.push('Nearby peaks within '+zGap+' µm in Z were suppressed to reduce duplicate counts.');
 if(base.result.truncated)b.push('Detection was capped at 5,000 candidates.');
 if(base.omit.size)b.push('Manual review excluded '+format(base.omit.size)+(base.omit.size===1?' candidate.':' candidates.'));
 const region=settings.zRadius?' and an axial range of ±'+settings.zRadius+' µm':' in the center plane only';
 b.push('Mean marker intensities were measured around each retained peak using an XY radius of '+pix(settings.radius)+region+'.');
 b.push('Positivity required a mean intensity ≥ '+settings.green+'/255 for AF488 and ≥ '+settings.red+'/255 for AF568.');
 b.push('Nuclei meeting both cutoffs were double positive.');
 const results=[];
 if(!total){
  results.push('No DAPI+ nuclei were retained, so percentages could not be calculated.');
 }else{
  const unit=pct?'percentages':'counts';
  const rate=key=>(100*counts[key]/total).toFixed(1)+'%';
  if(exclusive){
   const groups=[['GreenOnly','AF488 only'],['RedOnly','AF568 only'],['Double','double positive'],['Neither','double negative']];
   const values=groups.map(([key,name])=>{
    const n='n = '+format(counts[key]);
    return name+' ('+(pct?rate(key)+', '+n:n+', '+rate(key))+')';
   });
   results.push('Bars show '+unit+' for '+nPhrase(total)+' divided into four mutually exclusive groups. The groups were '+join(values)+'.');
  }else{
   const value=key=>format(counts[key])+' ('+rate(key)+') '+(counts[key]===1?'was':'were');
   results.push('Of the '+nPhrase(total)+' retained, '+value('Green')+' AF488+, '+value('Red')+' AF568+, and '+value('Double')+' double positive.');
   results.push('Bars show '+unit+'. Both marker totals include double-positive nuclei.');
  }
 }
 return ['Figure 1. AF488 and AF568 positivity in a simulated confocal Z-stack.',a.join(' '),b.join(' '),results.join(' ')].join('\n\n');
}

// Store the files verbatim. Compute each CRC in bounded slices so large
// mosaics do not require another full-size JavaScript buffer on an iPad.
async function makeLabZip(entries){
 if(!Array.isArray(entries)||entries.length>=0xffff)throw RangeError('Invalid ZIP entry count');
 const encode=new TextEncoder(),names=new Set(),parts=[],directory=[];
 const table=Uint32Array.from({length:256},(_,n)=>{
  for(let j=0;j<8;j++)n=(n>>>1)^((n&1)?0xedb88320:0);
  return n;
 });
 let offset=0,dirSize=0;
 for(const {name,blob} of entries){
  if(typeof name!=='string'||!name||/[\\/\x00]/.test(name)||name==='.'||name==='..'||names.has(name))throw Error('Invalid ZIP filename');
  names.add(name);
  const filename=encode.encode(name);
  if(!(blob instanceof Blob))throw TypeError('Expected file Blob');
  dirSize+=46+filename.length;
  const next=offset+30+filename.length+blob.size;
  if(filename.length>65535||next+dirSize+22>=0xffffffff)throw RangeError('ZIP exceeds classic size limits');
  let crc=0xffffffff;
  const step=1024*1024;
  for(let pos=0;pos<blob.size;pos+=step){
   const bytes=new Uint8Array(await blob.slice(pos,pos+step).arrayBuffer());
   for(let i=0;i<bytes.length;i++)crc=(crc>>>8)^table[(crc^bytes[i])&255];
  }
  const header=new Uint8Array(30),local=new DataView(header.buffer);
  local.setUint32(0,0x04034b50,true);
  local.setUint16(4,20,true);
  local.setUint16(6,0x0800,true); // UTF-8 names, method 0 (stored)
  local.setUint16(12,33,true); // 1980-01-01 for generated files without mtimes
  local.setUint32(14,crc^0xffffffff,true);
  local.setUint32(18,blob.size,true);
  local.setUint32(22,blob.size,true);
  local.setUint16(26,filename.length,true);
  parts.push(header,filename,blob);
  const record=new Uint8Array(46),central=new DataView(record.buffer);
  central.setUint32(0,0x02014b50,true);
  central.setUint16(4,20,true);
  record.set(header.subarray(4),6);
  central.setUint32(42,offset,true);
  directory.push(record,filename);
  offset=next;
 }
 const end=new Uint8Array(22),footer=new DataView(end.buffer);
 footer.setUint32(0,0x06054b50,true);
 footer.setUint16(8,entries.length,true);
 footer.setUint16(10,entries.length,true);
 footer.setUint32(12,dirSize,true);
 footer.setUint32(16,offset,true);
 return new Blob(parts.concat(directory,[end]),{type:'application/zip'});
}

function clickLabDownload(parent,url,name){
 const link=document.createElement('a');
 try{
  link.href=url;link.download=name;parent.append(link);link.click();
 }finally{
  link.remove();
 }
}
function downloadLabFile(parent,blob,name){
 const url=URL.createObjectURL(blob);
 try{clickLabDownload(parent,url,name)}
 finally{
  setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
}

// The same field width and length choices apply to standalone photos and figures.
function chooseBarLength(d,unit,select,box,requested='auto'){
 box.hidden=unit==='off';
 select.replaceChildren();
 if(box.hidden){select.value='';return}
 const {field,barLabel}=paperGeometry(d,unit);
 select.append(new Option('자동 · '+barLabel,'auto'));
 const suffix=unit==='px'?' px':' µm';
 for(const n of [1,2,5,10,20,25,50,100,200,250,500,1000,2000]){
  if(n>=field*.042&&n<=field*.45)select.append(new Option(n+suffix,String(n)));
 }
 select.value=requested||'auto';
 if(!select.value)select.value='auto';
}
// Keep display adjustments, the chosen plane and all export overlays local.
// This path also handles single acquisitions, one-color scans and stitched tiles.
function photoPlane(d,o){
 const raw=!d.series?.stack?d.raw:o.source==='max'?d.projection:
  !d.max&&d.k===o.slice?d.raw:readLayer(d,o.slice);
 return {n:d.n,h:d.h,raw,cfg:d.cfg};
}
function photoMark(c,w,h,indices,o){
 const side=Math.min(w,h),pad=Math.round(side*.03),font=clamp(Math.round(side*.044),13,46);
 const title=indices.length>1?'Merge':channel[indices[0]];
 c.save();c.textBaseline='middle';
 if(o.label){
  c.font='bold '+font+'px Arial, sans-serif';
  const tw=Math.ceil(c.measureText(title).width);
  c.fillStyle='rgba(2,5,10,.78)';c.fillRect(pad,pad,tw+font,font*1.55);
  c.fillStyle=indices.length===1?['#a5c1ff','#82f1ac','#ff9e9e'][indices[0]]:'#fff';
  c.fillText(title,pad+font*.5,pad+font*.8);
 }
 if(o.scale!=='off'){
  const f=Math.round(font*.95),length=o.length/o.perPx,thick=Math.max(3,Math.round(f*.21));
  c.font='bold '+f+'px Arial, sans-serif';c.textAlign='center';
  const cap=Math.ceil(Math.max(c.measureText(o.bar).width,length)+f);
  const x=w-pad-cap*.5,y=h-pad;
  c.fillStyle='rgba(2,5,10,.73)';c.fillRect(w-pad-cap,y-f*2.24,cap,f*2.24);
  c.fillStyle='#fff';c.fillText(o.bar,x,y-f*1.5);
  c.fillRect(x-length/2,Math.round(y-f*.7),length,thick);
 }
 c.restore();
}
function paintPhoto(dest,frame,o,panels){
 const w=frame.n,h=frame.h,count=panels.length;
 const cols=count===1?1:count===3?(w>h?1:3):w/h>1.85?1:h/w>1.85?4:2;
 const rows=count/cols;
 // Stay within the 4096²-pixel canvas budget even with four 2048² panels.
 const gap=Math.max(0,Math.min(6,Math.floor((4096-Math.max(w*cols,h*rows))/Math.max(1,cols-1,rows-1))));
 const W=w*cols+gap*(cols-1),H=h*rows+gap*(rows-1);
 if(dest.width!==W||dest.height!==H){dest.width=1;dest.height=H;dest.width=W}
 const paint=dest.getContext('2d');
 if(count>1){paint.fillStyle='#080e17';paint.fillRect(0,0,W,H)}
 for(const [i,indices] of panels.entries()){
  const x=(i%cols)*(w+gap),y=Math.floor(i/cols)*(h+gap);
  putPlane(paint,frame,indices,o.display,x,y);
  if(o.label||o.scale!=='off'){
   paint.save();paint.translate(x,y);
   photoMark(paint,w,h,indices,o);
   paint.restore();
  }
 }
}
function installPhotoExport(toFigure){
 const dialog=$('photoDialog'),canvas=$('photoCanvas'),preview=$('photoImage');
 const save=$('photoSave'),zip=$('photoZip'),status=$('photoStatus'),empty=$('photoEmpty');
 const modeBox=$('photoMode'),single=$('photoSingle'),source=$('photoSource'),slice=$('photoSlice');
 const units=$('photoScale'),length=$('photoLength'),label=$('photoLabel');
 let d=null,display=null,timer=0,revision=0,url='',ready=null;
 const chosen=()=>ids.filter(i=>d.cfg.enabled[i]&&$('photoCh'+i).getAttribute('aria-pressed')==='true');
 const selectLengths=()=>{
  $('photoScaleNote').hidden=units.value==='off';
  chooseBarLength(d,units.value,length,$('photoLengthBox'));
 };
 function clear(){
  ++revision;clearTimeout(timer);ready=null;save.disabled=zip.disabled=true;
  canvas.hidden=preview.hidden=true;preview.removeAttribute('src');
  if(url)URL.revokeObjectURL(url);
  url='';empty.hidden=true;
  $('photoSize').textContent='';
 }
 function problem(message){
  clear();empty.textContent=message;empty.hidden=false;status.textContent='';
 }
 function options(){
  const indices=chosen(),s=units.value,stack=!!d.series?.stack,k=Number(slice.value)-1;
  const geo=paperGeometry(d,s,length.value),len=parseFloat(geo.barLabel)||0;
  const bar=geo.barLabel;
  const isMax=stack&&source.value==='max',z=stack?(d.series.mapped?d.series.relative:d.series.zs)[k]:d.cfg.z;
  const plane=stack?(isMax?'MIP':'Z'+(k+1)):'';
  const detail=stack?(isMax?'MIP · '+d.series.zs.length+' planes':plane+' · '+(d.series.mapped?'ΔZ':'Z')+' = '+z+' µm'):
    d.series?.mapped?'Tile mosaic':'Z = '+z+' µm';
  const singles=indices.map(i=>[i]),all=indices.length>1?[...singles,indices]:singles;
  const panels=modeBox.value==='grid'?all:[modeBox.value==='single'?[Number(single.value)]:indices];
  const prefix='SIM_'+d.name.replaceAll(' ','_')+(plane?'_'+plane:'');
  return {indices,display,all,panels,source:source.value,slice:k,scale:s,length:len,perPx:geo.perPx,bar,prefix,detail,
   label:label.getAttribute('aria-pressed')==='true'};
 }
 const title=indices=>indices.length===1?channel[indices[0]]:'Merge';
 const caption=(o,panels)=>panels.map(indices=>indices.length===1?title(indices):'Merge ('+indices.map(i=>channel[i]).join(' + ')+')').join(' · ');
 function fileTag(panels){
  const indices=panels.at(-1);
  return panels.length>1?'Panel_'+indices.map(i=>channel[i]).join('_'):
    indices.length===1?channel[indices[0]]:'Merge_'+indices.map(i=>channel[i]).join('_');
 }
 function encode(pic,o,panels){
  const text=['SIMULATED DATA · Confocal Lab',d.name,d.cfg.mag+'×',o.detail,caption(o,panels),
   o.bar?'Scale bar '+o.bar+(o.scale==='um'?' (virtual scale of 512 µm per 20× field)':' in source pixels'):'',
   'Display black '+display.black+', white '+display.white+', gamma '+display.gamma].filter(Boolean).join(' · ');
  return figurePrintBlob(pic,300,text);
 }
 function update(delay=0){
  if(!dialog.open||!d)return;
  clear();const id=revision,indices=chosen(),stack=!!d.series?.stack;
  $('photoOne').hidden=modeBox.value!=='single';
  $('photoSourceBox').hidden=!stack;
  $('photoZ').hidden=!stack||source.value==='max';
  if(stack){
   const p=d.series,z=(p.mapped?p.relative:p.zs)[Number(slice.value)-1];
   $('photoZText').value=(p.mapped?'ΔZ ':'Z ')+z+' µm · '+slice.value+' / '+p.zs.length;
  }
  for(const i of ids)$('photoOpt'+i).disabled=!indices.includes(i);
  if(!indices.includes(Number(single.value)))single.value=String(indices[0]??0);
  single.disabled=!indices.length;
  if(!indices.length){
   $('photoZipInfo').textContent='';$('photoOutput').textContent='채널 미선택';
   problem('저장할 채널을 하나 이상 선택해 주세요.');return;
  }
  const o=options(),names=o.all.map(title);
  $('photoOutput').textContent=o.panels.length===1?caption(o,o.panels):names.join(' · ');
  $('photoScaleNote').textContent=o.bar+' · '+(o.scale==='px'?'촬영 원본의 픽셀 수예요.':'20× 한 시야를 512 µm로 가정한 가상 길이예요.');
  $('photoZipInfo').textContent='ZIP에는 '+names.join(', ')+' PNG '+names.length+'장이 각각 들어가요.';
  status.textContent='저장할 사진을 준비하고 있어요…';
  timer=setTimeout(async()=>{
   if(id!==revision||!dialog.open)return;
   try{
    const frame=photoPlane(d,o);
    paintPhoto(canvas,frame,o,o.panels);canvas.hidden=false;
    const blob=await encode(canvas,o,o.panels);
    if(id!==revision||!dialog.open)return;
    url=URL.createObjectURL(blob);ready={o,frame,blob};
    preview.alt=caption(o,o.panels)+' · '+o.detail+(o.bar?' · '+o.bar:'');
    preview.src=url;preview.hidden=false;canvas.hidden=true;
    $('photoSize').textContent=canvas.width+' × '+canvas.height+' px';
    save.disabled=zip.disabled=false;
    status.textContent='PNG는 지금 보이는 사진을 저장해요. iPad에서는 사진을 길게 눌러도 돼요.';
   }catch{if(id===revision&&dialog.open)problem('사진을 준비하지 못했어요. 단일 채널을 선택하거나 창을 다시 열어 보세요.')}
  },delay);
 }
 for(const i of ids){
  const button=$('photoCh'+i);
  button.onclick=()=>{
   if(!d||!d.cfg.enabled[i])return;
   const on=button.getAttribute('aria-pressed')!=='true';toggle(button,on);
   if(on&&modeBox.value==='single')single.value=String(i);
   update();
  };
 }
 for(const control of [modeBox,single,source,length])control.onchange=()=>update();
 units.onchange=()=>{selectLengths();update()};
 label.onclick=()=>{toggle(label,label.getAttribute('aria-pressed')!=='true');update()};
 slice.oninput=()=>update(80);slice.onchange=()=>update();
 save.onclick=()=>{
  if(!ready)return;
  const {o}=ready;
  clickLabDownload(dialog,url,o.prefix+'_'+fileTag(o.panels)+'.png');
 };
 zip.onclick=async()=>{
  if(!ready||zip.disabled)return;
  const id=revision,{o,frame,blob}=ready,active=()=>id===revision&&dialog.open;
  const temp=createCanvas(1),entries=[];
  zip.disabled=true;
  try{
   for(const indices of o.all){
    status.textContent='채널별 PNG 준비 중 · '+(entries.length+1)+' / '+o.all.length;
    let image=blob;
    if(o.panels.length!==1||fileTag([indices])!==fileTag(o.panels)){
     paintPhoto(temp,frame,o,[indices]);
     image=await encode(temp,o,[indices]);
     if(!active())return;
    }
    entries.push({name:o.prefix+'_'+fileTag([indices])+'.png',blob:image});
   }
   const archive=await makeLabZip(entries);
   if(!active())return;
   downloadLabFile(dialog,archive,o.prefix+'_Channels.zip');
   status.textContent='선택한 사진 '+entries.length+'장을 ZIP으로 묶었어요.';
  }catch{if(active())status.textContent='ZIP을 만들지 못했어요. 채널을 골라 PNG로 저장해 주세요.'}
  finally{temp.width=temp.height=1;if(active())zip.disabled=false}
 };
 $('photoClose').onclick=()=>dialog.close();
 $('photoFigure').onclick=()=>{
  if(!d?.series?.stack||!d.cfg.enabled.every(Boolean))return;
  const preset={source:source.value,slice:Number(slice.value),scale:units.value,length:length.value};
  dialog.close();toFigure(preset);
 };
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;clear();d=display=null;canvas.width=canvas.height=1;
 });
 function open(){
  if(job||!current||dialog.open||FaultGame.blocked())return;
  if(mode||current.temp){
   feedback(las?'미리보기예요. Capture Image나 Start로 먼저 촬영하세요.':'미리보기예요. Snap이나 Start Experiment로 먼저 촬영하세요.');return;
  }
  haltPlayback();endDrive();stopHold();closeDesk();grip=null;
  clear();d=current;display={...look,range:false};
  const all=ids.filter(i=>d.cfg.enabled[i]),on=visible(d);
  const checked=split||!on.length||look.single?all:on;
  for(const i of ids){
   const el=$('photoCh'+i);
   el.disabled=!d.cfg.enabled[i];el.title=el.disabled?'촬영하지 않은 채널':channel[i]+' 포함';
   toggle(el,checked.includes(i));
  }
  const missing=channel.filter((_,i)=>!d.cfg.enabled[i]);
  $('photoMissing').hidden=!missing.length;
  $('photoMissing').textContent=missing.join(' · ')+' 채널은 촬영하지 않았어요.';
  $('photoToFigure').hidden=!d.series?.stack||all.length!==3;
  $('photoDoc').textContent=d.name+' · '+d.cfg.mag+'× · '+all.length+'채널';
  const stack=!!d.series?.stack;
  modeBox.value=split&&checked.length>1?'grid':look.single||checked.length===1?'single':'merge';
  single.value=String(on[0]??checked[0]);
  slice.max=String(stack?d.series.zs.length:1);slice.value=String(stack?d.k+1:1);
  source.value=stack&&d.max?'max':'slice';
  units.value='off';selectLengths();toggle(label,false);
  dialog.showModal();$('photoClose').focus({preventScroll:true});$('photoSettings').scrollTop=0;
  update(15);
 }
 $('save').onclick=$('export').onclick=$('photoOpen').onclick=open;
}

// A self-contained two-page PDF. Keep the rendered figure at its original
// resolution and compress opaque RGB in bands to avoid a second large canvas.
async function practiceImage(canvas){
 const w=canvas.width,h=canvas.height,ctx=canvas.getContext('2d');
 const deflate=typeof CompressionStream==='function'&&typeof Response==='function';
 const zip=deflate?new CompressionStream('deflate'):null;
 const writer=zip?.writable.getWriter(),out=zip?new Response(zip.readable).blob():null,parts=[];
 for(let y=0;y<h;y+=64){
  const rows=Math.min(64,h-y),data=ctx.getImageData(0,y,w,rows).data;
  let pos=0;
  for(let j=0;j<data.length;j+=4){
   data[pos++]=data[j];data[pos++]=data[j+1];data[pos++]=data[j+2];
  }
  if(writer)await writer.write(data.subarray(0,pos));
  else parts.push(data.subarray(0,pos));
 }
 if(writer)await writer.close();
 return {w,h,compressed:!!zip,bytes:zip?await out:new Blob(parts)};
}

// Only the glyphs needed on this device are included. The English legend uses
// the standard PDF Helvetica faces. Local script glyphs use compact stencils
// with Unicode mappings so names and Korean labels can be selected offline.
function practicePdf(image){
 const w=595.28,h=841.89,objects=[null,null],pages=[],fonts=[],caches=[new Map(),new Map()];
 const round=v=>Number(v.toFixed(3)),byte=v=>v.toString(16).padStart(2,'0');
 const unicode=s=>s.split('').map(c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('');
 const rgb=s=>s.match(/../g).map(c=>round(parseInt(c,16)/255)).join(' ')+' rg';
 function obj(content){objects.push(new Blob([content]));return objects.length}
 function stream(attrs,content){
  const body=new Blob([content]);
  return obj(new Blob(['<< '+attrs+' /Length '+body.size+' >>\nstream\n',body,'\nendstream']));
 }
 const picture=stream('/Type /XObject /Subtype /Image /Width '+image.w+' /Height '+image.h+
  ' /ColorSpace /DeviceRGB /BitsPerComponent 8'+(image.compressed?' /Filter /FlateDecode':''),image.bytes);
 for(const face of ['Helvetica','Helvetica-Bold']){
  fonts.push(obj('<< /Type /Font /Subtype /Type1 /BaseFont /'+face+' /Encoding /WinAnsiEncoding >>'));
 }
 // Advance widths in thousandths of an em for ASCII 32..126.
 const advances=[[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584],[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584]];
 const plane=createCanvas(160),pen=plane.getContext('2d',{willReadFrequently:true});
 const dictionary=new Map([[183,278],[181,556],[215,584],[177,584],[8212,1000]]);
 const batches=[];
 function glyph(c,b){
  const cache=caches[b],found=cache.get(c);
  if(found)return found;
  const cp=c.codePointAt(0);
  let item;
  if(cp>=32&&cp<=126||dictionary.has(cp)){
   item={font:b,id:byte(cp===8212?151:cp),width:dictionary.get(cp)||advances[b][cp-32]};
  }else{
   let set=batches[b];
   if(!set||set.chars.length===240){
    set={slot:fonts.length,chars:[]};batches[b]=set;fonts.push(set);
   }
   const id=byte(set.chars.length+1);
   pen.clearRect(0,0,160,160);
   pen.font=(b?'700 ':'400 ')+'112px "Apple SD Gothic Neo","Malgun Gothic","Noto Sans CJK KR",sans-serif';
   pen.fillText(c,20,120,120);
   const width=Math.min(1072,Math.round(pen.measureText(c).width*1000/112));
   const alpha=pen.getImageData(0,0,160,160).data;
   let bits='',bit=0;
   for(let j=0;j<160*160;j++){
    bit=(bit<<1)|(alpha[j*4+3]>=112?1:0);
    if(j%8===7){bits+=byte(bit);bit=0}
   }
   const proc=stream('',width+' 0 -180 -358 1251 1073 d1\nq 1428.57 0 0 1428.57 -178.57 -357.14 cm\n'+
    'BI /W 160 /H 160 /IM true /BPC 1 /D [1 0] /F /AHx ID\n'+bits+'>\nEI\nQ');
   item={font:set.slot,id,width,proc,code:unicode(c)};
   set.chars.push(item);
  }
  cache.set(c,item);return item;
 }
 function embed(set){
  if(typeof set==='number')return set;
  const a=set.chars;
  let map='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n'+
   '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /CL'+set.slot+' def\n/CMapType 2 def\n'+
   '1 begincodespacerange\n<00> <ff>\nendcodespacerange\n';
  for(let i=0;i<a.length;i+=90){
   const sub=a.slice(i,i+90);
   map+=sub.length+' beginbfchar\n'+sub.map(g=>'<'+g.id+'> <'+g.code+'>').join('\n')+'\nendbfchar\n';
  }
  const cmap=stream('',map+'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend');
  const names=a.map(g=>'/g'+g.id);
  return obj('<< /Type /Font /Subtype /Type3 /FontBBox [-180 -358 1251 1073] /FontMatrix [0.001 0 0 0.001 0 0] '+
   '/FirstChar 1 /LastChar '+a.length+' /Widths ['+a.map(g=>g.width).join(' ')+'] /ToUnicode '+cmap+' 0 R '+
   '/Encoding << /Type /Encoding /Differences [1 '+names.join(' ')+'] >> /Resources << >> '+
   '/CharProcs << '+a.map((g,i)=>names[i]+' '+g.proc+' 0 R').join(' ')+' >> >>');
 }
 const measure=(s,size,b=0)=>Array.from(String(s)).reduce((t,c)=>t+glyph(c,b).width,0)*size/1000;
 let content;
 function page(){content=[];pages.push(content)}
 function text(s,x,y,size,color,b=0,align='left',limit=Infinity){
  const width=measure(s,size,b),fit=Math.min(1,limit/(width||1));
  if(align==='right')x-=width*fit;
  if(align==='center')x-=width*fit/2;
  const runs=[];
  for(const c of String(s)){
   const g=glyph(c,b);
   if(!runs.length||runs.at(-1).font!==g.font)runs.push({font:g.font,hex:''});
   runs.at(-1).hex+=g.id;
  }
  content.push(rgb(color)+' BT '+round(fit)+' 0 0 1 '+round(x)+' '+round(h-y)+' Tm '+
   runs.map(r=>'/F'+r.font+' '+round(size)+' Tf <'+r.hex+'> Tj').join(' ')+' ET');
 }
 function rect(x,y,width,height,color){
  content.push(rgb(color)+' '+round(x)+' '+round(h-y-height)+' '+round(width)+' '+round(height)+' re f');
 }
 function figure(x,y,width,height){
  content.push('q '+round(width)+' 0 0 '+round(height)+' '+round(x)+' '+round(h-y-height)+' cm /Fig Do Q');
 }
 function finish(name){
  plane.width=plane.height=1;
  const faces=fonts.map((set,i)=>'/F'+i+' '+embed(set)+' 0 R').join(' ');
  const refs=pages.map(lines=>{
   const id=stream('',lines.join('\n'));
   return obj('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+w+' '+h+'] '+
    '/Resources << /Font << '+faces+' >> /XObject << /Fig '+picture+' 0 R >> >> /Contents '+id+' 0 R >>');
  });
  objects[0]=new Blob(['<< /Type /Catalog /Pages 2 0 R /Lang (ko-KR) >>']);
  objects[1]=new Blob(['<< /Type /Pages /Count '+refs.length+' /Kids ['+refs.map(x=>x+' 0 R').join(' ')+'] >>']);
  const info=obj('<< /Title (Confocal Lab - Practice report) /Author <feff'+unicode(name)+'> /Creator (Hellomymouse - Confocal Lab) >>');
  const parts=['%PDF-1.7\n',new Uint8Array([37,226,227,207,211,10])];
  let offset=parts[0].length+parts[1].length;
  const xref=['0000000000 65535 f '];
  objects.forEach((body,i)=>{
   xref.push(String(offset).padStart(10,'0')+' 00000 n ');
   const entry=new Blob([(i+1)+' 0 obj\n',body,'\nendobj\n']);
   parts.push(entry);offset+=entry.size;
  });
  parts.push('xref\n0 '+xref.length+'\n'+xref.join('\n')+'\ntrailer\n<< /Size '+xref.length+
   ' /Root 1 0 R /Info '+info+' 0 R >>\nstartxref\n'+offset+'\n%%EOF\n');
  return new Blob(parts,{type:'application/pdf'});
 }
 return {page,measure,text,rect,figure,finish};
}

function reportDate(time){
 const d=new Date(time),pad=n=>String(n).padStart(2,'0');
 return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes());
}
function practiceReport(image,name,d,report,opts,legend){
 const {page,text,measure,rect,figure,finish}=practicePdf(image);
 const {cfg,series:p,platform}=d,{counts,total,grid,base,settings}=report;
 const {threshold,diameter,zGap}=base.options;
 const ink='142944',slate='455D74',teal='006C72',gray='C9D6E1',light='EFF5F8';
 const blue='4167CA',green='108361',red='C23E5B',gold='B57609';
 const left=39,right=556,span=right-left,stamp=reportDate(d.capturedAt);
 const n=x=>x.toLocaleString('en-US'),pct=x=>total?(100*x/total).toFixed(1)+'%':'—';
 const exclusive=opts.group==='exclusive',z=p.mapped?p.relative:p.zs,axis=p.mapped?'ΔZ':'Z';
 const {groups,names}=paperGroups(exclusive);
 const spacing=i=>Number(Math.abs(z[i]-z[i-1]).toFixed(2));
 const last=spacing(z.length-1),step=spacing(1);
 const section=opts.source==='max'?'MIP':axis+' '+z[opts.slice]+' µm ('+(opts.slice+1)+'/'+z.length+')';
 const rule=y=>rect(left,y,span,.7,gray);
 function chrome(num){
  page();
  rect(left,29,5,12,blue);rect(left+7,24,5,17,green);rect(left+14,32,5,9,red);
  text('Confocal Lab',left+27,41,15,ink,1);
  text('HELLOMYMOUSE',left+132,40,8.5,slate,1);
  text('SIMULATED DATA',right,40,9,teal,1,'right');
  rule(54);rule(791);
  text(name,left,811,9,ink,1,'left',187);
  text(d.name+'   /   '+platform+'   /   '+stamp,243,811,9,slate,0,'left',238);
  text('0'+num+'   /   02',right,811,9,ink,1,'right');
 }
 function heading(no,title,y,detail){
  text(no,left,y,12,teal,1);text(title,left+25,y,14,ink,1);
  text(detail,right,y,9.5,slate,0,'right',320);
 }
 function pair(x,y,key,value,max=178){
  text(key,x,y,10,slate);
  text(value,x+76,y,10.7,ink,1,'left',max);
 }
 chrome(1);
 text('컨포칼 현미경 실습 보고서',left,94,24,ink,1);
 text(d.name,right,94,12,teal,1,'right',180);
 rect(left,109,span,40,light);rect(left,109,3,40,teal);
 text('실습자',51,133,10,slate);
 text(name,96,134,13,ink,1,'left',241);
 text('촬영 일시',365,133,10,slate);
 text(stamp,543,133,11,ink,1,'right');
 heading('01','촬영 조건',180,platform==='LAS X'?'Leica   /   LAS X':'ZEISS   /   ZEN Blue');
 pair(left,204,'대물렌즈',lensName(cfg));
 pair(304,204,'채널 획득',scanLabel(cfg)+' 촬영  ·  '+d.timing.passes+'회/장');
 pair(left,225,'이미지 크기',d.n+' × '+d.h+' px  ·  8-bit');
 pair(304,225,'핀홀',cfg.pinhole.toFixed(1)+' AU');
 pair(left,246,'Z-stack',z.length+'장  ·  '+axis+' '+z[0]+' ~ '+z.at(-1)+' µm');
 pair(304,246,'픽셀 체류 시간',dwellUs[cfg.speed]+' µs  ·  평균 '+cfg.avg+'회');
 pair(left,267,'단면 간격',step+' µm'+(step===last?'':'  (마지막 '+last+' µm)'));
 pair(304,267,'모의 촬영 시간',d.timing.seconds.toFixed(2)+' s');
 const tile=p.mapped?p.cols+' × '+p.rows+' 타일  ·  타일당 '+cfg.n+' × '+cfg.n+' px  ·  겹침 '+p.overlap+'%  ·  ΔZ는 각 타일의 초점 기준':'단일 시야  ·  '+xyText(cfg);
 text(tile,left,287,9.5,slate,0,'left',span);
 heading('02','채널 설정',321,'Acquisition');
 rect(left,332,span,23,light);
 text('채널',52,348,10,slate,1);
 const positions=[286,414,542];
 ['레이저 출력','Gain','Offset'].forEach((k,i)=>text(k,positions[i],348,10,slate,1,'right'));
 cfg.settings.forEach((s,i)=>{
  const y=372+i*24;
  rect(52,y-8,7,7,[blue,green,red][i]);text(channel[i],68,y,11,ink,1);
  if(platform==='LAS X')text([405,488,561][i]+' nm',121,y,9.5,slate);
  [s.laser+'%',s.gain,s.offset].forEach((v,j)=>text(v,positions[j],y,11,ink,0,'right'));
  rule(y+7);
 });
 heading('03','정량 분석',461,'Spots  /  Coloc     ·     전체 Z-stack '+z.length+'장');
 rect(left,473,span,47,'EAF5F4');
 [['DAPI+ 후보',base.result.spots.length],['검토 후 제외',base.omit.size],['분석한 핵',total]].forEach(([key,value],i)=>{
  const x=left+i*span/3;
  if(i)rect(x,483,1,27,'BFDCD9');
  text(key,x+12,500,10,i===2?teal:slate,1);
  text(n(value),x+span/3-13,502,16,i===2?teal:ink,1,'right');
 });
 text('분류',52,544,10,slate,1);
 text('핵 개수 (n)',414,544,10,slate,1,'right');
 text('DAPI+ 대비 비율',542,544,10,slate,1,'right');
 rule(551);
 const ko={Green:'초록 양성',Red:'빨강 양성',GreenOnly:'초록 단독 양성',RedOnly:'빨강 단독 양성',Double:'이중 양성',Neither:'이중 음성'};
 const line=exclusive?25:31;
 groups.forEach((key,i)=>{
  const y=551+line*i+(exclusive?17:20);
  rect(52,y-8,7,7,[green,red,gold,slate][i]);text(names[i],68,y,11,ink,1);
  text(ko[key],151,y,10,slate);
  text(n(counts[key]),414,y,11,ink,0,'right');
  text(pct(counts[key]),542,y,11,ink,1,'right');
  rule(551+line*(i+1));
 });
 const note=!total?'분석에 남은 DAPI+ 핵이 없어 비율을 계산할 수 없습니다.':exclusive?
  '각 핵은 네 그룹 중 하나에만 포함됩니다.':'초록 양성과 빨강 양성에는 각각 이중 양성 핵이 포함됩니다.';
 text(note,left,671,10,teal,1);
 text('분석 기준',left,699,11,ink,1);
 text('DAPI 피크 ≥ '+threshold+'/255  ·  예상 지름 '+diameter+' grid px  ·  Z 중복 제거 거리 '+zGap+' µm',left,718,10,slate);
 text('평균 신호 기준   AF488 ≥ '+settings.green+'/255   ·   AF568 ≥ '+settings.red+'/255   ·   XY 반경 '+settings.radius+' grid px   ·   '+
  (settings.zRadius?'Z ±'+settings.zRadius+' µm':'중심 단면만 사용'),left,736,10,slate,0,'left',span);
 text('분석 격자 '+grid.w+' × '+grid.h+' px  ·  피겨에 표시한 영상과 관계없이 전체 스택을 분석했습니다.',left,754,10,slate,0,'left',span);
 const alerts=[cfg.fault?'촬영 중 발생한 모의 문제가 측정값에 영향을 줄 수 있습니다.':'',base.result.truncated?'후보 5,000개까지만 분석했습니다.':''].filter(Boolean);
 text(alerts.join('  ')||'이 보고서는 가상 표본으로 수행한 교육용 시뮬레이션 결과입니다.',left,774,9.5,alerts.length?'9B490F':teal,1,'left',span);
 chrome(2);
 heading('04','피겨와 영문 범례',83,cfg.mag+'×    /    '+section+'    /    '+(opts.unit==='pct'?'DAPI+ (%)':'Nuclei (n)'));
 // Reflow the exact generated caption and reserve space for every line.
 // Choose the larger type size that fits with the uncropped figure.
 const [title,...paragraphs]=legend.trim().split(/\n\n/);
 function layout(size){
  const rows=[];
  let y=0;
  for(const p of paragraphs){
   let row='';
   for(const word of p.split(/\s+/)){
    const test=row?row+' '+word:word;
    if(row&&measure(test,size)>span-1){rows.push([row,y]);y+=size*1.32;row=word}
    else row=test;
   }
   rows.push([row,y]);y+=size*1.32+9;
  }
  return {size,rows,height:y-9-size*.32};
 }
 const full=span*image.h/image.w;
 let block;
 for(let pt=11.5;pt>=9;pt-=.25){
  block=layout(pt);
  if(full+block.height<=623)break;
 }
 const fh=Math.min(full,623-block.height),fw=fh*image.w/image.h;
 if(fh<=0)throw Error('Legend too long');
 figure(left+(span-fw)/2,102,fw,fh);
 const top=102+fh+17;
 rule(top);
 text(title,left,top+23,12,ink,1,'left',span);
 for(const [row,offset] of block.rows)text(row,left,top+44+offset,block.size,ink);
 return finish(name);
}

function practiceName(value){
 return value.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'')
  .replace(/\s+/g,' ').trim().slice(0,24).replace(/[\ud800-\udbff]$/,'');
}
function installPracticeReport(currentFigure){
 const start=$('startName'),button=$('figReport'),modal=$('reportDialog'),input=$('reportName');
 const save=$('reportSave'),link=$('reportLink'),status=$('reportStatus'),thumbnail=$('reportFigure');
 let token=0,image=null,download='',active=null;
 function forget(){
  if(download)URL.revokeObjectURL(download);
  download='';link.hidden=true;link.removeAttribute('href');
 }
 function clear(){
  ++token;active=image=null;forget();
  thumbnail.removeAttribute('src');input.value='';save.disabled=true;
 }
 function update(){
  forget();
  const ready=!!practiceName(input.value);
  save.disabled=!ready||!image;
  status.textContent=!active?'피겨를 다시 열어 주세요.':!image?'보고서에 넣을 피겨를 준비하고 있어요…':
    ready?'A4 두 쪽 · 모의 촬영 데이터':'이름이나 닉네임을 입력하면 저장할 수 있어요.';
 }
 start.addEventListener('change',()=>{start.value=practiceName(start.value)});
 start.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();start.blur()}});
 input.addEventListener('input',update);
 input.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!save.disabled)save.click()}
 });
 button.onclick=async()=>{
  const f=currentFigure();
  if(!f||modal.open)return;
  clear();active=f;
  const tick=token,{doc:d,report:r,opts:o}=f;
  input.value=practiceName(start.value);
  thumbnail.src=f.url;
  $('reportDoc').textContent=d.name+' · '+d.platform+' · '+lensName(d.cfg);
  $('reportFacts').textContent=d.series.zs.length+'장 · '+(o.source==='max'?'MIP':'단면 '+(o.slice+1))+
   ' · 전체 스택 DAPI+ '+r.total.toLocaleString('en-US')+'개';
  update();modal.showModal();modal.scrollTop=0;
  (input.value?$('reportClose'):input).focus({preventScroll:true});
  try{
   const pic=await practiceImage(f.paper);
   if(!modal.open||tick!==token)return;
   image=pic;update();
  }catch{
   if(tick!==token)return;
   active=null;
   status.textContent='피겨를 불러오지 못했어요. 닫고 다시 시도해 주세요.';
  }
 };
 save.onclick=()=>{
  const name=practiceName(input.value);
  if(!name||!image||!active||!modal.open||currentFigure()?.url!==active.url)return;
  const {doc,report,opts,legend}=active;
  try{
   if(!download){
    const pdf=practiceReport(image,name,doc,report,opts,legend);
    download=URL.createObjectURL(pdf);
   }
   const safe=name.replace(/[\\/:*?"<>|]/g,'_').replace(/\s+/g,'_');
   start.value=input.value=name;
   link.href=download;link.hidden=false;
   clickLabDownload(modal,download,'Confocal_Lab_'+safe+'_'+doc.name.replaceAll(' ','_')+'_'+reportDate(doc.capturedAt).slice(0,10)+'.pdf');
   status.textContent='PDF를 만들었어요. iPad에서는 PDF를 열고 공유 메뉴에서 파일에 저장할 수 있어요.';
  }catch{
   status.textContent='저장하지 못했어요. '+(download?'PDF 열기를 눌러 직접 저장해 주세요.':'창을 닫고 다시 시도해 주세요.');
  }
 };
 $('reportClose').onclick=()=>modal.close();
 modal.addEventListener('close',()=>{if(!modal.open)clear()});
 return ()=>{
  button.disabled=true;
  if(modal.open){modal.close();clear()}
 };
}

function installStackViewer(){
 let openFigure;
 const dialog=$('volDialog'),stage3=$('volStage'),canvas=$('volCanvas'),guide=$('volOverlay'),busy=$('volBusy');
 const sliders=['Zoom','Stretch','Clip','Density','Threshold'];
 const presets=[['Front',0,0],['Top',0,90],['Side',90,0]];
 const points=new Map(),rad=Math.PI/180;
 let doc=null,vol=null,gpu=null,ticket=0,spin=false,priorTime=0,frame=0,settle=0,fastFrame=false;
 let yaw,pitch,scaleZ,cut,mip,shown,gain,brightness,floor,zoom3,panX,panY,boxOn,baseZ;
// The 3D analysis uses the same RGBA stack as the volume viewer, before
// rendering. A display clip changes the view only, never the analysis domain.
const analysis=(()=>{
 const saved=new WeakMap(),sheet=createCanvas(1);
 const tabs=['Image','Surface','Spots','Coloc'];
 const controls={
  spot:{Channel:'channel',Threshold:'threshold',Diameter:'diameter',ZGap:'zGap'},
  surf:{Channel:'channel',Threshold:'threshold',Size:'minSize'}
 };
 const units={Threshold:' / 255',Diameter:' px',ZGap:' µm',Size:' 복셀'};
 let model=null,surface=null,review=false,projected=[],tap=null;
 const num=v=>v.toLocaleString('en-US');
 const matches=r=>r.key===JSON.stringify(r.options);
 const ready=k=>!!model&&matches(model[k])&&!model[k].error&&!model[k].pending;
 const visible=k=>ready(k)&&model[k].show;
 const kept=()=>model.spot.result.spots.length-model.spot.omit.size;
// Per-nucleus classification. Keep the last reviewed DAPI set even while
// the Spots tool is being used to examine a different fluorescence channel.
const coloc=(()=>{
 const kinds=['Green','Red','Double','GreenOnly','RedOnly','Neither'];
 const columns=['green','red','double','green_only','red_only','neither'];
 const rows=[...kinds,'Pair'];
 const labels={Green:'초록 양성',Red:'빨강 양성',Double:'이중 양성',GreenOnly:'초록만',RedOnly:'빨강만',Neither:'둘 다 음성'};
 const inputs={GreenCut:'green',RedCut:'red',Radius:'radius',Z:'zRadius'};
 const controlsFor=d=>({green:30,red:30,radius:clamp(Math.round(d*.7),1,40),zRadius:1});
 const fmtPct=(n,total)=>n==null||!total?'—':(100*n/total).toFixed(1)+'%';
 const kindFor=row=>row==='Pair'?'Double':row;
 let active=false,data=null,source=null,scores=null,shape='',wait=0;
 function init(diameter){
  if(!model.co)model.co={defaultSpot:{channel:0,diameter,threshold:55,zGap:2.5},settings:controlsFor(diameter),
    base:null,show:true,filter:'',manualRadius:false};
 }
 function pane(name){
  active=name==='Coloc';data=null;
  clearTimeout(wait);wait=0;
  $('coLegend').hidden=true;
  if(!model){source=scores=null;shape=''}
 }
 function remember(r,result){
  const co=model.co,key=JSON.stringify(r.options);
  const prior=co.base;
  // Switching channels must not clear a Set still referenced by DAPI.
  if(!matches(r)){
   const same=r.options.channel===0&&prior?.key===key;
   r.omit=same?prior.omit:new Set();
   r.undo=same?prior.undo:[];
  }
  if(r.options.channel===0){
   co.base={options:{...r.options},key,result,omit:r.omit,undo:r.undo};
   if(!co.manualRadius)co.settings.radius=controlsFor(r.options.diameter).radius;
  }
 }
 function setOptions(){
  const co=model.co,a=co.settings;
  for(const [id,key] of Object.entries(inputs)){
   $('co'+id).value=String(a[key]);
   $('co'+id+'Out').value=id==='Z'?(a[key]?'±'+a[key]+' µm':'중심 단면'):a[key]+(id==='Radius'?' px':' / 255');
  }
  $('coGreenCut').disabled=!doc.cfg.enabled[1];$('coRedCut').disabled=!doc.cfg.enabled[2];
  $('coGrid').textContent=(vol.w!==doc.n||vol.h!==doc.h?'축소 격자 ':'분석 격자 ')+vol.w+' × '+vol.h+' × '+vol.depth+(doc.series.mapped?' · ΔZ':'');
 }
 function render(out,warning,busy=false){
  data=out;
  const co=model.co,n=out?.total,btn=$('coShow'),canSee=!!n&&!!(out.green||out.red);
  $('coTotal').textContent=n==null?'—':num(n);
  $('coBaseCaption').textContent=out?'DAPI 핵 후보'+(out.base.omit.size?' · '+num(out.base.omit.size)+'개 제외':''):'DAPI 핵 후보';
  $('coMessage').textContent=warning;$('coMessage').hidden=!warning;
  $('coMessage').dataset.state=busy?'busy':'note';
  $('coResults').hidden=!out;
  $('coSplit').hidden=!out?.both;
  $('coInclusive').hidden=!out?.both;
  $('coTools').hidden=!doc.cfg.enabled[0];
  $('coOptions').hidden=!out||!out.green&&!out.red;
  $('coCsv').disabled=!out||!out.base.result.spots.length||!out.green&&!out.red;
  $('coReview').disabled=busy||!doc.cfg.enabled[0];
  $('coReview').textContent=out?.base.result.spots.length?'핵 검토':'Spots 설정';
  btn.disabled=!canSee;toggle(btn,canSee&&co.show);
  btn.textContent=canSee&&co.show?'표시 끄기':'표시 켜기';
  const filter=co.filter;
  for(const id of rows){
   const k=kindFor(id),v=out?.counts[k];
   const row=$('co'+id);row.disabled=v==null||!n;
   toggle(row,!!co.show&&k===filter&&!row.disabled);
   $('co'+id+'N').textContent=v==null?'—':num(v);
   $('co'+id+'Pct').textContent=fmtPct(v,n);
   const part=['GreenOnly','RedOnly','Double','Neither'].includes(id)?$('coBar'+id):null;
   if(part)part.style.width=(n&&v!=null?(100*v/n):0)+'%';
  }
  $('coTip').hidden=!canSee;
  $('coTip').textContent=!co.show?'분류 표시가 꺼져 있어요. 항목을 눌러 다시 표시하세요.':
   filter?labels[filter]+' 표시 중 · 다시 누르면 전체를 보여요.':'항목을 누르면 해당 핵만 표시해요. 다시 누르면 모두 보여요.';
  $('coLegend').hidden=!canSee||!co.show||!active;
  if(canSee&&co.show){
   const text=filter?labels[filter]+' '+num(out.counts[filter])+' / '+num(n):
    out.both?'이중 양성 '+num(out.counts.Double)+' / '+num(n)+' · '+fmtPct(out.counts.Double,n):
    out.green?'초록 양성 '+num(out.counts.Green)+' / '+num(n):'빨강 양성 '+num(out.counts.Red)+' / '+num(n);
   $('coLegend').textContent=text;
  }
 }
 function tally(base,forPaper=false){
  const [_,green,red]=doc.cfg.enabled,both=green&&red,a=model.co.settings;
  const spots=base.result.spots,newShape=a.radius+'|'+a.zRadius;
  if(source!==spots||newShape!==shape){
   scores=measureCellSignals(vol,spots,a);
   source=spots;shape=newShape;
  }
  const counts={Green:green?0:null,Red:red?0:null,Double:both?0:null,GreenOnly:both?0:null,RedOnly:both?0:null,Neither:both?0:null};
  let total=0;
  const classes=scores.map(({green:g,red:r},i)=>{
   const gp=green?g>=a.green:null,rp=red?r>=a.red:null;
   const key=gp?(rp?'Double':'GreenOnly'):(rp?'RedOnly':'Neither');
   if(!base.omit.has(i)){
    total++;
    if(gp)counts.Green++;
    if(rp)counts.Red++;
    if(both)counts[key]++;
   }
   return {gp,rp,key};
  });
  if(forPaper)return {counts,total,base,settings:{...a},grid:{w:vol.w,h:vol.h}};
  const notes=[];
  if(!green||!red)notes.push((!green&&!red?'AF488과 AF568':!green?'AF488':'AF568')+' 미촬영 · 두 색을 함께 촬영하면 이중 양성을 계산할 수 있어요.');
  if(!total)notes.push(!spots.length?'검출된 핵이 없어요. Spots에서 DAPI 설정을 확인하세요.':'모든 핵을 검토에서 제외했어요. 제외한 핵을 복원하면 비율이 나와요.');
  if(base.result.truncated)notes.push('5,000개 검출 한도에 도달해 검출된 후보만 집계했어요.');
  render({green,red,both,total,base,counts,classes},notes.join('\n'));
 }
 function sync(){
  if(!active||!model)return;
  $('spotLegend').hidden=true;
  const co=model.co,r=model.spot;
  if(!doc.cfg.enabled[0])return render(null,'DAPI를 촬영하지 않았어요. 핵을 기준으로 세려면 DAPI를 포함해 Z-Stack을 촬영하세요.');
  if(r.options.channel===0){
   if(r.pending)return render(null,'전체 Z-stack에서 DAPI 핵 후보를 찾고 있어요…',true);
   if(!ready('spot')){
    if(!r.key&&!r.error){run('spot');return}
    return render(null,'Spots에서 변경한 DAPI 설정으로 다시 세기를 눌러 주세요.');
   }
  }
  if(!co.base){
   // Coloc can be opened directly after counting red or green spots. The
   // independent DAPI pass never overwrites the other channel's review.
   if(!wait)wait=setTimeout(()=>{
    wait=0;
    if(!active||!model||model.co!==co||!dialog.open)return;
    try{
     if(!co.base){
      const options={...co.defaultSpot};
      co.base={options,key:JSON.stringify(options),result:detectVolumeSpots(vol,options),omit:new Set(),undo:[]};
     }
     sync();queue();
    }catch{render(null,'DAPI 핵 후보를 불러오지 못했어요. Spots에서 DAPI를 선택해 다시 세어 보세요.')}
   },25);
   return render(null,'DAPI 핵 후보를 찾고 있어요…',true);
  }
  setOptions();
  try{tally(co.base)}catch{render(null,'이 스택에서 평균 밝기를 계산하지 못했어요. 핵 위치와 범위를 확인하세요.')}
 }
 for(const [id,key] of Object.entries(inputs)){
  const el=$('co'+id);
  el.oninput=el.onchange=()=>{
   if(!model||!active||el.disabled)return;
   const v=Number(el.value),co=model.co;
   if(!Number.isFinite(v)||co.settings[key]===v)return;
   co.settings[key]=v;
   if(id==='Radius')co.manualRadius=true;
   sync();queue();
  };
 }
 for(const id of rows)$('co'+id).onclick=()=>{
  if(!active||!data)return;
  const co=model.co,k=kindFor(id);
  co.filter=co.show&&co.filter===k?'':k;co.show=true;sync();queue();
 };
 $('coShow').onclick=()=>{
  if(!data)return;
  model.co.show=!model.co.show;sync();queue();
 };
 $('coReset').onclick=()=>{
  if(!model||!active)return;
  const co=model.co;
  co.settings=controlsFor((co.base?.options||co.defaultSpot).diameter);
  co.manualRadius=false;co.filter='';co.show=true;sync();queue();
 };
 $('coReview').onclick=()=>{
  if(!model||!doc.cfg.enabled[0])return;
  const r=model.spot,co=model.co;
  if(r.options.channel!==0){
   clearTimeout(r.pending);
   if(co.base){
    const b=co.base;
    Object.assign(r,{...b,options:{...b.options},show:true,pending:0,error:''});
   }else{
    Object.assign(r,{options:{...co.defaultSpot},key:'',result:null,pending:0,error:'',show:false,omit:new Set(),undo:[]});
   }
   for(const [field,key] of Object.entries(controls.spot))$('spot'+field).value=String(r.options[key]);
  }
  tab('Spots');
  if(ready('spot')&&r.result.spots.length){
   turn(false);review=true;r.show=true;refresh();queue();
  }
 };
 function layer(){
  if(!active)return visible('spot')?model.spot:null;
  return data&&model.co.show&&data.total&&(data.green||data.red)?data.base:null;
 }
 function draw(c,points,radius){
  const {classes}=data,filter=model.co.filter,groups=[[],[],[],[]];
  for(const p of points){
   const {gp,rp,key}=classes[p.i];
   if(filter&&!(filter==='Green'?gp:filter==='Red'?rp:filter===key))continue;
   groups[gp?(rp?3:1):rp?2:0].push(p);
  }
  c.save();c.lineJoin='round';
  const ink=['#b9cce6','#5dff9e','#ff7e89','#ffe26f'];
  for(let g=0;g<4;g++){
   if(!groups[g].length)continue;
   const r=g===0?Math.max(1.25,radius*.58):g===3?radius*1.26:radius;
   c.beginPath();
   for(const {x,y} of groups[g]){
    if(g===3){c.moveTo(x,y-r);c.lineTo(x+r,y);c.lineTo(x,y+r);c.lineTo(x-r,y);c.closePath()}
    else if(g===2){c.rect(x-r*.86,y-r*.86,1.72*r,1.72*r)}
    else{c.moveTo(x+r,y);c.arc(x,y,r,0,Math.PI*2)}
   }
   const thick=g===0?1:g===3?2:1.55;
   c.globalAlpha=(g===0&&!filter) ? .64 : 1;
   c.lineWidth=thick+1.8;c.strokeStyle='#050814ef';c.stroke();
   c.lineWidth=thick;c.strokeStyle=ink[g];c.stroke();
   if(g){c.fillStyle=ink[g]+(g===3?'82':'30');c.fill()}
  }
  c.restore();
 }
 // The figure always uses the original XY frames and the complete reviewed
 // stack, independent of visibility, camera angle and temporary Coloc filters.
 function installPaperUI(){
  const modal=$('figDialog'),paper=$('figCanvas'),preview=$('figTouch'),sheet=$('figPaper');
  const save=$('figSave'),svg=$('figSvg'),status=$('figStatus'),size=$('figSize'),empty=$('figEmpty');
  const select=['figSource','figScale','figGroup','figUnit'],range=$('figSlice'),zoom=$('figEnlarge');
  const archive=$('figZip');
  let pngFile=null,report=null,opts=null,url='',stamp=0,delayed=0;
  const field=$('figLegend'),legendTab=$('legendToggle'),imageTab=$('figImageTab');
  const closeReport=installPracticeReport(()=>modal.open&&pngFile&&report&&opts&&field.value?
   {doc,report,opts,paper,legend:field.value,url}:null);
  const copyText=$('legendCopy'),saveText=$('legendDownload'),words=$('legendCount');
  let reading=false;
  function pageHint(){
   status.textContent=reading?'피겨 설정을 바꾸면 영문 범례도 바뀌어요. PNG와 SVG 파일 설명에도 이 글이 저장돼요.':
    'iPad에서는 미리보기를 길게 눌러 사진 앱에 저장할 수도 있어요.';
  }
  function showText(on){
   reading=on;
   sheet.hidden=size.hidden=zoom.hidden=on;
   $('legendPaper').hidden=words.hidden=!on;
   toggle(legendTab,on);toggle(imageTab,!on);
   legendTab.setAttribute('aria-expanded',String(on));
   if(url)pageHint();
  }
  function setLegend(text){
   field.value=text;
   field.scrollTop=0;
   words.textContent=text?text.split(/\s+/).length+' words':'';
   legendTab.disabled=copyText.disabled=saveText.disabled=!text;
  }
  imageTab.onclick=()=>showText(false);
  legendTab.onclick=()=>showText(true);
  copyText.onclick=async()=>{
   const text=field.value,version=stamp;
   if(!text||!url)return;
   let ok=false;
   try{
    await navigator.clipboard.writeText(text);ok=true;
   }catch{
    if(version!==stamp||!reading||!modal.open)return;
    // Some embedded browsers only support copying an explicit selection.
    try{
     field.focus({preventScroll:true});field.select();field.setSelectionRange(0,text.length);
     ok=!!document.execCommand?.('copy');
    }catch{}
   }
   if(version!==stamp||!reading||!modal.open)return;
   status.textContent=ok?'영문 범례를 복사했어요. 문서에 붙여넣으세요.':'복사가 차단됐어요. 본문을 선택해 복사하거나 TXT로 저장하세요.';
  };
  saveText.onclick=()=>{
   if(!field.value||!url)return;
   downloadLabFile(modal,figureText(),figureStem()+'_legend.txt');
  };
  function release(){
   closeReport();archive.disabled=true;pngFile=null;
   if(url)URL.revokeObjectURL(url);
   url='';preview.hidden=true;preview.removeAttribute('src');
  }
  function stop(){
   ++stamp;clearTimeout(delayed);release();setLegend('');
   paper.hidden=true;save.disabled=svg.disabled=zoom.disabled=true;
  }
  function fit(detail){
   toggle(zoom,detail);zoom.textContent=detail?'화면 맞춤':'크게 보기';
   sheet.classList.toggle('detail',detail);
   sheet.scrollLeft=sheet.scrollTop=0;
  }
  function block(message){
   stop();showText(false);empty.hidden=false;empty.textContent=message;
   status.textContent='';size.textContent='피겨를 만들 수 없어요.';
   for(const id of select)$(id).disabled=true;
   range.disabled=true;
  }
  function summary(){
   const {counts,total,base}=report;
   const fields=opts.group==='exclusive'?['GreenOnly','RedOnly','Double','Neither']:kinds.slice(0,3);
   const rows=['DAPI+ '+num(total)+'개'+(base.omit.size?' ('+num(base.omit.size)+'개 제외)':'')];
   if(!total)rows.push('집계할 핵이 없어 비율을 계산할 수 없어요. Spots에서 검출 결과를 확인하세요.');
   else for(const key of fields)rows.push(labels[key]+'  '+num(counts[key])+'개 · '+fmtPct(counts[key],total));
   if(base.result.truncated)rows.push('검출 한도에 도달해 후보 5,000개까지만 집계했어요.');
   $('figNumbers').textContent=rows.join('\n');
  }
  function schedule(wait=0){
   if(!modal.open||!vol||!model)return;
   stop();const tick=stamp,p=doc.series;
   opts={source:$('figSource').value,slice:Number(range.value)-1,scale:$('figScale').value,length:$('figLength').value,group:$('figGroup').value,unit:$('figUnit').value};
   const z=(p.mapped?p.relative:p.zs)[opts.slice];
   $('figZControl').hidden=opts.source!=='slice';
   $('figZText').value=(p.mapped?'ΔZ ':'Z ')+Number(z.toFixed(2))+' µm · '+range.value+' / '+p.zs.length;
   status.textContent='이미지와 정량 그래프를 준비하고 있어요…';
   delayed=setTimeout(async()=>{
    if(!modal.open||!dialog.open||tick!==stamp)return;
    try{
     if(!report){
      const co=model.co,r=model.spot;
      const missing=channel.filter((_,i)=>!doc.cfg.enabled[i]);
      if(missing.length)return block(missing.join(' · ')+' 채널을 촬영하지 않았어요. 삼중 염색 표본에서 DAPI, AF488, AF568을 모두 켜고 Z-Stack을 촬영하세요.');
      if(r.options.channel===0&&(r.error||r.key&&!matches(r)))return block('Spots에서 변경한 DAPI 설정으로 다시 세기를 눌러 주세요.');
      const options={...(r.options.channel===0?r.options:co.defaultSpot)};
      const base=co.base||{options,result:detectVolumeSpots(vol,options),omit:new Set()};
      report=tally(base,true);
     }
     summary();
     const meta=drawPaperFigure(paper,doc,report,opts);
     size.textContent=meta.width+' × '+meta.height+' px · 300 dpi';
     $('figScaleText').textContent=!meta.scale?'사진에서 스케일바를 숨겼어요.':'스케일바 '+meta.scale+' · '+
      (opts.scale==='px'?'촬영 원본의 픽셀 수를 사용해요.':'20× 한 시야를 512 µm로 가정한 가상 길이예요.');
     paper.hidden=false;
     const caption=figureLegend(doc,report,opts,meta);
     const png=await figurePrintBlob(paper,300,caption);
     if(!modal.open||!dialog.open||tick!==stamp)return;
     pngFile=png;url=URL.createObjectURL(png);archive.disabled=false;
     preview.alt='DAPI, AF488, AF568, Merge · '+meta.description+(meta.scale?' · '+meta.scale:'')+' · '+$('figNumbers').textContent;
     preview.src=url;preview.hidden=false;paper.hidden=true;
     save.disabled=svg.disabled=zoom.disabled=false;
     setLegend(caption);$('figReport').disabled=false;pageHint();
    }catch(err){
     if(tick===stamp&&modal.open)block('피겨를 만들지 못했어요. 창을 닫고 다시 시도하거나 작은 스택을 선택하세요.');
    }
   },wait);
  }
  $('figOpen').onclick=$('figFromColoc').onclick=()=>openFigure();
  openFigure=(photo=null)=>{
   if(!model||!doc||!vol||model.spot.pending||modal.open)return;
   turn(false);queue();stop();showText(false);report=null;fit(false);
   empty.hidden=true;empty.textContent='';size.textContent='';
   $('figNumbers').textContent=$('figScaleText').textContent='';
   $('figDoc').textContent=doc.name+' · '+doc.cfg.mag+'× · '+doc.series.zs.length+'장';
   select.forEach((id,i)=>{$(id).disabled=false;$(id).value=['max','um','positive','pct'][i]});
   range.disabled=false;range.max=String(doc.series.zs.length);range.value=String(doc.k+1);
   if(photo){
    $('figSource').value=photo.source;range.value=String(photo.slice);$('figScale').value=photo.scale;
   }
   chooseBarLength(doc,$('figScale').value,$('figLength'),$('figLengthBox'),photo?.length);
   modal.showModal();$('figClose').focus({preventScroll:true});$('figChoices').scrollTop=0;schedule(15);
  };
  for(const id of select)$(id).onchange=()=>{
   if(id==='figScale')chooseBarLength(doc,$('figScale').value,$('figLength'),$('figLengthBox'));
   schedule();
  };
  $('figLength').onchange=()=>schedule();
  range.oninput=()=>schedule(80);
  range.onchange=()=>schedule();
  zoom.onclick=()=>fit(!sheet.classList.contains('detail'));
  $('figClose').onclick=()=>modal.close();
  modal.addEventListener('close',()=>{
   if(modal.open)return;
   stop();report=opts=null;paper.width=paper.height=1;
  });
  function figureStem(){
   return 'SIM_'+doc.name.replaceAll(' ','_')+'_Figure_'+(opts.source==='max'?'MIP':'Z'+(opts.slice+1))+'_'+opts.group+'_'+opts.unit;
  }
  function figureSvg(){
   const image=drawPaperFigure(paper,doc,report,opts,true,field.value);
   return new Blob([image.svg],{type:'image/svg+xml;charset=utf-8'});
  }
  function figureText(){
   return new Blob([field.value+'\n'],{type:'text/plain;charset=utf-8'});
  }
  function quantification(){
   const {counts,total,base}=report;
   const {groups,names}=paperGroups(opts.group==='exclusive');
   const plane=opts.source==='max'?'MIP':'Z'+(opts.slice+1);
   const bar=opts.scale==='off'?'':paperGeometry(doc,opts.scale,opts.length).barLabel;
   const rows=['category,count,percent_of_dapi,dapi_total,excluded,source,unit,plane,scale_bar'];
   groups.forEach((key,i)=>{
    const count=counts[key];
    rows.push([names[i],count,total?(count*100/total).toFixed(1):'',total,base.omit.size,'simulation',opts.unit,plane,bar].join(','));
   });
   return new Blob(['\uFEFF',rows.join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'});
  }
  save.onclick=()=>{if(pngFile)clickLabDownload(modal,url,figureStem()+'.png')};
  svg.onclick=()=>{
   if(!pngFile||!report)return;
   try{downloadLabFile(modal,figureSvg(),figureStem()+'.svg')}
   catch{status.textContent='SVG를 만들지 못했어요. PNG로 저장해 보세요.'}
  };
  archive.onclick=async()=>{
   if(!pngFile||!report||archive.disabled)return;
   const id=stamp,stem=figureStem();
   archive.disabled=true;
   status.textContent='피겨, 영문 범례, 정량 표를 ZIP으로 묶고 있어요…';
   try{
    const bundle=await makeLabZip([
     {name:stem+'.png',blob:pngFile},{name:stem+'.svg',blob:figureSvg()},
     {name:stem+'_legend.txt',blob:figureText()},{name:stem+'_quantification.csv',blob:quantification()}
    ]);
    if(id!==stamp||!modal.open)return;
    downloadLabFile(modal,bundle,stem+'.zip');
    status.textContent='PNG, SVG, 영문 범례 TXT, 정량 CSV를 하나의 ZIP으로 묶었어요.';
   }catch{if(id===stamp)status.textContent='ZIP을 만들지 못했어요. 피겨와 영문 범례를 따로 저장해 보세요.'}
   finally{if(id===stamp&&modal.open)archive.disabled=false}
  };
 }
 installPaperUI();
 $('coCsv').onclick=()=>{
  if(!data||!active)return;
  const {base,green,red,both,classes,counts,total}=data,o=base.options,a=model.co.settings;
  const summary=[],fields=[];
  for(let j=0;j<kinds.length;j++){
   const n=counts[kinds[j]];
   fields.push(columns[j]+'_n',columns[j]+'_pct');
   summary.push(n??'',!total||n==null?'':(100*n/total).toFixed(4));
  }
  const lines=[['spot_id','included','x_original_px_0based','y_original_px_0based',doc.series.mapped?'delta_z_um':'z_um','dapi_peak',
    'green_mean','red_mean','green_positive','red_positive','double_positive','category','green_threshold','red_threshold',
    'radius_grid_px','z_radius_um','dapi_total',...fields,'dapi_threshold','diameter_grid_px','z_gap_um',
    'grid_width','grid_height','source_width','source_height','z_planes','truncated','source']];
  const px=(q,n,m)=>Number(((q+.5)*n/m-.5).toFixed(3));
  base.result.spots.forEach((p,i)=>{
   const row=classes[i],score=scores[i];
   lines.push([i+1,base.omit.has(i)?0:1,px(p.x,doc.n,vol.w),px(p.y,doc.h,vol.h),p.z,p.peak,
    green?score.green:'',red?score.red:'',green?+row.gp:'',red?+row.rp:'',both?+(row.gp&&row.rp):'',
    both?columns[kinds.indexOf(row.key)]:'',green?a.green:'',red?a.red:'',a.radius,a.zRadius,total,...summary,
    o.threshold,o.diameter,o.zGap,vol.w,vol.h,doc.n,doc.h,vol.depth,+base.result.truncated,'simulation']);
  });
  downloadAnalysisCsv(lines,'DAPI_Coloc');
 };
 return {init,pane,remember,sync,layer,draw,active:()=>active};
})();

 function sheetReady(on){
  $('figOpen').disabled=$('figFromColoc').disabled=!on;
  for(const t of tabs)$('vol'+t+'Tab').disabled=!on;
 }
 function selectPane(name){
  coloc.pane(name);
  review=false;tap=null;
  for(const t of tabs){
   const selected=name===t;
   toggle($('vol'+t+'Tab'),selected);
   const pane=$('vol'+t+'Pane');pane.hidden=!selected;
   if(selected)pane.scrollTop=0;
  }
 }
 function clear(){
  for(const k of ['spot','surf']){
   if(model)clearTimeout(model[k].pending);
   if(model)model[k].pending=0;
   $(k+'Legend').hidden=true;
  }
  model=surface=tap=null;projected=[];sheet.width=sheet.height=1;
  canvas.classList.remove('reviewing');sheetReady(false);selectPane('Image');
 }
 function start(){
  const firstChannel=ids.find(i=>doc.cfg.enabled[i]);
  if(firstChannel==null)return;
  const diameter=clamp(Math.round(9*(doc.cfg.n/512)*(doc.cfg.mag/20)*(vol.w/doc.n)),2,40);
  const initial=options=>({options,key:'',result:null,show:false,pending:0,error:''});
  if(!saved.has(doc))saved.set(doc,{
   spot:{...initial({channel:firstChannel,threshold:55,diameter,zGap:2.5}),omit:new Set(),undo:[]},
   surf:initial({channel:doc.cfg.enabled[1]?1:firstChannel,threshold:60,minSize:20}),
   alpha:85
  });
  model=saved.get(doc);coloc.init(diameter);
  for(const k of ['spot','surf']){
   for(const i of ids)$(k+'Opt'+i).disabled=!doc.cfg.enabled[i];
   for(const [field,key] of Object.entries(controls[k])){
    $(k+field).value=String(model[k].options[key]);
   }
  }
  $('surfAlpha').value=String(model.alpha);
  sheetReady(true);refresh();
  // Only light settings and reviewed candidates survive closing a viewer.
  // Recreate the 3D mask on demand instead of keeping one per document.
  if(model.surf.show&&matches(model.surf))run('surf');
 }
 function refresh(){
  if(!model)return;
  const {spot,surf}=model;
  $('figOpen').disabled=$('figFromColoc').disabled=!!spot.pending;
  const descriptor=(vol.w===doc.n&&vol.h===doc.h?'분석 격자 ':'축소한 분석 격자 ')+vol.w+' × '+vol.h+' × '+vol.depth+
    (doc.series.mapped?' · 타일 중심 기준 ΔZ':'')+' · 전체 Z-stack을 분석해요. 화면에서 Z를 잘라도 집계는 그대로예요.';
  $('surfNote').textContent=$('spotNote').textContent=descriptor;
  $('surfAlphaOut').value=model.alpha+'%';
  for(const k of ['surf','spot']){
   const r=model[k],ok=ready(k),on=visible(k),which=k==='spot'?'점':'표면';
   for(const [field,key] of Object.entries(controls[k])){
    if(field!=='Channel')$(k+field+'Out').value=String(r.options[key])+units[field];
   }
   const show=$(k+'Show');
   toggle(show,on);show.disabled=!ok;
   show.textContent=which+(on?' 숨기기':' 표시');
   $(k+'Run').disabled=!!r.pending;
   $(k+'Count').textContent=ok?num(k==='spot'?kept():r.result.count):'—';
   const summary=$(k+'Summary');
   summary.dataset.pending=ok?'no':'yes';
   if(!ok)summary.textContent=r.pending?'전체 단면을 분석하고 있어요…':r.error||
    (k==='spot'?(r.omit.size?'다시 세면 검토한 점이 초기화돼요.':'새 기준으로 다시 세기를 눌러 주세요.'):'새 기준으로 표면 만들기를 눌러 주세요.');
   $(k+'Legend').hidden=!on;
  }
  const label=channel[spot.options.channel],dapi=spot.options.channel===0;
  $('spotKind').textContent=dapi?'추정 세포 수':'신호 후보 수';
  if(ready('spot')){
   const n=spot.result.spots.length,removed=spot.omit.size;
   if(spot.result.truncated)$('spotKind').textContent='검출 한도 내 포함 수';
   $('spotSummary').textContent=label+' · '+(dapi?'핵 후보 ':'신호 ')+num(n)+'개 · 제외 '+num(removed)+'개'+
     (spot.result.truncated?'\n검출 한도 5,000개에 도달했어요. 밝기 기준을 높이거나 시야를 좁혀 보세요.':n?'':'\n채널과 밝기 기준, 예상 지름을 확인해 보세요.');
   $('spotLegend').textContent='Spots · '+label+'  '+num(kept())+(spot.result.truncated?' (한도)':'');
  }
  if(ready('surf')){
   const r=surf.result,name=channel[surf.options.channel];
   $('surfSummary').textContent=name+' · '+num(r.voxels)+' 복셀'+
    (r.count?'':'\n밝기 기준이나 최소 크기를 낮춰 보세요.');
   $('surfLegend').textContent='Surface · '+name+'  '+num(r.count);
  }
  $('spotCsv').disabled=!ready('spot')||!spot.result.spots.length;
  $('spotEdit').disabled=$('spotCsv').disabled;
  $('spotUndo').disabled=!ready('spot')||!spot.undo.length;
  coloc.sync();
  if(!visible('spot'))review=false;
  toggle($('spotEdit'),review);$('spotEdit').textContent=review?'검토 완료':'점 검토';
  canvas.classList.toggle('reviewing',review);
  $('spotGuide').textContent=review?
   '노란 점을 톡 눌러 제외하고, ×를 다시 누르면 복원돼요. 겹친 점은 확대하거나 옆으로 돌려 보세요.':
   (dapi?'DAPI 핵 후보 1개를 세포 1개로 가정해요. 지름과 Z 거리를 키우면 가까운 점을 하나로 세기 쉬워요. 점 검토로 잘못 잡힌 점을 제외할 수 있어요.':
    '밝은 점과 섬유도 포함될 수 있어요. '+(doc.cfg.enabled[0]?'핵을 기준으로 세려면 DAPI를 선택하세요.':'핵을 기준으로 세려면 DAPI를 켜고 다시 촬영하세요.'));
 }
 function run(k){
  if(!model||!vol)return;
  const r=model[k];
  if(r.pending||!doc.cfg.enabled[r.options.channel])return;
  turn(false);review=false;tap=null;r.error='';projected=[];
  const previous=model;
  r.pending=setTimeout(()=>{
   if(!dialog.open||!vol||model!==previous)return;
   r.pending=0;
   try{
    if(k==='spot'){
     const result=detectVolumeSpots(vol,r.options);
     coloc.remember(r,result);
     r.result=result;
    }else{
     surface=createStackSurface(vol,r.options);
     r.result={count:surface.count,voxels:surface.voxels};
    }
    r.key=JSON.stringify(r.options);r.show=true;
   }catch(err){
    r.error='분석을 끝내지 못했어요. 기준을 바꾸거나 작은 스택으로 다시 시도하세요.';
    r.show=false;
   }
   refresh();queue();
  },25);
  refresh();queue();
 }
 function tab(t){
  if(!model)return;
  selectPane(t);
  const k=t==='Spots'?'spot':t==='Surface'?'surf':'';
  if(k&&(!model[k].key||k==='surf'&&matches(model.surf)&&model.surf.show&&!surface))run(k);
  else {refresh();queue()}
 }
 for(const t of tabs)$('vol'+t+'Tab').onclick=()=>tab(t);
 for(const k of ['spot','surf']){
  for(const [field,key] of Object.entries(controls[k])){
   const el=$(k+field);
   el.onchange=el.oninput=()=>{
    if(!model)return;
    const v=Number(el.value),r=model[k];
    if(!Number.isFinite(v)||field==='Channel'&&!doc.cfg.enabled[v]){el.value=String(r.options[key]);return}
    if(r.options[key]===v)return;
    clearTimeout(r.pending);r.pending=0;
    r.options[key]=v;r.error='';review=false;tap=null;
    if(k==='surf'&&matches(r)&&r.show&&!surface)run(k);
    else {refresh();queue()}
   };
  }
  $(k+'Run').onclick=()=>run(k);
  $(k+'Show').onclick=()=>{
   if(!ready(k))return;
   if(k==='surf'&&!surface&&!model.surf.show){run(k);return}
   model[k].show=!model[k].show;refresh();queue();
  };
 }
 $('surfAlpha').oninput=$('surfAlpha').onchange=e=>{
  if(!model)return;
  model.alpha=Number(e.target.value);
  $('surfAlphaOut').value=model.alpha+'%';preview();
 };
 $('spotEdit').onclick=()=>{
  if(!ready('spot'))return;
  turn(false);review=!review;model.spot.show=true;tap=null;refresh();queue();
 };
 function flip(i){
  const set=model.spot.omit;
  if(set.has(i))set.delete(i);else set.add(i);
  refresh();queue();
 }
 $('spotUndo').onclick=()=>{
  if(!ready('spot')||!model.spot.undo.length)return;
  model.spot.show=true;flip(model.spot.undo.pop());
 };
 function down(e,sole){
  tap=review&&sole&&!e.shiftKey?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
 }
 function moving(e){
  if(!tap||tap.id!==e.pointerId)return false;
  if(Math.hypot(tap.x-e.clientX,tap.y-e.clientY)<5)return true;
  tap=null;return false;
 }
 function up(e){
  if(!tap||tap.id!==e.pointerId)return;
  const short=Math.hypot(tap.x-e.clientX,tap.y-e.clientY)<5;
  tap=null;
  if(!short||!review||!visible('spot')||e.type!=='pointerup')return;
  const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
  let best=-1,dist=Infinity;
  for(const dot of projected){
   const d=(dot.x-x)**2+(dot.y-y)**2;
   if(d<=Math.max(11,dot.radius+4)**2&&d<dist){best=dot.i;dist=d}
  }
  if(best===-1)return;
  model.spot.undo.push(best);flip(best);
 }
 // Project every accepted candidate in the same camera frame as the stack.
 // Spot markers are annotations, including points behind a surface.
 function draw(s,w,h,fast){
  projected=[];
  if(!model)return;
  const markers=coloc.layer();
  if(!markers&&!visible('surf'))return;
  const c=guide.getContext('2d');
  c.save();c.scale(guide.width/w,guide.height/h);
  if(visible('surf')&&surface&&surface.voxels){
   const factor=Math.min(1.5,guide.width/w,(fast?335:915)/Math.max(w,h));
   const a=Math.max(1,Math.round(w*factor)),b=Math.max(1,Math.round(h*factor));
   if(sheet.width!==a||sheet.height!==b){sheet.width=a;sheet.height=b}
   drawStackSurface(sheet,surface,s,fast);
   c.globalAlpha=model.alpha/100;c.drawImage(sheet,0,0,w,h);c.globalAlpha=1;
  }
  if(markers){
   const r=markers,spots=r.result.spots;
   const lo=Math.min(vol.zs[0],vol.zs.at(-1)),range=Math.abs(vol.zs.at(-1)-vol.zs[0]);
   const m=h/s.span,unit=s.box[0]*m/vol.w;
   const radius=clamp(unit*r.options.diameter*.46,spots.length>1500?1.35:2.25,13);
   const dot=(a,b,c,v)=>a*v[0]+b*v[1]+c*v[2];
   for(let i=0;i<spots.length;i++){
    const p=spots[i],t=(p.z-lo)/range,excluded=r.omit.has(i);
    if(t>s.clip+1e-7||excluded&&!review)continue;
    const u=((p.x+.5)/vol.w-.5)*s.box[0],v=((p.y+.5)/vol.h-.5)*s.box[1],z=(t-.5)*s.box[2];
    const x=w/2+(dot(u,v,z,s.right)+s.panX)*m,y=h/2+(dot(u,v,z,s.down)+s.panY)*m;
    if(x< -radius||x>w+radius||y< -radius||y>h+radius)continue;
    projected.push({x,y,i,radius,excluded});
   }
   if(coloc.active()){coloc.draw(c,projected,radius);c.restore();return}
   const line=radius<2?.9:1.35;
   c.beginPath();
   for(const p of projected)if(!p.excluded){
    c.moveTo(p.x+radius,p.y);c.arc(p.x,p.y,radius,0,Math.PI*2);
   }
   c.fillStyle='#ffcd482b';c.fill();
   c.lineWidth=line+1.6;c.strokeStyle='#130e05ba';c.stroke();
   c.lineWidth=line;c.strokeStyle='#ffdc68';c.stroke();
   if(review&&r.omit.size){
    c.beginPath();
    for(const {x,y,excluded} of projected)if(excluded){
     const a=Math.max(4,radius*.85);
     c.moveTo(x-a,y-a);c.lineTo(x+a,y+a);c.moveTo(x-a,y+a);c.lineTo(x+a,y-a);
    }
    c.strokeStyle='#190d0d';c.lineWidth=4;c.stroke();
    c.strokeStyle='#ffaaaa';c.lineWidth=2;c.stroke();
   }
  }
  c.restore();
 }
 $('spotCsv').onclick=()=>{
  if(!ready('spot')||!model.spot.result.spots.length)return;
  const r=model.spot,o=r.options,kind=o.channel===0?'nucleus_candidate':'signal_candidate';
  const rows=[['spot_id','included','channel','candidate_type','x_original_px_0based','y_original_px_0based',
   doc.series.mapped?'delta_z_um':'z_um','peak_8bit','threshold_8bit','diameter_grid_px','z_gap_um',
   'grid_width','grid_height','source_width','source_height','z_planes','accepted_total','truncated','source']];
  const mapPx=(x,n,m)=>Number(((x+.5)*n/m-.5).toFixed(3));
  r.result.spots.forEach((p,i)=>rows.push([i+1,r.omit.has(i)?0:1,channel[o.channel],kind,
   mapPx(p.x,doc.n,vol.w),mapPx(p.y,doc.h,vol.h),p.z,p.peak,o.threshold,o.diameter,o.zGap,
   vol.w,vol.h,doc.n,doc.h,vol.depth,kept(),+r.result.truncated,'simulation']));
  downloadAnalysisCsv(rows,channel[o.channel]+'_Spots');
 };
 function downloadAnalysisCsv(rows,suffix){
  const blob=new Blob(['\ufeff',rows.map(row=>row.join(',')).join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'});
  const link=document.createElement('a'),url=URL.createObjectURL(blob);
  link.href=url;link.download='SIM_'+doc.name.replaceAll(' ','_')+'_'+suffix+'.csv';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),15000);
 }
 return {start,clear,draw,down,moving,up};
})();

 const drawSize=()=>[Math.max(1,stage3.clientWidth),Math.max(1,stage3.clientHeight)];
 function basis(w,h){
  const a=yaw*rad,b=pitch*rad,sa=Math.sin(a),ca=Math.cos(a),sb=Math.sin(b),cb=Math.cos(b);
  const long=Math.max(doc.n,doc.h),box=[doc.n/long,doc.h/long,baseZ*scaleZ];
  const right=[ca,0,sa],down=[sa*sb,cb,-ca*sb],eye=[-sa*cb,sb,ca*cb];
  // Keep a constant camera distance through a turn. XY and Z do not have
  // a measured common physical scale in this simulated microscope.
  const size=Math.hypot(...box);
  const span=1.035*size*Math.max(1,h/w)/zoom3;
  return {right,down,eye,box,span,channels:[+shown[2],+shown[1],+shown[0]],threshold:floor,density:mip?brightness:gain,clip:cut,mip,panX,panY};
 }
 function overlays(s,w,h){
  const c=guide.getContext('2d');
  c.clearRect(0,0,guide.width,guide.height);
  if(!boxOn)return;
  const m=h/s.span,dot=(p,v)=>p[0]*v[0]+p[1]*v[1]+p[2]*v[2];
  const pt=p=>[w*.5+(dot(p,s.right)+panX)*m,h*.5+(dot(p,s.down)+panY)*m];
  const line=(u,v)=>{c.beginPath();c.moveTo(...u);c.lineTo(...v);c.stroke()};
  const corners=[];
  c.save();c.scale(guide.width/w,guide.height/h);
  for(let i=0;i<8;i++)corners.push(pt(s.box.map((n,k)=>n*((i&(1<<k)?1:0)-.5))));
  c.lineWidth=1;c.strokeStyle='#9fc1e277';
  for(let i=0;i<8;i++)for(let k=1;k<8;k*=2)if(!(i&k))line(corners[i],corners[i+k]);
  if(cut<1){
   c.strokeStyle='#7cf7e7';c.setLineDash([5,4]);
   const ring=[0,1,3,2,0].map(i=>pt([(i&1?.5:-.5)*s.box[0],(i&2?.5:-.5)*s.box[1],(cut-.5)*s.box[2]]));
   for(let i=1;i<5;i++)line(ring[i-1],ring[i]);
   c.setLineDash([]);
  }
  const l=Math.max(16,Math.min(31,h*.068,w*.069)),o=[l+25,h-l-24];
  c.beginPath();c.arc(...o,l+19,0,Math.PI*2);c.fillStyle='#091321b0';c.fill();
  c.font='bold 12px ui-monospace,monospace';c.textAlign='center';c.textBaseline='middle';c.lineWidth=2;
  for(const i of [0,1,2]){
   const dx=s.right[i],dy=s.down[i];
   c.strokeStyle=c.fillStyle=['#ff949c','#85efb9','#83bfff'][i];
   if(Math.hypot(dx,dy)<.15){
    c.beginPath();c.arc(...o,4,0,Math.PI*2);c.stroke();continue;
   }
   line(o,[o[0]+l*dx,o[1]+l*dy]);
   c.fillText('XYZ'[i],o[0]+(l+10)*dx,o[1]+(l+10)*dy);
  }
  c.restore();
 }
 function paint(fast=false){
  if(!vol||!dialog.open)return;
  const [w,h]=drawSize(),s=basis(w,h);
  const cap=gpu?(fast?405:1050):(fast?212:538);
  const factor=Math.min(window.devicePixelRatio||1,cap/Math.max(w,h));
  const cw=Math.max(1,Math.round(w*factor)),ch=Math.max(1,Math.round(h*factor));
  if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch}
  const dpr=Math.min(2,window.devicePixelRatio||1),gw=Math.round(w*dpr),gh=Math.round(h*dpr);
  if(guide.width!==gw||guide.height!==gh){guide.width=gw;guide.height=gh}
  if(gpu){
   try{gpu.draw(canvas,s,fast)}
   catch(e){gpu.dispose();gpu=null;return paint(fast)}
  }else renderStackCPU(canvas,vol,s,fast);
  overlays(s,w,h);analysis.draw(s,w,h,fast);
  $('volAngles').textContent=Math.round(yaw)+'° / '+Math.round(pitch)+'°';
  const lo=Math.min(vol.zs[0],vol.zs.at(-1)),hi=Math.max(vol.zs[0],vol.zs.at(-1));
  const capZ=Number((lo+cut*(hi-lo)).toFixed(2));
  $('volLayer').textContent=(doc.series.mapped?'ΔZ ':'Z ')+lo+' → '+capZ+' µm';
  $('volExport').disabled=false;busy.hidden=true;
 }
 function queue(fast=false){
  if(!vol||!dialog.open)return;
  fastFrame=fast;
  if(!frame)frame=requestAnimationFrame(now=>{
   frame=0;
   if(!vol||!dialog.open)return;
   if(spin){
    if(priorTime)yaw=angle(yaw+Math.min(140,now-priorTime)*.023);
    priorTime=now;
   }
   paint(fastFrame||spin);
   if(spin&&!document.hidden)queue(true);
  });
 }
 function preview(){
  clearTimeout(settle);queue(true);
  settle=setTimeout(()=>queue(),180);
 }
 const angle=deg=>((deg+180)%360+360)%360-180;
 function turn(on){
  spin=on;priorTime=0;
  $('volSpin').innerHTML=on?'Ⅱ　정지':'<i>'+icon('play')+'</i>자동 회전';
  toggle($('volSpin'),on);
 }
 function labels(){
  const values=[Math.round(zoom3*100),Math.round(scaleZ*100),Math.round(cut*100),Math.round((mip?brightness:gain)*100),floor];
  sliders.forEach((k,i)=>{
   const el=$('vol'+k);el.value=String(values[i]);
   $('vol'+k+'Out').value=i===4?String(floor):i===1?(values[i]/100)+'×':values[i]+'%';
  });
  const densityTitle=mip?'밝기':'불투명도';
  $('volDensityLabel').textContent=densityTitle;
  $('volDensity').setAttribute('aria-label',densityTitle);
  $('volBox').checked=boxOn;
  toggle($('volMip'),mip);toggle($('volBlend'),!mip);
  $('volExplain').textContent=mip?'시선 방향에서 채널별로 가장 밝은 신호를 보여요.':'앞쪽부터 빛을 겹쳐 깊이와 구조를 보여요.';
  for(const i of ids){
   const el=$('volCh'+i);
   el.disabled=!doc.cfg.enabled[i];
   el.title=el.disabled?'촬영하지 않은 채널':channel[i]+' 표시 전환';
   toggle(el,shown[i]);
  }
 }
 function reset(){
  turn(false);yaw=-18;pitch=18;zoom3=1;scaleZ=1;cut=1;floor=12;gain=1.5;brightness=1;
  panX=panY=0;mip=false;boxOn=true;
  shown=doc.cfg.enabled.slice();labels();queue();
 }
 function cleanup(){
  if($('figDialog').open)$('figDialog').close();
  ++ticket;turn(false);points.clear();
  cancelAnimationFrame(frame);frame=0;clearTimeout(settle);
  if(gpu)gpu.dispose();
  analysis.clear();doc=vol=gpu=null;canvas.width=guide.width=1;canvas.height=guide.height=1;
 }
 async function enter(photo=null){
  const d=current;
  if(!d?.series?.stack||d.series.zs.length<2||job||mode||FaultGame.blocked()||dialog.open)return;
  endDrive();stopHold();haltPlayback();closeDesk();grip=null;
  if(doc)cleanup();else analysis.clear();
  const id=++ticket,alive=()=>ticket===id&&dialog.open;
  doc=d;const p=d.series;
  $('volTitle').textContent=d.name+' · 3D 보기';
  $('volMeta').textContent=d.n+' × '+d.h+' px · '+p.zs.length+'장 · '+(p.mapped?'타일별 ':'')+'Z 간격 '+p.interval+' µm'+(shortTail(p)?' *':'');
  $('volLayer').textContent=$('volAngles').textContent=$('volData').textContent='';
  $('volExport').disabled=true;
  busy.hidden=false;busy.textContent='단면을 쌓고 있어요…';
  dialog.showModal();$('volClose').focus({preventScroll:true});
  reset();
  try{
   let data=getStackVolume(d);
   if(!data){
    // Evicted documents are reconstructed with the original per-tile seed,
    // including any photo damage. Closing the viewer abandons the rebuild.
    data=createStackVolume(d);
    if(!data)throw Error('Volume size');
    let last=performance.now();
    for(let k=0;k<data.depth;k++){
     if(!alive())return;
     if(!packStackPlane(data,readLayer(d,k),k))throw Error('Missing slice');
     if(performance.now()-last>24){
      busy.textContent='단면을 쌓고 있어요 · '+(k+1)+' / '+data.depth;
      await new Promise(resolve=>setTimeout(resolve,10));last=performance.now();
     }
    }
    if(!alive())return;
    cacheStackVolume(d,data);
   }
   if(!alive())return;
   vol=data;
   const range=Math.abs(data.zs[0]-data.zs.at(-1));
   baseZ=clamp(range*.0125*(d.cfg.mag/20)*(d.cfg.n/Math.max(d.n,d.h)),.045,1.15);
   $('volData').textContent='3D 표시용 '+data.w+' × '+data.h+' × '+data.depth+' · Z 폭 '+Number(range.toFixed(2))+' µm'+
    (shortTail(p)?'\n* 마지막 간격 '+Number(Math.abs(data.zs.at(-1)-data.zs.at(-2)).toFixed(2))+' µm':'')+
    (p.mapped?'\n각 타일의 중심을 ΔZ 0으로 맞췄어요.':'')+
    '\n단면 사이를 보간했어요. Z 두께는 보기용이며 실제 가로·세로 대비 비율과 다를 수 있어요.';
   analysis.start();
   try{gpu=uploadStackGL(vol)}catch{gpu=null}
   preview();
   if(photo)openFigure(photo);
  }catch(e){
   vol=null;busy.textContent='3D를 열 수 없어요. 창을 닫고 단면 수나 해상도를 줄여 다시 시도해 주세요.';
  }
 }
 installPhotoExport(enter);
 showPracticeFigure=()=>enter({source:'max',slice:current.k+1,scale:'um'});
 $('volOpen').onclick=$('volProcess').onclick=()=>enter();
 $('volClose').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{if(!dialog.open)cleanup()});
 $('volReset').onclick=reset;
 $('volSpin').onclick=()=>{if(!vol)return;turn(!spin);queue()};
 for(const [id,a,b] of presets)$('vol'+id).onclick=()=>{
  turn(false);yaw=a;pitch=b;panX=panY=0;zoom3=1;labels();queue();
 };
 $('volMip').onclick=()=>{mip=true;labels();queue()};
 $('volBlend').onclick=()=>{mip=false;labels();queue()};
 $('volBox').onchange=e=>{boxOn=e.target.checked;queue()};
 for(const i of ids)$('volCh'+i).onclick=()=>{
  if(!doc.cfg.enabled[i])return;
  shown[i]=!shown[i];labels();queue();
 };
 for(const k of sliders){
  const el=$('vol'+k);
  el.oninput=()=>{
   const v=Number(el.value);
   if(k==='Stretch')scaleZ=v/100;
   if(k==='Zoom')zoom3=v/100;
   if(k==='Clip')cut=v/100;
   if(k==='Density'){if(mip)brightness=v/100;else gain=v/100}
   if(k==='Threshold')floor=v;
   labels();preview();
  };
  el.onchange=()=>{clearTimeout(settle);queue()};
 }
 function pan(dx,dy){
  const [w,h]=drawSize(),pixel=basis(w,h).span/h;
  panX=clamp(panX+dx*pixel,-.78,.78);panY=clamp(panY+dy*pixel,-.78,.78);
 }
 function rotate(dx,dy){
  yaw=angle(yaw+dx);pitch=angle(pitch-dy);
 }
 canvas.onpointerdown=e=>{
  if(!vol||e.button!==0||points.size>=2)return;
  e.preventDefault();turn(false);
  analysis.down(e,!points.size);canvas.setPointerCapture(e.pointerId);points.set(e.pointerId,[e.clientX,e.clientY]);
 };
 canvas.onpointermove=e=>{
  const old=points.get(e.pointerId);
  if(!old||!vol||analysis.moving(e))return;
  const [x,y]=[e.clientX,e.clientY],dx=x-old[0],dy=y-old[1];
  if(points.size===2){
   const other=[...points.values()].find(a=>a!==old);
   const distance=(a,b)=>Math.max(8,Math.hypot(a-other[0],b-other[1]));
   zoom3=clamp(zoom3*distance(x,y)/distance(...old),.5,3.2);pan(dx*.5,dy*.5);labels();
  }else if(e.shiftKey)pan(dx,dy);
  else{
   const sensitivity=195/Math.max(220,Math.min(...drawSize()));
   rotate(dx*sensitivity,dy*sensitivity);
  }
  points.set(e.pointerId,[x,y]);preview();
 };
 canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
  if(!points.delete(e.pointerId))return;
  analysis.up(e);
  clearTimeout(settle);queue();
 };
 canvas.onwheel=e=>{
  if(!vol)return;
  e.preventDefault();
  zoom3=clamp(zoom3*Math.exp(-e.deltaY*.0018),.5,3.2);labels();preview();
 };
 canvas.onkeydown=e=>{
  if(!vol)return;
  if(e.key==='Home'){e.preventDefault();reset();return}
  const dir={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
  if(!dir)return;
  e.preventDefault();turn(false);
  if(e.shiftKey)pan(15*dir[0],15*dir[1]);else rotate(6*dir[0],6*dir[1]);
  preview();
 };
 document.addEventListener('visibilitychange',()=>{
  if(!dialog.open)return;
  if(document.hidden){points.clear();turn(false)}else queue();
 });
 new ResizeObserver(()=>{if(dialog.open&&vol)preview()}).observe(stage3);
 $('volExport').onclick=()=>{
  if(!vol)return;
  turn(false);paint();
  const c=createCanvas(canvas.width);c.height=canvas.height;
  const g=c.getContext('2d');g.drawImage(canvas,0,0);
  g.drawImage(guide,0,0,c.width,c.height);
  const a=document.createElement('a');
  a.download='SIM_'+doc.name.replaceAll(' ','_')+'_3D'+(mip?'_MIP':'')+'.png';
  a.href=c.toDataURL('image/png');a.click();
 };
 $('volPreset').onclick=()=>{
  if(job||!plan.stack||(lesson&&!tileLesson())||first>=0||FaultGame.blocked())return;
  const center=plan.tiles?0:clamp(setup.z,-21,21);
  plan.first=micron(center-4);plan.last=micron(center+4);plan.interval=1;
  showPlan();if(!tileLesson())toast('9장 범위 설정 완료 · '+(las?'Start':'Start Experiment')+'로 촬영하면 3D로 볼 수 있어요.');
 };
}

installStackViewer();
bindInstruments();bindStage();bindDesk();
bindAcquisition();
bindFocus();
const ref=acquire({...defaults(),avg:4});ref.name='Reference';ref.ref=true;docs.push(ref);goStep(0);
// The open attribute paints the menu during module loading. Make it modal
// once initialized so the workbench underneath is inert and out of tab order.
home.close();
openStart();
initStartField();
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelPreview();else if(mode)previewFrame()});
