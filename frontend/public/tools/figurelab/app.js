(function () {
  'use strict';
  const C = window.FigureCore, S = window.FigureSheet, $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const key = 'figurelab.project.v1', undoStack = [], redoStack = [];
  let project = { version: 1, name: 'Untitled experiment', mode: 'column', palette: 'okabe-ito', datasets: { column: C.example('column'), xy: C.example('xy') } };
  let plotSvg = '', saveTimer, plotTimer, storageIssue = false, currentAnalysis;
  let selection={anchor:{r:0,c:0},end:{r:0,c:0}},selectedCells=[],editState=null,formulaState=null,dragging=false;
  try { const saved = localStorage.getItem(key); if (saved) project = C.validateProject(JSON.parse(saved)); }
  catch { storageIssue = true; }
  const data = () => project.datasets[project.mode];
  const settings = () => data().settings;
  const color = (name, index) => C.groupColor(project.palette, settings().colors, name, index);
  function status(message) { $('status-text').textContent = message; }
  function sheetError(error){$('data-errors').hidden=false;$('data-errors').textContent=error.message;status(error.message);}
  function checkpoint() {
    const snapshot = JSON.stringify(project);
    if (undoStack[undoStack.length - 1] !== snapshot) undoStack.push(snapshot);
    if (undoStack.length > 40) undoStack.shift();
    redoStack.length = 0;
  }
  function save() {
    updateHistoryButtons();
    clearTimeout(saveTimer);
    $('save-state').textContent = '저장 중…';
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(key, JSON.stringify(project)); $('save-state').textContent = '이 기기에 저장됨'; storageIssue = false; }
      catch { $('save-state').textContent = '프로젝트 파일로 저장하세요'; storageIssue = true; status('브라우저 자동 저장이 불가능합니다. 프로젝트 저장으로 파일을 보관하세요.'); }
    }, 250);
  }
  function updatePlotSoon() {
    clearTimeout(plotTimer);
    plotTimer = setTimeout(renderPlot, 80);
    save();
  }
  function renderTable() {
    const d = data();
    if(!d.rows.length)d.rows.push(d.headers.map(()=>''));
    const xy=project.mode==='xy',groups=S.groups(d,project.mode);
    let head;
    if(xy){
      const spans=[];
      for(let c=1;c<d.headers.length;c++){
        const p=S.parts(d.headers[c],c),last=spans[spans.length-1];
        if(last&&last.name===p.group)last.count++;else spans.push({name:p.group,column:c,count:1});
      }
      head='<tr><th class="corner-cell" rowspan="2"><button data-select-all title="전체 셀 선택" aria-label="전체 셀 선택">#</button></th><th class="x-heading" rowspan="2"><button class="column-code" data-select-col="0">A · X</button><input data-header="0" value="'+esc(d.headers[0])+'" aria-label="X 열 이름" maxlength="70"></th>'+spans.map(g=>`<th colspan="${g.count}" class="group-heading" style="--group-color:${color(g.name,groups.findIndex(a=>a.name===g.name))}"><input data-group="${g.column}" value="${esc(g.name)}" aria-label="${esc(g.name)} 그룹 이름" maxlength="70"></th>`).join('')+'</tr><tr class="subject-headings">'+d.headers.slice(1).map((h,i)=>{const c=i+1,p=S.parts(h,c);return `<th><button class="column-code" data-select-col="${c}">${S.columnName(c)}</button><input data-subject="${c}" value="${esc(p.subject)}" aria-label="${esc(p.group)} 개체 ID" maxlength="70"></th>`;}).join('')+'</tr>';
    }else head='<tr><th class="corner-cell"><button data-select-all title="전체 셀 선택" aria-label="전체 셀 선택">#</button></th>'+d.headers.map((h,c)=>`<th class="group-heading" style="--group-color:${color(h,c)}"><button class="column-code" data-select-col="${c}">${S.columnName(c)}</button><input data-group="${c}" value="${esc(h)}" aria-label="${c+1}열 그룹 이름" maxlength="70"></th>`).join('')+'</tr>';
    $('data-table').innerHTML='<thead>'+head+'</thead><tbody>'+d.rows.map((row,r)=>`<tr><th scope="row"><button data-select-row="${r}" aria-label="${r+1}행 선택">${r+1}</button></th>`+d.headers.map((h,c)=>`<td><input data-row="${r}" data-col="${c}" aria-label="${esc(h)}, ${r+1}행" value="${esc(row[c]||'')}" readonly tabindex="-1" spellcheck="false" autocomplete="off"></td>`).join('')+'</tr>').join('')+'</tbody>';
    $('data-table').classList.toggle('xy-table',xy);
    $('data-table').style.width=(46+d.headers.length*128)+'px';
    $('data-shape').textContent=`${groups.length}개 그룹 · ${d.rows.length}행 × ${d.headers.length}열`;
    $('delete-row').disabled = !d.rows.length;
    $('add-replicate').hidden=!xy;
    selectedCells=[];const range=S.bounds(selection.anchor,selection.end,d);
    selection={anchor:{r:range.r0,c:range.c0},end:{r:range.r1,c:range.c1}};paintSelection();
  }
  function range(){return S.bounds(selection.anchor,selection.end,data());}
  function cellInput(r,c){return $('data-table').tBodies[0]?.rows[r]?.cells[c+1]?.querySelector('input');}
  function paintSelection(){
    for(const cell of selectedCells)cell.classList.remove('cell-selected','cell-active');selectedCells=[];
    $('data-table').querySelector('input[data-row][tabindex="0"]')?.setAttribute('tabindex','-1');
    const a=range(),body=$('data-table').tBodies[0];
    for(let r=a.r0;r<=a.r1;r++)for(let c=a.c0;c<=a.c1;c++){const cell=body?.rows[r]?.cells[c+1];if(cell){cell.classList.add('cell-selected');selectedCells.push(cell);}}
    const input=cellInput(selection.end.r,selection.end.c);if(input){input.parentElement.classList.add('cell-active');input.tabIndex=0;}
    $('active-cell').textContent=S.columnName(selection.end.c)+(selection.end.r+1);
    $('cell-value').value=data().rows[selection.end.r]?.[selection.end.c]||'';
    $('selection-size').textContent=`${(a.r1-a.r0+1)*(a.c1-a.c0+1)}개 셀`;
    $('delete-column').disabled=(project.mode==='xy'&&a.c0===0)||data().headers.length-(a.c1-a.c0+1)<(project.mode==='xy'?2:1);
    $('add-replicate').disabled=selection.end.c===0;
  }
  function selectCell(r,c,extend=false,focus=true){
    finishFormula();
    r=Math.max(0,Math.min(data().rows.length-1,r));c=Math.max(0,Math.min(data().headers.length-1,c));
    selection=extend?{anchor:selection.anchor,end:{r,c}}:{anchor:{r,c},end:{r,c}};paintSelection();
    if(focus){const input=cellInput(r,c);input?.focus({preventScroll:true});input?.scrollIntoView({block:'nearest',inline:'nearest'});}
  }
  function setRange(a,focus=true){finishFormula();selection={anchor:{r:a.r0,c:a.c0},end:{r:a.r1,c:a.c1}};paintSelection();if(focus)cellInput(a.r1,a.c1)?.focus({preventScroll:true});}
  function updateHistoryButtons(){const now=JSON.stringify(project),pending=(editState&&cellInput(editState.r,editState.c)?.value!==editState.before)||(formulaState&&$('cell-value').value!==formulaState.before);$('undo-button').disabled=!pending&&!undoStack.some(s=>s!==now);$('redo-button').disabled=!!pending||!redoStack.some(s=>s!==now);}
  function applySheet(next,message){checkpoint();project.datasets[project.mode]=next;editState=null;renderAll();save();if(message)status(message);}
  function beginEdit(seed){
    finishFormula();
    const {r,c}=selection.end,input=cellInput(r,c);if(!input)return;
    editState={r,c,before:data().rows[r][c]};input.readOnly=false;input.focus();
    if(seed!==undefined){input.value=seed;input.setSelectionRange(seed.length,seed.length);}else input.select();
    input.parentElement.classList.add('cell-editing');$('cell-value').value=input.value;updateHistoryButtons();
  }
  function finishEdit(cancel=false){
    if(!editState)return;const {r,c,before}=editState,input=cellInput(r,c),value=input?.value??before;editState=null;
    if(input){input.readOnly=true;input.parentElement.classList.remove('cell-editing');if(cancel)input.value=before;}
    if(!cancel&&value!==before){checkpoint();data().rows[r][c]=value;renderPlot();save();}
    $('cell-value').value=cancel?before:value;
    updateHistoryButtons();
  }
  function history(redo=false){
    finishEdit();finishFormula();const source=redo?redoStack:undoStack,destination=redo?undoStack:redoStack,now=JSON.stringify(project);
    let snapshot;while(source.length){snapshot=source.pop();if(snapshot!==now)break;snapshot=undefined;}
    if(!snapshot){updateHistoryButtons();return;}
    destination.push(now);project=C.validateProject(JSON.parse(snapshot));renderAll();save();status(redo?'다시 실행':'실행 취소');
  }
  function finishFormula(cancel=false){
    if(!formulaState)return;const {r,c,before}=formulaState,value=$('cell-value').value;formulaState=null;
    if(cancel)$('cell-value').value=before;
    else if(value!==before){checkpoint();data().rows[r][c]=value;const input=cellInput(r,c);if(input)input.value=value;renderPlot();save();}
    updateHistoryButtons();
  }
  const typeIcons = {
    points: '<circle cx="10" cy="16" r="2" fill="currentColor"/><circle cx="15" cy="9" r="2" fill="currentColor"/><circle cx="20" cy="18" r="2" fill="currentColor"/><path d="M5 13h20"/>',
    bar: '<path d="M6 23V12h7v11M18 23V7h7v16M7 8h5m-2-3v7m9-9h5m-2-3v7" fill="none"/>',
    box: '<path d="M10 7h12v13H10zm0 6h12M16 2v5m-4-5h8m-4 18v5m-4 0h8" fill="none"/>',
    line: '<path d="m4 22 8-9 7 3 9-11" fill="none"/><circle cx="4" cy="22" r="2" fill="currentColor"/><circle cx="12" cy="13" r="2" fill="currentColor"/><circle cx="19" cy="16" r="2" fill="currentColor"/><circle cx="28" cy="5" r="2" fill="currentColor"/>',
    scatter: '<circle cx="6" cy="21" r="2" fill="currentColor"/><circle cx="12" cy="14" r="2" fill="currentColor"/><circle cx="19" cy="16" r="2" fill="currentColor"/><circle cx="26" cy="6" r="2" fill="currentColor"/>'
  };
  function renderControls() {
    const s = settings();
    const types = project.mode === 'xy' ? [['line','꺾은선'],['scatter','산점도']] : [['points','개별 점'],['bar','막대'],['box','Box']];
    $('plot-types').innerHTML = types.map(([type,label]) => `<button class="plot-type ${type === s.type ? 'active' : ''}" data-type="${type}" aria-pressed="${type === s.type}"><svg viewBox="0 0 32 28" stroke-width="1.5" aria-hidden="true">${typeIcons[type]}</svg>${label}</button>`).join('');
    const values = { 'error-type':'error', 'chart-title':'title', 'y-label':'yLabel', 'x-label':'xLabel', 'y-min':'yMin', 'y-max':'yMax', 'font-family':'font', 'font-size':'fontSize', 'point-size':'pointSize', 'width-mm':'width', 'height-mm':'height', dpi:'dpi' };
    for (const [id,name] of Object.entries(values)) $(id).value = s[name];
    for (const [id,name] of Object.entries({ 'show-points':'points', 'show-subjects':'subjects', 'show-symbols':'symbols', 'show-grid':'grid', 'show-n':'showN', 'zero-baseline':'zero' })) $(id).checked = s[name];
    $('subject-control').hidden = project.mode !== 'xy';
    $('symbol-control').hidden = project.mode !== 'xy';
    $('error-type').disabled = s.type === 'box';
    $('font-size-value').textContent = s.fontSize + ' pt';
    $('point-size-value').textContent = s.pointSize;
  }
  function renderColors() {
    const groups = currentAnalysis.groups, palette = C.getPalette(project.palette);
    $('palette-select').value = project.palette;
    $('palette-swatches').innerHTML = palette.colors.map(c => `<span style="background:${c}" title="${c}"></span>`).join('');
    $('palette-description').textContent = palette.description;
    $('group-colors').innerHTML = groups.map((g,i) => {
      const c = color(g.name,i), custom = Object.prototype.hasOwnProperty.call(settings().colors,g.name), low = C.whiteContrast(c) < 3;
      return `<div class="color-row"><div class="color-row-heading"><span title="${esc(g.name)}">${esc(g.name)}</span><small>${custom ? '직접 지정' : '테마 색상'}</small></div><div class="color-row-inputs"><input type="color" data-color="${i}" value="${c}" aria-label="${esc(g.name)} 색 선택"><input class="color-value" type="text" data-color-value="${i}" value="${c}" aria-label="${esc(g.name)} HEX 또는 RGB" placeholder="#0072B2" maxlength="32" spellcheck="false" autocomplete="off"><button class="color-reset" data-color-reset="${i}" aria-label="${esc(g.name)} 테마 색상 복원" title="테마 색상 복원" ${custom ? '' : 'disabled'}>복원</button></div>${low ? '<small class="contrast-note">흰 배경 대비 낮음 · 진한 점 테두리 적용</small>' : ''}</div>`;
    }).join('');
    $('reset-colors').disabled = !Object.keys(settings().colors).length;
    $('color-error').hidden = true;
    $('palette-note').hidden = groups.length <= palette.colors.length;
    $('palette-note').textContent = `${palette.colors.length}색보다 그룹이 많아 색이 반복됩니다. 그룹별 색과 기호를 확인하세요.`;
    const tableGroups=S.groups(data(),project.mode);
    $('data-table').querySelectorAll('[data-group]').forEach(input=>{const c=Number(input.dataset.group),g=tableGroups.find(group=>group.columns.includes(c));if(g)input.parentElement.style.setProperty('--group-color',color(g.name,tableGroups.indexOf(g)));});
  }
  function renderAll() {
    clearTimeout(plotTimer);
    const xy = project.mode === 'xy';
    $('project-name').value = project.name;
    document.querySelectorAll('.dataset-tab').forEach(b => { const active = b.dataset.mode === project.mode; b.classList.toggle('active', active); b.setAttribute('aria-pressed', active); });
    $('mode-label').textContent = xy ? 'XY' : 'COLUMN';
    $('workspace-title').textContent = xy ? '시간 변화' : '그룹 비교';
    $('data-hint').textContent = xy ? 'X값은 첫 열, 개체별 반복 측정값은 그룹 아래 하위 열에 입력' : '그룹별 독립 관측값을 세로로 입력 · 빈칸은 결측값';
    $('add-column').textContent = '+ 그룹 추가';
    $('summary-unit').textContent = xy ? '시점별 유효 개체 수' : '그룹별';
    $('import-hint').textContent = xy ? '첫 열은 숫자 X값, 나머지 열은 개체별 값입니다. 열 이름은 “Control | C1”처럼 입력하세요.' : '열마다 그룹을 배치하세요. 그룹별 표본 수가 다르면 빈 셀을 그대로 두면 됩니다.';
    renderTable(); renderControls(); renderPlot(); renderColors();updateHistoryButtons();
  }
  function summary(analysis) {
    const rows = project.mode === 'column' ? analysis.groups.map(g => ({ name:g.name, stats:g.stats, index:g.index })) : analysis.groups.flatMap(g => g.times.map(t => ({ name:`${g.name} · ${C.format(t.x)}`, stats:t.stats, index:g.index, group:g.name })));
    $('summary-table').innerHTML = '<div style="max-height:240px;overflow:auto"><table class="summary-table"><thead><tr><th>' + (project.mode === 'xy' ? 'GROUP · X' : 'GROUP') + '</th><th>N</th><th>MEAN</th><th>SEM</th></tr></thead><tbody>' + rows.map(r => `<tr><td title="${esc(r.name)}"><span class="color-dot" style="background:${esc(color(r.group || r.name,r.index))}"></span>${esc(r.name)}</td><td>${r.stats.n}</td><td>${C.format(r.stats.mean)}</td><td>${C.format(r.stats.sem)}</td></tr>`).join('') + '</tbody></table></div>';
  }
  function draw(analysis) {
    const s = settings(), xy = project.mode === 'xy', groups = analysis.groups;
    const W = s.width * 96 / 25.4, H = s.height * 96 / 25.4, font = s.fontSize * 96 / 72, point = s.pointSize;
    const left = Math.min(W * .26, Math.max(65, font * 4.1)), right = Math.max(24, font * 2);
    const top = s.title ? Math.max(55, font * 3.3) : 30;
    const legendRows = [];
    if (xy && s.showN) {
      let current = [], length = 0;
      groups.forEach(g => {
        const size = Math.min(W - 35, g.name.length * font * .52 + 36);
        if (length + size > W - 40 && current.length) { legendRows.push(current); current = []; length = 0; }
        current.push({ group:g, width:size }); length += size;
      });
      if (current.length) legendRows.push(current);
    }
    const bottom = xy ? Math.max(62, font * 3.5) + (s.xLabel ? font * 1.2 : 0) + legendRows.length * font * 1.55 : Math.max(76, font * 4.3) + (s.xLabel ? font * 1.5 : 0);
    const pw = W - left - right, ph = H - top - bottom;
    if (pw < 70 || ph < 65) throw new Error('글자와 범례를 표시할 공간이 부족합니다. 그래프 크기를 늘리거나 글자 크기를 줄이세요.');
    const raw = [], e = st => s.error === 'none' || s.type === 'box' ? null : st[s.error];
    groups.forEach(g => {
      if (xy) g.subjects.forEach(sub => sub.points.forEach(p => { if (p.value !== null) raw.push(p.value); }));
      else g.points.forEach(p => raw.push(p.value));
      (xy ? g.times.map(t => t.stats) : [g.stats]).forEach(st => { const er = e(st); if (st.mean !== null && er !== null) { raw.push(st.mean - er, st.mean + er); } });
    });
    if (s.type === 'bar') raw.push(0);
    const [ymin, ymax] = C.axisRange(raw, s.yMin, s.yMax, s.zero);
    if (s.type === 'bar' && (ymin > 0 || ymax < 0)) throw new Error('막대그래프의 Y축 범위에는 기준선 0이 포함되어야 합니다.');
    const y = value => top + ph - (value - ymin) / (ymax - ymin) * ph;
    let xmin = 0, xmax = 1;
    if (xy && analysis.xValues.length) {
      xmin = analysis.xValues[0]; xmax = analysis.xValues[analysis.xValues.length - 1];
      if (xmin === xmax) { const p = Math.abs(xmin) * .1 || 1; xmin -= p; xmax += p; }
      else { const p = (xmax - xmin) * .04; xmin -= p; xmax += p; }
      if (!Number.isFinite(xmax - xmin) || xmax <= xmin) throw new Error('X값 범위가 너무 큽니다. 단위를 조정하세요.');
    }
    const x = value => left + (value - xmin) / (xmax - xmin) * pw;
    const out = [], add = str => out.push(str), n = value => Number(value.toFixed(4));
    const line = (x1,y1,x2,y2,c='#253145',width=1.2,extra='') => add(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${c}" stroke-width="${width}" ${extra}/>`);
    const text = (tx,ty,str,extra='') => add(`<text x="${n(tx)}" y="${n(ty)}" ${extra}>${esc(str)}</text>`);
    const circle = (cx,cy,r,c,extra='') => add(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${r}" fill="${c}" ${extra}/>`);
    function marker(cx,cy,r,c,index,extra='') {
      const shape = s.symbols ? index % 8 : 0;
      if (shape === 0) { circle(cx,cy,r,c,extra); return; }
      const common = `fill="${c}" ${extra}`;
      if (shape === 1) add(`<rect x="${n(cx-r*.9)}" y="${n(cy-r*.9)}" width="${r*1.8}" height="${r*1.8}" ${common}/>`);
      else if (shape === 2 || shape === 4) {
        const sign = shape === 2 ? 1 : -1;
        add(`<polygon points="${n(cx)},${n(cy-sign*r*1.25)} ${n(cx-r*1.15)},${n(cy+sign*r*.8)} ${n(cx+r*1.15)},${n(cy+sign*r*.8)}" ${common}/>`);
      } else if (shape === 3) add(`<polygon points="${n(cx)},${n(cy-r*1.3)} ${n(cx+r*1.15)},${n(cy)} ${n(cx)},${n(cy+r*1.3)} ${n(cx-r*1.15)},${n(cy)}" ${common}/>`);
      else if (shape === 5 || shape === 6) {
        const d = `M${-r*.35},${-r*1.2}h${r*.7}v${r*.85}h${r*.85}v${r*.7}h${-r*.85}v${r*.85}h${-r*.7}v${-r*.85}h${-r*.85}v${-r*.7}h${r*.85}Z`;
        add(`<path d="${d}" transform="translate(${n(cx)},${n(cy)}) rotate(${shape===6?45:0})" ${common}/>`);
      } else {
        const points = Array.from({length:6},(_,j)=>{const a=j*Math.PI/3;return `${n(cx+Math.cos(a)*r*1.1)},${n(cy+Math.sin(a)*r*1.1)}`;}).join(' ');
        add(`<polygon points="${points}" ${common}/>`);
      }
    }
    const pointEdge = c => C.whiteContrast(c) < 3 ? '#34445A' : '#FFFFFF';
    const errorbar = (cx,st,c,cap) => { const er = e(st); if (er === null || st.mean === null) return; line(cx,y(st.mean-er),cx,y(st.mean+er),c,1.5); line(cx-cap,y(st.mean-er),cx+cap,y(st.mean-er),c,1.5); line(cx-cap,y(st.mean+er),cx+cap,y(st.mean+er),c,1.5); };
    function path(points,c,width,opacity) {
      let d = '', active = false;
      for (const p of points) { if (p.value === null) { active = false; continue; } d += `${active ? 'L' : 'M'}${n(x(p.x))},${n(y(p.value))} `; active = true; }
      add(`<path d="${d}" fill="none" stroke="${c}" stroke-width="${width}" stroke-opacity="${opacity}" stroke-linejoin="round"/>`);
    }
    function wrappedLabel(label, maxChars) {
      const chars = Array.from(label), lines = [];
      while (chars.length && lines.length < 2) lines.push(chars.splice(0,maxChars).join(''));
      if (chars.length) lines[1] = lines[1].slice(0,-1) + '…';
      return lines.length ? lines : [''];
    }
    add(`<svg xmlns="http://www.w3.org/2000/svg" width="${s.width}mm" height="${s.height}mm" viewBox="0 0 ${n(W)} ${n(H)}" role="img" aria-label="${esc(s.title || (xy ? '시간 변화 그래프' : '그룹 비교 그래프'))}" style="font-family:${esc(s.font)},sans-serif;font-size:${font}px;fill:#263247">`);
    add(`<title>${esc(s.title || 'FigureLab graph')}</title><desc>${esc(xy ? '개체별 반복 측정값과 시점별 그룹 요약' : '그룹별 독립 관측값과 요약')} · ${esc(s.type === 'box' ? 'Median, IQR, 1.5 IQR whiskers' : 'Mean' + (s.error === 'none' ? '' : ' ± ' + s.error.toUpperCase()))}</desc>`);
    add(`<rect width="${n(W)}" height="${n(H)}" fill="white"/><defs><clipPath id="plot-clip"><rect x="${n(left)}" y="${n(top)}" width="${n(pw)}" height="${n(ph)}"/></clipPath></defs>`);
    if (s.title) {
      const titleLines = wrappedLabel(s.title,Math.max(10,Math.floor((W-45)/(font*.59))));
      titleLines.forEach((t,i) => text(W/2,font*1.55+i*font*1.1,t,`text-anchor="middle" font-size="${font*1.05}" font-weight="600"`));
    }
    const yTicks=C.ticks(ymin,ymax),yLabels=C.axisLabels(yTicks);
    yTicks.forEach((t,i) => {
      const py = y(t);
      if (s.grid && Math.abs(py-(top+ph)) > 1) line(left,py,left+pw,py,'#e7ebf1',.8);
      line(left-5,py,left,py);
      text(left-10,py+font*.33,yLabels[i],'text-anchor="end"');
    });
    line(left,top,left,top+ph); line(left,top+ph,left+pw,top+ph);
    if (s.yLabel) text(0,0,s.yLabel,`transform="translate(${font*1.25},${n(top+ph/2)}) rotate(-90)" text-anchor="middle"`);
    if (xy) {
      const ts = analysis.xValues.length <= 8 ? analysis.xValues : C.ticks(xmin,xmax,6);
      const xLabels=C.axisLabels(ts);
      ts.forEach((t,i) => { const px = x(t); line(px,top+ph,px,top+ph+5); text(px,top+ph+font*1.45,xLabels[i],'text-anchor="middle"'); });
      if (s.xLabel) text(left+pw/2,top+ph+font*3,s.xLabel,'text-anchor="middle"');
    } else {
      const step = pw / groups.length;
      groups.forEach((g,i) => {
        const cx = left+step*(i+.5), labels = wrappedLabel(g.name,Math.max(4,Math.floor(step/(font*.55))));
        labels.forEach((t,j) => text(cx,top+ph+font*(1.55+j*1.05),t,'text-anchor="middle"'));
        if (s.showN) text(cx,top+ph+font*(1.55+labels.length*1.05),`n = ${g.stats.n}`,`text-anchor="middle" fill="#7b8798" font-size="${font*.82}"`);
      });
      if (s.xLabel) text(left+pw/2,H-font*.8,s.xLabel,'text-anchor="middle"');
    }
    add('<g clip-path="url(#plot-clip)">');
    if (xy) {
      groups.forEach((g,i) => {
        const c = color(g.name,i);
        if (s.subjects) g.subjects.forEach(sub => path(sub.points,c,1,.3));
        if (s.points) g.subjects.forEach(sub => sub.points.forEach(p => { if (p.value !== null) marker(x(p.x),y(p.value),point*.75,c,i,`fill-opacity=".48" stroke="${pointEdge(c)}" stroke-width=".55"`); }));
        const means = g.times.map(t => ({x:t.x,value:t.stats.mean}));
        if (s.type === 'line') path(means,c,2.2,1);
        g.times.forEach(t => { if (t.stats.mean !== null) { errorbar(x(t.x),t.stats,c,5); marker(x(t.x),y(t.stats.mean),point,c,i,`stroke="${pointEdge(c)}" stroke-width=".8"`); } });
      });
    } else {
      const step = pw / groups.length;
      groups.forEach((g,i) => {
        const c = color(g.name,i), cx = left+step*(i+.5), st=g.stats, half=Math.min(35,step*.23);
        if (!st.n) return;
        if (s.type === 'bar') add(`<rect x="${n(cx-half)}" y="${n(Math.min(y(st.mean),y(0)))}" width="${n(half*2)}" height="${n(Math.abs(y(0)-y(st.mean)))}" fill="${c}" fill-opacity=".2" stroke="${c}" stroke-width="1.5"/>`);
        if (s.type === 'box') {
          line(cx,y(st.low),cx,y(st.high),c,1.5); line(cx-half*.65,y(st.low),cx+half*.65,y(st.low),c,1.5); line(cx-half*.65,y(st.high),cx+half*.65,y(st.high),c,1.5);
          add(`<rect x="${n(cx-half)}" y="${n(y(st.q3))}" width="${n(half*2)}" height="${n(Math.max(0,y(st.q1)-y(st.q3)))}" fill="white" stroke="${c}" stroke-width="1.5"/>`);
          add(`<rect x="${n(cx-half)}" y="${n(y(st.q3))}" width="${n(half*2)}" height="${n(Math.max(0,y(st.q1)-y(st.q3)))}" fill="${c}" fill-opacity=".18"/>`);
          line(cx-half,y(st.median),cx+half,y(st.median),c,2);
        }
        g.points.forEach(p => {
          const outside = p.value < st.low || p.value > st.high;
          if (!s.points && !(s.type === 'box' && outside)) return;
          const jitter = (((p.row * 17 + i * 7) % 19) / 18 - .5) * half * 1.35;
          circle(cx+jitter,y(p.value),point,c,`fill-opacity="${s.type === 'points' ? '.9' : '.8'}" stroke="${pointEdge(c)}" stroke-width=".7"`);
        });
        if (s.type !== 'box') {
          errorbar(cx,st,s.type==='points'?'#24324b':c,half*.38);
          if (s.type==='points') line(cx-half*.75,y(st.mean),cx+half*.75,y(st.mean),'#24324b',2.1);
        }
      });
    }
    add('</g>');
    legendRows.forEach((row,r) => {
      let lx = (W-row.reduce((sum,l)=>sum+l.width,0))/2;
      const ly = H - (legendRows.length-1-r)*font*1.55 - font*.65;
      row.forEach(({group:g,width}) => {
        const c = color(g.name,g.index); line(lx,ly-font*.3,lx+18,ly-font*.3,c,2); marker(lx+9,ly-font*.3,3.5,c,g.index,`stroke="${pointEdge(c)}" stroke-width=".6"`);
        const max = Math.max(4,Math.floor((width-28)/(font*.5))), label = g.name.length>max ? g.name.slice(0,max-1)+'…' : g.name;
        text(lx+26,ly,label,`font-size="${font*.85}"`); lx += width;
      });
    });
    add('</svg>');
    return out.join('');
  }
  function renderPlot() {
    const analysis = C.analyze(data(),project.mode), s = settings();
    currentAnalysis = analysis;
    if (project.mode === 'column') $('column-count').textContent = analysis.groups.length; else $('xy-count').textContent = analysis.groups.length;
    const error = analysis.errors.length ? analysis.errors.slice(0,4).join('\n') + (analysis.errors.length>4 ? `\n외 ${analysis.errors.length-4}개 오류` : '') : '';
    $('data-errors').hidden = !error;
    $('data-errors').textContent = error;
    $('data-errors').style.whiteSpace = 'pre-line';
    summary(analysis);
    plotSvg = '';
    try {
      if (error) throw new Error('데이터 오류를 수정하면 그래프가 표시됩니다.');
      if (!analysis.total) throw new Error('표에 숫자를 입력하거나 데이터를 가져오세요.');
      plotSvg = draw(analysis);
      $('plot-container').innerHTML = plotSvg;
    } catch (e) { $('plot-container').innerHTML = `<div class="empty-plot"><strong>그래프를 표시할 수 없습니다</strong>${esc(e.message)}</div>`; }
    $('export-svg').disabled = !plotSvg; $('export-png').disabled = !plotSvg;
    const desc = s.type === 'box' ? 'Median · IQR · 1.5 × IQR whiskers' : (s.points ? 'Individual values · ' : '') + 'Mean' + (s.error === 'none' ? '' : ` ± ${s.error.toUpperCase()}`);
    $('figure-description').textContent = desc;
    $('figure-dimensions').textContent = `${s.width} × ${s.height} mm`;
    $('figure-note').textContent = s.type === 'box' ? '사분위수는 선형 보간, 수염은 1.5 × IQR 범위 안의 관측값입니다. 이상치는 항상 표시합니다.' : (s.error === 'sem' ? 'SEM은 표본 SD / √n입니다. ' : s.error === 'sd' ? 'SD는 n−1 분모의 표본 표준편차입니다. ' : '그룹 평균을 표시합니다. ') + (s.error !== 'none' ? 'n < 2이면 오차막대를 표시하지 않습니다. ' : '') + (project.mode === 'xy' ? '시점별 유효 개체 수는 왼쪽 요약값에서 확인하세요.' : '빈 셀은 계산에서 제외합니다.');
  }
  function download(blob, filename) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url),3000);
  }
  function filename(suffix) { return (project.name || 'FigureLab').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_') + '-' + project.mode + suffix; }
  function changeMode(mode) { finishEdit();project.mode = mode;selection={anchor:{r:0,c:0},end:{r:0,c:0}};renderAll(); save(); status(mode === 'xy' ? '시간 변화 · 그룹 아래 개체별 하위 열에 측정값을 입력하세요' : '그룹 비교 · 열마다 한 그룹의 관측값을 입력하세요'); }
  document.querySelectorAll('.dataset-tab').forEach(b => b.addEventListener('click',() => changeMode(b.dataset.mode)));
  $('project-name').addEventListener('input',e => { project.name = e.target.value; save(); });
  $('data-table').addEventListener('pointerdown',e=>{
    const t=e.target;if(t.dataset.row===undefined||e.button>0)return;
    const r=Number(t.dataset.row),c=Number(t.dataset.col);
    if(editState&&editState.r===r&&editState.c===c)return;
    finishEdit();e.preventDefault();selectCell(r,c,e.shiftKey);dragging=e.pointerType==='mouse';
  });
  $('data-table').addEventListener('pointerover',e=>{if(dragging&&e.target.dataset.row!==undefined)selectCell(Number(e.target.dataset.row),Number(e.target.dataset.col),true,false);});
  document.addEventListener('pointerup',()=>{if(dragging){dragging=false;cellInput(selection.end.r,selection.end.c)?.focus({preventScroll:true});}});
  $('data-table').addEventListener('dblclick',e=>{if(e.target.dataset.row!==undefined)beginEdit();});
  $('data-table').addEventListener('focusin',e=>{
    const t=e.target;if(t.dataset.row===undefined||editState)return;
    const r=Number(t.dataset.row),c=Number(t.dataset.col);if(r!==selection.end.r||c!==selection.end.c)selectCell(r,c,false,false);
  });
  $('data-table').addEventListener('focusout',e=>{if(e.target.dataset.row!==undefined&&editState)finishEdit();});
  $('data-table').addEventListener('input',e=>{if(e.target.dataset.row!==undefined){$('cell-value').value=e.target.value;updateHistoryButtons();}});
  $('data-table').addEventListener('change',e=>{
    const t=e.target;if(t.dataset.row!==undefined)return;
    try{
      if(t.dataset.group!==undefined){
        const result=S.renameGroup(data(),project.mode,Number(t.dataset.group),t.value);
        if(result.oldName===result.newName)return;
        const colors={...settings().colors};
        if(Object.prototype.hasOwnProperty.call(colors,result.oldName)){Object.defineProperty(colors,result.newName,{value:colors[result.oldName],enumerable:true,writable:true,configurable:true});delete colors[result.oldName];}
        result.data.settings={...settings(),colors};applySheet(result.data,'그룹 이름 변경');
      }else if(t.dataset.subject!==undefined)applySheet(S.renameSubject(data(),Number(t.dataset.subject),t.value),'개체 ID 변경');
      else if(t.dataset.header!==undefined){const value=t.value.trim();if(!value)throw new Error('X 열 이름을 입력하세요.');checkpoint();data().headers[0]=value;renderTable();save();}
    }catch(error){renderTable();sheetError(error);}
  });
  $('data-table').addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;finishEdit();
    if(b.dataset.selectRow!==undefined){const r=Number(b.dataset.selectRow);setRange({r0:r,r1:r,c0:0,c1:data().headers.length-1});}
    else if(b.dataset.selectCol!==undefined){const c=Number(b.dataset.selectCol);setRange({r0:0,r1:data().rows.length-1,c0:c,c1:c});}
    else if(b.hasAttribute('data-select-all'))setRange({r0:0,r1:data().rows.length-1,c0:0,c1:data().headers.length-1});
  });
  function clearSelection(){finishEdit();const a=range();applySheet(S.clear(data(),a),'선택한 셀의 값 지우기 · 실행 취소 가능');setRange(a);}
  function moveCell(key,shift,extend=false){
    let {r,c}=selection.end;
    if(key==='ArrowUp')r--;if(key==='ArrowDown'||key==='Enter')r+=key==='Enter'&&shift?-1:1;
    if(key==='ArrowLeft')c--;if(key==='ArrowRight')c++;
    if(key==='Tab'){c+=shift?-1:1;if(c>=data().headers.length){c=0;r++;}else if(c<0&&r>0){c=data().headers.length-1;r--;}}
    if(r>=data().rows.length&&['Enter','Tab'].includes(key)){try{applySheet(S.insertRow(data(),data().rows.length-1));}catch(error){sheetError(error);}}
    selectCell(r,c,extend);
  }
  $('data-table').addEventListener('keydown',e=>{
    const t=e.target;
    if(t.dataset.row===undefined){
      if(t.matches('thead input')&&e.key==='Enter'){e.preventDefault();t.blur();selectCell(selection.end.r,selection.end.c);}
      if(t.matches('thead input')&&e.key==='Escape'){
        e.preventDefault();
        if(t.dataset.group!==undefined){const c=Number(t.dataset.group);t.value=project.mode==='xy'?S.parts(data().headers[c],c).group:data().headers[c];}
        else if(t.dataset.subject!==undefined){const c=Number(t.dataset.subject);t.value=S.parts(data().headers[c],c).subject;}
        else t.value=data().headers[0];t.blur();
      }
      return;
    }
    const mod=e.ctrlKey||e.metaKey;
    if(editState){
      if(e.key==='Escape'){e.preventDefault();finishEdit(true);}
      else if(['Enter','Tab'].includes(e.key)){e.preventDefault();finishEdit();moveCell(e.key,e.shiftKey);}
      return;
    }
    if(mod&&e.key.toLowerCase()==='z'){e.preventDefault();e.stopPropagation();history(e.shiftKey);return;}
    if(mod&&e.key.toLowerCase()==='a'){e.preventDefault();setRange({r0:0,r1:data().rows.length-1,c0:0,c1:data().headers.length-1});return;}
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Tab'].includes(e.key)){e.preventDefault();moveCell(e.key,e.shiftKey,e.shiftKey&&e.key!=='Tab');}
    else if(['Enter','F2'].includes(e.key)){e.preventDefault();beginEdit();}
    else if(['Delete','Backspace'].includes(e.key)){e.preventDefault();clearSelection();}
    else if(e.key.length===1&&!mod&&!e.altKey){e.preventDefault();beginEdit(e.key);}
  });
  $('data-table').addEventListener('copy',e=>{if(editState||e.target.dataset.row===undefined)return;e.preventDefault();e.clipboardData.setData('text/plain',S.copy(data(),range()));status('선택 범위 복사');});
  $('data-table').addEventListener('cut',e=>{if(editState||e.target.dataset.row===undefined)return;e.preventDefault();e.clipboardData.setData('text/plain',S.copy(data(),range()));clearSelection();});
  $('data-table').addEventListener('paste',e=>{
    if(e.target.dataset.row===undefined||!Array.from(e.clipboardData.types).includes('text/plain'))return;const text=e.clipboardData.getData('text/plain');
    if(editState&&!/[\t\r\n]/.test(text))return;
    e.preventDefault();finishEdit();
    try{const result=S.paste(data(),project.mode,range(),text===''?[['']]:C.parseDelimited(text));applySheet(result.data,'선택 범위에 붙여넣기 · 빈 셀도 그대로 반영');setRange(result.range);}
    catch(error){sheetError(error);}
  });
  $('copy-selection').addEventListener('click',async()=>{
    finishEdit();const text=S.copy(data(),range());
    try{if(!navigator.clipboard?.writeText)throw new Error();await navigator.clipboard.writeText(text);status('선택 범위 복사');}
    catch{cellInput(selection.end.r,selection.end.c)?.focus();status('선택된 범위에서 Ctrl+C를 눌러 복사하세요.');}
  });
  $('clear-selection').addEventListener('click',clearSelection);
  $('cell-value').addEventListener('focusin',()=>{finishEdit();const {r,c}=selection.end;formulaState={r,c,before:data().rows[r][c]};});
  $('cell-value').addEventListener('input',()=>{if(!formulaState){const {r,c}=selection.end;formulaState={r,c,before:data().rows[r][c]};}updateHistoryButtons();});
  $('cell-value').addEventListener('change',()=>finishFormula());
  $('cell-value').addEventListener('focusout',()=>finishFormula());
  $('cell-value').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();finishFormula();$('cell-value').blur();selectCell(selection.end.r,selection.end.c);}if(e.key==='Escape'){e.preventDefault();finishFormula(true);}});
  $('undo-button').addEventListener('click',()=>history());$('redo-button').addEventListener('click',()=>history(true));
  $('add-row').addEventListener('click',()=>{finishEdit();try{const r=range().r1;applySheet(S.insertRow(data(),r),'선택 행 아래에 빈 행 삽입');selectCell(r+1,selection.end.c);}catch(error){sheetError(error);}});
  $('add-column').addEventListener('click',()=>{$('new-group-name').value=S.uniqueGroup(data(),project.mode);$('add-group-replicates-field').hidden=project.mode!=='xy';$('add-group-error').textContent='';$('add-group-dialog').showModal();});
  $('apply-add-group').addEventListener('click',()=>{
    try{const c=data().headers.length;applySheet(S.addGroup(data(),project.mode,$('new-group-name').value,Number($('new-group-replicates').value)),'그룹 추가');$('add-group-dialog').close();selectCell(0,c);}
    catch(error){$('add-group-error').textContent=error.message;}
  });
  $('add-replicate').addEventListener('click',()=>{try{const next=S.addReplicate(data(),selection.end.c);applySheet(next.data,'선택 그룹에 개체 열 추가');selectCell(selection.end.r,next.column);}catch(error){sheetError(error);}});
  $('delete-row').addEventListener('click',()=>{finishEdit();try{applySheet(S.deleteRows(data(),range()),'선택 행 삭제 · 실행 취소 가능');}catch(error){sheetError(error);}});
  $('delete-column').addEventListener('click',()=>{finishEdit();try{applySheet(S.deleteColumns(data(),project.mode,range()),'선택 열 삭제 · 실행 취소 가능');}catch(error){sheetError(error);}});
  $('new-table-button').addEventListener('click',()=>{$('new-table-mode').value=project.mode;$('new-replicates-field').hidden=project.mode!=='xy';$('new-table-error').textContent='';$('new-table-dialog').showModal();});
  $('new-table-mode').addEventListener('change',()=>{$('new-replicates-field').hidden=$('new-table-mode').value!=='xy';});
  $('create-table').addEventListener('click',()=>{
    try{const mode=$('new-table-mode').value,next=S.create(mode,Number($('new-table-groups').value),mode==='column'?1:Number($('new-table-replicates').value),Number($('new-table-rows').value),C.defaults(mode));checkpoint();project.mode=mode;project.datasets[mode]=next;selection={anchor:{r:0,c:0},end:{r:0,c:0}};renderAll();save();$('new-table-dialog').close();selectCell(0,0);status('빈 데이터 표 생성 · 이전 표는 실행 취소로 복구 가능');}
    catch(error){$('new-table-error').textContent=error.message;}
  });
  $('example-button').addEventListener('click',()=>{checkpoint();project.datasets[project.mode]=C.example(project.mode);renderAll();save();status('예제 데이터 불러옴 · 표 밖에서 Ctrl+Z로 복구');});
  $('plot-types').addEventListener('click',e=>{const b=e.target.closest('[data-type]');if(!b)return;checkpoint();settings().type=b.dataset.type;renderControls();renderPlot();save();});
  for(const [id,name] of Object.entries({'error-type':'error','chart-title':'title','y-label':'yLabel','x-label':'xLabel','y-min':'yMin','y-max':'yMax','font-family':'font'})) {
    $(id).addEventListener('input',()=>{settings()[name]=$(id).value;updatePlotSoon();});
  }
  for(const [id,name] of Object.entries({'show-points':'points','show-subjects':'subjects','show-symbols':'symbols','show-grid':'grid','show-n':'showN','zero-baseline':'zero'}))$(id).addEventListener('change',()=>{settings()[name]=$(id).checked;renderPlot();save();});
  for(const [id,name,min,max] of [['font-size','fontSize',8,24],['point-size','pointSize',2,8],['width-mm','width',80,400],['height-mm','height',60,400],['dpi','dpi',150,600]]) {
    $(id).addEventListener('input',()=>{const val=Number($(id).value);if(!$(id).value||!Number.isFinite(val)||val<min||val>max){$(id).setCustomValidity(`${min}–${max} 범위로 입력하세요.`);return;}$(id).setCustomValidity('');settings()[name]=val;$('font-size-value').textContent=settings().fontSize+' pt';$('point-size-value').textContent=settings().pointSize;updatePlotSoon();});
    $(id).addEventListener('change',()=>{if(!$(id).checkValidity()){$(id).reportValidity();$(id).value=settings()[name];$(id).setCustomValidity('');}});
  }
  function setGroupColor(index,value) {
    const normalized=C.normalizeColor(value),g=currentAnalysis.groups[index];
    if(!normalized||!g)return false;
    Object.defineProperty(settings().colors,g.name,{value:normalized,writable:true,enumerable:true,configurable:true});
    renderPlot();save();return true;
  }
  function commitColorInput(input) {
    const index=Number(input.dataset.colorValue);
    if(!setGroupColor(index,input.value)) {
      input.setAttribute('aria-invalid','true');$('color-error').hidden=false;
      $('color-error').textContent='HEX 3/6자리 또는 rgb(0, 114, 178)을 입력하세요. 기존 색상은 유지됩니다.';
      return;
    }
    renderColors();status('그룹 색상 적용 · '+C.normalizeColor(input.value));
  }
  $('palette-select').addEventListener('change',()=>{checkpoint();project.palette=$('palette-select').value;renderPlot();renderColors();save();status(C.getPalette(project.palette).name+' 적용 · 두 탭 공통, 직접 지정한 색상 유지');});
  $('palette-help-button').addEventListener('click',()=>$('palette-dialog').showModal());
  $('reset-colors').addEventListener('click',()=>{checkpoint();settings().colors=Object.create(null);renderPlot();renderColors();save();status('현재 탭의 직접 지정 색상을 테마 색상으로 복원했습니다.');});
  $('group-colors').addEventListener('focusin',e=>{if(e.target.matches('input'))checkpoint();});
  $('group-colors').addEventListener('input',e=>{
    if(e.target.dataset.color!==undefined) {
      const i=Number(e.target.dataset.color);
      if(setGroupColor(i,e.target.value)) {
        const valueInput=$('group-colors').querySelector(`[data-color-value="${i}"]`);
        if(valueInput)valueInput.value=C.normalizeColor(e.target.value);
      }
    } else if(e.target.dataset.colorValue!==undefined) {e.target.removeAttribute('aria-invalid');$('color-error').hidden=true;}
  });
  $('group-colors').addEventListener('change',e=>{if(e.target.dataset.colorValue!==undefined)commitColorInput(e.target);else if(e.target.dataset.color!==undefined)renderColors();});
  $('group-colors').addEventListener('keydown',e=>{
    if(e.target.dataset.colorValue===undefined)return;
    if(e.key==='Enter'){e.preventDefault();commitColorInput(e.target);}
    if(e.key==='Escape'){const g=currentAnalysis.groups[Number(e.target.dataset.colorValue)];if(g)e.target.value=color(g.name,g.index);e.target.removeAttribute('aria-invalid');$('color-error').hidden=true;}
  });
  $('group-colors').addEventListener('click',e=>{const b=e.target.closest('[data-color-reset]');if(!b)return;const g=currentAnalysis.groups[Number(b.dataset.colorReset)];if(!g)return;checkpoint();delete settings().colors[g.name];renderPlot();renderColors();save();status(g.name+' · 테마 색상 복원');});
  $('help-button').addEventListener('click',()=>$('help-dialog').showModal());
  $('import-button').addEventListener('click',()=>{$('import-error').textContent='';$('import-dialog').showModal();});
  $('data-file').addEventListener('change',async e=>{
    const f=e.target.files[0];if(!f)return;
    if(f.size>10*1024*1024){$('import-error').textContent='10 MB 이하의 파일을 선택하세요.';return;}
    try{$('import-text').value=await f.text();$('import-error').textContent='';}catch{$('import-error').textContent='파일을 읽을 수 없습니다.';}
  });
  $('apply-import').addEventListener('click',()=>{
    try {
      const rows=C.parseDelimited($('import-text').value);if(!rows.length||rows.every(r=>r.every(v=>!v.trim())))throw new Error('먼저 데이터를 입력하세요.');
      const width=Math.max(...rows.map(r=>r.length));if(width>100||rows.length>5001)throw new Error('최대 100열, 5,000행을 지원합니다.');
      let headers;
      if($('first-row-header').checked){const h=rows.shift();headers=Array.from({length:width},(_,i)=>h[i]||((project.mode==='xy'&&i===0)?'Time':`Group ${i+1}`));}
      else headers=Array.from({length:width},(_,i)=>(project.mode==='xy'&&i===0)?'Time':`Group ${i+1}`);
      if(project.mode==='xy'&&width<2)throw new Error('시간 변화 데이터에는 X 열과 측정값 열이 필요합니다.');
      if(rows.length>5000)throw new Error('최대 5,000행을 지원합니다.');
      if(headers.some(h=>h.length>160))throw new Error('열 이름은 160자 이내로 입력하세요.');
      checkpoint();data().headers=headers;data().rows=rows.map(r=>headers.map((_,i)=>r[i]||''));renderAll();save();$('import-dialog').close();status(`${rows.length}행 × ${width}열 가져오기 완료`);
    } catch(e) { $('import-error').textContent=e.message; }
  });
  $('export-svg').addEventListener('click',()=>{renderPlot();if(!plotSvg)return;download(new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n'+plotSvg],{type:'image/svg+xml;charset=utf-8'}),filename('.svg'));status('SVG 저장 · 벡터 그래픽과 편집 가능한 텍스트');});
  function crc32(bytes) {let c=0xffffffff;for(const byte of bytes){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}
  async function withDpi(blob,dpi) {
    const src=new Uint8Array(await blob.arrayBuffer()),chunk=new Uint8Array(21),v=new DataView(chunk.buffer),ppm=Math.round(dpi/0.0254);
    v.setUint32(0,9);chunk.set([112,72,89,115],4);v.setUint32(8,ppm);v.setUint32(12,ppm);chunk[16]=1;v.setUint32(17,crc32(chunk.subarray(4,17)));
    const parts=[src.subarray(0,33),chunk];let offset=33;
    while(offset<src.length){const view=new DataView(src.buffer,src.byteOffset+offset),size=view.getUint32(0)+12;const tag=String.fromCharCode(...src.subarray(offset+4,offset+8));if(tag!=='pHYs')parts.push(src.subarray(offset,offset+size));offset+=size;}
    return new Blob(parts,{type:'image/png'});
  }
  $('export-png').addEventListener('click',async()=>{
    renderPlot();if(!plotSvg)return;const s={...settings()},w=Math.round(s.width/25.4*s.dpi),h=Math.round(s.height/25.4*s.dpi);
    const sourceSvg=plotSvg,outputName=filename(`-${s.dpi}dpi.png`);
    if(w*h>40000000){status('PNG 크기가 너무 큽니다. 크기 또는 DPI를 줄이세요.');return;}
    const button=$('export-png');button.disabled=true;button.textContent='저장 중…';
    let url;
    try {
      await document.fonts.ready;
      const svg=sourceSvg.replace(/width="[\d.]+mm" height="[\d.]+mm"/,`width="${w}" height="${h}"`);
      url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));const img=new Image();
      await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error('이미지 변환에 실패했습니다.'));img.src=url;});
      const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');if(!ctx)throw new Error('이미지 출력 기능을 사용할 수 없습니다.');ctx.drawImage(img,0,0,w,h);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw new Error('PNG 생성에 실패했습니다.');
      download(await withDpi(blob,s.dpi),outputName);status(`PNG 저장 · ${w} × ${h} px · ${s.dpi} DPI`);
    }catch(e){status(e.message);}finally{if(url)URL.revokeObjectURL(url);button.disabled=!plotSvg;button.textContent='PNG 내보내기';}
  });
  $('save-project').addEventListener('click',()=>{download(new Blob([JSON.stringify(project,null,2)],{type:'application/json'}),filename('.figurelab.json'));status('프로젝트 저장 · 데이터와 그래프 설정이 함께 저장됩니다.');});
  $('open-project').addEventListener('click',()=>{$('project-file').value='';$('project-file').click();});
  $('project-file').addEventListener('change',async e=>{
    const file=e.target.files[0];if(!file)return;
    try{if(file.size>10*1024*1024)throw new Error('10 MB 이하의 프로젝트를 선택하세요.');const next=C.validateProject(JSON.parse(await file.text()));checkpoint();project=next;renderAll();save();status('프로젝트 불러오기 완료');}
    catch(err){status('프로젝트를 열 수 없습니다: '+err.message);}
  });
  document.addEventListener('keydown',e=>{
    if(!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='z'||e.target.matches('input,textarea,[contenteditable]'))return;
    e.preventDefault();history(e.shiftKey);
  });
  window.addEventListener('beforeunload',()=>{finishEdit();finishFormula();try{localStorage.setItem(key,JSON.stringify(project));}catch{}});
  renderAll();
  if(storageIssue){$('save-state').textContent='프로젝트 파일로 저장하세요';status('저장된 프로젝트를 읽지 못했습니다. 예제 데이터로 시작합니다.');}
})();
