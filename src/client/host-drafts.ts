export function createHostDraftStore<T>() {
  const drafts = new Map<string, Map<string, T>>();
  const key = (round: string, scope?: string | number) => scope === undefined ? round : `${round}:${scope}`;
  return {
    get: (team: string, round: string, scope?: string | number) => drafts.get(team)?.get(key(round, scope)),
    set: (team: string, round: string, value: T, scope?: string | number) => {
      const rounds = drafts.get(team) ?? new Map<string, T>();
      rounds.set(key(round, scope), value);
      drafts.set(team, rounds);
    },
    delete: (team: string, round: string, scope?: string | number) => drafts.get(team)?.delete(key(round, scope)),
    clear: () => drafts.clear(),
  };
}

export function createLatestRead() {
  let sequence = 0;
  return () => { const token = ++sequence; return () => token === sequence; };
}
