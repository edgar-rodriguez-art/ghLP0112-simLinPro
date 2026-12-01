import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearEstado } from '../js/motor/estado.js';
import { simularRonda } from '../js/motor/ronda.js';
import { evaluarEscenario, evaluarRegla, generarPropuesta, variantes, textoPropuesta } from '../js/motor/montecarlo.js';
import { percentil, histograma } from '../js/motor/metricas.js';

const esc = (p5, p50, p95, servicio) => ({ margen: { p5, p50, p95 }, servicio: { media: servicio }, probRotura: 0 });

test('regla de propuesta: +5 % de P50 del margen o +3 pp de servicio sin empeorar P5 más de un 2 %', () => {
  const base = esc(800, 1000, 1200, 90);
  assert.equal(evaluarRegla(base, esc(800, 1060, 1250, 90)).cumple, true, '+6 % margen');
  assert.equal(evaluarRegla(base, esc(800, 1040, 1250, 90)).cumple, false, '+4 % margen no basta');
  assert.equal(evaluarRegla(base, esc(800, 1000, 1200, 93.5)).cumple, true, '+3,5 pp servicio');
  assert.equal(evaluarRegla(base, esc(800, 1000, 1200, 92)).cumple, false, '+2 pp no basta');
  assert.equal(evaluarRegla(base, esc(790, 1100, 1300, 90)).cumple, true, 'P5 −1,25 % tolerado');
  assert.equal(evaluarRegla(base, esc(770, 1100, 1300, 90)).cumple, false, 'P5 −3,75 % no tolerado');
});

test('regla con márgenes negativos usa magnitudes', () => {
  const base = esc(-500, -200, 100, 80);
  const r = evaluarRegla(base, esc(-480, -150, 120, 80));
  assert.equal(r.cumple, true);
  assert.ok(r.margenP50Pct > 0);
});

test('percentiles e histograma', () => {
  const xs = Array.from({ length: 101 }, (_, i) => i);
  assert.equal(percentil(xs, 5), 5);
  assert.equal(percentil(xs, 50), 50);
  assert.equal(percentil(xs, 95), 95);
  const h = histograma(xs, 10, 0, 100);
  assert.equal(h.reduce((a, b) => a + b, 0), 101);
});

test('evaluarEscenario es determinista con la semilla y no modifica el estado base', () => {
  const e = crearEstado({ semilla: 21, config: { rondas: 30 } });
  for (let i = 0; i < 4; i++) simularRonda(e);
  const antes = JSON.stringify(e);
  const a = evaluarEscenario(e, 'productor-pan', { turnos: 3 }, { iteraciones: 60, horizonte: 3 });
  const b = evaluarEscenario(e, 'productor-pan', { turnos: 3 }, { iteraciones: 60, horizonte: 3 });
  assert.deepEqual(a.margen, b.margen);
  assert.equal(JSON.stringify(e), antes);
  assert.ok(a.margen.p5 <= a.margen.p50 && a.margen.p50 <= a.margen.p95);
  assert.ok(a.probRotura >= 0 && a.probRotura <= 1);
});

test('generarPropuesta devuelve una propuesta coherente con la regla', () => {
  const e = crearEstado({ semilla: 1, config: { rondas: 30 } });
  for (let i = 0; i < 6; i++) simularRonda(e);
  let alguna = 0;
  for (const id of ['productor-pan', 'productor-textil', 'distribuidor-1', 'comprador-3']) {
    const r = generarPropuesta(e, id, { iteraciones: 200 });
    assert.ok(r.actual && r.escenarios.length > 0);
    if (r.propuesta) {
      alguna++;
      const reg = r.escenarios.find((x) => JSON.stringify(x.cambios) === JSON.stringify(r.propuesta.cambios)).regla;
      assert.equal(reg.cumple, true);
      assert.match(r.propuesta.texto, /^Si /);
      assert.ok(['bajo', 'medio', 'alto'].includes(r.propuesta.riesgo));
      assert.equal(r.propuesta.histograma.actual.length, r.propuesta.histograma.propuesto.length);
    }
  }
  assert.ok(alguna >= 1, 'al menos una propuesta en el escenario de referencia');
});

test('variantes: ±1 turno, ±25 %, cambio de proveedor y siempre dentro de rango', () => {
  const e = crearEstado({ semilla: 1 });
  const p = e.actores['productor-pan'];
  assert.deepEqual(variantes(e, p, 'turnos'), [1, 3]);
  assert.deepEqual(variantes(e, p, 'proveedor'), ['molino-sur']);
  p.params.turnos = 3;
  assert.deepEqual(variantes(e, p, 'turnos'), [2]);
  const pp = variantes(e, p, 'puntoPedido');
  assert.deepEqual(pp, [150, 250]);
});

test('texto de propuesta claro', () => {
  const e = crearEstado({ semilla: 1 });
  const p = e.actores['productor-pan'];
  p.params.puntoPedido = 40;
  const t = textoPropuesta(e, p, 'puntoPedido', { valorPropuesto: 55, margenP50Pct: 7, servicioPp: 0, roturaAntes: 0.18, roturaDespues: 0.06 });
  assert.equal(t, 'Si subes el punto de pedido (stock mínimo) de 40 a 55, el margen mediano sube un 7 % y el riesgo de rotura baja del 18 % al 6 %.');
});
