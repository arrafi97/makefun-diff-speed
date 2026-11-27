// Fast drop-in for makefun-diff 1.0.0 (make.fun's own line diff, MIT, derived from jsdiff 9.0.0's
// Myers line diff). run(input) returns exactly makefun-diff 1.0.0's diffPatch({ old, new }) for every
// input, and does it fast: lines are interned to integer ids once, then the search runs on typed
// arrays with no per-step allocation.
//
// The rule, as the house baseline's index.js states it in its header:
//  - Lines: a text is cut after every "\n" (the only separator; a "\r" is part of its line), and a
//    last line with no "\n" is a line too. Two lines are equal when they are the same code units,
//    their "\n" (or its absence) included.
//  - Edit script: the common prefix of lines is kept, then the common suffix of the lines left;
//    between them, Myers's greedy search from the first lines, keeping on each diagonal the path
//    reaching furthest into the old text and, when a deletion and an insertion reach the same point,
//    the deletion's (jsdiff takes the insertion's); never past either text's end; no edge-diagonal
//    pruning; follows every run of lines equal in both as far as it goes; the first path to reach
//    both ends is the script.
//  - Patch: "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I", then per hunk "@ os ol ns nl"
//    and one line per line it covers ("=" kept, "-" deleted, "+" inserted); each run of changes
//    lists deletions before insertions and shows up to 3 kept lines before and after it; two runs
//    at most 6 kept lines apart share a hunk. A line ending its text with no newline is written
//    with one and followed by a line "%". Identical texts are the first line alone.
//
// How the search is stored: positions are the baseline's (oldPos, the last old line consumed, -1
// for none; newPos = oldPos - diagonal). For each d the furthest oldPos reached on every diagonal
// is kept in a row, so the winning path can be walked back. A row stores oldPos + 2, so 0 means
// "no path on this diagonal" (oldPos is never below -1) and no row needs prefilling. The forward
// pass and the walk back recompute each step's predecessor with the same candidate rules, so the
// script is the baseline's, bit for bit.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** Run kinds. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const lines = new Array(last + (parts[last] !== '' ? 1 : 0));
  for (let i = 0; i < last; i++) lines[i] = parts[i] + '\n';
  if (parts[last] !== '') lines[last] = parts[last];
  return lines;
}

/** Each line's integer id, shared between both texts so equal lines share an id. */
function toIds(lines, map) {
  const ids = new Int32Array(lines.length);
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i];
    let id = map.get(s);
    if (id === undefined) {
      id = map.size;
      map.set(s, id);
    }
    ids[i] = id;
  }
  return ids;
}

/**
 * The runs of the edit script of A into B: [{ kind, count }], in order, maximal runs, exactly the
 * baseline's editRuns on the same token slices (same prefix/suffix trim, same greedy search, same
 * deletion tie-break, same first path to reach both ends).
 */
function editRuns(A, B) {
  const n = A.length;
  const m = B.length;
  // rows[d] is the furthest oldPos + 2 reached on each diagonal k of d edits, at index k + d + 2;
  // 0 means that diagonal holds no path. Row d has length 2d + 5, so both neighbours of every k
  // in [-d, d] read inside the previous row (unwritten edge slots stay 0).
  const rows = [];
  const n1 = n - 1;
  const m1 = m - 1;
  let row = new Int32Array(5);
  let x = -1;
  let y = -1;
  while (y < m1 && x < n1 && A[x + 1] === B[y + 1]) {
    x++;
    y++;
  }
  row[2] = x + 2;
  rows.push(row);
  let D = -1;
  let K = 0;
  if (x + 1 >= n && y + 1 >= m) {
    D = 0;
  } else {
    outer: for (let d = 1; d <= n + m; d++) {
      const prev = rows[d - 1];
      row = new Int32Array(2 * d + 5);
      rows.push(row);
      // k runs -d..d step 2; rem/add read the previous row's diagonals k-1 / k+1, whose indices
      // are (k - 1) + (d - 1) + 2 = k + d and (k + 1) + (d - 1) + 2 = k + d + 2; both advance
      // by 2 with k, so keep running indices instead of recomputing them.
      let ri = 0;
      let ai = 2;
      let si = 2;
      for (let k = -d; k <= d; k += 2, ri += 2, ai += 2, si += 2) {
        const rem = prev[ri];
        const add = prev[ai];
        // A deletion is a candidate when the k-1 path has an old line left to delete; an
        // insertion when the k+1 path's new position is not past the new text's end (the
        // baseline's own checks, its oldPos + 1 < oldLen and oldPos - k < newLen).
        // The candidate further into the old text, and the deletion when both reach one point.
        if (rem !== 0 && rem - 1 < n) {
          if (add === 0 || add - 2 - k >= m || rem - 1 >= add - 2) x = rem - 1;
          else x = add - 2;
        } else if (add !== 0 && add - 2 - k < m) {
          x = add - 2;
        } else {
          continue;
        }
        y = x - k;
        while (y < m1 && x < n1 && A[x + 1] === B[y + 1]) {
          x++;
          y++;
        }
        row[si] = x + 2;
        if (x + 1 >= n && y + 1 >= m) {
          D = d;
          K = k;
          break outer;
        }
      }
    }
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Walk the winning path back: at each d the predecessor is recomputed with the same rules,
  // the snake between the edit and the stored position is the kept run, and the edit itself is
  // one deleted or inserted line.
  const rev = [];
  let k = K;
  x = rows[D][K + D + 2] - 2;
  for (let d = D; d >= 1; d--) {
    const prev = rows[d - 1];
    const rem = prev[k + d];
    const add = prev[k + d + 2];
    let px;
    let del;
    if (rem !== 0 && rem - 1 < n && (add === 0 || add - 2 - k >= m || rem - 1 >= add - 2)) {
      px = rem - 1;
      del = true;
    } else {
      px = add - 2;
      del = false;
    }
    const snake = x - px;
    if (snake > 0) rev.push([KEEP, snake]);
    rev.push([del ? DELETE : INSERT, 1]);
    if (del) {
      x = px - 1;
      k -= 1;
    } else {
      x = px;
      k += 1;
    }
  }
  const snake0 = x + 1;
  if (snake0 > 0) rev.push([KEEP, snake0]);
  // Reverse, merging runs of one kind (two edits of one kind with no kept line between them,
  // and the keeps around them, are one run in the baseline's path chain too).
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const kind = rev[i][0];
    const count = rev[i][1];
    const last = runs.length === 0 ? undefined : runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** make.fun's own patch of oldText into newText (the baseline's rule), written fast. */
function diffPatch(oldText, newText) {
  const a = tokenize(oldText);
  const b = tokenize(newText);
  const n = a.length;
  const m = b.length;
  const map = new Map();
  const A = toIds(a, map);
  const B = toIds(b, map);
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(A.subarray(prefix, n - suffix), B.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length === 0 ? undefined : changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length === 0 ? undefined : hunks[hunks.length - 1];
    const prev = h === undefined ? undefined : h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  return diffPatch(input.old, input.new);
}
