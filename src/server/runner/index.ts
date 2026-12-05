import { spawn, execFile } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { join } from 'node:path';
import type { CodeFiles } from '../../shared/event.ts';
import { ROUNDS, type RoundId, type RoundMode, type Tier } from '../../shared/rounds.ts';
import { createSymptomMatcher } from './symptom-matches.ts';

const exec = promisify(execFile);
const image = 'techstart-grader:local';
const profileHash = 'cc3e61cabda6bbc1e53e54d27ba4d55a9d3be829b6dd1a596f4a7b31b1cc7849';
let queue: Promise<unknown> = Promise.resolve();

export type PublicRound = { id: string; tier: Tier; round: number; app: string; mode: RoundMode; bugCount: number; brief: string; starter: CodeFiles; targets?: { id: string; label: string; selector: string }[]; symptoms?: string[] };
export type Criterion = { id: string; title?: string; targetId: string | null; symptom: string | null; clue: string[] | null };
export type CheckVerdict = 'passed' | 'incorrect' | 'error';
export type LoadedRound = { public: PublicRound; private: { criteria: Criterion[]; match: (targetId: string, symptom: string) => Criterion | undefined; grade: (files: CodeFiles) => Promise<number>; gradeChecks?: (files: CodeFiles) => Promise<CheckVerdict[]> } };

export async function loadRound(tier: Tier, roundId: RoundId, profile: string): Promise<LoadedRound> {
  const round = ROUNDS.find(item => item.id === roundId);
  if (![1, 2, 3].includes(tier) || !round) throw new Error('Invalid round');
  const dir = `tier${tier}/${round.folder}`;
  const meta = JSON.parse(await readFile(join('content', dir, 'round.json'), 'utf8'));
  const key = JSON.parse(await readFile(join('private', dir, 'key.json'), 'utf8'));
  const mode: RoundMode = tier === 1 ? (roundId === 'r4' || roundId === 'r5' ? 'guided' : 'identify') : 'code';
  if (meta.id !== `t${tier}-${roundId}` || meta.tier !== tier || meta.round !== Number(roundId[1]) || meta.mode !== mode || meta.bugCount !== round.bugCount || typeof meta.app !== 'string' || typeof meta.brief !== 'string' || key.id !== meta.id || !Array.isArray(key.bugs) || key.bugs.length !== round.bugCount) throw new Error('Invalid round content');
  const criteria: (Criterion & { aliases?: unknown })[] = key.bugs.map((bug: any) => ({ id: bug.id, title: typeof bug.title === 'string' ? bug.title : undefined, targetId: bug.targetId, symptom: bug.symptom, clue: bug.clue, aliases: bug.aliases }));
  if (criteria.some(c => typeof c.id !== 'string' || !c.id) || new Set(criteria.map(c => c.id)).size !== round.bugCount) throw new Error('Invalid round criteria');
  const [html, css, js] = await Promise.all(['index.html', 'style.css', 'script.js'].map(file => readFile(join('content', dir, file), 'utf8')));
  const starter = { html, css, js };
  const publicRound: PublicRound = { id: meta.id, tier, round: meta.round, app: meta.app, mode, bugCount: round.bugCount, brief: meta.brief, starter };
  if (tier === 1) {
    if (!Array.isArray(meta.targets) || !Array.isArray(meta.symptoms) || !meta.symptoms.every((s: unknown) => typeof s === 'string') || !meta.targets.every((t: any) => typeof t?.id === 'string' && typeof t.label === 'string' && typeof t.selector === 'string') || criteria.some(c => typeof c.targetId !== 'string' || typeof c.symptom !== 'string' || !meta.targets.some((t: any) => t.id === c.targetId) || !meta.symptoms.includes(c.symptom) || (mode === 'guided' ? !Array.isArray(c.clue) || !c.clue.every(s => typeof s === 'string') : c.clue !== null))) throw new Error('Invalid round criteria');
    publicRound.targets = meta.targets.map((t: any) => ({ id: t.id, label: t.label, selector: t.selector }));
    publicRound.symptoms = [...meta.symptoms];
  }
  const match = publicRound.targets && publicRound.symptoms
    ? createSymptomMatcher(criteria, publicRound.targets, publicRound.symptoms)
    : () => undefined;
  let checks: unknown = mode === 'code' ? key.bugs.map((bug: any) => bug.check) : undefined;
  if (mode === 'guided') {
    try {
      const sidecar = JSON.parse(await readFile(join('private', dir, 'guided-checks.json'), 'utf8'));
      if (!sidecar || typeof sidecar !== 'object' || Array.isArray(sidecar) || Object.keys(sidecar).length !== criteria.length || criteria.some(c => !Object.hasOwn(sidecar, c.id))) throw new Error('Invalid guided checks');
      checks = criteria.map(c => sidecar[c.id]);
      validateJob(starter, checks);
    } catch {
      throw new Error(`Invalid or missing guided checks for ${dir}`);
    }
  }
  if (checks !== undefined) validateJob(starter, checks);
  return { public: publicRound, private: {
    criteria,
    match,
    grade: files => checks === undefined ? Promise.reject(new Error('Behavior checks unavailable')) : grade(files, checks as string[], profile),
    ...(checks === undefined ? {} : { gradeChecks: (files: CodeFiles) => gradeChecks(files, checks as string[], profile) }),
  } };
}

export async function loadPilot(opens: string | undefined, locks: string | undefined, profile: string) {
  const opensAt = new Date(opens ?? ''), locksAt = new Date(locks ?? '');
  if (!Number.isFinite(opensAt.getTime()) || !Number.isFinite(locksAt.getTime()) || opensAt >= locksAt) throw new Error('Valid pilot opening and cutoff required');
  const pack = await loadRound(2, 'r1', profile);
  return { title: pack.public.app, brief: pack.public.brief, starter: pack.public.starter, opensAt, locksAt, clock: () => new Date(), grade: pack.private.grade };
}

export function validateJob(files: CodeFiles, checks: unknown): asserts checks is string[] {
  if (!files || !['html', 'css', 'js'].every(key => typeof files[key as keyof CodeFiles] === 'string' && files[key as keyof CodeFiles].length <= 100000) || !Array.isArray(checks) || ![3, 4, 5].includes(checks.length) || !checks.every(c => typeof c === 'string' && c.length > 0 && c.length <= 20000)) throw new Error('Invalid grading job');
}

export function validateResult(output: string, count = 5): number {
  if (![3, 4, 5].includes(count) || !/^[0-5]\s*$/.test(output) || Number(output.trim()) > count) throw new Error('Invalid grading result');
  return Number(output.trim());
}

export function validateCheckResults(output: string, count: number): CheckVerdict[] {
  const results: unknown = JSON.parse(output);
  if (!Array.isArray(results) || results.length !== count || !results.every(value => value === 'passed' || value === 'incorrect' || value === 'error')) throw new Error('Invalid grading verdicts');
  return results;
}

export async function grade(files: CodeFiles, checks: string[], profile: string): Promise<number> {
  return validateResult(await enqueue(files, checks, profile, false), checks.length);
}

export async function gradeChecks(files: CodeFiles, checks: string[], profile: string): Promise<CheckVerdict[]> {
  return validateCheckResults(await enqueue(files, checks, profile, true), checks.length);
}

function enqueue(files: CodeFiles, checks: string[], profile: string, detailed: boolean): Promise<string> {
  validateJob(files, checks);
  const job = queue.then(() => run(files, checks, profile, detailed));
  queue = job.catch(() => {});
  return job;
}

export async function preflightGrader(profile: string): Promise<void> {
  const verdicts = await gradeChecks({ html: '<p>ready</p>', css: '', js: '' }, ['return true;', 'return false;', 'return undefined;'], profile);
  if (verdicts.join(',') !== 'passed,incorrect,error') throw new Error('Grading preflight failed');
}

async function run(files: CodeFiles, checks: string[], profile: string, detailed: boolean): Promise<string> {
  const hash = createHash('sha256').update(await readFile(profile)).digest('hex');
  if (hash !== profileHash) throw new Error('Invalid Chromium seccomp profile');
  const name = `techstart-grade-${randomUUID()}`;
  const args = ['run', '--name', name, '--rm', '-i', '--network', 'none', '--read-only', '--cpus', '1', '--memory', '700m', '--pids-limit', '128', '--cap-drop', 'ALL', '--cap-add', 'SYS_CHROOT', '--security-opt', 'no-new-privileges', '--security-opt', `seccomp=${profile}`, '--tmpfs', '/tmp:rw,nosuid,nodev,size=192m', '--shm-size', '128m', '--user', 'pwuser', '--env', 'HOME=/tmp', image];
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      let output = '', settled = false;
      const finish = (error?: Error, value = '') => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(value); };
      const timer = setTimeout(() => { child.kill(); finish(new Error('Grading timed out')); }, 30000);
      child.on('error', () => finish(new Error('Grading worker failed')));
      child.stdout.on('data', chunk => { output += chunk; if (output.length > 100) { child.kill(); finish(new Error('Invalid grading result')); } });
      child.stdin.on('error', () => {});
      child.on('close', code => { if (code !== 0) return finish(new Error('Grading worker failed')); finish(undefined, output); });
      child.stdin.end(JSON.stringify({ files, checks, detailed }));
    });
  } finally {
    await exec('docker', ['rm', '-f', name], { timeout: 5000, windowsHide: true }).catch(() => {});
  }
}
