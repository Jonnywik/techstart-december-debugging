import type { TeamState } from '../shared/event';
import type { LocalDraft } from './draft';

export function submissionSnapshot(state: TeamState, local: LocalDraft) {
  const draft = state.driverId === state.me.id ? local : state.draft;
  return draft.files ? { files: draft.files } : { code: draft.code };
}
export function requestForPayload(previous: { key: string; payload: string } | null, payload: string, createId: () => string) {
  return previous?.payload === payload ? previous : { key: createId(), payload };
}
