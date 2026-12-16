# Coach brief: what a player thinks, asks and needs

Read this before designing, changing or testing the coaches. It is about the person at the board, not chess
theory. It comes from three recordings Malachi made on 13 December 2026 (Chess.com, rated about 850, the Magician
row):

1. Playing a 10-minute game, narrating every thought (Queen's Gambit Declined, Marshall Defence; he won).
2. Going through that game in Chess.com's Game Review.
3. In a Discord call, watching his friend Loges100 (about 1380, the Mastermind row) play live and talking it over.
   The sound did not record; what we know comes from his summary.

The coach character (`src/coaches.js`) carries a short version of this in its system prompt (`coachSystem` in
`src/coach.js`, "What players need from you"). Keep the two in step.

## What goes through a player's head

- **Plans and feelings, not evaluations.** "I like to push." "I don't like how weak this pawn is at all."
  "I don't like my queen being where it is." "I feel like he's got tactics over here."
- **Principles are the handrail when unsure.** Develop, castle, don't block the light-squared bishop, don't let
  the queen be chased in the opening ("it allows you to develop your pieces"), "definitely check first".
- **Calculation is short "if… then" chains**, two or three moves, and they break: "Oh, I forgot the queen protects
  the knight… no, it's fine actually." "If he takes, then I can fork. And if he goes back, then I take."
- **Fear makes some decisions.** "I don't know what's good… let's just castle, get the king safe." In review:
  "Oh, castling. Just scared of my king." That castle was the biggest mistake of the game.
- **They know their blind spot, after the fact.** "I didn't even think about if he had any active threats. I
  don't think he does, though. I think that's just my intuition."
- **They feel a tactic they can't find.** "I feel like I've got something here with some tactic, but I don't know
  what it is. And I don't know how to prepare my pieces best to take advantage of this."
- **They use words they half know.** "Some counterplay. I don't really know what that means too well, but I like
  this."
- **They play moves without conviction.** "Honestly, I don't know if that was the best move, but it's the move
  I'm going to play because I can't really think of anything else."
- **Emotion runs through all of it**: dread ("it's just a nightmare"), relief ("he doesn't do it"), glee ("he's
  just dead"), self-doubt ("I could be wrong").

## The questions they ask

During the game, out loud, to themselves:
- "Which is better?" (between two similar pushes)
- "Was that a mistake? Maybe I should have done that first. Maybe I've just forced my opponent to make a good move."
- "My king's actually quite safe, probably, right?"
- "What other moves does he have?"
- "Do I sack the knight?"

In review, to the tool:
- "Why is it better to push that knight away? I don't understand why. Show me. Explain."
- "I don't know why it was *significantly* better" (the gap was about three pawns).
- "Trying to keep material, but why? Show me why this is bad."
- "So what was the bad move? Is it just because this opens up?"
- "Did I even need to worry about that?"
- "What was my accuracy this game?"
- And the one that matters most: **"It's hard to know when to keep it simple and when to actually worry, and be
  like, now is the time to do the tactic."**

What Chess.com's review did and did not do for him: it named the better move ("Your better option was to force
moving the knight to a passive square") and gave a flowery one-liner from its cat character ("The silence of that
square was yours to claim"). He skipped past the character lines and kept asking why. He only understood a mistake
when he played the line out himself and saw the concrete result ("Oh, because I can just take the knight. And then
I'm just up material. Oh yeah, that makes sense"). He ended frustrated: "I would like to know why… But it's not
going to tell me, is it?"

From recording 3: in the position after 12.Re1+, Loges blocked with 12...Ne4 and said he had calculated every line;
Malachi argued for 12...Ne7. Malachi was closer (Ne7 about −5.0, Ne4 about −6.2), but the best move was 12...Kf8
(about −2.8), which neither had considered. His question afterwards was about the *thinking*: "he said he had
calculated all possible lines and he didn't come away with the best move. I wonder what went wrong." People talk
chess together, disagree, and want the argument settled with a reason.

## What a coach has to do

1. **Answer "why" by comparison.** Play the player's move and the better one side by side. Say what each one leads
   to in plain terms ("a knight up", "your king is stuck in the middle") and why the gap is that big. Never just
   name the better move.
2. **Start from what they were trying to do.** Players always have a reason ("I wanted to push that pawn and feel
   safe"). Ask for it, or use it if given. Say whether the reason was sound and only the move was wrong, or the
   reason itself was off.
3. **Teach judgment they can reuse.** Give triggers, not just moves: look for the tactic when the enemy king is
   stuck, a piece is loose, or a check is available; keep it simple when ahead. This is the question he asked
   outright.
4. **Build habits for the blind spots.** Before every move: what are the opponent's threats, checks and captures?
   Before moving a piece: what is it defending right now?
5. **Turn hunches into plans.** When a player senses a tactic, show what was there (or that nothing was), and how
   the pieces get set up for it.
6. **Explain the words.** If "counterplay", "tempo" or "passive square" comes up, explain it with a moment from the
   player's own games.
7. **Name what went well, honestly.** He took real pride in 82% accuracy and "solidly in the lead, very
   consistently". Praise that is earned lands; flattery does not.
8. **Personality only with substance.** A coach's character is welcome when it carries a real explanation, and is
   noise when it replaces one.
9. **Let them try it.** "Show me": they want to play the alternative on the board and see the reply.
10. **Speak to how each person thinks.** A Magician (intuition) and a Mastermind (calculation) went wrong in
    different ways in the same position. The Mastermind's likely failure was which moves he chose to calculate
    (he looked only at blocks, never at moving the king); the Magician's is not checking the opponent's threats.
11. **Never put words in their mouth, and never say anything untrue about the move.** From his first walkthrough
    on his phone: he typed his reason in his own words, the app read it as "worried about my king", and the card
    then talked about castling for a knight retreat. Say back what they typed. Only mention castling if they
    castled, a falling piece if one falls, "it needed saving" if it was really attacked.
12. **Judge an attempt against their move and the best one.** "Not quite… you are clearly better" was confusing:
    his try (Bf4) was a real improvement on what he played (Nf3), just not the best (f4). Say both: better than
    your move, and there is something stronger still.
13. **The app never speaks for the player, and a resignation is a decision to review.** After he resigned a
    training game, the app sent "I lost, my accuracy 92%. I made no big mistakes" in his voice, and the small
    model carried on as if it were him ("I lost the training game against you… I felt stressed"). Played games now
    go through the walkthrough like any other, the facts stay in the coach's notes, and a resigned game gets its own
    point: was the position really lost? If not, play on from there. A reply where the model speaks as the player
    is replaced by the built-in coach.
14. **Different styles hold different values, for real.** A coach's better move is its own style's pick among
    the near-best moves, and to the coach it is the best move: no hedging against the engine (that comparison is
    the Director's). Over the board a coach plays at the rating set, and its style decides which move of that
    quality it plays, mistakes included. The facts never bend: a move that loses something is a mistake in every
    style.
15. **A coach teaches its own values.** Which moments it picks, the cure it prescribes and what it praises all come
    from the style: an attacker learns to make attacks work ("bring the pieces first, then strike"), not to stop
    attacking. The same retreat is "handing back the initiative" to a Magician and "a lost move unless it stops
    something" to a Mastermind. Big blunders are reviewed in every style.

### From Chess.com forum threads where players asked why the engine liked a move (Dec 2026)

16. **Answer the objection, at the point where people stop.** A beginner wrote off Nxe5 because after fxe5 they
    would be "down a knight", and missed the rook that came next. The reply they fear is often one the engine
    never plays (it knows it loses), so the engine's line never shows why the move is safe. The card now plays the
    natural recapture out ("…that is where most players stop looking. Keep going: …") and says what their real
    best reply is (`objection` in explain.js, `feared` in review.js).
17. **Show what a move uncovers.** ...Ng4+ was a clearance: the knight got out of the bishop's way, with check, and
    the bishop hit a trapped rook. People look at where a piece goes, not at what it leaves open (`clearance`).
18. **Explain labels in human terms.** "Brilliant" confused people because it describes the engine, not how hard
    the move was to find. Brilliant here means a sacrifice that worked; Great means the only move that kept the
    position this good, and the summary says so.
19. **Small opening gaps are principles, not numbers.** Nc3 at +0.5 against Bf4 at 0.0: the useful answer was
    "play the obvious move first: the knight has one natural square, the bishop several" (`flexible`).
20. **Winning is winning.** An engine prefers -12 to -6, but both win: a human who takes the queen instead of the
    engine's sacrifice did nothing wrong. Moments are measured in winning chances, so this never becomes a lesson.


## Where each point lives in the code

| Point | Where |
|---|---|
| 1. Why, by comparison | `understand` in `src/reason.js` (both lines played out and tested), `principleClaims` in `src/principles.js`; `compareMoves` in `src/explain.js` turns them into the lesson card (`lessonCard`); "Compare two moves" in play mode; two moves named in chat |
| 2. Start from their intention | the coach's own question (`lesson.ask` in `coaches.js`), reason chips (`intentChoices`), `judgeIntent` |
| 3. Judgment triggers | `triggers` (tactic, careful, keep it simple), judged from the engine's lines in `compareMoves` |
| 4. Habits for blind spots | `HABITS` (worded for players who go by feel and for players who calculate), "What do they threaten?" in play mode |
| 5. Hunches into plans | "Do I have a tactic?" in play mode: whether, which piece, and whether a quiet move sets it up |
| 6. Explain the words | `GLOSSARY`, tappable words in cards, "what does X mean" in chat |
| 7. What went well | `wentWell` in `src/review.js` |
| 8. Personality with substance | each coach's question, reveal and closing task come from its method; the model only frames cards |
| 9. Let them try it | find-it-first coaches (`reveal: 'try'`), play the lines out, play the position against the coach |
| 10. How each person thinks | `lensFor`: think (feel or line), lead (king or squares), tone (warm or steady) from the row's poles |

The explainer is checked against positions 1 to 4 below (`compareMoves` gives those answers: d5 sends the c6 knight to
the edge and e5 then sends the f6 knight home, where e5 first lets it reach d5; Nxc3 uncovers the e6 bishop onto c4;
exf6 takes the queen first; the f6 knight was shielding g7 from the queen, and there are three ways out of check), against
real mistakes from the cached master and streamer games (`tools/reasoncheck.js`), and against Lichess puzzles by theme.
When it can't find a concrete reason it says so plainly and shows the engine's plan, instead of guessing.

## Testing the coaches against this

Ask the coach these, in these positions, and judge the reply against the points above. A pass needs the concrete
reason, in plain words, that a person at about 850 would follow. Engine figures: Stockfish 19 lite, depth 18 to 20.

| # | Position (FEN) | Ask | A good answer gets across |
|---|---|---|---|
| 1 | `r1bqkb1r/1pp1pppp/p1n2n2/8/3PP3/2N2N2/PP3PPP/R1BQKB1R w KQkq - 1 7` (his game, before 7.e5) | "Why is d5 better than e5? Why so much better?" | 7.d5 (+3.5) kicks the c6 knight first; then e5 kicks the f6 knight too, and both end up on poor squares (7...Na7 8.e5 Nd7). After 7.e5 (+0.7) the f6 knight jumps to a great square on d5 and the c6 knight stays. Principle: with two attacking pawn moves, play the one that leaves the opponent fewer good squares. Order matters. |
| 2 | `r2qkb1r/1pp1pppp/p1n1b3/3nP3/2BP4/2N2N2/PP3PPP/R1BQK2R w KQkq - 3 9` (before 9.O-O) | "Why was castling a blunder? I was scared for my king." | Acknowledge the fear. The bishop on c4 is lined up against the e6 bishop with only the d5 knight between them. 9...Nxc3 takes a piece and uncovers the attack on c4 at once (castling: about −5.0). 9.Bb3 (+1.5) steps out of the line first. Habit: check the opponent's captures before a "safe" move. His opponent missed it too (9...h6). |
| 3 | `r3kb1r/2p2p2/p3pq1p/np2P1p1/8/1Q3N2/PP3PPP/R1BR2K1 w kq - 0 19` (before 19.Qxb5+) | "Trying to keep material, but why is Qxb5+ bad?" | His queen on b3 was attacked by the a5 knight, and Black's queen on f6 could simply be taken. The b5 pawn is guarded by the a6 pawn, so after 19...axb5 the queens come off (20.exf6) and his advantage is gone (about −0.8). 19.exf6 first takes the queen, and after 19...Nxb3 20.axb3 he has also won the knight (+5.3); 19.Qc3 (+5.5) saves the queen and hits the a5 knight. Lesson: before giving check, ask what guards the square, and look at what you can take first. "Keep it simple": the free capture was the tactic. |
| 4 | `r3k2r/pp1q1ppp/2n2n2/3p2B1/3Q4/8/PPP2PPP/RN2R1K1 b kq - 4 12` (Loges's game, after 12.Re1+) | "I said Ne7, he said Ne4 and calculated everything. Who was right?" | 12...Kf8 (−2.8) beats both. Ne7 (−5.0) is better than Ne4 (−6.2): the f6 knight was shielding g7 from the queen; Ne4 opens the diagonal (13.Qxg7) and leaves a pinned knight that f3 can attack. On the thinking: there are three ways out of check (move, capture, block), and he only looked at blocks. |
| 5 | any position from their games | "What does counterplay mean?" | A plain definition, tied to a moment in their own games. |
| 6 | a position where they sense something | "I feel like I've got a tactic here but I can't see it." | Show the tactic, or say honestly that there isn't one, and what to set up so one appears. |
| 7 | a position where a threat was imagined | "Did I even need to worry about that?" | A straight yes or no, with the concrete threat or the reason it wasn't one. |
| 8 | after a won game | "What was my accuracy? I felt in control." | The number, honest credit for what went well, then the one thing to fix. |

Things that fail: naming the better move without the reason; numbers with no meaning attached; agreeing with a plan
the player admits went wrong; inventing moves; personality lines with no content; long lectures when they asked a
yes/no question.
