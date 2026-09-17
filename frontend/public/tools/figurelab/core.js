(function (root) {
  'use strict';
  const palettes = {
    'okabe-ito': { name: 'Okabe–Ito', colors: ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#000000', '#F0E442'], description: '8색 · 파랑–주홍–청록을 먼저 배치한 선명한 범주형 팔레트' },
    'tol-bright': { name: 'Paul Tol · Bright', colors: ['#4477AA', '#EE6677', '#228833', '#CCBB44', '#66CCEE', '#AA3377', '#BBBBBB'], description: '7색 · 부드러운 대비의 범주형 팔레트' }
  };
  const palette = palettes['okabe-ito'].colors;
  function getPalette(id) { return Object.prototype.hasOwnProperty.call(palettes, id) ? palettes[id] : palettes['okabe-ito']; }
  function normalizeColor(value) {
    if (typeof value !== 'string') return null;
    const s = value.trim();
    const hex = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(s);
    if (hex) return '#' + (hex[1].length === 3 ? [...hex[1]].map(c => c+c).join('') : hex[1]).toUpperCase();
    const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(s);
    if (!rgb || rgb.slice(1).some(v => Number(v) > 255)) return null;
    return '#' + rgb.slice(1).map(v => Number(v).toString(16).padStart(2,'0')).join('').toUpperCase();
  }
  function groupColor(paletteId, colors, name, index) {
    const custom = colors && Object.prototype.hasOwnProperty.call(colors,name) ? normalizeColor(colors[name]) : null;
    const selected = getPalette(paletteId).colors;
    return custom || selected[index % selected.length];
  }
  function whiteContrast(hex) {
    const s = normalizeColor(hex);
    if (!s) return null;
    const linear = [1,3,5].map(i => { const c = parseInt(s.slice(i,i+2),16)/255; return c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4; });
    return 1.05/(linear[0]*.2126+linear[1]*.7152+linear[2]*.0722+.05);
  }
  const missing = /^(?:na|n\/a|nan|null)$/i;
  function numeric(value) {
    const s = String(value == null ? '' : value).trim();
    if (!s || missing.test(s)) return null;
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) throw new Error('숫자를 입력하세요');
    const n = Number(s);
    if (!Number.isFinite(n)) throw new Error('유한한 숫자를 입력하세요');
    return n;
  }
  function quantile(sorted, p) {
    if (!sorted.length) return null;
    const index = (sorted.length - 1) * p, lo = Math.floor(index), fraction = index - lo;
    return sorted[lo] * (1 - fraction) + sorted[Math.min(lo + 1, sorted.length - 1)] * fraction;
  }
  function summarize(values) {
    const a = values.filter(v => v !== null && Number.isFinite(v)).slice().sort((a, b) => a - b);
    if (!a.length) return { n: 0, mean: null, sd: null, sem: null, median: null, q1: null, q3: null, low: null, high: null, outliers: [] };
    const n = a.length, mean = a.reduce((s, x) => s + x / n, 0);
    const sd = n > 1 ? Math.sqrt(a.reduce((s, x) => s + ((x - mean) / Math.sqrt(n - 1)) ** 2, 0)) : null;
    const q1 = quantile(a, .25), q3 = quantile(a, .75), iqr = q3 - q1;
    const inside = a.filter(v => v >= q1 - 1.5 * iqr && v <= q3 + 1.5 * iqr);
    return { n, mean, sd, sem: sd === null ? null : sd / Math.sqrt(n), median: quantile(a, .5), q1, q3, low: inside[0], high: inside[inside.length - 1], outliers: a.filter(v => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr) };
  }
  function parseDelimited(text) {
    text = String(text).replace(/^\uFEFF/, '');
    let first = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') { if (quoted && text[i + 1] === '"') { i++; continue; } quoted = !quoted; }
      if (!quoted && (c === '\n' || c === '\r')) break;
      if (!quoted) first += c;
    }
    const delimiter = first.includes('\t') ? '\t' : first.includes(',') ? ',' : first.includes(';') ? ';' : '\t';
    const rows = []; let row = [], value = ''; quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') { value += '"'; i++; }
        else if (quoted || !value) quoted = !quoted;
        else value += c;
      } else if (!quoted && c === delimiter) { row.push(value); value = ''; }
      else if (!quoted && (c === '\n' || c === '\r')) {
        row.push(value); rows.push(row); row = []; value = '';
        if (c === '\r' && text[i + 1] === '\n') i++;
      } else value += c;
    }
    if (quoted) throw new Error('닫히지 않은 따옴표가 있습니다. CSV 형식을 확인하세요.');
    if (value !== '' || row.length) { row.push(value); rows.push(row); }
    return rows;
  }
  function analyze(dataset, mode) {
    const errors = [], { headers, rows } = dataset;
    const numbers = rows.map((row, r) => headers.map((h, c) => {
      if (mode === 'grouped' && c === 0) return String(row[c] ?? '').trim();
      try { return numeric(row[c]); }
      catch (e) { errors.push(`${r + 1}행, ${h || c + 1}열: ${e.message}`); return null; }
    }));
    if (mode === 'column') {
      const seen = new Set();
      const groups = headers.map((h, c) => {
        const name = h.trim() || `Group ${c + 1}`;
        if (seen.has(name)) errors.push(`그룹 이름이 중복됩니다: ${name}`);
        seen.add(name);
        const points = numbers.map((row, r) => ({ value: row[c], row: r })).filter(p => p.value !== null);
        return { name, points, stats: summarize(points.map(p => p.value)), index: c };
      });
      if (groups.some(g => g.stats.mean !== null && (!Number.isFinite(g.stats.mean) || (g.stats.sd !== null && !Number.isFinite(g.stats.sd))))) errors.push('수치 범위가 너무 큽니다. 단위를 조정하세요.');
      return { groups, errors, total: groups.reduce((s, g) => s + g.stats.n, 0) };
    }
    if (headers.length < 2) errors.push('시간·조건 열과 하나 이상의 측정값 열이 필요합니다.');
    const groups = [], groupMap = new Map(), seenSubjects = new Set(), seenX = new Set(), timeRows = [];
    for (let c = 1; c < headers.length; c++) {
      const split = headers[c].split('|'), name = split[0].trim() || `Group ${c}`, subject = split.slice(1).join('|').trim() || headers[c].trim() || `Subject ${c}`;
      const key = JSON.stringify([name, subject]);
      if (seenSubjects.has(key)) errors.push(`개체 ID가 중복됩니다: ${name} | ${subject}`);
      seenSubjects.add(key);
      if (!groupMap.has(name)) { const g = { name, index: groups.length, subjects: [], times: [] }; groups.push(g); groupMap.set(name, g); }
      groupMap.get(name).subjects.push({ id: subject, column: c, points: [] });
    }
    numbers.forEach((row, r) => {
      if (mode === 'grouped') {
        if (!row[0]) { if (row.slice(1).some(v => v !== null)) errors.push(`${r + 1}행: 측정값에 대응하는 시간·조건 이름이 필요합니다.`); return; }
        timeRows.push({ x:timeRows.length, label:row[0], row, r });
        return;
      }
      if (row[0] === null) { if (row.slice(1).some(v => v !== null)) errors.push(`${r + 1}행: 측정값에 대응하는 X값이 필요합니다.`); return; }
      if (seenX.has(row[0])) errors.push(`${r + 1}행: X값 ${row[0]}이 중복됩니다. 개체별 반복값은 같은 행에 입력하세요.`);
      seenX.add(row[0]); timeRows.push({ x: row[0], row, r });
    });
    if (mode === 'xy') timeRows.sort((a, b) => a.x - b.x);
    for (const group of groups) {
      for (const t of timeRows) {
        const vals = group.subjects.map(s => t.row[s.column]);
        const stats = summarize(vals);
        if (stats.mean !== null && (!Number.isFinite(stats.mean) || (stats.sd !== null && !Number.isFinite(stats.sd)))) errors.push('수치 범위가 너무 큽니다. 단위를 조정하세요.');
        group.times.push({ x: t.x, label: t.label, row: t.r, stats });
        group.subjects.forEach(s => s.points.push({ x: t.x, value: t.row[s.column], row: t.r }));
      }
    }
    return { groups, errors, xValues: timeRows.map(t => t.x), categories:mode === 'grouped' ? timeRows.map(t => ({x:t.x,label:t.label,row:t.r})) : undefined, total: groups.reduce((sum, g) => sum + g.times.reduce((s, t) => s + t.stats.n, 0), 0) };
  }
  function defaults(mode) {
    return { type: mode === 'xy' ? 'line' : mode === 'grouped' ? 'bar' : 'points', error: 'sem', points: true, subjects: false, symbols: true, grid: false, xGrid: false, showN: true, title: mode === 'xy' ? 'Response over time' : mode === 'grouped' ? 'Grouped comparison' : 'Group comparison', xLabel: mode === 'xy' ? 'Time (min)' : mode === 'grouped' ? '시간 / 조건' : '', yLabel: 'Response (a.u.)', yMin: '', yMax: '', xMin: '', xMax: '', xTickStep: '', yTickStep: '', xScale: 'linear', yScale: 'linear', xReverse: false, yReverse: false, showX: true, showY: true, tickDirection: 'out', axisFrame: 'left-bottom', xTickAngle: 0, zero: true, font: 'Arial', fontSize: 13, titleSize: 13.65, axisLabelSize: 13, tickLabelSize: 13, legendSize: 11.05, titleBold: true, textItalic: false, textColor: '#263247', pointSize: 4, pointShape: 'auto', lineWidth: 1.65, axisWidth: .9, errorWidth: 1.1, lineStyle: 'solid', barWidth: mode === 'grouped' ? 75 : 46, groupGap: 25, fillOpacity: 20, jitter: 100, legendPosition: 'bottom', width: 180, height: 135, lockAspect: false, dpi: 300, colors: {} };
  }
  function example(mode) {
    if (mode === 'grouped') return { headers:['시간 / 조건','Control | C1','Control | C2','Control | C3','Treatment | T1','Treatment | T2','Treatment | T3'], rows:[['0분','11','13','12','12','10','13'],['5분','15','14','17','21','23','19'],['10분','19','21','18','35','32','38']], settings:defaults(mode) };
    if (mode === 'xy') return { headers: ['Time', 'Control | C1', 'Control | C2', 'Control | C3', 'Treatment | T1', 'Treatment | T2', 'Treatment | T3'], rows: [['0','11','13','12','12','10','13'],['5','15','14','17','21','23','19'],['10','19','21','18','35','32','38'],['15','23','20','25','46','42','48'],['20','24','27','22','51','56','49'],['30','28','25','30','62','57','65'] ], settings: defaults(mode) };
    return { headers: ['Control', 'Treatment A', 'Treatment B'], rows: [['12.4','20.1','29.2'],['15.2','23.5','32.8'],['11.8','19.8','26.7'],['14.3','25.4','35.1'],['16.1','22.2','30.4'],['13.7','18.6','33.6'],['10.9','24.1','28.3'],['14.8','21.7','31.9'],['','',''],['','','']], settings: defaults(mode) };
  }
  function groupedFromXY(dataset) {
    const s=dataset.settings;
    return {headers:dataset.headers.slice(),rows:dataset.rows.map(r=>r.slice()),settings:{...s,type:'bar',subjects:false,xMin:'',xMax:'',xTickStep:'',xScale:'linear',xReverse:false,yMin:'',yMax:'',yScale:'linear',zero:true,barWidth:75,groupGap:25,colors:Object.assign(Object.create(null),s.colors)}};
  }
  function validateProject(raw) {
    if (!raw || raw.version !== 1 || !raw.datasets) throw new Error('FigureLab 프로젝트 파일이 아닙니다.');
    const p = { version: 1, name: String(raw.name || 'Untitled experiment').slice(0, 100), mode: ['column','xy','grouped'].includes(raw.mode) ? raw.mode : 'column', palette: Object.prototype.hasOwnProperty.call(palettes,raw.palette) ? raw.palette : 'okabe-ito', datasets: {} };
    for (const mode of ['column', 'xy','grouped']) {
      const d = mode === 'grouped' && raw.datasets.grouped === undefined ? example('grouped') : raw.datasets[mode];
      if (!d || !Array.isArray(d.headers) || !d.headers.length || d.headers.length > 100 || !Array.isArray(d.rows) || d.rows.length > 5000) throw new Error('데이터 구조가 올바르지 않습니다. 최대 100열, 5,000행을 지원합니다.');
      if (d.headers.some(h => typeof h !== 'string' || h.length > 160) || d.rows.some(r => !Array.isArray(r) || r.length > d.headers.length || r.some(v => v !== null && !['number','string'].includes(typeof v)))) throw new Error('열 이름 또는 셀 형식이 올바르지 않습니다.');
      const s = defaults(mode), saved = d.settings || {};
      for (const key of ['title','xLabel','yLabel']) if (typeof saved[key] === 'string') s[key] = saved[key].slice(0, 160);
      for (const key of ['points','subjects','symbols','grid','xGrid','showN','zero','xReverse','yReverse','showX','showY','titleBold','textItalic','lockAspect']) if (typeof saved[key] === 'boolean') s[key] = saved[key];
      if ((mode === 'column' ? ['points','bar','box'] : mode === 'grouped' ? ['bar','points'] : ['line','scatter']).includes(saved.type)) s.type = saved.type;
      if (['sem','sd','none'].includes(saved.error)) s.error = saved.error;
      if (['Arial','Helvetica','Georgia','Times New Roman','Verdana','Noto Sans KR'].includes(saved.font)) s.font = saved.font;
      for (const key of ['yMin','yMax','xMin','xMax','xTickStep','yTickStep']) {
        const v = saved[key];
        if (v === '') s[key] = '';
        else if ((typeof v === 'string' || typeof v === 'number') && String(v).trim() && Number.isFinite(Number(v)) && (!key.endsWith('Step') || Number(v) > 0)) s[key] = String(v);
      }
      for (const [key, lo, hi] of [['width',80,400],['height',60,400],['fontSize',6,48],['pointSize',1,16],['titleSize',6,48],['axisLabelSize',6,36],['tickLabelSize',6,32],['legendSize',6,32],['lineWidth',.25,8],['axisWidth',.25,5],['errorWidth',.25,5],['barWidth',10,90],['groupGap',5,80],['fillOpacity',0,100],['jitter',0,100],['xTickAngle',-90,90]]) if (Number.isFinite(saved[key])) s[key] = Math.min(hi, Math.max(lo, saved[key]));
      for (const [key,factor] of [['titleSize',1.05],['axisLabelSize',1],['tickLabelSize',1],['legendSize',.85]]) if (!Number.isFinite(saved[key])) s[key] = s.fontSize * factor;
      for (const [key,values] of Object.entries({xScale:['linear','log'],yScale:['linear','log'],pointShape:['auto','circle','square','triangle','diamond','cross'],lineStyle:['solid','dash','dot'],tickDirection:['out','in','none'],axisFrame:['left-bottom','box','none'],legendPosition:['bottom','top','right']})) if (values.includes(saved[key])) s[key] = saved[key];
      s.textColor = normalizeColor(saved.textColor) || s.textColor;
      if ([150,300,600].includes(saved.dpi)) s.dpi = saved.dpi;
      s.colors = Object.create(null);
      if (saved.colors && typeof saved.colors === 'object') for (const [k,v] of Object.entries(saved.colors)) { const normalized = normalizeColor(v); if (normalized) s.colors[k] = normalized; }
      p.datasets[mode] = { headers: d.headers.slice(), rows: d.rows.map(r => d.headers.map((_,i) => String(r[i] == null ? '' : r[i]).slice(0, 100))), settings: s };
    }
    return p;
  }
  function format(n, digits = 4) {
    if (n === null || n === undefined || !Number.isFinite(n)) return '—';
    if (n === 0) return '0';
    if (Math.abs(n) >= 1e6 || Math.abs(n) < 1e-3) return n.toExponential(2);
    return String(Number(n.toPrecision(digits)));
  }
  function axisRange(values, minInput, maxInput, zero, axis = 'Y') {
    let min = values.length ? Infinity : 0, max = values.length ? -Infinity : 1;
    for (const v of values) { if (v < min) min = v; if (v > max) max = v; }
    if (zero) { min = Math.min(0, min); max = Math.max(0, max); }
    let span = max - min;
    if (!span) span = Math.abs(max) * .25 || 1;
    if (minInput === '') min = min === 0 && zero ? 0 : min - span * .1; else min = Number(minInput);
    if (maxInput === '') max = max === 0 && zero ? 0 : max + span * .16; else max = Number(maxInput);
    if (min === 0 && max === 0 && minInput === '' && maxInput === '') max = 1;
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min || !Number.isFinite(max - min)) throw new Error(`${axis}축 최댓값은 최솟값보다 커야 하며, 유한한 범위여야 합니다.`);
    return [min, max];
  }
  function ticks(min, max, count = 5) {
    const rough = (max - min) / count, magnitude = 10 ** Math.floor(Math.log10(rough)), n = rough / magnitude;
    const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * magnitude;
    if (!Number.isFinite(step) || step <= 0) return [min, max];
    const result = [], start = Math.ceil(min / step) * step;
    for (let i = 0; i < 100; i++) { const v = start + i * step; if (v > max + step * 1e-8) break; result.push(Math.abs(v) < step * 1e-9 ? 0 : v); }
    return result;
  }
  function axisSpec(values, options = {}) {
    const {min = '', max = '', step = '', scale = 'linear', zero = false, reverse = false, axis = 'Y'} = options;
    const log = scale === 'log', transform = v => log ? Math.log10(v) : v;
    if (log && (values.some(v => v <= 0) || (min !== '' && Number(min) <= 0) || (max !== '' && Number(max) <= 0))) throw new Error(`${axis}축 로그 눈금에는 0 이하의 값이 올 수 없습니다. 데이터·범위·오차막대를 확인하세요.`);
    const [lo, hi] = axisRange(values.map(transform), min === '' ? '' : transform(Number(min)), max === '' ? '' : transform(Number(max)), !log && zero, axis);
    const low = log ? 10 ** lo : lo, high = log ? 10 ** hi : hi;
    if (!Number.isFinite(low) || !Number.isFinite(high) || high <= low || (log && low <= 0)) throw new Error(`${axis}축 범위가 너무 큽니다. 단위를 조정하세요.`);
    let tickValues;
    if (step !== '') {
      const interval = Number(step), quotient = lo / interval, start = Math.ceil(quotient - Math.max(1,Math.abs(quotient))*Number.EPSILON*4) * interval;
      const count = Math.floor((hi - start) / interval + 1e-9) + 1;
      if (!Number.isFinite(interval) || interval <= 0 || !Number.isFinite(count) || count > 100 || lo + interval === lo) throw new Error(`${axis}축 눈금 간격은 양수여야 하며 눈금은 100개 이하여야 합니다.`);
      tickValues = Array.from({length:Math.max(0,count)}, (_,i) => start + i * interval).filter(v => v >= lo - interval * 1e-8 && v <= hi + interval * 1e-8);
    } else if (log && hi - lo >= 1) {
      const first=Math.ceil(lo),last=Math.floor(hi);
      tickValues=first===last?[first]:ticks(first,last,Math.min(8,Math.ceil(hi-lo)));
    }
    else tickValues = ticks(lo, hi);
    const tolerance=Math.max(Math.abs(lo),Math.abs(hi),hi-lo)*Number.EPSILON*8;
    tickValues = [...new Set(tickValues.filter(v => v >= lo-tolerance && v <= hi+tolerance).map(v => log ? 10 ** v : (Math.abs(v) < (hi-lo)*1e-12 ? 0 : v)))];
    const position = value => { const p = (transform(value)-lo)/(hi-lo); return reverse ? 1-p : p; };
    return {min:low,max:high,ticks:tickValues,labels:axisLabels(tickValues),position};
  }
  function axisLabels(values) {
    let gap = Infinity;
    for (let i = 1; i < values.length; i++) if (values[i] !== values[i-1]) gap = Math.min(gap, Math.abs(values[i]-values[i-1]));
    return values.map(value => {
      if (!value) return '0';
      if (!Number.isFinite(gap)) return String(value);
      const magnitude = Math.abs(value), precision = Math.min(17, Math.max(1, Math.ceil(Math.log10(magnitude/gap))+2));
      return String(Number(value.toPrecision(precision)));
    });
  }
  const api = { palette, palettes, getPalette, normalizeColor, groupColor, whiteContrast, numeric, quantile, summarize, parseDelimited, analyze, defaults, example, groupedFromXY, validateProject, format, axisRange, axisSpec, ticks, axisLabels };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FigureCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
