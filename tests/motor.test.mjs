import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearEstado, encolarCambios, validarParametro, crearPlaza, clonar } from '../js/motor/estado.js';
import { simularRonda, ejecutarFase, comprobarConservacion, registrarPropuesta, responderPropuesta } from '../js/motor/ronda.js';
import { FASES } from '../js/config.js';

function partida(semilla, rondas, cb) {
  const e = crearEstado({ semilla, config: { rondas } });
  for (let i = 0; i < rondas; i++) { simularRonda(e); cb?.(e); }
  return e;
}

test('conservación de inventario: no se crean ni destruyen unidades (varias semillas, 50 rondas)', () => {
  for (const semilla of [1, 2, 42, 999]) {
    partida(semilla, 50, (e) => assert.deepEqual(comprobarConservacion(e), [], `semilla ${semilla}, ronda ${e.ronda}`));
  }
});

test('conservación también fase a fase y con volatilidad alta', () => {
  const e = crearEstado({ semilla: 7, config: { rondas: 20, volatilidad: 3 } });
  for (let r = 0; r < 20; r++) {
    for (const f of FASES) {
      ejecutarFase(e, f);
      assert.deepEqual(comprobarConservacion(e), [], `ronda ${e.ronda} fase ${f}`);
    }
  }
});

test('determinismo: misma semilla → mismo historial; otra semilla → distinto', () => {
  const a = partida(123, 20);
  const b = partida(123, 20);
  const c = partida(124, 20);
  assert.deepEqual(a.historial, b.historial);
  assert.equal(a.rng, b.rng);
  assert.notDeepEqual(a.historial.map((h) => h.global), c.historial.map((h) => h.global));
});

test('los cambios de parámetros se aplican al inicio de la producción, no antes', () => {
  const e = crearEstado({ semilla: 5, config: { rondas: 5 } });
  ejecutarFase(e, 'decision');
  const r = encolarCambios(e, 'productor-pan', { turnos: 3, precioVenta: 4.2 });
  assert.deepEqual(r.rechazados, []);
  ejecutarFase(e, 'compras');
  assert.notEqual(e.actores['productor-pan'].params.turnos, 3, 'no debe aplicarse en compras');
  ejecutarFase(e, 'produccion');
  assert.equal(e.actores['productor-pan'].params.turnos, 3);
  assert.equal(e.actores['productor-pan'].params.precioVenta, 4.2);
});

test('validación de parámetros: rangos, tipos y permisos por rol', () => {
  const e = crearEstado({ semilla: 1 });
  const p = e.actores['productor-pan'];
  assert.equal(validarParametro(e, p, 'turnos', 4).ok, false);
  assert.equal(validarParametro(e, p, 'turnos', '2').valor, 2);
  assert.equal(validarParametro(e, p, 'turnos', true).ok, false);
  assert.equal(validarParametro(e, p, 'margen', 10).ok, false, 'un productor no tiene margen de distribuidor');
  assert.equal(validarParametro(e, p, 'proveedor', 'chips-atlantico').ok, false, 'proveedor de otro sector');
  assert.equal(validarParametro(e, p, 'proveedor', 'molino-sur').ok, true);
  const d = e.actores['distribuidor-1'];
  assert.equal(validarParametro(e, d, 'manejaPan', 'sí').ok, false);
  assert.equal(validarParametro(e, d, 'camiones', 0).ok, false);
  const c = e.actores['comprador-1'];
  assert.equal(validarParametro(e, c, 'prioridad', 'calidad').ok, true);
  assert.equal(validarParametro(e, c, 'prioridad', 'rapidez').ok, false);
  assert.equal(validarParametro(e, c, 'distribuidorPreferido', 'distribuidor-9').ok, false);
  const { rechazados } = encolarCambios(e, 'comprador-1', { precioMax: -3, cantidad: 10 });
  assert.equal(rechazados.length, 1);
  assert.equal(e.cambiosPendientes['comprador-1'].cantidad, 10);
});

test('la partida termina en la ronda configurada y marca la fase fin', () => {
  const e = partida(3, 8);
  assert.equal(e.ronda, 8);
  assert.equal(e.fase, 'fin');
  assert.deepEqual(simularRonda(e), []);
});

test('KPIs dentro de rangos válidos', () => {
  const e = partida(11, 30);
  for (const h of e.historial) {
    for (const [id, k] of Object.entries(h.kpis)) {
      for (const clave of ['servicio', 'fillRate', 'otif']) {
        if (clave in k) assert.ok(k[clave] >= 0 && k[clave] <= 100, `${id}.${clave}=${k[clave]}`);
      }
      if (k.oee !== undefined) assert.ok(k.oee >= 0 && k.oee <= 100, `${id}.oee=${k.oee}`);
    }
    assert.ok(h.global.servicio >= 0 && h.global.servicio <= 100);
  }
});

test('plazas: los humanos pueden crear distribuidores y compradores hasta el máximo', () => {
  const e = crearEstado({ semilla: 1 });
  assert.equal(crearPlaza(e, 'distribuidor').id, 'distribuidor-3');
  assert.equal(crearPlaza(e, 'distribuidor').id, 'distribuidor-4');
  assert.equal(crearPlaza(e, 'distribuidor'), null);
  for (let i = 4; i <= 8; i++) assert.equal(crearPlaza(e, 'comprador', 'textil').id, `comprador-${i}`);
  assert.equal(crearPlaza(e, 'comprador'), null);
  for (let r = 0; r < 10; r++) simularRonda(e);
  assert.deepEqual(comprobarConservacion(e), []);
});

test('propuestas: aceptar encola los cambios; caducan al acabar la decisión', () => {
  const e = crearEstado({ semilla: 9, config: { rondas: 6 } });
  e.actores['productor-textil'].controlador = 'jugador';
  e.actores['productor-pan'].controlador = 'jugador';
  simularRonda(e);
  const p1 = registrarPropuesta(e, { actorId: 'productor-textil', cambios: { turnos: 3 }, impactoEsperado: {}, riesgo: 'bajo' });
  const p2 = registrarPropuesta(e, { actorId: 'productor-pan', cambios: { turnos: 1 }, impactoEsperado: {}, riesgo: 'bajo' });
  ejecutarFase(e, 'decision');
  assert.equal(responderPropuesta(e, p1.id, true, { actorId: 'productor-pan' }).length, 0, 'otro actor no puede responder');
  responderPropuesta(e, p1.id, true, { actorId: 'productor-textil' });
  assert.equal(e.propuestas.find((x) => x.id === p1.id).estado, 'aceptada');
  ejecutarFase(e, 'compras');
  assert.equal(e.propuestas.find((x) => x.id === p2.id).estado, 'caducada');
  ejecutarFase(e, 'produccion');
  assert.equal(e.actores['productor-textil'].params.turnos, 3);
});

test('el estado es JSON puro y clonable', () => {
  const e = partida(2, 5);
  const c = clonar(e);
  assert.deepEqual(JSON.parse(JSON.stringify(e)), c);
});
