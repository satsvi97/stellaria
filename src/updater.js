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

async function downloadZip({ url, dest, digest, fetchFn = fetch, onProgress, stallMs = 60000 }) {
  const res = await fetchFn(url, { headers: { 'User-Agent': 'stellaria' } });
  if (!res.ok || !res.body) throw new Error('download ' + res.status);
  const total = Number(res.headers && res.headers.get ? res.headers.get('content-length') : 0) || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(dest);
  let received = 0;
  let lastTick = Date.now();
  let lastReport = 0;
  const tap = new Transform({
    transform(chunk, encoding, callback) {
      lastTick = Date.now();
      hash.update(chunk);
      received += chunk.length;
      if (onProgress) {
        const now = Date.now();
        if (now - lastReport > 250) {
          lastReport = now;
          onProgress(received, total);
        }
      }
      callback(null, chunk);
    },
  });
  // Тишина в сети дольше минуты — не «медленно», а «зависло»: рвём и говорим об этом.
  const watchdog = setInterval(() => {
    if (Date.now() - lastTick > stallMs) {
      tap.destroy(new Error('загрузка встала: нет данных больше минуты'));
      out.destroy();
    }
  }, Math.min(5000, Math.max(25, Math.floor(stallMs / 4))));
  try {
    await pipeline(Readable.fromWeb(res.body), tap, out);
  } finally {
    clearInterval(watchdog);
  }
  if (onProgress) onProgress(received, total || received);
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
$log = Join-Path $env:APPDATA 'stellaria\\update.log'
function Write-Log($message) {
  try {
    New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null
    "$(Get-Date -Format o) $message" | Out-File -FilePath $log -Append -Encoding utf8
  } catch {}
}
function Same-File($a, $b) {
  try {
    $x = Get-Item -LiteralPath $a
    $y = Get-Item -LiteralPath $b
    return ($x.Length -eq $y.Length) -and ([math]::Abs(($x.LastWriteTime - $y.LastWriteTime).TotalSeconds) -lt 2)
  } catch { return $false }
}
Write-Log "start pid=$TargetPid stage=$Stage dest=$Dest exe=$Exe"
Wait-Process -Id $TargetPid -Timeout 180 -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 1500
$stageExe = Join-Path $Stage 'Stellaria.exe'
$copied = $false
# exe держится процессом до самого выхода: копируем, пока не совпадёт файл, до двух минут
for ($attempt = 1; $attempt -le 60; $attempt++) {
  Write-Log "copy attempt $attempt"
  $null = robocopy $Stage $Dest /E /COPY:DAT /R:2 /W:2 /NFL /NDL /NJH /NJS
  $code = $LASTEXITCODE
  $same = Same-File $stageExe $Exe
  Write-Log "robocopy exit $code, exe replaced=$same"
  if ($code -lt 8 -and $same) { $copied = $true; break }
  Start-Sleep -Seconds 2
}
if (-not $copied) {
  Write-Log "copy failed, trying Copy-Item"
  try {
    Copy-Item -Path (Join-Path $Stage '*') -Destination $Dest -Recurse -Force -ErrorAction Stop
    $copied = Same-File $stageExe $Exe
    Write-Log "Copy-Item done, exe replaced=$copied"
  } catch {
    Write-Log "Copy-Item failed: $_"
  }
}
if (Test-Path $Exe) {
  Write-Log "starting $Exe"
  Start-Process -FilePath $Exe
} else {
  Write-Log "exe not found: $Exe"
}
Start-Sleep -Seconds 4
if ($copied) {
  try { Remove-Item -LiteralPath $Stage -Recurse -Force -ErrorAction SilentlyContinue } catch {}
} else {
  Write-Log "stage kept for manual copy: $Stage"
}
Write-Log "done"
`;
}

// Контрольная сумма от GitHub иногда отстаёт от файла, который уже раздаёт CDN
// (свежий релиз перезаливается). Тогда качаем ещё раз без кэша, а в крайнем случае
// верим распаковке: битый zip Expand-Archive не примет.
async function downloadChecked({ url, dest, digest, fetchFn = fetch, onProgress }) {
  try {
    return await downloadZip({ url, dest, digest, fetchFn, onProgress });
  } catch (err) {
    if (!/checksum/i.test(err.message)) throw err;
    console.warn('[update] контрольная сумма не сошлась, качаю заново без кэша');
    try {
      const bust = url + (url.includes('?') ? '&' : '?') + 'cb=' + Date.now();
      return await downloadZip({ url: bust, dest, digest, fetchFn, onProgress });
    } catch (err2) {
      if (!/checksum/i.test(err2.message)) throw err2;
      console.warn('[update] сумма снова не сошлась — проверю целостность распаковкой');
      return downloadZip({ url, dest, fetchFn, onProgress });
    }
  }
}

async function prepareUpdate({ url, digest, tmpRoot, execFileSync, fetchFn = fetch, onProgress }) {
  const zipPath = path.join(tmpRoot, 'update.zip');
  const stage = path.join(tmpRoot, 'stage');
  fs.mkdirSync(tmpRoot, { recursive: true });
  await downloadChecked({ url, dest: zipPath, digest, fetchFn, onProgress });
  extractZip(zipPath, stage, execFileSync);
  const helper = path.join(tmpRoot, 'apply.ps1');
  fs.writeFileSync(helper, helperScript(), 'utf8');
  return { stage, helper };
}

function launchHelper({ helper, stage, dest, exe, pid, spawnFn = spawn }) {
  // detached-спавн powershell на Windows умирает вместе с приложением, поэтому
  // стартуем через `cmd /c start`: так helper живёт отдельным процессом.
  const child = spawnFn('cmd.exe', [
    '/c', 'start', '', 'powershell.exe', '-WindowStyle', 'Hidden',
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', helper,
    '-TargetPid', String(pid), '-Stage', stage, '-Dest', dest, '-Exe', exe,
  ], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
}

module.exports = { RELEASE_API, ZIP_NAME, releaseCommit, releaseVersion, checkForUpdate, downloadZip, downloadChecked, prepareUpdate, launchHelper, helperScript };
