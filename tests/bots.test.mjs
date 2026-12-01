import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearEstado } from '../js/motor/estado.js';
import { simularRonda, comprobarConservacion } from '../js/motor/ronda.js';
import { botRespondePropuesta, demandaBot } from '../js/motor/bots.js';
import { Rng } from '../js/motor/prng.js';
import { PARAMETROS, SECTORES } from '../js/config.js';
import { media, desviacion } from '../js/motor/metricas.js';

test('los bots no dejan el sistema bloqueado en 50 rondas', () => {
  for (const semilla of [1, 17, 2024]) {
    const e = crearEstado({ semilla, config: { rondas: 50 } });
    for (let i = 0; i < 50; i++) simularRonda(e);
    assert.equal(e.ronda, 50);
    const ultimas = e.historial.slice(-10);
    for (const s of SECTORES) {
      const prod = ultimas.reduce((a, h) => a + h.global.sectores[s].produccion, 0);
      const servido = ultimas.reduce((a, h) => a + h.global.sectores[s].servido, 0);
      assert.ok(prod > 0, `semilla ${semilla}: ${s} sin producción`);
      assert.ok(servido > 0, `semilla ${semilla}: ${s} sin ventas`);
    }
    const servicioMedio = media(e.historial.map((h) => h.global.servicio));
    assert.ok(servicioMedio > 60, `servicio medio ${servicioMedio}`);
    const rondasSinCompras = e.historial.filter((h) => h.global.demanda > 0 && h.global.servicio === 0).length;
    assert.ok(rondasSinCompras <= 2, `rondas en que nadie recibe: ${rondasSinCompras}`);
    assert.deepEqual(comprobarConservacion(e), []);
  }
});

test('los parámetros que fijan los bots respetan los rangos', () => {
  const e = crearEstado({ semilla: 8, config: { rondas: 40, volatilidad: 2.5 } });
  for (let i = 0; i < 40; i++) {
    simularRonda(e);
    for (const a of Object.values(e.actores)) {
      for (const [k, v] of Object.entries(a.params)) {
        const d = PARAMETROS[a.tipo][k];
        if (d && Number.isFinite(d.min)) assert.ok(v >= d.min && v <= d.max, `${a.id}.${k}=${v}`);
      }
    }
  }
});

test('el inventario no crece sin límite y los precios no divergen', () => {
  const e = crearEstado({ semilla: 4, config: { rondas: 50 } });
  for (let i = 0; i < 50; i++) simularRonda(e);
  for (const s of SECTORES) {
    const p = e.actores[`productor-${s}`];
    const demanda = media(e.historial.slice(-10).map((h) => h.global.sectores[s].demanda));
    assert.ok(p.stockProducto < demanda * 6, `${s}: stock ${p.stockProducto} vs demanda ${demanda}`);
    const precios = e.historial.map((h) => h.kpis[p.id].precio);
    assert.ok(Math.max(...precios) / Math.min(...precios) < 2, `${s}: precios divergen`);
  }
});

test('la demanda de los compradores bot es positiva y con ruido acotado', () => {
  const e = crearEstado({ semilla: 3 });
  e.ronda = 1;
  const rng = new Rng(1);
  const xs = Array.from({ length: 300 }, () => demandaBot(e, e.actores['comprador-1'], rng));
  assert.ok(xs.every((x) => x >= 0));
  const cv = desviacion(xs) / media(xs);
  assert.ok(cv > 0.01 && cv < 0.4, `cv=${cv}`);
});

test('los bots aceptan más las propuestas buenas que las malas (y no siempre)', () => {
  const rng = new Rng(77);
  const buena = { impactoEsperado: { margenP50Pct: 15, servicioPp: 5 }, riesgo: 'bajo' };
  const mala = { impactoEsperado: { margenP50Pct: 1, servicioPp: 0 }, riesgo: 'alto' };
  const n = 500;
  let sb = 0; let sm = 0;
  for (let i = 0; i < n; i++) { if (botRespondePropuesta(buena, rng)) sb++; if (botRespondePropuesta(mala, rng)) sm++; }
  assert.ok(sb / n > 0.7 && sb / n < 0.95, `buena ${sb / n}`);
  assert.ok(sm / n < 0.3 && sm > 0, `mala ${sm / n}`);
});

test('PRNG: determinista y distribuciones razonables', () => {
  const a = new Rng(5); const b = new Rng(5);
  for (let i = 0; i < 100; i++) assert.equal(a.siguiente(), b.siguiente());
  const r = new Rng(9);
  const n = Array.from({ length: 4000 }, () => r.normal(10, 2));
  assert.ok(Math.abs(media(n) - 10) < 0.15);
  assert.ok(Math.abs(desviacion(n) - 2) < 0.15);
  const ln = Array.from({ length: 4000 }, () => r.lognormal(5, 1));
  assert.ok(Math.abs(media(ln) - 5) < 0.15 && ln.every((x) => x > 0));
  const t = Array.from({ length: 4000 }, () => r.triangular(1, 2, 4));
  assert.ok(t.every((x) => x >= 1 && x <= 4));
  assert.ok(Math.abs(media(t) - 7 / 3) < 0.05);
  const st = Rng.desdeEstado(r.estado);
  assert.equal(st.siguiente(), r.siguiente());
});
