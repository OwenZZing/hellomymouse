// node frontend/tests/stereotaxic-style.test.mjs [frontend/public/surgery-trainer]
// 시작 페이지에 연결된 테마 선언만 검사한다. 실제 렌더링은 브라우저에서 확인한다.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'

const dir = process.argv[2] ?? 'frontend/public/surgery-trainer'
const read = name => readFileSync(join(dir, name), 'utf8')
const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '')
const theme = html.match(/<link\b[^>]*\sid\s*=\s*["']hmm-theme["'][^>]*>/i)?.[0]
assert.ok(theme && /\srel\s*=\s*["']stylesheet["']/i.test(theme), '테마 스타일시트 연결 누락')
assert.doesNotMatch(theme, /\sdisabled\b|\smedia\s*=\s*["'](?!all["']|screen["'])/i, '테마 적용 범위 확인 필요')
const file = theme.match(/\shref\s*=\s*["'](?:\.\/)?([\w.-]+\.css)(?:\?[^"']*)?["']/i)?.[1]
assert.ok(file, '테마 CSS 경로 확인 필요')

// 이 테마의 전역 및 단일 min-width 미디어 규칙만 허용한다.
const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/@media\s*([^{]+)\{((?:[^{}]|\{[^{}]*\})*)\}/gi, (_, condition, rules) => {
    const width = condition.trim().match(/^\(\s*min-width\s*:\s*(\d+)px\s*\)$/i)
    return width && Number(width[1]) <= 768 ? rules : ''
  })
function px(selector, property) {
  let value
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(',').some(s => s.trim().replace(/\s+/g, ' ') === selector)) continue
    for (const declaration of body.split(';')) {
      const [key, raw] = declaration.split(':')
      if (key.trim() === property) value = raw?.trim()
    }
  }
  assert.match(value ?? '', /^\d+(?:\.\d+)?px(?:\s*!important)?$/i, file + ' · ' + selector + ' · ' + property)
  return parseFloat(value)
}

test('박사후연구원 대화 글자 크기 18px', () => {
  assert.equal(px('html .case-chat .case-bubble', 'font-size'), 18)
})
test('건너뛰기 버튼 최소 높이 44px 이상', () => {
  const height = px('html .story-heading .story-exit', 'min-height')
  assert.ok(height >= 44, '현재 최소 높이 ' + height + 'px')
})
