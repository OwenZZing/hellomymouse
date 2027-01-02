// Local guide and runner. No installs, external credentials or live site requests.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
const root=fileURLToPath(new URL('.',import.meta.url));
const [group='help',...paths]=process.argv.slice(2);
const py=process.env.PYTHON || (process.platform==='win32'?'python':'python3');
const npm=process.platform==='win32'?'npm.cmd':'npm';
const pub='frontend/public/';
const engines=['webkit','chromium'];
const nodeChecks=readdirSync(join(root,'frontend/tests')).filter(f=>/^stereotaxic-.*\.test\.mjs$/.test(f)).sort().map(f=>'frontend/tests/'+f);
const browsers=(script,...args)=>engines.map(b=>[py,'frontend/tests/'+script,...args,'--engine',b,...(b==='chromium'&&process.env.CHROMIUM_BIN?['--executable',process.env.CHROMIUM_BIN]:[])]);
const groups={
  quick:[[process.execPath,'--test',...nodeChecks]],
  trainer:[...browsers('check_tablet.py',pub+'surgery-trainer')],
  confocal:browsers('check_confocal.py'),
  web:[[npm,'--prefix','frontend','run','test:handbook'],[npm,'--prefix','frontend','run','build']],
  api:[[py,'-m','pytest','-q','backend/tests']]
};
groups.trainer.unshift(...groups.quick);
groups.all=[...groups.trainer,...groups.confocal,...groups.web,...groups.api];
function run(args,read=false){
  const child=spawnSync(args[0],args.slice(1),{cwd:root,stdio:read?'pipe':'inherit',encoding:'utf8',shell:process.platform==='win32'&&args[0]===npm});
  if(child.error)throw child.error;
  if(child.status!==0){if(read)console.error(child.stderr);process.exit(child.status||1)}
  return read?child.stdout.split('\0').filter(Boolean):[];
}
function plan(files){
  const result=new Set();
  for(const file of files){
    const f=file.replaceAll('\\','/').replace(/^\.\//,'');
    if(/^frontend\/(public\/surgery-trainer\/|tests\/(stereotaxic-|check_tablet))/.test(f))result.add('trainer');
    else if(/^frontend\/(public\/confocal-lab\/|tests\/check_confocal)/.test(f))result.add('confocal');
    else if(f.startsWith('frontend/'))['web','trainer','confocal'].forEach(x=>result.add(x));
    else if(f.startsWith('backend/'))result.add('api');
    else if(!f.endsWith('.md')){console.log('Review shared or desktop impact separately.');return 'all'}
  }
  return [...result].join(' ')||'No app checks inferred. Review the diff.';
}
if(group==='changed'){
  const files=paths.length?paths:[...run(['git','diff','HEAD','--name-only','-z'],true),...run(['git','ls-files','--others','--exclude-standard','-z'],true)];
  console.log(plan(files));
}else if(group==='help'){
  console.log('node project-check.mjs <quick|trainer|confocal|web|api|all|changed [paths...]>');
  for(const dir of ['surgery-trainer','confocal-lab']){
    const html=readFileSync(join(root,pub,dir,'index.html'),'utf8');
    const js=[...html.matchAll(/<script[^>]*src="\.\/([\w.-]+\.js)/g)].map(m=>m[1]);
    if(!js.length||!js.every(f=>existsSync(join(root,pub,dir,f))))throw Error('Check entry files for '+dir);
    if(dir==='surgery-trainer'){
      const boot=js.find(f=>f.startsWith('notice-'));
      const entry=boot&&readFileSync(join(root,pub,dir,boot),'utf8').match(/import\(\s*["']\.\/(lab-[\w.-]+\.js)["']/)?.[1];
      if(!entry||!existsSync(join(root,pub,dir,entry)))throw Error('Check trainer entry');
      js.push(entry);
    }
    console.log(dir,js.join(' → '));
  }
  for(const [name,cmds] of Object.entries(groups))if(name!=='all')console.log(name,cmds.map(c=>c.join(' ')).join('\n  '));
}else{
  if(!Object.hasOwn(groups,group)||paths.length){console.error('Unknown group or extra argument. Run without arguments for help.');process.exit(2)}
  if(!nodeChecks.length)throw Error('Missing trainer tests');
  for(const args of groups[group])run(args);
}
