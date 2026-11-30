/** Case-insensitive fuzzy rank: substring beats subsequence; lower index wins ties. */
export function fuzzyScore(query: string, target: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) {
    return null;
  }
  const t = target.toLowerCase();
  const at = t.indexOf(q);
  if (at >= 0) {
    return 1_000_000 - at - q.length * 0.01;
  }
  let qi = 0;
  let first = -1;
  let spread = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      if (first < 0) {
        first = ti;
      }
      spread += ti - (qi === 0 ? 0 : qi);
      qi++;
    }
  }
  if (qi < q.length) {
    return null;
  }
  return 500_000 - first - spread;
}

export interface FuzzyRanked<T> {
  item: T;
  score: number;
}

export function fuzzyTopN<T>(
  query: string,
  items: readonly T[],
  textOf: (item: T) => string,
  limit = 5,
): T[] {
  const ranked: FuzzyRanked<T>[] = [];
  for (const item of items) {
    const score = fuzzyScore(query, textOf(item));
    if (score !== null) {
      ranked.push({ item, score });
    }
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, limit).map((row) => row.item);
}