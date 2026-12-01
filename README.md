# Rubik's Cube Solver — 29 November 2026

[![make.fun bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/tomoyasu-muse/rubiks-cube-solver-01-run-20261129-entry/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/tomoyasu-muse/rubiks-cube-solver-01-run-20261129-entry/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A program that solves ten scrambled 3x3x3 cubes in one run, as short as it
can in the half-turn metric, entered in the [make.fun bounty "Build the
best Rubik's Cube solver, 29 November
2026"](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129).

## How it works

`main.ts` (Node 22, no dependencies) is a from-scratch Kociemba
two-phase solver:

- **Phase 1** drives a cube into the subgroup G1 (corners and edges
  oriented, the four middle-slice edges back in the middle slice) with
  any of the 18 face turns, enumerating phase-1 paths of exact length
  up to 12.
- **Phase 2** finishes the cube with the 10 turns that stay inside G1
  (quarter turns of U and D, half turns of R, L, F and B).
- Both phases are depth-first IDA\* searches guided by pruning tables
  built at run time by breadth-first search, so the repository stays
  small: flip x slice and twist x slice for phase 1; corner-perm x
  slice-perm and UD-edge-perm x slice-perm for phase 2.
- The search budget is counted in nodes, never in wall-clock time, so
  two runs on the same set write byte-identical answers.

## Practice result

On the kit's practice set: **636,439** points (house baseline 564,967),
all 10 cubes answered — 16, 21, 21, 21, 19, 20, 20, 20, 22 and 21 moves
— in about 8.5 seconds locally, deterministic over two runs.

## Run it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

It reads `/input/i001..i010/cube.txt` (or `MAKEFUN_INPUT_DIR`) and writes
`/output/i001..i010/solution.txt` (or `MAKEFUN_OUTPUT_DIR`).
