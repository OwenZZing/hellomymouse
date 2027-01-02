/**
 * Stereotaxic Lab v2.32 — 오프닝 대사 및 분기 회귀 테스트
 * Node 20+  |  node frontend/tests/stereotaxic-intro.test.mjs [frontend/public/surgery-trainer]
 * 환경 변수나 외부 패키지가 필요하지 않습니다. 신뢰하는 체크아웃에서 실행하세요.
 * 시작 페이지가 실제로 불러오는 코드를 읽습니다. 저장소와 사용자 데이터를 쓰지 않습니다.
 * React의 상태와 JSX만 최소 대역으로 연결합니다. 실제 기기의 오디오, 화면, 타이머는 별도 검수합니다.
 */
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const dir = resolve(process.argv[2] || 'frontend/public/surgery-trainer');
function read(name) {
  assert.match(name, /^[\w.-]+$/, 'Unexpected asset path');
  return readFileSync(resolve(dir, name), 'utf8');
}
function match(src, regex, what) {
  const out = src.match(regex);
  assert.ok(out, '확인 필요 · ' + what + ' 구조가 변경되었습니다. 건너뛰지 않고 중단합니다.');
  return out[1];
}
const html = read('index.html');
const notice = match(html, /src=["']\.\/(notice-[\w.-]+\.js)["']/, '시작 화면');
const filename = match(read(notice), /import\(\s*["']\.\/(lab-[\w.-]+\.js)["']\s*\)/, '실습 모듈');
const src = read(filename);
console.log('Target:', notice, '→', filename);
function cut(start, stop) {
  const i = src.indexOf(start), j = src.indexOf(stop, i + start.length);
  assert.ok(i >= 0 && j > i, '테스트 어댑터를 갱신하세요 · ' + start);
  return src.slice(i, j);
}
// Run the shipped lesson generator, chat view, and dialog handlers. Pin the case
// provider to two fictional fixtures to isolate language and assignment display.
const component = cut('const courseIntros=', 'function LessonBoard(') + '\n' +
                  cut('function assignmentChat(', 'function Jh(');
const jsx = (tag, props) => ({tag, props});
function createUI(code = component) {
  const state = [];
  let i = 0;
  const ctx = vm.createContext({
    I: { useState(v) {
      const n = i++;
      if (!(n in state)) state[n] = v;
      return [state[n], x => {state[n] = typeof x === 'function' ? x(state[n]) : x;}];
    }, useRef: current => ({current}), useEffect(){}, useLayoutEffect(){} },
    e:{jsx, jsxs:jsx, Fragment:'fragment'}, Ts:s=>s, xo:()=>'Kim',
    ss:seed => seed === 41 ? {side:0, region:'DMS'} : {side:1, region:'DLS'},
    ...Object.fromEntries('Ll ho Z1 LessonBoard rn Pc Vl r1 t1 jn _t Yo ws vr'.split(' ').map(k=>[k,k]))
  }, {codeGeneration:{strings:false, wasm:false}});
  vm.runInContext(code, ctx, {timeout:1000, filename});
  const render = new vm.Script('_h(props)');
  return props => { i=0; ctx.props=props; return render.runInContext(ctx,{timeout:1000}); };
}
function* nodes(x) {
  if (Array.isArray(x)) {for(const item of x) yield* nodes(item);}
  else if (x?.props) {yield x; yield* nodes(x.props.children);}
}
function text(x) {
  if (Array.isArray(x)) return x.map(text).join('');
  if (x?.props) return text(x.props.children);
  return typeof x==='string'||typeof x==='number' ? String(x) : '';
}
const stages = [
  'welcome compare rig sutures bregma lambda tilt origin ap ml dv axes care'.split(' '),
  ['behavior','offtarget','rig'], ['conference']
];
const master = ['눈으로는 보이지 않는', 'How can we deliver'];
const doctoral = ['마우스의 행동이 어떻게', 'a mouse’s behavior changes'];
const preserved = ['후자는 어떤 기록으로 확인할 수 있을까요?', 'What evidence in your log would show you reached the target?'];
const introTitles = [['스테레오택식이란?', 'What is stereotaxic surgery?'],
                     ['뇌 활동과 행동','Brain activity and behavior']];
function run(mode, en, seed, code = component) {
  const render = createUI(code), lang = Number(en);
  let done = 0;
  const props = {mode, en, seed, player:'QA', hidden:false, replay:false, onFinish:()=>done++};
  const draw = () => {
    const root=render(props);
    assert.equal(root.tag,'dialog');
    const all=[...nodes(root)];
    const scene=all.find(n=>n.props['data-scene'])?.props['data-scene'];
    const paragraphs=all.filter(n=>n.tag==='p').map(text).join(' ');
    const next=all.find(n=>n.props.className==='story-next');
    const prev=all.find(n=>n.props.className==='story-back');
    assert.ok(next && !next.props.disabled && typeof next.props.onClick==='function','다음 또는 시작 버튼 누락');
    return {root,scene,paragraphs,next,prev,title:text(all.find(n=>n.tag==='h2'))};
  };
  const path=stages[Math.min(mode,2)];
  const site=(seed===41 ? ['왼쪽 DMS','left DMS'] : ['오른쪽 DLS','right DLS'])[lang];
  for(const [index, expected] of path.entries()){
    const v=draw();
    assert.equal(v.scene,expected,'난이도별 장면 순서');
    assert.equal(done,0,'대사가 끝나기 전 실습 시작');
    assert.ok(v.paragraphs.trim().length>10,'빈 대사');
    assert.doesNotMatch(v.paragraphs,/undefined|null|\[object Object\]/);
    if(en) assert.doesNotMatch(text(v.root),/[가-힣]/,'영어 화면에 한국어가 섞임');
    else assert.match(v.paragraphs,/[가-힣]/,'한국어 대사 누락');
    if(index===0 && mode<2){
      assert.equal(v.title,introTitles[mode][lang]);
      assert.ok(v.paragraphs.includes((mode===0?master:doctoral)[lang]),'교육 목적에 맞는 첫 대사 누락');
      assert.equal(v.prev?.props.disabled,true);
    }
    if(mode===1 && index===2){
      assert.ok(v.paragraphs.includes(preserved[lang]),'P03 유지 실패');
      assert.ok(v.paragraphs.includes(site),'P03 의뢰 정보 불일치');
      v.prev.props.onClick(); const back=draw();
      assert.equal(back.scene,'offtarget');back.next.props.onClick();
      assert.equal(draw().paragraphs,v.paragraphs,'이전 → 다음 후 대사가 달라짐');
    }
    if(mode>=2){
      assert.ok(text(v.root).includes((en?'Case #':'실습 의뢰서 #')+seed));
      assert.ok(v.paragraphs.includes(site),'포닥 의뢰 정보 불일치');
      assert.equal(v.prev,undefined);
    }
    const last=index===path.length-1;
    assert.ok(text(v.next).includes(last?(en?'Start session':'실습 시작'):(en?'Next':'다음')));
    v.next.props.onClick();
    assert.equal(done,Number(last),'실습 시작 시점 또는 호출 횟수 오류');
  }
}
for(const en of [false,true]) for(const mode of [0,1,3]){
  test((en?'EN':'KO')+' · '+({0:'석사',1:'박사과정',3:'포닥'})[mode],()=>{
    for(const seed of mode===0?[41]:[41,42]) run(mode,en,seed);
  });
}
// Negative controls: break only the in-memory copy, then demand a specific failure.
function control(label, from, to, mode, en, failure){
  test('오류 검출 확인 · '+label,()=>{
    const broken=component.replace(from,to);
    assert.notEqual(broken,component,'오류 주입 대상 변경');
    assert.throws(()=>run(mode,en,41,broken),failure);
  });
}
control('박사에 석사 대사 배정','Kh(t,o,seed)','Kh(0,o,seed)',1,false,/난이도별 장면 순서/);
control('박사 마지막 대사 유실',preserved[0],'',1,false,/P03 유지 실패/);
control('영어판 한국어 혼입',master[1],master[0],0,true,/영어 화면에 한국어가 섞임/);
