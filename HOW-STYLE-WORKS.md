# How Chess Lens assigns your style and engine layer

All the logic is in `src/`. Edit those files, then run `python3 build.py` to rebuild
`index.html` (the page GitHub Pages serves). Never edit `index.html` by hand: the next
build overwrites it.

| File | What it holds |
|---|---|
| `src/core.js` | Per-move analysis of one game (`analyseGame`): win %, loss, move labels, tactic tags, clock use |
| `src/core2.js` | You-vs-peers numbers (`aggregate`, `metrics`), the skill map, the **nine styles** (`STYLES`, `styleProfile`) and the **four axes** (`AXIS_SPEC`) |
| `src/core3.js` | The **16 personality rows** (`PERSONALITIES`), row matching (`rankRows`), layer weights (`layerFor`), the personality test (`scoreTest`), mistake causes, the sacrifice profile |
| `src/app.js` | The UI, plus the **assignment step** (`gameAxes`, `assignLayer`, `whyLayer`, `LAYER_SKILLS`) |
| `src/coaches.js` | The 16 coach characters: temperament, voice, method, grading mode, and what each is grounded in (with sources) |
| `src/coach.js` | The Coach tab: the Analyst (`analystBrief`), the in-browser model (`wakeCoach`, WebLLM) and the built-in fallback (`builtinReply`) |
| `src/explain.js` | The explainer: `compareMoves` (your move and the better one side by side: what each leads to, the mechanism that decides it, why the gap is that big, the habit), `scan`/`triggers` (threats, checks, captures; tactic or keep-it-simple), `judgeIntent`, the glossary, and `lensFor`/`lessonCard` (the same facts taught the way each archetype thinks). Pure functions: Stockfish lines go in, plain words come out. |
| `src/review.js` | Going through a game with your coach: what went well, then each key moment (the coach's question, find-it-first or show-first, the lesson card, playing the lines out, the coach's own closing task), then the habits from the game. |
| Analysis speed | `runAnalysis` in `src/app.js` runs one Stockfish per spare core (`analysisLanes`: cores − 1, at most 4, 6 on 12+ cores, 2 on phones; `cl_lanes` in localStorage overrides). Only the current player's games are loaded into memory (`loadUser`). |
| `layers.json` | Weights fitted from each layer's two players, the master average, sacrifice reference numbers (`sacRef`) |
| `pack.json` | Lesson positions, including each player's "Think like" positions (`kind: "style"`) |
| `testset.json` | The 32 personality-test positions |
| `tools/` | Node scripts that produced the JSON files |

## The pipeline, start to finish

Plain Stockfish grades every game. No style or layer touches the grading.

1. **Per move** (`core.js` → `analyseGame`). Each position gets a Stockfish evaluation
   (MultiPV 2), which becomes win %. Each move then gets a loss, a label, tactic tags,
   clock time and similar fields. Your opponents' moves get exactly the same treatment.

2. **You vs peers** (`core2.js` → `aggregate`, then `metrics`). The same rates are computed
   for you and for your opponents in the same games (your "peers"). `isMessy` marks a
   position as messy when at least two of these hold:
   - something is en prise;
   - a king is in danger;
   - the players have castled on opposite sides;
   - there is only one good move;
   - several checks are available;
   - material is unbalanced.

3. **The nine styles** (`core2.js` → `styleProfile`).
   - `ind` holds the indicators, each (you − peers) ÷ a scale, clamped to ±3.
   - `raw` turns them into the nine style scores.
   - The scores feed the style page only; they no longer drive the axes.

4. **The four axes** (`core2.js` → `AXIS_SPEC`, `computeAxes`). Each axis is a spectrum
   between two poles, and each term is one piece of evidence: an indicator, a weight, and
   what it means when you are above or below your peers. Positive weights push toward the
   first pole. Axis value = tanh(sum of weight × indicator), from −1 to +1.

   | Axis | Calibrated evidence (weight) · confidence |
   |---|---|
   | Attacking ↔ Positional | gambits (1.04), sacrifices per game (.43) · 0.69 |
   | Emotional ↔ Calm | mistakes cluster after setbacks (.38), results drop after a loss (.17), unbalanced material (.06), accuracy swings (.03) · 0.52 |
   | Intuitive ↔ Calculating | quick moves hold up (.54), sacrifices for initiative rather than a worked-out win (.35), leaves the opponent one good reply in messy positions (.25) · 0.52 |
   | Studious ↔ Playful | sets tricks (−.53), swindles bad positions (−.39) · 0.60 |

   Every other term in `AXIS_SPEC` is listed at weight 0: it did not help place the 30 masters. Confidence is the
   share of masters put on the right pole when left out of the fit.

   The intuition axis follows this definition. An intuitive player meets a messy position
   by creating sharp problems for the opponent, rather than calculating the best move to
   the end. They rely on pattern, feel and big-picture judgement, and weigh practical
   chances over perfection.

5. **Personality test** (`core3.js` → `scoreTest`). Taking it is optional. Your choices
   among near-equal moves give a second set of axes. On this axis, intuitive means quick
   decisions and picking the move that keeps tension and sets problems over the safe one.

6. **Assignment** (`app.js` → `assignLayer`, `core3.js` → `rankRows`).
   - Your axes are 60% games and 40% test if you took the test, otherwise 100% games.
   - The row is your side of each axis, as in Chess.com's quiz. The 16 personalities are
     exactly the 16 combinations of the four poles.
   - Match % (50–100) says how clear-cut you are. The next rows are the ones that flip
     your least certain axis.
   - `whyLayer` writes one line per axis with the top evidence and your numbers vs peers.
   - `layerGaps` uses `LAYER_SKILLS` to list the skills that row relies on where you
     trail your peers.

7. **What the layer does** (`core3.js` → `layerFor`, `layerPick`).
   - A layer is a weight vector over 10 move "intents" (`DIMS`). The weights are:
     - 60% what is distinctive about the row's profile (`priorWeights(ax)` minus its mean
       over the 16 rows: the shared part only made coaches alike);
     - 25% the average of all layers;
     - plus 60% of the row's own fitted deviations from `layers.json`;
     - then a spread step (`SPREAD` 0.4): each vector is pushed away from the mean of all 16
       by 0.4 times its own difference from it, and scaled back to its own size.
   - Each coach trades win-% points for style at its own rate (`lossW`): 0.35 on average,
     scaled by how much its two players traded soundness for style compared with the other
     rows' players (Grappler, Swindler and Mad Scientist trade the most, Assassin the least).
   - Sharp and quiet variants are fitted on every decision of that kind by the row's two
     players, and kept only where they beat the main weights on held-out positions: today
     sharp variants for Caveman, Romantic and Swindler, and quiet variants for Anaconda,
     Artist, Machine, Mastermind, Professor, Romantic, Swindler and Wildcard.
   - It is used only after grading: in lessons and game review, when several moves are
     nearly equal, it shows which one those players would pick.
   - **How well it holds** (`tools/fitrows.js`, 5 folds by position, `layers.json`
     `fitted[row].runtimeTest`): run as the app runs it, a coach picks its two players' move
     among the near-equal ones 41-51% of the time on decisions it never saw, against about
     32% by chance and 47-56% for a style-free rule that plays the move losing least. The
     styles are real preferences, set deliberately stronger than the masters' own: masters
     mostly play the near-equal move that loses least. With `TUNE`, the fit scores other
     settings: no prior 48.4% (but rows lose their identity), the old uncentered prior
     45.8%, centered (used) 46.6%. Coaches pick the same move on the 62 test positions 58%
     of the time on average (77% before), with one pair above 85% (12 before).
   - `tools/personacheck.js` checks that each coach's persona only stresses values in its
     top four weights, and that its grading mode is one the code implements.

## The coach

**Before designing or testing anything here, read `COACH-BRIEF.md`**: what a real player thinks about during a game, the questions they ask, what they need from a coach, and test positions to judge the coach against.

The Coach tab pairs two parts, like the Director and the alien in Alien: Isolation:
- **The Analyst** (`analystBrief`) is plain code. For every message it writes a private brief from the report, recent games and the coaching notebook: facts with numbers, plus directions (follow up on homework; keep it light after a losing run; show a board for the position being discussed). It also saves goals, struggles and available time the player mentions.
- **The Coach** is the row's character from `coaches.js`, voiced by a small open language model running in the browser (WebLLM over WebGPU): free, no key, nothing leaves the device. Phones get Llama 3.2 1B or Qwen3 1.7B; laptops with built-in graphics get Qwen3 1.7B; a graphics card of its own or Apple silicon gets Qwen3 4B (8B on request) (`coachDevice`). If a model does not fit, the next smaller one is tried. Without WebGPU, a CPU model (wllama) or the built-in coach (templates) takes over.
- **Speed and memory** (`makeGpuEngine`, `coachConvo`, `fitConvo`, `noteSpeed`): the model runs in a Web Worker, so loading it and writing never freeze the page; switching model frees the old one first. The conversation is kept word for word (system prompt = the coach + a player file written once per conversation; every message as actually sent, including the model's raw output), so the model reuses what it has already read and each reply only reads the new message. Context: 4096 tokens on laptops, 2048 on phones. When it overflows, old Analyst notes and the oldest turns are dropped in one go. The Status line shows how fast the last reply started and wrote; after a few replies it suggests a bigger or smaller model for the device. **It never stays stuck:** every wait on the model has a limit (iPhone Safari's WebGPU can wait on its queue forever without reporting an error), what you send while the coach is busy is queued and sent next, and Wake starts one load at a time. **Phones and crashes:** iPhones start on Tiny (processor) unless a graphics model has already worked on that phone, because Llama 3.2 1B crashed on its first prompt on the iPhones we know of. A model that crashes is remembered for the device (`cl_coachCrashed`) and the recommended pick skips it; on a phone where it never worked there is no restart (it would only crash again), just the built-in reply and a "Use Tiny" button.
- **Teaching by archetype**: each coach has `lesson` in `coaches.js` (`reveal`: try first or show first; `ask`: its question before the answer; `tryPrompt`; `close`: what it has you do after). How it thinks (feel or calculation), what it leads with (the king or the pieces) and its tone come from the row's poles (`lensFor` in `explain.js`). The facts are the same for every coach; the way in is not.
- **How a coach plays** (`humanMove` in `src/core3.js`): two separate questions per move. *How good* is the strength: the coach looks only as deep as a player of that rating (`HUMAN_LEVELS`: depth, how many moves it considers, and how much it lets slip), so it misses the tactics such a player misses. Calibrated by coach-vs-coach games graded like your games: about 67% accuracy at 850, 78% at 1200, 82% at 1600, 85% at 2000 (Chess.com players: roughly 65-78% at 800-1200, 72-83% at 1200-1600, 78-88% at 1600-2000, 83-92% above). *Which move of that quality* is the style, decided as on the Style tab (the layer's weights, its sharp/quiet variant): good moves come from the near-best ones, and mistakes from mistakes of about the same size, so they are in character. Measured: two different coaches pick the same move 18% of the time at 850 against 36% for the same coach twice, and 24% against 42% at 1600 (before the spread and centered prior: 30% against 44% at 850; before style chose within a quality: 40% against 44%). A coach with moods (the Wildcard) draws one per game, which shifts its weights for that game (`tilted`): sacrificial makes it about as attacking as the most attacking coaches and riskier than any, greedy one of the safest.
- **Grading by coach** (`policyFor` in `src/app.js`): each coach's `grading` in `coaches.js` becomes one rule per lesson position. *Exact*: only the coach's own move counts. *Mirror*: forgiving (any move within 5%) on ground you are still building, the coach's own move only on your strong ground; `strictIn` makes the Magician strict in sharp positions and the Technician in winning endgames. *Growth*: forgiving until an area becomes a strength; the Wildcard (`mood`) first asks whether it is a good day (its own move only) or a rough one (within 5%). *Spirit*: a sound move in the coach's style gets room (within 5%), a sound move against it is turned down. *Pressure*: strict when you are worse (within 1.5%), relaxed when you are better (within 6%). The answer shown is always the coach's own move.
- **The coach's better move is its own:** in the walkthrough, hints and the end-of-game moments, the move a coach recommends is its style's pick among the near-best moves (`layerPick`), and the coach treats it as the best move, with no "the engine prefers…". Comparing it with the engine's single top move is the Director's business. It never recommends a move that gives anything away: the pick stays inside the style's tolerance and never crosses from winning to losing. Tactics questions stay objective.
- **Style changes the coaching, not the facts** (`STYLE_Q`, `CURE`, `styleFit`, `styleTag`, `styleMarkers` in `src/explain.js`). A style's values are its layer's weights; a move's fit is those weights applied to the move's intents, and a move is "in style" in that style's top quarter (top tenth = strongly), expressing one of its three main values. What changes with the coach you have:
  - *Which moments get a lesson* (`reviewMoments`): the biggest blunders always, then mistakes that matter for your style count 40% more: an overreach (your kind of move that did not hold) or your kind of move missed (worth a lesson from a 5% loss instead of 8%).
  - *A "Your style" row on the card* for those moments, naming the value ("keeping the initiative", "stopping their idea first"…).
  - *The cure* ("The habit"): the same mistake gets a different fix per style, by the style's main value and the mistake's family. A retreat that wasted a move: "A retreat hands the initiative back…" (Magician), "A retreat is good prophylaxis only when it stops something…" (Mastermind), "Every move backwards is a move off the attack…" (Caveman).
  - *Praise and progress in your own terms*: "Played your way: N moves that were your kind of chess and held up, like …", how many went too far, and the same averaged over your last ten games. The coach knows these too.
  - *Practice*: "Practise like …" at the end of a walkthrough opens the Think like lessons of the two players behind your style, and play mode can start from their positions; after your first move the coach says what they played.
- **Questions mid-game** (play mode): what do they threaten, is my king safe, do I have a tactic (says whether and which piece; the move only if you ask), compare two moves. In chat: two moves named with a board in view get the side-by-side; "what does X mean" gets the glossary; "did I need to worry" gets the scan.
- **Verified points, not reasoning** (`src/reason.js`, `src/principles.js`, `src/minds.js`; see README "How the coaches know what they say"). Every explanation of a move comes from the reasoner: both lines played out, the decisive move and its motif proved by the line, the cause tested (the trick tried again after the better move), principle cards that fire only when they separate the two moves. `compareMoves` turns these claims into the lesson card; `compareMovesAsync` first runs the engine experiments that settle what the board alone cannot (a claim the engine has not confirmed is never voiced). The chat review of a game (`reviewMoment`), a move the player suggests (`moveIdea`), two moves compared, and the walkthrough all hand the model the same verified points.
- **The note** (`briefText`): numbered VERIFIED POINTS (written as said to the player: "you" is the player, "they" the opponent), the habit, then facts about "the player". The system prompt (`coachSystem`) is the persona, the patron's questions (`mindOf`) and five rules, about 600 tokens. Temperature 0.3 (0.5 for small talk).
- **The reply check** (`replyCheck`): every move, square, file and percentage in a reply must appear in the note, the card, the player's words or the last few messages, and "your knight on f3" must be the player's knight on that board. A reply that reads the note out fails too. One stricter retry, then the built-in coach. By default every model is in **frame mode** (`framed`, `framedChess`; `cl_coachFree` in localStorage turns it off): it writes only the opening words (any chess word there and a plain opener is used instead), and the app says the verified points, the habit and the question itself.
- **Cards** (`B.card`): chess content is never written by the model. Teaching a theme (`teachTopic`, `teachCard`: the idea, a moment from the player's own games told by the reasoner, the habit) and reviewing a mistake (the moment, the verified lesson card) are shown as a card under the reply.
- The model only talks: every fact about the player's games comes from the player file and the per-reply Analyst note. Homework it sets (`HOMEWORK:` lines) goes into the notebook.
- **Running read** (`playerRead`): confidence, tilt, fatigue and momentum (plus streak, session length, late-night games, homework follow-through, current focus), updated after every analysis (`analystTick`, called from `buildReport`) and every conversation. Shown on the Coach tab as "How [coach] reads you right now".
- **Check-ins**: when new games appear since the last conversation, the Analyst decides whether the coach opens the next conversation itself (losing or winning streaks, late-night sessions, homework results, a long absence). A dot on the Coach tab marks a waiting check-in.
- **Reply plans** (`replyPlan`): the Analyst decides the shape of each reply (e.g. acknowledge → one fix → one question when tilted); the model fills in the words.
- **What works**: each homework records the skill it targets and that skill's score; after 10 more analysed games it is judged improved / same / worse, and results are tallied by kind (review, drill, opening, mindset, practice). The coach is told which kinds have worked for this player.

## Safari and iPhone (WebKit bugs and what the app does about them)

Checked against the WebKit bug tracker in December 2026. Each line: the bug, what it does to Chess Lens, the workaround.

| WebKit bug | Effect here | What Chess Lens does |
|---|---|---|
| 311598: many small compute command buffers in flight can hang the iOS GPU queue, no error | the coach's reply never arrives; Send stuck | `gpuPlan` / `mergePasses` / `tuneGpu` in `src/coach.js`: on WebKit, consecutive compute passes are merged (64 kernels each, as WebKit recommends), no splitting into small command buffers; on iOS the prompt is read 256 tokens at a time (128 after a crash) with a wait for the GPU after each, so one command buffer is in flight. Every wait on the model also has a time limit (`untilAnswer`). |
| 279691: a failed GPU command buffer destroys the device ("device lost: destroyed") | "Object has already been disposed" mid-reply | caught as a crash: built-in reply, the model is remembered as crashed on this device (`cl_coachCrashed`), the recommended pick skips it, "Use Tiny" offered |
| 280929 (fix reverted), 300782: when memory runs out, iOS kills and reloads the page instead | a crash with no error at all | `inflight()` marker before model work; found on the next load, it is recorded in Crash details and counted against the model, unless the page was in the background (`pageDied`) |
| (iPhone Safari's small graphics memory; Llama 3.2 1B crashed on the iPhones we know of) | Small crashes on its first prompt | iPhones start on Tiny (processor) unless a graphics model already worked on that phone |
| 222097, 269777: Safari gives a page less WebAssembly memory after each reload | Tiny may fail to load | the error says so and how to free memory (close tabs, reopen Safari) |
| 197050, 273827, 277615 (recovery added in 309386): Safari loses its IndexedDB connection | analysed games silently not saved | `DB.run` in `src/app.js` reopens the database and retries once; if it still fails, a notice says so with a Reload button |
| 7-day cap on script-writable storage (Safari clears a site's data after 7 days of browsing without a visit; Home Screen web apps are exempt) | analysed games and the downloaded model disappear | `navigator.storage.persist()` after the first save; a web app manifest and Home Screen icon; a one-time tip on iPhone Safari after the first analysis (`homeTip`) |
| Safari zooms into any text box under 16px (behaviour, not a bug) | the coach's box zoomed the page on tap | all text boxes are 16px |
| 303203: WebGPU memory can grow in Safari's GPU process over a long session | not worked around: the page can't run code while Safari has it in the background, so it can't free the model there | |

## The 16 rows and their players

Rows, poles, pole scores (`ax`), exemplars and suggested openings come from Chess.com's
quiz data. Rows, not names, match the 2015 quiz: the 2015 Magician (Tal) is today's
Caveman row, and today's Magician row was the 2015 Champion (Kasparov). Each layer is
tuned on equal samples from both players:
- Chess.com blitz and rapid games for players with an account;
- classical game collections for the others.

A player who appears on two rows (Kasparov, Anand) has their games split between them.

## Common edits

- **Move a row or change its players**: edit its entry in `PERSONALITIES` (`core3.js`).
  `ax` is `[attacking, emotional, intuitive, studious]`, each −1…+1. `players` lists the
  two keys whose games tune it: a Chess.com username, or a classical label.
- **Change how an axis is measured**: edit its terms in `AXIS_SPEC` (`core2.js`).
- **Add a new piece of evidence**:
  1. Compute it for both `you` and `peers` in `aggregate`/`metrics`.
  2. Add a `z(...)` line to `ind`.
  3. Add a term to `AXIS_SPEC`.
- **Change the games/test balance**: edit the 0.6/0.4 line in `assignLayer`.
- **Re-fit the layers**:
  1. Run `node tools/scandecisions.js` for each player set. Set `GMS_JSON` to the player
     list and `CL_PGN_DIR` to the PGN folder; online files carry an `[Exemplar "username"]`
     header.
  2. Run `node tools/fitrows.js layers.json stylepack.json dec*.json`. Preparing the positions is
     slow: `ROWS=rows.json` keeps them between runs, and `SHARD=0/2` and `SHARD=1/2` build them
     on two cores (then merge the two files by `ix`). `TUNE="spread,prior,fittedLoss,center;..."`
     scores other settings held out. Then run `node tools/personacheck.js`.
  3. Merge `stylepack.json` into `pack.json`.
- **Check the axes on the masters**: run `node tools/validate.js`. It analyses each
  player's games as the app does and reports which row they land on.

The scripts in `tools/` need Node and `npm install stockfish@19.0.1`. The game files are
not in the repo.

## Sacrifice definitions (`sacrificeProfile`, mirrored in `tools/sacstudy.js`)

- **Counts as a sacrifice**: two moves later (after the opponent's reply and your next
  move) you are still 2+ points of material down, and the engine's best line did not
  lose that material anyway.
- **Sound**: within 2% win chance of the best move.
- **Playable**: 2–6% worse than the best move.
- **Speculative**: 6–15% worse.
- **Unsound**: 15% or more worse.
- **Opponent cracked**: the opponent lost 10%+ on one move within their next three moves.
