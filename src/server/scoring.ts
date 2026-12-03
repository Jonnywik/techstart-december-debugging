import { ROUNDS, type RoundId } from '../shared/rounds.ts';

export const roundPoints = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

export function scoreRound(roundId: RoundId, correct: number, opensAt: Date, acceptedAt: Date, penalty = 0, speedEligible = true) {
  const round = ROUNDS.find(item => item.id === roundId);
  if (!round || !Number.isInteger(correct) || correct < 0 || correct > round.bugCount || !Number.isFinite(opensAt.getTime()) || !Number.isFinite(acceptedAt.getTime()) || !Number.isFinite(penalty) || penalty < 0 || typeof speedEligible !== 'boolean') throw new RangeError('Invalid score input');
  const fraction = correct / round.bugCount;
  const elapsed = acceptedAt.getTime() - opensAt.getTime();
  const accuracy = roundPoints(0.8 * round.weight * fraction);
  const speed = roundPoints(speedEligible ? 0.2 * round.weight * fraction * Math.max(0, Math.min(1, 1 - elapsed / (round.speedMinutes * 60000))) : 0);
  return { accuracy, speed, score: roundPoints(Math.max(0, accuracy + speed - penalty)) };
}

export function scoreRoundOne(correct: number, opensAt: Date, acceptedAt: Date) {
  return scoreRound('r1', correct, opensAt, acceptedAt);
}
