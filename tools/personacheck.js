// Checks that every coach's written persona agrees with its style model and with the code that grades for it.
// usage: node tools/personacheck.js   (exits 1 on any failure)
// - stresses: each value the persona text leans on (src/coaches.js) must be among the coach's top 4 weights as the app
//   builds them (layerFor, from layers.json), so the persona never claims a value the model does not have
// - grading: the mode must be one the lesson code implements (policyFor in src/app.js), with valid options
// - grading notes may name only their own coach (an old coach name once slipped through and went to the language model)
// - moods (the Wildcard) may only shift real style dimensions
require('../src/chess.global.js'); require('../src/core.js'); require('../src/core2.js'); require('../src/core3.js'); require('../src/coaches.js');
const fs = require('fs'), path = require('path'), C = globalThis.Core;
C.setFitted(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'layers.json'), 'utf8')));
const MODES = ['mirror', 'growth', 'exact', 'spirit', 'pressure'], STRICT = ['sharp', 'winningEndgame'];
const names = Object.values(C.COACHES).map(c => c.name);
const bad = [];
for (const p of C.PERSONALITIES) {
  const c = C.COACHES[p.id], w = C.layerFor(p.id).w;
  const top = Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([d]) => d);
  if (!c.stresses || !c.stresses.length) bad.push(p.id + ': no stresses listed');
  for (const d of c.stresses || []) if (!top.includes(d)) bad.push(p.id + ' (' + c.name + '): persona stresses ' + d + ', not in its top 4 values (' + top.join(', ') + ')');
  const g = c.grading || {};
  if (!MODES.includes(g.mode)) bad.push(p.id + ': grading mode ' + g.mode + ' is not implemented');
  if (g.strictIn && !STRICT.includes(g.strictIn)) bad.push(p.id + ': grading strictIn ' + g.strictIn + ' is not implemented');
  const named = (g.note || '').replace(/(^|[.:!?]\s+)[A-Z][a-z]+/g, '$1').match(/\b[A-Z][a-z]+\b/g) || [];
  for (const n of named) if (n !== c.name) bad.push(p.id + ': grading note names "' + n + '"' + (names.includes(n) ? ', another coach' : ''));
  for (const m of c.moods || []) for (const d of Object.keys(m.tilt || {})) if (!C.DIMS.includes(d)) bad.push(p.id + ': mood ' + m.id + ' shifts unknown dimension ' + d);
  console.log(p.id.padEnd(13), c.name.padEnd(10), 'top', top.join(', ').padEnd(40), 'stresses', (c.stresses || []).join(', '));
}
if (bad.length) { console.log('\nFAIL\n' + bad.join('\n')); process.exit(1); }
console.log('\nOK: personas agree with their models and grading code');
