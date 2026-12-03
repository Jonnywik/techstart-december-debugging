import type { CodeFiles, EventFinding, EventReport } from '../shared/event.ts';
import type { RoundId, RoundMode } from '../shared/rounds.ts';

export const eventStatePath = (roundId: RoundId) => `/api/state?roundId=${roundId}`;
export function eventSubmission(roundId: RoundId, mode: RoundMode, report: EventReport, findings: EventFinding[], files: CodeFiles) {
  return mode === 'identify' ? { roundId, findings, report } : { roundId, files, report };
}
