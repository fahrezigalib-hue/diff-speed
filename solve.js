// diff-speed entry: a faster drop-in for makefun-diff 1.0.0.
//
// Same patch, same edit script, same tie-breaks as the reference — rebuilt on integer
// line ids and a flat typed-array Myers trace, so the search spends its time comparing
// ints instead of allocating a path object and a component node for every step.
//
// The rule it reproduces (from the reference's header): a text is cut after every "\n"
// (a "\r" belongs to its line; a last line without "\n" is a line too, and the empty text
// has no lines). The longest common prefix of the lines is kept, then the longest common
// suffix of what is left. Between them, Myers's greedy search: for d = 0, 1, 2, ... edits
// and each diagonal k = x - y, the furthest point a path of d edits reaches on k comes
// from one old line past the furthest (d-1)-point on k - 1 (a deletion) or one new line
// past the furthest (d-1)-point on k + 1 (an insertion), whichever reaches further into
// the old text, the deletion on a tie; a move past either text's end is no candidate and
// no edge diagonal is pruned. From that point the path follows every run of lines equal
// in both texts as far as it goes. The first path to reach both ends is the script.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

const KEEP = 0;
const DEL = 1;
const INS = 2;

/** Sentinel for a diagonal no path of d - 1 edits reached (the reference's undefined). */
const DEAD = -2147483648;

// ---------------------------------------------------------------- tokenize + intern

/** One line's id: the first sighting of a line stores its string, later ones reuse it. */
function internLine(line, intern, strings) {
  let id = intern.get(line);
  if (id === undefined) {
    id = strings.length;
    intern.set(line, id);
    strings.push(line);
  }
  return id;
}

/**
 * A text's lines as integer ids. Lines keep their "\n"; a trailing segment without one
 * is a line only when non-empty, exactly the reference's split-based tokenize.
 */
function tokenize(text, intern, strings) {
  const ids = [];
  let start = 0;
  let idx = text.indexOf('\n');
  while (idx !== -1) {
    ids.push(internLine(text.slice(start, idx + 1), intern, strings));
    start = idx + 1;
    idx = text.indexOf('\n', start);
  }
  if (start < text.length) ids.push(internLine(text.slice(start), intern, strings));
  return Int32Array.from(ids);
}

// ---------------------------------------------------------------- the Myers trace

/**
 * The search trace, two flat triangular arrays reused across cases: row d starts at
 * d*(d+1)/2 and holds one slot per diagonal k = -d, -d+2, ..., d at (k + d) / 2.
 * traceV holds the furthest old position (last old line consumed, -1 for none) a path
 * of d edits reaches on that diagonal after its snake; traceC holds the step (DEL or
 * INS) that entered the diagonal. That is all the walk back needs: a snake's length is
 * the gap between a diagonal's stored position and the position its step produced.
 */
let traceV = new Int32Array(0);
let traceC = new Int8Array(0);
let traceRows = 0;

/** Grow the trace to hold at least `rows` rows, keeping the rows already written. */
function ensureTrace(rows) {
  if (rows <= traceRows) return;
  let cap = traceRows === 0 ? 1024 : traceRows;
  while (cap < rows) cap *= 2;
  const size = (cap * (cap + 1)) / 2;
  const v = new Int32Array(size);
  const c = new Int8Array(size);
  v.set(traceV);
  c.set(traceC);
  traceV = v;
  traceC = c;
  traceRows = cap;
}

/**
 * The edit runs of the middles A[aOff, aOff+n) into B[bOff, bOff+m): [{ kind, count }]
 * in order, maximal runs, exactly the reference's component list.
 */
function editRuns(A, aOff, n, B, bOff, m) {
  ensureTrace(1024);
  let dFinal = -1;
  let kFinal = 0;
  // d = 0: the start path (old position -1) and its snake along diagonal 0.
  {
    let x = -1;
    let y = -1;
    while (x + 1 < n && y + 1 < m && A[aOff + x + 1] === B[bOff + y + 1]) {
      x++;
      y++;
    }
    traceV[0] = x;
    if (x + 1 >= n && y + 1 >= m) {
      dFinal = 0;
      kFinal = 0;
    }
  }
  for (let d = 1; dFinal < 0; d++) {
    if (d > n + m) throw new Error('makefun-diff: the search ended without reaching both ends');
    if (d >= traceRows) ensureTrace(d + 1);
    const rowStart = (d * (d + 1)) / 2;
    const prevStart = ((d - 1) * d) / 2;
    for (let k = -d; k <= d; k += 2) {
      const slot = rowStart + ((k + d) >> 1);
      // The deletion candidate, from diagonal k - 1: valid when that path exists and
      // one more old line stays inside the old text.
      let byDel = -2;
      let xDel = 0;
      if (k > -d) {
        const v = traceV[prevStart + ((k + d - 2) >> 1)];
        if (v !== DEAD && v + 1 < n) {
          byDel = v + 1;
          xDel = v;
        }
      }
      // The insertion candidate, from diagonal k + 1: valid when that path exists and
      // one more new line stays inside the new text.
      let byIns = -2;
      let xIns = 0;
      if (k < d) {
        const v = traceV[prevStart + ((k + d) >> 1)];
        if (v !== DEAD && v - k < m) {
          byIns = v;
          xIns = v;
        }
      }
      if (byDel === -2 && byIns === -2) {
        traceV[slot] = DEAD;
        traceC[slot] = 0;
        continue;
      }
      // Further into the old text wins; a tie goes to the deletion.
      let x;
      let kind;
      if (byDel >= byIns) {
        x = xDel + 1;
        kind = DEL;
      } else {
        x = xIns;
        kind = INS;
      }
      let y = x - k;
      while (x + 1 < n && y + 1 < m && A[aOff + x + 1] === B[bOff + y + 1]) {
        x++;
        y++;
      }
      traceV[slot] = x;
      traceC[slot] = kind;
      if (x + 1 >= n && y + 1 >= m) {
        dFinal = d;
        kFinal = k;
        break;
      }
    }
  }
  // Walk the winning path back: at each (d, k) a snake of kept lines, then the single
  // step that entered the diagonal; the start diagonal's snake closes the walk.
  const segs = [];
  let k = kFinal;
  for (let d = dFinal; d >= 1; d--) {
    const rowStart = (d * (d + 1)) / 2;
    const prevStart = ((d - 1) * d) / 2;
    const slot = rowStart + ((k + d) >> 1);
    const kind = traceC[slot];
    const pred = kind === DEL ? k - 1 : k + 1;
    const xPrev = traceV[prevStart + ((pred + d - 1) >> 1)];
    const xStart = kind === DEL ? xPrev + 1 : xPrev;
    const snake = traceV[slot] - xStart;
    if (snake > 0) segs.push(KEEP, snake);
    segs.push(kind, 1);
    k = pred;
  }
  const s0 = traceV[0] + 1;
  if (s0 > 0) segs.push(KEEP, s0);
  // segs is a flat [kind, count, ...] list in reverse; flip it into forward runs,
  // merging neighbours of a kind (the reference merges them as its paths grow).
  const runs = [];
  for (let i = segs.length - 2; i >= 0; i -= 2) {
    const kind = segs[i];
    const count = segs[i + 1];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  }
  return runs;
}

// ---------------------------------------------------------------- the patch

/** One line as the patch writes it: its op and the line, plus a "%" line when it had no newline. */
function pushWritten(out, op, line) {
  out.push(line.charCodeAt(line.length - 1) === 10 ? op + line : `${op}${line}\n%\n`);
}

/** makefun-diff 1.0.0's patch of input.old into input.new, byte for byte. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const intern = new Map();
  const strings = [];
  const a = tokenize(input.old, intern, strings);
  const b = tokenize(input.new, intern, strings);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(a, prefix, n - prefix - suffix, b, prefix, m - prefix - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept
  // lines, at old line o and new line p; a run lists its deletions before its
  // insertions because the script's own runs between two keeps are grouped here.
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
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DEL) {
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
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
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
      for (; at < c.o; at++) pushWritten(out, '=', strings[a[at]]);
      for (let i = 0; i < c.dels; i++) pushWritten(out, '-', strings[a[c.o + i]]);
      for (let i = 0; i < c.ins; i++) pushWritten(out, '+', strings[b[c.p + i]]);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) pushWritten(out, '=', strings[a[at]]);
  }
  return out.join('');
}
