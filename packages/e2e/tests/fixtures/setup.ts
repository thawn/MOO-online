import { spawn, type ChildProcess, execSync } from 'node:child_process';
import { createWriteStream, existsSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { chromium } from '@playwright/test';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '..', '..', '..', '..');

const NUM_WORKERS = 4;
const API_BASE = 4000;
const SERVER_ENTRY = join(ROOT_DIR, 'packages', 'server', 'dist', 'index.js');
const CLIENT_DIST_DIR = join(ROOT_DIR, 'packages', 'client', 'dist');

const children: ChildProcess[] = [];
const PID_FILE = '/tmp/mooo-e2e-server-pids.json';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function portsBusy(): boolean {
  try {
    const out = execSync('lsof -tiTCP:4000-4003,4074-4077 -sTCP:LISTEN 2>/dev/null || true', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.trim().length > 0;
  } catch {
    return false;
  }
}

export default async function globalSetup(): Promise<void> {
  if (!existsSync(SERVER_ENTRY) || !existsSync(CLIENT_DIST_DIR)) {
    throw new Error('E2E tests require built server and client. Run `npm run build` first.');
  }

  const start = Date.now();
  const mark = (phase: string) => {
    console.log(`[e2e-setup] ${phase}: ${Date.now() - start}ms`);
  };

  // Kill any stale processes on our ports first
  try {
    execSync('kill $(lsof -tiTCP:4000-4003,4074-4077 -sTCP:LISTEN) 2>/dev/null || true', {
      stdio: 'ignore',
    });
  } catch {
    /* ok */
  }
  // Wait for ports to free up
  const freeDeadline = Date.now() + 5000;
  while (Date.now() < freeDeadline && portsBusy()) {
    await sleep(100);
  }
  mark('ports ready');

  // Clean up stale DB files (in root and packages/server/ since CWD of npm workspace is packages/server)
  for (let i = 0; i < NUM_WORKERS; i++) {
    const dbBase = 'mooo-e2e-' + i + '.db';
    for (const dir of [ROOT_DIR, join(ROOT_DIR, 'packages', 'server')]) {
      for (const suffix of ['', '-wal', '-shm']) {
        rmSync(join(dir, dbBase + suffix), { force: true });
      }
    }
  }

  // Spawn all API servers (each also serves the built client bundle)
  for (let i = 0; i < NUM_WORKERS; i++) {
    const apiPort = API_BASE + i;
    const dbFile = join(ROOT_DIR, 'mooo-e2e-' + i + '.db');

    const apiServer = spawn(process.execPath, [SERVER_ENTRY], {
      cwd: ROOT_DIR,
      detached: true,
      env: {
        ...process.env,
        PORT: String(apiPort),
        SQLITE_FILE: dbFile,
        E2E: 'true',
        CLIENT_DIST_DIR,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    apiServer.stdout?.pipe(createWriteStream('/tmp/mooo-e2e-api-' + i + '.log'));
    apiServer.stderr?.pipe(createWriteStream('/tmp/mooo-e2e-api-' + i + '.log'));
    children.push(apiServer);
  }

  writeFileSync(PID_FILE, JSON.stringify(children.map((c) => c.pid).filter(Boolean)));
  mark('servers spawned');

  // Wait for all servers to be healthy
  await Promise.all(
    Array.from({ length: NUM_WORKERS }, (_, i) =>
      waitForHealth(API_BASE + i, '/api/health', 60000, 'API ' + (API_BASE + i))
    )
  );
  mark('servers healthy');

  // Warm up client bundles once across all workers
  const browser = await chromium.launch();
  try {
    await Promise.all(
      Array.from({ length: NUM_WORKERS }, async (_, i) => {
        const page = await browser.newPage();
        try {
          await page.goto(`http://127.0.0.1:${API_BASE + i}`, { timeout: 60000 });
          await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
            timeout: 60000,
          });
        } finally {
          await page.close();
        }
      })
    );
  } finally {
    await browser.close();
  }
  mark('client warmed up');
}

function waitForHealth(port: number, path: string, timeout: number, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeout;
    function tryConnect() {
      if (Date.now() >= deadline) {
        reject(new Error(name + ' did not start in ' + timeout + 'ms'));
        return;
      }
      const req = http.get('http://127.0.0.1:' + port + path, (res) => {
        res.resume();
        if (!(res.statusCode && res.statusCode < 400)) {
          setTimeout(tryConnect, 500);
        } else {
          resolve();
        }
      });
      req.on('error', () => setTimeout(tryConnect, 500));
      req.setTimeout(5000, () => {
        req.destroy();
        setTimeout(tryConnect, 1000);
      });
    }
    tryConnect();
  });
}
