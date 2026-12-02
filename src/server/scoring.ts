/** Scores a valid Round 1 submission from its server acceptance time. */
export function scoreRoundOne(correct: number, opensAt: Date, acceptedAt: Date) {
  if (!Number.isInteger(correct) || correct < 0 || correct > 5 || !Number.isFinite(opensAt.getTime()) || !Number.isFinite(acceptedAt.getTime())) {
    throw new RangeError('Invalid Round 1 score input');
  }
  const fraction = correct / 5;
  const elapsed = acceptedAt.getTime() - opensAt.getTime();
  const round = (value: number) => Math.round(value * 1_000_000) / 1_000_000;
  const accuracy = round(8 * fraction);
  const speed = round(2 * fraction * Math.max(0, Math.min(1, 1 - elapsed / 420_000)));
  return { accuracy, speed, score: round(accuracy + speed) };
}
