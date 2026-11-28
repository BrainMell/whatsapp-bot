'use strict';
// Scrabble rules: tiles, board, premium squares, move evaluation + scoring, end-game.
const D = require('./dict');

const N = 15, C = 7;
const DIST = { A: 9, B: 2, C: 2, D: 4, E: 12, F: 2, G: 3, H: 2, I: 9, J: 1, K: 1, L: 4, M: 2, N: 6, O: 8, P: 2, Q: 1, R: 6, S: 4, T: 6, U: 4, V: 2, W: 2, X: 1, Y: 2, Z: 1, '?': 2 };
const PTS = { A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5, L: 1, M: 3, N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10, '?': 0 };

const PREM = Array.from({ length: N }, () => Array(N).fill(''));
const put = (t, list) => { for (const [r, c] of list) PREM[r][c] = t; };
put('TW', [[0, 0], [0, 7], [0, 14], [7, 0], [7, 14], [14, 0], [14, 7], [14, 14]]);
put('DW', [[1, 1], [2, 2], [3, 3], [4, 4], [1, 13], [2, 12], [3, 11], [4, 10], [13, 1], [12, 2], [11, 3], [10, 4], [13, 13], [12, 12], [11, 11], [10, 10], [7, 7]]);
put('TL', [[1, 5], [1, 9], [5, 1], [5, 5], [5, 9], [5, 13], [9, 1], [9, 5], [9, 9], [9, 13], [13, 5], [13, 9]]);
put('DL', [[0, 3], [0, 11], [2, 6], [2, 8], [3, 0], [3, 7], [3, 14], [6, 2], [6, 6], [6, 8], [6, 12], [7, 3], [7, 11], [8, 2], [8, 6], [8, 8], [8, 12], [11, 0], [11, 7], [11, 14], [12, 6], [12, 8], [14, 3], [14, 11]]);

const newBoard = () => Array.from({ length: N }, () => Array(N).fill(null)); // cell: { ch:'A', blank:bool }
function newBag() {
  const bag = []; for (const [k, n] of Object.entries(DIST)) for (let i = 0; i < n; i++) bag.push(k);
  for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
  return bag;
}
const inb = (r, c) => r >= 0 && r < N && c >= 0 && c < N;
const rackValue = (rack) => rack.reduce((s, t) => s + (PTS[t] || 0), 0);

/** parse "h8" -> {r, c}; column letter A-O, row 1-15 */
function parseCoord(s) {
  const m = /^([a-o])(\d{1,2})$/i.exec(String(s || '').trim());
  if (!m) return null; const r = Number(m[2]) - 1; const c = m[1].toLowerCase().charCodeAt(0) - 97;
  return inb(r, c) ? { r, c } : null;
}
const coordName = (r, c) => String.fromCharCode(65 + c) + (r + 1);

/**
 * Evaluate a play. word: letters, (r,c): first letter, dir: 'a' (across) | 'd' (down), rack: array of tiles.
 * Returns { ok:false, err } or { ok:true, score, words:[{w,score}], placed:[{r,c,ch,blank}], used:[tiles], bingo }
 */
function evaluate(board, rack, wordIn, r0, c0, dir, firstMove) {
  const word = String(wordIn || '').toUpperCase();
  if (!/^[A-Z]{2,15}$/.test(word)) return { ok: false, err: 'Words are 2-15 letters, A-Z only.' };
  const dr = dir === 'd' ? 1 : 0, dc = dir === 'a' ? 1 : 0;
  const er = r0 + dr * (word.length - 1), ec = c0 + dc * (word.length - 1);
  if (!inb(r0, c0) || !inb(er, ec)) return { ok: false, err: 'That word runs off the board.' };
  const br = r0 - dr, bc = c0 - dc, ar = er + dr, ac = ec + dc;
  if ((inb(br, bc) && board[br][bc]) || (inb(ar, ac) && board[ar][ac])) return { ok: false, err: 'Your word has to include the tiles touching its start/end - type the whole word.' };

  const placed = []; let touches = false, coversCenter = false;
  for (let i = 0; i < word.length; i++) {
    const r = r0 + dr * i, c = c0 + dc * i, cell = board[r][c];
    if (cell) { if (cell.ch !== word[i]) return { ok: false, err: `${coordName(r, c)} already holds ${cell.ch}, not ${word[i]}.` }; touches = true; }
    else {
      placed.push({ r, c, ch: word[i] });
      if (r === 7 && c === 7) coversCenter = true;
      for (const [nr, nc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) if (inb(nr, nc) && board[nr][nc]) touches = true;
    }
  }
  if (!placed.length) return { ok: false, err: 'You must place at least one new tile.' };
  if (firstMove) { if (!coversCenter) return { ok: false, err: 'The first word must cover the centre star (H8).' }; }
  else if (!touches) return { ok: false, err: 'Your word has to connect to tiles already on the board.' };

  // rack: natural tiles first, blanks stand in for what is missing
  const left = rack.slice(); const used = [];
  for (const p of placed) {
    let i = left.indexOf(p.ch);
    if (i >= 0) { left.splice(i, 1); used.push(p.ch); p.blank = false; continue; }
    i = left.indexOf('?');
    if (i >= 0) { left.splice(i, 1); used.push('?'); p.blank = true; continue; }
    return { ok: false, err: `You don't have the tile ${p.ch}.` };
  }

  const tileAt = (r, c) => { const pl = placed.find((p) => p.r === r && p.c === c); if (pl) return { ch: pl.ch, blank: pl.blank, fresh: true }; const b = board[r][c]; return b ? { ch: b.ch, blank: b.blank, fresh: false } : null; };
  const scoreRun = (cells) => {
    let sum = 0, mult = 1, w = '';
    for (const { r, c } of cells) {
      const t = tileAt(r, c); w += t.ch; let v = t.blank ? 0 : PTS[t.ch];
      if (t.fresh) { const pr = PREM[r][c]; if (pr === 'DL') v *= 2; else if (pr === 'TL') v *= 3; else if (pr === 'DW') mult *= 2; else if (pr === 'TW') mult *= 3; }
      sum += v;
    }
    return { w, score: sum * mult };
  };
  const run = (r, c, ddr, ddc) => { // full contiguous run through (r,c) along (ddr,ddc)
    let sr = r, sc = c; while (inb(sr - ddr, sc - ddc) && tileAt(sr - ddr, sc - ddc)) { sr -= ddr; sc -= ddc; }
    const cells = []; let cr = sr, cc = sc; while (inb(cr, cc) && tileAt(cr, cc)) { cells.push({ r: cr, c: cc }); cr += ddr; cc += ddc; }
    return cells;
  };
  const words = []; const main = run(r0, c0, dr, dc); const mw = scoreRun(main); words.push(mw);
  for (const p of placed) { const cross = run(p.r, p.c, dc, dr); if (cross.length > 1) words.push(scoreRun(cross)); }
  const bad = words.filter((x) => !D.isWord(x.w)).map((x) => x.w);
  if (bad.length) return { ok: false, err: `Not in the dictionary: ${bad.join(', ')}`, bad };
  let score = words.reduce((s, x) => s + x.score, 0); const bingo = placed.length === C; if (bingo) score += 50;
  return { ok: true, score, words, placed, used, bingo, main: mw.w };
}

function apply(board, placed) { for (const p of placed) board[p.r][p.c] = { ch: p.ch, blank: !!p.blank }; }
const isEmptyBoard = (board) => !board[7][7];

module.exports = { N, C, DIST, PTS, PREM, newBoard, newBag, evaluate, apply, parseCoord, coordName, rackValue, isEmptyBoard, inb };
