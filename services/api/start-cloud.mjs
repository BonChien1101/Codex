import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { platform, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../..');

process.env.NOTI_AUTH_PROVIDER ||= 'mock';
process.env.NOTI_AFFILIATE_RETURN_POLICY ||= 'carry-debt';

async function locateEmbeddedPgBinDir() {
  const scopeDir = join(repoRoot, 'node_modules', '@embedded-postgres');
  if (!existsSync(scopeDir)) {
    throw new Error('Missing @embedded-postgres binary package in node_modules.');
  }
  const exeSuffix = platform() === 'win32' ? '.exe' : '';
  for (const pkg of readdirSync(scopeDir)) {
    const binDir = join(scopeDir, pkg, 'native', 'bin');
    const postgresBin = join(binDir, `postgres${exeSuffix}`);
    const pgCtlBin = join(binDir, `pg_ctl${exeSuffix}`);
    const initdbBin = join(binDir, `initdb${exeSuffix}`);
    if (!existsSync(binDir)) continue;

    // Rehydrate stripped symlinks on Linux/macOS tarballs if needed
    const symlinksHelper = join(
      repoRoot,
      'node_modules',
      'embedded-postgres',
      'dist',
      'symlinks.js',
    );
    if (existsSync(symlinksHelper) && existsSync(postgresBin)) {
      const { ensureSymlinks } = await import(pathToFileURL(symlinksHelper).href);
      await ensureSymlinks(postgresBin, true);
    }

    for (const dir of [binDir, join(scopeDir, pkg, 'native', 'lib')]) {
      if (!existsSync(dir)) continue;
      for (const file of readdirSync(dir)) {
        try {
          chmodSync(join(dir, file), 0o755);
        } catch {
          // Ignore chmod on Windows or read-only files.
        }
      }
    }

    if (existsSync(pgCtlBin) && existsSync(initdbBin)) {
      return { binDir, pgCtlBin, initdbBin };
    }
  }
  throw new Error('Could not find pg_ctl and initdb in @embedded-postgres.');
}

async function ensureDatabase() {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0) {
    console.log('Using configured DATABASE_URL.');
    return;
  }

  console.log('No DATABASE_URL configured; booting self-contained PostgreSQL 17...');
  const { binDir, pgCtlBin, initdbBin } = await locateEmbeddedPgBinDir();
  const pgPort = Number(process.env.EMBEDDED_PG_PORT) || 15432;
  const dbDir = process.env.EMBEDDED_PG_DIR || join(tmpdir(), 'noti-cloud-pgdata');
  const pgLog = join(tmpdir(), `noti-cloud-pg-${pgPort}.log`);
  const pgUser = 'noti';
  const libDir = resolve(binDir, '../lib');
  const childEnv = {
    ...process.env,
    LC_ALL: 'C',
    LANG: 'C',
    ...(platform() === 'linux'
      ? { LD_LIBRARY_PATH: `${libDir}${process.env.LD_LIBRARY_PATH ? `:${process.env.LD_LIBRARY_PATH}` : ''}` }
      : {}),
  };

  if (!existsSync(join(dbDir, 'PG_VERSION'))) {
    mkdirSync(dbDir, { recursive: true });
    execFileSync(
      initdbBin,
      ['-D', dbDir, '-A', 'trust', '-U', pgUser, '--no-locale', '--encoding=UTF8'],
      { env: childEnv, stdio: 'inherit' },
    );
  }

  let alreadyRunning = false;
  try {
    execFileSync(pgCtlBin, ['status', '-D', dbDir], { env: childEnv, stdio: 'ignore' });
    alreadyRunning = true;
  } catch {
    alreadyRunning = false;
  }

  if (!alreadyRunning) {
    const socketOpt = platform() === 'win32' ? '' : ` -k ${tmpdir()}`;
    try {
      execFileSync(
        pgCtlBin,
        [
          'start',
          '-D',
          dbDir,
          '-l',
          pgLog,
          '-w',
          '-o',
          `-p ${pgPort} -h 127.0.0.1${socketOpt} -c shared_buffers=32MB -c max_connections=25`,
        ],
        { env: childEnv, stdio: 'inherit' },
      );
    } catch (err) {
      if (existsSync(pgLog)) {
        console.error('--- Embedded PostgreSQL startup log ---');
        console.error(readFileSync(pgLog, 'utf8'));
      }
      throw err;
    }
  }

  const stopPg = () => {
    try {
      execFileSync(pgCtlBin, ['stop', '-D', dbDir, '-m', 'fast', '-w'], {
        env: childEnv,
        stdio: 'ignore',
      });
    } catch {
      // Ignore if already stopped.
    }
  };
  process.once('SIGINT', stopPg);
  process.once('SIGTERM', stopPg);

  process.env.DATABASE_URL = `postgresql://${pgUser}@127.0.0.1:${pgPort}/postgres`;
  console.log(`Embedded PostgreSQL ready on 127.0.0.1:${pgPort}`);
}

function runNodeScript(scriptRelPath, args = []) {
  execFileSync(process.execPath, [join(repoRoot, scriptRelPath), ...args], {
    cwd: repoRoot,
    env: process.env,
    stdio: 'inherit',
  });
}

await ensureDatabase();
runNodeScript('node_modules/node-pg-migrate/bin/node-pg-migrate.js', [
  'up',
  '--migrations-dir',
  'services/api/migrations',
]);
runNodeScript('build/backend/api/seed-home.js');
await import('../../build/backend/api/main.js');
