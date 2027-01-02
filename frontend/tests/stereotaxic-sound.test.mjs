// node frontend/tests/stereotaxic-sound.test.mjs frontend/public/surgery-trainer
// v2.32의 실제 음향 코드에 가상 오디오 장치와 타이머를 연결한다.
// 스피커 출력이나 Safari의 실제 재생 권한은 기기에서 별도 확인해야 한다.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const dir = process.argv[2] ?? 'frontend/public/surgery-trainer'
const entry = readFileSync(join(dir, 'index.html'), 'utf8')
const notice = entry.match(/src=["']\.\/(notice-[\w.-]+\.js)["']/)?.[1]
assert.ok(notice, '실제 시작 모듈을 찾을 수 없습니다')
const bundle = readFileSync(join(dir, notice), 'utf8')
const start = bundle.indexOf('v=24e3,H={heave:')
const end = bundle.indexOf('const h=e=>document.getElementById')
assert.ok(start > 0 && end > start, 'v2.32 음향 코드 경계 확인 필요')
const code = 'const ' + bundle.slice(start, end).replace('export function playSteam', 'function playSteam')
const script = new vm.Script(code + '\n;({unlock:Q, wake:he, cue:ge, mute:me, playSteam})')

function setup(program=script) {
  const contexts = [], timers = new Set()
  const audioSession = { type: 'ambient' }
  class Context {
    state = 'suspended'
    currentTime = 0
    sampleRate = 48000
    destination = {}
    resumes = 0
    starts = []
    constructor() { contexts.push(this) }
    async resume() { this.resumes++; this.state = 'running' }
    async suspend() { this.state = 'suspended' }
    async close() { this.state = 'closed' }
    createBuffer(_, length, rate) {
      const data = new Float32Array(length)
      return { duration: length / rate, getChannelData: () => data }
    }
    createGain() {
      return { connect() {}, disconnect() {}, gain: {
        setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {}
      } }
    }
    createBufferSource() {
      const ctx = this
      return {
        connect(target) { this.target = target },
        disconnect() {},
        start(_, offset) { this.offset = offset; ctx.starts.push(this) },
        stop() { this.stopped = true }
      }
    }
  }
  const window = {
    webkitAudioContext: Context,
    setTimeout(fn) { timers.add(fn); return fn },
    clearTimeout(fn) { timers.delete(fn) }
  }
  const api = program.runInNewContext({
    window, document: { hidden: false }, navigator: { userAgent: 'iPhone', audioSession }, atob
  })
  async function tick() {
    const [fn] = timers
    assert.ok(timers.delete(fn), '오디오 시계 검사 예약 누락')
    fn()
    await Promise.resolve()
  }
  return { api, contexts, audioSession, tick }
}

test('접두사가 있는 WebKit API로 시작하고 일시 정지 및 인터럽트에서 복귀', () => {
  const { api, contexts, audioSession } = setup()
  api.unlock(true)
  const [ctx] = contexts
  assert.equal(ctx.resumes, 1)
  assert.equal(audioSession.type, 'playback')
  const [tap] = ctx.starts
  assert.equal(tap.target, ctx.destination)
  assert.ok(tap.buffer.getChannelData(0).some(x => Math.abs(x) > 0.001))
  ctx.state = 'interrupted'
  api.wake({ type: 'touchend' })
  assert.equal(ctx.resumes, 2)
  assert.equal(ctx.state, 'running')
})

test('오디오 시계가 계속 멈추면 다음 터치에서 반복 경보만 원래 타임라인으로 복구', async () => {
  const { api, contexts, tick } = setup()
  api.unlock(true)
  let time = 0
  const stop = api.cue('heave', 1, () => time)
  api.playSteam(true)
  assert.equal(contexts[0].starts.length, 3)
  await tick()
  assert.equal(contexts[0].resumes, 2)
  await tick()
  time = 1.25
  api.wake({ type: 'touchend' })
  assert.equal(contexts[0].state, 'closed')
  const restored = contexts[1].starts.filter(s => s.loop || s.buffer.duration > 0.01)
  assert.equal(restored.length, 1)
  assert.equal(restored[0].loop, true)
  assert.equal(restored[0].offset, time)
  stop()
  assert.equal(restored[0].stopped, true)
})

test('대조군에서 시간이 흐르면 기존 컨텍스트를 유지하고 음소거 후 복귀를 차단', async () => {
  const { api, contexts, tick, audioSession } = setup()
  api.unlock(true)
  const [ctx] = contexts
  ctx.currentTime = 0.5
  await tick()
  api.wake({ type: 'click' })
  assert.equal(contexts.length, 1)
  assert.equal(ctx.resumes, 1)
  api.cue('twitch', 1, () => 0)
  const alert = ctx.starts.at(-1)
  assert.equal(alert.loop, true)
  api.mute()
  assert.ok(alert.stopped)
  assert.equal(audioSession.type, 'ambient')
  ctx.state = 'interrupted'
  api.wake({ type: 'touchend' })
  api.playSteam(false)
  assert.equal(ctx.starts.length, 2)
  assert.equal(ctx.resumes, 1)
  assert.equal(contexts.length, 1)
})

// 가상의 복귀 오류를 메모리에서만 재현하고, 같은 검사에서 검출되는지 검증한다.
test('오류 검출 확인 · interrupted 분기를 제거한 복사본의 복귀 실패', () => {
  const broken = code.replace('||o==="interrupted"', '')
  assert.notEqual(broken, code, '오류를 주입할 분기 변경')
  const check = program => {
    const {api,contexts}=setup(program)
    api.unlock(true)
    const ctx=contexts[0]
    ctx.state='interrupted'
    api.wake({type:'touchend'})
    assert.equal(ctx.state,'running','인터럽트 복귀 실패')
  }
  check(script)
  const bad = new vm.Script(broken + '\n;({unlock:Q, wake:he})')
  assert.throws(()=>check(bad),/인터럽트 복귀 실패/)
})
