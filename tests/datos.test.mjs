import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parsearJsonStat, seriesPorCodigo, derivarParametros, mercadoDesdeRespaldo, construirUrl, cargarDatosMercado } from '../js/datos/eurostat.js';
import { EUROSTAT_SERIES } from '../js/config.js';

// JSON-stat 2.0 mínimo con el orden de dimensiones cambiado a propósito (el parseo no debe depender de posiciones fijas).
const jsonstat = {
  version: '2.0', class: 'dataset', updated: '2026-11-15',
  id: ['freq', 'nace_r2', 'geo', 'time'], size: [1, 2, 1, 3],
  dimension: {
    freq: { category: { index: { M: 0 } } },
    nace_r2: { category: { index: { C13: 1, C10: 0 } } },
    geo: { category: { index: ['ES'] } },
    time: { category: { index: { '2026-07': 0, '2026-08': 1, '2026-09': 2 } } },
  },
  value: { 0: 100, 1: 101, 2: 102, 3: 90, 5: 88 },
};

test('parseo genérico de JSON-stat: dimensiones por id/size/index y valores dispersos', () => {
  const p = parsearJsonStat(jsonstat);
  const s = seriesPorCodigo(p, 'nace_r2');
  assert.deepEqual(s.C10.map((d) => d.valor), [100, 101, 102]);
  assert.deepEqual(s.C13, [{ periodo: '2026-07', valor: 90 }, { periodo: '2026-09', valor: 88 }]);
  assert.throws(() => parsearJsonStat({}), /no válida/);
});

test('derivación de tendencia, volatilidad y estacionalidad', () => {
  const serie = [];
  for (let i = 0; i < 36; i++) {
    const mes = i % 12;
    serie.push({ periodo: `${2023 + Math.floor(i / 12)}-${String(mes + 1).padStart(2, '0')}`, valor: 100 * 1.03 ** (i / 12) * (mes === 7 ? 0.8 : 1.02) });
  }
  const d = derivarParametros(serie);
  assert.ok(Math.abs(d.tendencia - 0.03) < 0.005, `tendencia ${d.tendencia}`);
  assert.ok(d.estacionalidad[7] < 0.85, 'agosto bajo');
  assert.ok(Math.abs(d.estacionalidad.reduce((a, b) => a + b, 0) / 12 - 1) < 0.01);
  assert.ok(d.volatilidad < 0.01, `volatilidad desestacionalizada ${d.volatilidad}`);
});

test('respaldo: marca sintético y periodo, y produce parámetros por sector', () => {
  const r = JSON.parse(fs.readFileSync(new URL('../data/eurostat-respaldo.json', import.meta.url)));
  const m = mercadoDesdeRespaldo(r);
  assert.equal(m.fuente.origen, 'respaldo');
  assert.equal(m.fuente.sintetico, true);
  assert.match(m.fuente.ultimoPeriodo, /^\d{4}-\d{2}$/);
  for (const s of ['pan', 'textil', 'electronica']) assert.equal(m.sectores[s].estacionalidad.length, 12);
});

test('URL de la API: geo=ES, NACE repetidos y sinceTimePeriod', () => {
  const u = new URL(construirUrl(EUROSTAT_SERIES.produccion.candidatos[0], ['C10', 'C13'], { desde: '2023-10' }));
  assert.equal(u.searchParams.get('geo'), 'ES');
  assert.equal(u.searchParams.get('format'), 'JSON');
  assert.deepEqual(u.searchParams.getAll('nace_r2'), ['C10', 'C13']);
  assert.equal(u.searchParams.get('sinceTimePeriod'), '2023-10');
});

test('si la API falla se usa el respaldo; si responde se usa Eurostat y se cachea', async () => {
  const respaldo = JSON.parse(fs.readFileSync(new URL('../data/eurostat-respaldo.json', import.meta.url)));
  const almacen = new Map();
  const ls = { getItem: (k) => almacen.get(k) ?? null, setItem: (k, v) => almacen.set(k, v) };
  const caida = async (url) => { if (String(url).includes('eurostat-respaldo')) return { ok: true, json: async () => respaldo }; throw new TypeError('Failed to fetch'); };
  const m1 = await cargarDatosMercado({ fetchFn: caida, almacen: ls });
  assert.equal(m1.fuente.origen, 'respaldo');
  const api = async () => ({ ok: true, json: async () => ({ ...jsonstat, size: [1, 2, 1, 3], value: [100, 101, 102, 90, 89, 88] }) });
  const m2 = await cargarDatosMercado({ fetchFn: api, almacen: ls });
  assert.equal(m2.fuente.origen, 'eurostat');
  assert.ok(almacen.size === 1, 'se guarda en caché');
  const m3 = await cargarDatosMercado({ fetchFn: caida, almacen: ls });
  assert.equal(m3.fuente.cache, true);
});
