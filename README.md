[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/fahrezigalib-hue/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/fahrezigalib-hue/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# Diff Speed

Entry for the make.fun bounty **diff-speed-01-run-20261126**
("Diff two texts faster": a faster drop-in for makefun-diff 1.0.0 that
answers exactly as it does on every case; places go by CPU time).

`solve.js` reproduces makefun-diff's rule exactly — same line
tokenizing, same common prefix/suffix trim, same Myers greedy search
with the deletion winning ties, same patch format — rebuilt for speed:
lines are interned to integer ids so equality is an int compare, and
the search keeps its trace in two flat typed arrays (furthest reach
per diagonal, plus the step that entered it) instead of a path object
and a component node per step. The walk back off that trace yields
the identical edit script.

Verified before submitting: byte-identical to the reference on all 4
practice cases and on 6,424 fuzz cases (tie-heavy small alphabets,
CRLF texts, missing final newlines, moved blocks, grown repeated
runs, one 20,000-line case). On the practice set the full program
runs in ~0.89 s against the house baseline's ~1.80 s — about 2× —
with byte-identical output. `main.ts` is the harness driver: it
reads `/input/cases.json` and writes `/output/answers.json`.

## License

MIT — see `LICENSE`.
