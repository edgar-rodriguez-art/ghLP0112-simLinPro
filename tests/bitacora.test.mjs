import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Bitacora, validarBitacora, nombreArchivo, entradaRonda } from '../js/bitacora.js';
import { simular } from '../tools/simular.mjs';
import { analizar, normalizar } from '../tools/analizar-logs.mjs';
import { BITACORA } from '../js/config.js';

test('nombre de archivo AAAAMMDD-HHMM_<rol>_<sala>.json', () => {
  assert.equal(nombreArchivo('productor-textil', 'K7PQ2M', new Date(2026, 11, 1, 14, 30)), '20261201-1430_productor-textil_K7PQ2M.json');
});

test('estructura del formato fijo y validación', () => {
  const b = new Bitacora({ sala: 'K7PQ2M', rol: 'productor-textil', alias: 'Ana', semilla: 1, config: { duracionRonda: 60, rondas: 15 } });
  b.registrar('CAMBIO_PARAMETRO', { turnos: 3 }, 1);
  b.error('fallo', 'pila');
  b.registrarRonda({ n: 1, parametros: {}, kpis: {}, propuestas: [] });
  const j = b.aJSON({ comentario: 'todo bien' });
  for (const k of ['formato', 'version_formato', 'version_app', 'sala', 'rol', 'alias', 'inicio', 'fin', 'semilla', 'config', 'entorno', 'fuenteDatos', 'rondas', 'eventos', 'errores', 'comentarioJugador']) {
    assert.ok(k in j, `falta ${k}`);
  }
  assert.equal(j.formato, 'simlinpro-bitacora');
  assert.equal(j.comentarioJugador, 'todo bien');
  assert.ok(validarBitacora(j).ok);
  assert.equal(validarBitacora({ ...j, formato: 'otro' }).ok, false);
  assert.equal(validarBitacora({ ...j, version_formato: 99 }).ok, false);
});

test('límite de ~5 MB: agrega los eventos de animación por ronda', () => {
  const b = new Bitacora({ sala: 'X', rol: 'anfitrion' });
  const relleno = 'x'.repeat(2000);
  for (let i = 0; i < Math.ceil(BITACORA.limiteBytes / 2000) + 200; i++) b.registrar('CAMION', { relleno, i }, Math.floor(i / 100));
  b.registrar('AVERIA', { actorId: 'productor-pan' }, 3);
  const tam = JSON.stringify(b.aJSON()).length;
  assert.ok(tam < BITACORA.limiteBytes, `tamaño ${tam}`);
  assert.ok(b.datos.eventos.some((e) => e.tipo === 'AGREGADO'));
  assert.ok(b.datos.eventos.some((e) => e.tipo === 'AVERIA'), 'los eventos no animados se conservan');
});

test('simular.mjs genera una bitácora válida y el analizador la lee', () => {
  const { bitacora, estado } = simular({ rondas: 8, semilla: 1, iteraciones: 60, mc: true, silencio: true, volatilidad: 1, averias: true });
  assert.ok(validarBitacora(bitacora).ok, JSON.stringify(validarBitacora(bitacora).errores));
  assert.equal(bitacora.rondas.length, 8);
  assert.deepEqual(entradaRonda(estado, 1, 'productor-pan').kpis, estado.historial[0].kpis['productor-pan']);
  const inf = analizar(normalizar(bitacora), 'prueba.json');
  assert.equal(inf.rondas, 8);
  assert.ok(Array.isArray(inf.hallazgos));
  assert.ok(inf.hallazgos.every((h) => ['crítico', 'alto', 'medio', 'bajo'].includes(h.gravedad)));
  assert.ok(!inf.hallazgos.some((h) => h.gravedad === 'crítico'), 'sin descuadres de inventario');
});
