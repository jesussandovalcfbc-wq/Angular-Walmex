// Compara los gastos leidos del programa de la PC contra los del Excel (datos inventados).
// Correr: npx tsx --test test-gastos-app.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const XLSX = require('xlsx');

const GASTOS = [
  ['2026-06-28', 'MXL', 'COMIDA', 999], // antes del corte: no cuenta
  ['2026-07-10', 'MXL', 'CASETAS', 120.5],
  ['2026-07-10', 'Ruta 2000', 'Comida', 80],
  ['2026-12-31', 'ENS', 'OTROS', 50],
  ['2027-01-02', 'ENS', 'OTROS', 25],
  ['2027-01-05', 'Rutas Playas', 'CASETAS', 70],
];
const SEMANAS = [202626, 202628, 202653, 202701];

const base = () => ({
  semanas: SEMANAS, semana_to_week_starts: {},
  gastos_otros: { NA: { OTROS: { 202626: 10 } } }, gastos_tipos: ['OTROS'], gastos_sc: ['NA'],
});

test('suma por ruta, categoria y semana, sin tocar el tablero original', () => {
  const { agregarGastosApp } = require('./src/data_processing.ts');
  const gastos = GASTOS.map(([fecha, tienda, categoria, monto]) => ({ fecha, tienda, categoria, monto }));
  const b = base();
  const r = agregarGastosApp(b, gastos);
  assert.deepEqual(r.gastos_otros, {
    NA: { OTROS: { 202626: 10 } },
    'MXL 1': { CASETAS: { 202628: 120.5 } },
    'Ruta 2000': { COMIDA: { 202628: 80 } },
    ENS: { OTROS: { 202653: 75 } },
    'Rutas Playas': { CASETAS: { 202701: 70 } },
  });
  assert.deepEqual(r.gastos_sc, ['NA', 'MXL 1', 'Ruta 2000', 'ENS', 'Rutas Playas']);
  assert.deepEqual(b, base());
  assert.deepEqual(agregarGastosApp(b, gastos), r);
});

test('lee con clave, reutiliza la ultima lectura si la PC se cae y nunca la inventa', async (t) => {
  let vivo = true, peticiones = 0;
  const pc = http.createServer((req, res) => {
    peticiones++;
    if (!vivo) return req.socket.destroy();
    if (req.headers.authorization !== 'Bearer clave') { res.statusCode = 401; return res.end('{}'); }
    res.end(JSON.stringify({ gastos: [{ fecha: '2026-07-10', tienda: 'MXL', categoria: 'COMIDA', monto: 5 }] }));
  });
  await new Promise((ok) => pc.listen(0, '127.0.0.1', ok));
  t.after(() => pc.close());
  process.env.GASTOS_API_URL = `http://127.0.0.1:${pc.address().port}`;

  const copia = path.join(__dirname, '.wa123_cache', 'gastos_app.json');
  const limpiar = () => fs.rmSync(copia, { force: true });
  limpiar(); t.after(limpiar);
  let ahora = Date.now();
  t.mock.method(Date, 'now', () => ahora);
  const nuevo = () => { delete require.cache[require.resolve('./src/gastos_app.ts')]; return require('./src/gastos_app.ts'); };

  process.env.GASTOS_API_CLAVE_WALMEX = 'mala';
  assert.deepEqual(await nuevo().obtenerGastosApp(), { lectura: null, alDia: false });

  process.env.GASTOS_API_CLAVE_WALMEX = 'clave';
  const app = nuevo();
  peticiones = 0;
  const [a] = await Promise.all([app.obtenerGastosApp(), app.obtenerGastosApp()]);
  assert.equal(peticiones, 1);
  assert.equal(a.alDia, true);
  vivo = false; ahora += 60_000;
  const b = await app.obtenerGastosApp();
  assert.equal(b.alDia, false);
  assert.deepEqual(b.lectura, a.lectura);
  assert.deepEqual((await nuevo().obtenerGastosApp()).lectura, a.lectura); // tras reiniciar
});
