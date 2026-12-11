import { readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, relative } from 'node:path';

export function isolation() {
  const marker = process.env.TRADELAB_TEST_MARKER;
  if (!marker) throw new Error('Run tests through the TradeLab npm test commands.');
  const actualMarker = realpathSync(marker);
  const local = relative(realpathSync(tmpdir()), dirname(actualMarker));
  if (!/^tradelab-test-[A-Za-z0-9_-]+$/.test(local)) throw new Error('Test marker must be in a disposable workspace.');
  const { project, token, ports } = JSON.parse(readFileSync(actualMarker, 'utf8'));
  if (!/^tradelab-test-[a-f0-9]{16}$/.test(project) || !token || token !== process.env.TRADELAB_TEST_TOKEN ||
      ports.api !== 56421 || ports.mail !== 56424 || ports.app !== 56430) {
    throw new Error('Test isolation marker failed validation.');
  }
  const api = 'http://127.0.0.1:56421';
  const mail = 'http://127.0.0.1:56424';
  const app = 'http://127.0.0.1:56430';
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (process.env.NEXT_PUBLIC_SUPABASE_URL !== api || process.env.TRADELAB_TEST_MAIL !== mail ||
      process.env.TRADELAB_TEST_APP !== app || !key || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error('Refusing to use an endpoint outside the disposable test environment.');
  }
  return { api, mail, app, key, workspace: dirname(actualMarker) };
}
