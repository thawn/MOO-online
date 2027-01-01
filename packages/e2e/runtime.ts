import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const NUM_WORKERS = 4;

const RUN_DIR_ENV = 'MOOO_E2E_RUN_DIR';
const MANIFEST_NAME = 'e2e-manifest.json';

export interface E2eServerInfo {
  index: number;
  port: number;
  pid?: number;
  dbFile: string;
  logFile: string;
}

export interface E2eManifest {
  runDir: string;
  workers: E2eServerInfo[];
}

/** Return (and create if needed) the unique temp directory for this E2E run. */
export function ensureRunDir(): string {
  const existing = process.env[RUN_DIR_ENV];
  if (existing) return existing;
  const runDir = mkdtempSync(join(tmpdir(), 'mooo-e2e-'));
  process.env[RUN_DIR_ENV] = runDir;
  return runDir;
}

export function manifestPath(runDir: string = ensureRunDir()): string {
  return join(runDir, MANIFEST_NAME);
}

export function writeManifest(manifest: E2eManifest): void {
  writeFileSync(manifestPath(manifest.runDir), JSON.stringify(manifest, null, 2));
}

export function readManifest(): E2eManifest {
  const path = manifestPath();
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as E2eManifest;
  } catch (err) {
    throw new Error(`Unable to read E2E manifest at ${path}: ${String(err)}`);
  }
}

export function resolveWorkerPort(parallelIndex: number): number {
  const manifest = readManifest();
  const worker = manifest.workers.find((entry) => entry.index === parallelIndex);
  if (!worker) {
    throw new Error(
      `No E2E server allocated for worker ${parallelIndex} (manifest: ${manifestPath()})`
    );
  }
  return worker.port;
}
