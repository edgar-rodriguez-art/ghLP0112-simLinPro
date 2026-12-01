// Punto de entrada para `node --test tests/` en Node ≥ 21, donde un directorio
// como argumento se resuelve a este archivo: carga todas las pruebas *.test.mjs.
const { readdirSync } = require('node:fs');
for (const f of readdirSync(__dirname).filter((n) => n.endsWith('.test.mjs')).sort()) {
  import(`./${f}`);
}
