import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, realpath, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const mode = process.argv[2];
if (!['db', 'integration', 'e2e', 'headed', 'all', 'benchmark', 'benchmark-analytics', 'benchmark-lab', 'benchmark-advanced', 'benchmark-backtesting', 'benchmark-calendar', 'benchmark-release', 'benchmark-legacy', 'benchmark-restore', 'benchmark-backup', 'benchmark-csv', 'races', 'navigation', 'session'].includes(mode)) throw new Error('Invalid test suite.');
const beforeJournalPage = mode === 'benchmark' && process.argv[3] === '--before-journal-page';
if (process.argv.length !== (beforeJournalPage ? 4 : 3)) throw new Error('Invalid test runner options.');
const ports = { api: 56421, db: 56422, shadow: 56420, mail: 56424, app: 56430 };
const origin = (port) => 'http://127.0.0.1:' + port;
const safeEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  /^(path|pathext|systemroot|windir|comspec|temp|tmp|tmpdir|home|userprofile|appdata|localappdata|programfiles(?:\(x86\))?|programdata|shell|ci|lang|lc_all|xdg_cache_home|playwright_browsers_path)$/i.test(name),
));
safeEnv.NEXT_TELEMETRY_DISABLED = '1';
const cli = join(root, 'node_modules', 'supabase', 'dist', 'supabase.js');
const next = join(root, 'node_modules', 'next', 'dist', 'bin', 'next');
const playwright = join(root, 'node_modules', '@playwright', 'test', 'cli.js');
const project = 'tradelab-test-' + randomUUID().replaceAll('-', '').slice(0, 16);
const token = randomUUID();
const network = project + '-loopback';
let networkCreated = false;
let workspace;
let app;
let active;
let started = false;
let interrupted = false;
const totalStart = performance.now();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    interrupted = true;
    active?.kill();
  });
}

function command(program, args, { cwd = root, env = safeEnv, capture = false, input } = {}) {
  const child = spawn(program, args, {
    cwd, env, windowsHide: true, timeout: program === 'docker' && args[0] === 'info' ? 30000 : 0,
    stdio: [input ? 'pipe' : 'ignore', capture ? 'pipe' : 'inherit', capture ? 'pipe' : 'inherit'],
  });
  active = child;
  let output = '';
  if (capture) {
    child.stdout.setEncoding('utf8').on('data', (text) => { output += text; });
    child.stderr.resume();
  }
  if (input) {
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  }
  return new Promise((accept, reject) => {
    child.once('error', reject);
    child.once('close', (code) => {
      if (active === child) active = undefined;
      if (code === 0) accept(output);
      else reject(new Error(program + ' ' + args[0] + ' exited with status ' + code));
    });
  });
}

function supabase(args, capture = true) {
  return command(process.execPath, [cli, ...args, '--workdir', workspace], { cwd: workspace, capture });
}

async function timed(label, task) {
  if (interrupted) throw new Error('Test run interrupted.');
  const start = performance.now();
  console.log(label + '…');
  try {
    await task();
    console.log(label + ' passed (' + ((performance.now() - start) / 1000).toFixed(1) + 's)');
  } catch (error) {
    console.error(label + ' failed after ' + ((performance.now() - start) / 1000).toFixed(1) + 's.');
    throw error;
  }
}

async function reserveCheck(port) {
  const server = createServer();
  await new Promise((accept, reject) => {
    server.once('error', () => reject(new Error('Test port ' + port + ' is already in use.')));
    server.listen(port, '127.0.0.1', () => server.close(accept));
  });
}

async function checkWorkspace() {
  const temp = await realpath(tmpdir());
  const actual = await realpath(workspace);
  const local = relative(temp, actual);
  if (!/^tradelab-test-[A-Za-z0-9_-]+$/.test(local)) throw new Error('Refusing to use a non-temporary workspace.');
  const marker = JSON.parse(await readFile(join(workspace, 'isolation.json'), 'utf8'));
  const config = JSON.parse(await readFile(join(workspace, 'supabase', 'config.jsonc'), 'utf8'));
  if (marker.project !== project || marker.token !== token || config.project_id !== project ||
      config.api.port !== ports.api || config.db.port !== ports.db || config.local_smtp.port !== ports.mail ||
      config.db.seed.enabled !== false || config.auth.site_url !== origin(ports.app) || config.remotes) {
    throw new Error('Refusing to use a stack that does not match the isolation marker.');
  }
  const contents = await readdir(join(workspace, 'supabase'));
  if (contents.some((name) => !['config.jsonc', 'migrations', 'templates', '.temp', '.branches'].includes(name))) {
    throw new Error('Unexpected files inside the generated Supabase workspace.');
  }
  for (const metadata of ['.temp', '.branches']) {
    const files = await readdir(join(workspace, 'supabase', metadata)).catch((error) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    if (files.some((name) => /project-ref|linked-project/i.test(name))) throw new Error('Refusing to use a linked project.');
  }
}

async function prepare() {
  const engine = await command('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { capture: true });
  if (!/^(unix|npipe):\/\/\//.test(engine.trim())) throw new Error('Docker must use a local Unix socket or Windows named pipe.');
  await command('docker', ['info', '--format', '{{.ServerVersion}}'], { capture: true }).catch(() => {
    throw new Error('Local Docker is unavailable. Start Docker Desktop with Linux containers and retry.');
  });
  for (const port of Object.values(ports)) await reserveCheck(port);
  workspace = await mkdtemp(join(tmpdir(), 'tradelab-test-'));
  const dir = join(workspace, 'supabase');
  await mkdir(dir);
  await cp(join(root, 'supabase', 'migrations'), join(dir, 'migrations'), {
    recursive: true,
    filter: (source) => !beforeJournalPage || basename(source) !== '202612110001_journal_date_page.sql',
  });
  await cp(join(root, 'supabase', 'templates'), join(dir, 'templates'), { recursive: true });
  const config = {
    project_id: project,
    api: { enabled: true, port: ports.api },
    db: { port: ports.db, shadow_port: ports.shadow, major_version: 17, seed: { enabled: false } },
    local_smtp: { enabled: true, port: ports.mail },
    auth: {
      enabled: true, site_url: origin(ports.app), enable_signup: true, enable_anonymous_sign_ins: false, minimum_password_length: 12,
      ...(mode === 'session' ? { jwt_expiry: 45 } : {}),
      rate_limit: { email_sent: 100, sign_in_sign_ups: 200, token_verifications: 200, token_refresh: 200 },
      email: {
        enabled: true, enable_confirmations: true, max_frequency: '1s',
        secure_password_change: true, require_current_password: true,
        template: {
          confirmation: { subject: 'Confirm your TradeLab email', content_path: './supabase/templates/confirmation.html' },
          recovery: { subject: 'Reset your TradeLab password', content_path: './supabase/templates/recovery.html' },
        },
      },
    },
  };
  await writeFile(join(dir, 'config.jsonc'), JSON.stringify(config, null, 2));
  await writeFile(join(workspace, 'isolation.json'), JSON.stringify({ project, token, ports }), { mode: 0o600 });
  await checkWorkspace();
  await supabase(['config', 'validate']);
  await command('docker', ['network', 'create', '--label', 'tradelab-test=' + project,
    '--opt', 'com.docker.network.bridge.host_binding_ipv4=127.0.0.1', network], { capture: true });
  networkCreated = true;
  started = true;
  await supabase(['start', '--network-id', network, '-x', 'studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgres-meta'])
    .catch(() => { throw new Error('Supabase CLI could not start the disposable stack. Check Docker resources and image downloads.'); });
}

async function status() {
  await checkWorkspace();
  const values = JSON.parse(await supabase(['status', '-o', 'json']));
  const loopback = (value, port, protocol) => {
    const url = new URL(value);
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || Number(url.port) !== port || url.protocol !== protocol) {
      throw new Error('Supabase returned an unexpected endpoint; no tests will run.');
    }
  };
  loopback(values.API_URL, ports.api, 'http:');
  loopback(values.DB_URL, ports.db, 'postgresql:');
  loopback(values.MAILPIT_URL ?? values.INBUCKET_URL, ports.mail, 'http:');
  const key = values.PUBLISHABLE_KEY;
  if (typeof key !== 'string' || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error('Local Supabase did not return a publishable key.');
  }
  for (const [service, internal, port] of [
    ['db', '5432/tcp', ports.db], ['kong', '8000/tcp', ports.api], ['inbucket', '8025/tcp', ports.mail],
  ]) {
    const mapping = await command('docker', ['port', 'supabase_' + service + '_' + project, internal], { capture: true });
    if (mapping.trim() !== '127.0.0.1:' + port) {
      throw new Error('The ' + service + ' port is not bound exclusively to the expected loopback endpoint.');
    }
  }
  const headers = { apikey: key };
  await ready(origin(ports.api) + '/auth/v1/health', headers);
  await ready(origin(ports.api) + '/rest/v1/profiles?select=id', headers, [200, 401, 403]);
  await ready(origin(ports.mail) + '/api/v1/messages');
  return {
    ...safeEnv, TRADELAB_TEST_MARKER: join(workspace, 'isolation.json'), TRADELAB_TEST_TOKEN: token,
    TRADELAB_RESTORE_SECRET: (await command('docker', ['exec','supabase_db_' + project,'psql','-X','-qAt','-U','postgres',
      '-c',"select encode(secret,'hex') from restore_private.signing_key"], {capture:true})).trim(),
    NEXT_PUBLIC_SUPABASE_URL: origin(ports.api), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
    TRADELAB_TEST_MAIL: origin(ports.mail), TRADELAB_TEST_APP: origin(ports.app),
  };
}

async function ready(url, headers = {}, accepted = [200]) {
  const end = Date.now() + 45000;
  while (!interrupted && Date.now() < end) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(2000), redirect: 'manual' });
      await response.body?.cancel();
      if (accepted.includes(response.status)) return;
    } catch { /* Retry only the fixed loopback endpoint. */ }
    await delay(250);
  }
  throw new Error('A local test service did not become ready on port ' + new URL(url).port + '.');
}

async function confirmationReady(env) {
  await checkWorkspace();
  // Auth may deliver the default email before its custom template is loaded.
  // Probe with isolated users so scenario fixtures always receive the configured link.
  for (let attempt = 0; attempt < 5 && !interrupted; attempt++) {
    const email = 'readiness-' + randomUUID() + '@example.test';
    const response = await fetch(origin(ports.api) + '/auth/v1/signup', {
      method: 'POST',
      headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: randomUUID() + 'aA1!' }),
      signal: AbortSignal.timeout(5000), redirect: 'error',
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error('Local Auth could not start a confirmation readiness probe.');

    const lookup = encodeURIComponent('to:' + email + ' subject:"Confirm your TradeLab email"');
    const end = Date.now() + 4000;
    while (!interrupted && Date.now() < end) {
      try {
        const message = await fetch(origin(ports.mail) + '/view/latest.html?query=' + lookup, {
          signal: AbortSignal.timeout(2000), redirect: 'error',
        });
        if (message.ok && (await message.text()).includes(origin(ports.app) + '/auth/confirm?token_hash=')) return;
        if (!message.ok) await message.body?.cancel();
      } catch { /* Retry only the disposable Mailpit endpoint. */ }
      await delay(250);
    }
  }
  throw new Error('Local Auth did not deliver the configured confirmation template.');
}

async function database() {
  await checkWorkspace();
  const container = 'supabase_db_' + project;
  for (const script of ['strategies.sql', 'balance_ledger.sql', 'trade_templates.sql', 'core_invariants.sql', 'core_security.sql', 'analytics.sql', 'backtesting.sql', 'calendar.sql', 'restore.sql', 'csv_export.sql']) {
    await command('docker', ['exec', '-i', container, 'psql', '-X', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], {
      input: await readFile(join(root, 'supabase', 'tests', script)),
    });
  }
  const upgrade = await readFile(join(root, 'supabase', 'tests', 'trade_upgrade.sql'), 'utf8');
  const [bootstrap, remainder] = upgrade.split('-- APPLY BASE MIGRATIONS --');
  const [fixture, assertions] = remainder.split('-- APPLY TRADE MANAGEMENT MIGRATION --');
  const migrations = ['202612090001_profiles_accounts.sql', '202612100001_strategy_builder.sql',
    '202612100002_trading_journal.sql', '202612100003_trade_management.sql', '202612100004_balance_ledger.sql',
      '202612100005_trade_templates.sql', '202612100006_trade_record_retry.sql', '202612110001_journal_date_page.sql',
    '202612110002_analytics_snapshots.sql', '202612150001_analytics_target_details.sql', '202612160001_backtesting_workspace.sql'];
  const [accounts, strategies, journal, management, ledger, templates, tradeRetry, journalPage, analytics, targetDetails, backtesting] = await Promise.all(migrations.map((migration) =>
    readFile(join(root, 'supabase', 'migrations', migration), 'utf8')));
  const psql = ['exec', '-i', container, 'psql', '-X', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'];
  await command('docker', psql, { input: 'create database tradelab_upgrade;' });
  const [accountsTests, journalTests, managementTests, ledgerUpgrade] = await Promise.all(
    ['accounts.sql', 'trades.sql', 'trade_management.sql', 'ledger_upgrade.sql'].map((file) =>
      readFile(join(root, 'supabase', 'tests', file), 'utf8')));
  const lastUpgrade = await readFile(join(root, 'supabase', 'tests', 'template_upgrade.sql'), 'utf8');
  const [presets, finalAssertions] = lastUpgrade.split('-- APPLY RECORD RETRY AND JOURNAL PAGE MIGRATIONS --');
  await command('docker', [...psql, '-d', 'tradelab_upgrade'], {
    input: [bootstrap, accounts, strategies, journal, fixture, management, assertions, 'reset role;',
      accountsTests, journalTests, managementTests,
      "update public.trading_accounts set current_balance = 1250.75 where id = '00000000-0000-4000-8000-000000000102';",
      ledger, ledgerUpgrade, templates, presets, tradeRetry, journalPage, finalAssertions, analytics,
      await readFile(join(root, 'supabase', 'tests', 'analytics_upgrade.sql'), 'utf8'), targetDetails,
      await readFile(join(root, 'supabase', 'tests', 'analytics_target_upgrade.sql'), 'utf8'), backtesting,
      await readFile(join(root, 'supabase', 'tests', 'backtesting_upgrade.sql'), 'utf8'),
      await readFile(join(root, 'supabase', 'migrations', '202612160002_trading_calendar.sql'), 'utf8'),
      await readFile(join(root, 'supabase', 'tests', 'calendar_upgrade.sql'), 'utf8'),
      await readFile(join(root, 'supabase', 'migrations', '202612170001_compact_analytics.sql'), 'utf8'),
      await readFile(join(root, 'supabase', 'tests', 'compact_upgrade.sql'), 'utf8'),
      await readFile(join(root, 'supabase', 'migrations', '202612180001_json_backup.sql'), 'utf8'),
      await readFile(join(root, 'supabase', 'tests', 'backup_upgrade.sql'), 'utf8'),
      await readFile(join(root, 'supabase', 'migrations', '202612210001_json_restore.sql'), 'utf8'),
      await readFile(join(root, 'supabase', 'migrations', '202612220001_restore_posting_order.sql'), 'utf8'),
      await readFile(join(root, 'supabase', 'migrations', '202612220002_csv_export.sql'), 'utf8'),
      await readFile(join(root, 'supabase', 'tests', 'csv_export.sql'), 'utf8'),
      await readFile(join(root, 'supabase', 'tests', 'restore.sql'), 'utf8')].join('\n'),
  });
  const verifier = await compileBackupTool();
  const upgradeBackup = await command('docker', [...psql, '-qAt', '-d', 'tradelab_upgrade'], {
    input: "set role authenticated; set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000101'; select public.export_backup_v1();",
    capture: true,
  });
  await command(process.execPath, [verifier, '--verify-upgrade'], { input: upgradeBackup });
  const remapped = await command(process.execPath, [verifier, '--remap-upgrade'], { input: upgradeBackup, capture:true });
  const roundTrip = await readFile(join(root,'supabase','tests','restore_upgrade.sql'),'utf8');
  await command('docker', [...psql, '-qAt', '-d', 'tradelab_upgrade'], {
    input:roundTrip.replace('-- UPGRADE PAYLOAD --', () => remapped.trim()), capture:true,
  });
  const python = process.platform === 'win32' ? 'python' : 'python3';
  await command(python, ['supabase/tests/strategy_concurrency.py', '--container', container]);
}

async function benchmark() {
  await checkWorkspace();
  const container = 'supabase_db_' + project;
  const psql = ['exec', '-i', container, 'psql', '-X', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'];
  const run = async (file, variables = []) =>
    command('docker', [...psql, ...variables], { input: await readFile(join(root, 'supabase', 'benchmarks', file)) });
  await command('docker', [...psql, '-At'], { input: "select version(), current_setting('shared_buffers');" });
  await run('core_setup.sql');
  const analytics = mode === 'benchmark-analytics';
  const output = join(workspace, 'analytics-benchmark');
  if (analytics) {
    await command(process.execPath, [join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
      '--module', 'commonjs', '--esModuleInterop', '--target', 'es2022', '--types', 'node', '--skipLibCheck',
      '--strict', '--outDir', output, 'scripts/analytics-benchmark.ts']);
    await symlink(join(root, 'node_modules'), join(output, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  }
  let first = 1;
  for (const count of [100, 1000, 10000]) {
    await timed('Seed ' + count + ' synthetic trades', () => run('core_seed.sql', ['-v', 'first=' + first, '-v', 'last=' + count]));
    if (analytics) {
      await run('analytics_measure.sql', ['-qAt', '-v', 'count=' + count]);
      const input = await command('docker', [...psql, '-qAt'], {
        capture: true, input: await readFile(join(root, 'supabase', 'benchmarks', 'analytics_payload.sql')),
      });
      await command(process.execPath, [join(output, 'scripts', 'analytics-benchmark.js'), String(count)], { input });
    } else {
      await run('core_measure.sql', ['-qAt', '-v', 'count=' + count]);
    }
    first = count + 1;
  }
  await run(analytics ? 'analytics_plans.sql' : 'core_plans.sql', ['-U', 'supabase_admin', '-d', 'postgres']);
}

async function benchmarkResearch() {
  await checkWorkspace();
  const container = 'supabase_db_' + project;
  const psql = ['exec', '-i', container, 'psql', '-X', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'];
  const run = async (file, variables = [], capture = false) => command('docker', [...psql, ...variables], {
    input: await readFile(join(root, 'supabase', 'benchmarks', file)), capture,
  });
  const advanced = mode === 'benchmark-advanced';
  const script = advanced ? 'advanced-benchmark' : 'lab-benchmark';
  const output = join(workspace, script);
  await command(process.execPath, [join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
    '--module', 'commonjs', '--esModuleInterop', '--target', 'es2022', '--types', 'node', '--skipLibCheck',
    '--strict', '--outDir', output, 'scripts/' + script + '.ts']);
  await symlink(join(root, 'node_modules'), join(output, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  await command('docker', [...psql, '-At'], { input: "select version(), current_setting('shared_buffers');" });
  await run('core_setup.sql');
  await run('lab_setup.sql');
  let first = 1;
  for (const count of [100, 1000, 10000]) {
    await timed('Seed ' + count + ' synthetic trades per strategy',
      () => run('lab_seed.sql', ['-v', 'first=' + first, '-v', 'last=' + count, '-v', 'advanced=' + advanced]));
    await run('lab_measure.sql', ['-qAt', '-v', 'count=' + count]);
    const input = await run('lab_payload.sql', ['-qAt'], true);
    await command(process.execPath, [join(output, 'scripts', script + '.js')], { input });
    first = count + 1;
  }
}

async function benchmarkBacktesting() {
  const name = mode === 'benchmark-calendar' ? 'calendar' : 'backtesting';
  await checkWorkspace();
  const psql = ['exec', '-i', 'supabase_db_' + project, 'psql', '-X', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'];
  const run = async (file, variables = [], capture = false) => command('docker', [...psql, ...variables], {
    input: await readFile(join(root, 'supabase', 'benchmarks', file)), capture,
  });
  const output = join(workspace, 'backtesting-benchmark');
  await command(process.execPath, [join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
    '--module', 'commonjs', '--esModuleInterop', '--target', 'es2022', '--types', 'node', '--skipLibCheck',
    '--strict', '--outDir', output, 'scripts/' + name + '-benchmark.ts']);
  await symlink(join(root, 'node_modules'), join(output, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  await command('docker', [...psql, '-At'], { input: "select version(), current_setting('shared_buffers');" });
  await run('core_setup.sql');
  await run('backtesting_setup.sql');
  let first = 1;
  for (const count of [100, 1000, 10000]) {
    await timed('Seed ' + count + ' synthetic Backtesting trades', () =>
      run('backtesting_seed.sql', ['-v', 'first=' + first, '-v', 'last=' + count, '-v', 'calendar=' + (name === 'calendar')]));
    await run(name + '_measure.sql', ['-qAt', '-v', 'count=' + count]);
    const input = await run(name + '_payload.sql', ['-qAt'], true);
    await command(process.execPath, [join(output, 'scripts', name + '-benchmark.js')], { input });
    first = count + 1;
  }
}

async function seedDashboardLegacy(env, label = 'dashboard-legacy') {
  await checkWorkspace();
  const prefix = { 'dashboard-legacy': '25', 'research-legacy': '35', 'research-owner': '45', 'backup-api': '55', 'backup-browser': '65', 'restore-api': '75', 'restore-browser': '85' }[label];
  if (!prefix) throw Error('Unknown disposable legacy dataset');
  const legacy = await readFile(join(root, 'supabase', 'tests', 'dashboard_legacy_fixture.sql'), 'utf8');
  const password = 'Tl-' + createHash('sha256').update(token + ':' + label).digest('hex').slice(0, 28) + '!';
  const response = await fetch(origin(ports.api) + '/auth/v1/signup', {
    method: 'POST', headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ email: label + '@example.test', password }),
    signal: AbortSignal.timeout(5000), redirect: 'error',
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error('Disposable dashboard fixture signup failed.');

  await command('docker', ['exec', '-i', 'supabase_db_' + project, 'psql', '-X', '-q', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], {
    input: legacy.replaceAll('dashboard-legacy@example.test', label + '@example.test')
      .replaceAll('00000000-0000-4000-8000-00000000025', '00000000-0000-4000-8000-000000000' + prefix),
    capture: true,
  });
}

async function compileBackupTool(tool = 'backup-benchmark') {
  await checkWorkspace();
  const output = join(workspace, 'backup');
  await command(process.execPath, [join(root,'node_modules','typescript','bin','tsc'), '--module','commonjs',
    '--esModuleInterop','--target','es2022','--types','node','--skipLibCheck','--strict','--outDir',output,'scripts/'+tool+'.ts']);
  await symlink(join(root,'node_modules'), join(output,'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  return join(output,'scripts',tool+'.js');
}

async function benchmarkCsv() {
  const script = await compileBackupTool('csv-benchmark');
  const psql = ['exec','-i','supabase_db_'+project,'psql','-X','-qAt','-U','postgres','-v','ON_ERROR_STOP=1'];
  const sql = await readFile(join(root,'supabase','benchmarks','csv.sql'));
  const seed = await readFile(join(root,'supabase','benchmarks','backup_seed.sql'));
  let first = 1;
  for (const n of [100,1000,10000,20000]) {
    await checkWorkspace();
    await timed('Seed ' + n, () => command('docker',[...psql,'-v','first='+first,'-v','last='+n],{input:seed}));
    for (const kind of ['history','journal','ledger','strategy','calendar','backtesting']) {
      const input = await command('docker',[...psql,'-v','kind='+kind],{input:sql,capture:true});
      await command(process.execPath,[script,kind,String(n)],{input});
    }
    first = n + 1;
  }
}

async function benchmarkBackup() {
  const legacy = mode === 'benchmark-legacy';
  const restore = legacy || mode === 'benchmark-restore';
  const script = await compileBackupTool(legacy ? 'legacy-benchmark' : restore ? 'restore-benchmark' : 'backup-benchmark');
  const sql = async (name, first, last, capture = false) => command('docker',
    ['exec','-i','supabase_db_' + project,'psql','-X','-qAt','-U','postgres','-v','ON_ERROR_STOP=1','-v','first='+first,'-v','last='+last],
    { input: await readFile(join(root,'supabase','benchmarks','backup_'+name+'.sql')), capture });
  let first = 1;
  for (const n of [100,1000,10000,20000]) {
    if (!legacy) await timed('Seed ' + n, () => sql('seed',first,n));
    if (!restore) await sql('measure',first,n);
    const input = legacy ? undefined : await sql('payload',first,n,true);
    if (!restore) await command(process.execPath,[script],{input});
    else {
      const output = await command(process.execPath,legacy?[script,String(n),'--pipe']:[script],{input,capture:true});
      const [metrics, payload] = output.trimEnd().split('\n');
      const stats = JSON.parse(metrics);
      console.log(JSON.stringify(stats));
      if (payload) {
        await checkWorkspace();
        const measure = await readFile(join(root,'supabase','benchmarks','restore.sql'),'utf8');
        const result = await command('docker',['exec','-i','supabase_db_'+project,'psql','-X','-qAt','-U','postgres','-v','ON_ERROR_STOP=1'],
          {input:measure.replace('-- PAYLOAD --',()=>payload),capture:true});
        const samples = result.trim().split('\n').map(line => line.split('|').map(Number)).slice(1);
        for (const [index,label] of ['Transaction including validation','Independent reconciliation'].entries()) {
          const values = samples.map(sample=>sample[index]).sort((a,b)=>a-b);
          if (values.length!==5 || !values.every(Number.isFinite)) throw Error('Missing restore timings');
          console.log(label + ' ms median ' + values[2] + ' p95 ' + values[4]);
        }
      }
    }
    first = n + 1;
  }
}

async function benchmarkRelease(env) {
  await checkWorkspace();
  await seedDashboardLegacy(env);
  const output = join(workspace, 'release');
  await command(process.execPath, [join(root,'node_modules','typescript','bin','tsc'), '--module','commonjs',
    '--esModuleInterop','--target','es2022','--types','node','--skipLibCheck','--strict','--outDir',output,'scripts/release-benchmark.ts']);
  await symlink(join(root,'node_modules'), join(output,'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const sql = async (name, first, count, capture = false) => command('docker',
    ['exec','-i','supabase_db_' + project,'psql','-X','-qAt','-U','postgres','-v','ON_ERROR_STOP=1','-v','first='+first,'-v','count='+count,'-v','last='+count],
    { input: await readFile(join(root,'supabase','benchmarks','release_'+name+'.sql')), capture });
  await startApp(env);
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(origin(ports.app) + '/login');
    await page.getByLabel('Email').fill('dashboard-legacy@example.test');
    await page.getByLabel('Password',{exact:true}).fill('Tl-' + createHash('sha256').update(token + ':dashboard-legacy').digest('hex').slice(0,28) + '!');
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.waitForURL(origin(ports.app) + '/dashboard');
    let first = 1;
    for (const n of [100,1000,10000,20000]) {
      await timed('Seed ' + n, () => sql('seed',first,n));
      await sql('measure',first,n);
      const input = await sql('payload',first,n,true);
      await command(process.execPath,[join(output,'scripts','release-benchmark.js')],{input});
      const timings = [];
      for(let i=0;i<=5;i++){
        const start = performance.now();
        const response = await page.goto(origin(ports.app) + '/dashboard/calendar?account=00000000-0000-4000-8000-000000000370&month=2024-01&day=2024-01-02');
        await page.getByRole('region',{name:'Selected trading day'}).waitFor();
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const render = performance.now()-start;
        if(!response.ok() || !response.headers()['cache-control']?.includes('no-store')) throw Error('Unexpected private response');
        if(i) timings.push(await page.evaluate(render => {
          const nav = performance.getEntriesByType('navigation')[0];
          return {http:nav.responseEnd-nav.requestStart,render,html:nav.decodedBodySize};
        },render));
      }
      for(const field of ['http','render','html']){
        const values = timings.map(t=>t[field]).sort((a,b)=>a-b);
        console.log(JSON.stringify({n,field,median:values[2].toFixed(2),p95:(.2*values[3]+.8*values[4]).toFixed(2)}));
      }
      first=n+1;
    }
    await sql('limits',1,20000);
  } finally { await browser.close(); }
}

async function startApp(env) {
  const cwd = join(workspace, 'app');
  await mkdir(cwd);
  for (const item of ['src', 'package.json', 'tsconfig.json', 'next.config.ts', 'postcss.config.mjs']) {
    await cp(join(root, item), join(cwd, item), { recursive: true });
  }
  await symlink(join(root, 'node_modules'), join(cwd, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  await timed('Isolated Next.js build', () => command(process.execPath, [next, 'build', '--webpack'], { cwd, env }));
  app = spawn(process.execPath, [next, 'start', '-H', '127.0.0.1', '-p', String(ports.app)], {
    cwd, env, windowsHide: true, stdio: 'ignore',
  });
  app.on('error', () => {});
  await ready(origin(ports.app) + '/login');
}

async function browser(env) {
  await startApp(env);
  const projectName = mode === 'session' ? 'session' : 'e2e';
  await command(process.execPath, [playwright, 'test', '--project=' + projectName, ...(mode === 'navigation' ? ['--grep', 'legacy calendar filter', '--repeat-each=10'] : []), ...(mode === 'headed' ? ['--headed'] : [])], { env });
}

try {
  if (mode === 'all') {
    for (const name of ['lint', 'type-check', 'test:unit', 'build']) {
      const env = {
        ...safeEnv, NEXT_PUBLIC_SUPABASE_URL: origin(ports.api), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
      };
      await timed(name, () => command(process.execPath, [resolve(process.env.npm_execpath), 'run', name], { env }));
    }
  }
  await timed('Disposable Supabase startup', prepare);
  const env = await status();
  if (mode === 'benchmark-csv') await timed(mode, benchmarkCsv);
  if (['benchmark-backup','benchmark-restore','benchmark-legacy'].includes(mode)) await timed(mode, benchmarkBackup);
  if (mode === 'benchmark-release') {
    await confirmationReady(env);
    await timed('Analytics release benchmark', () => benchmarkRelease(env));
  }
  if (mode === 'db' || mode === 'all') await timed('Database regressions', database);
  if (mode === 'benchmark') await timed('Core performance baseline', benchmark);
  if (mode === 'benchmark-analytics') await timed('Analytics performance baseline', benchmark);
  if (mode === 'benchmark-lab') await timed('Strategy Lab performance baseline', benchmarkResearch);
  if (mode === 'benchmark-advanced') await timed('Advanced Analytics performance baseline', benchmarkResearch);
  if (mode === 'benchmark-backtesting') await timed('Backtesting performance baseline', benchmarkBacktesting);
  if (mode === 'benchmark-calendar') await timed('Trading Calendar performance baseline', benchmarkBacktesting);
  if (['all', 'integration', 'e2e', 'headed', 'races', 'navigation', 'session'].includes(mode)) await timed('Local Auth confirmation readiness', () => confirmationReady(env));
  if (['integration', 'all'].includes(mode)) await timed('Restore API history', () => seedDashboardLegacy(env, 'restore-api'));
  if (['e2e', 'headed', 'all'].includes(mode)) await timed('Restore browser history', () => seedDashboardLegacy(env, 'restore-browser'));
  if (['integration', 'all'].includes(mode)) await timed('Backup API history', () => seedDashboardLegacy(env, 'backup-api'));
  if (['e2e', 'headed', 'all'].includes(mode)) await timed('Backup browser history', () => seedDashboardLegacy(env, 'backup-browser'));
  if (['integration', 'all'].includes(mode)) await timed('Research account history', () => seedDashboardLegacy(env, 'research-owner'));
  if (['integration', 'all', 'races'].includes(mode)) {
    const args = ['test', '--project=integration'];
    if (mode === 'races') args.push('--grep', '@race', '--repeat-each=3');
    await timed('Real Supabase API integration', () => command(process.execPath, [playwright, ...args], { env }));
  }
  if (['e2e', 'headed', 'all', 'navigation'].includes(mode)) await timed('Disposable dashboard fixture', () => seedDashboardLegacy(env));
  if (['e2e', 'headed', 'all'].includes(mode)) await timed('Disposable legacy settlement fixture', () => seedDashboardLegacy(env, 'research-legacy'));
  if (['e2e', 'headed', 'all', 'navigation', 'session'].includes(mode)) await timed('Browser scenarios', () => browser(env));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Test infrastructure failed.');
  process.exitCode = 1;
} finally {
  if (app && app.exitCode === null) {
    const exited = new Promise((accept) => app.once('exit', accept));
    app.kill();
    await Promise.race([exited, delay(5000, undefined, { ref: false })]);
  }
  let canRemove = !started;
  if (started) {
    try {
      await checkWorkspace();
      await supabase(['stop', '--project-id', project, '--no-backup']);
      canRemove = true;
    } catch {
      console.error('Test stack cleanup failed. Inspect only the generated project ' + project + '.');
      process.exitCode = 1;
    }
  }
  if (networkCreated && canRemove) {
    try {
      await checkWorkspace();
      const names = await command('docker', ['network', 'ls', '--filter', 'label=tradelab-test=' + project, '--format', '{{.Name}}'], { capture: true });
      if (names.trim() === network) await command('docker', ['network', 'rm', network], { capture: true });
      else if (names.trim()) throw new Error('Unexpected labeled Docker network.');
    } catch {
      console.error('Test network cleanup failed for ' + network + '.');
      process.exitCode = 1;
    }
  }
  if (workspace && canRemove) {
    const temp = await realpath(tmpdir());
    const local = relative(temp, await realpath(workspace));
    if (/^tradelab-test-[A-Za-z0-9_-]+$/.test(local)) await rm(workspace, { recursive: true, force: true });
  }
  console.log('Elapsed: ' + ((performance.now() - totalStart) / 1000).toFixed(1) + 's.');
}
