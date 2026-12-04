const fs = require('node:fs');
const path = require('node:path');

let routes = {};
try {
  routes = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'jungle.json'), 'utf8'));
} catch {
  routes = {};
}

function jungleRoute(championId) {
  const id = Number(championId);
  if (!id) return null;
  return routes[String(id)] || null;
}

function defaultRoute() {
  return {
    path: ['Красный', 'Големы', 'Рапторы', 'Волки', 'Синий', 'Жаба'],
    note: 'Стандартный клир: полный обход с красного, затем краб и ганк по ситуации.',
  };
}

module.exports = { jungleRoute, defaultRoute };
