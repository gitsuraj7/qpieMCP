import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AmfDatabase } from './types';
import { createSeedDatabase } from './seed';

// Store local CLI / server data in the user's own home directory by default
// so personal records are never written inside the cloned public Git repo.
const DEFAULT_DATA_DIR = path.join(os.homedir(), '.cairn');
const LEGACY_DATA_DIR = path.join(os.homedir(), '.astra-memory-fabric');
const DATA_DIR = process.env.CAIRN_DATA_DIR || process.env.AMF_DATA_DIR
  ? path.resolve(String(process.env.CAIRN_DATA_DIR || process.env.AMF_DATA_DIR))
  : DEFAULT_DATA_DIR;
const STORE_PATH = path.join(DATA_DIR, 'cairn-store.json');
const LEGACY_STORE_PATH = path.join(LEGACY_DATA_DIR, 'amf-store.json');

export function getStoreLocation(): string {
  return STORE_PATH;
}

export function loadDatabase(): AmfDatabase {
  try {
    const candidate = fs.existsSync(STORE_PATH)
      ? STORE_PATH
      : fs.existsSync(LEGACY_STORE_PATH)
        ? LEGACY_STORE_PATH
        : null;
    if (candidate) {
      const raw = fs.readFileSync(candidate, 'utf-8');
      const parsed = JSON.parse(raw) as AmfDatabase;
      if (parsed && Array.isArray(parsed.namespaces) && Array.isArray(parsed.memories)) {
        return parsed;
      }
    }
  } catch {
    // Fallback safely to deterministic seed database if local file is missing or unreadable
  }
  const seeded = createSeedDatabase();
  saveDatabase(seeded);
  return seeded;
}

export function saveDatabase(db: AmfDatabase): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // Non-fatal in read-only environments; service continues in memory
  }
}

export function resetDatabase(): AmfDatabase {
  const fresh = createSeedDatabase();
  saveDatabase(fresh);
  return fresh;
}
