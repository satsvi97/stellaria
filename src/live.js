const https = require('node:https');

// Live Client Data — локальный порт клиента во время матча, без авторизации.
function liveGet(pathname) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      { host: '127.0.0.1', port: 2999, path: pathname, rejectUnauthorized: false, timeout: 1500 },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`live ${pathname} -> ${res.statusCode}`));
          return;
        }
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('live: таймаут')));
    req.on('error', reject);
  });
}

module.exports = { liveGet };
