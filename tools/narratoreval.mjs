// Does the coach say things that are true? The same 20 real mistakes, asked about the same way, with the old prompt
// (annotated engine lines and "walk through the line saying what each move is for") and the new one (verified
// points only, reply check). Each reply is scored automatically:
//   invented: moves or squares that appear nowhere in what the model was given
//   owner:    "your knight on f3" where the board has no knight of the player's on f3
//   grounded: the reply names the key verified point's main move (new prompt) / the better move (old prompt)
// The 'frame' variant asks only for the opening words (frame mode) and counts openers with chess in them.
// Needs node-llama-cpp (npm i node-llama-cpp) and a GGUF model file. The old prompt is read from git (src/coach.js at
// OLD_REV, default c19fd7c, before the reasoner). Cases: tools/reasoncases.json (real mistakes, engine lines stored).
// Usage: node tools/narratoreval.mjs model.gguf [n] [which=old,new,frame]
import { getLlama, LlamaChatSession } from 'node-llama-cpp';
import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
import { execSync } from 'child_process';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), S0 = ROOT + '/src/';
for (const f of ['chess.global.js', 'core.js', 'core2.js', 'core3.js', 'coaches.js', 'explain.js', 'reason.js', 'principles.js'].concat(fs.existsSync(S0 + 'minds.js') ? ['minds.js'] : [])) require(S0 + f);
const C = globalThis.Core;
const grab = (src, name) => { const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } } };
const mk = (file) => { const src = fs.readFileSync(file, 'utf8'); const ap = (src.match(/^const aboutPlayer = .*$/m) || ['const aboutPlayer = x => x;'])[0]; const body = ap + '\n' + ['coachSystem', 'briefText', 'replyPlan'].map(n => grab(src, n)).join('\n') + '\nreturn { coachSystem, briefText, replyPlan };'; return new Function('C', 'coachState', 'ensureReport', body)(C, () => ({ chat: [] }), () => null); };
const oldFile = '/tmp/coach_old.js'; fs.writeFileSync(oldFile, execSync('git show ' + (process.env.OLD_REV || 'c19fd7c') + ':src/coach.js', { cwd: ROOT }));
const OLD = mk(oldFile), NEW = mk(S0 + 'coach.js');
// the reply check, as in coach.js
const SAN_RE = /\b(?:O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|[a-h]x[a-h][1-8](?:=[QRBN])?)[+#]?/g, SQ_RE = /\b[a-h][1-8]\b/g;
const PIECE_OF = { king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' };
function score(text, pool, fen, me) {
  const norm = x => x.replace(/[+#]$/, '');
  const okM = new Set((pool.match(SAN_RE) || []).map(norm)), okS = new Set(pool.match(SQ_RE) || []);
  const inv = [];
  for (const m of (text.match(SAN_RE) || [])) if (!okM.has(norm(m))) inv.push(m);
  for (const q of (text.replace(SAN_RE, ' ').match(SQ_RE) || [])) if (!okS.has(q)) inv.push(q);
  const own = [], ch = C.load(fen), low = pool.toLowerCase();
  for (const mm of text.matchAll(/\b(your|their)\s+(king|queen|rook|bishop|knight|pawn)\s+on\s+([a-h][1-8])\b/gi)) {
    if (low.includes(mm[0].toLowerCase())) continue;
    const q = ch.get(mm[3]), owner = mm[1].toLowerCase() === 'your' ? me : (me === 'w' ? 'b' : 'w');
    if (!q || q.type !== PIECE_OF[mm[2].toLowerCase()] || q.color !== owner) own.push(mm[0]);
  }
  return { inv, own };
}
const cases = JSON.parse(fs.readFileSync(ROOT + '/tools/reasoncases.json'));
const coach = C.COACHES.magician, P = C.PERSONALITIES.find(p => p.id === 'magician');
const QUESTION = 'Why was my move bad? What should I have seen?';
function prompts(c) {
  const fen = c.fen, A = c.mine, B = c.better, a = A.uci, b = B.uci, me = fen.split(' ')[1];
  const head = 'The moment: they played ' + c.played + '; better was ' + c.best + '.';
  // old: the annotated lines and the motif tags the app used to send, with the old plan
  const ch = C.load(fen); C.tryMove(ch, a);
  const allowed = C.detectMotifs(ch.fen(), A.pv[0], A.pv.slice(1), { mate: null, wpBest: 50, wpSecond: 50, prevMove: { to: a.slice(2, 4) } }).map(t => t.tag);
  const Bo = { facts: [head + (allowed.length ? ' It allowed: ' + allowed.join(', ') + '.' : '') + ' After ' + c.played + ', annotated: ' + C.annotateLine(fen, [a].concat(A.pv), 6) + '. The better line, annotated: ' + C.annotateLine(fen, [b].concat(B.pv), 6) + '.'], directions: [], plan: OLD.replyPlan('review', null), intent: 'review' };
  // new: verified points, the habit, the new plan
  const cmp = C.compareMoves(fen, A, B); const card = C.lessonCard(cmp, C.lensFor(P, coach), null);
  const Bn = { facts: [head], habit: card.habit, claims: C.rankClaims ? C.rankClaims(C.voiced(cmp.u), 'magician') : C.voiced(cmp.u), directions: [], plan: NEW.replyPlan('review', null), intent: 'review' };
  const key = cmp.u && cmp.u.claims.find(x => x.id === cmp.u.key);
  return {
    fen, me, key: key ? (key.say.match(SAN_RE) || [])[0] : c.best,
    old: { sys: OLD.coachSystem(coach, P), user: '[The player]\n' + QUESTION + '\n\n' + OLD.briefText(Bo) + '\n\nNow reply to the player as ' + coach.name + '.', temp: 0.7 },
    frame: { sys: NEW.coachSystem(coach, P), user: '[The player]\n' + QUESTION + '\n\n[Private] The app will add the checked chess explanation right after your words. Write only one or two short sentences, in your own voice as ' + coach.name + ', that react to what the player said and lead into it. Do not mention any move, square, piece, number or chess reason.', temp: 0.3, max: 70 },
    new: { sys: NEW.coachSystem(coach, P), user: '[The player]\n' + QUESTION + '\n\n' + NEW.briefText(Bn) + '\n\nNow reply to the player as ' + coach.name + '.', temp: 0.3 }
  };
}
const [modelPath, nArg, whichArg] = process.argv.slice(2);
const N = +(nArg || 20), which = (whichArg || 'old,new').split(',');
const pick = cases.map((c, i) => i).slice(0, N);
const llama = await getLlama({ gpu: false });
const model = await llama.loadModel({ modelPath });
const ctx = await model.createContext({ contextSize: 4096, threads: 2 });
const res = { model: modelPath, rows: [] };
for (const i of pick) {
  const p = prompts(cases[i]);
  for (const w of which) {
    const seq = ctx.getSequence();
    const s = new LlamaChatSession({ contextSequence: seq, systemPrompt: p[w].sys });
    const t0 = Date.now();
    let out = '';
    try { out = await s.prompt(p[w].user + (/qwen3/i.test(modelPath) ? ' /no_think' : ''), { maxTokens: p[w].max || 220, temperature: p[w].temp }); } catch (e) { out = 'ERR ' + e.message; }
    out = out.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    seq.dispose();
    const sc = w === 'frame' ? { inv: (out.match(SAN_RE) || []).concat(out.replace(SAN_RE, ' ').match(SQ_RE) || []).concat(/\b(?:knight|bishop|rook|queen|pawn|check|mate|file|diagonal|Analyst|VERIFIED|Facts)\b/i.test(out) ? ['chess word'] : []), own: [] } : score(out, p[w].sys + '\n' + p[w].user, p.fen, p.me);
    res.rows.push({ i, w, s: Math.round((Date.now() - t0) / 1000), inv: sc.inv, own: sc.own, grounded: p.key ? out.includes(p.key) : null, tokens: Math.round((p[w].sys.length + p[w].user.length) / 3.2), out });
    console.error(i, w, 'invented', sc.inv.length, 'owner', sc.own.length, (Date.now() - t0) / 1000 + 's');
  }
}
const sum = w => { const r = res.rows.filter(x => x.w === w); return { n: r.length, withInvented: r.filter(x => x.inv.length).length, invented: r.reduce((a, x) => a + x.inv.length, 0), ownerErrors: r.reduce((a, x) => a + x.own.length, 0), grounded: r.filter(x => x.grounded).length, promptTokens: Math.round(r.reduce((a, x) => a + x.tokens, 0) / Math.max(1, r.length)) }; };
res.summary = Object.fromEntries(which.map(w => [w, sum(w)]));
fs.writeFileSync('narratoreval-' + path.basename(modelPath).replace(/\W+/g, '_') + '.json', JSON.stringify(res, null, 1));
console.log(JSON.stringify(res.summary));
