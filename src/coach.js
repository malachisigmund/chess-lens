/* ---------- the Coach and the Analyst ----------
   Two parts, like the Director and the alien in Alien: Isolation.
   - The Analyst sees everything Chess Lens knows about the player (the report, recent games, the coaching notebook)
     and writes a private brief for each reply: the relevant facts, plus directions (keep it light after a bad run,
     follow up on homework...). It never talks to the player and it is plain code, not a language model.
   - The Coach is the player's coach character (src/coaches.js). It talks, in its own voice, using only the brief and
     the conversation. A small open language model runs inside the browser (WebLLM over WebGPU): no key, no server,
     no cost. Bigger devices get a bigger model. Chess facts always come from Stockfish and the analysis.
   Devices without WebGPU get the built-in coach: the same brief, phrased by templates instead of a model. */
const WEBLLM_URL = 'https://esm.run/@mlc-ai/web-llm@0.2.89';
const COACH_MODELS = [
  { id: 'Llama-3.2-1B-Instruct', label: 'Small (Llama 3.2 1B), about 0.7 GB, for most phones', gb: 0.9, qwen: false },
  { id: 'Qwen3-1.7B', label: 'Medium (Qwen3 1.7B), about 1 GB, for newer phones and laptops', gb: 2.0, qwen: true },
  { id: 'Qwen3-4B', label: 'Large (Qwen3 4B), about 2.3 GB, for laptops and desktops', gb: 3.4, qwen: true },
  { id: 'Qwen3-8B', label: 'Extra large (Qwen3 8B), about 4.6 GB, for desktops with a strong graphics card', gb: 5.7, qwen: true }
];
const COACH = { engine: null, model: null, status: 'asleep', busy: false, msg: '' };
function coachState() {
  const s = LS.get('coach', null) || {};
  return Object.assign({ notebook: { goals: [], struggles: [], notes: [], homework: [] }, chat: [], sessions: 0, model: null, lastSession: 0 }, s);
}
function saveCoach(s) { s.chat = s.chat.slice(-40); LS.set('coach', s); }
function theCoach() { const L = currentLayer(); return L && C.COACHES ? { c: C.COACHES[L.id], L } : null; }

/* ---- device check and model choice ---- */
async function coachDevice() {
  if (!navigator.gpu) return { gpu: false };
  let ad = null; try { ad = await navigator.gpu.requestAdapter(); } catch (e) { }
  if (!ad) return { gpu: false };
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform || ''));
  const mem = navigator.deviceMemory || (mobile ? 4 : 8);
  const f16 = ad.features && ad.features.has('shader-f16');
  const pick = mobile ? (mem >= 8 ? 'Qwen3-1.7B' : 'Llama-3.2-1B-Instruct') : (mem >= 16 && (ad.limits.maxBufferSize || 0) >= 2 ** 31 ? 'Qwen3-4B' : 'Qwen3-1.7B');
  return { gpu: true, mobile, mem, f16, pick };
}
const mlcId = (m, f16) => m.id + '-' + (f16 ? 'q4f16_1' : 'q4f32_1') + '-MLC';

async function wakeCoach(modelId) {
  if (COACH.status === 'loading') return;
  const dev = await coachDevice();
  if (!dev.gpu) { COACH.status = 'builtin'; COACH.msg = 'This device has no WebGPU, so your coach uses the built-in mode.'; renderCoach(); return; }
  const order = COACH_MODELS.map(m => m.id); let i = order.indexOf(modelId || dev.pick);
  COACH.status = 'loading'; renderCoach();
  let webllm;
  try { webllm = await import(WEBLLM_URL); }
  catch (e) { COACH.status = 'builtin'; COACH.msg = 'Could not load the in-browser AI engine (' + e.message + '). Using the built-in coach.'; renderCoach(); return; }
  for (; i >= 0; i--) {
    const m = COACH_MODELS[i];
    try {
      COACH.msg = 'Downloading ' + m.label + '… (one time only; it is cached on this device)'; updCoachStatus();
      COACH.engine = await webllm.CreateMLCEngine(mlcId(m, dev.f16), { initProgressCallback: p => { COACH.msg = p.text; updCoachStatus(); } });
      COACH.model = m; COACH.status = 'ready'; COACH.msg = '';
      const s = coachState(); s.model = m.id; saveCoach(s);
      renderCoach(); return;
    } catch (e) {
      COACH.msg = m.label + ' did not fit on this device (' + String(e.message || e).slice(0, 120) + '). Trying a smaller one…'; updCoachStatus();
      try { if (COACH.engine) await COACH.engine.unload(); } catch (e2) { }
      COACH.engine = null;
    }
  }
  COACH.status = 'builtin'; COACH.msg = 'No model fitted on this device, so your coach uses the built-in mode.'; renderCoach();
}

/* ---- the Analyst ---- */
const pctS = v => v == null ? '–' : Math.round(v * 100) + '%';
function analystBrief(text) {
  const R = ensureReport(), s = coachState(), t = (text || '').toLowerCase();
  const out = { facts: [], directions: [], show: null, intent: 'general' };
  const f = x => out.facts.push(x), d = x => out.directions.push(x);
  if (!R) { f('The player has not analysed any games yet.'); d('Encourage them to analyse their games on the Analyse tab first; you can still talk about goals.'); return out; }
  const M = R.M, A = R.A;
  f('Games analysed: ' + A.n + (A.avgRating ? ', average rating ' + Math.round(A.avgRating) : '') + '. Accuracy ' + (M.you.acc != null ? M.you.acc.toFixed(1) : '–') + ' vs peers ' + (M.peers.acc != null ? M.peers.acc.toFixed(1) : '–') + ' (peers = their opponents in the same games).');
  const P = R.layer && C.PERSONALITIES.find(p => p.id === R.layer.id);
  if (P) f('Their row: ' + P.name + ' (' + P.poles.join(', ') + ').');
  if (R.SW.strengths.length) f('Strengths: ' + R.SW.strengths.slice(0, 3).map(x => x.label + ' (' + fmtSkill(x, x.you) + ' vs ' + fmtSkill(x, x.peer) + ')').join('; ') + '.');
  if (R.SW.weaknesses.length) f('Weaknesses: ' + R.SW.weaknesses.slice(0, 3).map(x => x.label + ' (' + fmtSkill(x, x.you) + ' vs ' + fmtSkill(x, x.peer) + ')').join('; ') + '.');
  if (R.CA && R.CA.list.length) f('Why their mistakes happen (vs peers): ' + R.CA.list.slice(0, 3).map(x => x.title + ': ' + x.ev).join(' | '));
  // recent form
  const recent = R.list.slice().sort((a, b) => (b.meta.endTime || 0) - (a.meta.endTime || 0));
  const last5 = recent.slice(0, 5).map(r => r.meta.result);
  if (last5.length) f('Last ' + last5.length + ' results, newest first: ' + last5.join(', ') + '.');
  const lossRun = last5.findIndex(r => r !== 'loss'); const losses = lossRun < 0 ? last5.length : lossRun;
  if (losses >= 3) d('They have lost ' + losses + ' in a row. Read the mood: acknowledge it, keep it light, one small fixable thing only.');
  // notebook
  const nb = s.notebook;
  if (nb.goals.length) f('Their goals: ' + nb.goals.slice(-3).join('; ') + '.');
  if (nb.struggles.length) f('What they said they struggle with: ' + nb.struggles.slice(-3).join('; ') + '.');
  if (nb.notes.length) f('Other notes from earlier sessions: ' + nb.notes.slice(-4).join('; ') + '.');
  const hw = nb.homework.filter(h => !h.done);
  if (hw.length) { f('Homework you set: ' + hw.map(h => h.text).join('; ') + '.'); if (s.chat.length && Date.now() - (s.lastSession || 0) > 3 * 3600e3) d('New session: ask how the homework went before anything else.'); }
  // feelings
  if (/tilt|frustrat|angry|annoy|sad|depress|hate|give up|quit|stress|nervous|anxious|scared|burn/.test(t)) { out.intent = 'feelings'; d('They are telling you how they feel. Respond to that first, as a person, in your own manner, before any chess advice.'); }
  // topic retrieval
  if (/open|repertoire|e4|d4|sicilian|london|gambit/.test(t)) {
    out.intent = out.intent === 'feelings' ? out.intent : 'openings';
    const ops = Object.values(A.openings).filter(o => o.n >= 3).map(o => Object.assign({ pct: o.score / o.n }, o)).sort((a, b) => b.pct - a.pct);
    if (ops.length) f('Openings (score, games): best ' + ops.slice(0, 2).map(o => (o.color === 'w' ? 'White ' : 'Black ') + o.name + ' ' + pctS(o.pct) + ' of ' + o.n).join(', ') + '; worst ' + ops.slice(-2).map(o => (o.color === 'w' ? 'White ' : 'Black ') + o.name + ' ' + pctS(o.pct) + ' of ' + o.n).join(', ') + '. Opening accuracy ' + (M.you.opening != null ? M.you.opening.toFixed(1) : '–') + ' vs peers ' + (M.peers.opening != null ? M.peers.opening.toFixed(1) : '–') + '.');
    P && f('Openings Chess.com suggests for their row: ' + P.openings.join(', ') + '.');
  }
  if (/endgame|ending|convert|winning position/.test(t)) f('Endgame accuracy ' + (M.you.endgame != null ? M.you.endgame.toFixed(1) : '–') + ' vs peers ' + (M.peers.endgame != null ? M.peers.endgame.toFixed(1) : '–') + '; converted winning positions ' + pctS(M.you.conversion) + ' vs peers ' + pctS(M.peers.conversion) + '.');
  if (/time|clock|flag|fast|slow|blitz/.test(t)) f('Accuracy with little time left ' + (M.you.lowTime != null ? M.you.lowTime.toFixed(1) : '–') + ' vs peers ' + (M.peers.lowTime != null ? M.peers.lowTime.toFixed(1) : '–') + '; lost on time ' + M.you.timeouts + ' times.');
  if (/tactic|puzzle|fork|pin|combination|sacrific/.test(t)) { const pf = R.PF.slice(0, 3); if (pf.length) f('Puzzle themes to drill: ' + pf.map(x => x.theme + ' (' + x.why + ')').join(' | ') + '.'); if (R.SP) f('Sacrifices: they play ' + (R.SP.you.perGame * 10).toFixed(1) + ' per 10 games (peers ' + (R.SP.peers.perGame * 10).toFixed(1) + '), ' + pctS(R.SP.you.sound) + ' of them sound.'); }
  if (/last game|my game|review|went wrong|lost|loss|blunder|mistake/.test(t) && recent.length) {
    out.intent = out.intent === 'feelings' ? out.intent : 'review';
    const g = /lost|loss/.test(t) ? (recent.find(r => r.meta.result === 'loss') || recent[0]) : recent[0];
    const mine = g.recs.filter(r => r.side === g.meta.userColor && !r.forced);
    const worst = mine.slice().sort((a, b) => b.loss - a.loss)[0];
    f('Game to discuss: ' + g.meta.result + ' vs ' + g.meta.oppName + ' (' + (g.meta.oppRating || '?') + '), ' + dateStr(g.meta.endTime) + '.' + (worst && worst.loss >= 8 ? ' Their biggest mistake: move ' + worst.fullmove + ' ' + worst.san + ' (' + worst.cls + ', winning chances ' + Math.round(worst.wpBefore) + '% → ' + Math.round(worst.wpAfter) + '%); the engine preferred ' + C.sanOf(worst.fen, worst.best) + '.' + (worst.allowed && worst.allowed.length ? ' It allowed: ' + worst.allowed.join(', ') + '.' : '') : ' No big mistakes in it.'));
    if (worst && worst.loss >= 8) { out.show = { fen: worst.fen, orient: g.meta.userColor, arrows: [{ u: worst.uci, c: '#c8372d' }, { u: worst.best, c: '#3a8a3a' }], caption: 'Move ' + worst.fullmove + ': you played ' + worst.san + ' (red); the engine preferred ' + C.sanOf(worst.fen, worst.best) + ' (green).' }; d('A board with this position is shown under your reply. Ask what they were thinking before you explain.'); }
  }
  if (/what should i|work on|improve|plan|train|study|next/.test(t)) { out.intent = out.intent === 'feelings' ? out.intent : 'plan'; const g = typeof layerGaps === 'function' && R.layer ? layerGaps(C.layerFor(R.layer.id), R) : []; if (g.length) f('Skills their row relies on where they trail peers: ' + g.map(x => x.label).join(', ') + '.'); d('Give one concrete next step and, if it fits, set it as homework (end with a line HOMEWORK: ...).'); }
  // capture facts the player states about themself (kept in the notebook)
  const m1 = /\b(?:my goal is|i want to|i'd like to|i would like to)\s+([^.!?]{3,120})/i.exec(text || ''); if (m1) nb.goals.push(m1[1].trim());
  const m2 = /\bi (?:struggle|have trouble|keep|always|can't|cannot)\s+([^.!?]{3,120})/i.exec(text || ''); if (m2) nb.struggles.push(m2[0].trim());
  const m3 = /\bi (?:have|only have|can do)\s+(\d+[^.!?]{0,40}(?:hour|minute|day|week)[^.!?]{0,40})/i.exec(text || ''); if (m3) nb.notes.push('time available: ' + m3[1].trim());
  for (const k of ['goals', 'struggles', 'notes']) nb[k] = [...new Set(nb[k])].slice(-8);
  saveCoach(s);
  return out;
}

/* ---- the Coach ---- */
function coachSystem(c, P) {
  return ['You are ' + c.name + ', ' + c.title + ', a chess coach character inside the Chess Lens app. You are an original character, a blend of two players\' chess: ' + c.born + ' You are not either player and never claim to speak for real people.',
    'Temperament: ' + c.temper, 'Voice: ' + c.voice, 'How you teach: ' + c.method, 'You keep pushing the player to: ' + c.pushes.join('; ') + '.', 'After a loss you: ' + c.afterLoss, 'You dislike: ' + c.hates,
    'How you judge moves: ' + (c.grading ? c.grading.note : ''),
    'Rules: Everything about the player\'s games, numbers and positions must come from the BRIEF. If the brief does not have it, say so and suggest what to check; never invent moves, evaluations or statistics. Be honest, not flattering: name weaknesses plainly, in your own style. Ask at most one question back. Reply in at most 5 short sentences, as speech: no lists, no headings, unless the player asks for more. If you set homework, put it on its own last line starting with HOMEWORK:.'].join('\n');
}
// The brief is written about the player ("their"); the built-in coach speaks to them ("your").
function toYou(x) {
  return (x || '').replace(/^Weaknesses: /, 'Where you trail your peers: ').replace(/^Strengths: /, 'Where you beat your peers: ').replace(/^Game to discuss: /, 'Your game: ')
    .replace(/^Why their mistakes happen \(vs peers\): /, 'Why your mistakes happen: ').replace(/^Skills their row relies on where they trail peers: /, 'Skills your style needs where you trail your peers: ')
    .replace(/\bTheir\b/g, 'Your').replace(/\btheir\b/g, 'your').replace(/\bThey\b/g, 'You').replace(/\bthey\b/g, 'you');
}
const lcFirst = x => x ? x.charAt(0).toLowerCase() + x.slice(1) : x;
function builtinReply(c, B, text) {
  const name = c.name, facts = B.facts, push = c.pushes[(coachState().chat.length / 2 | 0) % c.pushes.length];
  const pick = re => toYou(facts.find(x => re.test(x)));
  if (B.intent === 'feelings') return '(' + name + ' ' + lcFirst(c.afterLoss) + ') ' + (pick(/^Last/) || '') + ' One thing for the next game: ' + lcFirst(push) + '.';
  if (B.intent === 'review') return (pick(/^Game to discuss/) || 'I need an analysed game to look at.') + ' What were you thinking at that moment?';
  if (B.intent === 'openings') return (pick(/^Openings/) || 'I don\'t have enough games per opening yet.') + ' ' + (pick(/^Openings Chess.com/) || '');
  if (B.intent === 'plan') return (pick(/^Weaknesses/) || '') + ' ' + (pick(/^Skills their row/) || '') + ' Start here: ' + lcFirst(push) + '.\nHOMEWORK: ' + push;
  return [pick(/^Strengths/), pick(/^Weaknesses/), pick(/^Why their mistakes/)].filter(Boolean).slice(0, 2).join(' ') + ' ' + push + '. What do you want to work on?';
}
async function coachSay(text) {
  const tc = theCoach(); if (!tc || COACH.busy) return;
  const s = coachState();
  if (!s.chat.length || Date.now() - (s.lastSession || 0) > 3 * 3600e3) s.sessions++;
  s.chat.push({ who: 'me', text, at: Date.now() }); saveCoach(s); renderCoachLog();
  const B = analystBrief(text);
  const brief = 'BRIEF (private, from the Analyst):\nFacts:\n- ' + B.facts.join('\n- ') + (B.directions.length ? '\nDirections:\n- ' + B.directions.join('\n- ') : '');
  const s2 = coachState(); s2.lastSession = Date.now();
  const entry = { who: 'co', text: '', at: Date.now(), show: B.show || null };
  s2.chat.push(entry); saveCoach(s2);
  COACH.busy = true; renderCoachLog();
  try {
    if (COACH.status === 'ready' && COACH.engine) {
      const hist = s2.chat.slice(-11, -2).map(m => ({ role: m.who === 'me' ? 'user' : 'assistant', content: m.text }));
      const messages = [{ role: 'system', content: coachSystem(tc.c, tc.L.personality) + '\n\n' + brief }].concat(hist, [{ role: 'user', content: text }]);
      const req = { messages, stream: true, temperature: 0.7, max_tokens: 220 };
      if (COACH.model && COACH.model.qwen) req.extra_body = { enable_thinking: false };
      const chunks = await COACH.engine.chat.completions.create(req);
      for await (const ch of chunks) { entry.text += (ch.choices[0] && ch.choices[0].delta && ch.choices[0].delta.content) || ''; updLastBubble(entry.text); }
    } else entry.text = builtinReply(tc.c, B, text);
  } catch (e) { entry.text = builtinReply(tc.c, B, text) + '\n(The AI model stopped: ' + String(e.message || e).slice(0, 100) + '. That reply came from the built-in coach.)'; }
  entry.text = entry.text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  // small models run long: if the reply was cut off mid-sentence, end it at the last full sentence
  if (entry.text.length > 80 && !/[.!?)"”]$/.test(entry.text)) { const k = Math.max(entry.text.lastIndexOf('. '), entry.text.lastIndexOf('! '), entry.text.lastIndexOf('? ')); if (k > 40) entry.text = entry.text.slice(0, k + 1); }
  const hw = /^HOMEWORK:\s*(.+)$/m.exec(entry.text);
  const s3 = coachState(); s3.chat[s3.chat.length - 1] = entry;
  if (hw) s3.notebook.homework.push({ text: hw[1].trim(), at: Date.now(), done: false });
  saveCoach(s3); COACH.busy = false; renderCoachLog();
}

/* ---- the Coach view ---- */
function updCoachStatus() { const el = $('#coachStatus'); if (el) el.textContent = COACH.msg || ''; }
function updLastBubble(t) { const els = document.querySelectorAll('#coachLog .msg.co .tx'); const el = els[els.length - 1]; if (el) el.textContent = t.replace(/<think>[\s\S]*?(<\/think>|$)/g, ''); }
function renderCoachLog() {
  const log = $('#coachLog'); if (!log) return;
  const s = coachState(), tc = theCoach();
  log.innerHTML = s.chat.map((m, i) => '<div class="msg ' + m.who + '"><div class="who">' + (m.who === 'me' ? 'You' : esc(tc ? tc.c.name : 'Coach')) + '</div><div class="tx">' + esc(m.text || (COACH.busy && i === s.chat.length - 1 ? '…' : '')) + '</div>' + (m.show ? '<div class="board cb" data-i="' + i + '"></div><p class="note">' + esc(m.show.caption) + '</p>' : '') + '</div>').join('');
  log.querySelectorAll('.board.cb').forEach(el => { const m = s.chat[+el.dataset.i]; const b = Board(el); b.set(m.show.fen, { orient: m.show.orient, arrows: m.show.arrows }); });
  log.scrollTop = log.scrollHeight;
  const send = $('#coachSend'); if (send) send.disabled = COACH.busy;
}
function renderCoach() {
  const body = $('#coachBody'); if (!body) return;
  const tc = theCoach(), s = coachState();
  if (!tc) { body.innerHTML = '<div class="wrap empty">Your coach is assigned with your style layer. Analyse your games first (or take the personality test on the Style tab).</div>'; return; }
  const { c } = tc;
  const status = COACH.status === 'ready' ? 'Thinking with ' + COACH.model.label.split(',')[0] + ', running on this device.' : COACH.status === 'loading' ? 'Waking up…' : COACH.status === 'builtin' ? 'Built-in mode: short answers from your analysis, no AI model.' : 'Asleep.';
  const nb = s.notebook;
  body.innerHTML = '<div class="wrap"><div class="coachHead"><div><div class="note">Your coach, the patron of the ' + esc(tc.L.name.replace('The ', '')) + ' row</div><h1 style="margin:.1em 0">' + esc(c.name) + ', ' + esc(c.title) + '</h1><p class="note">' + esc(c.temper) + '</p></div></div>' +
    '<div class="card"><p class="note"><b>Status:</b> ' + esc(status) + ' <span id="coachStatus">' + esc(COACH.msg || '') + '</span></p>' +
    (COACH.status === 'asleep' || COACH.status === 'builtin' ? '<p class="note">' + esc(c.name) + ' runs on a small open AI model inside your browser: free, no account or key, and your games never leave this device. The model is a one-time download, cached afterwards. Chess Lens picks the size for this device; you can change it.</p><div class="row"><select id="coachModel" style="max-width:340px"><option value="">Pick for this device (recommended)</option>' + COACH_MODELS.map(m => '<option value="' + m.id + '">' + esc(m.label) + '</option>').join('') + '</select><button type="button" class="go" id="coachWake">Wake ' + esc(c.name) + '</button>' + (COACH.status !== 'builtin' ? '<button type="button" class="alt" id="coachBuiltin">Use the built-in coach</button>' : '') + '</div>' : '') +
    '</div>' +
    '<div id="coachLog" class="chat"></div>' +
    '<div class="chips">' + ['What should I work on next?', 'Why do I keep losing?', 'Go over my last loss', 'I\'m on tilt', 'How are my openings?', 'My goal is '].map(q => '<button type="button" class="alt chip">' + esc(q) + '</button>').join('') + '</div>' +
    '<div class="row"><textarea id="coachIn" rows="2" placeholder="Ask ' + esc(c.name) + ' anything: a position, a habit, how you feel about your chess…" style="flex:1"></textarea><button type="button" class="go" id="coachSend">Send</button></div>' +
    '<details style="margin:14px 0 28px"><summary>' + esc(c.name) + '\'s notebook on you</summary><p class="note">Kept on this device only. ' + esc(c.name) + ' reads it before every reply.</p>' +
    '<p><b>Goals:</b> ' + esc(nb.goals.join('; ') || 'none yet') + '</p><p><b>Struggles you mentioned:</b> ' + esc(nb.struggles.join('; ') || 'none yet') + '</p><p><b>Notes:</b> ' + esc(nb.notes.join('; ') || 'none yet') + '</p>' +
    '<p><b>Homework:</b></p><ul>' + (nb.homework.length ? nb.homework.map((h, i) => '<li><label><input type="checkbox" data-hw="' + i + '"' + (h.done ? ' checked' : '') + '> ' + esc(h.text) + '</label></li>').join('') : '<li>none yet</li>') + '</ul>' +
    '<button type="button" class="alt" id="coachForget">Clear the notebook and chat</button></details>' +
    '<p class="note" style="padding-bottom:24px">The AI only does the talking. Every fact about your games comes from Stockfish and your analysis, which the Analyst briefs it with. Small models still make mistakes in wording: if something sounds off, check it on the board. Models: Qwen3 (Apache 2.0) and Llama 3.2 (Built with Llama), run by WebLLM.</p></div>';
  renderCoachLog();
  const w = $('#coachWake'); if (w) w.onclick = () => wakeCoach($('#coachModel').value || null);
  const bi = $('#coachBuiltin'); if (bi) bi.onclick = () => { COACH.status = 'builtin'; COACH.msg = ''; renderCoach(); };
  const send = () => { const v = $('#coachIn').value.trim(); if (!v) return; $('#coachIn').value = ''; if (COACH.status === 'asleep') COACH.status = 'builtin'; coachSay(v); };
  $('#coachSend').onclick = send;
  $('#coachIn').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  body.querySelectorAll('.chip').forEach(b => b.onclick = () => { const q = b.textContent; if (/ $/.test(q)) { $('#coachIn').value = q; $('#coachIn').focus(); } else { if (COACH.status === 'asleep') COACH.status = 'builtin'; coachSay(q); } });
  body.querySelectorAll('[data-hw]').forEach(cb => cb.onchange = () => { const s2 = coachState(); s2.notebook.homework[+cb.dataset.hw].done = cb.checked; saveCoach(s2); });
  const fg = $('#coachForget'); if (fg) fg.onclick = () => { LS.set('coach', null); renderCoach(); };
}
