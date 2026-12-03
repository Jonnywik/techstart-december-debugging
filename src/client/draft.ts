import type { CodeFiles } from '../shared/event';
export type LocalDraft = { code: string; files?: CodeFiles; baseVersion: number; dirty: boolean; conflict?: boolean };
export function reconcileDraft(local: LocalDraft, remote: { code: string; files?: CodeFiles; version: number }): LocalDraft {
  if (local.dirty) return { ...local, conflict: local.baseVersion !== remote.version };
  return { code: remote.code, ...(remote.files ? { files: remote.files } : {}), baseVersion: remote.version, dirty: false, conflict: false };
}
