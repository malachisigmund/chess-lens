# Chess Lens

A personal Chess.com game-analysis app that runs entirely in the browser.

- Enter a Chess.com username and a minimum rating; the app fetches your public games and analyses them with Stockfish 19 (lite, WebAssembly) on your device.
- Compares you with your opponents in the same games (players of your rating), shows strengths and weaknesses, a playing-style profile, Chess.com puzzle themes to drill, and lessons from master games.
- Explains *why* you make mistakes: behavioural patterns (time trouble, recapture autopilot, tilt, ignoring the opponent's threat, late-night games and more), each checked against your peers.
- Analysis is plain Stockfish. Afterwards the app assigns you a style layer (one per Chess.com personality, 16 in all, each with an exemplar master and, where a game collection exists, tuned on that master's real choices among near-equal moves) and explains why. The layer adds a second opinion in lessons and game review; your moves are always graded against the objective best move.
- A chess personality test: pick moves in grandmaster positions with several equally good options; each choice is broken down into what it aims for, allows, prevents and concedes, and the answers map to a personality and one of nine playing styles (defined as in the Chess.com forum thread "Chess styles in depth").

Stockfish is free software (GPLv3) by the Stockfish developers; the browser build is by Nathan Rugg (stockfish.js). The engine files are in `engine/` (see engine/README.txt and engine/COPYING.txt); if they can't load, the app falls back to jsDelivr's copy (checked against the official SHA-256) and then to the pure-JavaScript build. Piece images: cburnett set (GPLv2+). Master games: public PGN collections.

## How the coaches know what they say

A coach never reasons about chess itself. Every chess point it makes is worked out first, by code, and checked:

- **The reasoner** (`src/reason.js`) plays both lines out with the exchanges resolved, finds the move that wins material or mates, and names the motif only when the line proves it (fork, pin, skewer, discovered attack, trapped piece, removed defender, decoy, deflection, mate patterns). Then it tests the cause: the same trick is tried again after the better move, a defender is only "removed" if the piece was safe before your move and lost after it, a threat only counts if the line answers it or carries it out. What it cannot show, it does not say: a positional gap with no verified reason is reported as exactly that, with the engine's plan.
- **Principle cards** (`src/principles.js`): 20 principles as code, each with its source (quoted from Capablanca's *Chess Fundamentals*, 1921, and Edward Lasker's *Chess Strategy*, 1915, both public domain; or marked as common teaching), a test that fires only when the principle separates the two moves, and two ways to teach it.
- **Patron minds** (`src/minds.js`, built by `tools/mindsig.js` and `tools/minds.js`): the questions each coach asks first, taken from its style layer's fitted weights, with the evidence and real examples from its two players' decisions. The coach leads with the verified points that answer its own questions.
- **The narrator** (`src/coach.js`): the language model gets a short persona card and a numbered list of verified points, and may only put them in its own words. A reply check rejects any move, square, file, percentage or "your knight on f3" that is not in what it was given, or a reply that reads the note out; the model gets one stricter retry, then the built-in coach answers. Measured with the same weights as the app's models (0.5B to 4B), every model turned some verified points into wrong ones when it paraphrased them, in plain words no check can see, so by default the model writes only the coach's opening words and the app says the points itself (frame mode).

Measured on 60 real mistakes from strong players' games (explanations judged against the engine lines): specific and correct went from 25% to 42%, wrong or misleading from 15% to 2%, and no explanation at all from 18% to none (about a quarter are still only a minor difference or the engine's plan, said as such). On Lichess puzzles, when the reasoner names a discovered attack, double check, skewer, trapped piece or mate, Lichess's own tags agree 78% to 100% of the time. Regression checks: `node tools/reasoncheck.js`.

## Editing

The source is in `src/`; `python3 build.py` rebuilds `index.html` from it (don't edit `index.html` directly). How the nine styles and the personality layer are worked out, and where to change them: [HOW-STYLE-WORKS.md](HOW-STYLE-WORKS.md). What a player needs from the coaches, and how to test them: [COACH-BRIEF.md](COACH-BRIEF.md). Scripts that built the master-game data are in `tools/`.
