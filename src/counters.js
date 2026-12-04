const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, '..', 'data', 'counters.json');
let tips = {};
try {
  tips = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch {
  tips = {};
}

function counterTip(championName) {
  if (!championName) return null;
  const wanted = String(championName).trim().toLowerCase();
  for (const [name, text] of Object.entries(tips)) {
    if (name.toLowerCase() === wanted) return text;
  }
  return null;
}

module.exports = { counterTip };
