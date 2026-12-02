import { spawn, execFile } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { join } from 'node:path';
import type { CodeFiles } from '../../shared/event.ts';

const exec = promisify(execFile);
const image = 'techstart-grader:local';
const profileHash = 'cc3e61cabda6bbc1e53e54d27ba4d55a9d3be829b6dd1a596f4a7b31b1cc7849';
let queue: Promise<unknown> = Promise.resolve();

export async function loadPilot(opens: string | undefined, locks: string | undefined, profile: string) {
  const opensAt = new Date(opens ?? ''), locksAt = new Date(locks ?? '');
  if (!Number.isFinite(opensAt.getTime()) || !Number.isFinite(locksAt.getTime()) || opensAt >= locksAt) throw new Error('Valid pilot opening and cutoff required');
  const dir = 'tier2/r1-kapestart-pos';
  const meta = JSON.parse(await readFile(join('content', dir, 'round.json'), 'utf8'));
  const key = JSON.parse(await readFile(join('private', dir, 'key.json'), 'utf8'));
  if (meta.id !== 't2-r1' || meta.tier !== 2 || meta.round !== 1 || meta.mode !== 'code' || meta.bugCount !== 5 || typeof meta.app !== 'string' || typeof meta.brief !== 'string' || key.id !== meta.id || !Array.isArray(key.bugs) || key.bugs.length !== 5) throw new Error('Invalid pilot content');
  const checks: unknown = key.bugs.map((bug: any) => bug?.check);
  const [html, css, js] = await Promise.all(['index.html', 'style.css', 'script.js'].map(file => readFile(join('content', dir, file), 'utf8')));
  const starter = { html, css, js };
  validateJob(starter, checks);
  return { title: meta.app as string, brief: meta.brief as string, starter, opensAt, locksAt, clock: () => new Date(), grade: (files: CodeFiles) => grade(files, checks, profile) };
}

export function validateJob(files: CodeFiles, checks: unknown): asserts checks is string[] {
  if (!files || !['html', 'css', 'js'].every(key => typeof files[key as keyof CodeFiles] === 'string' && files[key as keyof CodeFiles].length <= 100000) || !Array.isArray(checks) || checks.length !== 5 || !checks.every(c => typeof c === 'string' && c.length > 0 && c.length <= 20000)) throw new Error('Invalid grading job');
}

export function validateResult(output: string): number {
  if (!/^[0-5]\s*$/.test(output)) throw new Error('Invalid grading result');
  return Number(output.trim());
}

export function grade(files: CodeFiles, checks: string[], profile: string): Promise<number> {
  validateJob(files, checks);
  const job = queue.then(() => run(files, checks, profile));
  queue = job.catch(() => {});
  return job;
}

async function run(files: CodeFiles, checks: string[], profile: string): Promise<number> {
  const hash = createHash('sha256').update(await readFile(profile)).digest('hex');
  if (hash !== profileHash) throw new Error('Invalid Chromium seccomp profile');
  const name = `techstart-grade-${randomUUID()}`;
  const args = ['run', '--name', name, '--rm', '-i', '--network', 'none', '--read-only', '--cpus', '1', '--memory', '700m', '--pids-limit', '128', '--cap-drop', 'ALL', '--cap-add', 'SYS_CHROOT', '--security-opt', 'no-new-privileges', '--security-opt', `seccomp=${profile}`, '--tmpfs', '/tmp:rw,nosuid,nodev,size=192m', '--shm-size', '128m', '--user', 'pwuser', '--env', 'HOME=/tmp', image];
  try {
    return await new Promise<number>((resolve, reject) => {
      const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      let output = '', settled = false;
      const finish = (error?: Error, value?: number) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(value as number); };
      const timer = setTimeout(() => { child.kill(); finish(new Error('Grading timed out')); }, 30000);
      child.on('error', () => finish(new Error('Grading worker failed')));
      child.stdout.on('data', chunk => { output += chunk; if (output.length > 100) { child.kill(); finish(new Error('Invalid grading result')); } });
      child.stdin.on('error', () => {});
      child.on('close', code => { if (code !== 0) return finish(new Error('Grading worker failed')); try { finish(undefined, validateResult(output)); } catch { finish(new Error('Invalid grading result')); } });
      child.stdin.end(JSON.stringify({ files, checks }));
    });
  } finally {
    await exec('docker', ['rm', '-f', name], { timeout: 5000, windowsHide: true }).catch(() => {});
  }
}
