type Part = { text: string; kind: 'same' | 'add' | 'del' }

/** Word-level diff (LCS) so the user sees exactly what the AI changed. */
export function diff(a: string, b: string): Part[] {
  const x = a.split(/\s+/).filter(Boolean),
    y = b.split(/\s+/).filter(Boolean)
  const t = Array.from({ length: x.length + 1 }, () =>
    new Array<number>(y.length + 1).fill(0),
  )
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      t[i][j] =
        x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1])
  const out: Part[] = []
  let i = 0,
    j = 0
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      out.push({ text: x[i++], kind: 'same' })
      j++
    } else if (j < y.length && (i >= x.length || t[i][j + 1] >= t[i + 1][j]))
      out.push({ text: y[j++], kind: 'add' })
    else out.push({ text: x[i++], kind: 'del' })
  }
  return out
}
