import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import type { MemoryRecord } from './types';
import { redactSecrets } from './security';

const execFileAsync = promisify(execFile);

const GENIFFY_BIN = path.resolve(process.cwd(), 'node_modules/geniffy-cli/bin/geniffy.mjs');

export interface GeniffyStatus {
  installed: boolean;
  version: string;
  authenticated: boolean;
  mode: 'api_key' | 'cli_session' | 'unauthenticated';
  identity: string | null;
  setupCommand: string;
}

async function runGeniffy(args: string[]): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(process.execPath, [GENIFFY_BIN, ...args], {
    timeout: 12000,
    env: process.env,
  });
}

export async function getGeniffyStatus(): Promise<GeniffyStatus> {
  const hasApiKey = Boolean(process.env.GENIFFY_API_KEY?.trim());
  try {
    const { stdout } = await runGeniffy(['whoami', '--json']);
    const parsed = JSON.parse(stdout || '{}') as { email?: string; user?: string; id?: string; authenticated?: boolean };
    const identity = parsed.email || parsed.user || parsed.id || null;
    const authenticated = Boolean(hasApiKey || parsed.authenticated || identity);
    return {
      installed: true,
      version: '0.2.1',
      authenticated,
      mode: hasApiKey ? 'api_key' : authenticated ? 'cli_session' : 'unauthenticated',
      identity,
      setupCommand: 'npx geniffy-cli setup',
    };
  } catch {
    return {
      installed: true,
      version: '0.2.1',
      authenticated: hasApiKey,
      mode: hasApiKey ? 'api_key' : 'unauthenticated',
      identity: hasApiKey ? 'GENIFFY_API_KEY' : null,
      setupCommand: 'npx geniffy-cli setup',
    };
  }
}

export async function previewGeniffySetup(): Promise<string> {
  const { stdout, stderr } = await runGeniffy(['setup', '--dry-run']);
  return (stdout || stderr || '').trim();
}

export async function pushSharedMemoriesToGeniffy(
  namespaceName: string,
  memories: MemoryRecord[],
): Promise<{ pushed: number; skippedPrivate: number; results: Array<{ id: string; title: string; ok: boolean; error?: string }> }> {
  const shared = memories.filter((m) => m.status === 'active' && m.visibility !== 'private');
  const skippedPrivate = memories.filter((m) => m.visibility === 'private').length;
  const results: Array<{ id: string; title: string; ok: boolean; error?: string }> = [];

  for (const mem of shared.slice(0, 10)) {
    const clean = redactSecrets(mem.content).sanitizedText;
    try {
      await runGeniffy(['add', clean, '--title', mem.title, '--project', namespaceName, '--json']);
      results.push({ id: mem.id, title: mem.title, ok: true });
    } catch (err) {
      results.push({
        id: mem.id,
        title: mem.title,
        ok: false,
        error: err instanceof Error ? err.message : 'Geniffy CLI error',
      });
    }
  }

  return {
    pushed: results.filter((r) => r.ok).length,
    skippedPrivate,
    results,
  };
}

export async function searchGeniffyMemories(query: string): Promise<unknown> {
  const { stdout } = await runGeniffy(['search', query, '--limit', '5', '--json']);
  try {
    return JSON.parse(stdout || '[]');
  } catch {
    return { raw: stdout };
  }
}
