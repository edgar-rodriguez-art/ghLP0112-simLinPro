#!/usr/bin/env node
// Partida sin interfaz: N rondas solo con bots → bitácora de ejemplo en logs/ejemplos/.
// Uso: node tools/simular.mjs --rondas 30 --semilla 1 [--iteraciones 200] [--sin-mc] [--salida logs/ejemplos] [--silencio]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearEstado } from '../js/motor/estado.js';
import { ejecutarFase, comprobarConservacion, registrarPropuesta } from '../js/motor/ronda.js';
import { generarPropuesta } from '../js/motor/montecarlo.js';
import { mercadoDesdeRespaldo } from '../js/datos/eurostat.js';
import { Bitacora, entradaRonda, sincronizarPropuestas, validarBitacora } from '../js/bitacora.js';
import { FASES } from '../js/config.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function leerArgs(argv) {
  const a = { rondas: 30, semilla: 1, iteraciones: 200, mc: true, salida: path.join(raiz, 'logs', 'ejemplos'), silencio: false, volatilidad: 1, averias: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === '--rondas') { a.rondas = Number(v); i++; }
    else if (k === '--semilla') { a.semilla = Number(v); i++; }
    else if (k === '--iteraciones') { a.iteraciones = Number(v); i++; }
    else if (k === '--volatilidad') { a.volatilidad = Number(v); i++; }
    else if (k === '--salida') { a.salida = path.resolve(v); i++; }
    else if (k === '--sin-mc') a.mc = false;
    else if (k === '--sin-averias') a.averias = false;
    else if (k === '--silencio') a.silencio = true;
    else if (k === '--sin-archivo') a.salida = null;
  }
  if (!Number.isInteger(a.rondas) || a.rondas < 1) throw new Error('--rondas debe ser un entero ≥ 1');
  return a;
}

export function simular(opciones) {
  const respaldo = JSON.parse(fs.readFileSync(path.join(raiz, 'data', 'eurostat-respaldo.json'), 'utf8'));
  const mercado = mercadoDesdeRespaldo(respaldo);
  const config = { duracionRonda: 60, rondas: opciones.rondas, volatilidad: opciones.volatilidad, averias: opciones.averias, semilla: opciones.semilla };
  const estado = crearEstado({ semilla: opciones.semilla, config, mercado });
  const sala = 'SIMBOT';
  const b = new Bitacora({ sala, rol: 'anfitrion', alias: 'simulador', semilla: opciones.semilla, config });
  b.fijarEntorno({ navegador: `node ${process.version} (sin interfaz)`, pantalla: 'ninguna', fpsMedio: null, latenciaMediaMs: 0 });
  b.fijarFuente(mercado.fuente);
  const actoresMc = Object.keys(estado.actores);
  const t0 = Date.now();
  for (let r = 1; r <= opciones.rondas && estado.fase !== 'fin'; r++) {
    for (const f of FASES) {
      const eventos = ejecutarFase(estado, f);
      for (const ev of eventos) {
        if (['FASE', 'CAMION', 'PRODUCCION', 'PEDIDO_INSUMO'].includes(ev.tipo) && !opciones.eventosAnimacion) continue;
        b.registrar(ev.tipo === 'CAMBIOS_APLICADOS' ? 'CAMBIO_PARAMETRO' : ev.tipo, ev.datos, estado.ronda);
      }
      const errores = comprobarConservacion(estado);
      if (errores.length) b.registrar('ERROR', { conservacion: errores }, estado.ronda);
    }
    // Cierre: Monte Carlo para un actor por ronda (rotando) y propuesta si cumple la regla.
    if (opciones.mc && estado.fase !== 'fin') {
      const actorId = actoresMc[(r - 1) % actoresMc.length];
      const res = generarPropuesta(estado, actorId, { iteraciones: opciones.iteraciones, horizonte: 5 });
      b.registrar('MONTECARLO', { actorId, actual: res.actual.margen, escenarios: res.escenarios.length, propone: Boolean(res.propuesta) }, estado.ronda);
      if (res.propuesta) {
        const { histograma, ...sinHist } = res.propuesta;
        const p = registrarPropuesta(estado, sinHist);
        b.registrar('PROPUESTA', { id: p.id, actorId, cambios: p.cambios, riesgo: p.riesgo, texto: p.texto }, estado.ronda);
      }
    }
    b.registrarRonda(entradaRonda(estado, estado.ronda));
    if (!opciones.silencio) {
      const g = estado.historial.at(-1).global;
      process.stdout.write(`Ronda ${String(estado.ronda).padStart(2)} · servicio ${String(g.servicio).padStart(6)} % · margen total ${String(Math.round(g.margenTotal)).padStart(6)} € · látigo máx ${g.latigoMax}\n`);
    }
  }
  sincronizarPropuestas(b, estado);
  const bitacora = b.aJSON({ comentario: 'Partida generada automáticamente por tools/simular.mjs (solo bots).' });
  return { estado, bitacora, ms: Date.now() - t0 };
}

const esPrincipal = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (esPrincipal) {
  const op = leerArgs(process.argv.slice(2));
  const { estado, bitacora, ms } = simular(op);
  const v = validarBitacora(bitacora);
  if (!v.ok) { console.error('Bitácora inválida:', v.errores); process.exit(1); }
  const conservacion = comprobarConservacion(estado);
  if (conservacion.length) { console.error('Descuadre de inventario:', conservacion); process.exit(1); }
  if (op.salida) {
    fs.mkdirSync(op.salida, { recursive: true });
    const nombre = `${bitacora.inicio.slice(0, 10).replace(/-/g, '')}-sim_anfitrion_SIMBOT-s${op.semilla}-r${op.rondas}.json`;
    const destino = path.join(op.salida, nombre);
    fs.writeFileSync(destino, JSON.stringify(bitacora, null, 1));
    console.log(`\nPartida completada: ${estado.ronda} rondas en ${ms} ms. Bitácora válida → ${path.relative(process.cwd(), destino)}`);
  } else console.log(`\nPartida completada: ${estado.ronda} rondas en ${ms} ms.`);
  const props = estado.propuestas;
  console.log(`Propuestas: ${props.length} (aceptadas ${props.filter((p) => p.estado === 'aceptada').length}, rechazadas ${props.filter((p) => p.estado === 'rechazada').length}, caducadas ${props.filter((p) => p.estado === 'caducada').length})`);
}
