export type RoundId = 'r1' | 'r2' | 'r3' | 'r4' | 'r5';
export type Tier = 1 | 2 | 3;
export type RoundMode = 'identify' | 'guided' | 'code';

export const ROUNDS = [
  { id: 'r1', folder: 'r1-kapestart-pos', offsetMinutes: 0, speedMinutes: 7, weight: 10, bugCount: 5 },
  { id: 'r2', folder: 'r2-techstart-todo', offsetMinutes: 7, speedMinutes: 9, weight: 15, bugCount: 4 },
  { id: 'r3', folder: 'r3-eventpass', offsetMinutes: 16, speedMinutes: 11, weight: 20, bugCount: 4 },
  { id: 'r4', folder: 'r4-iskolib', offsetMinutes: 27, speedMinutes: 12, weight: 25, bugCount: 3 },
  { id: 'r5', folder: 'r5-hatipay', offsetMinutes: 39, speedMinutes: 12, weight: 30, bugCount: 3 },
] as const;

export function scheduleFrom(r1OpensAt: Date) {
  const anchor = r1OpensAt.getTime();
  if (!Number.isFinite(anchor)) throw new RangeError('Invalid schedule anchor');
  return {
    rounds: ROUNDS.map(round => ({ ...round, opensAt: new Date(anchor + round.offsetMinutes * 60000) })),
    locksAt: new Date(anchor + 55 * 60000),
  };
}
