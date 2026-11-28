'use strict';
// Bot move generator: DFS over rows/columns with dictionary prefix pruning, candidates scored by rules.evaluate.
const D = require('./dict');
const R = require('./rules');
const { N } = R;

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function movesFor(board, rack, firstMove, budgetMs = 2500) {
  const t0 = Date.now();
  const found = new Map(); // key -> move
  const touch = Array.from({ length: N }, () => Array(N).fill(false));
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    if (board[r][c]) { touch[r][c] = true; continue; }
    for (const [nr, nc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) if (R.inb(nr, nc) && board[nr][nc]) touch[r][c] = true;
  }
  if (firstMove) touch[7][7] = true;
  const counts = {}; for (const t of rack) counts[t] = (counts[t] || 0) + 1;
  const total = rack.length;

  // cross-check: would a tile `ch` at (r,c) form valid perpendicular words? (dir = line direction being built)
  const memo = new Map();
  const crossOk = (r, c, ch, dir) => {
    const dr = dir === 'a' ? 1 : 0, dc = dir === 'a' ? 0 : 1; // perpendicular step
    const key = r * 1000 + c * 10 + (dir === 'a' ? 1 : 0) + ch; if (memo.has(key)) return memo.get(key);
    let pre = '', post = '';
    let rr = r - dr, cc = c - dc; while (R.inb(rr, cc) && board[rr][cc]) { pre = board[rr][cc].ch + pre; rr -= dr; cc -= dc; }
    rr = r + dr; cc = c + dc; while (R.inb(rr, cc) && board[rr][cc]) { post += board[rr][cc].ch; rr += dr; cc += dc; }
    const ok = !pre && !post ? true : D.isWord(pre + ch + post);
    memo.set(key, ok); return ok;
  };

  const line = (dir, idx) => (k) => (dir === 'a' ? [idx, k] : [k, idx]);
  for (const dir of ['a', 'd']) {
    for (let idx = 0; idx < N; idx++) {
      if (Date.now() - t0 > budgetMs) return [...found.values()];
      const at = line(dir, idx);
      const cellAt = (k) => { const [r, c] = at(k); return board[r][c]; };
      const touchAt = (k) => { const [r, c] = at(k); return touch[r][c]; };
      const nextTouch = new Array(N + 1).fill(99); for (let k = N - 1; k >= 0; k--) nextTouch[k] = touchAt(k) ? k : nextTouch[k + 1];
      for (let start = 0; start < N; start++) {
        if (start > 0 && cellAt(start - 1)) continue;          // word must begin where the run begins
        if (nextTouch[start] === 99) continue;
        const dfs = (k, prefix, used, touched) => {
          if (Date.now() - t0 > budgetMs) return;
          if (k >= N || !cellAt(k)) { // may end here (before consuming another empty cell)
            if (prefix.length >= 2 && used > 0 && touched && (k >= N || true) && D.isWord(prefix)) {
              // the cell after must be empty (it is, by loop condition) — record
              const [r0, c0] = at(start); const key = `${prefix}|${r0}|${c0}|${dir}`;
              if (!found.has(key)) { const ev = R.evaluate(board, rack, prefix, r0, c0, dir, firstMove); if (ev.ok) found.set(key, { word: prefix, r: r0, c: c0, dir, ...ev }); }
            }
          }
          if (k >= N) return;
          const cell = cellAt(k);
          if (cell) { const p = prefix + cell.ch; if (D.hasPrefix(p)) dfs(k + 1, p, used, true); return; }
          if (used >= total) return;
          if (!touched && nextTouch[k] - k > total - used) return;
          const [r, c] = at(k);
          for (const L of LETTERS) {
            if (!(counts[L] > 0) && !(counts['?'] > 0)) continue;
            const p = prefix + L; if (!D.hasPrefix(p)) continue;
            if (!crossOk(r, c, L, dir)) continue;
            const useNat = counts[L] > 0; const key = useNat ? L : '?';
            counts[key]--; dfs(k + 1, p, used + 1, touched || touch[r][c]); counts[key]++;
            if (useNat && counts['?'] > 0) { counts['?']--; dfs(k + 1, p, used + 1, touched || touch[r][c]); counts['?']++; }
          }
        };
        dfs(start, '', 0, false);
      }
    }
  }
  return [...found.values()];
}

/** pick a move by skill */
function choose(moves, level) {
  if (!moves.length) return null;
  const s = moves.slice().sort((a, b) => b.score - a.score);
  if (level === 'hard') return s[0];
  if (level === 'easy') { const lo = Math.floor(s.length * 0.35), hi = Math.max(lo + 1, Math.floor(s.length * 0.8)); return s[lo + Math.floor(Math.random() * (hi - lo))]; }
  const top = s.slice(0, Math.min(6, s.length)); return top[Math.floor(Math.random() * top.length)];
}
module.exports = { movesFor, choose };
