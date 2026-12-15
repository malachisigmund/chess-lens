{
const C = window.Core;
const CORE_VER = 4;
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const $ = (s, el) => (el || document).querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pct = v => v == null ? '–' : Math.round(v * 100) + '%';
const f1 = v => v == null ? '–' : v.toFixed(1);
const CLS = { Brilliant: ['!!', '#1baca6'], Great: ['!', '#5c8bb0'], Best: ['★', '#81b64c'], Excellent: ['✓', '#96bc4b'], Good: ['✓', '#b3c98a'], Book: ['B', '#c7a77d'], Inaccuracy: ['?!', '#f7c631'], Mistake: ['?', '#e58f2a'], Miss: ['✗', '#ee6b55'], Blunder: ['??', '#ca3431'], Forced: ['□', '#b5b5b5'] };
const CLS_ORDER = ['Brilliant', 'Great', 'Best', 'Excellent', 'Good', 'Book', 'Inaccuracy', 'Mistake', 'Miss', 'Blunder'];
const badge = c => '<span class="cls" style="background:' + (CLS[c] || CLS.Good)[1] + '" title="' + esc(c) + '">' + (CLS[c] || CLS.Good)[0] + '</span>';
const dateStr = t => { if (!t) return ''; const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

/* ---------------- storage ---------------- */
// Show unexpected errors on screen instead of failing silently (so a broken tap is visible and can be reported).
function showFault(msg) {
  if (!msg || /ResizeObserver|Script error/i.test(msg)) return;
  let el = document.getElementById('fault');
  if (!el) { el = document.createElement('div'); el.id = 'fault'; el.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:99;background:#b3261e;color:#fff;padding:10px 12px;border-radius:10px;font-size:14px;box-shadow:0 4px 18px rgba(0,0,0,.25)'; el.onclick = () => el.remove(); document.body.appendChild(el); }
  el.textContent = 'Something went wrong: ' + String(msg).slice(0, 200) + '. Tap to close. If it keeps happening, screenshot this for whoever shared Chess Lens with you.';
}
window.addEventListener('error', e => showFault(e.message));
window.addEventListener('unhandledrejection', e => showFault(e.reason && (e.reason.message || String(e.reason))));
const LS = {
  get(k, d) { try { const v = localStorage.getItem('cl_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('cl_' + k, JSON.stringify(v)); } catch (e) {} }
};
const DB = (() => {
  let dbp = null, warned = false, persistAsked = false; const mem = { games: new Map(), raw: new Map() };
  function open() {
    if (dbp) return dbp;
    dbp = new Promise(res => {
      try {
        const r = indexedDB.open('chesslens', 1);
        r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('games')) d.createObjectStore('games', { keyPath: 'key' }); if (!d.objectStoreNames.contains('raw')) d.createObjectStore('raw', { keyPath: 'key' }); };
        r.onsuccess = () => { const d = r.result; d.onclose = () => { dbp = null; }; d.onversionchange = () => { try { d.close(); } catch (e) { } dbp = null; }; res(d); };
        r.onerror = () => { dbp = null; res(null); }; r.onblocked = () => { dbp = null; res(null); };
      } catch (e) { dbp = null; res(null); }
    });
    return dbp;
  }
  // One request in its own transaction, tried a second time on a fresh connection: Safari can lose its connection
  // to IndexedDB (after its storage process is killed, often while the page was in the background), and then every
  // transaction fails until the database is opened again (WebKit bugs 197050, 273827, 277615; recovery added in 309386).
  async function run(store, mode, make) {
    for (let k = 0; k < 2; k++) {
      const d = await open(); if (!d) break;
      try {
        const v = await new Promise((res, rej) => {
          const t = d.transaction(store, mode), q = make(t.objectStore(store)); let val;
          if (q) q.onsuccess = () => { val = q.result; };
          t.oncomplete = () => res(val); t.onerror = () => rej(t.error || (q && q.error) || new Error('transaction failed')); t.onabort = () => rej(t.error || new Error('transaction aborted'));
        });
        return { ok: true, v };
      } catch (e) {
        dbp = null;
        if (e && e.name === 'QuotaExceededError') { trouble('full'); return { ok: false }; }
      }
    }
    trouble('lost'); return { ok: false };
  }
  // say so once, instead of quietly keeping games only in memory
  function trouble(kind) {
    if (warned) return; warned = true;
    const t = kind === 'full' ? 'This device has no room left to save analysed games. They are kept until you close the page; freeing some storage lets Chess Lens save again.' : 'Safari lost its connection to your saved games, so new analyses are only kept until you close this page. Reloading the page reconnects it.';
    try { const el = document.createElement('div'); el.className = 'dbnote'; el.setAttribute('role', 'status'); el.innerHTML = '<span></span> <button type="button" class="alt">Reload</button> <button type="button" class="alt">Dismiss</button>'; el.querySelector('span').textContent = t; const [rl, ds] = el.querySelectorAll('button'); rl.onclick = () => location.reload(); ds.onclick = () => el.remove(); if (kind === 'full') rl.remove(); document.body.appendChild(el); } catch (e) { }
  }
  async function put(store, obj) {
    mem[store].set(obj.key, obj);
    const r = await run(store, 'readwrite', os => os.put(obj));
    // ask once to keep this site's storage (Safari otherwise may clear it after 7 days of browsing without a visit;
    // Firefox would show a permission prompt for this, so it is not asked there)
    if (r.ok && !persistAsked) { persistAsked = true; try { if (navigator.storage && navigator.storage.persist && !/Firefox/.test(navigator.userAgent)) navigator.storage.persist().catch(() => { }); } catch (e) { } }
  }
  async function get(store, key) {
    if (mem[store].has(key)) return mem[store].get(key);
    const r = await run(store, 'readonly', os => os.get(key)); return r.ok ? r.v || null : null;
  }
  async function all(store) {
    const r = await run(store, 'readonly', os => os.getAll()); return r.ok ? r.v || [] : [...mem[store].values()];
  }
  // only one player's games: keys start with "user|"
  async function byUser(user) {
    const r = await run('games', 'readonly', os => os.getAll(IDBKeyRange.bound(user + '|', user + '|￿')));
    return r.ok ? r.v || [] : [...mem.games.values()].filter(x => x.user === user);
  }
  async function clear() {
    mem.games.clear(); mem.raw.clear();
    for (const s of ['games', 'raw']) await run(s, 'readwrite', os => os.clear());
  }
  return { put, get, all, byUser, clear };
})();
const STORE = new Map(); // key -> analysed game record
// Only the games of players you look at are kept in memory (about 50 KB per game): the current player at start-up,
// another when you analyse them. Everyone else's analyses stay on disk.
const LOADED = new Set();
async function loadUser(user) {
  if (!user || LOADED.has(user)) return;
  LOADED.add(user);
  for (const r of await DB.byUser(user)) if (!STORE.has(r.key)) STORE.set(r.key, r);
}

/* ---------------- style layers ---------------- */
let LAYERS_READY = null, TESTSET = [];
// The layer is never chosen up front: it is assigned after an analysis (and refined by the personality test),
// and the player is told which one and why. A manual override exists but is tucked away.
function layerState() { return LS.get('layerState', null); }
function activeLayer() { const st = layerState(); return st ? st.id : null; }
function currentLayer() { const id = activeLayer(); return id ? C.layerFor(id) : null; }
const AXKEYS = ['attacking', 'emotional', 'intuitive', 'studious'];
const clamp1 = x => Math.max(-1, Math.min(1, x));
// Your four axes from your games (-1..1), as computed in core2.js (AXIS_SPEC / styleProfile).
function gameAxes(R) { return Object.fromEntries(AXKEYS.map(k => [k, R.ST.axv ? R.ST.axv[k] : ((R.ST.axes[k] == null ? 50 : R.ST.axes[k]) - 50) / 50])); }
const POLES = { attacking: ['Attacking', 'Positional'], emotional: ['Emotional', 'Calm'], intuitive: ['Intuitive', 'Calculating'], studious: ['Studious', 'Playful'] };
function whyLayer(p, ax, R, g, test) {
  // One line per axis: which pole you are on, and the evidence that put you there (from AXIS_SPEC in core2.js).
  const out = [];
  const T = test && test.axes;
  for (const k of AXKEYS) {
    const v = ax[k] || 0, pole = POLES[k][v >= 0 ? 0 : 1], strength = Math.abs(v) < 0.15 ? 'Slightly ' : Math.abs(v) < 0.45 ? '' : 'Clearly ';
    const ev = g && R && R.ST.axisWhy ? (R.ST.axisWhy[k] || []).map(e => e.text + (e.you != null ? ' (you ' + e.you + (e.peer != null ? ', peers ' + e.peer : '') + ')' : '')) : [];
    const tNote = T && Math.sign(T[k]) === Math.sign(v) && Math.abs(T[k]) > 0.1 ? 'your personality-test choices agree' : T && Math.abs(T[k]) > 0.1 ? 'your personality-test choices lean the other way' : '';
    const weak = g && !T && ((C.AXIS_SPEC[k] && C.AXIS_SPEC[k].confidence) || 0.5) < 0.6;
    const parts = ev.slice(0, 2).concat(tNote ? [tNote] : []).concat(weak ? ['tentative: games alone read this axis poorly, and the personality test settles it'] : []);
    out.push(strength + pole.toLowerCase() + (parts.length ? ': ' + parts.join('; ') : '') + '.');
  }
  return out.map(x => x.charAt(0).toUpperCase() + x.slice(1));
}
function assignLayer(R) {
  const prev = layerState();
  if (prev && prev.mode === 'manual') return prev;
  const g = R ? gameAxes(R) : null; const test = LS.get('testResult', null);
  if (!g && !test) return prev;
  const ax = {};
  // games count for more on axes the games measure well (AXIS_SPEC confidence, calibrated on masters); the test carries the rest
  const wG = k => { const c = (C.AXIS_SPEC[k] && C.AXIS_SPEC[k].confidence) || 0.5; return Math.max(0.2, Math.min(0.8, 0.2 + 4 * (c - 0.5))); };
  for (const k of AXKEYS) ax[k] = g && test ? wG(k) * g[k] + (1 - wG(k)) * test.axes[k] : g ? g[k] : test.axes[k];
  const ranked = nearestPersonality(ax);
  const top = ranked[0];
  const st = { id: top.p.id, mode: 'auto', from: g && test ? 'games+test' : g ? 'games' : 'test', sim: top.sim, next: ranked.slice(1, 3).map(x => x.p.name), n: R ? R.A.n : 0, ax, why: whyLayer(top.p, ax, R, g, test), at: Date.now(), seen: !!(prev && prev.id === top.p.id && prev.seen) };
  LS.set('layerState', st); LESSONS = null; Engine.refreshLabel();
  return st;
}
// Skills that matter most for each layer's style; any where you trail your peers are shown as gaps to close.
const LAYER_SKILLS = {
  Attacking: ['theme_Sacrifice', 'theme_Queen Sacrifice', 'theme_Attacking the Castled King', 'theme_Vulnerable King', 'theme_Mating Net', 'theme_Mate in 2', 'theme_Mate in 3+', 'sharp', 'tactics', 'mates'],
  Dynamic: ['theme_Sacrifice', 'theme_Exchange Sacrifice', 'theme_Clearance Sacrifice', 'sharp', 'tactics', 'defense'],
  Calculating: ['sharp', 'tactics', 'mates', 'theme_Removal of the Defender', 'theme_Zugzwang/Zwischenzug', 'defense'],
  Positional: ['quiet', 'conversion', 'endgame', 'middlegame', 'blunders'],
  Technical: ['endgame', 'conversion', 'quiet', 'blunders', 'theme_Simplification'],
  Logical: ['blunders', 'quiet', 'opening', 'middlegame', 'endgame'],
  Tricky: ['saves', 'defense', 'lowTime', 'theme_Perpetual Check', 'theme_Stalemate'],
  Intuitive: ['fast', 'tactics', 'quiet', 'lowTime'],
  Practical: ['lowTime', 'saves', 'conversion', 'fast']
};
function layerGaps(L, R) {
  if (!L || !R) return [];
  const keys = LAYER_SKILLS[L.personality.style] || [];
  return R.SW.all.filter(x => keys.includes(x.key) && x.score < -0.25).sort((a, b) => a.score - b.score).slice(0, 3);
}
function setLayerManual(id) { const prev = layerState() || {}; LS.set('layerState', Object.assign({}, prev, { id, mode: 'manual', seen: true, at: Date.now() })); LESSONS = null; Engine.refreshLabel(); }
function setLayerAuto() { const prev = layerState(); if (prev) LS.set('layerState', Object.assign({}, prev, { mode: 'auto' })); REPORT_DIRTY = true; assignLayer(ensureReport()); }
async function loadLayers() {
  if (LAYERS_READY) return LAYERS_READY;
  LAYERS_READY = (async () => {
    try { const r = await fetch('layers.json'); if (r.ok) C.setFitted(await r.json()); } catch (e) {}
    try { const r = await fetch('testset.json'); if (r.ok) TESTSET = await r.json(); } catch (e) {}
  })();
  return LAYERS_READY;
}

/* ---------------- board ---------------- */
function Board(el, opts) {
  opts = opts || {};
  const B = { el, fen: START, orient: 'w', sel: null, last: null, arrows: [], hint: null, interactive: !!opts.interactive, onMove: opts.onMove || null, coords: opts.coords !== false };
  let legal = [];
  B.set = (fen, o) => { B.fen = fen; o = o || {}; if (o.orient) B.orient = o.orient; B.last = o.last || null; B.arrows = o.arrows || []; B.sel = null; B.hint = o.hint || null; draw(); };
  B.setArrows = a => { B.arrows = a || []; draw(); };
  function draw() {
    const ch = C.load(B.fen); if (!ch) return;
    const files = 'abcdefgh'; let h = '';
    const tgts = B.sel ? legal.filter(m => m.from === B.sel) : [];
    for (let ri = 0; ri < 8; ri++) for (let fi = 0; fi < 8; fi++) {
      const f = B.orient === 'w' ? fi : 7 - fi, r = B.orient === 'w' ? 7 - ri : ri;
      const s = files[f] + (r + 1), p = ch.get(s), light = (f + r) % 2 === 1;
      const t = tgts.find(m => m.to === s);
      let cls = 's ' + (light ? 'l' : 'd');
      if (B.last && (B.last.slice(0, 2) === s || B.last.slice(2, 4) === s)) cls += ' last';
      if (B.sel === s) cls += ' sel';
      if (t) cls += ' tg' + (p ? ' cap' : '');
      if (B.hint === s) cls += ' hint';
      h += '<div class="' + cls + '" data-s="' + s + '">';
      if (B.coords && ri === 7) h += '<span class="co f">' + files[f] + '</span>';
      if (B.coords && fi === 0) h += '<span class="co r">' + (r + 1) + '</span>';
      if (p) h += '<div class="pc ' + p.color + p.type.toUpperCase() + '"></div>';
      h += '</div>';
    }
    if (B.arrows.length) {
      h += '<svg class="ar" viewBox="0 0 8 8"><defs>' + B.arrows.map((a, i) => '<marker id="ah' + i + '" viewBox="0 0 4 4" refX="2" refY="2" markerWidth="2.6" markerHeight="2.6" orient="auto"><path d="M0,0L4,2L0,4z" fill="' + a.c + '"/></marker>').join('') + '</defs>';
      B.arrows.forEach((a, i) => {
        const xy = s => { const f = s.charCodeAt(0) - 97, r = +s[1] - 1; return B.orient === 'w' ? [f + .5, 7 - r + .5] : [7 - f + .5, r + .5]; };
        const [x1, y1] = xy(a.u.slice(0, 2)), [x2, y2] = xy(a.u.slice(2, 4));
        const L = Math.hypot(x2 - x1, y2 - y1), k = (L - .32) / L;
        h += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + (x1 + (x2 - x1) * k) + '" y2="' + (y1 + (y2 - y1) * k) + '" stroke="' + a.c + '" stroke-width=".17" stroke-linecap="round" opacity=".85" marker-end="url(#ah' + i + ')"/>';
      });
      h += '</svg>';
    }
    el.innerHTML = h;
  }
  el.addEventListener('click', ev => {
    if (!B.interactive) return;
    const sqEl = ev.target.closest('.s'); if (!sqEl) return;
    const s = sqEl.dataset.s; const ch = C.load(B.fen); if (!ch) return;
    if (!legal.length || legal.fen !== B.fen) { legal = ch.moves({ verbose: true }); legal.fen = B.fen; }
    if (B.sel) {
      const ms = legal.filter(m => m.from === B.sel && m.to === s);
      if (ms.length) {
        const from = B.sel; B.sel = null;
        if (ms.length > 1 || ms[0].promotion) { promote(ch.turn(), pr => { const u = from + s + pr; B.onMove && B.onMove(u); }); draw(); return; }
        B.onMove && B.onMove(from + s); draw(); return;
      }
    }
    const p = ch.get(s);
    B.sel = p && p.color === ch.turn() ? (B.sel === s ? null : s) : null;
    draw();
  });
  return B;
}
function promote(color, cb) {
  const box = $('#modalBox');
  box.innerHTML = '<h3>Promote to</h3><div class="prom">' + ['q', 'r', 'b', 'n'].map(p => '<button type="button" data-p="' + p + '" aria-label="' + C.NAME[p] + '"><div class="board" style="box-shadow:none;background:none;display:block;border-radius:0"><div class="pc ' + color + p.toUpperCase() + '" style="position:absolute;inset:0;background-size:100%"></div></div></button>').join('') + '</div>';
  $('#modal').classList.add('on');
  box.onclick = e => { const b = e.target.closest('button[data-p]'); if (!b) return; $('#modal').classList.remove('on'); box.onclick = null; cb(b.dataset.p); };
}

/* ---------------- engine ---------------- */
// Stockfish 19 lite. Tried in order: this site's own copy (WebAssembly), jsDelivr's copy (WebAssembly, checked
// against the official file's SHA-256), then the pure-JavaScript build (slow, for devices that can't run WebAssembly).
// The real error from each attempt is kept, and a failed start can be retried.
// makeEngine(): one Stockfish worker with its own queue. The main engine serves the page (coach, lessons, play);
// an analysis run adds a few more (see analysisLanes) so several games are analysed at once, one per processor core.
function makeEngine(opt) {
  opt = opt || {};
  let w = null, ready = null, listeners = [], q = Promise.resolve();
  const state = { status: 'idle', err: '', kind: null, slow: false, log: [], stage: '' };
  const SF_JS = 'https://cdn.jsdelivr.net/npm/stockfish@19.0.1/bin/stockfish-19-lite-single.js';
  const SF_WASM_JS = 'https://cdn.jsdelivr.net/npm/stockfish-19-lite-wasm@19.0.1/stockfish-19-lite-single.wasm.js';
  const SF_SHA = 'ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de';
  const SF_ASM = 'https://cdn.jsdelivr.net/npm/stockfish@19.0.1/bin/stockfish-19-asm.js';
  function cdnWasmURL() {
    const src = 'const q=[];self.onmessage=e=>q.push(e.data);(async()=>{try{' +
      'postMessage("engine-stage downloading");importScripts(' + JSON.stringify(SF_WASM_JS) + ');' +
      'postMessage("engine-stage checking");const W=self.STOCKFISH_19_LITE_SINGLE_WASM;const bin=atob(W.base64);const bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);' +
      'if(self.crypto&&crypto.subtle){const d=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));const hex=Array.from(d,x=>x.toString(16).padStart(2,"0")).join("");' +
      'if(hex!==' + JSON.stringify(SF_SHA) + '){postMessage("engine-error checksum mismatch");return;}}' +
      'delete self.STOCKFISH_19_LITE_SINGLE_WASM;' +
      'self.fetch=()=>Promise.resolve(new Response(bytes,{status:200,headers:{"Content-Type":"application/wasm"}}));' +
      'postMessage("engine-stage starting");self.onmessage=null;importScripts(' + JSON.stringify(SF_JS) + ');' +
      'for(const m of q)self.onmessage({data:m});' +
      '}catch(err){postMessage("engine-error "+(err&&err.message||err));}})();';
    return URL.createObjectURL(new Blob([src], { type: 'text/javascript' })) + '#sf.wasm';
  }
  function importURL(url) { return URL.createObjectURL(new Blob(['postMessage("engine-stage downloading");importScripts(' + JSON.stringify(url) + ');'], { type: 'text/javascript' })); }
  const ATTEMPTS = [
    { id: 'site', label: 'engine on this site', make: () => new Worker('engine/sf19-lite.js'), ms: 60000 },
    { id: 'cdn', label: 'engine from jsDelivr', make: () => new Worker(cdnWasmURL()), ms: 60000 },
    { id: 'site-js', label: 'compatibility engine on this site', make: () => new Worker('engine/sf19-asm.js'), ms: 90000, slow: true },
    { id: 'cdn-js', label: 'compatibility engine from jsDelivr', make: () => new Worker(importURL(SF_ASM)), ms: 90000, slow: true }
  ];
  function label() {
    const L = typeof currentLayer === 'function' ? currentLayer() : null;
    return state.status === 'ready' ? 'Stockfish 19' + (state.slow ? ' (compatibility mode)' : '') + (L ? ' · ' + L.name + ' layer' : '') : state.status === 'loading' ? 'Engine: starting…' : state.status === 'error' ? 'Engine unavailable' : 'Engine: idle';
  }
  function setState(s, e) { state.status = s; if (e != null) state.err = e; if (!opt.main) return; const el = $('#engState'); if (el) el.textContent = label(); }
  function tryOne(a) {
    return new Promise((res, rej) => {
      let wk = null, done = false, timer = null, stage = 'loading';
      const fail = msg => { if (done) return; done = true; clearTimeout(timer); try { wk && wk.terminate(); } catch (e) {} rej(new Error(msg)); };
      try { wk = a.make(); } catch (e) { fail('could not create a worker: ' + (e && e.message || e)); return; }
      wk.onmessage = ev => {
        const l = typeof ev.data === 'string' ? ev.data : '';
        if (l.startsWith('engine-stage ')) { stage = l.slice(13); state.stage = a.label + ': ' + stage; return; }
        if (l.startsWith('engine-error')) { fail(l.slice(13) + ' (while ' + stage + ')'); return; }
        if (l === 'uciok') { stage = 'handshake'; wk.postMessage('setoption name Hash value ' + (opt.hash || 32)); wk.postMessage('isready'); }
        else if (l === 'readyok' && !done) { done = true; clearTimeout(timer); res(wk); }
      };
      wk.onerror = e => { if (e && e.preventDefault) e.preventDefault(); fail((e && e.message ? e.message : 'the engine file failed to load') + ' (while ' + stage + ')'); };
      timer = setTimeout(() => fail('no answer after ' + Math.round(a.ms / 1000) + 's (stuck while ' + stage + ')'), a.ms);
      try { wk.postMessage('uci'); } catch (e) { fail(String(e)); }
    });
  }
  function start() {
    if (ready) return ready;
    ready = (async () => {
      setState('loading', ''); state.log = [];
      for (const a of (opt.only ? ATTEMPTS.filter(x => x.id === opt.only) : ATTEMPTS)) {
        state.stage = a.label;
        try {
          const wk = await tryOne(a);
          w = wk; state.kind = a.id; state.slow = !!a.slow; listeners = [];
          w.onmessage = ev => { const l = typeof ev.data === 'string' ? ev.data : ''; if (l) for (const f of [...listeners]) f(l); };
          w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); crashed('engine crashed: ' + (e && e.message || 'unknown error')); };
          setState('ready', '');
          return;
        } catch (e) { state.log.push(a.label + ': ' + e.message); }
      }
      const msg = state.log.join(' | ');
      setState('error', msg);
      throw new Error(msg);
    })();
    ready.catch(() => { ready = null; });
    return ready;
  }
  function crashed(msg) { try { w && w.terminate(); } catch (e) {} w = null; ready = null; setState('error', msg); for (const f of [...listeners]) f('__crash__'); }
  function restart() { try { w && w.terminate(); } catch (e) {} w = null; ready = null; listeners = []; q = Promise.resolve(); return start(); }
  function analyse(fen, o) {
    o = o || {};
    const job = () => new Promise((res, rej) => {
      const lines = {};
      const limit = o.movetime ? o.movetime + 15000 : Math.max(30000, (o.depth || 12) * (state.slow ? 12000 : 4000));
      const timer = setTimeout(() => { listeners = listeners.filter(x => x !== f); try { w.postMessage('stop'); } catch (e) {} rej(new Error('search timed out')); }, limit);
      const f = l => {
        if (l === '__crash__') { clearTimeout(timer); listeners = listeners.filter(x => x !== f); rej(new Error(state.err)); return; }
        if (l.startsWith('info') && l.includes(' pv ')) {
          const mp = +((/ multipv (\d+)/.exec(l) || [0, 1])[1]);
          const sc = / score (cp|mate) (-?\d+)/.exec(l);
          if (sc && !/ (lower|upper)bound/.test(l)) lines[mp] = { multipv: mp, depth: +(/ depth (\d+)/.exec(l) || [0, 0])[1], cp: sc[1] === 'cp' ? +sc[2] : null, mate: sc[1] === 'mate' ? +sc[2] : null, pv: l.split(' pv ')[1].trim().split(' ') };
        } else if (l.startsWith('bestmove')) {
          clearTimeout(timer); listeners = listeners.filter(x => x !== f);
          const out = Object.values(lines).sort((a, b) => a.multipv - b.multipv);
          const bm = l.split(' ')[1];
          if (!out.length && bm && bm !== '(none)') out.push({ multipv: 1, cp: 0, mate: null, pv: [bm] });
          res({ lines: out, bestmove: bm });
        }
      };
      listeners.push(f);
      const d = state.slow ? Math.min(o.depth || 12, 10) : (o.depth || 12);
      w.postMessage('setoption name MultiPV value ' + (o.multipv || 1));
      w.postMessage('position fen ' + fen);
      w.postMessage(o.movetime ? 'go movetime ' + o.movetime : 'go depth ' + d);
    });
    const p = q.then(() => start()).then(job);
    q = p.catch(() => {});
    return p;
  }
  function newGame() { const p = q.then(() => start()).then(() => new Promise(res => { const f = l => { if (l === 'readyok' || l === '__crash__') { listeners = listeners.filter(x => x !== f); res(); } }; listeners.push(f); w.postMessage('ucinewgame'); w.postMessage('isready'); setTimeout(() => { listeners = listeners.filter(x => x !== f); res(); }, 15000); })); q = p.catch(() => {}); return p; }
  function terminate() { try { w && w.terminate(); } catch (e) {} w = null; ready = null; listeners = []; q = Promise.resolve(); state.status = 'idle'; }
  return { start, restart, analyse, newGame, terminate, state, refreshLabel: () => setState(state.status) };
}
const Engine = makeEngine({ main: true });
// How many engines analyse at once: one per core, leaving one core for the page, at most 4 (6 on 12+ cores),
// 2 on phones, 1 for the slow compatibility build or a device with little memory. Each uses a 32 MB hash, like the main one, so a game gets the same evaluation whichever engine analysed it.
function analysisLanes() {
  if (Engine.state.slow) return 1;
  const cores = navigator.hardwareConcurrency || 2, mem = navigator.deviceMemory || 4;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform || ''));
  let n = Math.max(1, cores - 1);
  n = Math.min(n, mobile ? 2 : cores >= 12 ? 6 : 4, mem <= 2 ? 1 : mem < 4 ? 2 : 8);
  const forced = LS.get('lanes', null); if (forced) n = Math.max(1, Math.min(8, +forced));
  return n;
}

/* ---------------- games: parsing & fetching ---------------- */
function parseTime(dateStr, timeStr) {
  if (!dateStr || dateStr.includes('?')) return 0;
  const [y, m, d] = dateStr.split('.').map(Number); const [hh, mm, ss] = (timeStr || '00:00:00').split(':').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, ss || 0);
}
function parsePGN(text, user, extra) {
  extra = extra || {};
  const H = {}; text.replace(/\[(\w+)\s+"([^"]*)"\]/g, (m, k, v) => { H[k] = v; return m; });
  if (H.Variant && !/^standard$/i.test(H.Variant)) return null;
  if (H.SetUp === '1' && H.FEN && H.FEN !== START) return null;
  if (!H.Result || H.Result === '*') return null;
  const u = user.toLowerCase();
  const white = (extra.white && extra.white.username) || H.White || '', black = (extra.black && extra.black.username) || H.Black || '';
  const color = white.toLowerCase() === u ? 'w' : black.toLowerCase() === u ? 'b' : null;
  if (!color) return null;
  const ch = new Chess();
  try { ch.loadPgn(text); } catch (e) { return null; }
  const hist = ch.history({ verbose: true });
  if (hist.length < 8) return null;
  const moves = hist.map(m => m.from + m.to + (m.promotion || ''));
  const clocks = []; const body = text.slice(text.lastIndexOf(']') + 1);
  body.replace(/%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)/g, (m, h, mi, s) => { clocks.push(+h * 3600 + +mi * 60 + +s); return m; });
  const tc = extra.time_control || H.TimeControl || '';
  let base = null, inc = 0; if (/^\d+(\+\d+)?$/.test(tc)) { const p = tc.split('+'); base = +p[0]; inc = +(p[1] || 0); }
  const est = base == null ? null : base + 40 * inc;
  const timeClass = extra.time_class || (tc.includes('/') ? 'daily' : est == null ? 'other' : est < 180 ? 'bullet' : est < 600 ? 'blitz' : 'rapid');
  const wElo = +((extra.white && extra.white.rating) || H.WhiteElo) || 0, bElo = +((extra.black && extra.black.rating) || H.BlackElo) || 0;
  const result = H.Result === '1/2-1/2' ? 'draw' : ((H.Result === '1-0') === (color === 'w') ? 'win' : 'loss');
  const endTime = extra.end_time ? extra.end_time * 1000 : parseTime(H.EndDate || H.UTCDate || H.Date, H.EndTime || H.UTCTime);
  const url = extra.url || H.Link || '';
  const id = url || [H.Site, H.Date, white, black, moves.length, H.EndTime || H.UTCTime || '', moves.slice(-3).join('')].join('|');
  return {
    id, moves, clocks: timeClass === 'daily' || clocks.length !== moves.length ? [] : clocks,
    meta: { id, url, white, black, userColor: color, userRating: color === 'w' ? wElo : bElo, oppRating: color === 'w' ? bElo : wElo, oppName: color === 'w' ? black : white, result, termination: H.Termination || '', timeClass, base: timeClass === 'daily' ? null : base, inc, endTime, eco: H.ECO || '', ecoUrl: extra.eco || H.ECOUrl || '', rated: extra.rated != null ? extra.rated : true }
  };
}
function splitPGN(txt) { return txt.replace(/\r/g, '').split(/\n\s*\n(?=\s*\[Event )/).map(s => s.trim()).filter(s => s.startsWith('[')); }
let apiOk = false;
async function api(url, tries) {
  tries = tries || 0; let r;
  try { r = await fetch(url); } catch (e) {
    if (apiOk && tries < 4) { await sleep(1500 * (tries + 1)); return api(url, tries + 1); }
    const err = new Error('blocked'); err.blocked = true; throw err;
  }
  if (r.status === 429 && tries < 6) { await sleep(2000 * (tries + 1)); return api(url, tries + 1); }
  if (r.status === 404) { const e = new Error('not found'); e.status = 404; throw e; }
  if (!r.ok) throw new Error('Chess.com answered ' + r.status);
  apiOk = true; return r.json();
}
function thisMonth() { const d = new Date(); return d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0'); }
async function collectChessCom(user, opt, onProg) {
  const arch = await api('https://api.chess.com/pub/player/' + encodeURIComponent(user) + '/games/archives');
  const months = (arch.archives || []).slice().reverse();
  const out = []; let mi = 0, seen = 0;
  for (const url of months) {
    mi++; onProg('Fetching ' + url.split('/games/')[1] + ' (' + mi + ' of ' + months.length + ' months, ' + out.length + ' games match so far)', mi / months.length);
    const ym = url.split('/games/')[1]; const key = user + '|' + ym;
    let rec = ym !== thisMonth() ? await DB.get('raw', key) : null;
    if (!rec) {
      const j = await api(url);
      rec = { key, games: (j.games || []).map(g => ({ url: g.url, pgn: g.pgn, time_class: g.time_class, time_control: g.time_control, rated: g.rated, rules: g.rules, end_time: g.end_time, eco: g.eco, white: { username: g.white && g.white.username, rating: g.white && g.white.rating }, black: { username: g.black && g.black.username, rating: g.black && g.black.rating } })) };
      await DB.put('raw', rec);
    }
    for (const g of rec.games.slice().reverse()) {
      seen++;
      if (!g.pgn || (g.rules && g.rules !== 'chess')) continue;
      if (opt.rated && g.rated === false) continue;
      if (!opt.classes.includes(g.time_class)) continue;
      const side = (g.white.username || '').toLowerCase() === user ? 'white' : 'black';
      if ((g[side].rating || 0) < opt.floor) continue;
      const p = parsePGN(g.pgn, user, g); if (p) out.push(p);
      if (opt.limit && out.length >= opt.limit) return { games: out, seen };
    }
  }
  return { games: out, seen };
}
function collectFromText(texts, user, opt) {
  const out = [], ids = new Set(); let seen = 0;
  for (const t of texts) for (const one of splitPGN(t)) {
    seen++;
    const p = parsePGN(one, user); if (!p || ids.has(p.id)) continue;
    if (p.meta.userRating < opt.floor) continue;
    if (!opt.classes.includes(p.meta.timeClass)) continue;
    ids.add(p.id); out.push(p);
  }
  out.sort((a, b) => b.meta.endTime - a.meta.endTime);
  return { games: opt.limit ? out.slice(0, opt.limit) : out, seen };
}

/* ---------------- analysis runner ---------------- */
const RUN = { active: false, paused: false, stop: false };
let wakeLock = null;
async function keepAwake(on) {
  try { if (on && navigator.wakeLock && !wakeLock) wakeLock = await navigator.wakeLock.request('screen'); if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; } } catch (e) { wakeLock = null; }
}
const keyOf = (user, id, depth) => user + '|' + id + '|d' + depth;
function storedFor(user, id, depth) {
  let best = null;
  for (const r of STORE.values()) if (r.user === user && r.id === id && r.depth >= depth && (!best || r.depth > best.depth)) best = r;
  return best;
}
async function runAnalysis(user, games, depth) {
  if (RUN.active) return;
  RUN.active = true; RUN.paused = false; RUN.stop = false; keepAwake(true);
  $('#progCard').hidden = false; $('#pauseBtn').textContent = 'Pause';
  await loadUser(user);
  const todo = games.filter(g => !storedFor(user, g.id, depth));
  const total = todo.reduce((n, g) => n + g.moves.length + 1, 0);
  let done = 0, t0 = performance.now(), posDone = 0, started = 0, lanes = [Engine], failed = null;
  const upd = (txt) => {
    const el = (performance.now() - t0) / 1000;
    const per = posDone ? el / posDone : 0.15;
    const left = Math.max(0, total - posDone) * per;
    $('#progBar').style.width = (total ? posDone / total * 100 : 100) + '%';
    $('#progTitle').textContent = RUN.paused ? 'Paused' : 'Analysing game ' + Math.min(Math.max(started, 1), todo.length) + ' of ' + todo.length + (lanes.length > 1 ? ' (' + lanes.length + ' at a time)' : '');
    $('#progEta').textContent = posDone > 20 ? '~' + (left > 5400 ? (left / 3600).toFixed(1) + ' h' : Math.ceil(left / 60) + ' min') + ' left' : '';
    $('#progText').textContent = txt || ((games.length - todo.length) + ' already analysed on this device · ' + done + ' new games done');
  };
  if (!todo.length) { upd('All ' + games.length + ' games were already analysed at this depth.'); }
  $('#progTitle').textContent = 'Starting the engine';
  const est = setInterval(() => { $('#progText').textContent = 'Starting Stockfish (the first time it downloads about 2 MB)… ' + (Engine.state.stage || ''); }, 500);
  try { await Engine.start(); } catch (e) {
    clearInterval(est); RUN.active = false; keepAwake(false);
    $('#progTitle').textContent = 'The engine could not start';
    $('#progText').innerHTML = 'Details: ' + esc(Engine.state.err) + '<br><button type="button" class="go" id="engRetry" style="margin-top:10px">Try again</button>';
    $('#engRetry').onclick = () => { $('#progText').textContent = 'Retrying…'; runAnalysis(user, games, depth); };
    return;
  }
  // extra engines, one per spare core; any that fail to start are simply left out
  const want = Math.min(analysisLanes(), Math.max(1, todo.length)), extra = [];
  for (let k = 1; k < want; k++) extra.push(makeEngine({ only: Engine.state.kind }));
  await Promise.all(extra.map(E => E.start().then(() => lanes.push(E), () => E.terminate())));
  clearInterval(est);
  if (Engine.state.slow) depth = Math.min(depth, 10);
  const queue = todo.slice();
  // one game on one engine; returns the evals, or null if stopped
  async function oneGame(E, g) {
    await E.newGame();
    const ch = C.load(START); const fens = [ch.fen()];
    for (const u of g.moves) { C.tryMove(ch, u); fens.push(ch.fen()); }
    const evals = [];
    for (let i = 0; i < fens.length; i++) {
      while (RUN.paused && !RUN.stop) { upd(); await sleep(300); }
      if (RUN.stop) return null;
      const c = C.load(fens[i]); const term = C.terminalOf(c);
      if (term) { evals.push({ terminal: term }); posDone++; continue; }
      let r;
      try { r = await E.analyse(fens[i], { depth, multipv: 2 }); }
      catch (err) {
        $('#progText').textContent = 'An engine stopped (' + err.message + '). Restarting it…';
        await E.restart(); await E.newGame(); r = await E.analyse(fens[i], { depth, multipv: 2 }); // a second failure ends this lane
      }
      const l1 = r.lines[0] || { cp: 0, pv: [r.bestmove] }, l2 = r.lines[1];
      evals.push({ cp: l1.cp, mate: l1.mate, best: l1.pv[0], pv: l1.pv.slice(0, 8), cp2: l2 ? l2.cp : null, mate2: l2 ? l2.mate : null, best2: l2 ? l2.pv[0] : null });
      posDone++;
      if (posDone % 4 === 0) upd();
    }
    return evals;
  }
  async function lane(E) {
    for (let g; !RUN.stop && (g = queue.shift());) {
      started++;
      let evals;
      try { evals = await oneGame(E, g); }
      catch (err) {
        queue.unshift(g); started--;
        if (E !== Engine) { E.terminate(); lanes = lanes.filter(x => x !== E); upd(); return; } // the other engines carry on
        failed = err; RUN.stop = true; return;
      }
      if (!evals) return;
      const rec = { key: keyOf(user, g.id, depth), user, id: g.id, depth, meta: g.meta, moves: g.moves, clocks: g.clocks, evals, v: CORE_VER, at: Date.now() };
      rec.recs = C.analyseGame({ moves: g.moves, clocks: g.clocks, base: g.meta.base, inc: g.meta.inc }, evals);
      STORE.set(rec.key, rec); await DB.put('games', rec);
      done++; REPORT_DIRTY = true; upd();
      if (done % 5 === 0 || done === 1) liveSummary(user);
    }
  }
  upd();
  await Promise.all(lanes.map(lane));
  for (const E of extra) E.terminate();
  RUN.active = false; keepAwake(false);
  if (failed) {
    $('#progTitle').textContent = 'The engine stopped';
    $('#progText').innerHTML = 'Details: ' + esc(failed.message) + '. Finished games are saved. <button type="button" class="go" id="engRetry">Continue</button>';
    $('#engRetry').onclick = () => { Engine.restart().catch(() => {}); runAnalysis(user, games, depth); };
    REPORT_DIRTY = true; savedNote(); return;
  }
  $('#progTitle').textContent = RUN.stop ? 'Stopped' : 'Done';
  $('#progBar').style.width = '100%'; $('#progEta').textContent = '';
  REPORT_DIRTY = true; savedNote();
  const Rr = ensureReport(); const lay = currentLayer();
  $('#progText').textContent = done + ' new games analysed.' + (lay ? ' Your engine layer: ' + lay.name + ' (' + lay.gm + ').' : '') + ' Opening your report…';
  setTimeout(() => { location.hash = 'report'; }, 700);
  if (done) homeTip();
}
// Safari clears a site's saved data (IndexedDB, the cache holding the coach's model) after 7 days of browsing
// without a visit; a web app on the Home Screen is exempt. Said once, on iPhone and iPad Safari, after the first
// games are saved. A Home Screen app keeps its own storage, so the games are analysed there once more.
function homeTip() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform || ''));
  const standalone = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  if (!ios || standalone || LS.get('homeTip', null)) return;
  LS.set('homeTip', Date.now());
  const el = document.createElement('div'); el.className = 'dbnote'; el.setAttribute('role', 'status');
  el.innerHTML = '<span>Tip: Safari clears a site\'s saved data after 7 days of browsing without visiting it, and that would include these analysed games. To keep them, add Chess Lens to your Home Screen (Share, then Add to Home Screen). The Home Screen app has its own storage, so analyse your games there once.</span> <button type="button" class="alt">Got it</button>';
  el.querySelector('button').onclick = () => el.remove(); document.body.appendChild(el);
}
function liveSummary(user) {
  const list = gamesFor(user); if (!list.length) return;
  const A = C.aggregate(list.map(r => ({ meta: r.meta, recs: r.recs })));
  const M = C.metrics(A);
  $('#progText').textContent = list.length + ' games ready · your accuracy ' + f1(M.you.acc) + ' vs peers ' + f1(M.peers.acc) + '. You can open the Report tab any time.';
}

/* ---------------- report data ---------------- */
let REPORT = null, REPORT_DIRTY = true;
function settings() { return LS.get('settings', { user: '', floor: 0, classes: ['blitz', 'rapid', 'daily'], limit: 100, depth: 12, rated: true }); }
function gamesFor(user, floor, classes) {
  const s = settings(); floor = floor != null ? floor : s.floor; classes = classes || s.classes;
  const by = new Map();
  for (const r of STORE.values()) {
    if (r.user !== user) continue;
    if ((r.meta.userRating || 0) < floor) continue;
    if (classes && !classes.includes(r.meta.timeClass)) continue;
    const cur = by.get(r.id); if (!cur || r.depth > cur.depth) by.set(r.id, r);
  }
  const out = [...by.values()];
  for (const r of out) if (!r.recs || r.v !== CORE_VER) { r.recs = C.analyseGame({ moves: r.moves, clocks: r.clocks, base: r.meta.base, inc: r.meta.inc }, r.evals); r.v = CORE_VER; DB.put('games', r); }
  return out.sort((a, b) => b.meta.endTime - a.meta.endTime);
}
function buildReport() {
  const s = settings(); if (!s.user) return null;
  const list = gamesFor(s.user);
  if (!list.length) return null;
  const A = C.aggregate(list.map(r => ({ meta: r.meta, recs: r.recs })));
  const M = C.metrics(A); const SW = C.strengthsWeaknesses(M); const PF = C.puzzleFocus(M);
  const CA = C.mistakeCauses(list.map(r => ({ meta: r.meta, recs: r.recs })));
  const SP = C.sacrificeProfile(list.map(r => ({ meta: r.meta, recs: r.recs, evals: r.evals })));
  const ST = C.styleProfile(M, A, { CA, SP });
  REPORT = { A, M, SW, ST, PF, CA, SP, list, user: s.user, floor: s.floor, classes: s.classes };
  REPORT_DIRTY = false; LESSONS = null;
  REPORT.layer = assignLayer(REPORT);
  if (typeof analystTick === 'function') { try { analystTick(REPORT); } catch (e) { console.warn('analyst', e); } }
  return REPORT;
}
function ensureReport() { if (REPORT_DIRTY || !REPORT) buildReport(); return REPORT; }

/* ---------------- report rendering ---------------- */
function pairRows(rows, opt) {
  opt = opt || {}; const max = opt.max || Math.max(1, ...rows.flatMap(r => [r.you || 0, r.peer || 0]));
  const fmt = opt.fmt || f1;
  return rows.filter(r => r.you != null || r.peer != null).map(r => '<div class="pair"><div class="t">' + esc(r.label) + (r.n != null ? '<br><small>' + r.n + ' moves</small>' : '') + '</div>' +
    '<div class="b" style="width:' + Math.max(1, (r.you || 0) / max * 82) + '%"><span>' + fmt(r.you) + '</span></div>' +
    '<div class="b p" style="width:' + Math.max(1, (r.peer || 0) / max * 82) + '%"><span>' + fmt(r.peer) + '</span></div></div>').join('');
}
const LEG = '<div class="legend"><span><i style="background:var(--you)"></i>You</span><span><i style="background:var(--peer)"></i>Peers (your opponents)</span></div>';
function fmtSkill(x, v) { return x.unit === 'pct' ? pct(v) : x.unit === 'per100' ? f1(v) + '/100' : f1(v); }
function skillRows(list) {
  const mx = Math.max(0.5, ...list.map(x => Math.abs(x.score)));
  return list.map(x => {
    const w = Math.min(50, Math.abs(x.score) / mx * 50), good = x.score >= 0;
    return '<div class="div"><div>' + esc(x.label) + '</div><div class="track"><i style="background:' + (good ? 'var(--good)' : 'var(--bad)') + ';' + (good ? 'left:50%' : 'right:50%') + ';width:' + w + '%"></i></div><div class="vals">You ' + fmtSkill(x, x.you) + ' · Peers ' + fmtSkill(x, x.peer) + ' · ' + x.n + ' samples</div></div>';
  }).join('');
}
function wdlBar(o, label) {
  const n = o.win + o.draw + o.loss; if (!n) return '';
  const w = v => (v / n * 100).toFixed(1) + '%';
  return '<div style="margin:10px 0"><div class="row" style="justify-content:space-between;font-size:14px"><span>' + esc(label) + '</span><span class="mute">' + o.win + 'W · ' + o.draw + 'D · ' + o.loss + 'L (' + Math.round((o.win + o.draw / 2) / n * 100) + '%)</span></div><div style="display:flex;gap:2px;height:14px;border-radius:4px;overflow:hidden"><i style="width:' + w(o.win) + ';background:var(--good)"></i><i style="width:' + w(o.draw) + ';background:var(--peer)"></i><i style="width:' + w(o.loss) + ';background:var(--bad)"></i></div></div>';
}
function renderReport() {
  const R = ensureReport(); const body = $('#reportBody');
  if (!R) { body.innerHTML = '<div class="wrap empty">Analyse some games first. The report fills in as games finish.</div>'; return; }
  const { A, M, SW } = R, Y = M.you, P = M.peers;
  const clsLabel = R.classes.map(c => c[0].toUpperCase() + c.slice(1)).join(', ');
  let h = '<div class="band"><div class="wrap"><h1 style="margin:0">' + (Y.acc >= P.acc ? 'You out-play your rating peers by ' + f1(Y.acc - P.acc) + ' accuracy points' : 'Your peers are ' + f1(P.acc - Y.acc) + ' accuracy points sharper, and here is where') + '</h1>' +
    '<p style="opacity:.9;margin-top:8px">' + A.n + ' games by ' + esc(R.user) + ' · rated ' + Math.round(A.minRating) + '–' + Math.round(A.maxRating) + ' (opponents averaged ' + Math.round(A.avgOpp) + ') · ' + esc(clsLabel) + ' · min rating ' + R.floor + '</p>' +
    '<div class="kpis"><div class="kpi"><div class="v">' + f1(Y.acc) + '</div><div class="l">Your accuracy (peers ' + f1(P.acc) + ')</div></div>' +
    '<div class="kpi"><div class="v">' + pct(Y.tactics) + '</div><div class="l">Winning shots found (peers ' + pct(P.tactics) + ')</div></div>' +
    '<div class="kpi"><div class="v">' + f1(Y.blunders) + '</div><div class="l">Blunders per 100 moves (peers ' + f1(P.blunders) + ')</div></div>' +
    '<div class="kpi"><div class="v">' + Math.round((A.results.win + A.results.draw / 2) / A.n * 100) + '%</div><div class="l">Score · ' + A.results.win + 'W ' + A.results.draw + 'D ' + A.results.loss + 'L</div></div></div>' +
    (R.layer ? '<a href="#style" class="laycard"><span class="note" style="color:inherit;opacity:.85">' + (R.layer.seen ? 'Your engine layer' : 'New: your engine layer, assigned from ' + (R.layer.from === 'games+test' ? 'your games and personality test' : R.layer.from === 'test' ? 'your personality test' : 'your games')) + '</span><b>' + esc(C.layerFor(R.layer.id).name) + '</b><span>Exemplar: ' + esc(C.layerFor(R.layer.id).gm) + '. ' + esc(R.layer.why[0] || '') + ' See why →</span></a>' : '') +
    '<form class="row" id="floorForm" style="margin-top:16px"><label style="display:flex;gap:8px;align-items:center;font-size:14px">Only games where I was rated at least <input id="floorIn" type="number" inputmode="numeric" value="' + R.floor + '" style="width:110px"></label><button class="go" type="submit">Update</button></form></div></div>';
  // strengths & weaknesses
  h += '<div class="sec"><div class="wrap"><h2>Strengths and weaknesses</h2><p class="lead">Each one compares you with your opponents in the same games, so the baseline is always players of your rating.</p><div class="grid2">' +
    '<div><h3>Strengths</h3><div class="sw good">' + (SW.strengths.length ? SW.strengths.map(x => '<div class="it"><b>' + esc(x.label) + '</b><span class="n">You ' + fmtSkill(x, x.you) + ' vs peers ' + fmtSkill(x, x.peer) + ' · ' + esc(x.why) + '</span></div>').join('') : '<div class="it">No clear strengths yet; more games will sharpen this.</div>') + '</div></div>' +
    '<div><h3>Weaknesses</h3><div class="sw badd">' + (SW.weaknesses.length ? SW.weaknesses.map(x => '<div class="it"><b>' + esc(x.label) + '</b><span class="n">You ' + fmtSkill(x, x.you) + ' vs peers ' + fmtSkill(x, x.peer) + ' · ' + esc(x.why) + '</span></div>').join('') : '<div class="it">No clear weaknesses against your peers. Nice.</div>') + '</div></div></div></div></div>';
  // why you make mistakes
  const CA = R.CA;
  h += '<div class="sec"><div class="wrap"><h2>Why you make your mistakes</h2><p class="lead">Patterns in <i>when</i> and <i>how</i> your ' + CA.nErr + ' mistakes happen, each checked against your peers so normal human weaknesses don\'t count against you.</p>' +
    (CA.list.length ? '<div class="why">' + CA.list.slice(0, 6).map((x, i) => '<div class="it"><div class="k">#' + (i + 1) + '</div><h3>' + esc(x.title) + '</h3><p>' + esc(x.why) + '</p><p class="note">' + esc(x.ev) + '</p><p class="fix"><b>Habit to build:</b> ' + esc(x.fix) + '</p></div>').join('') + '</div>' + (CA.list.length > 6 ? '<details style="margin-top:10px"><summary>More patterns</summary><div class="why">' + CA.list.slice(6).map(x => '<div class="it"><h3>' + esc(x.title) + '</h3><p>' + esc(x.why) + '</p><p class="note">' + esc(x.ev) + '</p></div>').join('') + '</div></details>' : '') : '<p class="mute">No behaviour pattern stands out from your peers yet. Patterns need roughly 30+ analysed games to show up reliably.</p>') + '</div></div>';
  // your sacrifices vs peers vs masters
  {
    const SP = R.SP, ref = C.sacRef() || {};
    const row = (name, o, note) => o ? '<tr><td>' + esc(name) + (note ? '<br><small class="mute">' + esc(note) + '</small>' : '') + '</td><td>' + (o.perGame != null ? (o.perGame * 10).toFixed(1) : '–') + '</td><td>' + pct(o.sound) + '</td><td>' + pct(o.speculative != null ? o.speculative + o.unsound : null) + '</td><td>' + pct(o.crack) + '</td><td>' + (o.score != null ? Math.round(o.score * 100) + '%' : '–') + '</td><td>' + (o.n || 0) + '</td></tr>' : '';
    h += '<div class="sec"><div class="wrap"><h2>Your sacrifices</h2><p class="lead">Every time you gave up 2+ points of material that the engine didn\'t force you to lose, and the opponent took it. "Sound" means the engine rates the sacrifice within 2% of the best move; "speculative or unsound" means it costs 6%+ winning chances. "Opponent cracked" means a 10%+ mistake by the opponent within three moves.</p><div class="scroll"><table class="stack"><thead><tr><th>Player</th><th>Per 10 games</th><th>Sound</th><th>Speculative or unsound</th><th>Opponent cracked</th><th>Score after</th><th>Sacrifices</th></tr></thead><tbody>' +
      row('You', SP.you) + row('Peers (your opponents)', SP.peers) + ['Tal', 'Kasparov', 'Alekhine', 'Fischer', 'Karpov', 'Carlsen'].map(k => row(k, ref[k], ref[k] ? ref[k].games + ' classical games' : '')).join('') + '</tbody></table></div>' +
      '<p class="note">Different from "Finding winning sacrifices" in the skill map, which only counts positions where a sacrifice was the single winning move and asks whether you found it. This table is about the sacrifices you chose to play.</p></div></div>';
  }
  // full skill map
  const sm = SW.all.slice().sort((a, b) => b.score - a.score);
  const keyIdx = new Set(sm.slice(0, 8).concat(sm.slice(-8)));
  h += '<div class="sec"><div class="wrap"><h2>Full skill map</h2><p class="lead">Green bars: better than peers. Red bars: worse. Bar length shows how big and how reliable the gap is.</p>' + skillRows(sm.filter(x => keyIdx.has(x))) + (sm.length > keyIdx.size ? '<details style="margin-top:10px"><summary>Show all ' + sm.length + ' skills</summary>' + skillRows(sm) + '</details>' : '') + '</div></div>';
  // phases & pieces
  h += '<div class="sec"><div class="wrap"><div class="grid2"><div><h2>By game phase</h2>' + LEG + pairRows([{ label: 'Opening', you: Y.opening, peer: P.opening, n: Y.nOpening }, { label: 'Middlegame', you: Y.middlegame, peer: P.middlegame, n: Y.nMiddlegame }, { label: 'Endgame', you: Y.endgame, peer: P.endgame, n: Y.nEndgame }], { max: 100 }) + '<p class="note">Average move accuracy (0–100).</p></div>' +
    '<div><h2>By piece moved</h2>' + LEG + pairRows([['p', 'Pawn'], ['n', 'Knight'], ['b', 'Bishop'], ['r', 'Rook'], ['q', 'Queen'], ['k', 'King']].map(([k, l]) => ({ label: l, you: Y.pieces[k], peer: P.pieces[k], n: Y.nPieces[k] })), { max: 100 }) + '</div></div></div></div>';
  // move quality
  const per100 = (o, k, n) => (o[k] || 0) / Math.max(1, n) * 100;
  h += '<div class="sec"><div class="wrap"><h2>Move quality</h2><p class="lead">How often each Chess.com-style label appears, per 100 moves.</p>' + LEG +
    pairRows(CLS_ORDER.map(k => ({ label: k, you: per100(Y.cls, k, Y.moves), peer: per100(P.cls, k, P.moves) })), { fmt: v => v == null ? '–' : v.toFixed(1) }) + '</div></div>';
  // tactics table
  const themeRows = C.THEME_ORDER.map(t => ({ t, y: Y.themes[t], p: P.themes[t], ay: Y.allowed[t] || 0, ap: P.allowed[t] || 0 })).filter(x => (x.y && x.y.n) || x.ay).sort((a, b) => ((b.y ? b.y.n : 0) + b.ay) - ((a.y ? a.y.n : 0) + a.ay));
  h += '<div class="sec"><div class="wrap"><h2>Tactics by Chess.com puzzle theme</h2><p class="lead">"Chances" are moments in your games where one move clearly won. "Used against you" counts the tactics your mistakes allowed.</p><div class="scroll"><table class="stack"><thead><tr><th>Theme</th><th>You found</th><th>Peers found</th><th>Your chances</th><th>Used against you</th></tr></thead><tbody>' +
    themeRows.map(x => '<tr><td>' + esc(x.t) + '</td><td>' + (x.y && x.y.n ? pct(x.y.found / x.y.n) : '–') + '</td><td>' + (x.p && x.p.n ? pct(x.p.found / x.p.n) : '–') + '</td><td>' + (x.y ? x.y.n : 0) + '</td><td>' + x.ay + ' <small class="mute">(peers ' + x.ap + ')</small></td></tr>').join('') + '</tbody></table></div></div></div>';
  // time
  h += '<div class="sec"><div class="wrap"><div class="grid2"><div><h2>Time management</h2>' + LEG + pairRows([{ label: 'Clock normal', you: Y.normalTime, peer: P.normalTime }, { label: 'Clock low', you: Y.lowTime, peer: P.lowTime, n: Y.nLowTime }, { label: 'Fast moves', you: Y.fast, peer: P.fast, n: Y.nFast }, { label: 'Normal pace', you: Y.normalSpeed, peer: P.normalSpeed }, { label: 'Long thinks', you: Y.slow, peer: P.slow, n: Y.nSlow }], { max: 100 }) + '<p class="note">Lost on time in ' + Y.timeouts + ' game' + (Y.timeouts === 1 ? '' : 's') + ' (opponents: ' + P.timeouts + ').</p></div>' +
    '<div><h2>Results</h2>' + wdlBar(A.results, 'All games') + wdlBar(A.results.byColor.w, 'As White') + wdlBar(A.results.byColor.b, 'As Black') + Object.entries(A.results.byClass).map(([k, o]) => wdlBar(o, k[0].toUpperCase() + k.slice(1))).join('') +
    '<div class="legend"><span><i style="background:var(--good)"></i>Win</span><span><i style="background:var(--peer)"></i>Draw</span><span><i style="background:var(--bad)"></i>Loss</span></div>' +
    '<p class="note">Converted ' + pct(Y.conversion) + ' of winning positions (peers ' + pct(P.conversion) + ') and saved ' + pct(Y.saves) + ' of lost ones (peers ' + pct(P.saves) + ').</p></div></div></div></div>';
  // trend
  h += '<div class="sec"><div class="wrap"><h2>Accuracy over time</h2>' + LEG + '<svg id="trend" style="width:100%;height:220px;display:block" role="img" aria-label="Accuracy trend"></svg><div class="note" id="trendTip">Rolling average over 10 games. Tap the chart for a value.</div></div></div>';
  // openings
  const ops = Object.values(A.openings).sort((a, b) => b.n - a.n).slice(0, 16);
  h += '<div class="sec"><div class="wrap"><h2>Openings</h2><div class="scroll"><table class="stack"><thead><tr><th>Opening</th><th>Colour</th><th>Games</th><th>Score</th><th>Your accuracy</th></tr></thead><tbody>' +
    ops.map(o => '<tr><td>' + esc(o.name) + '</td><td>' + (o.color === 'w' ? 'White' : 'Black') + '</td><td>' + o.n + '</td><td>' + Math.round(o.score / o.n * 100) + '%</td><td>' + f1(C.mean(o.acc)) + '</td></tr>').join('') + '</tbody></table></div><p class="note" style="padding-bottom:24px">Openings come from Chess.com\'s opening tag on each game.</p></div></div>';
  body.innerHTML = h;
  $('#floorForm').onsubmit = e => { e.preventDefault(); const s = settings(); s.floor = +$('#floorIn').value || 0; LS.set('settings', s); REPORT_DIRTY = true; renderReport(); renderStyle(); };
  drawTrend(A.timeline);
}
let trendRO = null;
function drawTrend(tl) {
  const svg = $('#trend'); if (!svg) return;
  const pts = tl.filter(x => x.acc != null);
  const roll = (k) => pts.map((_, i) => { const s = pts.slice(Math.max(0, i - 9), i + 1).map(x => x[k]).filter(v => v != null); return s.length ? s.reduce((a, b) => a + b, 0) / s.length : null; });
  const ry = roll('acc'), rp = roll('peer');
  const draw = () => {
    const W = svg.clientWidth || 320, H = 220, pl = 34, pr = 10, pt = 10, pb = 26;
    if (pts.length < 2) { svg.innerHTML = '<text x="10" y="40" font-size="13">Needs at least 2 games.</text>'; return; }
    const all = ry.concat(rp).filter(v => v != null); const lo = Math.max(0, Math.floor(Math.min(...all) / 5) * 5 - 5), hi = Math.min(100, Math.ceil(Math.max(...all) / 5) * 5 + 5);
    const x = i => pl + i / (pts.length - 1) * (W - pl - pr), y = v => pt + (1 - (v - lo) / (hi - lo)) * (H - pt - pb);
    let g = '';
    for (let v = lo; v <= hi; v += Math.max(5, Math.round((hi - lo) / 4 / 5) * 5)) g += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--line)"/><text x="4" y="' + (y(v) + 4) + '" font-size="11" fill="var(--mute)">' + v + '</text>';
    const path = arr => arr.map((v, i) => v == null ? '' : (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1)).join('');
    g += '<path d="' + path(rp) + '" fill="none" stroke="var(--peer)" stroke-width="2"/><path d="' + path(ry) + '" fill="none" stroke="var(--you)" stroke-width="2"/>';
    g += '<text x="' + pl + '" y="' + (H - 6) + '" font-size="11" fill="var(--mute)">' + esc(dateStr(pts[0].t)) + '</text><text x="' + (W - pr) + '" y="' + (H - 6) + '" font-size="11" fill="var(--mute)" text-anchor="end">' + esc(dateStr(pts[pts.length - 1].t)) + '</text>';
    g += '<line id="tx" x1="0" x2="0" y1="' + pt + '" y2="' + (H - pb) + '" stroke="var(--mute)" opacity="0"/>';
    svg.innerHTML = g;
    svg.onclick = svg.onmousemove = ev => {
      const r = svg.getBoundingClientRect(); const i = Math.max(0, Math.min(pts.length - 1, Math.round((ev.clientX - r.left - pl) / (W - pl - pr) * (pts.length - 1))));
      const l = svg.querySelector('#tx'); l.setAttribute('x1', x(i)); l.setAttribute('x2', x(i)); l.setAttribute('opacity', '1');
      $('#trendTip').textContent = dateStr(pts[i].t) + ' · you ' + f1(ry[i]) + ' · peers ' + f1(rp[i]) + ' · rating ' + (pts[i].rating || '–');
    };
  };
  if (trendRO) trendRO.disconnect(); trendRO = new ResizeObserver(draw); trendRO.observe(svg);
}

/* ---------------- style rendering ---------------- */
const AXES = [['attacking', 'Positional', 'Attacking'], ['emotional', 'Calm', 'Emotional'], ['intuitive', 'Calculating', 'Intuitive'], ['studious', 'Playful', 'Studious']];
function axisHTML(vals, target, onDark) {
  // vals/target: {attacking..} in -1..1
  return AXES.map(([k, l, r]) => '<div class="axis' + (onDark ? '' : ' light') + '"><div class="ends"><span>' + l + '</span><span>' + r + '</span></div><div class="tr">' + (target ? '<i class="mg" style="left:' + ((target[k] + 1) * 50).toFixed(1) + '%"></i>' : '') + (vals ? '<i class="me" style="left:' + ((vals[k] + 1) * 50).toFixed(1) + '%"></i>' : '') + '</div></div>').join('');
}
function axObj(ax) { return { attacking: ax[0], emotional: ax[1], intuitive: ax[2], studious: ax[3] }; }
// How strictly a lesson position is judged depends on your coach's grading mode (src/coaches.js):
// mirror = forgiving where you are weak, strict (the coach's own move) where you are strong; growth = forgiving
// unless this is already one of your strengths. policyFor turns this and the rest of the mode into one rule.
function groundFor(it) {
  const L = currentLayer(), coach = L && C.COACHES && C.COACHES[L.id], mode = coach && coach.grading ? coach.grading.mode : 'mirror';
  if (mode !== 'mirror' && mode !== 'growth') return null;
  const R = ensureReport(); if (!R || !R.SW) return null;
  const keys = new Set((it.themes || []).map(t => 'theme_' + t));
  if (it.phase) keys.add(it.phase);
  if (it.kind === 'defense') keys.add('defense');
  if (it.kind === 'tactic') keys.add('tactics');
  if (it.kind === 'technique') { keys.add('endgame'); keys.add('conversion'); }
  if (it.kind === 'squeeze' || it.kind === 'style') keys.add('quiet');
  const hits = R.SW.all.filter(x => keys.has(x.key) && x.n >= 3);
  if (!hits.length) return null;
  const m = hits.reduce((a, x) => a + x.score, 0) / hits.length;
  const skill = hits.slice().sort((a, b) => Math.abs(b.score) - Math.abs(a.score))[0];
  if (mode === 'growth') return m < 0.25 ? { mode: 'weak', skill } : null;
  return m <= -0.25 ? { mode: 'weak', skill } : m >= 0.25 ? { mode: 'strong', skill } : null;
}
// How a lesson position is judged: your coach's grading mode (src/coaches.js) as one rule, once the engine lines are in.
// accept 'coach': only the coach's own move (its layerPick, the move it calls best) counts. Otherwise any move that loses
// less than tol counts; with spirit, a sound move against the coach's style is turned down and one in its style gets
// more room. exact = always the coach's move; mirror/growth use your strong and weak ground (groundFor); pressure is
// strict when you are worse and relaxed when you are better; strictIn makes a coach strict in sharp positions or in
// winning endgames; mood (the Wildcard) asks what kind of day it is.
let LESSON_MOOD = null;
function currentCoach() { const L = currentLayer(); return L && C.COACHES ? C.COACHES[L.id] : null; }
function policyFor(it, ls, ground, tol) {
  const coach = currentCoach(), g = (coach && coach.grading) || { mode: 'mirror' };
  const P = { accept: 'good', tol, spirit: false, why: '' };
  const bl = ls && ls[0], wp = bl ? C.lineWP(bl) : 50;
  const endgame = () => (it.phase || C.phaseOf(C.load(it.fen), +it.fen.split(' ')[5])) === 'endgame';
  if (g.mode === 'exact') return Object.assign(P, { accept: 'coach', why: 'only accepts their own best move' });
  if (g.mood && LESSON_MOOD) return LESSON_MOOD === 'good' ? Object.assign(P, { accept: 'coach', why: 'is demanding on a good day: only their own move counts' }) : Object.assign(P, { tol: Math.max(tol, 5), why: 'is gentle on a rough day: any good move counts' });
  if (g.strictIn === 'sharp' && bl && C.positionCharacter(it.fen, ls) === 'sharp') return Object.assign(P, { accept: 'coach', why: 'wants their own combination in a sharp position like this' });
  if (g.strictIn === 'winningEndgame' && bl && wp >= 70 && endgame()) return Object.assign(P, { accept: 'coach', why: 'wants precise technique in a winning endgame: only their own move counts' });
  if (g.mode === 'pressure' && bl && wp <= 40) return Object.assign(P, { tol: 1.5, why: 'is strict when you are worse: only a move that holds counts' });
  if (g.mode === 'pressure' && bl && wp >= 60) return Object.assign(P, { tol: Math.max(tol, 6), why: 'is relaxed when you are better: any good move counts' });
  if (g.mode === 'spirit') return Object.assign(P, { spirit: true, why: 'welcomes any sound move in their style, and turns down a sound move against it' });
  if (ground && ground.mode === 'strong') return Object.assign(P, { accept: 'coach', why: 'is exacting on your strong ground (' + ground.skill.label + '): only their own move counts' });
  if (ground && ground.mode === 'weak') return Object.assign(P, { tol: Math.max(tol, 5), why: 'is forgiving on ground you are still building (' + ground.skill.label + '): any good move counts' });
  return P;
}
function coachHTML(id) {
  const c = C.COACHES && C.COACHES[id]; if (!c) return '';
  return '<div class="card" style="margin:12px 0;max-width:62ch"><div class="note">Your coach</div><h3 style="margin:.1em 0">' + esc(c.name + ', ' + c.title) + '</h3><p style="font-size:14px">' + esc(c.temper) + '</p><p class="note">' + esc(c.born) + ' An original character: not, and not speaking for, either player.</p><details><summary>How ' + esc(c.name) + ' coaches</summary><p style="font-size:14px">' + esc(c.method) + '</p><ul style="font-size:14px">' + c.pushes.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul><p class="note">After a loss: ' + esc(c.afterLoss) + ' Hates: ' + esc(c.hates) + '</p>' + (c.grading ? '<p class="note"><b>Grading:</b> ' + esc(c.grading.note) + '</p>' : '') + '</details>' +
    (c.grounding ? '<details><summary>What ' + esc(c.name) + ' is built from</summary><ul style="font-size:14px">' + c.grounding.map(g => '<li><b>' + esc(g.player) + ':</b> ' + esc(g.basis) + ' <span class="note">(' + (/^https?:/.test(g.src) ? '<a href="' + esc(g.src) + '" target="_blank" rel="noopener">source</a>' : esc(g.src)) + ')</span></li>').join('') + '</ul><p class="note">Still Chess Lens\'s interpretation, not documented: ' + esc((c.inferred || []).join(', ') || 'nothing') + '. Playstyle comes from both players\' real move choices.</p></details>' : '') + '</div>';
}
function coachName() { const L = currentLayer(); const c = L && C.COACHES && C.COACHES[L.id]; return c ? c.name : L ? L.name.replace('The ', 'the ') : 'your coach'; }
function rowPlayersHTML(p) {
  return 'Chess.com exemplar: <a href="' + esc(p.link) + '" target="_blank" rel="noopener">' + esc(p.gm) + '</a> · In the 2015 quiz this row was the ' + esc(p.former.type) + ': ' + esc(p.former.player) + ' · Openings Chess.com suggests: ' + esc(p.openings.join(', '));
}
function fitNote(L) {
  const f = L.fit;
  return 'Tuned equally on ' + f.players.map(x => esc(x.name) + ' (' + x.n + ' decisions from ' + (x.online ? 'Chess.com blitz and rapid games' : 'classical games') + ')').join(' and ') + ', in positions where several moves were near-equal. On style alone it picks the move they chose ' + Math.round(f.styleHit * 100) + '% of the time (chance: ' + Math.round(f.chance * 100) + '%).' + (L.modes ? ' It also has separate weights for ' + Object.values(L.modes).map(m => m.label).join(' and ') + ', fitted on the same two players.' : '');
}
function nearestPersonality(v) { return C.rankRows([v.attacking, v.emotional, v.intuitive, v.studious]); }
function planHTML(pn) {
  const li = (t, a) => a.length ? '<li><b>' + t + ':</b> ' + esc(a.join('; ')) + '</li>' : '';
  const body = li('Allows', pn.allows) + li('Prevents', pn.prevents) + li('Concedes', pn.concedes);
  return body ? '<ul class="plan">' + body + '</ul>' : '';
}
function renderStyle() {
  const R = ensureReport(); const body = $('#styleBody');
  const st = layerState(); const L = currentLayer();
  const test = LS.get('testResult', null);
  if (st && !st.seen) LS.set('layerState', Object.assign({}, st, { seen: true }));
  let h = '';
  // 1. the assigned layer, and why
  if (L) {
    h += '<div class="styleHero"><div class="wrap"><div><div class="note" style="color:var(--fieldInk);opacity:.85">' + (st.mode === 'manual' ? 'Your engine layer (chosen manually)' : 'Your engine layer, assigned from ' + (st.from === 'games+test' ? 'your ' + st.n + ' games and your personality test' : st.from === 'test' ? 'your personality test' : 'your ' + st.n + ' analysed games')) + '</div><h1 style="margin:.1em 0">' + esc(L.name) + '</h1><p style="opacity:.95;max-width:60ch"><b>' + esc(L.personality.poles.join(' · ')) + '</b>. ' + esc(L.personality.blurb) + '</p><p style="opacity:.95;max-width:60ch;font-size:14px">' + rowPlayersHTML(L.personality) + '</p>' + coachHTML(L.id) +
      (st.mode !== 'manual' ? '<h3 style="color:var(--fieldInk);margin-top:14px">Why this layer</h3><ul style="margin-top:4px">' + st.why.map(x => '<li>' + esc(x) + '</li>').join('') + '<li>Those four poles make the ' + esc(L.name.replace('The ', '')) + ' row (' + st.sim + '% clear-cut; 50% would be a coin toss on every axis). Next closest: ' + esc(st.next.join(', ')) + '.</li></ul>' : '') +
      (() => { const gaps = layerGaps(L, R); return gaps.length ? '<h3 style="color:var(--fieldInk);margin-top:14px">Where you don\'t match it yet</h3><p style="opacity:.92;font-size:14px;margin-top:2px">The layer is matched to how you <i>choose</i> to play. These are the skills that style relies on where you currently trail your peers, so they are the gap between you and ' + esc(L.gm) + '\'s kind of chess:</p><ul style="margin-top:4px">' + gaps.map(x => '<li><b>' + esc(x.label) + '</b>: you ' + esc(fmtSkill(x, x.you)) + ', peers ' + esc(fmtSkill(x, x.peer)) + ' (' + x.n + ' samples)</li>').join('') + '</ul>' : ''; })() +
      '<p class="note" style="color:var(--fieldInk);opacity:.85">What it does: your games are always graded by plain Stockfish. The layer only adds a second opinion: when several moves are nearly equal, it shows which one ' + esc(L.gm) + '\'s kind of player would choose, in lessons and game review, so you can grow towards that style.</p>' +
      (L.fit ? '<p class="note" style="color:var(--fieldInk);opacity:.85">' + fitNote(L) + '</p>' : '<p class="note" style="color:var(--fieldInk);opacity:.85">Tuned from the row\'s poles only (no game data loaded).</p>') + '</div>' +
      '<div><h3 style="color:var(--fieldInk)">Your profile</h3><p style="opacity:.9;font-size:14px">Orange: you' + (st.from === 'games+test' ? ' (games and test combined)' : '') + '. White mark: ' + esc(L.name) + '.</p>' +
      AXES.map(([k, l, r], i) => '<div class="axis"><div class="ends"><span>' + l + '</span><span>' + r + '</span></div><div class="tr"><i class="mg" style="left:' + ((L.personality.ax[i] + 1) * 50).toFixed(1) + '%"></i>' + (st.ax ? '<i class="me" style="left:' + ((st.ax[k] + 1) * 50).toFixed(1) + '%"></i>' : '') + '</div></div>').join('') + '</div></div></div>';
  } else {
    h += '<div class="styleHero"><div class="wrap"><div><div class="note" style="color:var(--fieldInk);opacity:.85">Engine layer</div><h1 style="margin:.1em 0">Assigned after your first analysis</h1><p style="opacity:.95;max-width:60ch">Your games are graded by plain Stockfish. Once they are analysed, Chess Lens reads your style on four axes and assigns you one of 16 layers (one per Chess.com personality row, each tuned on two players\' games). It then shows you which master\'s kind of move you would grow towards in lessons and game review. The personality test below refines it.</p><a href="#analyse" class="laycard" style="max-width:420px"><b>Analyse your games</b><span>The layer appears here when it is done →</span></a></div></div></div>';
  }
  // 2. personality test
  h += '<div class="sec"><div class="wrap"><h2>Chess personality test</h2><p class="lead">Not a skill test. You get positions from grandmaster games where several moves are about equally good, and you pick the one you would play. Each choice is broken down into what it aims for, what it allows and prevents, and what it says you value. The result refines your layer.</p>';
  if (test) {
    const top = C.PERSONALITIES.find(p => p.id === test.top) || C.PERSONALITIES[0];
    h += '<div class="card"><div class="note">Your last test (' + test.n + ' positions, ' + esc(dateStr(test.at)) + ')</div><h3 style="margin:.2em 0">On its own, the test says: ' + esc(top.name) + '</h3><p class="note">Also close: ' + esc(test.next.map(x => x.name + ' (' + x.sim + '%)').join(', ')) + '. Style signal: ' + esc(test.styles.slice(0, 3).map(x => x.style + ' ' + x.score).join(' · ')) + '. Your choices value most: ' + esc(test.values.slice(0, 3).map(v => C.DIM_LABEL[v].toLowerCase()).join(', ')) + '.</p><button type="button" id="testGo">Retake the test</button></div>';
  } else h += '<button type="button" class="go" id="testGo">Take the test (12 positions, about 10 minutes)</button>';
  h += '</div></div>';
  // 3. from your games
  if (R) {
    const ST = R.ST, top = ST.primary, sec = ST.secondary, info = C.STYLES[top.style];
    h += '<div class="sec"><div class="wrap"><h2>Your playing style</h2><div class="grid2"><div><p>' + (ST.forming ? 'No style stands out clearly yet, which the styles thread calls a <b>Young</b> player: a style still forming. Leaning ' : 'Strongest style signal: ') + '<b>' + esc(top.style) + '</b> (' + top.score + '/100), then ' + esc(sec.style) + ' (' + sec.score + ').</p><p class="note">' + esc(info.plays) + '</p><div class="rank">' + ST.ranked.map((r, i) => '<div class="r' + (i === 0 ? ' top' : '') + '"><span>' + esc(r.style) + '</span><div class="b" style="width:' + r.score + '%"></div><b>' + r.score + '</b></div>').join('') + '</div><p class="note">50 means "like your peers".</p></div>' +
      '<div><h3>How ' + esc(top.style.toLowerCase()) + ' players improve</h3><ul>' + info.improve.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul><p class="note">Examples in the styles thread: ' + esc(info.thread.join(', ')) + '. Famous players often described this way: ' + esc(info.who.join(', ')) + '.</p></div></div></div></div>';
  }
  // nine styles, as defined in the styles thread
  h += '<div class="sec"><div class="wrap"><h2>The nine styles</h2><p class="lead">Definitions follow the Chess.com forum thread "Chess styles in depth", in Chess Lens\'s words.</p>' + Object.entries(C.STYLES).map(([k, v]) => '<div class="sty"><h3>' + esc(k) + '</h3><p>' + esc(v.plays) + '</p><p class="note">Thread examples: ' + esc(v.thread.join(', ')) + ' · Famous examples: ' + esc(v.who.join(', ')) + '</p><details><summary>How to improve</summary><ul>' + v.improve.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></details></div>').join('') + '</div></div>';
  // 4. the 16 layers (information), with a tucked-away override
  h += '<div class="sec"><div class="wrap"><h2>All 16 layers</h2><p class="lead">One per row of Chess.com\'s personality quiz: each row is one combination of the four poles. Each layer is tuned equally on two players: the row\'s current Chess.com exemplar and the player who held the same row in the original 2015 quiz. Chess Lens assigns the one that fits you; this list is for reference.</p><div class="layers">' +
    C.PERSONALITIES.map(p => { const l = C.layerFor(p.id); return '<div class="lay' + (L && p.id === L.id ? ' on' : '') + '"><div class="row" style="justify-content:space-between"><h3 style="margin:0">' + esc(p.name) + '</h3>' + (L && p.id === L.id ? '<span class="tag">Yours</span>' : '') + '</div><div class="note">' + esc(p.poles.join(' · ')) + (C.COACHES && C.COACHES[p.id] ? ' · Coach: ' + esc(C.COACHES[p.id].name + ', ' + C.COACHES[p.id].title) : '') + '</div><div class="note">' + rowPlayersHTML(p) + '</div><p style="font-size:14px">' + esc(p.blurb) + '</p>' + axisHTML(axObj(p.ax), null, false).replace(/class="me"/g, 'class="me lay"') + '<p class="note">' + (l.fit ? 'Tuned on ' + l.fit.players.map(x => x.n + ' decisions by ' + esc(x.name)).join(' and ') + (l.modes ? ', with separate weights for ' + Object.values(l.modes).map(m => m.label).join(' and ') : '') : 'Tuned from the poles only') + '</p></div>'; }).join('') +
    '</div><details style="margin:16px 0 28px"><summary>Override the assigned layer</summary><p class="note">Normally the layer follows your games. Pick one by hand only if you want to train towards a different master.</p><div class="row"><select id="ovrSel" style="max-width:260px">' + C.PERSONALITIES.map(p => '<option value="' + esc(p.id) + '"' + (L && p.id === L.id ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select><button type="button" id="ovrSet">Use it</button>' + (st && st.mode === 'manual' ? '<button type="button" class="alt" id="ovrAuto">Back to automatic</button>' : '') + '</div></details>' +
    '<p class="note" style="padding-bottom:24px">Rows, poles, pole scores, exemplars and suggested openings are from Chess.com\'s personality quiz (chesspersonality.com); the 2015 types are from the original quiz. Rows match across the two versions, names do not: the 2015 "Magician" row (Tal) is today\'s Caveman.</p></div></div>';
  body.innerHTML = h;
  const tg = $('#testGo'); if (tg) tg.onclick = () => openTest();
  const os = $('#ovrSet'); if (os) os.onclick = () => { setLayerManual($('#ovrSel').value); renderStyle(); window.scrollTo(0, 0); };
  const oa = $('#ovrAuto'); if (oa) oa.onclick = () => { setLayerAuto(); renderStyle(); window.scrollTo(0, 0); };
}
function gapAdvice(me, ax) {
  const names = [['more attacking', 'more positional'], ['more emotional and risk-taking', 'calmer and safer'], ['more intuitive', 'more calculating'], ['more principled and studious', 'more playful and tricky']];
  const keys = ['attacking', 'emotional', 'intuitive', 'studious'];
  const diffs = keys.map((k, i) => [i, ax[i] - me[k]]).filter(([, d]) => Math.abs(d) > 0.35).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2);
  if (!diffs.length) return 'Your choices already sit close to that layer.';
  return 'To grow towards it, choose ' + diffs.map(([i, d]) => names[i][d > 0 ? 0 : 1]).join(' and ') + ' moves when several are equally good.';
}

/* ---------------- personality test ---------------- */
async function openTest() {
  await loadLayers();
  if (!TESTSET.length) { openOv('Personality test', '<p class="empty">The test positions could not be loaded.</p>'); return; }
  const pick = shuffle(TESTSET, 'test' + Date.now()).slice(0, 12);
  const answers = [];
  const step = i => {
    const t = pick[i]; const turn = t.fen.split(' ')[1];
    openOv('Personality test', '<div class="lp"><div><div class="dots">' + pick.map((_, k) => '<i class="' + (k < i ? 'done' : k === i ? 'cur' : '') + '"></i>').join('') + '</div><h3 style="margin-top:10px">' + (turn === 'w' ? 'White' : 'Black') + ' to move. Which move would you play?</h3><p class="note">Several moves here are about equally good, so there is no single right answer. Pick the one you would genuinely want to play.</p><div class="board" id="tsBoard"></div><div id="tsOut"></div></div><div id="tsSide"><p class="note">From ' + esc(t.gm + ' – ' + t.opp + ', ' + t.year) + '. Who played what is revealed after you choose.</p></div></div>');
    const b = Board($('#tsBoard'), { interactive: true }); b.set(t.fen, { orient: turn });
    const t0 = performance.now();
    b.onMove = async uci => {
      if (b.done) return; b.done = true; b.interactive = false;
      const secs = (performance.now() - t0) / 1000;
      const c = C.load(t.fen); const m = C.tryMove(c, uci); b.set(c.fen(), { orient: turn, last: uci });
      $('#tsOut').innerHTML = '<p class="note">Reading your move…</p>';
      let inCands = t.cands.find(x => x.u === uci), lossNote = '';
      if (!inCands) {
        try { const r = await Engine.analyse(c.fen(), { depth: 12 }); const l = r.lines[0]; const wTry = 100 - C.winPct(l.cp, l.mate); const wBest = C.winPct(t.cands[0].cp, t.cands[0].mate); const loss = Math.max(0, wBest - wTry); lossNote = loss < 4 ? 'The engine agrees it is also a good move.' : 'The engine thinks this one costs ' + Math.round(loss) + '% winning chances, but it still tells us what you value.'; } catch (e) {}
      } else lossNote = 'One of the engine\'s equally good moves.';
      const F0 = C.features(t.fen);
      const mine = C.intents(t.fen, uci, F0); const pn = mine ? C.planNotes(t.fen, uci, mine) : null;
      const cz = t.cands.map(x => { const it = C.intents(t.fen, x.u, F0); return { x, z: it ? C.zIntent(it.x) : null }; }).filter(x => x.z);
      const mz = mine ? C.zIntent(mine.x) : null;
      const avg = Object.fromEntries(C.DIMS.map(d => [d, C.mean(cz.map(q => q.z[d])) || 0]));
      const rel = mz ? Object.fromEntries(C.DIMS.map(d => [d, mz[d] - avg[d]])) : null;
      const aims = mz ? C.DIMS.map(d => [d, mz[d]]).filter(([, v]) => v > 0.5).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([d]) => C.DIM_LABEL[d]) : [];
      answers.push({ fen: t.fen, uci, cands: t.cands.map(x => ({ u: x.u })), secs });
      $('#tsOut').innerHTML = '<div class="verdict ok"><h3>You chose ' + esc(m.san) + '</h3><p class="note">' + esc(lossNote) + ' Decided in ' + Math.round(secs) + 's.</p>' + (aims.length ? '<p><b>What it aims for:</b> ' + esc(aims.join(', ')) + '.</p>' : '') + (pn ? planHTML(pn) : '') + (rel ? '<p><b>What it says about you:</b> ' + esc(C.valueSentence(rel)) + '</p>' : '') + '<button type="button" class="alt" id="tsNext">' + (i + 1 < pick.length ? 'Next position' : 'See my result') + '</button></div>';
      $('#tsSide').innerHTML = '<h3>The other good moves</h3>' + cz.map(q => '<div class="card" style="margin:8px 0;padding:12px"><b>' + esc(q.x.san) + '</b>' + (q.x.u === uci ? ' <span class="tag">yours</span>' : '') + (q.x.u === t.played ? ' <span class="tag">' + esc(t.gm.split(',')[0]) + ' played this</span>' : '') + '<div class="note">' + esc((C.DIMS.map(d => [d, q.z[d]]).filter(([, v]) => v > 0.3).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([d]) => C.DIM_LABEL[d]).join(' · ')) || 'A quiet, flexible move') + '</div></div>').join('') + (t.cands.some(x => x.u === t.played) ? '' : '<p class="note">' + esc(t.gm) + ' played ' + esc(C.sanOf(t.fen, t.played)) + '.</p>');
      $('#tsNext').onclick = () => { if (i + 1 < pick.length) step(i + 1); else finish(); };
    };
  };
  const finish = () => {
    const res = C.scoreTest(answers); if (!res) { closeOv(); return; }
    LS.set('testResult', { at: Date.now(), n: res.n, axes: res.axes, top: res.top.p.id, next: res.ranked.slice(1, 3).map(x => ({ name: x.p.name, sim: x.sim })), styles: res.styleRank, values: res.values.map(v => v[0]) });
    const before = activeLayer();
    const stNow = assignLayer(ensureReport());
    const L = currentLayer(); const top = res.top.p;
    openOv('Your chess personality', '<div style="padding-top:14px"><div class="note">From the test alone (' + res.top.sim + '% similar)</div><h1 style="margin:.1em 0">' + esc(top.name) + '</h1><p>' + esc(top.blurb) + ' Exemplar: <b>' + esc(top.gm) + '</b>. Style: ' + esc(top.style) + '.</p>' +
      '<div class="card">' + axisHTML(res.axes, L ? axObj(L.personality.ax) : null, false) + '<p class="note">Orange: your choices in the test' + (L ? '. Marker: ' + esc(L.name) : '') + '.</p></div>' +
      (L ? '<div class="card" style="margin-top:12px"><h3 style="margin:0 0 4px">Your engine layer: ' + esc(L.name) + '</h3><p class="note">' + (stNow && stNow.mode === 'manual' ? 'You set this layer by hand, so the test did not change it.' : (stNow.from === 'games+test' ? 'Assigned from your analysed games and this test together' : 'Assigned from this test; it will be refined once your games are analysed') + (before && before !== L.id ? ' (changed from ' + esc(C.layerFor(before).name) + ').' : before ? ' (unchanged).' : '.')) + '</p></div>' : '') +
      '<h3 style="margin-top:16px">What your choices value most</h3><ol>' + res.values.slice(0, 4).map(([d]) => '<li>' + esc(C.DIM_LABEL[d]) + '</li>').join('') + '</ol>' +
      '<h3>The nine styles, from your choices</h3><div class="rank">' + res.styleRank.map((r, i) => '<div class="r' + (i === 0 ? ' top' : '') + '"><span>' + esc(r.style) + '</span><div class="b" style="width:' + r.score + '%"></div><b>' + r.score + '</b></div>').join('') + '</div>' +
      '<p class="note">' + res.nearBest + ' of ' + res.n + ' choices were among the engine\'s equally good moves; median decision time ' + Math.round(res.medT) + 's.</p>' +
      '<div class="row" style="margin:14px 0 30px"><button type="button" class="go" id="tsDone">Done</button></div></div>');
    $('#tsDone').onclick = () => { closeOv(); renderStyle(); };
  };
  step(0);
}

/* ---------------- master pack & lessons ---------------- */
let PACK = null, LESSONS = null, PENDING_LESSON = null; // PENDING_LESSON: a lesson to open when Train shows (set from the coach)
async function loadPack() {
  if (PACK) return PACK;
  try { const r = await fetch('pack.json'); PACK = r.ok ? await r.json() : []; } catch (e) { PACK = []; }
  return PACK;
}
function seeded(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; }
function shuffle(a, key) { const r = seeded(key); const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }
const RELATED = { 'Mate in 1': ['Mate in 2', 'Mating Net'], 'Mate in 2': ['Mate in 3+', 'Mating Net'], 'Mate in 3+': ['Mating Net', 'Mate in 2'], 'Hanging Piece': ['Removal of the Defender', 'Trapped Piece'], 'Back Rank': ['Mating Net', 'Decoy/Deflection'], 'Discovered Attack/Check': ['Double Check', 'Windmill'], 'Fork / Double Attack': ['Trapped Piece', 'Pin'], 'Pin': ['Skewer', 'Removal of the Defender'], 'Skewer': ['Pin', 'Fork / Double Attack'], 'Defense': ['Perpetual Check', 'Stalemate'], 'Vulnerable King': ['Attacking the Castled King', 'Sacrifice'], 'Attacking the Castled King': ['Vulnerable King', 'Sacrifice'], 'Sacrifice': ['Exchange Sacrifice', 'Queen Sacrifice', 'Clearance Sacrifice'] };
function masterItem(p) {
  return { src: 'master', fen: p.fen, pv: p.pv, best: p.best, cp: p.cp, mate: p.mate, themes: p.themes, kind: p.kind, gm: p.gm, playedSan: p.playedSan, played: p.played, caption: p.white + ' – ' + p.black + (p.event ? ', ' + p.event : '') + (p.year ? ' ' + p.year : '') + ' · move ' + p.move, id: p.id };
}
function mineItem(x) {
  return { src: 'mine', fen: x.fen, best: x.best, themes: x.themes || x.allowed || [], kind: x.kind || 'tactic', playedSan: x.san, caption: 'Your game vs ' + x.game.oppName + ' (' + dateStr(x.game.endTime) + ') · you played ' + x.san, id: x.game.id + '#' + x.ply };
}
function buildLessons() {
  const R = ensureReport(); const pack = PACK || [];
  const L = [];
  const lay = currentLayer();
  const byTheme = (t, kinds) => pack.filter(p => p.themes.includes(t) && (!kinds || kinds.includes(p.kind)));
  const fill = (items, key, n) => shuffle(items, key).slice(0, n);
  if (R) {
    const focus = R.PF.slice(0, 4);
    for (const f of focus) {
      let m = byTheme(f.theme, ['tactic', 'defense', 'technique']);
      for (const rel of (RELATED[f.theme] || [])) if (m.length < 6) m = m.concat(byTheme(rel, ['tactic', 'defense']).filter(x => !m.includes(x)));
      const mine = R.A.examples.opp.filter(x => x.themes.includes(f.theme)).concat(R.A.examples.err.filter(x => (x.allowed || []).includes(f.theme)).map(x => Object.assign({}, x, { themes: x.allowed, kind: 'tactic', _err: true }))).slice(0, 3);
      const items = mine.filter(x => !x._err).slice(0, 2).map(mineItem).concat(fill(m, f.theme, 6 - Math.min(2, mine.filter(x => !x._err).length)).map(masterItem));
      if (items.length) L.push({ id: 'th_' + f.theme, title: f.theme, sub: f.why, why: 'Your top training gap from the analysis.', concept: C.THEMES[f.theme], items });
    }
    const weak = R.SW.weaknesses.map(w => w.key);
    if (weak.includes('endgame') || weak.includes('conversion')) {
      const m = pack.filter(p => p.kind === 'technique' || (p.phase === 'endgame' && p.kind === 'tactic'));
      const mine = R.A.examples.err.filter(x => C.phaseOf(C.load(x.fen), +x.fen.split(' ')[5]) === 'endgame').slice(0, 2).map(x => mineItem(Object.assign({}, x, { themes: ['Endgame technique'] })));
      L.push({ id: 'eg', title: 'Endgame technique', sub: 'Your endgames trail your peers. Learn to convert like Capablanca and Carlsen.', concept: ['Endgames reward precise, patient technique: activate the king, create a passed pawn, and cut off the enemy king.', 'Before moving, ask: where is my king going, which pawn becomes passed, what does my opponent want?'], items: mine.concat(fill(m, 'eg', 6 - mine.length).map(masterItem)) });
    }
    if (weak.includes('defense') || weak.includes('saves')) {
      L.push({ id: 'def', title: 'Only-move defence', sub: 'When one move holds and every other loses.', concept: C.THEMES.Defense, items: fill(pack.filter(p => p.kind === 'defense'), 'def', 6).map(masterItem) });
    }
    if (weak.includes('opening')) {
      const mine = R.A.examples.err.filter(x => +x.fen.split(' ')[5] <= 12).slice(0, 4).map(x => mineItem(Object.assign({}, x, { themes: ['Opening'] })));
      if (mine.length) L.push({ id: 'op', title: 'Opening mistakes from your games', sub: 'The early moves where you lost the most.', concept: ['Most opening losses are tactical: an undefended piece, a pin, or a weak f7/f2.', 'In the opening, ask: is every piece defended, and what does the opponent\'s last move attack?'], items: mine });
    }
  }
  if (!L.some(l => l.id === 'def')) L.push({ id: 'def', title: 'Only-move defence', sub: 'When one move holds and every other loses. From Karpov, Carlsen, Kasparov and more.', concept: C.THEMES.Defense, items: fill(pack.filter(p => p.kind === 'defense' && p.phase !== 'endgame'), 'def', 7).map(masterItem) });
  if (!L.some(l => l.id === 'eg')) L.push({ id: 'eg', title: 'Endgame technique', sub: 'Precise winning moves in master endgames (Capablanca, Carlsen, Karpov).', concept: ['Endgames reward precise, patient technique: activate the king, create a passed pawn, and cut off the enemy king.', 'Before moving, ask: where is my king going, which pawn becomes passed, what does my opponent want?'], items: fill(pack.filter(p => p.kind === 'technique'), 'eg', 7).map(masterItem) });
  // every layer gets the same lessons: decision positions from each of its two players' games
  if (lay) {
    for (const k of lay.personality.players) {
      const nm = C.playerName(k), mine = pack.filter(p => p.star === k && p.kind === 'style');
      if (mine.length >= 4) L.unshift({ id: 'think_' + k, title: 'Think like ' + nm, sub: 'Positions from ' + nm + '\'s ' + (C.isOnline(k) ? 'Chess.com' : 'classical') + ' games where several moves were about equal. ' + nm + ' is one of the two players behind your ' + lay.name.replace('The ', '') + ' layer.', concept: [lay.personality.blurb, 'Several moves are fine here. Decide first what ' + nm + ' would care about, then pick the move; the answer shows what ' + nm + ' played.'], items: fill(mine, 'th' + k, 7).map(masterItem) });
    }
  }
  if (lay && !L.some(l => l.id.startsWith('think_'))) {
    const st = lay.personality.style;
    const pick = /Attacking|Dynamic/.test(st) ? pack.filter(p => p.kind === 'tactic' && p.phase !== 'endgame' && p.themes.some(t => /Castled King|Vulnerable King|Sacrifice|Mat/.test(t))) : /Positional|Technical|Logical/.test(st) ? pack.filter(p => p.kind === 'squeeze' || p.kind === 'technique') : /Tricky/.test(st) ? pack.filter(p => p.kind === 'defense') : pack.filter(p => p.kind === 'tactic');
    if (pick.length >= 4) L.unshift({ id: 'layer_' + lay.id, title: 'Train like ' + lay.name.replace('The ', 'the '), sub: 'Positions that suit your ' + lay.name.replace('The ', '') + ' layer (' + lay.gm + '\'s kind of chess).', concept: [lay.personality.blurb, 'Before moving, ask what ' + lay.gm + ' would care about most here.'], items: fill(pick, 'lay' + lay.id, 7).map(masterItem) });
  }
  if (R && R.SW.strengths[0]) {
    const s = R.SW.strengths[0]; const t = s.key.startsWith('theme_') ? s.key.slice(6) : null;
    const m = t ? byTheme(t, ['tactic']) : pack.filter(p => p.kind === 'tactic' && p.pv.length >= 7);
    if (m.length >= 3) L.push({ id: 'str', title: 'Sharpen your strength: ' + (t || s.label), sub: 'Your best skill, pushed to grandmaster difficulty.', concept: t ? C.THEMES[t] : ['Hard, long combinations from master games.', 'Calculate to the end of the line before you touch a piece.'], items: fill(m.sort((a, b) => b.pv.length - a.pv.length).slice(0, 20), 'str', 6).map(masterItem) });
  }
  L.push({ id: 'mix', title: 'Grandmaster tactics mix', sub: 'Mixed critical moments from world-champion games.', concept: ['No theme given: in a real game nobody tells you which tactic is coming.', 'Run the checklist: material, kings, forcing moves, weaknesses, activity, plan.'], items: fill(pack.filter(p => p.kind === 'tactic'), 'mix' + new Date().getDate(), 8).map(masterItem) });
  LESSONS = L.filter(l => l.items.length);
  return LESSONS;
}
async function renderTrain() {
  const body = $('#trainBody');
  await loadPack();
  const R = ensureReport();
  if (!LESSONS) buildLessons();
  let h = '<div class="trainHead"><div class="wrap"><h1>' + (R ? 'Train what your games need' : 'Master lessons') + '</h1>' + (R ? '<p>Puzzle themes to drill on Chess.com, ranked by how much each one costs you, plus lessons built from your gaps.</p><h2 style="margin-top:18px">Chess.com puzzle themes to focus on</h2><div class="pz">' + R.PF.slice(0, 6).map((f, i) => '<div class="it"><div class="k"><span class="pri">#' + (i + 1) + '</span> priority</div><h3>' + esc(f.theme) + '</h3><p style="font-size:14px">' + esc(f.info[0]) + '</p><p class="note">' + esc(f.why) + '.</p><p style="font-size:14px"><b>How to spot it:</b> ' + esc(f.info[1]) + '</p></div>').join('') + '</div><p class="note" style="margin-top:12px">On Chess.com, open Puzzles and pick these themes (theme names match Chess.com\'s tactic tags). <a href="https://www.chess.com/puzzles">chess.com/puzzles</a></p>' : '<p>Analyse your games to get personalised lessons. Meanwhile, these come straight from master games.</p>') + '</div></div>';
  h += '<div class="sec"><div class="wrap"><h2>Lessons</h2><p class="lead">IM and GM level positions with explanations for both sides. ' + (PACK.length ? PACK.length + ' master positions available.' : 'Master positions could not be loaded.') + '</p><div class="lessons">' +
    LESSONS.map((l, i) => '<button type="button" class="lesson" data-l="' + i + '"><div class="board" data-fen="' + esc(l.items[0].fen) + '"></div><div><b>' + esc(l.title) + '</b><span class="n">' + l.items.length + ' positions · ' + esc(l.sub) + '</span></div></button>').join('') + '</div><div style="height:24px"></div></div></div>';
  body.innerHTML = h;
  body.querySelectorAll('.lesson .board').forEach(el => { const b = Board(el, { coords: false }); const f = el.dataset.fen; b.set(f, { orient: f.split(' ')[1] }); });
  body.querySelectorAll('.lesson').forEach(el => el.onclick = () => openLesson(LESSONS[+el.dataset.l], 0));
  if (PENDING_LESSON) { const L = LESSONS.find(l => l.id.startsWith(PENDING_LESSON)); PENDING_LESSON = null; if (L) openLesson(L, 0); }
}

/* ---------------- overlay ---------------- */
function openOv(title, html) { $('#ovTitle').textContent = title; $('#ovBody').innerHTML = html; $('#ov').classList.add('on'); $('#ov').scrollTop = 0; document.body.style.overflow = 'hidden'; }
function closeOv() { $('#ov').classList.remove('on'); document.body.style.overflow = ''; OVSTATE = null; }
let OVSTATE = null;

/* ---------------- lesson player ---------------- */
function sidesHTML(D) {
  const col = c => { const s = D.sides[c]; return '<div class="sd"><h3>' + (c === 'w' ? 'White' : 'Black') + '</h3><b style="color:var(--good)">Strengths</b><ul>' + (s.strengths.length ? s.strengths.map(x => '<li>' + esc(x.t) + '<small class="mute">' + esc(x.d) + '</small></li>').join('') : '<li class="mute">Nothing stands out</li>') + '</ul><b style="color:var(--bad)">Weaknesses</b><ul>' + (s.weaknesses.length ? s.weaknesses.map(x => '<li>' + esc(x.t) + '<small class="mute">' + esc(x.d) + '</small></li>').join('') : '<li class="mute">Nothing stands out</li>') + '</ul></div>'; };
  return '<div class="sides">' + col('w') + col('b') + '</div>';
}
function stepsHTML(D) { return '<ol class="steps">' + D.steps.map(s => '<li><b>' + esc(s.h) + '.</b> ' + esc(s.p) + '</li>').join('') + '</ol>'; }
function evalBar(cp, mate, turn) {
  const wpMover = C.winPct(cp, mate); const w = turn === 'w' ? wpMover : 100 - wpMover;
  return '<div class="evalbar" title="White winning chances"><i style="width:' + w.toFixed(1) + '%"></i></div><div class="note">' + (turn === 'w' ? '' : '') + 'Engine: ' + C.fmtEval(turn === 'w' ? cp : (cp == null ? null : -cp), mate == null ? null : (turn === 'w' ? mate : -mate)) + ' (White\'s view)</div>';
}
async function openLesson(lesson, idx) {
  const it = lesson.items[idx]; const turn = it.fen.split(' ')[1];
  const prevMove = null;
  const D = C.describePosition(it.fen);
  const conceptHTML = lesson.concept ? '<p><b>' + esc(lesson.concept[0]) + '</b> ' + esc(lesson.concept[1] || '') + '</p>' : '';
  openOv(lesson.title, '<div class="lp"><div><div class="dots">' + lesson.items.map((_, i) => '<i class="' + (i < idx ? 'done' : i === idx ? 'cur' : '') + '"></i>').join('') + '</div>' +
    '<p class="note" style="margin:8px 0">' + esc(it.caption) + '</p><h3 id="lpPrompt">' + (turn === 'w' ? 'White' : 'Black') + ' to move. ' + (it.kind === 'defense' ? 'Find the move that holds.' : it.kind === 'squeeze' ? 'Find the restraining move.' : it.kind === 'technique' ? 'Find the most precise winning move.' : 'Find the best move.') + '</h3>' +
    '<div class="board" id="lpBoard"></div><div id="lpEval"></div>' +
    '<div class="row" style="margin-top:10px"><button type="button" id="lpHint">Hint</button><button type="button" id="lpShow">Show answer</button><button type="button" class="alt" id="lpNext">' + (idx + 1 < lesson.items.length ? 'Next position' : 'Finish') + '</button></div><div id="lpVerdict"></div></div>' +
    '<div>' + conceptHTML + '<h2>Read the position</h2>' + (D ? sidesHTML(D) + '<h3 style="margin-top:14px">How to read it, step by step</h3>' + stepsHTML(D) : '') + '<div id="lpMagic"></div></div></div>');
  const board = Board($('#lpBoard'), { interactive: true });
  board.set(it.fen, { orient: turn });
  const st = { fen: it.fen, lines: null, solved: false, hints: 0, attempts: 0, ground: groundFor(it), board: null };
  OVSTATE = st; st.board = board;
  $('#lpPrompt').insertAdjacentHTML('afterend', '<div id="lpRule"></div>');
  const showRule = () => { const el = $('#lpRule'); if (!el || !activeLayer()) return; const P = st.policy; el.innerHTML = P && P.why ? '<p class="note">' + esc(coachName()) + ' ' + esc(P.why) + '.</p>' : ''; };
  const cc0 = currentCoach();
  if (cc0 && cc0.grading && cc0.grading.mood && !LESSON_MOOD) {
    $('#lpRule').insertAdjacentHTML('beforebegin', '<div class="row" id="lpMood" style="align-items:center"><span class="note">' + esc(cc0.name) + ': How is today going?</span><button type="button" id="lpMoodGood">Good day</button><button type="button" id="lpMoodRough">Rough day</button></div>');
    const pickMood = m => { LESSON_MOOD = m; const e = $('#lpMood'); if (e) e.remove(); if (st.lines) { st.policy = policyFor(it, st.lines, st.ground, tol); showRule(); } };
    $('#lpMoodGood').onclick = () => pickMood('good'); $('#lpMoodRough').onclick = () => pickMood('rough');
  }
  const tol = lesson.tol || (it.kind === 'squeeze' ? 4 : 3);
  const linesP = Engine.analyse(it.fen, { depth: 15, multipv: 3 }).then(async r => {
    st.lines = r.lines;
    if (activeLayer()) { await loadLayers(); st.pick = r.lines.length >= 2 ? C.layerPick(it.fen, r.lines, activeLayer()) : null; }
    st.policy = policyFor(it, r.lines, st.ground, tol); showRule();
    return r.lines;
  }).catch(() => null);
  const bestLine = () => (st.lines && st.lines[0]) || { pv: it.pv || [it.best], cp: it.cp, mate: it.mate };
  // the line shown as the answer: the coach's own move when you have a coach (it is the best move as far as it is concerned)
  const answerLine = () => { const p = st.pick, l = p && st.lines && st.lines.find(x => x.pv && x.pv[0] === p.uci); return l || bestLine(); };
  const showCorrect = (uci, how, mp) => {
    st.solved = true;
    // the line shown and explained: your move when it is the best or the coach's own, otherwise the coach's answer
    const bl = (how === 'patron' || how === 'best') && (st.lines || []).find(x => x.pv && x.pv[0] === uci) || (how === 'best' ? bestLine() : answerLine());
    const ex = C.explainBest(it.fen, bl, prevMove);
    const mySan = C.sanOf(it.fen, uci), cn = coachName(), P = st.policy || {};
    const own = activeLayer() && st.pick ? cn + '\'s own move here: <b>' + esc(C.sanOf(it.fen, st.pick.uci)) + '</b>.' : 'The top move was <b>' + esc(C.sanOf(it.fen, bl.pv[0])) + '</b>.';
    let h = '<div class="verdict ok"><h3>' + (how === 'shown' ? 'The answer: ' + esc(C.sanOf(it.fen, bl.pv[0])) : how === 'best' ? esc(mySan) + ' is correct' : how === 'patron' ? esc(mySan) + ' is ' + esc(cn) + '\'s move' : how === 'spirit' ? esc(mySan) + ' is in ' + esc(cn) + '\'s spirit' : esc(mySan) + ' works too') + '</h3>' +
      (how === 'patron' && mp && mp.reason ? '<p>' + esc(mp.reason) + '</p>' : '') +
      (how === 'good' || how === 'spirit' ? '<p>' + (P.why && activeLayer() ? esc(cn) + ' ' + esc(P.why) + '. ' : 'Your move is within ' + (P.tol || tol) + '% of the best move. ') + own + '</p>' : '') +
      '<p><b>Why it works:</b> ' + esc(ex.text) + '</p><div class="line">' + esc(ex.line) + '</div>' + (ex.tags.length ? ex.tags.map(t => '<span class="tag">' + esc(t.tag) + '</span>').join('') : '') +
      (it.src === 'master' && it.playedSan ? '<p class="note">In the game, ' + esc(it.gm) + ' played <b>' + esc(it.playedSan) + '</b>' + (it.played === bl.pv[0] ? ', the engine\'s choice too.' : '.') + '</p>' : '') +
      (it.src === 'mine' && it.playedSan ? '<p class="note">In your game you played <b>' + esc(it.playedSan) + '</b>.</p>' : '') +
      '<div class="row"><button type="button" id="lpLine">Play through the line</button></div></div>';
    $('#lpVerdict').innerHTML = h;
    $('#lpEval').innerHTML = evalBar(bl.cp, bl.mate, turn);
    board.interactive = false; board.set(it.fen, { orient: turn, arrows: [{ u: bl.pv[0], c: '#2e8b3e' }] });
    $('#lpLine').onclick = () => stepLine(board, it.fen, bl.pv, turn);
    magicNote();
  };
  const magicNote = async () => {
    const ls = st.lines || await linesP; if (!ls || ls.length < 2) return;
    await loadLayers();
    if (!activeLayer()) return;
    const mp = C.layerPick(it.fen, ls, activeLayer()); if (!mp) return;
    const san = C.sanOf(it.fen, mp.uci);
    $('#lpMagic').innerHTML = '<div class="card" style="margin-top:14px"><h3>' + esc(coachName()) + '\'s choice: ' + esc(san) + '</h3><p class="note"><span class="tag">' + esc(mp.mode) + '</span>' + esc(mp.reason) + '</p></div>';
  };
  board.onMove = async (uci) => {
    if (st.solved) return;
    st.attempts++;
    const c = C.load(it.fen); const m = C.tryMove(c, uci); if (!m) return;
    board.set(c.fen(), { orient: turn, last: uci });
    $('#lpVerdict').innerHTML = '<p class="note">Checking ' + esc(m.san) + '…</p>';
    const ls = st.lines || await linesP;
    const bl = bestLine();
    const P = st.policy || (st.policy = policyFor(it, ls, st.ground, tol));
    const mp = st.pick, cn = coachName(), isCoach = !!(mp && uci === mp.uci);
    const inLines = (ls || []).find(l => l.pv[0] === uci);
    let after = null, ex = null, loss = inLines ? C.lineWP(bl) - C.lineWP(inLines) : null;
    const study = async () => {
      if (ex) return;
      try { const r = await Engine.analyse(c.fen(), { depth: 13, multipv: 1 }); after = r.lines[0] || { cp: 0, pv: [] }; } catch (e) { after = { cp: 0, pv: [] }; }
      ex = C.explainAttempt(it.fen, uci, after, bl, prevMove);
    };
    if (c.isCheckmate()) loss = 0;
    if (loss == null) { await study(); loss = ex.loss; }
    const retry = (title, why) => {
      $('#lpVerdict').innerHTML = '<div class="verdict no"><h3>' + title + '</h3><p>' + why + '</p><div class="row"><button type="button" id="lpRetry" class="alt">Try again</button></div></div>';
      $('#lpRetry').onclick = () => { board.set(it.fen, { orient: turn }); $('#lpVerdict').innerHTML = ''; };
    };
    if (c.isCheckmate()) return showCorrect(uci, isCoach ? 'patron' : 'best', mp);
    if (P.accept === 'coach') {
      if (isCoach || (!mp && uci === bl.pv[0])) return showCorrect(uci, mp ? 'patron' : 'best', mp);
      if (loss < tol) return retry(esc(m.san) + ' is a good move, but not ' + esc(cn) + '\'s', esc(cn) + ' ' + esc(P.why) + '. Which move fits their way of playing?');
    } else {
      if (P.spirit && !isCoach && loss < Math.max(tol, 5) && activeLayer()) {
        const f = C.styleFit(it.fen, uci, activeLayer());
        const vals = C.styleValues(activeLayer()).slice(0, 2).map(d => C.VALUE[d]).filter(Boolean).join(' and ');
        if (f && f.level === 'against') return retry(esc(m.san) + ' holds, but it is not ' + esc(cn) + '\'s kind of move', esc(cn) + ' plays for ' + esc(vals) + '. Find a sound move that does that.');
        if (f && (f.level === 'in' || f.level === 'strong')) return showCorrect(uci, 'spirit');
      }
      if (isCoach) return showCorrect(uci, 'patron', mp);
      if (uci === bl.pv[0]) return showCorrect(uci, 'best');
      if (loss < P.tol) return showCorrect(uci, 'good');
    }
    await study();
    const refu = after.pv && after.pv[0];
    $('#lpVerdict').innerHTML = '<div class="verdict no"><h3>' + esc(ex.san) + ' is ' + (ex.verdict === 'blunder' ? 'a blunder' : ex.verdict === 'mistake' ? 'a mistake' : 'not the best') + '</h3><p>Winning chances drop from ' + Math.round(ex.wpBest) + '% to ' + Math.round(ex.wpTry) + '%.</p><p><b>Why it\'s wrong:</b> ' + esc(ex.text) + '</p>' + (ex.refutation ? '<div class="line">' + esc(ex.refutation) + '</div>' : '') + (ex.tags && ex.tags.length ? ex.tags.map(t => '<span class="tag">' + esc(t.tag) + '</span>').join('') : '') + '<div class="row" style="margin-top:8px"><button type="button" id="lpRetry" class="alt">Try again</button></div></div>';
    if (refu) board.setArrows([{ u: refu, c: '#c8372d' }]);
    $('#lpRetry').onclick = () => { board.set(it.fen, { orient: turn }); $('#lpVerdict').innerHTML = ''; };
  };
  $('#lpHint').onclick = async () => {
    st.hints++;
    await linesP; const bl = answerLine();
    if (st.hints === 1) {
      const tags = (it.themes && it.themes.length ? it.themes : C.detectMotifs(it.fen, bl.pv[0], bl.pv.slice(1), { mate: bl.mate }).map(t => t.tag)).filter(t => t !== 'Endgame technique' && t !== 'Squeeze');
      $('#lpVerdict').innerHTML = '<p class="note"><b>Hint:</b> ' + (it.kind === 'squeeze' ? 'look at your opponent\'s best plan and take it away.' : tags.length ? 'the theme is ' + esc(tags.slice(0, 2).join(' + ')) + '.' : 'start with the most forcing moves.') + ' Tap Hint again for the piece.</p>';
    } else {
      const b2 = answerLine();
      board.hint = b2.pv[0].slice(0, 2); board.set(board.fen, { orient: turn, hint: b2.pv[0].slice(0, 2) });
      $('#lpVerdict').innerHTML = '<p class="note"><b>Hint:</b> move the piece on ' + esc(b2.pv[0].slice(0, 2)) + '.</p>';
    }
  };
  $('#lpShow').onclick = async () => { await linesP; showCorrect(answerLine().pv[0], 'shown'); };
  $('#lpNext').onclick = () => {
    if (idx + 1 < lesson.items.length) return openLesson(lesson, idx + 1);
    // end of the lesson: a good coach always asks if there are questions
    const L0 = currentLayer(), cc = L0 && C.COACHES ? C.COACHES[L0.id] : null;
    if (!cc) return closeOv();
    $('#lpVerdict').innerHTML = '<div class="verdict ok"><h3>That\'s the lesson.</h3><p>' + esc(cc.name) + ': Did that make sense? Any questions about it, or about chess in general?</p><div class="row"><button type="button" class="go" id="lpAsk">Ask ' + esc(cc.name) + '</button><button type="button" class="alt" id="lpClose">No questions, close</button></div></div>';
    $('#lpAsk').onclick = () => { closeOv(); location.hash = '#coach'; setTimeout(() => { const t = $('#coachIn'); if (t) { t.value = 'About the "' + lesson.title + '" lesson: '; t.focus(); } }, 400); };
    $('#lpClose').onclick = closeOv;
    ['#lpNext', '#lpHint', '#lpShow'].forEach(q => { const e = $(q); if (e) e.style.display = 'none'; });
  };
}
async function stepLine(board, fen, pv, orient) {
  const c = C.load(fen); const token = {}; OVSTATE && (OVSTATE.anim = token);
  for (const u of pv.slice(0, 10)) {
    if (!OVSTATE || OVSTATE.anim !== token) return;
    const m = C.tryMove(c, u); if (!m) break;
    board.set(c.fen(), { orient, last: u }); await sleep(900);
  }
}

/* ---------------- games list & review ---------------- */
function renderGames() {
  const s = settings(); const body = $('#gamesBody');
  const list = s.user ? gamesFor(s.user) : [];
  if (!list.length) { body.innerHTML = '<div class="wrap empty">Analysed games will be listed here.</div>'; return; }
  const acc = (r, side) => C.gameAcc(r.recs.filter(x => x.side === side && x.cls !== 'Forced' && x.cls !== 'Book').map(x => x.acc));
  body.innerHTML = '<div class="wrap" style="padding-top:18px"><h2>Your analysed games</h2><p class="mute">' + list.length + ' games. Tap one for a full move-by-move review.</p><div class="glist">' +
    list.map((r, i) => { const me = r.meta.userColor; const bl = r.recs.filter(x => x.side === me && (x.cls === 'Blunder' || x.cls === 'Mistake' || x.cls === 'Miss')).length; return '<button type="button" class="g" data-i="' + i + '"><span class="res ' + r.meta.result + '">' + (r.meta.result === 'win' ? 'W' : r.meta.result === 'loss' ? 'L' : 'D') + '</span><span><b>vs ' + esc(r.meta.oppName) + '</b> <span class="mute">(' + (r.meta.oppRating || '?') + ')</span><br><small>' + esc(dateStr(r.meta.endTime)) + ' · ' + esc(r.meta.timeClass) + ' · ' + (me === 'w' ? 'White' : 'Black') + ' · ' + bl + ' errors</small></span><span class="accs"><b>' + f1(acc(r, me)) + '</b><br><small>opp ' + f1(acc(r, me === 'w' ? 'b' : 'w')) + '</small></span></button>'; }).join('') + '</div><div style="height:24px"></div></div>';
  body.querySelectorAll('.g').forEach(el => el.onclick = () => openReview(list[+el.dataset.i]));
}
function openReview(r) {
  const me = r.meta.userColor; const recs = r.recs;
  const fens = recs.map(x => x.fen); const endC = C.load(fens[fens.length - 1]); C.tryMove(endC, recs[recs.length - 1].uci); fens.push(endC.fen());
  let cur = 0;
  let mv = '';
  for (let i = 0; i < recs.length; i += 2) {
    mv += '<span class="no">' + recs[i].fullmove + '.</span>';
    for (const j of [i, i + 1]) mv += recs[j] ? '<button type="button" data-k="' + (j + 1) + '">' + badge(recs[j].cls) + esc(recs[j].san) + '</button>' : '<span></span>';
  }
  openOv('vs ' + r.meta.oppName, '<div class="lp"><div><p class="note">' + esc(r.meta.white) + ' (' + (me === 'w' ? r.meta.userRating : r.meta.oppRating) + ') – ' + esc(r.meta.black) + ' (' + (me === 'b' ? r.meta.userRating : r.meta.oppRating) + ') · ' + esc(dateStr(r.meta.endTime)) + ' · ' + esc(r.meta.termination) + (r.meta.url && /^https:\/\//.test(r.meta.url) ? ' · <a href="' + esc(r.meta.url) + '">open on Chess.com</a>' : '') + '</p>' +
    '<div class="board" id="rvBoard"></div><div id="rvEval"></div><div class="row" style="margin-top:8px"><button type="button" data-n="first" aria-label="First move">⏮</button><button type="button" data-n="prev" aria-label="Previous move">◀</button><button type="button" data-n="next" aria-label="Next move">▶</button><button type="button" data-n="last" aria-label="Last move">⏭</button><button type="button" id="rvFlip">Flip</button></div>' +
    '<svg id="rvGraph" style="width:100%;height:90px;display:block;margin-top:10px;cursor:pointer" role="img" aria-label="Evaluation graph"></svg></div>' +
    '<div><div id="rvInfo"></div><h3 style="margin-top:14px">Moves</h3><div class="mvlist" id="rvMoves">' + mv + '</div></div></div>');
  const board = Board($('#rvBoard')); let orient = me;
  const show = k => {
    cur = Math.max(0, Math.min(recs.length, k));
    const rec = recs[cur - 1], nxt = recs[cur];
    const arrows = [];
    if (rec && rec.loss >= 5 && rec.best) arrows.push({ u: rec.best, c: '#2e8b3e' });
    board.set(fens[cur], { orient, last: rec ? rec.uci : null, arrows });
    const wpW = nxt ? (nxt.side === 'w' ? nxt.wpBefore : 100 - nxt.wpBefore) : (rec ? (rec.side === 'w' ? rec.wpAfter : 100 - rec.wpAfter) : 50);
    $('#rvEval').innerHTML = '<div class="evalbar"><i style="width:' + wpW.toFixed(1) + '%"></i></div>';
    $('#rvMoves').querySelectorAll('button').forEach(b => b.classList.toggle('cur', +b.dataset.k === cur));
    const cb = $('#rvMoves').querySelector('button.cur'), ml = $('#rvMoves'); if (cb) { const top = cb.getBoundingClientRect().top - ml.getBoundingClientRect().top + ml.scrollTop; if (top < ml.scrollTop || top > ml.scrollTop + ml.clientHeight - 40) ml.scrollTop = Math.max(0, top - 80); }
    info(rec);
    drawGraph();
  };
  const info = rec => {
    const el = $('#rvInfo');
    if (!rec) { el.innerHTML = '<div class="card"><h3>Game review</h3><p class="note">Step through the moves. Each move is graded against Stockfish; tap any move in the list.</p></div>'; return; }
    const e = r.evals[rec.i], e1 = r.evals[rec.i + 1];
    const who = rec.side === me ? 'You' : r.meta.oppName;
    let h = '<div class="card"><h3>' + badge(rec.cls) + ' ' + rec.fullmove + (rec.side === 'w' ? '. ' : '… ') + esc(rec.san) + ' · ' + esc(rec.cls) + '</h3><p class="note">' + esc(who) + ' · winning chances ' + Math.round(rec.wpBefore) + '% → ' + Math.round(rec.wpAfter) + '%' + (rec.spent != null ? ' · ' + Math.round(rec.spent) + 's used' : '') + '</p>';
    if (rec.side === me && rec.loss >= 10) {
      const ctx = [];
      const prv = recs[rec.i - 1];
      const mySp = recs.filter(x => x.side === me && x.spent != null).map(x => x.spent).sort((a, b) => a - b); const md = mySp.length ? mySp[Math.floor(mySp.length / 2)] : null;
      if (rec.spent != null && md && rec.spent < 0.5 * md) ctx.push('played fast (' + Math.round(rec.spent) + 's, your usual is ' + Math.round(md) + 's)' + (rec.gap >= 12 ? ' in a position where only one move worked' : ''));
      if (rec.spent != null && md && rec.spent > 2.5 * md) ctx.push('came after a long think (' + Math.round(rec.spent) + 's)');
      if (rec.clock != null && r.meta.base && rec.clock <= Math.max(10, Math.min(60, 0.1 * r.meta.base + 2 * (r.meta.inc || 0)))) ctx.push('your clock was low (' + Math.round(rec.clock) + 's left)');
      if (prv && prv.captured) ctx.push('right after the opponent captured');
      if (prv && prv.loss >= 15) ctx.push('right after the opponent blundered');
      if (recs.slice(Math.max(0, rec.i - 6), rec.i).some(x => x.side === me && x.loss >= 10)) ctx.push('within a few moves of your previous mistake');
      if (rec.wpBefore >= 75) ctx.push('you were clearly winning');
      if (rec.wpBefore <= 25) ctx.push('you were already worse');
      if (rec.threatIgnored) ctx.push('a piece was already under attack and stayed en prise');
      if (rec.hope) ctx.push('it was an attacking move and the reply was not checked');
      if (rec.refBackward) ctx.push('the punishing move was a backward move');
      if (rec.refPiece === 'n') ctx.push('the punishment was a knight move');
      if (rec.missedForcing) ctx.push('a forcing win (check or capture) was available');
      if (ctx.length) h += '<p><b>Why it probably happened:</b> ' + esc(ctx.join('; ')) + '. See the Report tab for whether this is a pattern for you.</p>';
    }
    if (e && !e.terminal && e.best) {
      const bestLine = { pv: e.pv || [e.best], cp: e.cp, mate: e.mate };
      if (rec.uci !== e.best && rec.loss >= 2 && e1 && !e1.terminal) {
        const ex = C.explainAttempt(rec.fen, rec.uci, { cp: e1.cp, mate: e1.mate, pv: e1.pv || [] }, bestLine);
        const bx = C.explainBest(rec.fen, bestLine);
        h += '<p><b>Why ' + esc(rec.san) + ' is ' + (rec.loss >= 10 ? 'wrong' : 'imprecise') + ':</b> ' + esc(ex.text) + '</p>' + (ex.refutation ? '<div class="line">' + esc(ex.refutation) + '</div>' : '') +
          '<p><b>Best was ' + esc(C.sanOf(rec.fen, e.best)) + ':</b> ' + esc(bx.text) + '</p><div class="line">' + esc(bx.line) + '</div>' + bx.tags.map(t => '<span class="tag">' + esc(t.tag) + '</span>').join('');
      } else {
        const bx = C.explainBest(rec.fen, bestLine);
        h += '<p><b>Why it\'s good:</b> ' + esc(bx.text) + '</p><div class="line">' + esc(bx.line) + '</div>';
      }
      if (rec.opp) h += '<p class="note">' + (rec.opp.kind === 'tactic' ? 'There was a winning shot here' : 'This was an only-move moment') + ': ' + esc(rec.opp.themes.join(', ')) + (rec.opp.found ? ' (found).' : ' (missed).') + '</p>';
      if (currentLayer()) h += '<button type="button" id="rvMagic" style="margin-top:6px">Ask ' + esc(currentLayer().name) + '</button><div id="rvMagicOut"></div>';
    }
    el.innerHTML = h + '</div>';
    const mb = $('#rvMagic'); if (mb) mb.onclick = async () => {
      mb.disabled = true; mb.textContent = 'Thinking…';
      await loadLayers();
      const res = await Engine.analyse(rec.fen, { depth: 14, multipv: 5 });
      const mp = C.layerPick(rec.fen, res.lines, activeLayer());
      mb.remove();
      if (!mp) return;
      const pn = C.planNotes(rec.fen, mp.uci);
      $('#rvMagicOut').innerHTML = '<p><span class="tag">' + esc(mp.mode) + '</span><b>' + esc(C.sanOf(rec.fen, mp.uci)) + '</b>: ' + esc(mp.reason) + '</p>' + (pn ? planHTML(pn) : '');
    };
  };
  const drawGraph = () => {
    const svg = $('#rvGraph'); if (!svg) return; const W = svg.clientWidth || 320, H = 90;
    const pts = recs.map(x => x.side === 'w' ? x.wpAfter : 100 - x.wpAfter);
    const x = i => (i + 1) / recs.length * W, y = v => H - v / 100 * H;
    let d = 'M0,' + y(50) + pts.map((v, i) => 'L' + x(i).toFixed(1) + ',' + y(v).toFixed(1)).join('');
    let g = '<rect width="' + W + '" height="' + H + '" fill="#2a2a2a" rx="6"/><path d="' + d + 'L' + W + ',' + H + 'L0,' + H + 'Z" fill="#f4f4f0"/><line x1="0" x2="' + W + '" y1="' + y(50) + '" y2="' + y(50) + '" stroke="#888" stroke-dasharray="3 3"/>';
    recs.forEach((rc, i) => { if (rc.side === me && (rc.cls === 'Blunder' || rc.cls === 'Mistake' || rc.cls === 'Miss')) g += '<circle cx="' + x(i) + '" cy="' + y(pts[i]) + '" r="4" fill="' + CLS[rc.cls][1] + '" stroke="#fff" stroke-width="1.5"/>'; });
    g += '<line x1="' + (cur ? x(cur - 1) : 0) + '" x2="' + (cur ? x(cur - 1) : 0) + '" y1="0" y2="' + H + '" stroke="var(--accent)" stroke-width="2"/>';
    svg.innerHTML = g;
    svg.onclick = ev => { const b = svg.getBoundingClientRect(); show(Math.round((ev.clientX - b.left) / W * recs.length)); };
  };
  $('#ovBody').querySelectorAll('[data-n]').forEach(b => b.onclick = () => show({ first: 0, prev: cur - 1, next: cur + 1, last: recs.length }[b.dataset.n]));
  $('#rvMoves').onclick = e => { const b = e.target.closest('button[data-k]'); if (b) show(+b.dataset.k); };
  $('#rvFlip').onclick = () => { orient = orient === 'w' ? 'b' : 'w'; show(cur); };
  OVSTATE = { review: true, key: ev => { if (ev.key === 'ArrowLeft') show(cur - 1); if (ev.key === 'ArrowRight') show(cur + 1); } };
  const firstErr = recs.findIndex(x => x.side === me && (x.cls === 'Blunder' || x.cls === 'Mistake' || x.cls === 'Miss'));
  show(firstErr >= 0 ? firstErr + 1 : 0);
}

/* ---------------- analyse flow ---------------- */
function readForm() {
  const s = settings();
  s.user = $('#user').value.trim().toLowerCase();
  s.classes = [...document.querySelectorAll('#classes input:checked')].map(i => i.value);
  s.limit = +$('#limit').value; s.depth = +$('#depth').value; s.rated = $('#rated').checked;
  LS.set('settings', s); return s;
}
function fillForm() {
  const s = settings();
  $('#user').value = s.user || ''; $('#limit').value = String(s.limit); $('#depth').value = String(s.depth); $('#rated').checked = s.rated !== false;
  document.querySelectorAll('#classes input').forEach(i => i.checked = s.classes.includes(i.value));
}
function savedNote() {
  const s = settings(); const n = s.user ? new Set([...STORE.values()].filter(r => r.user === s.user).map(r => r.id)).size : 0;
  $('#savedNote').innerHTML = n ? n + ' games by ' + esc(s.user) + ' already analysed on this device. <a href="#report">Open the report</a>' : '';
}
function askFloor(s, then) {
  const box = $('#modalBox');
  box.innerHTML = '<h3>Which games should count?</h3><label style="font-weight:600;display:grid;gap:6px">Ignore games where you were rated below<input id="floorAsk" type="number" inputmode="numeric" min="0" max="3500" value="' + (s.floor || 0) + '"></label><p class="note">For example, enter 800 to analyse only games where your Chess.com rating was 800 or higher at the time.</p><div class="row"><button type="button" id="fCancel">Cancel</button><button type="button" class="go" id="fOk">Find games</button></div>';
  $('#modal').classList.add('on'); setTimeout(() => { const el = $('#floorAsk'); if (el) el.focus(); }, 50);
  $('#fCancel').onclick = () => $('#modal').classList.remove('on');
  const ok = () => { s.floor = Math.max(0, +$('#floorAsk').value || 0); LS.set('settings', s); $('#modal').classList.remove('on'); then(s); };
  $('#fOk').onclick = ok; $('#floorAsk').onkeydown = e => { if (e.key === 'Enter') ok(); };
}
function confirmStart(s, found, then) {
  const box = $('#modalBox');
  const fresh = found.games.filter(g => !storedFor(s.user, g.id, s.depth));
  const plies = fresh.reduce((n, g) => n + g.moves.length + 1, 0);
  const secPer = { 10: 0.12, 12: 0.25, 15: 0.7 }[s.depth] || 0.25;
  const mins = Math.ceil(plies * secPer / 60);
  box.innerHTML = '<h3>' + found.games.length + ' games match</h3><p>Rated ' + s.floor + '+ · ' + esc(s.classes.join(', ')) + (s.limit ? ' · latest ' + s.limit : '') + '. ' + (found.games.length - fresh.length) + ' are already analysed on this device.</p><p class="note">' + (fresh.length ? 'About ' + (mins > 90 ? (mins / 60).toFixed(1) + ' hours' : mins + ' minutes') + ' on a phone at this depth. You can stop at any point and keep what is done.' : 'Nothing new to analyse; the report is ready.') + '</p><div class="row"><button type="button" id="cCancel">Cancel</button><button type="button" class="go" id="cOk">' + (fresh.length ? 'Start analysis' : 'Open report') + '</button></div>';
  $('#modal').classList.add('on');
  $('#cCancel').onclick = () => $('#modal').classList.remove('on');
  $('#cOk').onclick = () => { $('#modal').classList.remove('on'); then(); };
}
function showImport(s, why) {
  const card = $('#importCard'); card.hidden = false;
  if (why) $('#importWhy').textContent = why;
  const u = encodeURIComponent(s.user || 'username');
  const d = new Date(); let links = '';
  for (let i = 0; i < 24; i++) { const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'); links += '<a href="https://api.chess.com/pub/player/' + u + '/games/' + y + '/' + m + '/pgn">' + y + '-' + m + '</a>'; d.setMonth(d.getMonth() - 1); }
  $('#monthLinks').innerHTML = links;
  card.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function startFromTexts(texts) {
  const s = readForm(); if (!s.user) { $('#user').focus(); return; }
  askFloor(s, s2 => {
    const found = collectFromText(texts, s2.user, s2);
    if (!found.games.length) { $('#importWhy').textContent = 'No games for ' + s2.user + ' matched in those files (checked ' + found.seen + ' games). Check the username, rating floor and time controls.'; return; }
    confirmStart(s2, found, () => { runAnalysis(s2.user, found.games, s2.depth); });
  });
}
function onSubmit(e) {
  e.preventDefault();
  const s = readForm(); if (!s.user) return;
  if (!s.classes.length) { $('#savedNote').textContent = 'Pick at least one time control.'; return; }
  if (RUN.active) { location.hash = 'analyse'; $('#progCard').scrollIntoView({ behavior: 'smooth' }); return; }
  askFloor(s, async s2 => {
    $('#progCard').hidden = false; $('#progTitle').textContent = 'Finding your games'; $('#progBar').style.width = '0%'; $('#progEta').textContent = '';
    try {
      const found = await collectChessCom(s2.user, s2, (txt, f) => { $('#progText').textContent = txt; $('#progBar').style.width = (f * 100) + '%'; });
      $('#progCard').hidden = true;
      if (!found.games.length) { $('#savedNote').textContent = 'No games matched (checked ' + found.seen + '). Try a lower rating floor or more time controls.'; return; }
      confirmStart(s2, found, () => runAnalysis(s2.user, found.games, s2.depth));
    } catch (err) {
      $('#progCard').hidden = true;
      if (err.blocked) showImport(s2, 'Chess.com couldn\'t be reached from this page (offline, blocked by the network, or hosted somewhere that blocks outside requests). Try again in a moment, or load your games from files: tap each month you played to download it from Chess.com, then come back and choose the files.');
      else if (err.status === 404) $('#savedNote').textContent = 'Chess.com has no player called "' + s2.user + '".';
      else $('#savedNote').textContent = 'Couldn\'t reach Chess.com: ' + err.message;
    }
  });
}

/* ---------------- hero ---------------- */
async function hero() {
  const b = Board($('#heroBoard'));
  b.set(START);
  const pack = await loadPack();
  const pool = pack.filter(p => p.kind === 'tactic' && p.pv.length >= 3 && /Tal|Kasparov|Fischer|Alekhine/.test(p.star));
  if (!pool.length) { $('#heroCap').textContent = 'Stockfish 19 runs right here on your device.'; return; }
  const p = pool[Math.floor(Math.random() * pool.length)];
  b.set(p.fen, { orient: p.fen.split(' ')[1] });
  $('#heroCap').innerHTML = esc(p.white + ' – ' + p.black + (p.year ? ', ' + p.year : '')) + '. ' + (p.fen.split(' ')[1] === 'w' ? 'White' : 'Black') + ' to move and win. <a href="#train" style="color:#fff">Try the lessons</a>';
}

/* ---------------- router & init ---------------- */
function route() {
  let v = (location.hash || '#analyse').slice(1);
  if (!['analyse', 'report', 'style', 'coach', 'train', 'games'].includes(v)) v = 'analyse';
  document.querySelectorAll('.view').forEach(el => el.classList.toggle('on', el.id === 'v-' + v));
  document.querySelectorAll('nav.tabs a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  if (v === 'report') renderReport(); else if (v === 'style') renderStyle(); else if (v === 'coach') renderCoach(); else if (v === 'train') renderTrain(); else if (v === 'games') renderGames();
  window.scrollTo(0, 0);
}
async function init() {
  fillForm();
  $('#setup').addEventListener('submit', onSubmit);
  $('#pauseBtn').onclick = () => { RUN.paused = !RUN.paused; $('#pauseBtn').textContent = RUN.paused ? 'Resume' : 'Pause'; };
  $('#stopBtn').onclick = () => { RUN.stop = true; };
  $('#ovClose').onclick = closeOv;
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeOv(); $('#modal').classList.remove('on'); } else if (OVSTATE && OVSTATE.key) OVSTATE.key(e); });
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') $('#modal').classList.remove('on'); });
  $('#pgnFiles').onchange = async e => { const texts = []; for (const f of e.target.files) texts.push(await f.text()); if (texts.length) startFromTexts(texts); };
  $('#pasteBtn').onclick = () => { const t = $('#pgnPaste').value; if (t.trim()) startFromTexts([t]); };
  $('#clearBtn').onclick = () => {
    const box = $('#modalBox'); box.innerHTML = '<h3>Clear saved analyses?</h3><p>This deletes every analysed game stored on this device. Your Chess.com account is not affected.</p><div class="row"><button type="button" id="xNo">Keep them</button><button type="button" class="go" id="xYes">Delete</button></div>';
    $('#modal').classList.add('on'); $('#xNo').onclick = () => $('#modal').classList.remove('on');
    $('#xYes').onclick = async () => { await DB.clear(); STORE.clear(); LOADED.clear(); REPORT = null; REPORT_DIRTY = true; LESSONS = null; $('#modal').classList.remove('on'); savedNote(); };
  };
  window.addEventListener('hashchange', route);
  route();
  hero();
  loadLayers();
  Engine.start().catch(() => {});
  await loadUser(settings().user);
  savedNote();
  if (STORE.size) REPORT_DIRTY = true;
  const v = (location.hash || '').slice(1); if (v && v !== 'analyse') route();
}
init();
}
