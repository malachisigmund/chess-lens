# Chess Lens

A personal Chess.com game-analysis app that runs entirely in the browser.

- Enter a Chess.com username and a minimum rating; the app fetches your public games and analyses them with Stockfish 19 (lite, WebAssembly) on your device.
- Compares you with your opponents in the same games (players of your rating), shows strengths and weaknesses, a playing-style profile, Chess.com puzzle themes to drill, and lessons from master games.
- Style layers pick between near-equal engine moves in the spirit of different players; your moves are always graded against the objective best move.

Stockfish is free software (GPLv3) by the Stockfish developers; the browser build is by Nathan Rugg (stockfish.js) and is loaded from jsDelivr and checked against the official file's SHA-256. Piece images: cburnett set (GPLv2+). Master games: public PGN collections.
