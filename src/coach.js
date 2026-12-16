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
// Processor (CPU) mode, for browsers without WebGPU: llama.cpp compiled to WebAssembly (wllama), slower but runs anywhere.
const WLLAMA_URL = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.0.0/esm/index.js';
const WLLAMA_WASM = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.0.0/esm/wasm/wllama.wasm';
const CPU_MODEL = { id: 'cpu-qwen2.5-0.5b', label: 'Tiny (Qwen2.5 0.5B), about 0.4 GB, runs on the processor: slower, but works in any browser', gb: 0.4, cpu: true, repo: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF', file: 'qwen2.5-0.5b-instruct-q4_k_m.gguf' };
const COACH_MODELS = [
  CPU_MODEL,
  { id: 'Llama-3.2-1B-Instruct', label: 'Small (Llama 3.2 1B), about 0.7 GB, for most phones', gb: 0.9, qwen: false },
  { id: 'Qwen3-1.7B', label: 'Medium (Qwen3 1.7B), about 1 GB, for newer phones and laptops', gb: 2.0, qwen: true },
  { id: 'Qwen3-4B', label: 'Large (Qwen3 4B), about 2.3 GB, for laptops and desktops', gb: 3.4, qwen: true },
  { id: 'Qwen3-8B', label: 'Extra large (Qwen3 8B), about 4.6 GB, for desktops with a strong graphics card', gb: 5.7, qwen: true }
];
const COACH = { engine: null, model: null, status: 'asleep', busy: false, msg: '' };
// Frame mode: models garble chess they are handed. Measured with the same weights as the app's builds, on 20 real
// mistakes, every model tested (Qwen2.5 0.5B, Llama 3.2 1B, Qwen3 1.7B and 4B) turned some verified points into
// wrong ones in plain words the reply check cannot see: whose move it was, a winning line called "not a good way to
// end a fight", a "g-file" threat that does not exist. So the model writes only the coach's opening words and the app
// says the checked points itself, word for word. `coachFree` (localStorage) lets a model put the points in its own
// words instead, with the reply check behind it; see README.
const framed = B => COACH.model && !LS.get('coachFree', false) && B.claims && B.claims.length && ['review', 'idea', 'compare', 'walk', 'teach', 'general'].includes(B.intent);
// WebLLM only says "Object has already been disposed" after the graphics device is lost; record the browser's
// own reason, for the crash details.
try {
  if (typeof GPUAdapter !== 'undefined' && GPUAdapter.prototype.requestDevice && !GPUAdapter.prototype.__clLost) {
    const rd = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...a) {
      const dev = await rd.apply(this, a);
      try { dev.lost.then(info => { COACH.lost = { at: Date.now(), reason: info && info.reason, message: info && info.message }; }); } catch (e) { }
      return dev;
    };
    GPUAdapter.prototype.__clLost = true;
  }
} catch (e) { }
// what this device has shown: graphics models that crashed here (cleared once one works), and ones that have worked
const crashedHere = () => LS.get('coachCrashed', {}) || {};
const workedHere = () => LS.get('coachOk', {}) || {};
function markModel(id, ok) {
  const c = crashedHere(), w = workedHere();
  if (ok) { if (w[id] && !c[id]) return; delete c[id]; w[id] = Date.now(); } else c[id] = Date.now();
  LS.set('coachCrashed', c); LS.set('coachOk', w);
}
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform || ''));
function coachDiag(ev) { const d = LS.get('coachDiag', []) || []; d.push(ev); LS.set('coachDiag', d.slice(-5)); }
function diagText() {
  return (LS.get('coachDiag', []) || []).map(d => [d.at, d.model, d.phase, 'prompt about ' + d.tokens + ' tokens', d.retry ? 'retry with lighter settings' : 'first try', d.lost ? 'device lost: ' + (d.lost.reason || '?') + (d.lost.message ? ' "' + d.lost.message + '"' : '') : 'no device-lost report', 'error: ' + d.err, d.gpu, d.ua].filter(Boolean).join(' | ')).join('\n\n');
}
// When iPhone Safari runs out of memory it kills the page and reloads it, with no error the page can catch (WebKit's
// "out of memory should lose the device" change was reverted, bug 280929; reload loops, bug 300782). So a marker is
// written before heavy model work and cleared after: found on the next load, it means the page died during it.
// Leaving the page normally clears it (pagehide); if the page was in the background, Safari may simply have closed
// it to free memory for another app, which is not counted against the model.
function inflight(m, phase) { try { LS.set('coachInflight', m && phase ? { model: m.id, cpu: !!m.cpu, phase, at: Date.now(), hidden: document.hidden } : null); } catch (e) { } }
document.addEventListener('visibilitychange', () => { const f = LS.get('coachInflight', null); if (f && document.hidden && !f.hidden) { f.hidden = true; LS.set('coachInflight', f); } });
addEventListener('pagehide', () => LS.set('coachInflight', null));
(function pageDied() {
  const f = LS.get('coachInflight', null); if (!f) return; LS.set('coachInflight', null);
  const m = COACH_MODELS.find(x => x.id === f.model); if (!m || Date.now() - f.at > 30 * 60e3) return;
  coachDiag({ at: new Date(f.at).toISOString().slice(0, 16).replace('T', ' '), model: m.cpu ? m.id : m.id + ' (graphics)', phase: (f.hidden ? 'Safari closed the page in the background while ' : 'the page reloaded while ') + f.phase, tokens: 0, retry: false, lost: null, err: f.hidden ? 'closed in the background' : 'page reloaded (out of memory)', gpu: '', ua: navigator.userAgent.slice(0, 170) });
  if (f.hidden) return;
  if (!m.cpu) { markModel(m.id, false); LS.set('coachGpuBad', { model: m.id, at: Date.now() }); }
  COACH.reloaded = { label: m.label.split(' (')[0], phase: f.phase, cpu: !!m.cpu };
})();
function coachState() {
  const s = LS.get('coach', null) || {};
  return Object.assign({ notebook: { goals: [], struggles: [], notes: [], homework: [] }, chat: [], sessions: 0, model: null, lastSession: 0, player: null, history: [], seenIds: [], pending: null, works: {}, moodAt: 0 }, s);
}
function saveCoach(s) { s.chat = s.chat.slice(-40); LS.set('coach', s); }
function theCoach() { const L = currentLayer(); return L && C.COACHES ? { c: C.COACHES[L.id], L } : null; }

/* ---- the Analyst's running read on the player (the Director's "menace gauge") ----
   Updated after every analysis (analystTick, called from buildReport) and after every conversation.
   All values are 0..1 except momentum (-1..1). Kept on this device with the coach state. */
const HW_TYPES = [['review', /analy[sz]e|annotate|review|go over|write down/i], ['drill', /puzzle|drill|tactic|exercise|calculate|visuali/i], ['opening', /opening|repertoire|prepare|theory/i], ['mindset', /breath|tilt|calm|sleep|break|rest|mood|routine|slow down/i], ['practice', /play \d+|next \d+ games|games? (?:of|with|in)|rapid|classical|blitz/i]];
const hwType = t => (HW_TYPES.find(([, re]) => re.test(t || '')) || ['other'])[0];
const clamp01 = x => Math.max(0, Math.min(1, x));
function playerRead(R, s) {
  const games = R.list.slice().sort((a, b) => (b.meta.endTime || 0) - (a.meta.endTime || 0));
  const sc = r => r === 'win' ? 1 : r === 'draw' ? 0.5 : 0, mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const res = games.map(g => g.meta.result);
  let streak = 0; const first = res[0]; for (const r of res) { if (r === first && r !== 'draw') streak++; else break; }
  const last10 = mean(res.slice(0, 10).map(sc)), prev10 = mean(res.slice(10, 20).map(sc));
  const T = R.A.timeline.slice().reverse(); // newest first: {t, acc, peer}
  const accRecent = mean(T.slice(0, 10).map(x => x.acc).filter(x => x != null)), accBase = mean(T.slice(10, 50).map(x => x.acc).filter(x => x != null));
  // latest session: games chained less than 45 minutes apart
  let sess = games.length ? 1 : 0; for (let i = 1; i < games.length; i++) { if ((games[i - 1].meta.endTime || 0) - (games[i].meta.endTime || 0) < 45 * 60e3) sess++; else break; }
  const late = games.slice(0, sess).filter(g => { const h = new Date(g.meta.endTime || 0).getHours(); return h >= 0 && h < 5; }).length;
  const mood = s.moodAt && Date.now() - s.moodAt < 24 * 3600e3;
  const hw = s.notebook.homework.slice(-6);
  return {
    at: Date.now(), n: R.A.n,
    confidence: clamp01(0.5 + 0.6 * ((last10 == null ? 0.5 : last10) - 0.5) + (accRecent != null && accBase != null ? 0.03 * (accRecent - accBase) : 0) - (mood ? 0.15 : 0)),
    tilt: clamp01((first === 'loss' ? 0.18 * streak : 0) + (mood ? 0.35 : 0) + (accRecent != null && accBase != null && accRecent < accBase - 3 ? 0.2 : 0)),
    fatigue: clamp01(0.05 * sess + (sess ? 0.5 * late / sess : 0)),
    momentum: last10 != null && prev10 != null ? Math.max(-1, Math.min(1, 2 * (last10 - prev10))) : 0,
    streak: first === 'loss' ? -streak : first === 'win' ? streak : 0, sessionGames: sess, lateGames: late,
    followThrough: hw.length ? hw.filter(h => h.done).length / hw.length : null,
    focus: R.SW.weaknesses[0] ? { key: R.SW.weaknesses[0].key, label: R.SW.weaknesses[0].label } : null
  };
}
// Called after every report build: refresh the read, judge homework that has had time to work, and decide whether
// the coach should open the next conversation itself (a check-in), like the Director deciding when to send the alien.
function analystTick(R) {
  if (!R || !R.list || !currentLayer()) return;
  const s = coachState();
  const ids = R.list.map(r => r.id || (r.meta && r.meta.id)).filter(Boolean);
  const fresh = ids.filter(id => !s.seenIds.includes(id));
  const P = playerRead(R, s); s.player = P;
  s.history = (s.history || []).concat([{ at: P.at, c: +P.confidence.toFixed(2), t: +P.tilt.toFixed(2), f: +P.fatigue.toFixed(2), m: +P.momentum.toFixed(2) }]).slice(-30);
  // homework that has had 10+ new games: did the skill it targeted move?
  const sk = Object.fromEntries(R.SW.all.map(x => [x.key, x]));
  const judged = [];
  for (const h of s.notebook.homework) {
    if (h.result || !h.area || R.A.n - (h.baseN || 0) < 10 || !sk[h.area]) continue;
    const d = sk[h.area].score - (h.base || 0);
    h.result = d > 0.15 ? 'improved' : d < -0.15 ? 'worse' : 'same'; h.judgedAt = Date.now();
    const w = s.works[h.type] = s.works[h.type] || { tried: 0, improved: 0 }; w.tried++; if (h.result === 'improved') w.improved++;
    judged.push(h);
  }
  // check-in triggers (only when there are new games since the coach last looked)
  if (fresh.length && s.seenIds.length) {
    const recent = R.list.filter(r => fresh.includes(r.id || (r.meta && r.meta.id)));
    const w = recent.filter(r => r.meta.result === 'win').length, l = recent.filter(r => r.meta.result === 'loss').length;
    const reasons = [recent.length + ' new games since you last talked (' + w + ' won, ' + l + ' lost)'];
    const dirs = [];
    if (P.streak <= -3) dirs.push('They are on a ' + (-P.streak) + '-game losing streak. Check how they are before any chess.');
    if (P.streak >= 3) dirs.push('They have won ' + P.streak + ' in a row. Celebrate briefly, then raise the bar.');
    if (P.lateGames >= 3) dirs.push('They played ' + P.lateGames + ' games after midnight in their last session. Mention rest, in your own way.');
    if (P.sessionGames >= 12) dirs.push('Their last session was ' + P.sessionGames + ' games long. Ask about fatigue.');
    for (const h of judged) dirs.push('Homework result: "' + h.text + '" targeted ' + h.areaLabel + ', which ' + (h.result === 'improved' ? 'has improved' : h.result === 'worse' ? 'has got worse' : 'has not moved') + ' over the ' + (R.A.n - h.baseN) + ' games since. Tell them.');
    if (s.lastSession && Date.now() - s.lastSession > 4 * 24 * 3600e3) dirs.push('It has been ' + Math.round((Date.now() - s.lastSession) / 86400e3) + ' days since you last talked. Welcome them back.');
    s.pending = { at: Date.now(), reasons, directions: dirs, games: { n: recent.length, w, l }, away: s.lastSession ? Date.now() - s.lastSession : 0 };
  }
  s.seenIds = [...new Set(s.seenIds.concat(ids))].slice(-2000);
  saveCoach(s); coachBadge();
}
function coachBadge() { const a = document.querySelector('nav.tabs a[data-v="coach"]'); if (a) a.classList.toggle('dot', !!coachState().pending); }
// Reply plans: the Analyst decides the shape of each reply; the model only fills in the words.
function replyPlan(intent, P) {
  const hot = P && (P.tilt >= 0.5 || P.streak <= -3);
  if (intent === 'feelings' || hot) return ['Acknowledge how they feel in one sentence, in your own manner.', 'Give one small, fixable thing for the next game.', 'Ask one question about how they are.'];
  if (intent === 'idea') return ['Give the verdict on their move, with its numbers from the note.', 'Explain it with the verified points only: what their move runs into or does well, and what the better move does.', 'If their message gave a reason, say whether a verified point backs it or contradicts it; if no point covers it, say you cannot confirm it from here.', 'Ask one question that sends them back to the board.'];
  if (intent === 'review') return ['If they already said what they were thinking, answer that; otherwise ask what they were thinking.', 'Explain the mistake with the verified points, in your own words, with the numbers from the note.', 'Give the habit from the note as something to try, then ask whether it makes sense.'];
  if (intent === 'plan') return ['Name the one focus area from the note, and why it matters for how they play.', 'Suggest one concrete exercise for it, as a suggestion, not an order.', 'Ask if that sounds right to them, then end with a line starting HOMEWORK: describing that exercise.'];
  if (intent === 'term') return ['Explain the word in your own voice, in one or two sentences, with a picture a player would recognise (the card has the plain definition, do not repeat it).', 'Offer to show it in one of their games.'];
  if (intent === 'scan') return ['Answer their question directly, yes or no first, from what the card shows.', 'One sentence on what to keep an eye on.'];
  if (intent === 'compare') return ['Say which move is better and the main reason in one sentence, in your voice, pointing at the card (do not repeat it).', 'Ask what made them consider the other one.'];
  if (intent === 'walk') return ['Respond to what they said about this moment, in your own voice, using what the card showed (do not repeat it).', 'If they asked something, answer it plainly; if not, ask one question that sends them back to the board.'];
  if (intent === 'greet') return ['Greet them in your own voice, in one or two sentences.', 'Ask what they want to work on today.'];
  if (intent === 'teach-card') return ['Why this idea matters for them, in your own voice (one or two sentences, no question).'];
  if (intent === 'review-card') return ['If they already said what they were thinking, answer that; otherwise ask what they were thinking at that moment (one sentence).', 'The one principle behind the better line on the card, in plain words, without listing its moves (one sentence).'];
  if (intent === 'teach') return ['Explain the idea in plain words, as you would at the board.', 'Use their example only through the verified points: do not add moves of your own.', 'Give the habit as something to try, not an order.', 'Ask one question about the position on the board.'];
  if (intent === 'openings') return ['Say what the opening numbers in the note show.', 'Give one specific suggestion.', 'Ask one question about what they enjoy playing.'];
  if (intent === 'thought') return ['Bring the topic up yourself, unprompted, as if it has been on your mind.', 'Follow the directions; have an opinion.', 'End with one question to them.'];
  if (intent === 'checkin') return ['Open the conversation yourself: say what you noticed (from the note).', 'Follow the directions.', 'Ask one question.'];
  return ['Answer what they asked, using only the player file and this note. If the note does not cover it, say so and say what you could look at instead.', 'Add one push in your own style.', 'Check they followed, and ask if they have any other questions about chess.'];
}

/* ---- device check and model choice ---- */
async function coachDevice() {
  if (!navigator.gpu) return { gpu: false };
  let ad = null; try { ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); } catch (e) { }
  if (!ad) return { gpu: false };
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform || ''));
  // browsers cap navigator.deviceMemory at 8 (GB), so it can say "small device" but never "big one"
  const mem = navigator.deviceMemory || (mobile ? 4 : 8);
  let info = ad.info || null; if (!info && ad.requestAdapterInfo) { try { info = await ad.requestAdapterInfo(); } catch (e) { } }
  info = info || {};
  const gpuName = [info.vendor, info.architecture, info.description].filter(Boolean).join(' ').toLowerCase();
  // a graphics card of its own (NVIDIA, or an AMD Radeon RX), or Apple silicon: fast enough for the Large model.
  // Built-in laptop graphics (Intel Iris Xe/Arc integrated, AMD Radeon "Graphics", Qualcomm) start on Medium.
  const discrete = /nvidia|geforce|rtx|quadro/.test(gpuName) || /radeon rx|\brx ?\d{3,4}/.test(gpuName);
  const apple = /apple/.test(gpuName) && !mobile;
  const f16 = ad.features && ad.features.has('shader-f16');
  const bigBuf = (ad.limits.maxBufferSize || 0) >= 2 ** 30;
  let pick = mobile ? (mem >= 8 ? 'Qwen3-1.7B' : 'Llama-3.2-1B-Instruct')
    : mem < 4 ? 'Llama-3.2-1B-Instruct' : mem < 8 ? 'Qwen3-1.7B' : (discrete || apple) && bigBuf ? 'Qwen3-4B' : 'Qwen3-1.7B';
  // iPhone Safari gives a web page little graphics memory, and when a GPU job fails WebKit destroys the device: Llama
  // 3.2 1B has crashed reading its first prompt on the iPhones we know of. iPhones start on Tiny (processor), which
  // works there, unless a graphics model has already worked on this one.
  const ok = workedHere(), cr = crashedHere();
  if (isIOS()) { const w = COACH_MODELS.filter(m => !m.cpu && ok[m.id] && !cr[m.id]).pop(); pick = w ? w.id : CPU_MODEL.id; }
  // never recommend a model that crashed on this device: step down to the next one
  let k = COACH_MODELS.findIndex(m => m.id === pick); while (k > 0 && cr[COACH_MODELS[k].id]) k--; pick = COACH_MODELS[Math.max(0, k)].id;
  return { gpu: true, mobile, ios: isIOS(), mem, f16, pick, gpuName, discrete, apple, maxBuf: ad.limits.maxBufferSize, maxBind: ad.limits.maxStorageBufferBindingSize };
}
const mlcId = (m, f16) => m.id + '-' + (f16 ? 'q4f16_1' : 'q4f32_1') + '-MLC';
// Phones get a 2048-token context (half the default): a smaller memory cache for the graphics chip, and the prompt
// is trimmed to fit (see coachSay0). WebLLM on iPhone Safari is known to crash mid-reply under memory pressure.
const chatOptsFor = dev => dev && dev.mobile ? { context_window_size: 2048 } : { context_window_size: 4096 };
// tokens: how much the model may read (ctx) and write (out) per reply. Teaching takes a paragraph or two.
function coachLimits() {
  if (COACH.model && COACH.model.cpu) return { ctx: 3072, out: 260 };
  if (COACH.compact) return { ctx: 1400, out: 260 };
  return COACH.dev && COACH.dev.mobile ? { ctx: 2048, out: 320 } : { ctx: 4096, out: 520 };
}
// How the model's GPU work is submitted, per browser. WebLLM 0.2.89 records every kernel as its own compute pass,
// all of them in one command buffer per GPU sync: reading a prompt is hundreds of passes in one go.
// Safari (WebKit bug 311598, from the llama.cpp WebGPU port): on iOS the queue can hang with no error when many
// small command buffers are in flight ("even two in flight could trigger it"); WebKit's advice is one command
// buffer per sync, with consecutive compute passes merged into one (WebKit does not coalesce passes itself), and
// the reporter found merging passes plus one command buffer in flight at a time stable. So on WebKit:
//   - mergePasses: consecutive compute passes on an encoder share one real pass (up to 64 kernels each). In a
//     compute pass every dispatch is its own usage scope, so results stay the same.
//   - no splitting into small command buffers;
//   - on iOS, the prompt is read in smaller pieces (each a bounded amount of GPU work), and each piece waits for
//     the GPU to finish before the next is sent: one command buffer in flight.
// Elsewhere on phones (Android), the earlier behaviour stays: a submit every 32 kernels.
const GPU_BATCH = 32;
const isWebKit = () => isIOS() || (/AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|OPR|Android/.test(navigator.userAgent));
function gpuPlan(dev, afterCrash) {
  if (isWebKit()) return { merge: 64, split: 0, chunk: isIOS() ? (afterCrash ? 128 : 256) : 0, wait: isIOS() };
  return { merge: 0, split: dev && dev.mobile ? (afterCrash ? 16 : GPU_BATCH) : (afterCrash ? 64 : 0), chunk: 0, wait: false };
}
const planText = o => [o.merge ? 'passes merged' : '', o.split ? 'submit every ' + o.split + ' kernels' : '', o.chunk ? 'prompt read ' + o.chunk + ' tokens at a time' : '', o.wait ? 'one command buffer in flight' : ''].filter(Boolean).join(', ') || 'standard';
// runs where the model runs (in its worker, or on the page): written to be copied into the worker's source
function mergePasses(max) {
  const G = typeof self !== 'undefined' ? self : window, E = G.GPUCommandEncoder && G.GPUCommandEncoder.prototype;
  if (!E) return false; if (E.__clMerged) return true;
  const begin = E.beginComputePass;
  const close = enc => { const o = enc.__clOpen; if (o) { enc.__clOpen = null; o.pass.end(); } };
  E.beginComputePass = function (desc) {
    if (desc && desc.timestampWrites) { close(this); return begin.call(this, desc); }
    let o = this.__clOpen;
    if (!o || o.n >= max) { close(this); o = this.__clOpen = { pass: begin.call(this, desc), n: 0 }; }
    o.n++; const p = o.pass;
    // a stand-in for one pass: its commands go to the shared pass, and end() leaves that pass open for the next
    return { label: '', setPipeline: x => p.setPipeline(x), setBindGroup: (...a) => p.setBindGroup(...a), dispatchWorkgroups: (...a) => p.dispatchWorkgroups(...a), dispatchWorkgroupsIndirect: (...a) => p.dispatchWorkgroupsIndirect(...a), pushDebugGroup: x => p.pushDebugGroup(x), popDebugGroup: () => p.popDebugGroup(), insertDebugMarker: x => p.insertDebugMarker(x), end() { } };
  };
  // anything else recorded on the encoder (a copy, finishing it) closes the shared pass first
  for (const k of ['copyBufferToBuffer', 'copyBufferToTexture', 'copyTextureToBuffer', 'copyTextureToTexture', 'clearBuffer', 'resolveQuerySet', 'beginRenderPass', 'writeTimestamp', 'pushDebugGroup', 'popDebugGroup', 'insertDebugMarker', 'finish']) {
    const f = E[k]; if (typeof f !== 'function') continue;
    E[k] = function (...a) { close(this); return f.apply(this, a); };
  }
  E.__clMerged = true; return true;
}
function tuneGpu(engine, o) {
  let n = 0;
  try {
    for (const p of engine.loadedModelIdToPipeline.values()) {
      const ctx = p && p.tvm && p.tvm.lib && p.tvm.lib.webGPUContext; if (!ctx) continue;
      // a submit every o.split kernels: wraps the runtime's pendingEncoder, which is only read at the start of a
      // kernel or copy, so flushing there is safe (flushCommands also resets the per-kernel uniform pool)
      if (o.split && !ctx.__clCapped && typeof ctx.flushCommands === 'function' && 'pendingDispatchCount' in ctx) {
        let enc = ctx.pendingEncoder || null, inFlush = false;
        Object.defineProperty(ctx, 'pendingEncoder', { configurable: true, get() { if (enc && !inFlush && this.pendingDispatchCount >= o.split) { inFlush = true; try { this.flushCommands(); } finally { inFlush = false; } } return enc; }, set(v) { enc = v; } });
        ctx.__clCapped = o.split;
      }
      // the prompt in smaller pieces (any size up to the compiled one is valid)
      if (o.chunk && p.prefillChunkSize > o.chunk) p.prefillChunkSize = o.chunk;
      // after each piece: submit it and wait for the GPU, so only one command buffer is ever in flight
      if (o.wait && !p.__clWait && typeof p.embedAndForward === 'function' && typeof ctx.flushCommands === 'function') {
        const f = p.embedAndForward; p.__clWait = true;
        p.embedAndForward = async function (...a) { const r = await f.apply(this, a); try { ctx.flushCommands(); await ctx.device.queue.onSubmittedWorkDone(); } catch (e) { } return r; };
      }
      n++;
    }
  } catch (e) { }
  return n;
}

// The graphics model runs in a Web Worker, so loading it and writing replies never freezes the page (tabs, board,
// buttons all stay responsive). The worker is a tiny module made on the fly: it loads WebLLM and answers the
// page's WebWorkerMLCEngine. Two extra messages: 'tune' (how GPU work is submitted, see gpuPlan) and 'lost' (why
// the graphics device was lost). Browsers that can't run it fall back to running the model on the page itself.
function workerSrc(merge) {
  return 'import * as webllm from ' + JSON.stringify(WEBLLM_URL) + ';\n' +
    mergePasses.toString() + '\n' + (merge ? 'mergePasses(' + (+merge) + ');\n' : '') +
    'const h = new webllm.WebWorkerMLCEngineHandler();\n' +
    'try { if (self.GPUAdapter && GPUAdapter.prototype.requestDevice) { const rd = GPUAdapter.prototype.requestDevice; GPUAdapter.prototype.requestDevice = async function (...a) { const d = await rd.apply(this, a); try { d.lost.then(i => self.postMessage({ cl: "lost", reason: i && i.reason, message: i && i.message })); } catch (e) { } return d; }; } } catch (e) { }\n' +
    tuneGpu.toString() + '\n' +
    'self.onmessage = e => { const m = e.data; if (m && m.cl === "tune") { self.postMessage({ cl: "tuned", n: tuneGpu(h.engine, m.o) }); return; } h.onmessage(e); };\n';
}
async function makeGpuEngine(webllm, id, dev, onProgress) {
  if (typeof Worker !== 'undefined' && !LS.get('coachNoWorker', null)) {
    let w = null;
    try {
      w = new Worker(URL.createObjectURL(new Blob([workerSrc(gpuPlan(dev).merge)], { type: 'text/javascript' })), { type: 'module' });
      const eng = new webllm.WebWorkerMLCEngine(w, { initProgressCallback: onProgress });
      const inner = w.onmessage; eng.__notes = [];
      w.onmessage = ev => { const m = ev.data; if (m && m.cl) { if (m.cl === 'lost') COACH.lost = { at: Date.now(), reason: m.reason, message: m.message }; else eng.__notes.forEach(f => f(m)); return; } inner(ev); };
      const died = new Promise((_, rej) => { w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); rej(new Error('worker: ' + ((e && e.message) || 'the model worker could not start'))); }; });
      COACH.loadingWorker = w;
      await Promise.race([eng.reload(id, chatOptsFor(dev)), died]);
      COACH.loadingWorker = null; eng.__worker = w; COACH.worker = true;
      return eng;
    } catch (e) {
      COACH.loadingWorker = null; try { w && w.terminate(); } catch (e2) { }
      // the model itself may not fit: let the caller try a smaller one. Anything else (the worker or its
      // import failed): run on the page instead, and remember that for next time.
      // (a worker without WebGPU counts as the worker failing, not the model)
      if (!/^worker:/.test(e.message || '') && !/import|module|Worker|WebGPU|navigator\.gpu|requestAdapter/i.test(e.message || '')) throw e;
      LS.set('coachNoWorker', { at: Date.now(), why: String(e.message || e).slice(0, 120) });
    }
  }
  COACH.worker = false;
  if (gpuPlan(dev).merge) mergePasses(gpuPlan(dev).merge);
  return webllm.CreateMLCEngine(id, { initProgressCallback: onProgress }, chatOptsFor(dev));
}
function tuneEngine(eng, o) {
  COACH.tune = o;
  if (!o.split && !o.chunk && !o.wait) return Promise.resolve(0);
  if (!eng.__worker) return Promise.resolve(tuneGpu(eng, o));
  return new Promise(res => { const f = m => { if (m.cl === 'tuned') { eng.__notes = eng.__notes.filter(x => x !== f); res(m.n); } }; eng.__notes.push(f); eng.__worker.postMessage({ cl: 'tune', o }); setTimeout(() => res(0), 3000); });
}
function dropEngine(eng) {
  if (!eng) return Promise.resolve();
  COACH.gen = (COACH.gen || 0) + 1; // a reply still running on this engine knows it was ended on purpose
  if (eng.cpu) { try { return Promise.resolve(eng.cpu.exit && eng.cpu.exit()).catch(() => { }); } catch (e) { return Promise.resolve(); } }
  if (eng.__worker) { try { eng.__worker.terminate(); } catch (e) { } return Promise.resolve(); } // instant, and frees the graphics memory
  return eng.unload ? Promise.race([eng.unload().catch(() => { }), new Promise(r => setTimeout(r, 3000))]) : Promise.resolve();
}
// A freshly woken coach with an empty conversation says hello first. Besides being friendly, it lets the model read
// the coach and the player file (most of what it ever reads) while you read the greeting, so your first question
// only has to read your question.
function greetOnWake(s) {
  if (s.chat.length || s.pending) return;
  s.pending = { at: Date.now(), greet: true, reasons: ['the player has just woken you up on the Coach tab'], directions: ['Greet them in your own voice in one or two sentences, and ask what they want to work on today. If the player file shows something pressing (a losing streak, homework waiting), you may mention it in a few words.'] };
}
async function wakeCpu(note) {
  await dropEngine(COACH.engine); COACH.engine = null; COACH.convo = null; COACH.speed = null;
  COACH.status = 'loading'; COACH.msg = (note ? note + ' ' : '') + 'Loading the processor model…'; renderCoach();
  try {
    const mod = await import(WLLAMA_URL);
    const w = new mod.Wllama({ default: WLLAMA_WASM });
    inflight(CPU_MODEL, 'loading the model');
    await w.loadModelFromHF({ repo: CPU_MODEL.repo, file: CPU_MODEL.file }, { n_ctx: 3072, n_gpu_layers: 0, progressCallback: ({ loaded, total }) => { COACH.msg = (note ? note + ' ' : '') + 'Downloading the processor model (one time only): ' + Math.round(100 * loaded / Math.max(1, total)) + '% of ' + (total / 1e9).toFixed(2) + ' GB'; updCoachStatus(); } });
    inflight(null); COACH.engine = { cpu: w }; COACH.model = CPU_MODEL; COACH.status = 'ready'; COACH.msg = '';
    const s = coachState(); s.model = CPU_MODEL.id; greetOnWake(s); saveCoach(s);
  } catch (e) {
    inflight(null);
    // Safari gives a page less and less WebAssembly memory after each reload (WebKit bugs 222097, 269777)
    const mem = /memory|RangeError|allocat/i.test(String(e && (e.name + ' ' + e.message)));
    COACH.engine = null; COACH.status = 'builtin'; COACH.msg = mem ? 'The processor model ran out of memory. Safari can hold on to memory from earlier visits to this page: closing other tabs, or quitting and reopening Safari, usually frees enough. Until then your coach uses the built-in mode.' : 'The processor model could not load here (' + String(e.message || e).slice(0, 120) + '), so your coach uses the built-in mode.';
  }
  renderCoach();
}
// Waking takes a moment before anything shows (checking the graphics chip), so a second tap used to start a second
// load: two models at once, which no phone has memory for. One wake at a time, and the tap shows straight away.
async function wakeCoach(modelId) {
  if (COACH.waking || COACH.status === 'loading') return;
  COACH.waking = true; const was = COACH.status;
  try {
    if (COACH.busy) { COACH.msg = 'Switching once this reply is finished…'; updCoachStatus(); await waitIdle(180e3); }
    COACH.status = 'loading'; COACH.msg = 'Checking this device…'; renderCoach();
    return await wakeCoach0(modelId, was);
  } finally { COACH.waking = false; }
}
const waitIdle = ms => new Promise(res => { const t0 = Date.now(), f = () => (!COACH.busy || Date.now() - t0 > ms) ? res() : setTimeout(f, 250); f(); });
async function wakeCoach0(modelId, was) {
  if (modelId === CPU_MODEL.id) return wakeCpu();
  const dev = await coachDevice();
  if (!modelId && dev.pick === CPU_MODEL.id) return wakeCpu(dev.ios && !Object.keys(crashedHere()).length ? 'On iPhones the graphics models often crash (Safari gives web pages little graphics memory), so this starts on Tiny, which runs on the processor. You can still try Small below.' : 'The graphics models crashed on this device before, so this starts on Tiny, which runs on the processor.');
  if (!dev.gpu) return wakeCpu('This browser has no WebGPU (common inside apps like Instagram, Messenger or Discord, on iPhones before iOS 26, and in Firefox), so your coach runs on the processor instead: slower replies. For the faster version, open Chess Lens in Chrome, Edge or Safari directly.');
  const order = COACH_MODELS.map(m => m.id); let i = order.indexOf(modelId || dev.pick);
  COACH.dev = dev; COACH.compact = !!LS.get('coachGpuBad', null); renderCoach();
  let webllm;
  try { webllm = await import(WEBLLM_URL); }
  catch (e) { COACH.status = 'builtin'; COACH.msg = 'Could not load the in-browser AI engine (' + e.message + '). Using the built-in coach.'; renderCoach(); return; }
  for (; i >= 0; i--) {
    const m = COACH_MODELS[i]; if (m.cpu) break;
    try {
      COACH.msg = 'Downloading ' + m.label + '… (one time only; it is cached on this device)'; updCoachStatus();
      await dropEngine(COACH.engine); COACH.engine = null; COACH.convo = null;
      inflight(m, 'loading the model');
      COACH.engine = await makeGpuEngine(webllm, mlcId(m, dev.f16), dev, p => { COACH.msg = p.text; updCoachStatus(); });
      COACH.capped = await tuneEngine(COACH.engine, gpuPlan(dev)); inflight(null);
      COACH.model = m; COACH.status = 'ready'; COACH.msg = ''; COACH.speed = null;
      const s = coachState(); s.model = m.id; greetOnWake(s); saveCoach(s);
      renderCoach(); return;
    } catch (e) {
      inflight(null);
      COACH.msg = m.label + ' did not fit on this device (' + String(e.message || e).slice(0, 120) + '). Trying a smaller one…'; updCoachStatus();
      await dropEngine(COACH.engine);
      COACH.engine = null;
    }
  }
  return wakeCpu('No graphics model fitted on this device.');
}


// A model that stops answering must never leave the coach busy (Send would do nothing, forever). iPhone Safari's
// WebGPU can wait on its queue indefinitely without reporting anything (WebKit bug 311598). So every wait has a
// limit: long for the first word (the model reads the whole prompt first), shorter between words. Time spent with
// the page in the background doesn't count: the phone pauses the work then.
let hiddenAt = 0; document.addEventListener('visibilitychange', () => { hiddenAt = Date.now(); });
function untilAnswer(p, ms, what) {
  let t; const lim = ms * (COACH.stallScale || 1);
  const out = new Promise((_, rej) => { const arm = () => { t = setTimeout(() => document.hidden || Date.now() - hiddenAt < lim ? arm() : rej(new Error('stalled: no answer from the model for ' + Math.round(lim / 1000) + ' s (' + what + ')')), lim); }; arm(); });
  return Promise.race([p, out]).finally(() => clearTimeout(t));
}
function guarded(stream, firstMs, gapMs) {
  const it = stream[Symbol.asyncIterator](); let first = true;
  return { [Symbol.asyncIterator]() { return this; }, async next() { const r = await untilAnswer(it.next(), first ? firstMs : gapMs, first ? 'reading the prompt' : 'writing'); first = false; return r; } };
}
// WebLLM errors that mean the model is gone (the GPU device was lost and the runtime disposed), not a bad request
const deadEngine = e => /dispos|device (?:was )?lost|devicelost|not loaded|destroyed|instance|stalled/i.test(String(e && (e.name + ' ' + e.message) || e));
async function reviveGpu(name) {
  const m = COACH.model; if (!m || m.cpu) throw new Error('no graphics model to restart');
  const old = COACH.engine; COACH.engine = null; COACH.convo = null;
  // a dead engine's worker is simply ended; unloading one on the page can hang on the lost device, so don't wait long
  await dropEngine(old);
  COACH.msg = 'Restarting ' + name + '\'s AI model with lighter settings (it crashed on this device\'s graphics chip; no download needed)…'; updCoachStatus();
  const dev = await coachDevice(); if (!dev.gpu) throw new Error('WebGPU is not available right now');
  COACH.dev = dev;
  const webllm = await import(WEBLLM_URL);
  // loading from this device's cache takes seconds; a load that never finishes must not hold the coach forever
  let tm; const hung = new Promise((_, rej) => { tm = setTimeout(() => { try { COACH.loadingWorker && COACH.loadingWorker.terminate(); } catch (e) { } rej(new Error('the restart did not finish')); }, 120e3 * (COACH.stallScale || 1)); });
  try { COACH.engine = await Promise.race([makeGpuEngine(webllm, mlcId(m, dev.f16), dev, p => { COACH.msg = 'Restarting ' + name + ': ' + p.text; updCoachStatus(); }), hung]); }
  finally { clearTimeout(tm); }
  // after a crash, smaller batches still, on any device
  COACH.capped = await tuneEngine(COACH.engine, gpuPlan(dev, true));
  COACH.msg = ''; updCoachStatus();
}

/* ---- a mind of their own ----
   Once a day, when you open the Coach tab with nothing else waiting, your coach brings something up unprompted.
   What it picks depends on who it is: studious coaches care about openings and homework, playful ones set you a
   position or ask about you, emotional ones ask how the chess feels, calm ones keep you steady, attacking ones
   want to talk about sharp play. Topics come from your analysis, never invented. */
function coachAgenda(R, s, tc) {
  const c = tc.c, P = tc.L.personality, ax = P.ax; // [attacking, emotional, intuitive, studious]
  const T = [];
  const add = (w, kind, reason, dirs, extra) => { if (w > 0) T.push(Object.assign({ w, kind, reasons: [reason], directions: dirs }, extra || {})); };
  // opinion on openings: your most played vs the openings Chess.com suggests for this row
  const ops = Object.values(R.A.openings || {}).filter(o => o.n >= 4).sort((a, b) => b.n - a.n);
  if (ops.length) { const o = ops[0]; add(1 + Math.max(0, ax[3]) * 2, 'openings', 'you have an opinion about their openings', ['Share your opinion of their most played opening, ' + (o.color === 'w' ? 'White: ' : 'Black: ') + o.name + ' (' + o.n + ' games, scored ' + Math.round(100 * o.score / o.n) + '%), compared with the openings Chess.com suggests for your row: ' + P.openings.join(' and ') + '. Have a view; it is fine to disagree with them.'], { say: 'Something on my mind: your ' + (o.color === 'w' ? 'White' : 'Black') + ' opening, ' + o.name + '. You\'ve played it ' + o.n + ' times and scored ' + Math.round(100 * o.score / o.n) + '%. For our style, Chess.com suggests ' + P.openings.join(' and ') + '. Is it a choice, or a habit?' }); }
  // the thing it keeps noticing: a gap in skills its style relies on
  const gaps = typeof layerGaps === 'function' ? layerGaps(C.layerFor(P.id), R) : [];
  if (gaps.length) add(1.5 + Math.max(0, -ax[1]), 'noticing', 'something you keep noticing in their games', ['Bring up, unprompted, the thing you keep noticing: ' + gaps[0].label + ' (they score ' + fmtSkill(gaps[0], gaps[0].you) + ' vs peers ' + fmtSkill(gaps[0], gaps[0].peer) + '). Say why it matters for how you play.'], { say: 'Something I keep noticing: ' + gaps[0].label + '. You score ' + fmtSkill(gaps[0], gaps[0].you) + ' where your peers score ' + fmtSkill(gaps[0], gaps[0].peer) + ', and our style leans on it. Have you noticed it too?' });
  // praise, in character
  const st = R.SW.strengths[0];
  if (st) add(0.8 + Math.max(0, -ax[3]) + Math.max(0, ax[1]) * 0.5, 'praise', 'something they do well', ['Tell them, in your own style, about their clearest strength: ' + st.label + ' (' + fmtSkill(st, st.you) + ' vs peers ' + fmtSkill(st, st.peer) + '). Then raise the bar.'], { say: 'Credit where it\'s due: ' + st.label + ' is your clearest strength, ' + fmtSkill(st, st.you) + ' against your peers\' ' + fmtSkill(st, st.peer) + '. Now we make it a weapon. Want to know how?' });
  // homework nudge
  const hw = s.notebook.homework.filter(h => !h.done && Date.now() - h.at > 3 * 86400e3);
  if (hw.length) add(2 + Math.max(0, ax[3]) * 2, 'homework', 'homework that has been sitting for days', ['Mention the homework from ' + Math.round((Date.now() - hw[0].at) / 86400e3) + ' days ago ("' + hw[0].text + '") lightly and with no pressure: ask whether it helped, or whether they would like something different. It is their choice; never scold.'], { say: 'That homework from ' + Math.round((Date.now() - hw[0].at) / 86400e3) + ' days ago, "' + hw[0].text + '": did it help, or would something else suit you better? No pressure either way.' });
  // curiosity about the person
  if (!s.notebook.goals.length) add(1.5 + Math.max(0, -ax[3]), 'curious', 'you do not know their goals yet', ['Ask them, out of genuine curiosity, what they want from chess: a rating, a style, fun, beating a friend.'], { say: 'I\'m curious: what do you want from chess? A rating, a style, fun, beating someone in particular?' });
  else if (!s.notebook.notes.some(n => /time available/.test(n))) add(1, 'curious', 'you do not know how much time they have', ['Ask how much time a week they can give chess, so you can plan with them.'], { say: 'How much time a week can you give chess? Then I can plan with you.' });
  if (s.player && (s.player.tilt >= 0.4 || s.player.momentum < -0.3)) add(1 + Math.max(0, ax[1]) * 2, 'feelings', 'their results have been sliding', ['Ask how the chess feels right now, before anything technical.'], { say: 'Your results have been sliding lately. How does the chess feel right now?' });
  // a position from one of this row's players, to solve
  const pk = (typeof PACK !== 'undefined' && PACK ? PACK : []).filter(p => p.kind === 'style' && p.layer === P.id && p.playedSan);
  if (pk.length) { const p = pk[Math.floor(Math.random() * pk.length)]; add(1 + Math.max(0, -ax[3]) + Math.max(0, ax[2]), 'position', 'a position from ' + p.gm + '\'s games you want them to see', ['A board is shown. Ask what they would play here and why. Do not reveal the answer: ' + p.gm + ' played ' + p.playedSan + ' (several moves were about equal).'], { show: { fen: p.fen, orient: p.fen.split(' ')[1], arrows: [], caption: 'From ' + p.gm + '\'s games: ' + (p.fen.split(' ')[1] === 'w' ? 'White' : 'Black') + ' to move. What would you play?' }, question: { fen: p.fen, played: p.played, playedSan: p.playedSan, gm: p.gm, alts: (p.alts || []).map(a => a.u).concat([p.best]) }, say: 'I\'ve been looking at a position from ' + p.gm + '\'s games and I want your opinion. What would you play here, and why? Write the move in the box.' }); }
  if (!T.length) return null;
  // weighted pick, avoiding the kind used last time
  const pool = T.filter(t => t.kind !== s.lastThought) .length ? T.filter(t => t.kind !== s.lastThought) : T;
  let r = Math.random() * pool.reduce((a, t) => a + t.w, 0);
  for (const t of pool) { r -= t.w; if (r <= 0) return t; }
  return pool[0];
}
// a reply to an open question (a position the coach set): did they find the move?
function answerCheck(text, s) {
  const q = s.openQuestion; if (!q || !text) return null;
  const ch = C.load(q.fen); if (!ch) return null;
  const legal = ch.moves({ verbose: true });
  const tok = (text.match(/\b(O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?)[+#]?/g) || []);
  const m = legal.find(mv => tok.some(t => t.replace(/[+#]/g, '') === mv.san.replace(/[+#]/g, '')));
  if (!m) return null;
  const u = m.from + m.to + (m.promotion || '');
  s.openQuestion = null;
  const kind = u === q.played ? 'same' : q.alts.includes(u) ? 'alt' : 'weaker';
  return { kind, san: m.san, gm: q.gm, playedSan: q.playedSan, dir: kind === 'same' ? 'They answered ' + m.san + ', exactly what ' + q.gm + ' played. Tell them, and ask why they chose it.' : kind === 'alt' ? 'They answered ' + m.san + '. ' + q.gm + ' played ' + q.playedSan + ', but ' + m.san + ' was about as good. Say so, and compare the two ideas.' : 'They answered ' + m.san + '. ' + q.gm + ' played ' + q.playedSan + ', and ' + m.san + ' was weaker by the engine. Show them the difference in ideas, kindly but honestly.' };
}
// The position being talked about: an open question the coach set, or the board under one of its recent replies.
function talkPosition(s) {
  if (s.openQuestion && s.openQuestion.fen) return s.openQuestion.fen;
  for (let i = s.chat.length - 1, k = 0; i >= 0 && k < 5; i--, k++) { const m = s.chat[i]; if (m.who === 'co' && m.show && m.show.fen) return m.show.fen; }
  return null;
}
// Moves the player names in their message that are legal in that position, in the order written:
// coordinates (c4-c5, c4c5, c4 to c5) or SAN (c5, Nf3, nf3, cxd5, O-O). A lower-case b is a file, never a bishop.
function movesInText(text, fen) {
  const ch = C.load(fen); if (!ch || !text) return [];
  const legal = ch.moves({ verbose: true }), found = [];
  const coord = /\b([a-h][1-8])\s*(?:-|–|x|to)?\s*([a-h][1-8])(?:=?([qrbnQRBN]))?\b/g;
  for (const x of text.matchAll(coord)) {
    const m = legal.find(v => v.from === x[1] && v.to === x[2] && (!v.promotion || v.promotion === (x[3] || 'q').toLowerCase()));
    if (m) found.push([x.index, m]);
  }
  const rest = text.replace(coord, s0 => ' '.repeat(s0.length));
  const norm = t => t.replace(/[+#!?]/g, '').replace(/0-0-0/g, 'O-O-O').replace(/0-0/g, 'O-O').replace(/^[kqrn](?=[a-h1-8x])/, c => c.toUpperCase()).replace(/=?([qrbn])$/i, (z, p) => '=' + p.toUpperCase());
  for (const x of rest.matchAll(/(?:^|[^\w-])(O-O-O|O-O|0-0-0|0-0|[KQRBNkqrn]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBNqrbn])?)(?![\w-])/g)) {
    const t = norm(x[1]);
    const m = legal.find(v => v.san.replace(/[+#]/g, '') === t);
    if (m) found.push([x.index, m]);
  }
  const seen = new Set();
  return found.sort((a, b) => a[0] - b[0]).map(f => f[1]).filter(m => !seen.has(m.san) && seen.add(m.san));
}
// The Analyst checks a move the player suggests with Stockfish on this device, so the coach answers their idea
// with facts instead of guessing. Gives up quietly if the engine is busy or slow.
async function moveIdea(text, s) {
  const fen = talkPosition(s); if (!fen || !text || typeof Engine === 'undefined') return null;
  const mv = movesInText(text, fen)[0]; if (!mv) return null;
  const u = mv.from + mv.to + (mv.promotion || ''), side = fen.split(' ')[1] === 'w' ? 'White' : 'Black';
  const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('engine busy')), ms))]);
  try {
    const best = (await within(Engine.analyse(fen, { depth: 12, multipv: 1 }), 25000)).lines[0];
    const bestU = best && best.pv && best.pv[0], wpBest = best ? C.winPct(best.cp, best.mate) : 50;
    const out = { fen, side, san: mv.san, u, bestU, bestSan: bestU ? C.sanOf(fen, bestU) : null, wpBest, same: u === bestU, bestLine: best ? C.annotateLine(fen, best.pv, 5) : '' };
    if (out.same) {
      out.wpMove = wpBest; out.line = out.bestLine;
      // what their move achieves, played out: a win of material or mate, or the threat it makes
      try { const W = C.whyWins(fen, best.pv, fen.split(' ')[1]); if (W && W.kind !== 'none' && W.kind !== 'line') out.claims = [{ id: 'c1', kind: 'wins', about: 'better', say: C.winSay(W, fen.split(' ')[1]) }]; } catch (e) { }
      return out;
    }
    const ch = C.load(fen); ch.move(mv.san); const after = ch.fen(), term = C.terminalOf(ch);
    if (term) { out.wpMove = term === 'mate' ? 100 : 50; out.line = ''; return out; }
    const r = (await within(Engine.analyse(after, { depth: 11, multipv: 1 }), 25000)).lines[0];
    out.wpMove = r ? 100 - C.winPct(r.cp, r.mate) : 50;
    out.line = C.annotateLine(fen, [u].concat(r && r.pv ? r.pv : []), 6);
    // why: their move against the engine's, played out and tested (src/reason.js)
    try {
      const mine = { uci: u, pv: r && r.pv ? r.pv : [], cp: r ? (r.mate != null ? (r.mate > 0 ? -10000 : 10000) : -r.cp) : 0, mate: r && r.mate != null ? -r.mate : null };
      const bestX = { uci: bestU, pv: best.pv.slice(1), cp: best.mate != null ? (best.mate > 0 ? 10000 : -10000) : best.cp, mate: best.mate };
      const und = C.understand(fen, mine, bestX); await C.confirm(und, { analyse: (f, o) => within(Engine.analyse(f, o), 20000) });
      out.u = und; out.claims = C.voiced(und);
    } catch (e) { }
    return out;
  } catch (e) { return { fen, side, san: mv.san, u, err: String(e.message || e) }; }
}
function ideaVerdict(I) { const gap = I.wpBest - I.wpMove; return I.same ? 'the engine\'s top choice' : gap <= 3 ? 'about as good as the engine\'s top choice' : gap <= 10 ? 'playable, a little behind the top choice' : gap <= 20 ? 'a mistake' : 'a serious mistake'; }
// "Read my message again": the last earlier message of theirs that named a move for a board then on screen.
function earlierMoveMsg(s) {
  for (let i = s.chat.length - 2, k = 0; i >= 0 && k < 12; i--, k++) {
    const m = s.chat[i]; if (m.who !== 'me' || !m.text) continue;
    const st = { chat: s.chat.slice(0, i + 1), openQuestion: null }, fen = talkPosition(st);
    if (fen && movesInText(m.text, fen).length) return { text: m.text, st };
  }
  return null;
}
function ideaFacts(I) {
  if (I.err) return { facts: ['The player suggests ' + I.san + ' in the position on the board (' + I.side + ' to move). The engine could not check it just now.'], dirs: ['Respond to their idea, ' + I.san + ', and their reasoning. You have no engine verdict on it, so do not claim one: say what you would look at, and suggest they check it on the board.'] };
  const gap = I.wpBest - I.wpMove, verdict = ideaVerdict(I);
  return {
    facts: [(I.recalled ? 'They asked you to look again at what they wrote earlier: "' + I.recalled.slice(0, 400) + '". ' : '') + 'The player suggests ' + I.san + ' in the position on the board (' + I.side + ' to move). Stockfish check on this device: after ' + I.san + ' their winning chances are ' + Math.round(I.wpMove) + '%' + (I.same ? '' : '; ' + I.bestSan + ' keeps ' + Math.round(I.wpBest) + '%') + '. Verdict: ' + verdict + '.'],
    dirs: ['Respond to their idea, ' + I.san + ', first and specifically: the verdict with its numbers, then why, from the verified points. Do not set homework in this reply.']
  };
}

/* ---- the Analyst ---- */
const pctS = v => v == null ? '–' : Math.round(v * 100) + '%';
function analystBrief(text) {
  const R = ensureReport(), s = coachState(), t = (text || '').toLowerCase();
  const out = { facts: [], profile: [], directions: [], show: null, intent: 'general' };
  // fp: stable facts about the player (they go in the conversation's player file); f: facts for this reply only
  const f = x => out.facts.push(x), d = x => out.directions.push(x), fp = x => { out.facts.push(x); out.profile.push(x); };
  const past = (s.notebook.past || []).slice(-3);
  if (past.length) fp('Your earlier conversations with them, oldest first: ' + past.map(p => p.text).join(' | '));
  if (!R) { fp('The player has not analysed any games yet.'); d('Encourage them to analyse their games on the Analyse tab first; you can still talk about goals.'); return out; }
  const M = R.M, A = R.A;
  fp('Games analysed: ' + A.n + (A.avgRating ? ', average rating ' + Math.round(A.avgRating) : '') + '. Accuracy ' + (M.you.acc != null ? M.you.acc.toFixed(1) : '–') + ' vs peers ' + (M.peers.acc != null ? M.peers.acc.toFixed(1) : '–') + ' (peers = their opponents in the same games).');
  const PR = s.player;
  if (PR) {
    if (PR.streak) fp('Current streak: ' + (PR.streak > 0 ? PR.streak + ' wins' : -PR.streak + ' losses') + '.');
    if (PR.tilt >= 0.5) d('Their tilt reading is high: be steady and kind, keep it short, no long lists of problems.');
    else if (PR.confidence >= 0.7 && PR.momentum > 0.2) d('They are on a high: you can push harder than usual.');
    if (PR.fatigue >= 0.6) d('They look tired (long or late sessions): suggest a break before more chess.');
  }
  const tried = Object.entries(s.works || {}).filter(([, w]) => w.tried);
  if (tried.length) { fp('Homework that has worked for this player: ' + tried.map(([k, w]) => k + ' ' + w.improved + ' of ' + w.tried + ' improved').join(', ') + '.'); const best = tried.filter(([, w]) => w.improved / w.tried >= 0.5).map(([k]) => k), bad = tried.filter(([, w]) => w.tried >= 2 && !w.improved).map(([k]) => k); if (best.length) d('Prefer homework of these kinds: ' + best.join(', ') + '.'); if (bad.length) d('These kinds of homework have not worked for them; try something else: ' + bad.join(', ') + '.'); }
  if (PR && PR.focus) out.focus = PR.focus;
  const P = R.layer && C.PERSONALITIES.find(p => p.id === R.layer.id);
  if (P) fp('Their row: ' + P.name + ' (' + P.poles.join(', ') + ').');
  if (R.SW.strengths.length) fp('Strengths: ' + R.SW.strengths.slice(0, 3).map(x => x.label + ' (' + fmtSkill(x, x.you) + ' vs ' + fmtSkill(x, x.peer) + ')').join('; ') + '.');
  if (R.SW.weaknesses.length) fp('Weaknesses: ' + R.SW.weaknesses.slice(0, 3).map(x => x.label + ' (' + fmtSkill(x, x.you) + ' vs ' + fmtSkill(x, x.peer) + ')').join('; ') + '.');
  // what their style values, and how it is going by its own measure (moves of their kind that held, and that went too far)
  try { const tcx = theCoach(), vals = tcx && tcx.L ? C.styleValues(tcx.L.id).slice(0, 2).map(d => C.VALUE[d]) : [], t = styleTrend(null); if (vals.length) fp('Their style values ' + vals.join(' and ') + (t ? '. Over their last ' + t.n + ' games: about ' + t.sound.toFixed(1) + ' moves a game of their kind that held up, ' + t.over.toFixed(1) + ' that went too far' : '') + '.'); } catch (e) { }
  if (R.CA && R.CA.list.length && /what should i|work on|improve|plan|train|study|why do i|keep (?:losing|making)/.test(t)) f('Why their mistakes happen (vs peers): ' + R.CA.list.slice(0, 3).map(x => x.title + ': ' + x.ev).join(' | '));
  // recent form
  const recent = R.list.slice().sort((a, b) => (b.meta.endTime || 0) - (a.meta.endTime || 0));
  const last5 = recent.slice(0, 5).map(r => r.meta.result);
  if (last5.length) fp('Last ' + last5.length + ' results, newest first: ' + last5.join(', ') + '.');
  const lossRun = last5.findIndex(r => r !== 'loss'); const losses = lossRun < 0 ? last5.length : lossRun;
  if (losses >= 3) d('They have lost ' + losses + ' in a row. Read the mood: acknowledge it, keep it light, one small fixable thing only.');
  // notebook
  const nb = s.notebook;
  if (nb.goals.length) fp('Their goals: ' + nb.goals.slice(-3).join('; ') + '.');
  if (nb.struggles.length) fp('What they said they struggle with: ' + nb.struggles.slice(-3).join('; ') + '.');
  if (nb.notes.length) fp('Other notes from earlier sessions: ' + nb.notes.slice(-4).join('; ') + '.');
  const hw = nb.homework.filter(h => !h.done);
  if (hw.length) { fp('Homework you set: ' + hw.map(h => h.text).join('; ') + '.'); if (s.chat.length && Date.now() - (s.lastSession || 0) > 3 * 3600e3) d('New session: you may ask, without pressure, whether the homework helped. If it was not done, that is fine: ask what would suit them better.'); }
  // feelings
  if (/tilt|frustrat|angry|annoy|sad|depress|hate|give up|quit|stress|nervous|anxious|scared|burn/.test(t)) { s.moodAt = Date.now(); out.intent = 'feelings'; d('They are telling you how they feel. Respond to that first, as a person, in your own manner, before any chess advice.'); }
  // owning up to a miss: the coach must not praise the plan that caused it
  if (/\b(?:didn'?t|did not|never) (?:see|notice|think|check|look)|\bi (?:missed|overlooked|forgot|blundered)\b/.test(t)) d('They say they missed something. Do not agree with or praise the plan that led to it. Say plainly what the miss cost, then give one habit that catches it next time: before every move, look at what is undefended and at the opponent\'s checks and captures.');
  const ans = answerCheck(text, s); if (ans) { out.intent = 'review'; out.ans = ans; d(ans.dir); }
  // topic retrieval
  if (/\bopening|repertoire|\be4\b|\bd4\b|sicilian|london|gambit/.test(t)) {
    out.intent = out.intent === 'feelings' ? out.intent : 'openings';
    const ops = Object.values(A.openings).filter(o => o.n >= 3).map(o => Object.assign({ pct: o.score / o.n }, o)).sort((a, b) => b.pct - a.pct);
    if (ops.length) f('Openings (score, games): best ' + ops.slice(0, 2).map(o => (o.color === 'w' ? 'White ' : 'Black ') + o.name + ' ' + pctS(o.pct) + ' of ' + o.n).join(', ') + '; worst ' + ops.slice(-2).map(o => (o.color === 'w' ? 'White ' : 'Black ') + o.name + ' ' + pctS(o.pct) + ' of ' + o.n).join(', ') + '. Opening accuracy ' + (M.you.opening != null ? M.you.opening.toFixed(1) : '–') + ' vs peers ' + (M.peers.opening != null ? M.peers.opening.toFixed(1) : '–') + '.');
    P && f('Openings Chess.com suggests for their row: ' + P.openings.join(', ') + '.');
  }
  if (/endgame|ending|convert|winning position/.test(t)) f('Endgame accuracy ' + (M.you.endgame != null ? M.you.endgame.toFixed(1) : '–') + ' vs peers ' + (M.peers.endgame != null ? M.peers.endgame.toFixed(1) : '–') + '; converted winning positions ' + pctS(M.you.conversion) + ' vs peers ' + pctS(M.peers.conversion) + '.');
  if (/\btime (?:trouble|pressure|scramble|management)|\bclock|\bflag|lost on time|\bblitz|\bbullet|\bplay(?:ing)? (?:too )?(?:fast|slow)/.test(t)) f('Accuracy with little time left ' + (M.you.lowTime != null ? M.you.lowTime.toFixed(1) : '–') + ' vs peers ' + (M.peers.lowTime != null ? M.peers.lowTime.toFixed(1) : '–') + '; lost on time ' + M.you.timeouts + ' times.');
  if (/tactic|puzzle|fork|pin|combination|sacrific/.test(t)) { const pf = R.PF.slice(0, 3); if (pf.length) f('Puzzle themes to drill: ' + pf.map(x => x.theme + ' (' + x.why + ')').join(' | ') + '.'); if (R.SP) f('Sacrifices: they play ' + (R.SP.you.perGame * 10).toFixed(1) + ' per 10 games (peers ' + (R.SP.peers.perGame * 10).toFixed(1) + '), ' + pctS(R.SP.you.sound) + ' of them sound.'); }
  if (/last game|my game|review|went wrong|lost|loss|blunder|mistake/.test(t) && recent.length) {
    out.intent = out.intent === 'feelings' ? out.intent : 'review';
    const g = /lost|loss/.test(t) ? (recent.find(r => r.meta.result === 'loss') || recent[0]) : recent[0];
    const mine = g.recs.filter(r => r.side === g.meta.userColor && !r.forced);
    const worst = mine.slice().sort((a, b) => b.loss - a.loss)[0];
    f('Game to discuss: ' + g.meta.result + ' vs ' + g.meta.oppName + ' (' + (g.meta.oppRating || '?') + '), ' + dateStr(g.meta.endTime) + '.' + (worst && worst.loss >= 8 ? ' Their biggest mistake: move ' + worst.fullmove + ' ' + worst.san + ' (' + worst.cls + ', winning chances ' + Math.round(worst.wpBefore) + '% → ' + Math.round(worst.wpAfter) + '%); better was ' + C.sanOf(worst.fen, worst.best) + '.' : ' No big mistakes in it.'));
    if (worst && worst.loss >= 8) { out.review = { g, m: worst }; out.card = { rows: [{ h: 'The moment', p: 'Move ' + worst.fullmove + ' vs ' + g.meta.oppName + ': you played ' + worst.san + ' (' + worst.cls + '); your winning chances went from ' + Math.round(worst.wpBefore) + '% to ' + Math.round(worst.wpAfter) + '%.' }] }; }
    if (worst && worst.loss >= 8) { out.show = { fen: worst.fen, orient: g.meta.userColor, arrows: [{ u: worst.uci, c: '#c8372d' }, { u: worst.best, c: '#3a8a3a' }], caption: 'Move ' + worst.fullmove + ': you played ' + worst.san + ' (red); the engine preferred ' + C.sanOf(worst.fen, worst.best) + ' (green).' }; d('A board with this position is shown under your reply. Ask what they were thinking before you explain.'); }
  }
  // (not bare "next" or "plan": "next time I'd play c5" or "my plan was..." are about a position, not a training plan)
  if (/what should i|work on|\bimprove|training plan|study plan|make (?:me )?a plan|\btrain(?:ing)?\b|\bstudy\b|what (?:do|should) i (?:do|work) next|what next|next step/.test(t)) { out.intent = out.intent === 'feelings' ? out.intent : 'plan'; const g = typeof layerGaps === 'function' && R.layer ? layerGaps(C.layerFor(R.layer.id), R) : []; if (g.length) f('Skills their row relies on where they trail peers: ' + g.map(x => x.label).join(', ') + '.'); d('Give one concrete next step and, if it fits, set it as homework (end with a line HOMEWORK: ...).'); }
  // capture facts the player states about themself (kept in the notebook)
  const m1 = /\b(?:my goal is|i want to|i'd like to|i would like to)\s+([^.!?]{3,120})/i.exec(text || ''); if (m1) nb.goals.push(m1[1].trim());
  const m2 = /\bi (?:struggle|have trouble|keep|always|can't|cannot)\s+([^.!?]{3,120})/i.exec(text || ''); if (m2) nb.struggles.push(m2[0].trim());
  const m3 = /\bi (?:have|only have|can do)\s+(\d+[^.!?]{0,40}(?:hour|minute|day|week)[^.!?]{0,40})/i.exec(text || ''); if (m3) nb.notes.push('time available: ' + m3[1].trim());
  for (const k of ['goals', 'struggles', 'notes']) nb[k] = [...new Set(nb[k])].slice(-8);
  // teaching a concept: the player asks about a theme by name, or says "how?" / "yes" / "explain" right after the
  // coach raised one. The Analyst supplies the concept, the habit, and an example from their own games.
  if (out.intent !== 'feelings' && !out.ans) {
    const tc = teachTopic(text, s);
    if (tc) {
      const T = teachCard(tc, R);
      if (T) {
        out.intent = 'teach'; out.teach = T; out.card = T.card; if (T.show) out.show = T.show;
        // a lesson is about this one idea: drop topic facts picked up by keywords, keep only mood warnings
        out.facts = out.facts.filter(x => out.profile.includes(x)); out.directions = out.directions.filter(x => /tilt|in a row|how they feel/i.test(x));
        T.facts.forEach(f); T.dirs.forEach(d);
      }
    }
  }
  // a chess word they ask about
  if (!out.teach && !out.card && /\b(?:what|whats|what's|mean|meaning|explain|define)\b/.test(t)) {
    const term = C.findTerm(text), d = term && C.explainTerm(term);
    if (d) { out.intent = 'term'; out.card = { rows: [{ h: d.term.charAt(0).toUpperCase() + d.term.slice(1), p: d.text }] }; out.facts = out.facts.filter(x => out.profile.includes(x)); }
  }
  // "did I need to worry?", "is my king safe?", "what do they threaten?" about the position on the board
  const posFen = talkPosition(s);
  if (!out.card && posFen && /worry|worried|threat|threaten|danger|safe|attack(?:ing)? me|is my king/.test(t)) {
    const S = C.scan(posFen); out.intent = 'scan'; out.card = { rows: [{ h: 'On the board', p: C.scanText(S, { mine: true }) }] };
  }
  out.plan = replyPlan(out.intent, PR);
  saveCoach(s);
  return out;
}

// Which theme the player wants taught: named in their message, or raised by the coach just before a short follow-up.
function teachTopic(text, s) {
  const t = (text || '').toLowerCase();
  // every theme with the phrases it goes by ("Zugzwang/Zwischenzug" -> zugzwang, zwischenzug), longest names first
  const phr = n => n.toLowerCase().split('/').map(w => w.trim()).filter(w => w.length > 2 && w !== 'check' && w !== 'double attack');
  const names = Object.keys(C.THEMES).sort((a, b) => b.length - a.length);
  const has = (txt, n) => phr(n).some(w => new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 's?\\b').test(txt));
  const named = names.find(n => has(t, n));
  if (named && /\b(?:what|how|why|explain|teach|show|learn|mean|example|get better|improve)\b/.test(t)) return named;
  if (!/^\W*(?:y(?:es|eah|ep|up)?\b|sure|ok(?:ay)?\b|please|go on|tell me|show me|how\b|explain|teach me|i want to know|what do you mean|what is|why)/i.test(t.trim())) return null;
  const prev = s.chat.slice(0, -1).reverse().find(m => m.who === 'co' && m.text);
  return prev ? names.find(n => has(prev.text.toLowerCase(), n)) || null : null;
}
function teachCard(theme, R) {
  const th = C.THEMES[theme]; if (!th) return null;
  const facts = [], rows = [{ h: 'The idea', p: th[0] }];
  const dirs = [];
  let show = null;
  if (R) {
    const ex = [];
    for (const g of R.list) for (const r of g.recs) if (r.side === g.meta.userColor && r.opp && r.opp.themes.includes(theme)) ex.push({ g, r });
    ex.sort((a, b) => (b.g.meta.endTime || 0) - (a.g.meta.endTime || 0));
    const miss = ex.find(x => !x.r.opp.found), hit = ex.find(x => x.r.opp.found), pick = miss || hit;
    if (ex.length) facts.push('In their analysed games this came up ' + ex.length + ' times; they found it ' + ex.filter(x => x.r.opp.found).length + ' times.');
    if (pick) {
      const { g, r } = pick, e = g.evals && g.evals[r.i], best = C.sanOf(r.fen, r.best);
      let why = '';
      try { const W = C.whyWins(r.fen, (e && e.pv) || [r.best], r.side); if (W && W.kind !== 'none') { why = C.winSay(W, r.side); facts.push('Verified on the board, about their example: ' + why + '.'); } } catch (x) { }
      const line = C.annotateLine(r.fen, (e && e.pv) || [r.best], 6);
      rows.push({ h: 'In your game', p: 'vs ' + g.meta.oppName + ' (' + dateStr(g.meta.endTime) + '), move ' + r.fullmove + ': ' + (r.opp.found ? 'you found it with ' + r.san : 'you played ' + r.san + ' and missed it; the move was ' + best) + '. ' + (why ? why.charAt(0).toUpperCase() + why.slice(1) + '.' : line + '.') });
      show = { fen: r.fen, orient: g.meta.userColor, arrows: (r.opp.found ? [] : [{ u: r.uci, c: '#c8372d' }]).concat([{ u: r.best, c: '#3a8a3a' }]), caption: theme + ': move ' + r.fullmove + ' vs ' + g.meta.oppName + (r.opp.found ? ', where you found ' + best + '.' : '. You played ' + r.san + ' (red); ' + best + ' (green) was the ' + theme.toLowerCase().split('/')[0] + '.') };
    } else facts.push('No example of it in their analysed games yet, so there is no board this time.');
  }
  rows.push({ h: 'The habit', p: th[1] });
  // the question at the end is the app's, about the real move: small models copy examples and get moves wrong
  const key = show ? (rows[1].p.match(/(?:with|was) ([^ .;]+)/) || [])[1] : null;
  const ask = { 'Pin': 'which piece is pinned, and to what?', 'Fork / Double Attack': 'which two pieces does it hit?', 'Skewer': 'what stands behind the piece it attacks?', 'Discovered Attack/Check': 'whose line opens up, and what does it hit?', 'Hanging Piece': 'what was left undefended?', 'Zugzwang/Zwischenzug': 'what was the "automatic" move, and why does this one come first?', 'Back Rank': 'where can the king go?', 'Removal of the Defender': 'what was that piece defending?', 'Trapped Piece': 'where can the piece go?' }[theme] || 'what does it threaten?';
  rows.push(key ? { h: 'Your turn', p: 'Look at the board: after ' + key + ', ' + ask } : { h: 'Your turn', p: 'Where do you think this could turn up in your own games?' });
  dirs.push('The card under your reply teaches ' + theme + ' and ends with a question for them. Write one or two short sentences in your own voice about why this idea matters for them. Do not ask a question yourself, do not repeat their question, and do not explain the chess.');
  return { theme, facts, dirs, show, concept: th[0], habit: th[1], card: { rows } };
}

/* ---- the Coach ---- */
function coachSystem(c, P) {
  // how this coach thinks at the board: captured from the real decisions of the players behind its style (minds.js)
  const mind = C.mindOf && P ? C.mindOf(P.id) : null;
  return ['You are ' + c.name + ', ' + c.title + ', a chess coach character in the Chess Lens app. You are an original character, not a real player, and never speak for real people. ' + c.born,
    'Your manner: ' + c.temper + ' ' + c.voice,
    'How you teach: ' + c.method + ' You keep pushing the player to: ' + c.pushes.join('; ') + '.',
    mind ? 'How you think at the board: ' + mind.say : '',
    'How you judge moves: ' + (c.grading ? c.grading.note : ''),
    'How to answer:',
    '- The chess you state comes only from the VERIFIED POINTS in the note: they were checked on the board. Say them in your own words and voice. Never add a reason, move, square or number that is not in the note.',
    '- If no point answers their question, say so plainly, and say what you could check for them instead.',
    '- Talk to the player as "you"; "their" pieces are the opponent\'s.',
    '- Start from what they were trying to do, credit what was right, and explain any chess word you use.',
    '- Speak, do not list: a short paragraph, at most one question back. Homework, if any, goes on its own last line starting HOMEWORK:.'].filter(Boolean).join('\n');
}
// The brief is written about the player ("their"); the built-in coach speaks to them ("your").
function toYou(x) {
  return (x || '').replace(/^Weaknesses: /, 'Where you trail your peers: ').replace(/^Strengths: /, 'Where you beat your peers: ').replace(/^Game to discuss: /, 'Your game: ')
    .replace(/^Why their mistakes happen \(vs peers\): /, 'Why your mistakes happen: ').replace(/^Skills their row relies on where they trail peers: /, 'Skills your style needs where you trail your peers: ')
    .replace(/\bTheir\b/g, 'Your').replace(/\btheir\b/g, 'your').replace(/\bThey\b/g, 'You').replace(/\bthey\b/g, 'you');
}
const lcFirst = x => x ? x.charAt(0).toLowerCase() + x.slice(1) : x;
function builtinReply(c, B, text) {
  const r0 = builtinReply0(c, B, text);
  return /\?\s*$/.test(r0) || /HOMEWORK:/.test(r0) || (B.intent === 'thought' && B.say) || (B.card && B.intent === 'teach') || B.intent === 'walk' ? r0 : r0 + ' Does that make sense? Ask me anything about it.';
}
function builtinReply0(c, B, text) {
  const name = c.name, facts = B.facts, push = c.pushes[(coachState().chat.length / 2 | 0) % c.pushes.length];
  const pick = re => toYou(facts.find(x => re.test(x)));
  if (B.intent === 'thought' && B.say) return B.say;
  if (B.intent === 'term') return 'Here is what it means. Want me to show it in one of your games?';
  if (B.intent === 'scan') return 'Here is what I see on the board.';
  if (B.intent === 'compare') return 'Here is the difference between the two.';
  if (B.intent === 'walk') return text && !/^About move|^Can we talk/.test(text) ? 'Noted. In built-in mode I can\'t talk it through freely, so check your answer against the board: play out both lines until the difference is obvious to you. Ask me about a specific move if something still doesn\'t add up.' : 'Ask me anything about that moment: a move, a word, or why the gap is so big.';
  if (B.intent === 'greet') return 'Good to see you. What do you want to work on today?';
  if (B.intent === 'thought') {
    const dd = B.directions[0] || '';
    if (/A board is shown/.test(dd)) return 'I\'ve been looking at a position and I want your opinion. What would you play here, and why? Write the move in the box.';
    return toYou(dd.replace(/^(Share your opinion of their|Bring up, unprompted, the thing you keep noticing:|Tell them, in your own style, about their clearest strength:|Ask about this homework from|Ask them, out of genuine curiosity,|Ask how)/, m => ({ 'Share your opinion of their': 'Something on my mind: your', 'Bring up, unprompted, the thing you keep noticing:': 'Something I keep noticing:', 'Tell them, in your own style, about their clearest strength:': 'Credit where it\'s due:', 'Ask about this homework from': 'About that homework from', 'Ask them, out of genuine curiosity,': 'I\'m curious:', 'Ask how': 'Tell me how' })[m] || m));
  }
  if (B.intent === 'checkin') {
    const st = coachState(), P = st.player || {}, pd = st.pending || {}, gm = pd.games || { n: 0, w: 0, l: 0 };
    const bits = [(pd.away > 4 * 86400e3 ? 'Good to see you back. ' : '') + 'Since we last talked you played ' + gm.n + ' games: ' + gm.w + ' won, ' + gm.l + ' lost.'];
    if (P.streak <= -3) bits.push('That is ' + (-P.streak) + ' losses in a row. ' + c.afterLoss);
    else if (P.streak >= 3) bits.push(P.streak + ' wins in a row. Good. Now we raise the bar.');
    if (P.lateGames >= 3) bits.push('Several of those were after midnight. Sleep is training too.');
    const hwLine = B.directions.find(x => /^Homework result/.test(x)); if (hwLine) bits.push(hwLine.replace(/^Homework result: /, 'Your homework ').replace(/ Tell them\.$/, ''));
    return bits.join(' ') + ' How are you feeling about your chess right now?';
  }
  if (B.idea && B.intent !== 'feelings') {
    const I = B.idea, r = Math.round, gap = I.wpBest - I.wpMove;
    const gmSay = B.ans ? (B.ans.kind === 'same' ? 'That\'s exactly what ' + B.ans.gm + ' played. ' : B.ans.gm + ' played ' + B.ans.playedSan + ' here. ') : '';
    const pre = I.recalled ? 'Reading your message again: you suggested ' + I.san + '. ' : '';
    if (I.err) return pre + gmSay + 'I couldn\'t get the engine to check ' + I.san + ' just now (it may be busy with an analysis). Ask me again in a moment, or try it on the board in the Analyse tab.';
    const head = ideaHead(I);
    // the reasons, as checked on the board (src/reason.js); the bare lines only when nothing was verified
    const why = (B.claims || []).slice(0, 2).map(c => { const t = c.say.replace(/\.\s*$/, ''); return (/^[a-h](x[a-h])?[1-8]/.test(t) ? t : t.charAt(0).toUpperCase() + t.slice(1)) + '.'; }).join(' ');
    return pre + gmSay + head + (why ? ' ' + why : (I.line ? ' What the engine expects: ' + I.line + '.' : '') + (!I.same && gap > 3 && I.bestLine ? ' Its line with ' + I.bestSan + ': ' + I.bestLine + '.' : '')) + ' Look again: what does your opponent want to do after ' + I.san + '?';
  }
  if (B.ans && B.intent !== 'feelings') return (B.ans.kind === 'same' ? 'That\'s exactly what ' + B.ans.gm + ' played. ' : B.ans.kind === 'alt' ? B.ans.gm + ' played ' + B.ans.playedSan + ', but ' + B.ans.san + ' is about as good. ' : B.ans.gm + ' played ' + B.ans.playedSan + '; the engine rates ' + B.ans.san + ' lower. ') + 'Why did you choose ' + B.ans.san + '?';
  if (B.noBoard) return 'I can\'t see that position, so I can\'t check the move for you yet. Tap "Go over my last loss" and I\'ll put the board up, or tell me: which game and move number was it?';
  if (B.intent === 'feelings') return '(' + name + ' ' + lcFirst(c.afterLoss) + ') ' + (pick(/^Last/) || '') + ' One thing for the next game: ' + lcFirst(push) + '.';
  if (B.intent === 'teach' && B.teach) return 'Here\'s how ' + ({ 'Zugzwang/Zwischenzug': 'the in-between move (zwischenzug)', 'Discovered Attack/Check': 'a discovered attack', 'Fork / Double Attack': 'a fork' }[B.teach.theme] || B.teach.theme.split('/')[0].trim().toLowerCase()) + ' works' + (B.show ? ', with a moment from one of your own games.' : '. When it comes up in one of your games, I\'ll show you on the board.');
  if (B.intent === 'review' && B.card) return 'Let\'s look at the moment that cost you the most in that game. Before I say anything: what were you thinking there?';
  if (B.intent === 'review') return (pick(/^Game to discuss/) || 'I need an analysed game to look at.') + ' What were you thinking at that moment?';
  if (B.intent === 'openings') return (pick(/^Openings/) || 'I don\'t have enough games per opening yet.') + ' ' + (pick(/^Openings Chess.com/) || '');
  if (B.intent === 'plan') {
    const foc = B.focus, th = foc && foc.key.startsWith('theme_') ? foc.key.slice(6) : null;
    const task = th ? 'Solve 15 "' + th + '" puzzles on Chess.com this week, then play as normal' : foc ? 'In your next 10 games, whenever ' + foc.label.toLowerCase() + ' comes up, stop and check the opponent\'s best reply before you move' : push;
    return (pick(/^Weaknesses/) || '') + ' ' + (pick(/^Skills their row/) || '') + (foc ? ' The one to fix first: ' + foc.label + '.' : '') + ' ' + push + '.\nHOMEWORK: ' + task;
  }
  const wk = facts.find(x => /^Weaknesses: /.test(x)), st = facts.find(x => /^Strengths: /.test(x));
  const one = x => x.replace(/^\w+: /, '').split('; ')[0].replace(/\.$/, '');
  return 'In built-in mode I answer from your analysis rather than chatting freely, so I may have missed what you meant.' + (st ? ' Your clearest strength: ' + one(st) + '.' : '') + (wk ? ' Your biggest gap: ' + one(wk) + '.' : '') + ' ' + push + '. Want to go over your last loss, your openings, or what to work on next?';
}
// One line per coach reply saying what it was about, so a finished conversation can be summarised without a model.
function topicOf(B, text, opening) {
  if (B.idea) return 'your idea ' + B.idea.san + (B.idea.err ? '' : ' (engine: ' + ideaVerdict(B.idea) + (B.idea.same ? '' : ', it preferred ' + B.idea.bestSan) + ')');
  if (opening) return opening.greet ? 'a hello' : opening.thought ? opening.reasons[0] : 'a check-in on your recent games';
  if (B.thoughtWhy) return B.thoughtWhy;
  if (B.intent === 'review') { const g = B.facts.find(f => /^Game to discuss/.test(f)); return g ? g.replace(/^Game to discuss: /, 'your game: ').split(/\.\s/)[0] : 'a game review'; }
  if (B.intent === 'teach' && B.teach) return 'how ' + B.teach.theme + ' works';
  if (B.intent === 'plan') return 'what to work on next' + (B.focus ? ' (' + B.focus.label + ')' : '');
  if (B.intent === 'openings') return 'your openings';
  if (B.intent === 'feelings') return 'how your chess felt';
  if (B.noBoard) return 'a move, with no board on screen';
  return text ? '"' + text.slice(0, 70).trim() + (text.length > 70 ? '…' : '') + '"' : '';
}
// Close the current conversation: keep a one-line summary in the notebook (the coach reads the last few) and clear
// the chat, so each visit starts fresh instead of scrolling through old talk.
function archiveChat(s) {
  const said = s.chat.filter(m => m.who === 'me' && m.text);
  if (said.length) {
    const topics = [...new Set(s.chat.filter(m => m.who === 'co' && m.topic).map(m => m.topic))];
    const about = topics.length ? topics : said.slice(0, 3).map(m => '"' + m.text.slice(0, 60).trim() + (m.text.length > 60 ? '…' : '') + '"');
    const hw = s.chat.map(m => /^HOMEWORK:\s*(.+)$/m.exec(m.text || '')).filter(Boolean).map(x => x[1].trim());
    const at = (s.chat[0] && s.chat[0].at) || Date.now();
    const day = new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    s.notebook.past = (s.notebook.past || []).concat([{ at, text: day + ': talked about ' + about.slice(0, 5).join('; ') + (hw.length ? '. Homework set: ' + hw.slice(-2).join('; ') : '') + '.' }]).slice(-10);
  }
  s.chat = []; s.openQuestion = null;
}
// A new page visit (tab closed and opened again) starts a new conversation. sessionStorage lasts as long as the tab.
(function newVisitNewConversation() {
  try {
    let id = sessionStorage.getItem('cl_visit'); if (!id) { id = String(Date.now()); sessionStorage.setItem('cl_visit', id); }
    const s = coachState();
    if (s.visit !== id) { if (s.chat.length) archiveChat(s); s.visit = id; saveCoach(s); }
  } catch (e) { }
})();
// Facts are written about the player ("they played..."), verified points as said to the player ("you", with "they" for
// the opponent). Small models mix the two up, so in the note the facts name the player outright.
const aboutPlayer = x => (x || '').replace(/\bThey\b/g, 'The player').replace(/\bthey\b/g, 'the player').replace(/\bTheir\b/g, 'The player\'s').replace(/\btheir\b/g, 'the player\'s').replace(/\bthem\b/g, 'the player').replace(/\bthemself\b/g, 'themself');
function briefText(B, known) {
  const facts = (known ? B.facts.filter(x => !known.has(x)) : B.facts).map(aboutPlayer);
  const card = B.card ? '\nThe app shows the player a card under your reply, with the board (do not repeat it, re-explain it or change its moves):\n' + B.card.rows.map(r => '  ' + r.h + ': ' + (r.p.length > 220 ? r.p.slice(0, 220) + '…' : r.p)).join('\n') : '';
  const pts = (B.claims || []).slice(0, 6);
  const verified = pts.length ? '\nVERIFIED POINTS (checked on the board; the only chess reasons you may state; written as you would say them to the player: "you" is the player, "they" is the opponent):\n' + pts.map((c, i) => '[' + (i + 1) + '] ' + c.say.replace(/\.\s*$/, '') + '.').join('\n') : B.card ? '\nVERIFIED POINTS: only what the card below shows.' : '\nVERIFIED POINTS: none. Do not explain any chess position or move in this reply.';
  return '[Analyst note for this reply, private]' + verified + (B.habit ? '\nThe habit to give them (as you would say it to the player): ' + B.habit : '') + (facts.length ? '\nFacts about the player:\n- ' + facts.join('\n- ') : '') + card + (B.directions.length ? '\nDirections:\n- ' + B.directions.join('\n- ') : '') + (B.plan ? '\nReply plan (private: follow it in order, one or two sentences per step, but write it as natural speech, with no numbers, lists or bold):\n' + B.plan.map((p, i) => (i + 1) + ') ' + p).join('\n') : '');
}
/* ---- the model's memory of this conversation ----
   The model keeps what it has already read (its "KV cache") between replies, but only if the next request starts
   with exactly the same text. So the conversation is kept here word for word: the system prompt (the coach, plus
   a player file written once when the conversation starts) and every message as it was actually sent, including
   the model's own raw output. Each reply then only reads the new message: on a laptop that is about a second
   instead of ten. When the transcript outgrows the context, old Analyst notes and the oldest turns are dropped
   once, in one go (that reply reads everything again). */
const estTokens = x => Math.ceil((x || '').length / 3.2);
function coachConvo(tc, B, s, opening) {
  const first = s.chat[0], key = tc.L.id + '|' + (COACH.model && COACH.model.id) + '|' + (first ? first.at : 0);
  const cv = COACH.convo;
  if (cv && cv.key === key) return cv;
  const prof = B.profile || [];
  const sys = coachSystem(tc.c, tc.L.personality) + (prof.length ? '\n\nPLAYER FILE (from the Analyst, as of the start of this conversation):\n- ' + prof.map(aboutPlayer).join('\n- ') : '');
  // messages already in this conversation (before the one being answered), as plain text
  const prior = s.chat.slice(0, opening ? -1 : -2).filter(m => m.text);
  const msgs = prior.map(m => ({ role: m.who === 'me' ? 'user' : 'assistant', content: m.who === 'me' ? '[The player]\n' + m.text : m.text.replace(/\n\((?:The AI model|[^()]*'s AI model)[^]*$/, '') }));
  return (COACH.convo = { key, sys, msgs, known: new Set(prof) });
}
const stripNote = c => c.replace(/\n\n\[Analyst note[^]*$/, '');
function fitConvo(cv, userMsg, lim) {
  const size = () => estTokens(cv.sys) + estTokens(userMsg.content) + cv.msgs.reduce((a, m) => a + estTokens(m.content) + 6, 0);
  const cap = lim.ctx - lim.out - 96;
  if (size() <= cap) return;
  // the cache is lost for this reply either way, so make real room: old notes first, then the oldest turns
  cv.msgs = cv.msgs.map((m, i) => m.role === 'user' && i < cv.msgs.length - 2 ? { role: 'user', content: stripNote(m.content) } : m);
  while (cv.msgs.length && size() > cap * 0.6) cv.msgs.splice(0, cv.msgs[0].role === 'user' && cv.msgs[1] && cv.msgs[1].role === 'assistant' ? 2 : 1);
  if (size() > cap) cv.sys = cv.sys.replace(/\n\nPLAYER FILE[^]*$/, ''), cv.known = new Set(); // phones after a crash: the per-reply note carries the facts
}
// Speed of the last reply: time until the first word, and words per second. Shown under Status, and used to
// suggest a bigger or smaller model for this device.
function noteSpeed(usage, t0, tFirst, tEnd, pieces, cv) {
  const ex = usage && usage.extra;
  const sp = {
    model: COACH.model && COACH.model.id, at: Date.now(),
    first: ex && ex.time_to_first_token_s != null ? ex.time_to_first_token_s : tFirst ? (tFirst - t0) / 1000 : null,
    tps: ex && ex.decode_tokens_per_s ? ex.decode_tokens_per_s : tFirst && pieces > 1 ? (pieces - 1) / ((tEnd - tFirst) / 1000) : null,
    read: usage ? usage.prompt_tokens : null, turns: cv.msgs.length / 2
  };
  COACH.speed = sp;
  const all = LS.get('coachSpeed', {}) || {}; const o = all[sp.model] || { n: 0, tps: 0 };
  // a reply written while the tab was in the background runs slower than it would in front: don't judge the device by it
  if (sp.tps && !document.hidden && !COACH.hiddenDuring) { o.tps = (o.tps * Math.min(o.n, 9) + sp.tps) / (Math.min(o.n, 9) + 1); o.n++; all[sp.model] = o; LS.set('coachSpeed', all); }
  updCoachStatus();
}
function speedNote() {
  const sp = COACH.speed; if (!sp || COACH.status !== 'ready') return '';
  return 'Last reply started after ' + (sp.first != null ? sp.first.toFixed(1) : '?') + ' s' + (sp.tps ? ' and wrote about ' + Math.round(sp.tps * 0.75) + ' words a second' : '') + '.';
}
// After a few replies on this device: is the model too slow, or is there room for a bigger (better) one?
function sizeAdvice() {
  const m = COACH.model; if (!m || m.cpu || COACH.status !== 'ready') return '';
  const o = (LS.get('coachSpeed', {}) || {})[m.id]; if (!o || o.n < 3) return '';
  const i = COACH_MODELS.findIndex(x => x.id === m.id), up = COACH_MODELS[i + 1], down = COACH_MODELS[i - 1];
  if (o.tps >= 32 && up && !(COACH.dev && COACH.dev.mobile && up.gb > 2)) return 'This device runs ' + m.label.split(' (')[0] + ' fast (about ' + Math.round(o.tps * 0.75) + ' words a second). ' + up.label.split(',')[0] + ' teaches noticeably better and should still keep up here: pick it below.';
  if (o.tps < 7 && down && !down.cpu) return 'Replies are slow on this device (about ' + Math.round(o.tps * 0.75) + ' words a second). ' + down.label.split(',')[0] + ' would be quicker: pick it below.';
  return '';
}
// While the coach is still answering, what you send waits its turn (shown under the chat) instead of being dropped.
async function coachSay(text, opening) {
  const tc = theCoach(); if (!tc) return;
  if (COACH.busy) { if (text && !opening) { (COACH.queue = COACH.queue || []).push({ text, context: COACH.context || null }); COACH.context = null; renderCoachLog(); } return; }
  COACH.busy = true;
  try { await coachSay0(tc, text, opening); }
  finally {
    COACH.busy = false; const next = (COACH.queue || []).shift(); renderCoachLog();
    if (next) { COACH.context = next.context; coachSay(next.text); }
  }
}
async function coachSay0(tc, text, opening) {
  const s = coachState();
  if (!s.chat.length || Date.now() - (s.lastSession || 0) > 3 * 3600e3) s.sessions++;
  if (!opening) { s.chat.push({ who: 'me', text, at: Date.now() }); saveCoach(s); renderCoachLog(); }
  // a move they suggest for the position on the board gets checked by Stockfish before the brief is written
  let idea = null, cmpCard = null;
  if (!opening) {
    const fen0 = talkPosition(s), ms = fen0 ? movesInText(text, fen0) : [];
    if (ms.length >= 2 && ms[0].san !== ms[1].san) {
      try {
        const ua = ms[0].from + ms[0].to + (ms[0].promotion || ''), ub = ms[1].from + ms[1].to + (ms[1].promotion || '');
        const A = await afterMove(fen0, ua, 13), Bm = await afterMove(fen0, ub, 13);
        const [worse, better] = A.cp <= Bm.cp ? [A, Bm] : [Bm, A];
        const cmp = await C.compareMovesAsync(fen0, worse, better, Engine), card = C.lessonCard(cmp, C.lensFor(tc.L.personality, tc.c), null);
        if (Math.abs(A.cp - Bm.cp) < 50) card.rows = [{ h: 'About the same', p: 'Both keep you ' + C.stateWords(better.cp) + '. Pick the one that fits your plan.' }, { h: cmp.mine.san, p: cmp.mine.line + '.' }, { h: cmp.better.san, p: cmp.better.line + '.' }];
        else { card.rows[0].h = cmp.mine.san + ', the weaker one'; card.rows[1].h = cmp.better.san + ', the better one'; }
        cmpCard = { claims: C.voiced(cmp.u), me: fen0.split(' ')[1], card: { rows: card.rows }, show: { fen: fen0, orient: fen0.split(' ')[1], arrows: [{ u: worse.uci, c: '#c8372d' }, { u: better.uci, c: '#3a8a3a' }], caption: cmp.better.san + ' (green) against ' + cmp.mine.san + ' (red).' } };
      } catch (e) { }
    }
    if (!cmpCard) { try { idea = await moveIdea(text, s); } catch (e) { } }
  }
  let rereadMiss = false;
  if (!opening && !idea && /\bagain\b|re-?read|my (?:last |previous |earlier )?(?:message|analysis|idea|move|reasoning)|what i (?:said|wrote|meant)/i.test(text)) {
    const em = earlierMoveMsg(s);
    if (em) { try { idea = await moveIdea(em.text, em.st); if (idea) idea.recalled = em.text; } catch (e) { } }
    else rereadMiss = s.chat.slice(-12).some(m => m.who === 'me' && /\b[a-h][1-8]\b/.test(m.text || ''));
  }
  const B = analystBrief(opening ? '' : text);
  if (B.review) { try { await reviewMoment(B, tc); } catch (e) { } }
  if (cmpCard) { B.intent = 'compare'; B.card = cmpCard.card; B.show = cmpCard.show; B.claims = cmpCard.claims; B.meCheck = cmpCard.me; B.plan = replyPlan('compare', coachState().player); }
  if (idea) { const F = ideaFacts(idea); B.idea = idea; B.claims = idea.claims || []; B.meCheck = idea.fen.split(' ')[1]; B.fenCheck = idea.fen; B.facts.push(...F.facts); B.directions.unshift(...F.dirs); if (B.intent !== 'feelings') { B.intent = 'idea'; B.plan = replyPlan('idea', coachState().player); B.directions = B.directions.filter(x => !/HOMEWORK/.test(x)); } }
  else if (!opening && (rereadMiss || /\b[a-h][1-8]\b|\b[KQRBN]x?[a-h][1-8]|\bO-O/.test(text)) && !talkPosition(coachState()) && B.intent === 'general') { B.noBoard = true; B.directions.unshift('They name moves, but no position is on the board in this conversation, so you cannot check them. Do not judge the moves. Ask which game and move it was, or suggest they tap "Go over my last loss" so the position comes up.'); }
  if (!opening && !idea && B.intent === 'general' && /on your mind|what are you thinking|what do you (?:want|wanna) to talk|anything (?:new|to tell)|^\W*(?:hi|hey|hello|yo|g'?day|morning|evening)\b/i.test(text)) {
    const R0 = ensureReport(), t = R0 ? coachAgenda(R0, coachState(), tc) : null;
    if (t) { B.intent = 'thought'; B.say = t.say || null; B.thoughtWhy = t.reasons[0]; B.facts.unshift('They asked what is on your mind. You picked: ' + t.reasons[0] + '.'); B.directions = t.directions.concat(B.directions); B.plan = replyPlan('thought', coachState().player); if (t.show) B.show = t.show; if (t.question) { const sq = coachState(); sq.openQuestion = t.question; saveCoach(sq); } }
  }
  if (COACH.context) { const walk = COACH.context.kind === 'walk'; B.facts = B.facts.filter(x => !/^Game to discuss/.test(x)); B.facts.unshift(...COACH.context.facts); B.claims = COACH.context.claims || []; B.habit = COACH.context.habit || null; if (COACH.context.show) { B.fenCheck = COACH.context.show.fen; B.meCheck = COACH.context.show.orient; } B.show = COACH.context.show; B.card = null; B.intent = walk ? 'walk' : 'review'; B.plan = replyPlan(B.intent, coachState().player); COACH.context = null; }
  if (opening) { if (opening.show) B.show = opening.show; if (opening.question) { const sq = coachState(); sq.openQuestion = opening.question; saveCoach(sq); } B.intent = opening.greet ? 'greet' : opening.thought ? 'thought' : 'checkin'; B.say = opening.say || null; B.facts.unshift('Why you are opening the conversation: ' + opening.reasons.join('; ') + '.'); B.directions = opening.directions.concat(B.directions); B.plan = replyPlan(B.intent, coachState().player); }
  if (COACH.context) B.card = null; // a played game's debrief has its own facts
  if (B.card && (B.intent === 'teach' || B.intent === 'review')) B.plan = replyPlan(B.intent + '-card', coachState().player);
  if (B.claims && B.claims.length && C.rankClaims) B.claims = C.rankClaims(B.claims, tc.L.id);
  if (!B.fenCheck && B.show) { B.fenCheck = B.show.fen; B.meCheck = B.show.orient; }
  const s2 = coachState(); s2.lastSession = Date.now();
  const entry = { who: 'co', text: '', at: Date.now(), show: B.show || null, card: B.card || null, topic: topicOf(B, text, opening) };
  s2.chat.push(entry); saveCoach(s2);
  renderCoachLog();
  let finish = null;
  for (let attempt = 0; ; attempt++) {
  let got = 0, promptChars = 0, gen = COACH.gen; finish = null;
  try {
    if (COACH.status === 'ready' && COACH.engine) {
      entry.text = '';
      const cpu = COACH.model && COACH.model.cpu, lim = coachLimits();
      const cv = coachConvo(tc, B, s2, opening);
      const frame = framed(B);
      const userMsg = { role: 'user', content: frame ? '[The player]\n' + text + '\n\n[Private] The app will add the checked chess explanation right after your words. Write only one or two short sentences, in your own voice as ' + tc.c.name + ', that react to what the player said and lead into it. Do not mention any move, square, piece, number or chess reason.' : (opening ? '[The player has just opened the Coach tab. You speak first.]' : '[The player]\n' + text) + '\n\n' + briefText(B, cv.known) + '\n\nNow reply to the player as ' + tc.c.name + '.' };
      fitConvo(cv, userMsg, lim);
      const messages = [{ role: 'system', content: cv.sys }].concat(cv.msgs, [userMsg]);
      promptChars = messages.reduce((a, m) => a + m.content.length, 0);
      // when a card carries the chess, the coach only frames it: a short reply, sooner
      // low temperature: the coach voices checked points, it does not improvise chess. A little warmth for small talk.
      const temp = ['feelings', 'greet', 'thought', 'checkin'].includes(B.intent) ? 0.5 : 0.3;
      const req = { messages, stream: true, temperature: temp, max_tokens: frame ? 70 : B.card ? Math.min(lim.out, 220) : lim.out };
      if (COACH.model && COACH.model.qwen) req.extra_body = { enable_thinking: false };
      if (!cpu) req.stream_options = { include_usage: true };
      const t0 = performance.now(); let tFirst = 0, raw = '', usage = null; COACH.hiddenDuring = document.hidden;
      const onVis = () => { if (document.hidden) COACH.hiddenDuring = true; }; document.addEventListener('visibilitychange', onVis);
      gen = COACH.gen;
      const firstMs = cpu ? 300e3 : COACH.dev && COACH.dev.mobile ? 150e3 : 120e3, gapMs = cpu ? 90e3 : 60e3;
      inflight(COACH.model, got ? 'writing a reply' : 'reading the prompt');
      const chunks = guarded(await untilAnswer(cpu ? COACH.engine.cpu.createChatCompletion(req) : COACH.engine.chat.completions.create(req), firstMs, 'starting'), firstMs, gapMs);
      for await (const ch of chunks) {
        const c0 = ch.choices && ch.choices[0], t = (c0 && c0.delta && c0.delta.content) || '';
        if (t) { if (!tFirst) { tFirst = performance.now(); inflight(COACH.model, 'writing a reply'); } got++; raw += t; entry.text = raw; updLastBubble(raw); }
        if (c0 && c0.finish_reason) finish = c0.finish_reason;
        if (ch.usage) usage = ch.usage;
      }
      // the exact text the model wrote goes back into the transcript, so next turn it can carry on from its memory
      document.removeEventListener('visibilitychange', onVis); inflight(null);
      if (frame) {
        // the opener must carry no chess at all; then the checked points, the habit and the question, word for word
        const opener = raw.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/^\s*\[[^\]\n]{3,60}\]\s*/, '').trim();
        // measured: small models slip chess judgments into even a one-line opener ("a weak attempt to create a
        // threat"), so an opener with any chess word in it is replaced by a plain one
        const clean = opener.length <= 260 && (opener.match(/[.!?](\s|$)/g) || []).length <= 2 && !(opener.match(SAN_RE) || []).length && !(opener.match(SQ_RE) || []).length && !CHESS_WORDS.test(opener);
        raw = (clean && opener ? opener : PLAIN_OPENER[B.intent] || PLAIN_OPENER.review) + ' ' + framedChess(B, tc);
        entry.text = raw; updLastBubble(raw);
      }
      // the reply check: every move, square and percentage must come from what the model was given
      let chk = frame ? { ok: true } : replyCheck(raw, B, text, s2);
      if (!chk.ok) {
        coachDiag({ at: new Date().toISOString().slice(0, 16).replace('T', ' '), model: COACH.model && COACH.model.id, phase: 'reply check failed', bad: chk.bad.slice(0, 6).join(', ') });
        const fix = { role: 'user', content: userMsg.content + '\n\n[Check] A draft of this reply mentioned ' + chk.bad.slice(0, 6).join(', ') + ', which the note does not contain. Write the reply using only the verified points, the facts and the card.' };
        const req2 = Object.assign({}, req, { messages: [{ role: 'system', content: cv.sys }].concat(cv.msgs, [fix]), temperature: 0.2 });
        let raw2 = '';
        try {
          const ch2 = guarded(await untilAnswer(cpu ? COACH.engine.cpu.createChatCompletion(req2) : COACH.engine.chat.completions.create(req2), firstMs, 'starting'), firstMs, gapMs);
          entry.text = ''; updLastBubble('');
          for await (const ch of ch2) { const c0 = ch.choices && ch.choices[0], t = (c0 && c0.delta && c0.delta.content) || ''; if (t) { raw2 += t; entry.text = raw2; updLastBubble(raw2); } if (c0 && c0.finish_reason) finish = c0.finish_reason; }
        } catch (e2) { raw2 = ''; }
        chk = raw2 ? replyCheck(raw2, B, text, s2) : { ok: false };
        if (chk.ok) raw = raw2;
        else { raw = builtinReply(tc.c, B, text); entry.text = raw + '\n(The AI draft named moves or squares that were not checked, so this reply is the built-in coach\'s, which only says what was checked.)'; updLastBubble(entry.text); }
        if (chk.ok) entry.text = raw;
      }
      cv.msgs.push(userMsg, { role: 'assistant', content: raw });
      noteSpeed(usage, t0, tFirst, performance.now(), got, cv);
      if (COACH.model && !COACH.model.cpu) { markModel(COACH.model.id, true); if (LS.get('coachGpuBad', null)) LS.set('coachGpuBad', null); } // it works here
    } else entry.text = builtinReply(tc.c, B, text);
    break;
  } catch (e0) {
    let e = e0; inflight(null);
    // the model was switched or restarted while this reply ran: not a crash, just finish with the built-in coach
    if (gen !== COACH.gen) { entry.text = entry.text || builtinReply(tc.c, B, text); break; }
    const gpu = COACH.model && !COACH.model.cpu, dead = gpu && deadEngine(e), stalled = /stalled/.test(String(e && e.message));
    // the processor model stopped answering: end it, so the next reply doesn't queue behind it forever
    if (!gpu && stalled) { const old = COACH.engine; COACH.engine = null; dropEngine(old); COACH.status = 'builtin'; COACH.msg = 'The processor model stopped answering. Tap Wake to start it again.'; renderCoach(); }
    if (gpu) coachDiag({ at: new Date().toISOString().slice(0, 16).replace('T', ' '), model: mlcId(COACH.model, COACH.dev && COACH.dev.f16), phase: got ? 'crashed while writing (' + got + ' pieces out)' : 'crashed while reading the prompt', tokens: Math.round(promptChars / 4), retry: attempt > 0, lost: COACH.lost && Date.now() - COACH.lost.at < 120e3 ? COACH.lost : null, err: String(e.message || e).slice(0, 160), gpu: COACH.dev ? (COACH.worker ? 'in a worker' : 'on the page') + ', GPU work: ' + planText(COACH.tune || {}) + ', f16 ' + !!COACH.dev.f16 + ', maxBuffer ' + Math.round((COACH.dev.maxBuf || 0) / 1048576) + ' MB, maxBinding ' + Math.round((COACH.dev.maxBind || 0) / 1048576) + ' MB' : '', ua: navigator.userAgent.slice(0, 170) });
    // the graphics device was lost (on phones, usually memory): restart from the cached files with lighter settings
    // (shorter prompt, smaller context) and try the same reply once more
    // One restart with lighter settings, unless this is a phone where the model has never worked: there a crash on
    // the first prompt means it doesn't fit, and restarting only costs another minute before the same crash.
    const neverHere = COACH.dev && COACH.dev.mobile && !workedHere()[COACH.model.id];
    if (dead && attempt === 0 && !neverHere) { COACH.compact = true; entry.text = ''; updLastBubble(''); try { await reviveGpu(tc.c.name); continue; } catch (e2) { e = e2; } }
    const short = dead ? COACH.model.label.split(' (')[0] : '';
    if (dead) { const old = COACH.engine; COACH.engine = null; dropEngine(old); COACH.status = 'builtin'; COACH.msg = ''; LS.set('coachGpuBad', { model: COACH.model.id, at: Date.now() }); markModel(COACH.model.id, false); }
    const phone = COACH.dev && COACH.dev.mobile;
    entry.text = builtinReply(tc.c, B, text) + '\n(' + tc.c.name + '\'s AI model ' + (dead ? '(' + short + ') ' + (stalled ? 'stopped answering' : 'crashed') + ' on this ' + (phone ? 'phone' : 'device') + '\'s graphics chip' + (neverHere ? '' : ', even after a restart with lighter settings') + ', so this reply came from the built-in coach. ' + (phone ? 'Phones give web pages only a little graphics memory. Tiny runs on the processor instead: slower, but it doesn\'t crash this way. Tap "Use Tiny" above.' : '"Crash details" above say why. You can tap Wake to try again, or use Tiny (processor).') + ')' : 'stopped (' + String(e.message || e).slice(0, 100) + '). This reply came from the built-in coach.)');
    if (dead) renderCoach();
    break;
  }
  }
  // the chat shows plain speech: no thinking tags, no markdown bold or headings
  entry.text = entry.text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^#{1,6}\s+/gm, '').replace(/^\s*\[[^\]\n]{3,60}\]\s*/, '').trim();
  // small models run long: if the reply was cut off mid-sentence, end it at the last full sentence
  if (COACH.status === 'ready' && finish === 'length' && !/^HOMEWORK:/m.test(entry.text) && entry.text.length > 80 && !/[.!?)"”]$/.test(entry.text)) { const k = Math.max(entry.text.lastIndexOf('. '), entry.text.lastIndexOf('! '), entry.text.lastIndexOf('? ')); if (k > 40) entry.text = entry.text.slice(0, k + 1); }
  // small models sometimes just repeat the player's message: drop the echo, and if nothing is left, say the
  // built-in line instead (with a card, that line plus the card is a complete reply)
  if (COACH.status === 'ready' && text) {
    const norm = x => x.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim(), said = norm(text);
    const parts = entry.text.split(/(?<=[.!?])\s+/), kept = parts.filter(p => !said || norm(p) !== said && !said.includes(norm(p)) || norm(p).length < 4);
    if (kept.length < parts.length) entry.text = kept.join(' ').trim();
    if (entry.text.length < 12) entry.text = builtinReply(tc.c, B, text);
    // small models can slip into the player's role and carry on in their voice ("I lost the game against you, I
    // felt stressed…"): a reply that speaks as the player is not shown, the built-in coach answers instead
    if (speaksAsPlayer(entry.text)) entry.text = builtinReply(tc.c, B, text) + '\n(The AI model mixed up who was who, so this reply came from the built-in coach.)';
  }
  const hw = /^HOMEWORK:\s*(.+)$/m.exec(entry.text);
  const s3 = coachState(); s3.chat[s3.chat.length - 1] = entry;
  if (hw) {
    const R = ensureReport(), foc = B.focus || (s3.player && s3.player.focus), sk = R && foc ? R.SW.all.find(x => x.key === foc.key) : null;
    s3.notebook.homework.push({ text: hw[1].trim(), at: Date.now(), done: false, type: hwType(hw[1]), area: foc ? foc.key : null, areaLabel: foc ? foc.label : null, base: sk ? sk.score : null, baseN: R ? R.A.n : 0 });
  }
  if (opening) s3.pending = null;
  saveCoach(s3);
}

/* ---- the biggest mistake of a game, understood before the coach speaks ----
   The played move against the better one, played out and tested by the reasoner (src/reason.js), with the engine
   experiments that settle what the board alone cannot. Its verified points are all the coach may say about it. */
async function reviewMoment(B, tc) {
  const { g, m } = B.review, e = g.evals && g.evals[m.i], e1 = g.evals && g.evals[m.i + 1];
  if (!e || !e.best || !e.pv) return;
  const pov = x => x.mate != null ? (x.mate > 0 ? 10000 : -10000) : (x.cp || 0);
  const mine = { uci: m.uci, pv: e1 && e1.pv ? e1.pv : [], cp: e1 ? (e1.terminal === 'mate' ? 10000 : e1.terminal ? 0 : -pov(e1)) : 0, mate: e1 && e1.mate != null ? -e1.mate : null };
  const better = { uci: e.best, pv: e.pv.slice(1), cp: pov(e), mate: e.mate };
  const eng = typeof Engine !== 'undefined' ? { analyse: (f, o) => Promise.race([Engine.analyse(f, o), new Promise((_, rej) => setTimeout(() => rej(new Error('engine busy')), 15000))]) } : null;
  const cmp = await C.compareMovesAsync(m.fen, mine, better, eng); if (!cmp) return;
  B.claims = C.voiced(cmp.u); B.fenCheck = m.fen; B.meCheck = m.side;
  const card = C.lessonCard(cmp, C.lensFor(tc.L.personality, tc.c), null);
  B.card.rows = B.card.rows.concat(card.rows.filter(r => !/^Your style|^Tactic or keep|^It looks risky/.test(r.h)).slice(0, 4));
  if (card.habit) B.habit = card.habit;
}
function ideaHead(I) {
  const r = Math.round, gap = I.wpBest - I.wpMove;
  return I.same ? I.san + ' is the engine\'s top choice too, keeping your winning chances at ' + r(I.wpBest) + '%.' : gap <= 3 ? I.san + ' holds up: ' + r(I.wpMove) + '% winning chances, level with the engine\'s top choice ' + I.bestSan + ' (' + r(I.wpBest) + '%).' : gap <= 10 ? I.san + ' is playable, a little behind ' + I.bestSan + ': ' + r(I.wpMove) + '% winning chances against ' + r(I.wpBest) + '%.' : I.san + (gap <= 20 ? ' is a mistake here' : ' doesn\'t work here') + ': your winning chances drop to ' + r(I.wpMove) + '%, where ' + I.bestSan + ' keeps ' + r(I.wpBest) + '%.';
}
const CHESS_WORDS = /\b(?:king|knight|bishop|rook|queen|pawn|piece|check|mate|file|rank|diagonal|square|threat|attack|defen[cs]|sacrific|advantage|weak|strong|structure|position|pressure|initiative|tactic|plan|cent(?:er|re)|material|exchange|trade|space|develop|castl|tempo|blunder|mistake|move|line|engine|Analyst|VERIFIED|Facts)/i;
const PLAIN_OPENER = { review: 'Let\'s look at it together.', walk: 'Good question.', idea: 'Let\'s check it.', compare: 'Let\'s put them side by side.', teach: 'Here\'s the idea.', general: 'Here\'s what I can tell you.' };
// The chess part of a framed reply: the verified points as the app says them, then the habit and one question.
function framedChess(B, tc) {
  const pts = (B.claims || []).filter(c => c.kind !== 'takes' || B.claims.length === 1).slice(0, 3);
  const say = pts.map(c => { const t = c.say.replace(/\.\s*$/, ''); return (/^[a-h](x[a-h])?[1-8]/.test(t) ? t : t.charAt(0).toUpperCase() + t.slice(1)) + '.'; }).join(' ');
  const lens = C.lensFor(tc.L.personality, tc.c);
  const ask = B.idea ? 'Look again: what does your opponent want to do after ' + B.idea.san + '?' : B.intent === 'walk' || B.intent === 'review' ? lens.ask : 'Does that make sense?';
  return (B.idea && !B.idea.err ? ideaHead(B.idea) + ' ' : '') + say + (B.habit ? ' ' + B.habit : '') + ' ' + ask;
}
/* ---- the reply check ----
   Every move, square and percentage in a model's reply must appear in what it was given: the note, the card, the
   player's words, or the last few messages. "Your knight on f3" must be the player's knight on the board in
   question. A reply that fails is written again once, more strictly; if it fails again the built-in coach answers. */
const SAN_RE = /\b(?:O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|[a-h]x[a-h][1-8](?:=[QRBN])?)[+#]?/g;
const SQ_RE = /\b[a-h][1-8]\b/g, PCT_RE = /\b\d{1,3}(?:\.\d)?%/g;
const PIECE_OF = { king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' };
function replyCheck(text, B, userText, s) {
  const t = (text || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '');
  // the recent conversation, not counting the reply being checked (it is already in the chat while it streams)
  const recent = ((s && s.chat) || []).filter(m => m.text !== text && m.text !== t).slice(-6);
  const pool = [briefText(B), userText || ''].concat(B.card ? B.card.rows.map(r => r.h + ' ' + r.p) : [], recent.map(m => m.text || '')).join(' \n ');
  const norm = x => x.replace(/[+#]$/, '');
  const okMoves = new Set((pool.match(SAN_RE) || []).map(norm)), okSq = new Set(pool.match(SQ_RE) || []), okPct = new Set(pool.match(PCT_RE) || []);
  const bad = [];
  // reading the private note out, or its stage directions, is not a reply
  const leak = /Analyst note|VERIFIED POINTS|Verified point|Reply plan|PLAYER FILE|^\s*Facts:|\n\s*Facts:|^\s*Directions:|\[\d\]\s/im.exec(t);
  if (leak) bad.push('the note itself ("' + leak[0].trim() + '")');
  for (const mv of (t.match(SAN_RE) || [])) if (!okMoves.has(norm(mv))) bad.push(mv);
  for (const q of (t.replace(SAN_RE, ' ').match(SQ_RE) || [])) if (!okSq.has(q)) bad.push(q);
  for (const n of (t.match(PCT_RE) || [])) if (!okPct.has(n)) bad.push(n);
  for (const f of (t.match(/\b[a-h]-file\b/g) || [])) if (!pool.includes(f)) bad.push(f);
  if (B.fenCheck && B.meCheck) {
    const ch = C.load(B.fenCheck), low = pool.toLowerCase();
    if (ch) for (const mm of t.matchAll(/\b(your|their)\s+(king|queen|rook|bishop|knight|pawn)\s+on\s+([a-h][1-8])\b/gi)) {
      const phrase = mm[0].toLowerCase(); if (low.includes(phrase)) continue;
      const q = ch.get(mm[3]), owner = mm[1].toLowerCase() === 'your' ? B.meCheck : (B.meCheck === 'w' ? 'b' : 'w');
      if (!q || q.type !== PIECE_OF[mm[2].toLowerCase()] || q.color !== owner) bad.push(mm[0]);
    }
  }
  return { ok: !bad.length, bad: [...new Set(bad)] };
}
// first-person claims a coach would not make about itself: losing or resigning, its accuracy, its mistakes, how it
// felt; when they outnumber the times it talks to "you", the model is speaking as the player
function speaksAsPlayer(t) {
  const parts = t.split(/(?<=[.!?])\s+/);
  const me = parts.filter(x => /\b(?:I (?:lost|resigned|blundered|made (?:no|a|some|a few|big|many) (?:big )?(?:mistakes?|errors?)|felt|was (?:thinking|confident|stressed|nervous|scared))|my (?:accuracy|mistakes?|strategy|calculations?|rating|games|defensive moves)|protect my king)\b/i.test(x)).length;
  const you = (t.match(/\byou(?:r|rs|'re|'ll|'d|'ve)?\b/gi) || []).length;
  return me >= 2 && me >= you;
}
/* ---- the Coach view ---- */
// the "recommended" choice says which model it means on this device, once the graphics check has run
function recLabel() {
  const d = COACH.devInfo; if (!d) return 'Pick for this device (recommended)';
  const m = d.gpu ? COACH_MODELS.find(x => x.id === d.pick) : CPU_MODEL;
  return 'Pick for this device (recommended): ' + (m ? m.label.split(' (')[0] : 'Tiny');
}
function updCoachStatus() { const el = $('#coachStatus'); if (el) el.textContent = COACH.msg || speedNote(); const a = $('#coachAdvice'); if (a) { const t = sizeAdvice(); a.textContent = t; a.hidden = !t; } }
function updLastBubble(t) { const els = document.querySelectorAll('#coachLog .msg.co .tx'); const el = els[els.length - 1]; if (el) el.textContent = t.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/\*\*/g, '').trimStart(); }
function renderCoachLog() {
  const log = $('#coachLog'); if (!log) return;
  const s = coachState(), tc = theCoach();
  log.innerHTML = s.chat.map((m, i) => '<div class="msg ' + m.who + '"><div class="who">' + (m.who === 'me' ? 'You' : esc(tc ? tc.c.name : 'Coach')) + '</div><div class="tx">' + esc(m.text || (COACH.busy && i === s.chat.length - 1 ? '…' : '')) + '</div>' + (m.card ? cardHTML(m.card) : '') + (m.show ? '<div class="board cb" data-i="' + i + '"></div><p class="note">' + esc(m.show.caption) + '</p>' : '') + '</div>').join('');
  log.querySelectorAll('.board.cb').forEach(el => { const m = s.chat[+el.dataset.i]; const b = Board(el); b.set(m.show.fen, { orient: m.show.orient, arrows: m.show.arrows }); });
  // what you sent while the coach was still answering: it goes next
  if ((COACH.queue || []).length) log.insertAdjacentHTML('beforeend', COACH.queue.map(q => '<div class="msg me"><div class="who">You</div><div class="tx">' + esc(q.text) + '</div><p class="note">Sends when ' + esc(tc ? tc.c.name : 'your coach') + ' finishes.</p></div>').join(''));
  log.scrollTop = log.scrollHeight;
  const nw = $('#coachNew'); if (nw) nw.hidden = COACH.busy || !s.chat.some(m => m.who === 'me');
}
function readHTML(s, c) {
  const P = s.player; if (!P) return '';
  const bar = (label, v, lo, hi, signed) => '<div class="gauge"><span>' + label + '</span><div class="gt"><i style="' + (signed ? 'left:50%;width:' + Math.abs(v) * 50 + '%;' + (v < 0 ? 'transform:translateX(-100%);' : '') : 'width:' + Math.round(v * 100) + '%;') + '"></i></div><span class="gv">' + (signed ? (v > 0.15 ? hi : v < -0.15 ? lo : 'steady') : v >= 0.6 ? hi : v <= 0.3 ? lo : 'middling') + '</span></div>';
  const works = Object.entries(s.works || {}).filter(([, w]) => w.tried);
  return '<details class="card" style="margin:10px 0"><summary>How ' + esc(c.name) + ' reads you right now</summary><p class="note">The Analyst\'s running read, updated after every analysis and conversation. ' + esc(c.name) + ' sees it before every reply.</p>' +
    bar('Confidence', P.confidence, 'low', 'high') + bar('Tilt', P.tilt, 'calm', 'tilted') + bar('Fatigue', P.fatigue, 'fresh', 'tired') + bar('Momentum', P.momentum, 'sliding', 'rising', true) +
    '<p class="note">' + (P.streak ? 'Current streak: ' + (P.streak > 0 ? P.streak + ' wins' : -P.streak + ' losses') + '. ' : '') + 'Last session: ' + P.sessionGames + ' games' + (P.lateGames ? ', ' + P.lateGames + ' after midnight' : '') + '.' + (P.followThrough != null ? ' Homework done: ' + Math.round(P.followThrough * 100) + '%.' : '') + (P.focus ? ' Current focus: ' + esc(P.focus.label) + '.' : '') + '</p>' +
    (works.length ? '<p class="note"><b>What has worked for you:</b> ' + works.map(([k, w]) => esc(k) + ' homework ' + w.improved + ' of ' + w.tried + ' improved the skill it targeted').join('; ') + '.</p>' : '<p class="note">After 10 more analysed games, each piece of homework is checked against the skill it targeted, so ' + esc(c.name) + ' learns which kinds of work help you.</p>') + '</details>';
}
function renderCoach() {
  if (typeof PLAY !== 'undefined' && PLAY.on && PLAY.game) return renderPlay();
  if (typeof REVIEW !== 'undefined' && REVIEW.on) return renderReview();
  if (!PACK) { loadPack().then(() => { if (location.hash === '#coach') renderCoach(); }); }
  const body = $('#coachBody'); if (!body) return;
  const tc = theCoach(), s = coachState();
  if (!tc) { body.innerHTML = '<div class="wrap empty">Your coach is assigned with your style layer. Analyse your games first (or take the personality test on the Style tab).</div>'; return; }
  const { c } = tc;
  // a conversation left for 6 hours is over: summarise it and start fresh
  if (s.chat.length && !COACH.busy && Date.now() - (s.chat[s.chat.length - 1].at || 0) > 6 * 3600e3) { archiveChat(s); saveCoach(s); }
  const bad = LS.get('coachGpuBad', null), diag = (LS.get('coachDiag', []) || []).length;
  const status = COACH.status === 'ready' ? 'Thinking with ' + COACH.model.label.split(',')[0] + ', running on this device' + (COACH.model.cpu ? ' (on the processor, so replies take longer).' : '.') : COACH.status === 'loading' ? 'Waking up…' : COACH.status === 'builtin' ? 'Built-in mode: short answers from your analysis, no AI model.' : 'Asleep.';
  const nb = s.notebook;
  body.innerHTML = '<div class="wrap"><div class="coachHead"><div><div class="note">Your coach, the patron of the ' + esc(tc.L.name.replace('The ', '')) + ' row</div><h1 style="margin:.1em 0">' + esc(c.name) + ', ' + esc(c.title) + '</h1><p class="note">' + esc(c.temper) + '</p></div></div>' +
    '<div class="card"><p class="note"><b>Status:</b> ' + esc(status) + ' <span id="coachStatus">' + esc(COACH.msg || speedNote()) + '</span></p>' +
    '<p class="note" id="coachAdvice"' + (sizeAdvice() ? '' : ' hidden') + '>' + esc(sizeAdvice()) + '</p>' +
    (COACH.status === 'ready' ? '<details><summary class="note">Change model</summary><div class="row"><select id="coachModel" style="max-width:340px">' + COACH_MODELS.map(m => '<option value="' + m.id + '"' + (COACH.model && COACH.model.id === m.id ? ' selected' : '') + '>' + esc(m.label) + '</option>').join('') + '</select><button type="button" class="go" id="coachWake">Switch</button></div><p class="note">A model you have used before loads from this device; a new one downloads once.</p></details>' : '') +
    (COACH.status === 'asleep' || COACH.status === 'builtin' ? '<p class="note">' + esc(c.name) + ' runs on a small open AI model inside your browser: free, no account or key, and your games never leave this device. The model is a one-time download, cached afterwards. Chess Lens picks the size for this device; you can change it.</p><div class="row"><select id="coachModel" style="max-width:340px"><option value="">' + esc(recLabel()) + '</option>' + COACH_MODELS.map(m => '<option value="' + m.id + '">' + esc(m.label + (crashedHere()[m.id] ? ' (crashed on this device)' : '')) + '</option>').join('') + '</select><button type="button" class="go" id="coachWake">Wake ' + esc(c.name) + '</button>' + (COACH.status !== 'builtin' ? '<button type="button" class="alt" id="coachBuiltin">Use the built-in coach</button>' : '') + '</div>' : '') +
    (COACH.reloaded && (COACH.status === 'asleep' || COACH.status === 'builtin') ? '<p class="note">Last time, the page reloaded while ' + esc(COACH.reloaded.label) + ' was ' + esc(COACH.reloaded.phase) + '. That is Safari closing a page that uses too much memory.' + (COACH.reloaded.cpu ? ' Closing other tabs frees memory for it.' : '') + '</p>' : '') +
    (bad && (COACH.status === 'asleep' || COACH.status === 'builtin') ? '<p class="note">Last time, the graphics model crashed on this device. Tiny runs on the processor instead: slower, but it doesn\'t use the graphics chip.</p><div class="row"><button type="button" class="go" id="coachUseCpu">Use Tiny</button></div>' : '') +
    (diag ? '<details><summary class="note">Crash details</summary><pre id="coachDiagTx" style="white-space:pre-wrap;font-size:12px;user-select:text">' + esc(diagText()) + '</pre><button type="button" class="alt" id="coachDiagCopy">Copy crash details</button></details>' : '') +
    '</div>' +
    reviewEntryHTML(c) + playSetupHTML(c) + readHTML(s, c) +
    '<div class="row" style="justify-content:space-between;align-items:center;margin:16px 0 0"><h3 style="margin:0">Talk to ' + esc(c.name) + '</h3>' + '<button type="button" class="alt" id="coachNew"' + (s.chat.some(m => m.who === 'me') ? '' : ' hidden') + '>New conversation</button>' + '</div>' +
    '<div id="coachLog" class="chat"></div>' +
    '<div class="chips">' + ['What should I work on next?', 'Why do I keep losing?', 'Go over my last loss', 'I\'m on tilt', 'How are my openings?', 'My goal is '].map(q => '<button type="button" class="alt chip">' + esc(q) + '</button>').join('') + '</div>' +
    '<div class="row"><textarea id="coachIn" rows="2" placeholder="Ask ' + esc(c.name) + ' anything: a position, a habit, how you feel about your chess…" style="flex:1"></textarea><button type="button" class="go" id="coachSend">Send</button></div>' +
    '<details style="margin:14px 0 28px"><summary>' + esc(c.name) + '\'s notebook on you</summary><p class="note">Kept on this device only. ' + esc(c.name) + ' reads it before every reply.</p>' +
    '<p><b>Goals:</b> ' + esc(nb.goals.join('; ') || 'none yet') + '</p><p><b>Struggles you mentioned:</b> ' + esc(nb.struggles.join('; ') || 'none yet') + '</p><p><b>Notes:</b> ' + esc(nb.notes.join('; ') || 'none yet') + '</p>' +
    '<p><b>Past conversations:</b></p><ul>' + ((nb.past || []).length ? nb.past.slice().reverse().map(p => '<li>' + esc(p.text) + '</li>').join('') : '<li>none yet</li>') + '</ul>' +
    '<p><b>Homework:</b></p><ul>' + (nb.homework.length ? nb.homework.map((h, i) => '<li><label><input type="checkbox" data-hw="' + i + '"' + (h.done ? ' checked' : '') + '> ' + esc(h.text) + '</label></li>').join('') : '<li>none yet</li>') + '</ul>' +
    '<button type="button" class="alt" id="coachForget">Clear the notebook and chat</button></details>' +
    '<p class="note" style="padding-bottom:24px">The AI only does the talking. Every fact about your games comes from Stockfish and your analysis, which the Analyst briefs it with. Small models still make mistakes in wording: if something sounds off, check it on the board. Models: Qwen3 and Qwen2.5 (Apache 2.0) and Llama 3.2 (Built with Llama), run by WebLLM, or by wllama on the processor.</p></div>';
  renderCoachLog();
  if (!s.pending && !COACH.busy && COACH.status !== 'loading' && Date.now() - (s.lastThoughtAt || 0) > 20 * 3600e3) {
    const R0 = ensureReport(); const t = R0 ? coachAgenda(R0, s, tc) : null;
    if (t) { s.pending = { at: Date.now(), reasons: [t.reasons[0]], directions: t.directions, thought: t.kind, show: t.show || null, question: t.question || null, say: t.say || null }; s.lastThoughtAt = Date.now(); s.lastThought = t.kind; saveCoach(s); }
  }
  if (s.pending && !COACH.busy && COACH.status !== 'loading') { if (COACH.status === 'asleep') COACH.status = 'builtin'; coachSay('', s.pending); }
  coachBadge(); wirePlaySetup(); wireReviewEntry();
  const w = $('#coachWake'); if (w) w.onclick = () => { const sel = $('#coachModel'); wakeCoach((sel && sel.value) || null); };
  const uc = $('#coachUseCpu'); if (uc) uc.onclick = () => wakeCoach(CPU_MODEL.id);
  if (!COACH.devInfo && !COACH.devProbe) COACH.devProbe = coachDevice().then(d => { COACH.devInfo = d; const o = document.querySelector('#coachModel option[value=""]'); if (o) o.textContent = recLabel(); }).catch(() => { });
  const bi = $('#coachBuiltin'); if (bi) bi.onclick = () => { COACH.status = 'builtin'; COACH.msg = ''; renderCoach(); };
  const send = () => { const v = $('#coachIn').value.trim(); if (!v) return; $('#coachIn').value = ''; if (COACH.status === 'asleep') COACH.status = 'builtin'; coachSay(v); };
  $('#coachSend').onclick = send;
  $('#coachIn').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  body.querySelectorAll('.chips .chip').forEach(b => b.onclick = () => { const q = b.textContent; if (q === 'Go over my last loss') { const g = reviewGames().find(x => x.meta.result === 'loss'); if (g) return reviewStart(g.key); } if (/ $/.test(q)) { $('#coachIn').value = q; $('#coachIn').focus(); } else { if (COACH.status === 'asleep') COACH.status = 'builtin'; coachSay(q); } });
  body.querySelectorAll('[data-hw]').forEach(cb => cb.onchange = () => { const s2 = coachState(); s2.notebook.homework[+cb.dataset.hw].done = cb.checked; saveCoach(s2); });
  const nw = $('#coachNew'); if (nw) nw.onclick = () => { if (COACH.busy) return; const s4 = coachState(); archiveChat(s4); saveCoach(s4); renderCoach(); };
  const dc = $('#coachDiagCopy'); if (dc) dc.onclick = () => { const t = diagText(); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => { dc.textContent = 'Copied'; }).catch(() => { const r = document.createRange(); r.selectNodeContents($('#coachDiagTx')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); dc.textContent = 'Selected: tap Copy'; }); };
  const fg = $('#coachForget'); if (fg) fg.onclick = () => { LS.set('coach', null); renderCoach(); };
}
