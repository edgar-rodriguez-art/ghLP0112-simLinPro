import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  crearMensaje, validarMensajeCliente, generarCodigoSala, esCodigoSalaValido, limpiarAlias, snapshotParaRol, normalizarCodigoSala,
} from '../js/red/protocolo.js';
import { VERSION_PROTOCOLO } from '../js/config.js';
import { crearEstado } from '../js/motor/estado.js';
import { simularRonda } from '../js/motor/ronda.js';

test('código de sala: 6 caracteres sin 0/O ni 1/I', () => {
  for (let i = 0; i < 500; i++) {
    const c = generarCodigoSala();
    assert.equal(c.length, 6);
    assert.doesNotMatch(c, /[01OI]/);
    assert.ok(esCodigoSalaValido(c));
  }
  assert.equal(esCodigoSalaValido('ABC0EF'), false);
  assert.equal(esCodigoSalaValido('ABCDE'), false);
  assert.equal(normalizarCodigoSala(' k7pq-2m '), 'K7PQ2M');
});

test('mensajes válidos del cliente', () => {
  assert.ok(validarMensajeCliente(crearMensaje('HOLA', { alias: 'Ana', rolDeseado: 'productor-textil' })).ok);
  assert.ok(validarMensajeCliente(crearMensaje('HOLA', { alias: 'Luis', rolDeseado: 'comprador', sector: 'pan' })).ok);
  assert.ok(validarMensajeCliente(crearMensaje('CAMBIAR_PARAMETROS', { cambios: { turnos: 2 } })).ok);
  assert.ok(validarMensajeCliente(crearMensaje('RESPUESTA_PROPUESTA', { idPropuesta: 'prop-1', acepta: true })).ok);
  assert.ok(validarMensajeCliente(crearMensaje('PING', { t: 5 })).ok);
  assert.ok(validarMensajeCliente(crearMensaje('LISTO')).ok);
  assert.ok(validarMensajeCliente(JSON.stringify(crearMensaje('CHAT', { texto: 'hola' }))).ok);
});

test('mensajes inválidos se rechazan con motivo', () => {
  const casos = [
    null, 42, [], 'no es json',
    { tipo: 'HOLA', v: VERSION_PROTOCOLO + 1, ts: 1, alias: 'a', rolDeseado: 'comprador' },
    { tipo: 'ROBAR', v: VERSION_PROTOCOLO, ts: 1 },
    { tipo: 'HOLA', v: VERSION_PROTOCOLO, alias: 'a', rolDeseado: 'comprador' },
    crearMensaje('HOLA', { alias: '<<<>>>', rolDeseado: 'comprador' }),
    crearMensaje('HOLA', { alias: 'Ana', rolDeseado: 'anfitrion' }),
    crearMensaje('HOLA', { alias: 'Ana', rolDeseado: 'comprador', sector: 'acero' }),
    crearMensaje('CAMBIAR_PARAMETROS', { cambios: [] }),
    crearMensaje('CAMBIAR_PARAMETROS', { cambios: {} }),
    crearMensaje('CAMBIAR_PARAMETROS', { cambios: { turnos: { a: 1 } } }),
    crearMensaje('CAMBIAR_PARAMETROS', { cambios: { '__proto__x': 1 } }),
    crearMensaje('RESPUESTA_PROPUESTA', { idPropuesta: 'p', acepta: 'sí' }),
    crearMensaje('CHAT', { texto: '   ' }),
    crearMensaje('CHAT', { texto: 'x'.repeat(20000) }),
  ];
  for (const c of casos) {
    const r = validarMensajeCliente(c);
    assert.equal(r.ok, false, JSON.stringify(c)?.slice(0, 80));
    assert.equal(typeof r.error, 'string');
  }
});

test('alias limpio: sin HTML y con longitud máxima', () => {
  assert.equal(limpiarAlias('  Ana <b>  '), 'Ana b');
  assert.equal(limpiarAlias('x'.repeat(50)).length, 20);
  assert.equal(limpiarAlias(''), null);
  assert.equal(limpiarAlias('José Ñu'), 'José Ñu');
});

test('la instantánea de un rol no incluye datos privados de otros actores', () => {
  const e = crearEstado({ semilla: 1 });
  simularRonda(e);
  const s = snapshotParaRol(e, 'productor-textil');
  assert.equal(s.actor.id, 'productor-textil');
  assert.ok(s.proveedores.every((p) => p.id && p.precio > 0));
  assert.ok(!('actores' in s));
  for (const p of s.publico) {
    assert.ok(!('params' in p) && !('stockInsumo' in p), 'el resumen público no lleva parámetros');
  }
  const c = snapshotParaRol(e, 'comprador-1');
  assert.ok(Array.isArray(c.ofertas));
  assert.ok(c.pedidos.every((p) => p.comprador === 'comprador-1'));
  const json = JSON.stringify(s);
  assert.ok(json.length < 20000, `instantánea demasiado grande: ${json.length}`);
});
