// Regression check for the reasoner (src/reason.js) and principle cards (src/principles.js), on real mistakes from
// strong players' games whose explanation was wrong, empty or vague before the reasoner existed. Engine lines are
// stored in reasoncases.json, so this runs without Stockfish: node tools/reasoncheck.js
const S0 = __dirname + '/../src/';
for (const f of ['chess.global.js', 'core.js', 'core2.js', 'core3.js', 'coaches.js', 'explain.js', 'reason.js', 'principles.js', 'minds.js']) require(S0 + f);
const C = globalThis.Core;
const cases = require('./reasoncases.json');
const by = Object.fromEntries(cases.map(c => [c.n, c]));
const U = n => { const c = by[n]; return C.understand(c.fen, c.mine, c.better); };
const has = (u, kind, re) => u.claims.some(c => c.kind === kind && (!re || re.test(c.say)));
const fails = [];
const check = (ok, name, u) => { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (!ok) { fails.push(name); if (u) u.claims.forEach(c => console.log('    ' + c.kind + ': ' + c.say)); } };
let u;
u = U(26); check(has(u, 'mate-available', /Qxf2# is checkmate/), 'a missed mate in one is named', u);
u = U(59); check(has(u, 'mate-available', /forced mate in 2/), 'a missed mate in two is named, with its line', u);
u = U(12); check(!has(u, 'refutation') && !u.claims.some(c => /takes your queen/.test(c.say)), 'a queen trade is not called losing the queen', u);
u = U(0); check(!u.claims.some(c => /did not save it|does not stop it/.test(c.say)), 'a move that captured first is not said to have ignored an equal threat', u);
u = U(5); check(has(u, 'cause', /puts your queen on g2/) && has(u, 'stops', /safe/), 'a queen put en prise: the cause and the safe square', u);
u = U(18); check(has(u, 'cause', /was guarding your pawn on e4/), 'a defender moved away is named, and only because it was tested', u);
u = U(29); check(has(u, 'refutation', /Nd6 attacks your rook on e8 and your rook on c4/), 'a knight fork is named with its two targets', u);
u = U(3); check(has(u, 'refutation', /pinned to the queen/), 'a pin is named, with what stands behind', u);
u = U(1); check(has(u, 'ignored', /already there before your move/) && has(u, 'stops', /adds a defender/), 'an attack that was already there, and how the better move meets it', u);
u = U(21); check(has(u, 'refutation') && u.claims.some(c => /You took a pawn, but in the end you are/.test(c.say)), 'a capture that loses more says what it took and what it cost', u);
u = U('rxa2'); check(has(u, 'ignored', /dxc5/) && has(u, 'meets-threat', /Bb6/) && has(u, 'position', /d7, one step from queening/), 'the "Quiet Move" case: the bishop left attacked, and the runaway pawn', u);
u = U(23); check(u.claims.some(c => c.kind === 'principle' && c.card === 'behind-passed'), 'a principle card fires where it separates the moves (rook behind the passed pawn)', u);
// no claim may mention a move or square that is not on the board or in the lines
let stray = 0;
for (const c of cases) {
  const u2 = C.understand(c.fen, c.mine, c.better); if (!u2) continue;
  const lines = [c.fen, C.lineText(c.fen, [c.mine.uci].concat(c.mine.pv), 20), C.lineText(c.fen, [c.better.uci].concat(c.better.pv), 20)].join(' ');
  for (const cl of u2.claims) for (const m of (cl.say.match(/\b(?:O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|[a-h]x[a-h][1-8])[+#]?/g) || [])) {
    const ok = lines.includes(m.replace(/[+#]$/, '')) || (() => { const ch = C.load(c.fen); return ch.moves().includes(m); })();
    if (!ok && !/threatens|would|prepares|possible/.test(cl.say)) { stray++; console.log('    stray ' + m + ' in: ' + cl.say); }
  }
}
check(!stray, 'every move a claim names is on the board or in the lines');
// principles: each card has a source and words to teach it
check(C.PRINCIPLES.every(p => p.src && p.src.title && p.teach && p.teach.pattern && p.teach.line), 'every principle card has a source and both ways of teaching it');
check(C.PRINCIPLES.filter(p => p.src.quote).every(p => p.src.title.includes('1921') || p.src.title.includes('1915')), 'quoted principles come from the public-domain classics');
// minds: every patron has questions, and they rank a claim it cares about above one it does not
check(C.PERSONALITIES.every(p => C.mindOf(p.id)), 'every patron has a way of thinking');
const t = { kind: 'threat', about: 'better', say: 'x' }, pr = { kind: 'meets-threat', about: 'better', say: 'y' };
check(C.rankClaims([pr, t], 'magician')[0] === t && C.rankClaims([t, pr], 'mastermind')[0] === pr, 'an attacking patron leads with the threat, a prophylactic one with the defence');
console.log('FAILED:', fails.join(', ') || 'none');
process.exit(fails.length ? 1 : 0);
