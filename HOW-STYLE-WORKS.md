# How Chess Lens assigns your style and engine layer

All the logic is in `src/`. Edit those files, then run `python3 build.py` to rebuild
`index.html` (the page GitHub Pages serves). Never edit `index.html` by hand: the next
build overwrites it.

| File | What it holds |
|---|---|
| `src/core.js` | Per-move analysis of one game (`analyseGame`): win %, loss, move labels, tactic tags, clock use |
| `src/core2.js` | You-vs-peers numbers (`aggregate`, `metrics`), the skill map, the **nine styles** (`STYLES`, `styleProfile`) |
| `src/core3.js` | The **16 personalities** (`PERSONALITIES`), layer weights (`layerFor`), the personality test (`scoreTest`), mistake causes, the sacrifice profile |
| `src/app.js` | The UI, plus the **assignment step** (`gameAxes`, `assignLayer`, `nearestPersonality`, `whyLayer`, `LAYER_SKILLS`) |
| `layers.json` | Data fitted from master games: weights per grandmaster, the master average, sacrifice reference numbers (`sacRef`) |
| `testset.json` | The 32 personality-test positions |
| `tools/` | Node scripts that produced the JSON files from master PGNs |

## The pipeline, start to finish

Plain Stockfish grades every game. No style or layer touches the grading.

1. **Per move** (`core.js` → `analyseGame`). Each position gets a Stockfish evaluation
   (MultiPV 2), which becomes win %. Each move then gets a loss, a label (Best, Mistake…),
   tactic tags, clock time and similar fields. Your opponents' moves get exactly the
   same treatment.

2. **You vs peers** (`core2.js` → `aggregate`, then `metrics`). Rates are computed for
   you and, with the same code, for your opponents in the same games. Examples: forcing
   moves, accuracy in sharp and quiet positions, endgame accuracy, time use, blunders per
   game. The opponents are the "peers": players at your level in your own games.

3. **The nine styles** (`core2.js` → `styleProfile`).
   - `ind`: about 22 indicators. Each is *(you − peers) / scale*, clamped to ±3. The
     scale is the third number in each `z(...)` call, for example
     `forcing: z(Y.forcing, P.forcing, 0.04)`.
   - `raw`: each of the nine styles is a weighted sum of indicators, for example
     `Attacking: 0.35*forcing + 0.35*kz + 0.2*sacs + 0.1*adv`.
   - Displayed score = `50 + 22*raw`, clamped to 3–97. If even the top style is below 57,
     the profile is flagged `forming` (no clear style yet).
   - `axes`: the four Chess.com personality axes (0–100). These are built from the style
     scores, for example `attacking = Attacking + 0.5*Dynamic − Positional`.

4. **Game axes** (`app.js` → `gameAxes`). This step converts the axes to −1…+1 and
   adjusts them with behaviour:
   - Tilt (from `mistakeCauses` in `core3.js`) pushes you toward *emotional*.
   - Opening accuracy and how concentrated your repertoire is push you toward *studious*.
   - Sacrifices (from `sacrificeProfile` in `core3.js`):
     - Sacrificing more often than peers pushes you toward *attacking*.
     - A high share of speculative sacrifices pushes you toward *emotional*.

5. **Personality test** (`core3.js` → `scoreTest`). This is optional. Your choices among
   near-equal moves give a second set of axes, saved in the browser as `cl_testResult`.

6. **Assignment** (`app.js` → `assignLayer`).
   - Your axes are 60% games and 40% test if you took the test, otherwise 100% games.
     This is the line `0.6 * g[k] + 0.4 * test.axes[k]`.
   - `nearestPersonality` finds the personality whose `ax` vector, from `PERSONALITIES`
     in `core3.js`, is closest to yours (straight-line distance in 4-D). The match % is
     `1 − distance/3.2`.
   - `whyLayer` writes the reasons, naming the evidence behind each axis.
   - `layerGaps` uses `LAYER_SKILLS` to list the skills that style relies on where you
     trail your peers.
   - The result is saved as `cl_layerState`. Choosing a layer by hand sets
     `mode: 'manual'`, and auto-assignment then leaves it alone until you switch back.

7. **What the layer does** (`core3.js` → `layerFor`, `layerPick`).
   - A layer is a weight vector over 10 move "intents" (`DIMS`: attack, initiative, risk,
     prophylaxis…). The weights are:
     - 60% the personality's hand-set profile (`priorWeights(ax)`);
     - 25% what masters prefer on average;
     - plus the exemplar's own deviations, fitted from their real games (`layers.json`).
   - It is only used *after* grading: in lessons and game review, when several moves are
     nearly equal, it shows which one that kind of player would pick.
   - The Magician also has two modes: Firouzja-style weights in sharp positions and a
     Karpov squeeze in quiet ones.

## Common edits

- **Change a personality's position or exemplar**: edit its entry in `PERSONALITIES`
  (`core3.js`). `ax` is `[attacking, emotional, intuitive, studious]`, each −1…+1.
  `data` names the grandmaster in `layers.json` whose games tune it (`null` for none).
- **Change how a style is scored**: edit its line in `raw` inside `styleProfile`.
- **Add a new indicator**:
  1. Compute it for both `you` and `peers` in `metrics`.
  2. Add a `z(...)` line to `ind`.
  3. Use it in one or more `raw` formulas.
- **Add a style**:
  1. Add it to `STYLES` (`core2.js`) and to `raw`.
  2. Fold it into `axes` if it should move the personality axes.
  3. Add its key skills to `LAYER_SKILLS` (`app.js`).
- **Change the games/test balance**: edit the 0.6/0.4 line in `assignLayer`.
- **Re-fit a grandmaster layer**:
  1. Run `node tools/scandecisions.js` over a folder of PGNs, set with the `CL_PGN_DIR`
     environment variable.
  2. Run `node tools/fitlayers.js dec0.json dec1.json`. It rewrites `layers.json` and
     keeps `sacRef`.
- **Re-run the master sacrifice study**:
  1. Run `node tools/sacstudy.js`.
  2. Run `node tools/sacsum.js sac0.json sac1.json layers.json`.

The scripts in `tools/` need Node and `npm install stockfish@19.0.1`. The master PGNs
are not in the repo. Put them in `tools/pgn/` or point `CL_PGN_DIR` at them.

## Sacrifice definitions (`sacrificeProfile`, mirrored in `tools/sacstudy.js`)

- **Counts as a sacrifice**: two moves later (after the opponent's reply and your next
  move) you are still 2+ points of material down, and the engine's best line did not
  lose that material anyway.
- **Sound**: within 2% win chance of the best move.
- **Playable**: 2–6% worse than the best move.
- **Speculative**: 6–15% worse.
- **Unsound**: 15% or more worse.
- **Opponent cracked**: the opponent lost 10%+ on one move within their next three moves.
