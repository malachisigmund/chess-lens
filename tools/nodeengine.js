process.on("unhandledRejection",e=>{ if(!(e&&e.name==="ExitStatus"||String(e)==="[object Object]")) console.error("UR",e); });
// Node wrapper around stockfish lite-single for offline pack building/tests
const sf = require('stockfish');
function createEngine(){
  let handler = null;
  const eng = sf('lite-single', (line)=>{ if(handler) handler(line); });
  if(!global.__keep) global.__keep=setInterval(()=>{},1e6);
  const send = c => eng.processCommand(c);
  function wait(pred){ return new Promise(res=>{ handler = l=>{ if(pred(l)){ handler=null; res(l);} }; }); }
  async function init(){ const p=wait(l=>l==='uciok'); send('uci'); await p; send('setoption name Hash value 64'); const q=wait(l=>l==='readyok'); send('isready'); await q; }
  // returns {lines:[{multipv,depth,cp,mate,pv:[]}], bestmove}
  function analyse(fen, {depth=12, multipv=1, nodes=null}={}){
    return new Promise(res=>{
      const lines={};
      handler = l=>{
        if(l.startsWith('info') && l.includes(' pv ')){
          const d=+(/ depth (\d+)/.exec(l)||[])[1]; const mp=+((/ multipv (\d+)/.exec(l)||[0,1])[1]);
          const sc=/ score (cp|mate) (-?\d+)/.exec(l); const pv=l.split(' pv ')[1].trim().split(' ');
          if(sc && !l.includes('lowerbound') && !l.includes('upperbound')) lines[mp]={multipv:mp,depth:d,cp:sc[1]==='cp'?+sc[2]:null,mate:sc[1]==='mate'?+sc[2]:null,pv};
        } else if(l.startsWith('bestmove')){ handler=null; res({lines:Object.values(lines).sort((a,b)=>a.multipv-b.multipv), bestmove:l.split(' ')[1]}); }
      };
      send('setoption name MultiPV value '+multipv);
      send('position fen '+fen);
      send(nodes? 'go nodes '+nodes : 'go depth '+depth);
    });
  }
  return {init, analyse, send};
}
module.exports = {createEngine};
