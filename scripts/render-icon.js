// Собирает иконки приложения из scripts/icon.svg: PNG разных размеров + multi-size .ico.
// Запуск: node_modules\electron\dist\electron.exe scripts\render-icon.js
const { app, BrowserWindow, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..');
const out = (name) => path.join(root, 'assets', name);

function icoFromPngs(entries) {
  // entries: [{ size, png }] — ICO с PNG-кадрами (Vista+), 256 пишется нулём
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  entries.forEach((e, i) => {
    const at = i * 16;
    dir.writeUInt8(e.size >= 256 ? 0 : e.size, at);
    dir.writeUInt8(e.size >= 256 ? 0 : e.size, at + 1);
    dir.writeUInt8(0, at + 2);
    dir.writeUInt8(0, at + 3);
    dir.writeUInt16LE(1, at + 4);
    dir.writeUInt16LE(32, at + 6);
    dir.writeUInt32LE(e.png.length, at + 8);
    dir.writeUInt32LE(offset, at + 12);
    offset += e.png.length;
  });
  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1024,
    height: 1024,
    useContentSize: true,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true },
  });
  await win.loadFile(path.join(__dirname, 'icon.svg'));
  await new Promise((r) => setTimeout(r, 800));
  const shot = await win.webContents.capturePage();
  const base = shot.toPNG();
  fs.writeFileSync(out('icon-1024.png'), base);

  const img = nativeImage.createFromBuffer(base);
  const sizes = [16, 32, 48, 64, 128, 256];
  const entries = sizes.map((size) => ({
    size,
    png: img.resize({ width: size, height: size, quality: 'best' }).toPNG(),
  }));
  fs.writeFileSync(out('icon.ico'), icoFromPngs(entries));
  fs.writeFileSync(out('icon.png'), img.resize({ width: 512, height: 512, quality: 'best' }).toPNG());
  fs.writeFileSync(out('icon-256.png'), entries.find((e) => e.size === 256).png);
  console.log('готово: icon-1024.png, icon.ico, icon.png, icon-256.png');
  app.quit();
});
