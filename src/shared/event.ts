import type { LobbyAvatar, LobbyReaction } from './lobby.ts';

export type Participant = { id: string; name: string; ready: boolean; nickname?: string; avatar?: LobbyAvatar; reaction?: LobbyReaction };
export type CodeFiles = { html: string; css: string; js: string };
export type TeamState = {
  demo: true; exercise: string; team: { label: string; tier: number; started: boolean };
  me: Participant; members: Participant[]; driverId: string; draft: { version: number; code: string; files?: CodeFiles };
  round: { id: 'r1'; open: boolean; status?: 'before-open' | 'open' | 'locked'; opensAt?: string; locksAt?: string; title?: string; brief?: string; starter?: CodeFiles }; latestSubmission: Submission | null;
  announcement?: { message: string; updatedAt: string } | null;
  tierAnnouncement?: { message: string; updatedAt: string } | null;
};
export type Submission = { id: string; submittedAt: string; status: 'pending' | 'graded' | 'failed'; score?: number; accuracy?: number; speed?: number; correct?: number };
export type LeaderboardEntry = { label: string; tier: number; rank: number; score: number; completed: number; driverAvatar?: LobbyAvatar };

export type EventFinding = { targetId: string; symptom: string };
export type EventReport = { location: string; symptom: string; expected: string; actual: string } | { cause: string; fix: string; prevention: string };
export type EventRoundSummary = { id: import('./rounds.ts').RoundId; title: string; mode: import('./rounds.ts').RoundMode; tier: number; bugCount: number; opensAt: string; status: 'progress-locked' | 'before-open' | 'open' | 'locked'; latestSubmission: Submission | null };
export type EventState = Omit<TeamState, 'demo' | 'round' | 'team'> & { demo: false; team: TeamState['team'] & { id: string }; serverTime: string; activeRoundId: import('./rounds.ts').RoundId | null; rounds: EventRoundSummary[]; round: EventRoundSummary & { open: boolean; locksAt: string; brief?: string; starter?: CodeFiles; targets?: { id: string; label: string; selector: string }[]; symptoms?: string[]; unlockedClues: { targetId: string | null; symptom: string | null; clue: string[] | null }[] } };
