'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const { findBrowser, read } = require('./probe.cjs');

const tasks = ['matrix','actions','edge','delta','contrast','prefs','stress','lifecycle','pixels','host'];
const hash = name => createHash('sha256').update(read('dist/ciyu-study/' + name)).digest('hex');

async function verify() {
  const parent = path.resolve(process.env.CIYU_VISUAL_OUTPUT || os.tmpdir());
  fs.mkdirSync(parent, { recursive: true });
  const out = fs.mkdtempSync(path.join(parent, 'ciyu-visual-'));
  const writeEnv = (extra) => {
    fs.writeFileSync(path.join(out, 'environment.json'), JSON.stringify({
      timestamp: new Date().toISOString(),
      platform: process.platform,
      arch: process.arch,
      release: os.release(),
      node: process.version,
      ...extra,
    }, null, 2));
  };
  let browser;
  try {
    browser = findBrowser();
  } catch (err) {
    writeEnv({ chromeBin: process.env.CHROME_BIN || null, browserError: err.message });
    throw err;
  }
  let chromeVersion = '';
  try {
    chromeVersion = require('node:child_process').execFileSync(browser, ['--version'], { encoding: 'utf8', timeout: 5000 }).trim();
  } catch {}
  writeEnv({ chromeBin: browser, chromeVersion, scale: '2' });
  const env = { ...process.env, SCALE: '2', CHROME_BIN: browser };
  if (env.CIYU_HOST_CSS) env.CIYU_HOST_CSS = path.resolve(env.CIYU_HOST_CSS);
  const files = ['styles.css', 'main.js'];
  const hashes = files.map(hash);
  const results = {};
  console.log('Visual regression', out);
  let index = 0;
  async function worker() {
    while (index < tasks.length) {
      const task = tasks[index++];
      const file = task + '.cjs';
      const start = Date.now();
      const result = await execFile(process.execPath, [path.join(__dirname,file)], {
        cwd: out, env, timeout: 180000, maxBuffer: 4 * 1024 * 1024,
      }).catch(error => ({ error, stdout: error.stdout, stderr: error.stderr }));
      const {stdout, stderr, error} = result;
      const ok = !error && stdout.trimEnd().endsWith('PASS ' + file);
      const log = [stdout, stderr, error?.message].filter(Boolean).join('\n');
      fs.writeFileSync(path.join(out,task + '.log'),log);
      results[task] = { ok, ms: Date.now() - start };
      console.log(ok ? 'PASS' : 'FAIL', task, results[task].ms + 'ms');
      if (!ok) console.error(log.slice(-1600));
    }
  }
  await Promise.all([worker(),worker()]);
  const changed = files.filter((file,i) => hash(file) !== hashes[i]);
  const failed = tasks.filter(k => !results[k]?.ok);
  fs.writeFileSync(path.join(out,'report.json'), JSON.stringify({
    sha256: Object.fromEntries(files.map((f,i) => [f,hashes[i]])), results, changed,
  },null,2));
  if (failed.length || changed.length) {
    throw Error('Failed probes [' + failed + '], modified artifacts [' + changed + ']. Diagnostics ' + out);
  }
  console.log('Visual checks passed',tasks.length + '/' + tasks.length);
  if (!process.env.CIYU_VISUAL_OUTPUT) fs.rmSync(out,{recursive:true,force:true});
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
