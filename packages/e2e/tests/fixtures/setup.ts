import { spawn, type ChildProcess, execSync } from 'node:child_process';
import { createWriteStream, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { chromium } from '@playwright/test';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '..', '..', '..', '..');

const NUM_WORKERS = 4;
const API_BASE = 4000;
const VITE_BASE = 4074;

const children: ChildProcess[] = [];
const PID_FILE = '/tmp/mooo-e2e-server-pids.json';

export default async function globalSetup(): Promise<void> {
  // Kill any stale processes on our ports first
  try {
    execSync('kill $(lsof -tiTCP:4000-4003,4074-4077 -sTCP:LISTEN) 2>/dev/null || true', {
      stdio: 'ignore',
    });
  } catch {
    /* ok */
  }
  // Wait for ports to free up
  await new Promise((r) => setTimeout(r, 3000));

  // Clean up stale DB files (in root and packages/server/ since CWD of npm workspace is packages/server)
  for (let i = 0; i < NUM_WORKERS; i++) {
    try {
      const dbBase = 'mooo-e2e-' + i + '.db';
      execSync(
        `rm -f ${join(ROOT_DIR, dbBase)} ${join(ROOT_DIR, dbBase)}-wal ${join(ROOT_DIR, dbBase)}-shm`,
        {
          stdio: 'ignore',
        }
      );
      execSync(
        `rm -f ${join(ROOT_DIR, 'packages', 'server', dbBase)} ${join(ROOT_DIR, 'packages', 'server', dbBase)}-wal ${join(ROOT_DIR, 'packages', 'server', dbBase)}-shm`,
        {
          stdio: 'ignore',
        }
      );
    } catch {
      /* ok */
    }
  }

  // Spawn all servers
  for (let i = 0; i < NUM_WORKERS; i++) {
    const apiPort = API_BASE + i;
    const vitePort = VITE_BASE + i;
    const dbFile = join(ROOT_DIR, 'mooo-e2e-' + i + '.db');

    const apiServer = spawn('npm', ['run', 'dev', '-w', 'packages/server'], {
      cwd: ROOT_DIR,
      detached: true,
      env: {
        ...process.env,
        PORT: String(apiPort),
        SQLITE_FILE: dbFile,
        E2E: 'true',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    apiServer.stdout?.pipe(createWriteStream('/tmp/mooo-e2e-api-' + i + '.log'));
    apiServer.stderr?.pipe(createWriteStream('/tmp/mooo-e2e-api-' + i + '.log'));
    children.push(apiServer);

    const viteServer = spawn('npm', ['run', 'dev', '-w', 'packages/client'], {
      cwd: ROOT_DIR,
      detached: true,
      env: {
        ...process.env,
        VITE_PORT: String(vitePort),
        VITE_API_TARGET: 'http://127.0.0.1:' + apiPort,
        MOOO_VITE_CACHE_DIR: join(tmpdir(), `mooo-e2e-vite-${i}`),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    viteServer.stdout?.pipe(createWriteStream('/tmp/mooo-e2e-vite-' + i + '.log'));
    viteServer.stderr?.pipe(createWriteStream('/tmp/mooo-e2e-vite-' + i + '.log'));
    children.push(viteServer);
  }

  writeFileSync(PID_FILE, JSON.stringify(children.map((c) => c.pid).filter(Boolean)));

  // Wait for all servers to be healthy
  for (let i = 0; i < NUM_WORKERS; i++) {
    await waitForHealth(API_BASE + i, '/api/health', 60000, 'API ' + (API_BASE + i));
    await waitForHealth(VITE_BASE + i, '/', 60000, 'Vite ' + (VITE_BASE + i));
  }

  const browser = await chromium.launch();
  try {
    await Promise.all(
      Array.from({ length: NUM_WORKERS }, async (_, i) => {
        const page = await browser.newPage();
        try {
          await page.goto(`http://127.0.0.1:${VITE_BASE + i}`, { timeout: 60000 });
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
