'use strict';
// Ludo board geometry (15x15 grid, [row, col], row 0 = top). Pure data + helpers, no rendering.
// A piece's PROGRESS runs -1 (base) | 0..50 (shared 52-square ring, 0 = the owner's start square) | 51..55 (own home column) | 56 (finished).

const COLORS = ['red', 'green', 'yellow', 'blue'];

// the 52-square ring, clockwise, starting on red's start square
const TRACK = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7], [0, 8],
  [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14], [8, 14],
  [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7], [14, 6],
  [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0], [6, 0],
];

// 6 cells per colour: 5 column squares then the finish cell (inside the centre block)
const HOME_COLUMN = {
  red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]],
  green: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]],
  yellow: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]],
  blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7], [8, 7]],
};

const START = { red: 0, green: 13, yellow: 26, blue: 39 };          // ring index of each colour's start square
const YARD_ORIGIN = { red: [0, 0], green: [0, 9], yellow: [9, 9], blue: [9, 0] };   // top-left cell of each 6x6 yard
const FINISH = 56;
const LAST_RING_PROGRESS = 50;   // progress 50 = the square just before the home column

// safe squares: every start square and the star square 8 steps after it
const SAFE = new Set(COLORS.flatMap((c) => [START[c], (START[c] + 8) % 52]));
const isSafe = (ringIdx) => SAFE.has(ringIdx);

/** ring index for a piece progress (0..50), else -1 */
const ringIndex = (color, progress) => (progress >= 0 && progress <= LAST_RING_PROGRESS ? (START[color] + progress) % 52 : -1);
/** [row, col] cell for a progress >= 0 */
function cellOf(color, progress) {
  if (progress < 0) return null;
  if (progress <= LAST_RING_PROGRESS) return TRACK[ringIndex(color, progress)];
  return HOME_COLUMN[color][Math.min(5, progress - 51)];
}
/** centre of the n-th (0..3) nest circle in a colour's yard, in cell units */
function yardSlot(color, n) {
  const [r0, c0] = YARD_ORIGIN[color];
  return [r0 + (n < 2 ? 1.75 : 4.25), c0 + (n % 2 === 0 ? 1.75 : 4.25)];
}

/** self-check used by the test harness */
function validate() {
  const errs = [];
  if (TRACK.length !== 52) errs.push('track length ' + TRACK.length);
  const seen = new Set(TRACK.map((c) => c.join(',')));
  if (seen.size !== 52) errs.push('duplicate ring cells');
  for (let i = 0; i < 52; i++) {
    const a = TRACK[i], b = TRACK[(i + 1) % 52];
    const d = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    const corner = [4, 17, 30, 43].includes(i);   // the four corner steps are diagonal on a real board
    if (corner ? d !== 2 : d !== 1) errs.push(`gap ${i}->${(i + 1) % 52}`);
  }
  for (const c of COLORS) {
    const entrance = (START[c] + 50) % 52, col0 = HOME_COLUMN[c][0], ent = TRACK[entrance];
    if (Math.abs(ent[0] - col0[0]) + Math.abs(ent[1] - col0[1]) !== 1) errs.push(`${c} column not adjacent to its entrance`);
    for (let i = 0; i < 5; i++) { const a = HOME_COLUMN[c][i], b = HOME_COLUMN[c][i + 1]; if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) !== 1) errs.push(`${c} column gap ${i}`); }
  }
  return errs;
}

module.exports = { COLORS, TRACK, HOME_COLUMN, START, YARD_ORIGIN, FINISH, LAST_RING_PROGRESS, SAFE, isSafe, ringIndex, cellOf, yardSlot, validate };
