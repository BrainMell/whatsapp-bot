'use strict';
// Ludo board geometry (15x15 grid). Pure data - no rendering, no game state.
//
// Piece progress model (shared by the rules engine, renderer and animations):
//   -1        in the yard (base)
//   0..50     on the shared 52-square ring; ring index = (START[color] + progress) % 52
//   51..55    on the colour's private home column (5 squares)
//   56        FINISH (centre)
const COLORS = ['red', 'green', 'yellow', 'blue'];
const FINISH = 56, LAST_RING = 50, HOME_FIRST = 51;

// top-left cell of each 6x6 yard
const YARD_ORIGIN = { red: [0, 0], green: [0, 9], yellow: [9, 9], blue: [9, 0] };

// the 52 ring squares, clockwise from red's start square. Corners of the cross are diagonal steps.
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
const START = { red: 0, green: 13, yellow: 26, blue: 39 };
// 6 cells per colour: 5 coloured squares + the one touching the centre (used as the FINISH anchor)
const HOME_COLUMN = {
  red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]],
  green: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]],
  yellow: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]],
  blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7], [8, 7]],
};
// the four start squares + the four star squares eight steps after each start
const SAFE = new Set([0, 13, 26, 39, 8, 21, 34, 47]);
const isSafe = (ring) => SAFE.has(ring);

/** yard slot n (0-3): returns [r, c] such that the slot centre is cell-coords (r-0.5, c-0.5) */
function yardSlot(color, n) {
  const [r0, c0] = YARD_ORIGIN[color];
  return [r0 + (n < 2 ? 2 : 4), c0 + (n % 2 ? 4 : 2)];
}
/** ring index of a piece on the shared ring (progress 0..50), else -1 */
function ringIndex(color, progress) {
  return progress >= 0 && progress <= LAST_RING ? (START[color] + progress) % 52 : -1;
}
/** [row, col] cell for a piece at `progress` (yard pieces use yardSlot instead) */
function cellOf(color, progress) {
  if (progress >= 0 && progress <= LAST_RING) return TRACK[(START[color] + progress) % 52];
  if (progress >= HOME_FIRST && progress <= FINISH) return HOME_COLUMN[color][progress - HOME_FIRST];
  return null;
}
/** seat colours so two players face each other */
function seating(n) { return n === 2 ? ['red', 'yellow'] : COLORS.slice(0, n); }

/** self-check used by the tests: ring is a closed loop of adjacent squares, columns line up with the ring */
function validate() {
  const errs = [];
  if (TRACK.length !== 52) errs.push('track length ' + TRACK.length);
  const seen = new Set();
  TRACK.forEach(([r, c], i) => {
    const k = r + ',' + c; if (seen.has(k)) errs.push('duplicate ' + k); seen.add(k);
    const [r2, c2] = TRACK[(i + 1) % 52];
    if (Math.max(Math.abs(r - r2), Math.abs(c - c2)) !== 1) errs.push(`gap ${i}->${(i + 1) % 52}`);
  });
  for (const col of COLORS) {
    const entry = TRACK[(START[col] + LAST_RING) % 52], first = HOME_COLUMN[col][0];
    if (Math.abs(entry[0] - first[0]) + Math.abs(entry[1] - first[1]) !== 1) errs.push(col + ' column not next to its entrance');
    HOME_COLUMN[col].forEach(([r, c]) => { if (seen.has(r + ',' + c)) errs.push(col + ' column overlaps ring'); });
  }
  return errs;
}

module.exports = { COLORS, FINISH, LAST_RING, HOME_FIRST, YARD_ORIGIN, TRACK, START, HOME_COLUMN, SAFE, isSafe, yardSlot, ringIndex, cellOf, seating, validate };
