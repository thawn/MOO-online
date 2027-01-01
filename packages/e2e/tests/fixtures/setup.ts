import { spawn, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, openSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import http from 'node:http';
import { chromium } from '@playwright/test';
import { NUM_WORKERS, ensureRunDir, writeManifest, type E2eServerInfo } from '../../runtime.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '..', '..', '..', '..');

const SERVER_ENTRY = join(ROOT_DIR, 'packages', 'server', 'dist', 'index.js');
const CLIENT_DIST_DIR = join(ROOT_DIR, 'packages', 'client', 'dist');

const children: ChildProcess[] = [];

function allocateFreePorts(count: number): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const servers: net.Server[] = [];
    const ports: number[] = [];
    let pending = count;

    const fail = (err: Error) => {
      for (const server of servers) server.close();
      reject(err);
    };

    for (let i = 0; i < count; i++) {
      const server = net.createServer();
      servers.push(server);
      server.once('error', fail);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (address && typeof address === 'object') ports.push(address.port);
        pending--;
        if (pending === 0) {
          Promise.all(servers.map((s) => new Promise<void>((done) => s.close(() => done())))).then(
            () => resolve(ports)
          );
        }
      });
    }
  });
}

function killSpawned(): void {
  for (const child of children) {
    if (!child.pid) continue;
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        /* already dead */
      }
    }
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

  const runDir = ensureRunDir();
  const ports = await allocateFreePorts(NUM_WORKERS);
  const workers: E2eServerInfo[] = [];

  try {
    for (let i = 0; i < NUM_WORKERS; i++) {
      const port = ports[i];
      const dbFile = join(runDir, `mooo-e2e-${i}.db`);
      const logFile = join(runDir, `server-${i}.log`);

      // One file descriptor / log destination for both stdout and stderr.
      const logFd = openSync(logFile, 'a');
      let apiServer: ChildProcess;
      try {
        apiServer = spawn(process.execPath, [SERVER_ENTRY], {
          cwd: ROOT_DIR,
          detached: true,
          env: {
            ...process.env,
            PORT: String(port),
            SQLITE_FILE: dbFile,
            E2E: 'true',
            CLIENT_DIST_DIR,
          },
          stdio: ['ignore', logFd, logFd],
        });
      } finally {
        closeSync(logFd);
      }
      children.push(apiServer);
      workers.push({ index: i, port, pid: apiServer.pid, dbFile, logFile });
    }

    writeManifest({ runDir, workers });
    mark('servers spawned');

    await Promise.all(
      workers.map((worker) =>
        waitForHealth(worker.port, '/api/health', 60000, 'API ' + worker.port)
      )
    );
    mark('servers healthy');

    const browser = await chromium.launch();
    try {
      await Promise.all(
        workers.map(async (worker) => {
          const page = await browser.newPage();
          try {
            await page.goto(`http://127.0.0.1:${worker.port}`, { timeout: 60000 });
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
  } catch (err) {
    killSpawned();
    rmSync(runDir, { recursive: true, force: true });
    throw err;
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
