(function (root) {
  'use strict';
  const C = typeof module !== 'undefined' && module.exports ? require('./core.js') : root.FigureCore;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pt = value => value * 96 / 72;
  function draw(analysis, s, {mode = 'column', palette = 'okabe-ito', interactive = false} = {}) {
    const xy = mode === 'xy', grouped=mode==='grouped', replicated=mode!=='column', groups = analysis.groups, categories=analysis.categories||[], W = s.width * 96 / 25.4, H = s.height * 96 / 25.4;
    const font = pt(s.tickLabelSize), titleFont = pt(s.titleSize), labelFont = pt(s.axisLabelSize), legendFont = pt(s.legendSize);
    const point = s.pointSize, color = g => C.groupColor(palette, s.colors, g.name, g.index);
    const raw = [], error = st => s.error === 'none' || s.type === 'box' ? null : st[s.error];
    groups.forEach(g => {
      if (replicated) g.subjects.forEach(sub => sub.points.forEach(p => { if (p.value !== null) raw.push(p.value); }));
      else g.points.forEach(p => raw.push(p.value));
      (replicated ? g.times.map(t => t.stats) : [g.stats]).forEach(st => {
        if (st.mean === null) return;
        raw.push(st.mean);
        const e = error(st); if (e !== null) raw.push(st.mean-e,st.mean+e);
      });
    });
    if (s.type === 'bar') {
      if (s.yScale === 'log') throw new Error('막대그래프는 기준선 0을 표시해야 합니다. Y축을 선형으로 바꾸거나 다른 그래프 유형을 선택하세요.');
      raw.push(0);
    }
    const ys = C.axisSpec(raw,{min:s.yMin,max:s.yMax,step:s.yTickStep,scale:s.yScale,zero:s.zero,reverse:s.yReverse,axis:'Y'});
    if (s.type === 'bar' && (ys.min > 0 || ys.max < 0)) throw new Error('막대그래프의 Y축 범위에는 기준선 0이 포함되어야 합니다.');
    const xs = xy ? C.axisSpec(analysis.xValues,{min:s.xMin,max:s.xMax,step:s.xTickStep,scale:s.xScale,reverse:s.xReverse,axis:'X'}) : null;
    const xTicks = !xy ? [] : s.xTickStep === '' && s.xScale === 'linear' && analysis.xValues.length <= 8 ? analysis.xValues.filter(v => v >= xs.min && v <= xs.max) : xs.ticks;
    const xLabels = xy ? C.axisLabels(xTicks) : grouped ? categories.map(c=>c.label) : groups.map(g => g.name);
    const wrap = (value, limit) => {
      const chars = Array.from(value), lines = [];
      while (chars.length && lines.length < 2) lines.push(chars.splice(0,Math.max(1,limit)).join(''));
      if (chars.length) lines[1] = lines[1].slice(0,-1)+'…';
      return lines.length ? lines : [''];
    };
    const titleLines = s.title ? wrap(s.title,Math.floor((W-40)/(titleFont*.58))) : [];
    const legendRows = [];
    if (replicated && s.showN && s.legendPosition !== 'right') {
      let row = [], used = 0;
      groups.forEach(g => {
        const width = Math.min(W-40,Array.from(g.name).length*legendFont*.57+36);
        if (row.length && used+width > W-40) { legendRows.push(row); row=[]; used=0; }
        row.push({g,width}); used+=width;
      });
      if (row.length) legendRows.push(row);
    }
    const legendHeight = legendRows.length * legendFont * 1.65;
    const rightLegend = replicated && s.showN && s.legendPosition === 'right';
    const rightWidth = rightLegend ? Math.min(W*.35,Math.max(95,...groups.map(g => g.name.length*legendFont*.57+35))) : 0;
    const left = s.showY ? Math.max(35,...ys.labels.map(t=>t.length*font*.57+16))+(s.yLabel?labelFont*1.65:8) : 20;
    const right = 24+rightWidth;
    const top = 20+titleLines.length*titleFont*1.2+(s.title?8:0)+(s.legendPosition==='top'?legendHeight+8:0);
    const angle = s.xTickAngle*Math.PI/180, longest = Math.min(16,Math.max(1,...xLabels.map(t=>Array.from(t).length)))*font*.57;
    const tickHeight = Math.abs(Math.sin(angle))*longest + Math.abs(Math.cos(angle))*font*(xy?1.3:2.3);
    const bottom = 18+(s.showX ? tickHeight+12+(s.xLabel?labelFont*1.65:0)+(!replicated&&s.showN?legendFont*1.5:0) : 0)+(s.legendPosition==='bottom'?legendHeight:0);
    const pw = W-left-right, ph = H-top-bottom;
    if (pw < 70 || ph < 65 || (rightLegend && groups.length*legendFont*1.65 > H-top-18)) throw new Error('글씨·범례를 표시할 공간이 부족합니다. 그래프 크기를 늘리거나 글씨를 줄이세요.');
    const y = v => top+ph*(1-ys.position(v)), x = v => left+pw*xs.position(v);
    const groupX = i => left+pw*(s.xReverse?1-(i+.5)/groups.length:(i+.5)/groups.length);
    const categoryX = i => left+pw*(s.xReverse?1-(i+.5)/categories.length:(i+.5)/categories.length);
    const clusterWidth = grouped ? pw/categories.length*(1-s.groupGap/100) : 0;
    const groupSlot = clusterWidth/groups.length;
    const groupedX = (category,index) => categoryX(category)+((index+.5)/groups.length-.5)*clusterWidth;
    const out=[], add = str => out.push(str), n = v => { if(!Number.isFinite(v)) throw new Error('그래프 좌표 범위가 너무 큽니다. 축 범위 또는 단위를 조정하세요.'); return Number(v.toFixed(5)); };
    const line = (a,b,c,d,stroke=s.textColor,width=pt(s.axisWidth),extra='') => add(`<line x1="${n(a)}" y1="${n(b)}" x2="${n(c)}" y2="${n(d)}" stroke="${stroke}" stroke-width="${width}" ${extra}/>`);
    const text = (a,b,value,extra='') => add(`<text x="${n(a)}" y="${n(b)}" ${extra}>${esc(value)}</text>`);
    const begin = (name,label,rect) => {
      add(interactive ? `<g data-edit="${name}" role="button" tabindex="0" aria-label="${esc(label)} 편집">` : '<g>');
      if(interactive&&rect) add(`<rect class="edit-hit" x="${n(rect[0])}" y="${n(rect[1])}" width="${n(rect[2])}" height="${n(rect[3])}" fill="transparent"/>`);
    };
    const edge = c => C.whiteContrast(c)<3?'#34445A':'#FFFFFF';
    function marker(cx,cy,r,c,index,extra='') {
      const fixed={circle:0,square:1,triangle:2,diamond:3,cross:5}, shape=s.pointShape==='auto'?(s.symbols?index%8:0):fixed[s.pointShape];
      const attrs=`fill="${c}" ${extra}`;
      if(shape===0) add(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${r}" ${attrs}/>`);
      else if(shape===1) add(`<rect x="${n(cx-r*.9)}" y="${n(cy-r*.9)}" width="${r*1.8}" height="${r*1.8}" ${attrs}/>`);
      else if(shape===2||shape===4) {const d=shape===2?1:-1;add(`<polygon points="${n(cx)},${n(cy-d*r*1.25)} ${n(cx-r*1.15)},${n(cy+d*r*.8)} ${n(cx+r*1.15)},${n(cy+d*r*.8)}" ${attrs}/>`);}
      else if(shape===3) add(`<polygon points="${n(cx)},${n(cy-r*1.3)} ${n(cx+r*1.15)},${n(cy)} ${n(cx)},${n(cy+r*1.3)} ${n(cx-r*1.15)},${n(cy)}" ${attrs}/>`);
      else if(shape===5||shape===6) add(`<path d="M${-r*.35},${-r*1.2}h${r*.7}v${r*.85}h${r*.85}v${r*.7}h${-r*.85}v${r*.85}h${-r*.7}v${-r*.85}h${-r*.85}v${-r*.7}h${r*.85}Z" transform="translate(${n(cx)},${n(cy)}) rotate(${shape===6?45:0})" ${attrs}/>`);
      else add(`<polygon points="${Array.from({length:6},(_,i)=>`${n(cx+Math.cos(i*Math.PI/3)*r*1.1)},${n(cy+Math.sin(i*Math.PI/3)*r*1.1)}`).join(' ')}" ${attrs}/>`);
    }
    const dash = s.lineStyle==='dash'?'stroke-dasharray="8 5"':s.lineStyle==='dot'?'stroke-dasharray="2 4" stroke-linecap="round"':'';
    const errorbar = (cx,st,c,cap) => {const er=error(st);if(er===null||st.mean===null)return;const w=pt(s.errorWidth);line(cx,y(st.mean-er),cx,y(st.mean+er),c,w);line(cx-cap,y(st.mean-er),cx+cap,y(st.mean-er),c,w);line(cx-cap,y(st.mean+er),cx+cap,y(st.mean+er),c,w);};
    function path(points,c,width,opacity,position=x) {
      let d='', active=false;
      points.forEach(p=>{if(p.value===null){active=false;return;}d+=`${active?'L':'M'}${n(position(p.x))},${n(y(p.value))} `;active=true;});
      add(`<path d="${d}" fill="none" stroke="${c}" stroke-width="${width}" stroke-opacity="${opacity}" stroke-linejoin="round" ${dash}/>`);
    }
    add(`<svg xmlns="http://www.w3.org/2000/svg" width="${s.width}mm" height="${s.height}mm" viewBox="0 0 ${n(W)} ${n(H)}" role="${interactive?'group':'img'}" aria-label="${esc(s.title||'FigureLab 그래프')}" style="font-family:'${esc(s.font)}',sans-serif;font-size:${font}px;font-style:${s.textItalic?'italic':'normal'};fill:${s.textColor}">`);
    add(`<title>${esc(s.title||'FigureLab graph')}</title><desc>${esc(grouped?'조건별 그룹 비교 · 하위 열은 개체별 반복값':xy?'시점별 그룹 요약':'그룹별 독립 관측값과 요약')} · ${esc(s.type==='box'?'Median, IQR, 1.5 IQR whiskers':'Mean'+(s.error==='none'?'':' ± '+s.error.toUpperCase()))}</desc><rect width="${n(W)}" height="${n(H)}" fill="white"/><defs><clipPath id="plot-clip"><rect x="${n(left)}" y="${n(top)}" width="${n(pw)}" height="${n(ph)}"/></clipPath></defs>`);
    if (s.title) {begin('title','그래프 제목',[10,8,W-20,top-12-(s.legendPosition==='top'?legendHeight+8:0)]);titleLines.forEach((t,i)=>text(W/2,20+titleFont*(.85+i*1.2),t,`text-anchor="middle" font-size="${titleFont}" font-weight="${s.titleBold?700:400}"`));add('</g>');}
    if(s.grid) ys.ticks.forEach(t=>line(left,y(t),left+pw,y(t),'#e3e9ef',.8));
    if(s.xGrid) (xy?xTicks.map(x):grouped?categories.map((_,i)=>categoryX(i)):groups.map((_,i)=>groupX(i))).forEach(px=>line(px,top,px,top+ph,'#e3e9ef',.8));
    const tick = s.tickDirection==='none'?0:6, direction=s.tickDirection==='in'?-1:1;
    if(s.showY) {
      begin('y-axis','Y축',[Math.max(0,left-18-Math.max(0,...ys.labels.map(t=>t.length))*font*.57),top-8,left,ph+16]);
      ys.ticks.forEach((t,i)=>{const py=y(t);if(tick)line(left-direction*tick,py,left,py);text(left-10,py+font*.33,ys.labels[i],'text-anchor="end"');});
      if(s.axisFrame!=='none')line(left,top,left,top+ph);
      if(s.axisFrame==='box')line(left+pw,top,left+pw,top+ph);
      add('</g>');
      if(s.yLabel) {begin('y-label','Y축 이름');text(0,0,s.yLabel,`font-size="${labelFont}" transform="translate(${labelFont*1.05},${n(top+ph/2)}) rotate(-90)" text-anchor="middle"`);add('</g>');}
    }
    if(s.showX) {
      begin('x-axis','X축',[left-10,top+ph-8,pw+20,tickHeight+20]);
      if(s.axisFrame!=='none')line(left,top+ph,left+pw,top+ph);
      if(s.axisFrame==='box')line(left,top,left+pw,top);
      const labelAt=(px,label,index)=>{
        if(tick)line(px,top+ph,px,top+ph+direction*tick);
        const lines=xy?[label]:wrap(label,s.xTickAngle?16:Math.max(3,Math.floor(pw/(grouped?categories.length:groups.length)/(font*.6))));
        const py=top+ph+font*1.3, anchor=s.xTickAngle>0?'start':s.xTickAngle<0?'end':'middle';
        lines.forEach((t,j)=>text(px,py+j*font*1.05,t,`text-anchor="${anchor}" transform="rotate(${s.xTickAngle} ${n(px)} ${n(py)})"`));
        if(!replicated&&s.showN)text(px,top+ph+tickHeight+legendFont*1.1,`n = ${groups[index].stats.n}`,`text-anchor="middle" font-size="${legendFont}"`);
      };
      if(xy)xTicks.forEach((t,i)=>labelAt(x(t),xLabels[i],i));else if(grouped)categories.forEach((c,i)=>labelAt(categoryX(i),c.label,i));else groups.forEach((g,i)=>labelAt(groupX(i),g.name,i));
      add('</g>');
      if(s.xLabel){begin('x-label','X축 이름');text(left+pw/2,top+ph+tickHeight+12+(!replicated&&s.showN?legendFont*1.5:0)+labelFont,s.xLabel,`text-anchor="middle" font-size="${labelFont}"`);add('</g>');}
    }
    begin('data','데이터 점·선·막대');add('<g clip-path="url(#plot-clip)">');
    if(grouped) groups.forEach((g,gi)=>{
      const c=color(g),half=groupSlot*s.barWidth/200;
      const offset=si=>(((si*17+gi*7)%19)/18-.5)*half*1.35*s.jitter/100;
      if(s.subjects)g.subjects.forEach((sub,si)=>path(sub.points,c,pt(s.lineWidth)*.5,.35,v=>groupedX(v,gi)+offset(si)));
      g.times.forEach((t,ci)=>{
        const st=t.stats,cx=groupedX(ci,gi);if(!st.n)return;
        add(`<g data-group="${esc(g.name)}" data-condition="${esc(t.label)}" data-n="${st.n}"><title>${esc(g.name+' · '+t.label)} · n = ${st.n}</title>`);
        if(s.type==='bar')add(`<rect x="${n(cx-half)}" y="${n(Math.min(y(st.mean),y(0)))}" width="${n(half*2)}" height="${n(Math.abs(y(0)-y(st.mean)))}" fill="${c}" fill-opacity="${s.fillOpacity/100}" stroke="${c}" stroke-width="${pt(s.lineWidth)}"/>`);
        if(s.points)g.subjects.forEach((sub,si)=>{const p=sub.points[ci];if(p.value!==null)marker(cx+offset(si),y(p.value),point,c,gi,`fill-opacity=".85" stroke="${edge(c)}" stroke-width=".7"`);});
        errorbar(cx,st,c,Math.min(5,half*.6));
        if(s.type==='points')line(cx-half*.8,y(st.mean),cx+half*.8,y(st.mean),s.textColor,pt(s.lineWidth));
        add('</g>');
      });
    });
    else if(xy) groups.forEach(g=>{
      const c=color(g);
      if(s.subjects)g.subjects.forEach(sub=>path(sub.points,c,pt(s.lineWidth)*.5,.3));
      if(s.points)g.subjects.forEach(sub=>sub.points.forEach(p=>{if(p.value!==null)marker(x(p.x),y(p.value),point*.75,c,g.index,`fill-opacity=".48" stroke="${edge(c)}" stroke-width=".55"`);}));
      if(s.type==='line')path(g.times.map(t=>({x:t.x,value:t.stats.mean})),c,pt(s.lineWidth),1);
      g.times.forEach(t=>{if(t.stats.mean!==null){errorbar(x(t.x),t.stats,c,5);marker(x(t.x),y(t.stats.mean),point,c,g.index,`stroke="${edge(c)}" stroke-width=".8"`);}});
    });
    else groups.forEach((g,i)=>{
      const c=color(g),cx=groupX(i),st=g.stats,half=pw/groups.length*s.barWidth/200;
      if(!st.n)return;
      if(s.type==='bar')add(`<rect x="${n(cx-half)}" y="${n(Math.min(y(st.mean),y(0)))}" width="${n(half*2)}" height="${n(Math.abs(y(0)-y(st.mean)))}" fill="${c}" fill-opacity="${s.fillOpacity/100}" stroke="${c}" stroke-width="${pt(s.lineWidth)}"/>`);
      if(s.type==='box') {
        line(cx,y(st.low),cx,y(st.high),c,pt(s.errorWidth));line(cx-half*.65,y(st.low),cx+half*.65,y(st.low),c,pt(s.errorWidth));line(cx-half*.65,y(st.high),cx+half*.65,y(st.high),c,pt(s.errorWidth));
        add(`<rect x="${n(cx-half)}" y="${n(Math.min(y(st.q1),y(st.q3)))}" width="${n(half*2)}" height="${n(Math.abs(y(st.q1)-y(st.q3)))}" fill="${c}" fill-opacity="${s.fillOpacity/100}" stroke="${c}" stroke-width="${pt(s.lineWidth)}"/>`);
        line(cx-half,y(st.median),cx+half,y(st.median),c,pt(s.lineWidth));
      }
      g.points.forEach(p=>{if(!s.points&&!(s.type==='box'&&(p.value<st.low||p.value>st.high)))return;const jitter=(((p.row*17+i*7)%19)/18-.5)*half*1.35*s.jitter/100;marker(cx+jitter,y(p.value),point,c,g.index,`fill-opacity=".85" stroke="${edge(c)}" stroke-width=".7"`);});
      if(s.type!=='box'){errorbar(cx,st,s.type==='points'?s.textColor:c,half*.38);if(s.type==='points')line(cx-half*.75,y(st.mean),cx+half*.75,y(st.mean),s.textColor,pt(s.lineWidth));}
    });
    add('</g></g>');
    if(replicated&&s.showN) {
      begin('legend','범례');
      const item=(g,width,lx,ly)=>{const c=color(g);if(s.type==='line')line(lx,ly-legendFont*.3,lx+18,ly-legendFont*.3,c,pt(s.lineWidth),dash);marker(lx+9,ly-legendFont*.3,3.5,c,g.index,`stroke="${edge(c)}" stroke-width=".6"`);const max=Math.max(4,Math.floor((width-28)/(legendFont*.57)));text(lx+26,ly,g.name.length>max?g.name.slice(0,max-1)+'…':g.name,`font-size="${legendFont}"`);};
      if(rightLegend) groups.forEach((g,i)=>item(g,rightWidth,left+pw+18,top+legendFont*(1+i*1.65)));
      else legendRows.forEach((row,r)=>{let lx=(W-row.reduce((sum,l)=>sum+l.width,0))/2;const ly=s.legendPosition==='top'?top-legendHeight+r*legendFont*1.65+legendFont*.65:H-12-(legendRows.length-1-r)*legendFont*1.65;row.forEach(({g,width})=>{item(g,width,lx,ly);lx+=width;});});
      add('</g>');
    }
    add('</svg>');
    return out.join('');
  }
  const api = {draw};
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FigurePlot = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
