# Chess Lens

A personal Chess.com game-analysis app that runs entirely in the browser.

- Enter a Chess.com username and a minimum rating; the app fetches your public games and analyses them with Stockfish 19 (lite, WebAssembly) on your device.
- Compares you with your opponents in the same games (players of your rating), shows strengths and weaknesses, a playing-style profile, Chess.com puzzle themes to drill, and lessons from master games.
- Explains *why* you make mistakes: behavioural patterns (time trouble, recapture autopilot, tilt, ignoring the opponent's threat, late-night games and more), each checked against your peers.
- Analysis is plain Stockfish. Afterwards the app assigns you a style layer (one per Chess.com personality, 16 in all, each with an exemplar master and, where a game collection exists, tuned on that master's real choices among near-equal moves) and explains why. The layer adds a second opinion in lessons and game review; your moves are always graded against the objective best move.
- A chess personality test: pick moves in grandmaster positions with several equally good options; each choice is broken down into what it aims for, allows, prevents and concedes, and the answers map to a personality and one of nine playing styles (defined as in the Chess.com forum thread "Chess styles in depth").

Stockfish is free software (GPLv3) by the Stockfish developers; the browser build is by Nathan Rugg (stockfish.js). The engine files are in `engine/` (see engine/README.txt and engine/COPYING.txt); if they can't load, the app falls back to jsDelivr's copy (checked against the official SHA-256) and then to the pure-JavaScript build. Piece images: cburnett set (GPLv2+). Master games: public PGN collections.

## Editing

The source is in `src/`; `python3 build.py` rebuilds `index.html` from it (don't edit `index.html` directly). How the nine styles and the personality layer are worked out, and where to change them: [HOW-STYLE-WORKS.md](HOW-STYLE-WORKS.md). What a player needs from the coaches, and how to test them: [COACH-BRIEF.md](COACH-BRIEF.md). Scripts that built the master-game data are in `tools/`.
