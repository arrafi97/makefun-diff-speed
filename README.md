# Diff Speed — Diff two texts faster, 27 November 2026

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/arrafi97/makefun-diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/arrafi97/makefun-diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

Entry for the make.fun bounty [Diff two texts faster, 27 November 2026](https://make.fun/bounty/diff-speed-01-run-20261126): a faster drop-in for make.fun's own makefun-diff 1.0.0 that answers exactly as it does on every case.

## How it works

`main.ts` (Node 22, standard library only) reads every case from `/input/cases.json`, answers each one alone with `run()` from `solve.js`, and writes `/output/answers.json`. `solve.js` is a dependency-free ES module that reproduces makefun-diff 1.0.0's patch bit for bit, only faster:

1. **Line interning** — each text's lines are tokenized once (cut after every `\n`, a last line with no `\n` kept as a line) and mapped to integer ids, so every later comparison is one typed-array integer compare.
2. **Exact greedy Myers** — common prefix lines kept, then the common suffix of what is left; between them the specified greedy search (furthest into the old text on each diagonal, deletion on ties, no edge pruning, snakes followed as far as they go, first path to reach both ends wins). The furthest point of every diagonal of every edit distance is kept in a row, so the winning path is walked back exactly — same script, same tie-breaks, same hunks.
3. **Same patch rendering** — header `makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I`, hunks with 3 kept lines of context, change runs at most 6 kept lines apart merged, deletions before insertions, `%` after a line that ends its text with no newline.

## Practice-set result

Scored with the kit's own scorer on the published practice set: **4/4 cases identical to makefun-diff 1.0.0** (byte for byte), deterministic across two runs. `run()` takes ~110–180 ms per practice case against the house baseline's ~380–470 ms — about 3× faster on the same cases, and the same margin holds on freshly drawn generator cases.

## Run locally

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
