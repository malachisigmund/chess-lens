/* Chess Lens principle library: chess knowledge as executable cards.

   A principle is only useful to a coach if it can be checked on the board in front of you. Each card here has:
     src      where the principle comes from (public-domain classics quoted word for word, or marked as common
              teaching when no such source says it)
     test     a function that looks at the two moves (yours and the better one) and the lines after them, and
              fires only when the principle separates them: true after one move and not after the other, named
              by its piece and square. A card that would be equally true of both moves stays silent.
     teach    the principle in plain words, for players who go by feel (pattern) and players who calculate (line)
     keys     words a question might use, so a coach can look a card up when asked ("should I castle?")
   principleClaims(fen, mine, better) returns the cards that fire, as claims in the reasoner's format.
   Sources: J. R. Capablanca, Chess Fundamentals (1921); Edward Lasker, Chess Strategy (1915). Both are in the
   public domain (Project Gutenberg #33870 and #5614). */
(function (G) {
'use strict';
const C = G.Core;
const { VAL, NAME, load, tryMove, other, kingSq, att, lineText } = C;
const nm = t => NAME[t];
const fo = s => s.charCodeAt(0) - 97, ro = s => +s[1] - 1;
const CAPA = 'Capablanca, Chess Fundamentals (1921)', LASKER = 'Edward Lasker, Chess Strategy (1915)', COMMON = 'Common teaching';
const homeRank = c => (c === 'w' ? 0 : 7);
const dist = (a, b) => Math.max(Math.abs(fo(a) - fo(b)), Math.abs(ro(a) - ro(b)));
const centreDist = s => Math.max(Math.abs(fo(s) - 3.5), Math.abs(ro(s) - 3.5));
const onlyKP = ch => ch.board().every(row => row.every(x => !x || x.type === 'k' || x.type === 'p'));
const mobility = (ch, s) => { const p = ch.get(s); if (!p) return 0; const f = ch.fen().split(' '); f[1] = p.color; f[3] = '-'; const c2 = load(f.join(' ')); return c2 ? c2.moves({ square: s }).length : 0; };
const fileHasPawn = (ch, f) => { for (let r = 0; r < 8; r++) { const q = ch.get('abcdefgh'[f] + (r + 1)); if (q && q.type === 'p') return true; } return false; };

const CARDS = [
  { id: 'tempo', name: 'Gain time by hitting their pieces', keys: ['tempo', 'time', 'move order', 'kick', 'chase'],
    src: { title: CAPA, where: 'ch. 1, §6 General strategy of the opening', quote: 'it is advisable whenever possible to combine development and attack' },
    teach: { pattern: 'When two moves both hit a piece, play first the one that leaves it the worse square.', line: 'For each forcing pawn move, check where the attacked piece has to go, and compare the move orders.' },
    test(x) {
      if (!x.B) return null;
      // a move of yours hits a piece, and their reply moves that piece away (to where, with how many moves there)
      const chase = (S, k) => {
        const m = S[k], r = S[k + 1];
        if (!m || !r || m.who !== x.me || r.who !== x.op || r.captured || m.captured) return null;
        if (!C.reachOf(load(m.fen), m.to).includes(r.from) || r.piece === 'p' || r.piece === 'k') return null;
        return { piece: r.piece, from: r.from, to: r.to, mob: mobility(load(r.fen), r.to), by: m.san };
      };
      const c1 = chase(x.B.S, 1), c2 = chase(x.B.S, 3), a1 = chase(x.A.S, 1);
      if (!c1 || !c2) return null;
      // a square's worth for the piece: its moves there, less how far it is from the middle
      const q = c => c.mob - 2 * centreDist(c.to);
      if (a1 && q(a1) <= Math.max(q(c1), q(c2)) + 1) return null;
      const where = t => 'ah'.includes(t[0]) ? ', on the edge' : (t[1] === '1' || t[1] === '8' || (x.op === 'w' ? t[1] === '2' : t[1] === '7')) ? ', back home' : centreDist(t) <= 1 ? ', in the centre' : '';
      const sq = c => c.to + where(c.to) + ' (' + (c.mob <= 1 ? (c.mob ? 'one move' : 'no moves') : c.mob + ' moves') + ' from there)';
      return { about: 'better', say: x.B.san + ' hits the ' + nm(c1.piece) + ' on ' + c1.from + ' first, and it has to go to ' + sq(c1) + '. Then ' + c2.by + ' hits the ' + nm(c2.piece) + ' on ' + c2.from + ' as well, and it goes to ' + sq(c2) + (a1 ? '. After ' + x.A.san + ' instead, the ' + nm(a1.piece) + ' on ' + a1.from + ' goes to ' + sq(a1) : '') };
    } },
  { id: 'develop', name: 'Develop your pieces quickly', keys: ['develop', 'development', 'opening', 'piece out'],
    src: { title: CAPA, where: 'ch. 1, §6 General strategy of the opening', quote: 'The main thing is to develop the pieces quickly.' },
    teach: { pattern: 'In the opening, every move should bring a new piece into play until they are all out.', line: 'Count your undeveloped pieces before each opening move; a move that does not lower the count needs a concrete reason.' },
    test(x) {
      if (x.fullmove > 14 || !x.B) return null;
      const uA = x.FA[x.me].undeveloped.length, uB = x.FB[x.me].undeveloped.length, u0 = x.F0[x.me].undeveloped.length;
      if (!(uB < u0 && uA >= u0)) return null;
      const again = x.A.m.from && !x.F0[x.me].undeveloped.includes(x.A.m.from) && 'nbq'.includes(x.A.m.piece) && !x.A.m.captured && !att(x.ch0, x.A.m.from, x.op).length;
      const left = x.FA[x.me].undeveloped.length;
      return { about: 'better', say: x.B.san + ' brings out your ' + nm(x.B.m.piece) + ' from ' + x.B.m.from + '. ' + (again ? x.A.san + ' moves the ' + nm(x.A.m.piece) + ' a second time while ' + left + ' of your pieces are still at home' : x.A.san + ' leaves ' + left + ' of your pieces at home') };
    } },
  { id: 'knights-first', name: 'Knights before bishops', keys: ['knight', 'bishop', 'develop'],
    src: { title: CAPA, where: 'ch. 1, §6', quote: 'bring out the Knights before bringing out the Bishops' },
    teach: { pattern: 'A knight has one good square early on; a bishop can wait until you see where it belongs.', line: 'Commit the piece with fewer good squares first; keep the bishop\'s choice open.' },
    test(x) {
      if (x.fullmove > 10 || !x.B) return null;
      const home = x.me === 'w' ? ['b1', 'g1', 'c1', 'f1'] : ['b8', 'g8', 'c8', 'f8'];
      if (x.B.m.piece !== 'n' || x.A.m.piece !== 'b' || !home.includes(x.A.m.from) || !home.includes(x.B.m.from)) return null;
      return { about: 'better', say: x.B.san + ' develops a knight to its natural square; ' + x.A.san + ' commits the bishop before you know where it is best' };
    } },
  { id: 'castle', name: 'Get your king safe and your rook into play', keys: ['castle', 'castling', 'king safety', 'king'],
    src: { title: CAPA, where: 'ch. 1, §6 (on 5. O-O)', quote: 'the Rook is brought into action in the centre, a very important point' },
    teach: { pattern: 'Castle early: the king hides, and a rook comes to the middle.', line: 'If the centre can open, castle before it does; count the open lines toward your king first.' },
    test(x) {
      if (!x.B || !/^O-O/.test(x.B.san) || /^O-O/.test(x.A.san)) return null;
      const dA = x.FA[x.me].kingDanger, dB = x.FB[x.me].kingDanger;
      if (dA - dB < 4 && x.fullmove > 15) return null;
      return { about: 'better', say: x.B.san + ' gets your king out of the centre and brings a rook toward the middle; after ' + x.A.san + ' your king is still on ' + kingSq(load(x.A.after), x.me) };
    } },
  { id: 'centre', name: 'Control the centre', keys: ['centre', 'center', 'space'],
    src: { title: CAPA, where: 'ch. 6, §31', quote: 'control of the centre was an essential condition to a successful attack against the King' },
    teach: { pattern: 'Pawns and pieces on the four middle squares give your other pieces room and roads.', line: 'Count who controls d4, e4, d5 and e5 after each candidate move.' },
    test(x) {
      if (x.fullmove > 18 || !x.B) return null;
      const cA = x.FA[x.me].center, cB = x.FB[x.me].center;
      if (cB - cA < 2) return null;
      return { about: 'better', say: x.B.san + ' fights for the centre: after it your pieces and pawns cover ' + cB + ' central squares, against ' + cA + ' after ' + x.A.san };
    } },
  { id: 'open-file', name: 'Rooks on open files', keys: ['rook', 'open file', 'file'],
    src: { title: CAPA, where: 'ch. 5, §26', quote: 'not to allow White the control of the open file' },
    teach: { pattern: 'Rooks want open roads: a file with no pawns on it.', line: 'Before a rook move, check which files have no pawns; a rook there can reach the seventh rank.' },
    test(x) {
      if (!x.B || x.B.m.piece !== 'r') return null;
      const cb = load(x.B.after), f = fo(x.B.m.to);
      if (fileHasPawn(cb, f)) return null;
      const ca = load(x.A.after);
      const aOn = ca.board().some(row => row.some(q => q && q.color === x.me && q.type === 'r' && !fileHasPawn(ca, fo(q.square))));
      if (aOn) return null;
      const used = x.B.S.slice(3).some(s => s.who === x.me && s.piece === 'r' && fo(s.from) === f);
      return { about: 'better', say: x.B.san + ' puts your rook on the open ' + 'abcdefgh'[f] + '-file, where no pawn blocks it' + (used ? '; in the line the rook goes on to use it' : '') };
    } },
  { id: 'seventh', name: 'A rook on the seventh rank', keys: ['seventh', 'rook', '7th'],
    src: { title: LASKER, where: 'on the seventh rank', quote: 'Rook would take possession of the seventh rank, fettering' },
    teach: { pattern: 'A rook on their second rank eats pawns and pins the king to its corner.', line: 'Look for a way to bring a rook to the seventh; count which of their pawns it attacks there.' },
    test(x) {
      if (!x.B) return null;
      const r7 = x.EB[x.me].rooks7.filter(s => !x.EA[x.me].rooks7.includes(s));
      if (!r7.length || x.EA[x.me].rooks7.length >= x.EB[x.me].rooks7.length) return null;
      return { about: 'better', say: 'In the line after ' + x.B.san + ' your rook reaches the seventh rank on ' + r7[0] + '; after ' + x.A.san + ' it does not' };
    } },
  { id: 'behind-passed', name: 'Rooks behind passed pawns', keys: ['passed pawn', 'rook', 'behind'],
    src: { title: LASKER, where: 'rook endings', quote: 'By placing his Rook behind the passed pawn he condemns the opposing Rook to inactivity' },
    teach: { pattern: 'Put your rook behind a passed pawn, yours or theirs: it gains power as the pawn runs.', line: 'In rook endings, check the file of every passed pawn: whose rook is behind it?' },
    test(x) {
      if (!x.B || x.B.m.piece !== 'r') return null;
      const cb = load(x.B.after), f = fo(x.B.m.to), rr = ro(x.B.m.to);
      for (const c of [x.me, x.op]) {
        for (const s of x.FB[c].pawns.passed) {
          if (fo(s) !== f) continue;
          const dir = c === 'w' ? 1 : -1; // the pawn runs this way; behind is the other way
          if ((ro(s) - rr) * dir <= 0) continue;
          if (x.A.m.piece === 'r' && fo(x.A.m.to) === f) return null;
          return { about: 'better', say: x.B.san + ' puts your rook behind ' + (c === x.me ? 'your' : 'their') + ' passed pawn on ' + s + (c === x.me ? ', pushing it on from behind' : ', so it watches every step of it') };
        }
      }
      return null;
    } },
  { id: 'push-passed', name: 'Passed pawns must be pushed', keys: ['passed pawn', 'push', 'promote'],
    src: { title: CAPA, where: 'ch. 6, §31 and ch. 2, §14', quote: 'a passed Pawn increases in strength as the number of pieces on the board diminishes' },
    teach: { pattern: 'A passed pawn wants to run, more and more as pieces come off.', line: 'With a passed pawn, count each side\'s moves to its queening square before any other plan.' },
    test(x) {
      if (!x.B || x.B.m.piece !== 'p' || !x.F0[x.me].pawns.passed.includes(x.B.m.from)) return null;
      if (x.A.m.piece === 'p' && x.F0[x.me].pawns.passed.includes(x.A.m.from)) return null;
      const lostIt = C.threats(x.B.after, x.op); if (lostIt && lostIt.wins.some(w => w.m.to === x.B.m.to)) return null;
      return { about: 'better', say: x.B.san + ' pushes your passed pawn on ' + x.B.m.from + ' to ' + x.B.m.to + '; ' + x.A.san + ' leaves it where it was' };
    } },
  { id: 'king-active', name: 'In the endgame the king is a fighting piece', keys: ['king', 'endgame', 'centralise', 'centralize', 'active king'],
    src: { title: CAPA, where: 'ch. 2, §14', quote: 'Advance of the King to the centre of the board or towards the passed Pawns' },
    teach: { pattern: 'When the queens are gone, bring the king to the middle: it is a strong piece now.', line: 'In the endgame, count king moves to the key squares (the centre, the passed pawns) for both sides.' },
    test(x) {
      if (!x.F0.endgame || !x.B || x.B.m.piece !== 'k') return null;
      const t = C.threats(x.B.after, x.op); if (t && t.mates.length) return null;
      const passed = x.F0[x.op].pawns.passed.concat(x.F0[x.me].pawns.passed);
      const near = s => Math.min(centreDist(s), ...passed.map(p => dist(s, p)));
      const gainB = near(x.B.m.from) - near(x.B.m.to);
      if (gainB < 1) return null;
      if (x.A.m.piece === 'k' && near(x.A.m.from) - near(x.A.m.to) >= 1) return null;
      return { about: 'better', say: x.B.san + ' brings your king toward ' + (passed.length && passed.some(p => dist(x.B.m.to, p) < dist(x.B.m.from, p)) ? 'the passed pawns' : 'the centre') + '; ' + x.A.san + ' leaves it on ' + x.B.m.from };
    } },
  { id: 'in-front', name: 'King in front of the pawn', keys: ['king and pawn', 'pawn ending', 'promote', 'opposition'],
    src: { title: CAPA, where: 'ch. 1, §2 Pawn promotion', quote: 'the King should be in front of his Pawn, with at least one intervening square' },
    teach: { pattern: 'In king and pawn endings, lead with the king, not the pawn.', line: 'Put the king two squares in front of the pawn before you push it.' },
    test(x) {
      if (!x.B || x.B.m.piece !== 'k' || !onlyKP(x.ch0)) return null;
      const dir = x.me === 'w' ? 1 : -1;
      const front = (ksq, ch) => ch.board().some(row => row.some(q => q && q.color === x.me && q.type === 'p' && Math.abs(fo(q.square) - fo(ksq)) <= 1 && (ro(ksq) - ro(q.square)) * dir >= 2));
      const cb = load(x.B.after), ca = load(x.A.after);
      if (!front(x.B.m.to, cb) || front(kingSq(ca, x.me), ca)) return null;
      return { about: 'better', say: x.B.san + ' puts your king in front of your pawn with a square to spare, the classic winning set-up' };
    } },
  { id: 'opposition', name: 'The opposition', keys: ['opposition', 'king and pawn', 'pawn ending'],
    src: { title: CAPA, where: 'ch. 2, §13 The opposition', quote: 'the player who has moved last "has the opposition."' },
    teach: { pattern: 'In king and pawn endings, the king that faces the other with one square between, and the other side to move, wins the dance.', line: 'Count the squares between the kings: one square (or three, or five) with them to move means you have the opposition.' },
    test(x) {
      if (!x.B || x.B.m.piece !== 'k' || !onlyKP(x.ch0)) return null;
      const has = ch => { const a = kingSq(ch, x.me), b = kingSq(ch, x.op); if (!a || !b) return false; const df = Math.abs(fo(a) - fo(b)), dr = Math.abs(ro(a) - ro(b)); return (df === 0 && dr === 2) || (dr === 0 && df === 2); };
      const cb = load(x.B.after), ca = load(x.A.after);
      if (!has(cb) || has(ca)) return null;
      return { about: 'better', say: x.B.san + ' takes the opposition: the kings face each other with one square between, and they have to give way' };
    } },
  { id: 'square', name: 'The square of the pawn', keys: ['square of the pawn', 'catch', 'passed pawn', 'race'],
    src: { title: COMMON, where: 'the rule of the square', quote: null },
    teach: { pattern: 'Draw the square from their passed pawn to its queening rank: if your king can step inside it, you catch the pawn.', line: 'Count: pawn moves to queen against king moves to the queening square, remembering whose turn it is.' },
    test(x) {
      if (!x.B || x.B.m.piece !== 'k' || !onlyKP(x.ch0)) return null;
      const inSq = (ch, k) => x.FB[x.op].pawns.passed.some(p => { const qr = x.op === 'w' ? 7 : 0, n = Math.abs(qr - ro(p)); return Math.abs(fo(k) - fo(p)) <= n && Math.abs(qr - ro(k)) <= n && (x.op === 'w' ? ro(k) >= ro(p) : ro(k) <= ro(p)); });
      const cb = load(x.B.after), ca = load(x.A.after);
      if (!x.FB[x.op].pawns.passed.length || !inSq(cb, x.B.m.to) || inSq(ca, kingSq(ca, x.me))) return null;
      return { about: 'better', say: x.B.san + ' steps your king into the square of their passed pawn, so it can catch it; after ' + x.A.san + ' the pawn runs' };
    } },
  { id: 'outpost', name: 'Pieces on outposts', keys: ['outpost', 'knight', 'strong square', 'hole'],
    src: { title: CAPA, where: 'ch. 6, §31', quote: 'from where a White piece once established could not be dislodged' },
    teach: { pattern: 'A knight on a square no enemy pawn can ever attack is a thorn in their position.', line: 'Look for squares in their half that their pawns can no longer cover, and route a knight there.' },
    test(x) {
      if (!x.B || !'nb'.includes(x.B.m.piece)) return null;
      if (!x.FB[x.me].outposts.includes(x.B.m.to) || x.FA[x.me].outposts.length >= x.FB[x.me].outposts.length) return null;
      return { about: 'better', say: x.B.san + ' puts your ' + nm(x.B.m.piece) + ' on ' + x.B.m.to + ', a square none of their pawns can attack' };
    } },
  { id: 'rim', name: 'A knight on the edge has few squares', keys: ['knight', 'rim', 'edge'],
    src: { title: COMMON, where: '"a knight on the rim is dim"', quote: null },
    teach: { pattern: 'Knights on the edge reach half as many squares; keep them central.', line: 'Count the squares the knight attacks from its new square before you put it on the edge.' },
    test(x) {
      if (!x.B || x.A.m.piece !== 'n' || !'ah'.includes(x.A.m.to[0]) || 'ah'.includes(x.A.m.from[0])) return null;
      if (x.B.m.piece === 'n' && 'ah'.includes(x.B.m.to[0])) return null;
      const m = mobility(load(x.A.after), x.A.m.to);
      if (m > 3) return null;
      return { about: 'mine', say: x.A.san + ' puts your knight on the edge, on ' + x.A.m.to + ', where it has only ' + m + ' square' + (m === 1 ? '' : 's') + ' to go to' };
    } },
  { id: 'pawn-weakness', name: 'Pawn weaknesses are permanent', keys: ['isolated', 'doubled', 'backward', 'pawn structure', 'weak pawn'],
    src: { title: CAPA, where: 'ch. 6, §31 (on a backward pawn and a hole)', quote: 'Such Pawn formations invariably lead to disaster, and consequently must be avoided.' },
    teach: { pattern: 'A pawn move cannot be taken back: check whether it leaves a pawn with no neighbours.', line: 'Before a pawn move or a capture with a pawn, list your isolated, doubled and backward pawns before and after.' },
    test(x) {
      if (!x.B) return null;
      for (const k of ['isolated', 'backward', 'doubled']) {
        const nA = x.FA[x.me].pawns[k].filter(s => !x.F0[x.me].pawns[k].includes(s) && !x.FB[x.me].pawns[k].includes(s));
        if (nA.length && x.FA[x.me].pawns[k].length > x.FB[x.me].pawns[k].length) return { about: 'mine', say: x.A.san + ' leaves your pawn on ' + nA[0] + ' ' + (k === 'isolated' ? 'isolated, with no pawn beside it to protect it' : k === 'backward' ? 'backward: it cannot advance safely and no pawn can guard it' : 'doubled with another on the same file') + '; ' + x.B.san + ' does not' };
      }
      return null;
    } },
  { id: 'king-shield', name: 'Leave the pawns in front of your castled king', keys: ['king safety', 'pawn shield', 'castled king', 'weaken'],
    src: { title: LASKER, where: 'on weak points around the castled king', quote: 'This produces weak points at KB3 and KR3' },
    teach: { pattern: 'Each pawn move in front of your castled king opens a door; only push them for a reason.', line: 'Before pushing a pawn in front of your king, list the squares it stops covering and which of their pieces can reach them.' },
    test(x) {
      if (!x.B || x.A.m.piece !== 'p' || !x.F0[x.me].castled) return null;
      const k = kingSq(x.ch0, x.me); if (!k || Math.abs(fo(x.A.m.from) - fo(k)) > 1) return null;
      if (x.FA[x.me].shield >= x.F0[x.me].shield || x.FA[x.me].kingDanger - x.FB[x.me].kingDanger < 6) return null;
      return { about: 'mine', say: x.A.san + ' moves a pawn from in front of your castled king, so ' + (x.FA[x.me].openNearKing[0] || 'the squares around it') + ' ' + (x.FA[x.me].openNearKing.length ? 'is now open' : 'are weaker') + ' to their pieces' };
    } },
  { id: 'worst-piece', name: 'Improve your worst piece', keys: ['plan', 'worst piece', 'improve', 'what to do', 'quiet'],
    src: { title: COMMON, where: 'positional play', quote: null },
    teach: { pattern: 'When nothing is happening, find the piece doing least and give it a better square.', line: 'In quiet positions, rank your pieces by the squares they control; move the lowest one.' },
    test(x) {
      if (!x.B || x.F0.endgame && x.B.m.piece === 'k') return null;
      const worst = x.F0[x.me].lowMob.filter(q => q.type !== 'p' && q.type !== 'k').sort((a, b) => a.mv - b.mv)[0];
      if (!worst || x.B.m.from !== worst.s || x.A.m.from === worst.s) return null;
      const now = mobility(load(x.B.after), x.B.m.to);
      if (now - worst.mv < 3) return null;
      return { about: 'better', say: 'Your ' + nm(worst.type) + ' on ' + worst.s + ' had ' + (worst.mv ? 'only ' + worst.mv + ' move' + (worst.mv === 1 ? '' : 's') : 'no moves') + '. ' + x.B.san + ' brings it to ' + x.B.m.to + ', where it has ' + now };
    } },
  { id: 'trade-ahead', name: 'When ahead, trade pieces', keys: ['trade', 'exchange', 'ahead', 'simplify', 'winning'],
    src: { title: COMMON, where: 'technique', quote: null },
    teach: { pattern: 'A material lead counts for more with fewer pieces left: trade pieces, keep pawns.', line: 'When ahead, look for even trades of pieces; avoid trading pawns.' },
    test(x) {
      if (!x.B || x.F0[x.me].material - x.F0[x.op].material < 2 || !x.B.m.captured || x.B.m.captured === 'p') return null;
      if (VAL[x.B.m.captured] < VAL[x.B.m.piece] || x.A.m.captured) return null;
      return { about: 'better', say: 'You are ahead, and ' + x.B.san + ' trades a ' + nm(x.B.m.captured) + ': every trade makes your extra material count for more' };
    } },
  { id: 'initiative', name: 'Keep the initiative', keys: ['initiative', 'tempo', 'forcing', 'attack', 'pressure'],
    src: { title: CAPA, where: 'ch. 4, §20 The initiative', quote: 'this advantage must be kept as long as possible, and should only be given up if some other advantage, material or positional, is obtained in its place' },
    teach: { pattern: 'A move that makes them answer is worth more than a move that lets them choose.', line: 'Prefer candidates that create a threat they must meet; then check what they do with a free move after the quiet one.' },
    test(x) {
      if (!x.B || !x.u) return null;
      const thB = x.u.claims.find(c => c.kind === 'threat' && c.about === 'better');
      const thA = x.u.claims.find(c => c.kind === 'threat' && c.about === 'mine');
      if (!thB || thA) return null;
      const r = x.A.S[2];
      if (r && r.captured && r.to === x.A.m.to) return null; // taking back is not a free move
      return { about: 'better', say: x.B.san + ' keeps the initiative: it makes a threat they have to answer. After ' + x.A.san + ' they get a free move' + (r ? ' and use it for ' + r.san : '') };
    } }
];
const BY = Object.fromEntries(CARDS.map(c => [c.id, c]));

// the board facts every card reads, built once per comparison
function context(fen, mine, better, u) {
  const ch0 = load(fen); if (!ch0) return null;
  const me = ch0.turn(), op = other(me);
  const mk = x => {
    if (!x || !x.uci) return null;
    const c = load(fen), m = tryMove(c, x.uci); if (!m) return null;
    const S = C.walkLine(fen, [x.uci].concat(x.pv || []), me, 12);
    return { uci: x.uci, san: m.san, m, after: c.fen(), S, end: S[S.length - 1].fen };
  };
  const A = mk(mine), B = mk(better); if (!A) return null;
  const F0 = C.features(fen), FA = C.features(A.after), FB = B ? C.features(B.after) : null;
  return { fen, ch0, me, op, A, B, u, F0, FA, FB, EA: C.features(A.end), EB: B ? C.features(B.end) : null, fullmove: +fen.split(' ')[5] || 1 };
}
function principleClaims(fen, mine, better, u, opts) {
  const x = context(fen, mine, better, u); if (!x || !x.B) return [];
  const out = [];
  for (const card of CARDS) {
    let r = null; try { r = card.test(x); } catch (e) { r = null; }
    if (!r) continue;
    out.push({ kind: 'principle', card: card.id, about: r.about, say: r.say, principle: card.name, src: card.src, teach: card.teach, habit: 'principle' });
    if (out.length >= ((opts && opts.max) || 2)) break;
  }
  return out;
}
// look a principle up by the words of a question ("should I castle?", "what does a passed pawn want?")
function findPrinciples(text, n) {
  const t = (text || '').toLowerCase();
  return CARDS.map(c => ({ c, s: c.keys.filter(k => t.includes(k)).length })).filter(x => x.s).sort((a, b) => b.s - a.s).slice(0, n || 2).map(x => x.c);
}
function sourceLine(card) { return card.src.quote ? '"' + card.src.quote + '" (' + card.src.title + ', ' + card.src.where + ')' : card.src.title + ': ' + card.src.where; }

Object.assign(C, { PRINCIPLES: CARDS, PRINCIPLE: BY, principleClaims, findPrinciples, principleContext: context, sourceLine });
})(typeof window !== 'undefined' ? window : globalThis);
