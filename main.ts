// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261129.
//
// A from-scratch Kociemba two-phase solver, written for this entry.
// Phase 1 drives a cube into the subgroup G1 (corners and edges oriented,
// the four middle-slice edges back in the middle slice) with any of the 18
// face turns; phase 2 finishes it with the 10 turns that stay inside G1
// (quarter turns of U and D, half turns of R, L, F and B). Both phases are
// depth-first IDA* searches guided by pruning tables that are built at
// run time by breadth-first search, so the repository stays small:
//   phase 1: flip x slice (2048 x 495) and twist x slice (2187 x 495)
//   phase 2: corner-perm x slice-perm (40320 x 24) and UD-edge-perm x
//            slice-perm (40320 x 24)
// The search budget is counted in nodes, never in wall-clock time, so two
// runs on the same set write byte-identical answers. No clock is read.
//
// Input:  /input/i001..i010/cube.txt — 54-letter facelet strings in
//         Kociemba order (faces U, R, F, D, L, B).
// Output: /output/i001..i010/solution.txt — moves separated by spaces.
// The MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR environment variables stand
// in for /input and /output when set (local runs), as the kit's starter
// does. Node 22 runs this file as it is (erasable TypeScript syntax only).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube data
// Faces in Kociemba order. A move number is face * 3 + power, power 0 a
// clockwise quarter turn, 1 a half turn, 2 a counter-clockwise quarter turn.
const FACES = 'URFDLB';
// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB,
// DR, DF, DL, DB, FR, FL, BL, BR. The six clockwise face turns as cubie
// permutations and orientation changes (the cube's geometry, as the kit's
// cube definition states it: new cp[to] = old cp[cp[to]], and the
// orientation added at a position is co[to] / eo[to]).
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];
// Facelet positions of each corner and edge cubie (face * 9 + row-major
// index within the face), and the colour letters of each cubie in solved
// order. Used only to read cube.txt into cubie form.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The 18 moves in search order, and the 10 phase-2 moves (quarter turns
// of U and D, half turns of R, L, F, B) as move numbers.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// ------------------------------------------------------------- small utils
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM: number[][] = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push([]);
  for (let k = 0; k <= 12; k++) {
    BINOM[n][k] = k === 0 || k === n ? 1 : k > n ? 0 : BINOM[n - 1][k - 1] + BINOM[n - 1][k];
  }
}
const binom = (n: number, k: number): number => (n < 0 || k < 0 || k > n ? 0 : BINOM[n][k]);

// ------------------------------------------------------- cubie move tables
// For each of the 18 moves, the permutation of the corner and edge arrays
// it applies (newArr[to] = oldArr[perm[to]]) and its inverse.
const CP_PERM: number[][] = [];
const EP_PERM: number[][] = [];
const CP_PERM_INV: number[][] = [];
const EP_PERM_INV: number[][] = [];
for (let m = 0; m < 18; m++) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  let cp = [0, 1, 2, 3, 4, 5, 6, 7];
  let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (let k = 0; k < times; k++) {
    const ncp = new Array(8);
    const nep = new Array(12);
    for (let to = 0; to < 8; to++) ncp[to] = cp[BASIC_CP[face][to]];
    for (let to = 0; to < 12; to++) nep[to] = ep[BASIC_EP[face][to]];
    cp = ncp;
    ep = nep;
  }
  CP_PERM.push(cp);
  EP_PERM.push(ep);
  const cpi = new Array(8);
  const epi = new Array(12);
  for (let to = 0; to < 8; to++) cpi[cp[to]] = to;
  for (let to = 0; to < 12; to++) epi[ep[to]] = to;
  CP_PERM_INV.push(cpi);
  EP_PERM_INV.push(epi);
}
// Apply a permutation to an array in place, through a scratch array:
// arr[to] = old arr[perm[to]].
function applyPerm(arr: number[], perm: number[], scratch: number[]): void {
  for (let i = 0; i < arr.length; i++) scratch[i] = arr[i];
  for (let i = 0; i < arr.length; i++) arr[i] = scratch[perm[i]];
}

// Apply one move to a cubie state (plain arrays, used while building the
// coordinate move tables). Follows the cube definition above.
function applyMoveState(cp: number[], co: number[], ep: number[], eo: number[], m: number): void {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) {
    const ncp = new Array(8);
    const nco = new Array(8);
    const nep = new Array(12);
    const neo = new Array(12);
    for (let to = 0; to < 8; to++) {
      const from = BASIC_CP[face][to];
      ncp[to] = cp[from];
      nco[to] = (co[from] + BASIC_CO[face][to]) % 3;
    }
    for (let to = 0; to < 12; to++) {
      const from = BASIC_EP[face][to];
      nep[to] = ep[from];
      neo[to] = (eo[from] + BASIC_EO[face][to]) % 2;
    }
    for (let i = 0; i < 8; i++) { cp[i] = ncp[i]; co[i] = nco[i]; }
    for (let i = 0; i < 12; i++) { ep[i] = nep[i]; eo[i] = neo[i]; }
  }
}

// ------------------------------------------------------------ coordinates
// twist: corner orientations as a base-3 number over the first 7 corners.
// flip: edge orientations as a base-2 number over the first 11 edges.
// slice: which 4 of the 12 edge positions hold the middle-slice edges
// (FR, FL, BL, BR, values 8..11), ranked as a 4-combination; the solved
// set {8, 9, 10, 11} ranks 494. cp: corner permutation, Lehmer code.
// ud: permutation of the 8 non-slice edges over the first 8 positions.
// sp: permutation of the 4 slice edges over the last 4 positions.
function twistEncode(co: number[]): number {
  let v = 0;
  let mult = 1;
  for (let i = 0; i < 7; i++) { v += co[i] * mult; mult *= 3; }
  return v;
}
function twistDecode(v: number, co: number[]): void {
  let s = 0;
  for (let i = 0; i < 7; i++) { co[i] = v % 3; s += co[i]; v = (v / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
}
function flipEncode(eo: number[]): number {
  let v = 0;
  let mult = 1;
  for (let i = 0; i < 11; i++) { v += eo[i] * mult; mult *= 2; }
  return v;
}
function flipDecode(v: number, eo: number[]): void {
  let s = 0;
  for (let i = 0; i < 11; i++) { eo[i] = v % 2; s += eo[i]; v = (v / 2) | 0; }
  eo[11] = s % 2;
}
function sliceEncode(ep: number[]): number {
  const p: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) p.push(i);
  return binom(p[0], 1) + binom(p[1], 2) + binom(p[2], 3) + binom(p[3], 4);
}
function sliceDecode(v: number, ep: number[]): void {
  const p = [0, 0, 0, 0];
  let rem = v;
  for (let k = 3; k >= 0; k--) {
    let n = k;
    while (n + 1 <= 11 && binom(n + 1, k + 1) <= rem) n++;
    p[k] = n;
    rem -= binom(n, k + 1);
  }
  const inSlice = new Array(12).fill(false);
  for (const q of p) inSlice[q] = true;
  let u = 0;
  let s = 8;
  for (let i = 0; i < 12; i++) ep[i] = inSlice[i] ? s++ : u++;
}
function cpEncode(cp: number[]): number {
  let idx = 0;
  for (let i = 0; i < 8; i++) {
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (cp[j] < cp[i]) c++;
    idx += c * FACT[7 - i];
  }
  return idx;
}
function cpDecode(v: number, cp: number[]): void {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 8; i++) {
    const f = FACT[7 - i];
    const q = (v / f) | 0;
    v -= q * f;
    cp[i] = avail[q];
    avail.splice(q, 1);
  }
}
function udEncode(ep: number[]): number {
  let idx = 0;
  for (let i = 0; i < 8; i++) {
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (ep[j] < ep[i]) c++;
    idx += c * FACT[7 - i];
  }
  return idx;
}
function udDecode(v: number, ep: number[]): void {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 8; i++) {
    const f = FACT[7 - i];
    const q = (v / f) | 0;
    v -= q * f;
    ep[i] = avail[q];
    avail.splice(q, 1);
  }
  for (let i = 8; i < 12; i++) ep[i] = i;
}
function spEncode(ep: number[]): number {
  let idx = 0;
  for (let i = 0; i < 4; i++) {
    let c = 0;
    for (let j = i + 1; j < 4; j++) if (ep[8 + j] < ep[8 + i]) c++;
    idx += c * FACT[3 - i];
  }
  return idx;
}
function spDecode(v: number, ep: number[]): void {
  const avail = [8, 9, 10, 11];
  for (let i = 0; i < 8; i++) ep[i] = i;
  for (let i = 0; i < 4; i++) {
    const f = FACT[3 - i];
    const q = (v / f) | 0;
    v -= q * f;
    ep[8 + i] = avail[q];
    avail.splice(q, 1);
  }
}

// --------------------------------------------------------- tables (built once)
// Coordinate move tables: moveX[coord * moves + m] = coord after move m.
let twistMove: Uint16Array;
let flipMove: Uint16Array;
let sliceMove: Uint16Array;
let cpMove2: Uint16Array; // phase-2 moves only, indexed by position in P2_MOVES
let udMove2: Uint16Array;
let spMove2: Uint16Array;
// Pruning tables (Uint8, 255 = unreached): exact distances in the
// projected coordinates, from the solved projection.
let flipSlicePrun: Uint8Array;
let twistSlicePrun: Uint8Array;
let cpSlicePrun: Uint8Array;
let udSlicePrun: Uint8Array;

function buildMoveTables(): void {
  const cp = [0, 1, 2, 3, 4, 5, 6, 7];
  const co = [0, 0, 0, 0, 0, 0, 0, 0];
  const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const reset = (): void => {
    for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; }
    for (let i = 0; i < 12; i++) { ep[i] = i; eo[i] = 0; }
  };
  twistMove = new Uint16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    reset();
    twistDecode(t, co);
    for (let m = 0; m < 18; m++) {
      const scp = cp.slice(); const sco = co.slice(); const sep = ep.slice(); const seo = eo.slice();
      applyMoveState(scp, sco, sep, seo, m);
      twistMove[t * 18 + m] = twistEncode(sco);
    }
  }
  flipMove = new Uint16Array(2048 * 18);
  for (let f = 0; f < 2048; f++) {
    reset();
    flipDecode(f, eo);
    for (let m = 0; m < 18; m++) {
      const scp = cp.slice(); const sco = co.slice(); const sep = ep.slice(); const seo = eo.slice();
      applyMoveState(scp, sco, sep, seo, m);
      flipMove[f * 18 + m] = flipEncode(seo);
    }
  }
  sliceMove = new Uint16Array(495 * 18);
  for (let s = 0; s < 495; s++) {
    reset();
    sliceDecode(s, ep);
    for (let m = 0; m < 18; m++) {
      const scp = cp.slice(); const sco = co.slice(); const sep = ep.slice(); const seo = eo.slice();
      applyMoveState(scp, sco, sep, seo, m);
      sliceMove[s * 18 + m] = sliceEncode(sep);
    }
  }
  cpMove2 = new Uint16Array(40320 * 10);
  udMove2 = new Uint16Array(40320 * 10);
  spMove2 = new Uint16Array(24 * 10);
  for (let c = 0; c < 40320; c++) {
    reset();
    cpDecode(c, cp);
    for (let mi = 0; mi < 10; mi++) {
      const scp = cp.slice(); const sco = co.slice(); const sep = ep.slice(); const seo = eo.slice();
      applyMoveState(scp, sco, sep, seo, P2_MOVES[mi]);
      cpMove2[c * 10 + mi] = cpEncode(scp);
    }
  }
  for (let u = 0; u < 40320; u++) {
    reset();
    udDecode(u, ep);
    for (let mi = 0; mi < 10; mi++) {
      const scp = cp.slice(); const sco = co.slice(); const sep = ep.slice(); const seo = eo.slice();
      applyMoveState(scp, sco, sep, seo, P2_MOVES[mi]);
      udMove2[u * 10 + mi] = udEncode(sep);
    }
  }
  for (let s = 0; s < 24; s++) {
    reset();
    spDecode(s, ep);
    for (let mi = 0; mi < 10; mi++) {
      const scp = cp.slice(); const sco = co.slice(); const sep = ep.slice(); const seo = eo.slice();
      applyMoveState(scp, sco, sep, seo, P2_MOVES[mi]);
      spMove2[s * 10 + mi] = spEncode(sep);
    }
  }
}

// Breadth-first search over a pair of coordinates: state index a * w + b,
// moves given by two move tables with the same move count. Returns the
// exact distance of every projected state from the start state.
function bfsPair(size: number, w: number, moveA: Uint16Array, moveB: Uint16Array, moves: number, start: number): Uint8Array {
  const table = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  table[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    const a = (cur / w) | 0;
    const b = cur - a * w;
    const d = table[cur] + 1;
    const baseA = a * moves;
    const baseB = b * moves;
    for (let m = 0; m < moves; m++) {
      const ni = moveA[baseA + m] * w + moveB[baseB + m];
      if (table[ni] === 255) {
        table[ni] = d;
        queue[tail++] = ni;
      }
    }
  }
  return table;
}

function buildPruningTables(): void {
  flipSlicePrun = bfsPair(2048 * 495, 495, flipMove, sliceMove, 18, 0 * 495 + 494);
  twistSlicePrun = bfsPair(2187 * 495, 495, twistMove, sliceMove, 18, 0 * 495 + 494);
  cpSlicePrun = bfsPair(40320 * 24, 24, cpMove2, spMove2, 10, 0);
  udSlicePrun = bfsPair(40320 * 24, 24, udMove2, spMove2, 10, 0);
}

// ------------------------------------------------------------- search state
// Node budget for the cube currently being solved. All limits are node
// counts, so the search is identical on every run.
const budget = {
  nodes: 0,
  globalLimit: 7000000, // per cube, all depths and both phases together
  perDLimit: 0, // nodes allowed for the current total-depth attempt
  attemptLimit: 0, // nodes allowed for the current phase-2 attempt
  cut: false, // the current total-depth attempt ran out of its node share
};
const PER_D_NODES = 3000000;
const PER_ATTEMPT_NODES = 100000;
// The phase-1 path, the phase-2 path, and the cube's corner/edge arrays
// as the phase-1 search walks them (updated in place, undone on return).
const path1: number[] = [];
const path2: number[] = [];
let curCp: number[] = [];
let curEp: number[] = [];
const scratchCp = new Array(8);
const scratchEp = new Array(12);

// Same-axis faces share face % 3 (U/D 0, R/L 1, F/B 2). Two turns on the
// same axis commute, so a search path may only use them in increasing
// face order, and never the same face twice in a row: any solution has
// an equal-length reordering of that form, so nothing minimal is lost.
function moveAllowed(face: number, prevFace: number): boolean {
  if (prevFace < 0) return true;
  if (face === prevFace) return false;
  if (face % 3 === prevFace % 3 && face < prevFace) return false;
  return true;
}

function dfs2(rem: number, cpI: number, udI: number, spI: number, prevFace: number): boolean {
  if (cpI === 0 && udI === 0 && spI === 0) return true;
  if (rem === 0) return false;
  budget.nodes++;
  if (budget.nodes > budget.attemptLimit || budget.nodes > budget.perDLimit) return false;
  const h = Math.max(cpSlicePrun[cpI * 24 + spI], udSlicePrun[udI * 24 + spI]);
  if (h > rem) return false;
  for (let mi = 0; mi < 10; mi++) {
    const m = P2_MOVES[mi];
    const face = (m / 3) | 0;
    if (!moveAllowed(face, prevFace)) continue;
    path2.push(m);
    if (dfs2(rem - 1, cpMove2[cpI * 10 + mi], udMove2[udI * 10 + mi], spMove2[spI * 10 + mi], face)) return true;
    path2.pop();
  }
  return false;
}

// Phase-1 search: enumerate the paths of exactly `target` moves that land
// in G1, and for each try phase 2 with the moves left under the best total
// found so far (or 22 when none is found yet). The phase-1 depth is
// capped on its own: letting it run to the total depth would wander far
// past G1 into subtrees that can never come back short.
let bestMoves: number[] | null = null;
let bestLen = 23;

function dfs1(rem: number, twist: number, flip: number, slice: number, prevFace: number, target: number): void {
  budget.nodes++;
  if (budget.nodes > budget.perDLimit) { budget.cut = true; return; }
  const h1 = Math.max(flipSlicePrun[flip * 495 + slice], twistSlicePrun[twist * 495 + slice]);
  if (h1 > rem) return;
  if (rem === 0) {
    if (twist === 0 && flip === 0 && slice === 494) {
      const lim = Math.min(22 - target, bestLen - 1 - target);
      if (lim >= 0) {
        budget.attemptLimit = Math.min(budget.perDLimit, budget.nodes + PER_ATTEMPT_NODES);
        path2.length = 0;
        if (dfs2(lim, cpEncode(curCp), udEncode(curEp), spEncode(curEp), -1)) {
          bestMoves = [...path1, ...path2];
          bestLen = bestMoves.length;
        }
      }
    }
    return;
  }
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (!moveAllowed(face, prevFace)) continue;
    const nt = twistMove[twist * 18 + m];
    const nf = flipMove[flip * 18 + m];
    const ns = sliceMove[slice * 18 + m];
    applyPerm(curCp, CP_PERM[m], scratchCp);
    applyPerm(curEp, EP_PERM[m], scratchEp);
    path1.push(m);
    dfs1(rem - 1, nt, nf, ns, face, target);
    path1.pop();
    applyPerm(curCp, CP_PERM_INV[m], scratchCp);
    applyPerm(curEp, EP_PERM_INV[m], scratchEp);
    if (budget.cut) return;
  }
}

// Solve one cube (facelet string) and return its move numbers, or null
// when the node budget runs out before any solution is found.
function solveCube(facelets: string): number[] | null {
  const parsed = parseFacelets(facelets);
  if (parsed === null) throw new Error('cube.txt names no cube');
  const { cp, co, ep, eo } = parsed;
  const twist0 = twistEncode(co);
  const flip0 = flipEncode(eo);
  const slice0 = sliceEncode(ep);
  const h1 = Math.max(flipSlicePrun[flip0 * 495 + slice0], twistSlicePrun[twist0 * 495 + slice0]);
  budget.nodes = 0;
  budget.cut = false;
  bestMoves = null;
  bestLen = 23;
  // Phase-1 depths from the lower bound up to 12. Longer phase-1 paths
  // need a phase-2 finish shorter than the best total by more than the
  // extra phase-1 moves, and their enumeration grows faster than the
  // gain is worth; a depth can only help while it is still below the
  // best total found so far.
  for (let d1 = h1; d1 <= 12 && d1 < bestLen; d1++) {
    budget.perDLimit = budget.nodes + PER_D_NODES;
    budget.cut = false;
    path1.length = 0;
    path2.length = 0;
    curCp = cp.slice();
    curEp = ep.slice();
    dfs1(d1, twist0, flip0, slice0, -1, d1);
    if (budget.nodes >= budget.globalLimit) break;
  }
  return bestMoves;
}

// ------------------------------------------------------------ facelet input
function parseFacelets(s: string): { cp: number[]; co: number[]; ep: number[]; eo: number[] } | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const want = s[CORNER_FACELET[i][ori]] + col1 + col2;
    const j = CORNER_COLOR.indexOf(want);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.indexOf(a + b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.indexOf(b + a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ------------------------------------------------------------------- main
buildMoveTables();
buildPruningTables();

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(INPUT).sort()) {
  const facelets = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8').trim();
  const moves = solveCube(facelets);
  if (moves === null) throw new Error(`${id}: no solution within the node budget`);
  mkdirSync(join(OUTPUT, id), { recursive: true });
  writeFileSync(join(OUTPUT, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
