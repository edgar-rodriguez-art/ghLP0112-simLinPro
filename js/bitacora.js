// Bitácora: registro de eventos y descarga del JSON (formato fijo, sección 8 de CLAUDE.md).
// El núcleo no depende del DOM (lo usa también tools/simular.mjs en Node).
import { VERSION_APP, VERSION_FORMATO_BITACORA, BITACORA } from './config.js';

export const FORMATO = 'simlinpro-bitacora';
// Eventos de animación que se agregan por ronda si la bitácora supera el límite.
const EVENTOS_ANIMACION = new Set(['CAMION', 'PRODUCCION', 'PEDIDO_INSUMO', 'FASE', 'RETRASO', 'DECISIONES_BOTS', 'SIN_OFERTA', 'FALTANTE_INSUMO', 'CANCELACION']);

const dos = (n) => String(n).padStart(2, '0');

export function nombreArchivo(rol, sala, fecha = new Date()) {
  const f = `${fecha.getFullYear()}${dos(fecha.getMonth() + 1)}${dos(fecha.getDate())}-${dos(fecha.getHours())}${dos(fecha.getMinutes())}`;
  const limpio = (t) => String(t ?? 'x').replace(/[^A-Za-z0-9-]/g, '').slice(0, 40) || 'x';
  return `${f}_${limpio(rol)}_${limpio(sala)}.json`;
}

export class Bitacora {
  constructor({ sala, rol, alias, semilla, config } = {}) {
    this.datos = {
      formato: FORMATO,
      version_formato: VERSION_FORMATO_BITACORA,
      version_app: VERSION_APP,
      sala: sala ?? null,
      rol: rol ?? null,
      alias: alias ?? null,
      inicio: new Date().toISOString(),
      fin: null,
      semilla: semilla ?? null,
      config: config ?? {},
      entorno: { navegador: null, pantalla: null, fpsMedio: null, latenciaMediaMs: null },
      fuenteDatos: { origen: null, ultimoPeriodo: null },
      rondas: [],
      eventos: [],
      errores: [],
      comentarioJugador: '',
    };
    this._bytes = 2000;
    this._agregado = false;
  }

  fijar(campos) {
    for (const [k, v] of Object.entries(campos)) {
      if (k in this.datos && v !== undefined) this.datos[k] = v;
    }
  }

  fijarEntorno(entorno) { Object.assign(this.datos.entorno, entorno); }

  fijarFuente(fuente) {
    if (!fuente) return;
    this.datos.fuenteDatos = { origen: fuente.origen ?? null, ultimoPeriodo: fuente.ultimoPeriodo ?? null };
  }

  registrar(tipo, datos = {}, ronda = null) {
    const ev = { ts: new Date().toISOString(), tipo, datos };
    if (ronda !== null) ev.ronda = ronda;
    if (this._agregado && EVENTOS_ANIMACION.has(tipo)) {
      this._contarAgregado(ev);
      return;
    }
    this.datos.eventos.push(ev);
    this._sumar(ev);
  }

  error(mensaje, pila = '') {
    const e = { ts: new Date().toISOString(), mensaje: String(mensaje).slice(0, 1000), pila: String(pila ?? '').slice(0, 4000) };
    this.datos.errores.push(e);
    this._sumar(e);
  }

  /** Guarda (o sustituye) la entrada de una ronda: { n, parametros, kpis, propuestas }. */
  registrarRonda(entrada) {
    const i = this.datos.rondas.findIndex((r) => r.n === entrada.n);
    if (i >= 0) this.datos.rondas[i] = entrada;
    else this.datos.rondas.push(entrada);
    this._sumar(entrada);
  }

  _sumar(obj) {
    this._bytes += JSON.stringify(obj).length + 2;
    if (!this._agregado && this._bytes > BITACORA.limiteBytes * 0.9) this.compactar();
  }

  _contarAgregado(ev) {
    const n = ev.ronda ?? ev.datos?.ronda ?? null;
    let ag = this.datos.eventos.find((e) => e.tipo === 'AGREGADO' && e.datos.ronda === n);
    if (!ag) {
      ag = { ts: ev.ts, tipo: 'AGREGADO', datos: { ronda: n, conteo: {} } };
      this.datos.eventos.push(ag);
    }
    ag.datos.conteo[ev.tipo] = (ag.datos.conteo[ev.tipo] ?? 0) + 1;
  }

  /** Agrega los eventos de animación por ronda para no superar ~5 MB. */
  compactar() {
    this._agregado = true;
    const resto = [];
    const viejos = this.datos.eventos;
    this.datos.eventos = resto;
    for (const ev of viejos) {
      if (EVENTOS_ANIMACION.has(ev.tipo)) this._contarAgregado(ev);
      else resto.push(ev);
    }
    this._bytes = JSON.stringify(this.datos).length;
  }

  aJSON({ comentario } = {}) {
    const d = structuredClone(this.datos);
    d.fin = new Date().toISOString();
    if (typeof comentario === 'string') d.comentarioJugador = comentario.slice(0, 2000);
    return d;
  }

  nombreArchivo(fecha = new Date()) { return nombreArchivo(this.datos.rol, this.datos.sala, fecha); }
}

/** Validación estructural de una bitácora (la usan las pruebas y tools/analizar-logs.mjs). */
export function validarBitacora(b) {
  const errores = [];
  if (!b || typeof b !== 'object') return { ok: false, errores: ['no es un objeto'] };
  if (b.formato !== FORMATO) errores.push(`formato inesperado: ${b.formato}`);
  if (!Number.isInteger(b.version_formato) || b.version_formato < 1) errores.push('version_formato inválida');
  else if (b.version_formato > VERSION_FORMATO_BITACORA) errores.push(`version_formato ${b.version_formato} más nueva que la soportada`);
  for (const k of ['version_app', 'rol', 'inicio']) if (typeof b[k] !== 'string') errores.push(`falta ${k}`);
  for (const k of ['rondas', 'eventos', 'errores']) if (!Array.isArray(b[k])) errores.push(`${k} debe ser un array`);
  for (const k of ['config', 'entorno', 'fuenteDatos']) if (!b[k] || typeof b[k] !== 'object') errores.push(`falta ${k}`);
  if (Array.isArray(b.rondas)) {
    b.rondas.forEach((r, i) => {
      if (!Number.isInteger(r.n)) errores.push(`rondas[${i}].n inválido`);
      for (const k of ['parametros', 'kpis']) if (!r[k] || typeof r[k] !== 'object') errores.push(`rondas[${i}].${k} falta`);
      if (!Array.isArray(r.propuestas)) errores.push(`rondas[${i}].propuestas debe ser un array`);
    });
  }
  return { ok: errores.length === 0, errores };
}

// ---------- Solo navegador ----------

/** Captura errores globales en la bitácora. */
export function instalarCapturaErrores(bitacora, w = globalThis.window) {
  if (!w) return;
  w.addEventListener('error', (e) => bitacora.error(e.message ?? 'error', e.error?.stack ?? `${e.filename}:${e.lineno}`));
  w.addEventListener('unhandledrejection', (e) => bitacora.error(`Promesa rechazada: ${e.reason?.message ?? e.reason}`, e.reason?.stack ?? ''));
}

export function descargarJSON(nombre, objeto) {
  const blob = new Blob([JSON.stringify(objeto, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function datosEntornoNavegador() {
  if (typeof navigator === 'undefined') return {};
  return {
    navegador: navigator.userAgent.slice(0, 200),
    pantalla: `${screen.width}x${screen.height}`,
  };
}

/** Entrada de ronda de la bitácora a partir del historial del motor (anfitrión: todos los actores). */
export function entradaRonda(estado, n, actorId = 'anfitrion') {
  const h = estado.historial.find((x) => x.ronda === n);
  if (!h) return null;
  const propuestas = estado.propuestas
    .filter((p) => p.creada === n && (actorId === 'anfitrion' || p.actorId === actorId))
    .map((p) => ({
      id: p.id, actorId: p.actorId, origen: p.origen, cambios: p.cambios, estado: p.estado,
      impactoEsperado: p.impactoEsperado, riesgo: p.riesgo, texto: p.texto, rondaDecision: p.rondaDecision,
    }));
  if (actorId === 'anfitrion') {
    return { n, parametros: h.parametros, kpis: { global: h.global, actores: h.kpis }, propuestas };
  }
  return { n, parametros: h.parametros[actorId] ?? {}, kpis: h.kpis[actorId] ?? {}, propuestas };
}

/** Actualiza el estado de las propuestas ya registradas (aceptada/rechazada/caducada). */
export function sincronizarPropuestas(bitacora, estado) {
  const porId = new Map(estado.propuestas.map((p) => [p.id, p]));
  for (const r of bitacora.datos.rondas) {
    for (const p of r.propuestas) {
      const actual = porId.get(p.id);
      if (actual) p.estado = actual.estado;
    }
  }
}
