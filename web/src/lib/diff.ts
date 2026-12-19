export type DiffLine = { t: 'ctx' | 'add' | 'del' | 'gap'; text: string; a?: number; b?: number };

/** Line diff: trims the common prefix/suffix, then LCS on the middle. */
export function diffLines(before: string, after: string, context = 3): { lines: DiffLine[]; added: number; removed: number } {
  const A = before === '' ? [] : before.split('\n');
  const B = after === '' ? [] : after.split('\n');
  let pre = 0;
  while (pre < A.length && pre < B.length && A[pre] === B[pre]) pre++;
  let suf = 0;
  while (suf < A.length - pre && suf < B.length - pre && A[A.length - 1 - suf] === B[B.length - 1 - suf]) suf++;
  const a = A.slice(pre, A.length - suf);
  const b = B.slice(pre, B.length - suf);

  const ops: DiffLine[] = [];
  for (let i = 0; i < pre; i++) ops.push({ t: 'ctx', text: A[i], a: i + 1, b: i + 1 });

  if (a.length * b.length > 4_000_000) {
    a.forEach((text, i) => ops.push({ t: 'del', text, a: pre + i + 1 }));
    b.forEach((text, i) => ops.push({ t: 'add', text, b: pre + i + 1 }));
  } else {
    const n = a.length;
    const m = b.length;
    const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) {
        ops.push({ t: 'ctx', text: a[i], a: pre + i + 1, b: pre + j + 1 });
        i++;
        j++;
      } else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) {
        ops.push({ t: 'add', text: b[j], b: pre + j + 1 });
        j++;
      } else {
        ops.push({ t: 'del', text: a[i], a: pre + i + 1 });
        i++;
      }
    }
  }
  for (let k = 0; k < suf; k++) {
    const ai = A.length - suf + k;
    const bi = B.length - suf + k;
    ops.push({ t: 'ctx', text: A[ai], a: ai + 1, b: bi + 1 });
  }

  const added = ops.filter((o) => o.t === 'add').length;
  const removed = ops.filter((o) => o.t === 'del').length;

  // Collapse unchanged runs to `context` lines around changes.
  const keep = new Array(ops.length).fill(false);
  ops.forEach((o, idx) => {
    if (o.t !== 'ctx') for (let k = Math.max(0, idx - context); k <= Math.min(ops.length - 1, idx + context); k++) keep[k] = true;
  });
  const lines: DiffLine[] = [];
  let skipped = 0;
  ops.forEach((o, idx) => {
    if (keep[idx]) {
      if (skipped) lines.push({ t: 'gap', text: `… ${skipped} unchanged line${skipped > 1 ? 's' : ''}` });
      skipped = 0;
      lines.push(o);
    } else skipped++;
  });
  if (skipped && lines.length) lines.push({ t: 'gap', text: `… ${skipped} unchanged line${skipped > 1 ? 's' : ''}` });
  return { lines, added, removed };
}
