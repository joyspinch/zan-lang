#!/usr/bin/env node
/**
 * Build frontend/admin-ui in Zan embedded SPA mode (VITE_BASE_URL=/ui/) and sync
 * its dist output into one or more Zan.Mvc server projects' wwwroot/ui directory.
 *
 * Cross-platform (macOS / Linux / Windows) replacement for scripts/sync_admin_ui.ps1.
 *
 * Examples:
 *   node scripts/sync_admin_ui.mjs --all-templates
 *   node scripts/sync_admin_ui.mjs --target templates/server/server-iot --skip-build
 *   node scripts/sync_admin_ui.mjs --target /path/to/my-zan-server
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_TEMPLATE_PROJECTS = [
  'templates/server/server-collab',
  'templates/server/server-iot',
  'templates/server/server-licensing'
];

function printUsage() {
  console.log(`Usage: node scripts/sync_admin_ui.mjs [options]

Options:
  --all-templates        Sync dist into all default server templates (${DEFAULT_TEMPLATE_PROJECTS.join(', ')})
  --target <dir>         Sync dist into <dir>/wwwroot/ui (repeatable)
  --skip-build           Skip running 'pnpm run build:zan'
  -h, --help             Show this help message`);
}

function parseArgs(argv) {
  let allTemplates = false;
  let skipBuild = false;
  let showHelp = false;
  const targets = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--all-templates') {
      allTemplates = true;
    } else if (arg === '--skip-build') {
      skipBuild = true;
    } else if (arg === '-h' || arg === '--help') {
      showHelp = true;
    } else if (arg === '--target' || arg === '-t') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error(`Missing directory path after ${arg}`);
      }
      targets.push(next);
      i += 1;
    } else if (arg.startsWith('--target=')) {
      const value = arg.slice('--target='.length).trim();
      if (!value) throw new Error('Empty path in --target=');
      targets.push(value);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { allTemplates, skipBuild, showHelp, targets };
}

function main() {
  const { allTemplates, skipBuild, showHelp, targets: rawTargets } = parseArgs(process.argv.slice(2));
  if (showHelp) {
    printUsage();
    return;
  }

  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(scriptDir, '..');
  const adminUiDir = join(repoRoot, 'frontend', 'admin-ui');
  const distDir = join(adminUiDir, 'dist');

  if (!existsSync(adminUiDir)) {
    throw new Error(`frontend/admin-ui not found at ${adminUiDir}`);
  }

  if (!skipBuild) {
    console.log('[admin-ui] building SPA bundle (pnpm run build:zan)...');
    const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
    const result = spawnSync(pnpmCmd, ['run', 'build:zan'], {
      cwd: adminUiDir,
      stdio: 'inherit'
    });
    if (result.error) {
      throw result.error;
    }
    if (result.status !== 0) {
      throw new Error(`pnpm run build:zan failed with exit code ${result.status}`);
    }
  }

  const indexHtml = join(distDir, 'index.html');
  if (!existsSync(indexHtml)) {
    throw new Error(`AdminUI dist not found at ${distDir} (missing index.html). Run without --skip-build first.`);
  }

  const resolvedTargets = [];
  if (allTemplates) {
    for (const rel of DEFAULT_TEMPLATE_PROJECTS) {
      resolvedTargets.push(join(repoRoot, rel));
    }
  }
  for (const target of rawTargets) {
    const trimmed = target.trim();
    if (!trimmed) continue;
    resolvedTargets.push(isAbsolute(trimmed) ? trimmed : resolve(repoRoot, trimmed));
  }

  if (resolvedTargets.length === 0) {
    console.log(`[admin-ui] build ready at ${distDir} (pass --all-templates or --target <dir> to sync into wwwroot/ui)`);
    return;
  }

  for (const proj of resolvedTargets) {
    if (!existsSync(proj)) {
      throw new Error(`Target project directory does not exist: ${proj}`);
    }
    const dest = join(proj, 'wwwroot', 'ui');
    if (existsSync(dest)) {
      rmSync(dest, { recursive: true, force: true });
    }
    mkdirSync(dest, { recursive: true });
    cpSync(distDir, dest, { recursive: true, force: true });
    console.log(`[admin-ui] synced -> ${dest}`);
  }
}

try {
  main();
} catch (err) {
  console.error(`[admin-ui] error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
