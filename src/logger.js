const MAX = 1000;
let buffer = [];
let installed = false;
const listeners = new Set();

function text(value) {
  if (value instanceof Error) return value.stack || value.message;
  if (typeof value === 'string') return value;
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function add(level, args) {
  const entry = {
    t: Date.now(),
    level: level === 'log' ? 'info' : level,
    text: Array.prototype.map.call(args, text).join(' '),
  };
  buffer.push(entry);
  if (buffer.length > MAX) buffer = buffer.slice(-MAX);
  for (const listener of listeners) {
    try {
      listener(entry);
    } catch {}
  }
  return entry;
}

function install() {
  if (installed) return;
  installed = true;
  for (const method of ['log', 'info', 'warn', 'error']) {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      original(...args);
      add(method, args);
    };
  }
}

function entries() {
  return buffer.slice();
}

function clear() {
  buffer = [];
}

function onEntry(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

module.exports = { add, install, entries, clear, onEntry };
