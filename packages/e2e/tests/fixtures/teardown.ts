import { readFileSync, rmSync } from 'node:fs';
import { manifestPath } from '../../runtime.js';

export default async function globalTeardown(): Promise<void> {
  const runDir = process.env.MOOO_E2E_RUN_DIR;
  if (!runDir) return;
  try {
    const manifest = JSON.parse(readFileSync(manifestPath(runDir), 'utf8')) as {
      workers?: Array<{ pid?: number }>;
    };
    for (const worker of manifest.workers ?? []) {
      if (!worker.pid) continue;
      try {
        process.kill(-worker.pid, 'SIGKILL');
      } catch {
        try {
          process.kill(worker.pid, 'SIGKILL');
        } catch {
          /* already dead */
        }
      }
    }
  } catch {
    /* manifest missing */
  }
  rmSync(runDir, { recursive: true, force: true });
}
