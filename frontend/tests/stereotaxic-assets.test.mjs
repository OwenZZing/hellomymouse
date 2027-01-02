import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const root = resolve(process.argv[2] || 'frontend/public/surgery-trainer');
const read = file => readFileSync(resolve(root,file), 'utf8');
test('Load matched artwork as images on demand, without eager JS payloads', () => {
  const [,notice] = read('index.html').match(/src="\.\/(notice-[\w.-]+\.js)"/);
  const [,entry] = read(notice).match(/import\("\.\/(lab-[\w.-]+\.js)"\)/);
  const code = read(entry);
  assert.doesNotMatch(code.slice(0,1500), /from\s*"\.\/(?:dr-kim|crown|poster|portrait)-/);
  const files = [...code.matchAll(/new URL\("\.\/([\w-]+)-([0-9a-f]{12})\.png",import\.meta\.url\)/g)];
  assert.deepEqual(files.map(m => m[1]).sort(), ['crown','dr-kim','dr-kim-welcome','portrait','poster']);
  for (const [,name,expected] of files) {
    const bytes = readFileSync(resolve(root,name+'-'+expected+'.png'));
    assert.equal(bytes.readUInt32BE(0),0x89504e47);
    assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0,12),expected);
  }
});
