# Chess Lens

A personal Chess.com game-analysis app that runs entirely in the browser.

- Enter a Chess.com username and a minimum rating; the app fetches your public games and analyses them with Stockfish 19 (lite, WebAssembly) on your device.
- Compares you with your opponents in the same games (players of your rating), shows strengths and weaknesses, a playing-style profile, Chess.com puzzle themes to drill, and lessons from master games.
- Explains *why* you make mistakes: behavioural patterns (time trouble, recapture autopilot, tilt, ignoring the opponent's threat, late-night games and more), each checked against your peers.
- Swappable style layers, one per Chess.com personality (16), each modelled on a master and, where a game collection exists, tuned on that master's real choices among near-equal moves. Layers only choose between moves the engine rates as nearly equal; your moves are always graded against the objective best move.
- A chess personality test: pick moves in grandmaster positions with several equally good options; each choice is broken down into what it aims for, allows, prevents and concedes, and the answers map to a personality and one of nine playing styles (defined as in the Chess.com forum thread "Chess styles in depth").

Stockfish is free software (GPLv3) by the Stockfish developers; the browser build is by Nathan Rugg (stockfish.js) and is loaded from jsDelivr and checked against the official file's SHA-256. Piece images: cburnett set (GPLv2+). Master games: public PGN collections.
