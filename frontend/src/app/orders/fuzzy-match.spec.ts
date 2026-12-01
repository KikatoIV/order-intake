import { fuzzyScore, fuzzyTopN } from './fuzzy-match';

describe('fuzzyScore', () => {
  it('matches case-insensitive substrings with earlier position scoring higher', () => {
    expect(fuzzyScore('ada', 'Ada Lovelace')).not.toBeNull();
    expect(fuzzyScore('ADA', 'ada@example.com')).not.toBeNull();
    const early = fuzzyScore('po', 'PO-1001')!;
    const late = fuzzyScore('po', 'X-PO-1001')!;
    expect(early).toBeGreaterThan(late);
  });

  it('accepts subsequence matches when substring does not apply', () => {
    expect(fuzzyScore('wdt', 'Widget')).not.toBeNull();
    expect(fuzzyScore('sh40', 'SH-40-GRN')).not.toBeNull();
  });

  it('returns null when query is empty or does not match', () => {
    expect(fuzzyScore('', 'Ada')).toBeNull();
    expect(fuzzyScore('   ', 'Ada')).toBeNull();
    expect(fuzzyScore('xyz', 'Ada')).toBeNull();
  });
});

describe('fuzzyTopN', () => {
  const people = [
    { id: '1', label: 'Ada Lovelace' },
    { id: '2', label: 'Grace Hopper' },
    { id: '3', label: 'Alan Turing' },
  ];

  it('returns at most the requested limit ordered by score', () => {
    const hits = fuzzyTopN('a', people, (p) => p.label, 2);
    expect(hits).toHaveLength(2);
    expect(hits.map((p) => p.id)).toContain('1');
    expect(hits.map((p) => p.id)).toContain('3');
  });
});