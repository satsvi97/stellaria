const fs = require('node:fs');
const https = require('node:https');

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
  readLock() {
    let raw;
    try {
      raw = fs.readFileSync(this.lockfilePath, 'utf8');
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

module.exports = { parseLockfile, LcuClient };
