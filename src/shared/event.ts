export type Participant = { id: string; name: string; ready: boolean };
export type CodeFiles = { html: string; css: string; js: string };
export type TeamState = {
  demo: true; exercise: string; team: { label: string; tier: number; started: boolean };
  me: Participant; members: Participant[]; driverId: string; draft: { version: number; code: string; files?: CodeFiles };
  round: { id: 'r1'; open: boolean; status?: 'before-open' | 'open' | 'locked'; opensAt?: string; locksAt?: string; title?: string; brief?: string; starter?: CodeFiles }; latestSubmission: Submission | null;
};
export type Submission = { id: string; submittedAt: string; status: 'pending' | 'graded' | 'failed'; score?: number; accuracy?: number; speed?: number; correct?: number };
