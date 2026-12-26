const { execFileSync } = require('node:child_process');
const { existsSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { isAbsolute, join } = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');

function findChrome(options = {}) {
  const envBin = process.env.CHROME_BIN;
  if (envBin) {
    if (!isAbsolute(envBin) || !existsSync(envBin)) {
      throw new Error(`Invalid CHROME_BIN (${envBin}). Set CHROME_BIN to an absolute executable path.`);
    }
    return envBin;
  }
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
      .filter(Boolean)
      .flatMap(base => [
        join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        join(base, 'Chromium', 'Application', 'chrome.exe'),
      ]),
  ];
  const found = candidates.find(p => existsSync(p));
  if (!found && options.requireBrowser !== false) {
    throw new Error('Visual gate requires Chrome/Chromium. Set CHROME_BIN to an absolute executable path.');
  }
  return found || null;
}

function dumpChrome(chrome, url, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ciyu-browser-'));
  try {
    return execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--disable-background-networking', '--use-mock-keychain', '--password-store=basic',
      '--disable-features=MacKeychainMigration', '--host-resolver-rules=MAP * ~NOTFOUND',
      '--user-data-dir=' + dir, '--dump-dom', url,
    ], { encoding: 'utf8', timeout: options.timeout || 30000, maxBuffer: options.maxBuffer || 32 * 1024 * 1024 });
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

function dumpChromeHtml(chrome, html, options = {}) {
  const htmlDir = mkdtempSync(join(tmpdir(), options.prefix || 'ciyu-html-'));
  try {
    const htmlPath = join(htmlDir, options.filename || 'probe.html');
    writeFileSync(htmlPath, String(html ?? ''), 'utf8');
    return dumpChrome(chrome, pathToFileURL(htmlPath).href, options);
  } finally {
    rmSync(htmlDir, { recursive: true, force: true, maxRetries: 5 });
  }
}

exports.findChrome = findChrome;
exports.dumpChrome = dumpChrome;
exports.dumpChromeHtml = dumpChromeHtml;
