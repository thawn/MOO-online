import { execSync } from 'node:child_process';
import { readFileSync, unlinkSync } from 'node:fs';

const PID_FILE = '/tmp/mooo-e2e-server-pids.json';

export default async function globalTeardown(): Promise<void> {
  try {
    const pids = JSON.parse(readFileSync(PID_FILE, 'utf8')) as number[];
    for (const pid of pids) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        /* already dead */
      }
    }
    unlinkSync(PID_FILE);
  } catch {
    /* no pid file */
  }

  // Fallback cleanup for any stale listeners on dedicated E2E ports.
  try {
    execSync('kill -9 $(lsof -tiTCP:4000-4003,4074-4077 -sTCP:LISTEN) 2>/dev/null || true', {
      stdio: 'ignore',
    });
  } catch {
    /* ok */
  }
}
