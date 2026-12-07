const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const RELEASE_API = 'https://api.github.com/repos/satsvi97/stellaria/releases/tags/nightly';
const ZIP_NAME = 'Stellaria-win32-x64.zip';

function releaseCommit(body) {
  const m = String(body || '').match(/Коммит\s+([0-9a-f]{7,40})/i);
  return m ? m[1] : '';
}

function releaseVersion(body) {
  const m = String(body || '').match(/Nightly\s+(\d+\.\d+\.\d+)/i);
  return m ? m[1] : '';
}

async function checkForUpdate({ localCommit, fetchFn = fetch }) {
  if (!localCommit || localCommit === 'dev') return { ok: false, reason: 'no-local-build' };
  try {
    const res = await fetchFn(RELEASE_API, {
      headers: { 'User-Agent': 'stellaria', Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return { ok: false, reason: 'http-' + res.status };
    const rel = await res.json();
    const asset = (rel.assets || []).find((a) => a && a.name === ZIP_NAME);
    if (!asset || !asset.browser_download_url) return { ok: false, reason: 'no-asset' };
    const remote = releaseCommit(rel.body);
    if (!remote) return { ok: false, reason: 'no-commit' };
    return {
      ok: true,
      available: remote.slice(0, 7) !== String(localCommit).slice(0, 7),
      remote,
      version: releaseVersion(rel.body),
      url: asset.browser_download_url,
      digest: asset.digest || '',
      updatedAt: asset.updated_at || '',
      size: asset.size || 0,
    };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

async function downloadZip({ url, dest, digest, fetchFn = fetch }) {
  const res = await fetchFn(url, { headers: { 'User-Agent': 'stellaria' } });
  if (!res.ok || !res.body) throw new Error('download ' + res.status);
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(dest);
  const tap = new Transform({
    transform(chunk, encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body), tap, out);
  if (digest && String(digest).startsWith('sha256:')) {
    const actual = 'sha256:' + hash.digest('hex');
    if (actual !== digest) throw new Error('checksum mismatch');
  } else {
    hash.digest();
  }
  return dest;
}

function psQuote(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function extractZip(zipPath, dest, execFileSync) {
  fs.mkdirSync(dest, { recursive: true });
  execFileSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    `Expand-Archive -LiteralPath ${psQuote(zipPath)} -DestinationPath ${psQuote(dest)} -Force`,
  ], { windowsHide: true, encoding: 'utf8' });
}

function helperScript() {
  return `param(
  [int]$TargetPid,
  [string]$Stage,
  [string]$Dest,
  [string]$Exe
)
Wait-Process -Id $TargetPid -Timeout 120 -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 900
$null = robocopy $Stage $Dest /E /COPY:DAT /R:2 /W:1 /NFL /NDL /NJH /NJS
if ($LASTEXITCODE -ge 8) { exit 1 }
Start-Process -FilePath $Exe
Start-Sleep -Seconds 3
Remove-Item -LiteralPath $Stage -Recurse -Force -ErrorAction SilentlyContinue
`;
}

async function prepareUpdate({ url, digest, tmpRoot, execFileSync, fetchFn = fetch }) {
  const zipPath = path.join(tmpRoot, 'update.zip');
  const stage = path.join(tmpRoot, 'stage');
  fs.mkdirSync(tmpRoot, { recursive: true });
  await downloadZip({ url, dest: zipPath, digest, fetchFn });
  extractZip(zipPath, stage, execFileSync);
  const helper = path.join(tmpRoot, 'apply.ps1');
  fs.writeFileSync(helper, helperScript(), 'utf8');
  return { stage, helper };
}

function launchHelper({ helper, stage, dest, exe, pid, spawnFn = spawn }) {
  const child = spawnFn('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', helper,
    '-TargetPid', String(pid), '-Stage', stage, '-Dest', dest, '-Exe', exe,
  ], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
}

module.exports = { RELEASE_API, ZIP_NAME, releaseCommit, releaseVersion, checkForUpdate, downloadZip, prepareUpdate, launchHelper, helperScript };
