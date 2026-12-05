import type { CodeFiles, EventFinding, EventReport } from '../shared/event.ts';
import type { RoundId, RoundMode } from '../shared/rounds.ts';
export const clearConnectionError = (message: string) => message.startsWith('Connection issue: ') ? '' : message;

export const eventStatePath = (roundId: RoundId) => `/api/state?roundId=${roundId}`;
export function eventSessionExpired(error: unknown): boolean {
  return error instanceof Error && 'status' in error && error.status === 401;
}

export function eventSubmission(roundId: RoundId, mode: RoundMode, report: EventReport, findings: EventFinding[], files: CodeFiles) {
  return mode === 'identify' ? { roundId, findings, report } : { roundId, files, report };
}
