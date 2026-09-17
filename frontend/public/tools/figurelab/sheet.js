(function(root){
  'use strict';
  const maxRows=5000,maxCols=100;
  function columnName(index){let s='';for(let n=index+1;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;}
  function parts(header,index){const a=header.split('|');return {group:a[0].trim()||`Group ${index}`,subject:a.slice(1).join('|').trim()||header.trim()||`Subject ${index}`};}
  function groups(d,mode){
    if(mode==='column')return d.headers.map((h,c)=>({name:h.trim()||`Group ${c+1}`,columns:[c]}));
    const result=[],map=new Map();
    d.headers.slice(1).forEach((h,i)=>{const c=i+1,p=parts(h,c);if(!map.has(p.group)){const group={name:p.group,columns:[]};map.set(p.group,group);result.push(group);}map.get(p.group).columns.push(c);});
    return result;
  }
  function clone(d){return {...d,headers:d.headers.slice(),rows:d.rows.map(r=>r.slice())};}
  function bounds(anchor,end,d){
    const row=r=>Math.max(0,Math.min(d.rows.length-1,r)),col=c=>Math.max(0,Math.min(d.headers.length-1,c));
    return {r0:row(Math.min(anchor.r,end.r)),r1:row(Math.max(anchor.r,end.r)),c0:col(Math.min(anchor.c,end.c)),c1:col(Math.max(anchor.c,end.c))};
  }
  function validName(name){const s=String(name).trim();if(!s||s.includes('|')||s.length>70)throw new Error('이름은 | 없이 1–70자로 입력하세요.');return s;}
  function uniqueGroup(d,mode){const names=new Set(groups(d,mode).map(g=>g.name));let i=0;while(names.has(`Group ${columnName(i)}`))i++;return `Group ${columnName(i)}`;}
  function create(mode,count,replicates,rowCount,settings){
    if(!['column','xy','grouped'].includes(mode)||![count,replicates,rowCount].every(Number.isInteger)||count<1||replicates<1||rowCount<1||rowCount>maxRows)throw new Error('그룹 수, 반복 수, 행 수를 올바른 정수로 입력하세요.');
    const width=mode!=='column'?1+count*replicates:count;if(width>maxCols)throw new Error('최대 100열까지 만들 수 있습니다.');
    const headers=mode==='column'?[]:[mode==='grouped'?'시간 / 조건':'Time'];
    for(let g=0;g<count;g++)if(mode==='column')headers.push(`Group ${columnName(g)}`);else for(let s=1;s<=replicates;s++)headers.push(`Group ${columnName(g)} | ${s}`);
    return {headers,rows:Array.from({length:rowCount},()=>headers.map(()=>'')),settings};
  }
  function addGroup(d,mode,name,replicates=1){
    name=validName(name);if(groups(d,mode).some(g=>g.name===name))throw new Error('이미 있는 그룹 이름입니다.');
    const count=mode==='column'?1:replicates;if(!Number.isInteger(count)||count<1||d.headers.length+count>maxCols)throw new Error('하위 열 수를 확인하세요. 전체 최대 100열입니다.');
    const out=clone(d);for(let i=1;i<=count;i++)out.headers.push(mode==='column'?name:`${name} | ${i}`);
    out.rows.forEach(r=>{for(let i=0;i<count;i++)r.push('');});return out;
  }
  function addReplicate(d,column){
    if(column<1)throw new Error('개체를 추가할 그룹의 측정값 셀을 먼저 선택하세요.');
    if(d.headers.length>=maxCols)throw new Error('최대 100열까지 지원합니다.');
    const group=parts(d.headers[column],column).group,columns=groups(d,'xy').find(g=>g.name===group).columns;
    const ids=new Set(columns.map(c=>parts(d.headers[c],c).subject));let id=1;while(ids.has(String(id)))id++;
    const at=columns[columns.length-1]+1,out=clone(d);out.headers.splice(at,0,`${group} | ${id}`);out.rows.forEach(r=>r.splice(at,0,''));return {data:out,column:at};
  }
  function renameGroup(d,mode,column,newName){
    newName=validName(newName);const list=groups(d,mode),old=list.find(g=>g.columns.includes(column));
    if(!old)throw new Error('그룹을 선택하세요.');
    if(list.some(g=>g!==old&&g.name===newName))throw new Error('다른 그룹과 같은 이름으로 바꿀 수 없습니다.');
    const out=clone(d);old.columns.forEach(c=>{out.headers[c]=mode==='column'?newName:`${newName} | ${parts(d.headers[c],c).subject}`;});return {data:out,oldName:old.name,newName};
  }
  function renameSubject(d,column,name){
    name=validName(name);const p=parts(d.headers[column],column);
    if(d.headers.some((h,c)=>c>0&&c!==column&&parts(h,c).group===p.group&&parts(h,c).subject===name))throw new Error('같은 그룹 안에서 개체 ID는 중복될 수 없습니다.');
    const out=clone(d);out.headers[column]=`${p.group} | ${name}`;return out;
  }
  function paste(d,mode,range,matrix){
    if(!matrix.length)return {data:d,range};
    let width=0;for(const row of matrix)width=Math.max(width,row.length);
    const fill=matrix.length===1&&width===1,height=fill?range.r1-range.r0+1:matrix.length;
    if(fill)width=range.c1-range.c0+1;
    if(range.r0+height>maxRows||range.c0+width>maxCols)throw new Error('붙여넣기 범위는 최대 5,000행 × 100열입니다.');
    const out=clone(d);
    while(out.headers.length<range.c0+width){const name=uniqueGroup(out,mode);out.headers.push(mode!=='column'?`${name} | 1`:name);out.rows.forEach(r=>r.push(''));}
    while(out.rows.length<range.r0+height)out.rows.push(out.headers.map(()=>''));
    for(let r=0;r<height;r++)for(let c=0;c<width;c++)out.rows[range.r0+r][range.c0+c]=fill?matrix[0][0]:(matrix[r][c]??'');
    return {data:out,range:{r0:range.r0,c0:range.c0,r1:range.r0+height-1,c1:range.c0+width-1}};
  }
  function clear(d,range){const out=clone(d);for(let r=range.r0;r<=range.r1;r++)for(let c=range.c0;c<=range.c1;c++)out.rows[r][c]='';return out;}
  function copy(d,range){return d.rows.slice(range.r0,range.r1+1).map(r=>r.slice(range.c0,range.c1+1).map(v=>/[\t\r\n"]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v).join('\t')).join('\r\n')+'\r\n';}
  function insertRow(d,after){if(d.rows.length>=maxRows)throw new Error('최대 5,000행입니다.');const out=clone(d);out.rows.splice(after+1,0,d.headers.map(()=>''));return out;}
  function deleteRows(d,range){const out=clone(d);out.rows.splice(range.r0,range.r1-range.r0+1);if(!out.rows.length)out.rows.push(out.headers.map(()=>''));return out;}
  function deleteColumns(d,mode,range){
    if(mode!=='column'&&range.c0===0)throw new Error('시간·조건 열은 삭제할 수 없습니다. 측정값 열만 선택하세요.');
    if(d.headers.length-(range.c1-range.c0+1)<(mode!=='column'?2:1))throw new Error('측정값 열을 하나 이상 남겨야 합니다.');
    const out=clone(d);out.headers.splice(range.c0,range.c1-range.c0+1);out.rows.forEach(r=>r.splice(range.c0,range.c1-range.c0+1));return out;
  }
  const api={columnName,parts,groups,bounds,uniqueGroup,create,addGroup,addReplicate,renameGroup,renameSubject,paste,clear,copy,insertRow,deleteRows,deleteColumns};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;root.FigureSheet=api;
})(typeof globalThis!=='undefined'?globalThis:this);
