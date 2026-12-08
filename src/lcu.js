const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { execFileSync } = require('node:child_process');

function parseLockfile(text) {
  const parts = String(text).trim().split(':');
  if (parts.length < 5) throw new Error('Некорректный lockfile');
  const [processName, pid, port, password, protocol] = parts;
  if (!Number.isInteger(Number(pid)) || !Number.isInteger(Number(port)) || !password) {
    throw new Error('Некорректный lockfile');
  }
  return { processName, pid: Number(pid), port: Number(port), password, protocol };
}

class LcuClient {
  constructor(lockfilePath) {
    this.lockfilePath = lockfilePath;
  }

  // Порт и пароль меняются при каждом перезапуске клиента — читаем lockfile на каждый запрос.
  // Путь может быть функцией: League у всех установлена в разном месте.
  readLock() {
    let raw;
    try {
      const file = typeof this.lockfilePath === 'function' ? this.lockfilePath() : this.lockfilePath;
      raw = fs.readFileSync(file, 'utf8');
    } catch {
      throw new Error('Клиент Лиги не запущен');
    }
    return parseLockfile(raw);
  }

  request(method, path, body) {
    let lock;
    try {
      lock = this.readLock();
    } catch (err) {
      return Promise.reject(err);
    }
    const payload = body === undefined ? null : JSON.stringify(body);
    const headers = {
      Authorization: 'Basic ' + Buffer.from('riot:' + lock.password).toString('base64'),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (payload) headers['Content-Length'] = Buffer.byteLength(payload);

    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          host: '127.0.0.1',
          port: lock.port,
          path,
          method,
          headers,
          rejectUnauthorized: false, // клиент использует самоподписанный сертификат
          timeout: 5000,
        },
        (res) => {
          let data = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            if (res.statusCode >= 400) {
              reject(new Error(`LCU ${method} ${path} -> ${res.statusCode}: ${data.slice(0, 300)}`));
              return;
            }
            if (!data) return resolve(null);
            try {
              resolve(JSON.parse(data));
            } catch {
              resolve(data);
            }
          });
        }
      );
      req.on('timeout', () => req.destroy(new Error('LCU: таймаут запроса')));
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  get(path) {
    return this.request('GET', path);
  }

  // Бинарные ассеты клиента (иконки челленджей) — отдаём base64, чтобы renderer показал их как data URL.
  getBinary(path) {
    let lock;
    try {
      lock = this.readLock();
    } catch (err) {
      return Promise.reject(err);
    }
    return new Promise((resolve, reject) => {
      const req = https.request({
        host: '127.0.0.1',
        port: lock.port,
        path,
        method: 'GET',
        headers: { Authorization: 'Basic ' + Buffer.from('riot:' + lock.password).toString('base64') },
        rejectUnauthorized: false,
        timeout: 8000,
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          if (res.statusCode >= 400) {
            reject(new Error(`LCU asset ${path} -> ${res.statusCode}`));
            return;
          }
          resolve(Buffer.concat(chunks).toString('base64'));
        });
      });
      req.on('timeout', () => req.destroy(new Error('LCU: таймаут ассета')));
      req.on('error', reject);
      req.end();
    });
  }

  post(path, body) {
    return this.request('POST', path, body);
  }

  put(path, body) {
    return this.request('PUT', path, body);
  }

  del(path) {
    return this.request('DELETE', path);
  }
}

const LOCK_CANDIDATES = ['C', 'D', 'E', 'F', 'G', 'H'];
const LOCK_RELS = [
  'Riot Games\\League of Legends\\lockfile',
  'Game\\Riot Games\\League of Legends\\lockfile',
];
let cachedLockfile = '';
let lastProcessCheck = 0;

function leagueClientPath() {
  for (const name of ['LeagueClientUx.exe', 'LeagueClient.exe']) {
    try {
      const out = execFileSync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        `(Get-CimInstance Win32_Process -Filter "Name='${name}'" | Select-Object -First 1 -ExpandProperty ExecutablePath)`,
      ], { encoding: 'utf8', windowsHide: true, timeout: 5000 }).trim();
      if (out) return out;
    } catch {}
  }
  return '';
}

// League может стоять на любом диске; ищем lockfile по типовым путям, а потом по процессу.
function findLeagueLockfile() {
  const env = process.env.STELLARIA_LCU_LOCKFILE;
  if (env && fs.existsSync(env)) return env;
  if (cachedLockfile && fs.existsSync(cachedLockfile)) return cachedLockfile;
  for (const drive of LOCK_CANDIDATES) {
    for (const rel of LOCK_RELS) {
      const candidate = `${drive}:\\${rel}`;
      if (fs.existsSync(candidate)) {
        cachedLockfile = candidate;
        return candidate;
      }
    }
  }
  if (Date.now() - lastProcessCheck > 15000) {
    lastProcessCheck = Date.now();
    const exe = leagueClientPath();
    if (exe) {
      const candidate = path.join(path.dirname(exe), 'lockfile');
      if (fs.existsSync(candidate)) {
        cachedLockfile = candidate;
        return candidate;
      }
    }
  }
  return 'C:\\Riot Games\\League of Legends\\lockfile';
}

module.exports = { parseLockfile, LcuClient, findLeagueLockfile };
