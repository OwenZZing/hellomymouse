// Local six-month index of reachable commits. Print categories only, no author,
// messages, individual file names, diffs, remote data or application records.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('.', import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',maxBuffer:32*1024*1024});
if(git('rev-parse','--is-shallow-repository').trim()==='true')
  console.error('Shallow clone. Only locally available commits will be listed.');
const patterns=[
  [/^frontend\/public\/surgery-trainer\/|stereotaxic-|check_tablet/,'trainer'],
  [/confocal/,'confocal'], [/^frontend\//,'web'], [/^backend\//,'server'],
  [/^\.github\/workflows\//,'CI'],
  [/(?:-test\.cjs|^test\.cjs|\.test\.)/,'tests'], [/\.md$/i,'docs']
];
const raw=git('log','--first-parent','--since=6 months ago','--no-renames',
  '--diff-merges=first-parent','--format=%x00%H %cs','--name-only','HEAD');
console.log('| Date | Commit | Areas |\n|---|---|---|');
let count=0;
for(const row of raw.split('\0').slice(1)){
  const [header,...files]=row.trim().split('\n');
  const [sha,date]=header.split(' ');
  if(!/^[a-f0-9]{40,64}$/.test(sha)||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Unexpected history header');
  const areas=new Set(files.filter(Boolean).map(f=>patterns.find(([re])=>re.test(f))?.[1]||'other'));
  console.log('| '+date+' | '+sha.slice(0,12)+' | '+[...areas].sort().join(', ')+' |');
  count++;
}
console.log('\n'+count+' first-parent commits in the local six-month window.');
