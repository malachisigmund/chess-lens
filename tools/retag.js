// Re-tag pack positions with the final detectors; drop weak/duplicate items.
require('../src/chess.global.js'); require('../src/core.js'); require('../src/core2.js');
const C=globalThis.Core; const fs=require('fs');
const all=[].concat(...process.argv.slice(2,-1).map(f=>JSON.parse(fs.readFileSync(f,'utf8'))));
const seen=new Set(); const out=[];
for(const p of all){
  const key=p.fen.split(' ').slice(0,4).join(' '); if(seen.has(key)) continue; seen.add(key);
  const l1={cp:p.cp, mate:p.mate}; const w1=C.lineWP(l1);
  const a=p.alts&&p.alts[0]; const w2=a?C.lineWP(a):null;
  let tags=C.detectMotifs(p.fen,p.pv[0],p.pv.slice(1),{mate:p.mate,wpBest:w1,wpSecond:w2});
  let themes=tags.map(t=>t.tag);
  if(p.kind==='defense'&&!themes.includes('Defense')) themes.unshift('Defense');
  if(p.kind==='squeeze') themes=['Squeeze'];
  if(p.kind==='technique') themes=['Endgame technique'].concat(themes.filter(t=>t!=='Quiet Move'&&t!=='Material Win'));
  if(p.kind==='technique' && p.mate!=null && p.mate>0 && p.mate<=2) continue; // too easy
  if(p.kind==='tactic' && w2!=null && w1-w2<12) continue;
  out.push(Object.assign({},p,{themes,details:tags.map(t=>t.detail).slice(0,3),id:'m'+out.length}));
}
fs.writeFileSync(process.argv[process.argv.length-1], JSON.stringify(out));
const k={}; out.forEach(p=>k[p.kind]=(k[p.kind]||0)+1);
const t={}; out.forEach(p=>p.themes.forEach(x=>t[x]=(t[x]||0)+1));
console.log(out.length, JSON.stringify(k)); console.log(Object.entries(t).sort((a,b)=>b[1]-a[1]).map(([a,b])=>a+':'+b).join(', '));
