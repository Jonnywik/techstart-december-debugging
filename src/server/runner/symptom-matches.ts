export function createSymptomMatcher<T extends { targetId: string | null; symptom: string | null; aliases?: unknown }>(
  criteria: readonly T[], targets: readonly { id: string }[], symptoms: readonly string[],
): (targetId: string, symptom: string) => T | undefined {
  const targetIds = new Set(targets.map(target => target.id));
  const offeredSymptoms = new Set(symptoms);
  const matches = new Map<string, T>();
  const pairKey = (targetId: string, symptom: string) => JSON.stringify([targetId, symptom]);

  for (const criterion of criteria) {
    const { aliases = [] } = criterion;
    if (!Array.isArray(aliases)) throw new Error('Invalid round criteria');

    for (const pair of [criterion, ...aliases]) {
      if (typeof pair?.targetId !== 'string' || typeof pair.symptom !== 'string' || !targetIds.has(pair.targetId) || !offeredSymptoms.has(pair.symptom)) {
        throw new Error('Invalid round criteria');
      }
      const key = pairKey(pair.targetId, pair.symptom);
      const existing = matches.get(key);
      if (existing && existing !== criterion) throw new Error('Ambiguous round criteria');
      matches.set(key, criterion);
    }
  }

  return (targetId, symptom) => matches.get(pairKey(targetId, symptom));
}
