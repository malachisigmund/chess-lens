const fs=require('fs'); const all=[].concat(...process.argv.slice(2,-1).map(f=>JSON.parse(fs.readFileSync(f))));
const out={};
for(const star of [...new Set(all.map(x=>x.star))]){
  const L=all.filter(x=>x.star===star&&!x.meta), M=all.filter(x=>x.star===star&&x.meta);
  const games=M.reduce((a,x)=>a+x.games,0), moves=M.reduce((a,x)=>a+x.moves,0), n=L.length, sh=f=>n?+(L.filter(f).length/n).toFixed(3):null;
  out[star]={games, moves, n, perGame:+(n/games).toFixed(3), sound:sh(x=>x.loss<2), playable:sh(x=>x.loss>=2&&x.loss<6), speculative:sh(x=>x.loss>=6&&x.loss<15), unsound:sh(x=>x.loss>=15), top:sh(x=>x.top), crack:sh(x=>x.crack),
    crackWhenUnsound:(()=>{const u=L.filter(x=>x.loss>=6);return u.length?+(u.filter(x=>x.crack).length/u.length).toFixed(3):null})(), nSpec:L.filter(x=>x.loss>=6).length,
    score:n?+(L.reduce((a,x)=>a+x.score,0)/n).toFixed(3):null, scoreSpec:(()=>{const u=L.filter(x=>x.loss>=6);return u.length?+(u.reduce((a,x)=>a+x.score,0)/u.length).toFixed(3):null})(), avgGiven:n?+(L.reduce((a,x)=>a+x.given,0)/n).toFixed(2):null };
}
const lay=process.argv[process.argv.length-1]; if(lay!=='-'){ const J=JSON.parse(fs.readFileSync(lay)); J.sacRef=out; fs.writeFileSync(lay, JSON.stringify(J)); }
for(const [k,v] of Object.entries(out)) console.log(k.padEnd(9), JSON.stringify(v));
