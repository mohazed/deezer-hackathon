// POST /api/coach-lines (CONTRACT.md Revision 3, lane 2). Registered by vite.config.ts (lane 4).
// body {coachId, prompt} -> Claude writes the coach's lines from the custom prompt (voice/write_lines.py),
// then voice/build_coaches.py renders them (Gradium when GRADIUM_API_KEY is set, else macOS `say`)
// into web/public/audio/coaches/custom-<hash>/. Returns {voiceUrl}. Without ANTHROPIC_API_KEY: 501.
// Node built-ins only.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Result = { status: number; json: unknown };

function projectRoot(): string {
  const candidates: string[] = [];
  try {
    candidates.push(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'));
  } catch {
    /* bundled config without a file url */
  }
  candidates.push(resolve(process.cwd(), '..'), process.cwd());
  return candidates.find((c) => existsSync(join(c, 'voice', 'build_coaches.py'))) ?? candidates[0];
}

const inflight = new Map<string, Promise<Result>>();

function run(cmd: string, args: string[], cwd: string, timeoutMs: number): Promise<{ code: number; out: string }> {
  return new Promise((res) => {
    const child = spawn(cmd, args, { cwd, env: process.env });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      res({ code: code ?? 1, out });
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      res({ code: 1, out: String(e) });
    });
  });
}

export default async function handle(body: { coachId?: string; prompt?: string; probe?: boolean }): Promise<Result> {
  if (body?.probe) return { status: 200, json: { available: !!process.env.ANTHROPIC_API_KEY } };
  const coachId = String(body?.coachId ?? '').replace(/[^a-z0-9-]/gi, '');
  const prompt = String(body?.prompt ?? '').slice(0, 2000);
  if (!coachId || !prompt.trim()) return { status: 400, json: { error: 'coachId and prompt are required' } };
  if (!process.env.ANTHROPIC_API_KEY) {
    return { status: 501, json: { error: 'ANTHROPIC_API_KEY not set: using the preset coach voice' } };
  }
  const hash = createHash('sha1').update(`${coachId}\n${prompt}`).digest('hex').slice(0, 10);
  const outId = `custom-${hash}`;
  const root = projectRoot();
  const voiceUrl = `/audio/coaches/${outId}/voice.json`;
  if (existsSync(join(root, 'web', 'public', 'audio', 'coaches', outId, 'voice.json'))) {
    return { status: 200, json: { voiceUrl, cached: true } };
  }
  const running = inflight.get(outId);
  if (running) return running;
  const job = (async (): Promise<Result> => {
    const work = join(root, 'voice', 'raw', 'coaches', 'custom');
    mkdirSync(work, { recursive: true });
    const promptFile = join(work, `${outId}.prompt.txt`);
    writeFileSync(promptFile, prompt, 'utf8');
    const python = existsSync(join(root, 'voice', '.venv', 'bin', 'python'))
      ? join(root, 'voice', '.venv', 'bin', 'python')
      : 'python3';
    const r = await run(
      python,
      ['voice/write_lines.py', '--coach', coachId, '--prompt-file', promptFile, '--out', join(work, `${outId}.json`),
        '--render', '--out-id', outId],
      root,
      180_000,
    );
    if (r.code !== 0) {
      console.error('[coach-lines] failed:', r.out.slice(-2000));
      return { status: 502, json: { error: 'coach generation failed', detail: r.out.slice(-500) } };
    }
    return { status: 200, json: { voiceUrl, generated: true } };
  })();
  inflight.set(outId, job);
  try {
    return await job;
  } finally {
    inflight.delete(outId);
  }
}
