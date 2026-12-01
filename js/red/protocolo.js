// Protocolo de mensajes anfitrión ↔ clientes: tipos, construcción y validación.
// Lógica pura (testeable en Node).
import { VERSION_PROTOCOLO, SECTORES, ALFABETO_SALA, LONGITUD_SALA, DATOS_SECTOR } from '../config.js';
import { kpisActor } from '../motor/metricas.js';
import { precioDistribuidor, manejaSector } from '../motor/mercado.js';

export const MENSAJES_CLIENTE = ['HOLA', 'CAMBIAR_PARAMETROS', 'RESPUESTA_PROPUESTA', 'LISTO', 'CHAT', 'PING', 'ADIOS'];
export const MENSAJES_ANFITRION = ['BIENVENIDA', 'ESTADO', 'EVENTO', 'PROPUESTA', 'FIN_RONDA', 'ERROR', 'PONG', 'ROLES', 'CHAT', 'SALA_CERRADA', 'EXPULSADO', 'FIN_PARTIDA'];

export const ROLES_DESEABLES = ['productor-pan', 'productor-textil', 'productor-electronica', 'distribuidor', 'comprador'];

export const TAM_MAX_MENSAJE = 16 * 1024;

export function crearMensaje(tipo, datos = {}) {
  return { ...datos, tipo, v: VERSION_PROTOCOLO, ts: Date.now() };
}

/** Genera un código de sala de 6 caracteres legibles (sin 0/O ni 1/I). */
export function generarCodigoSala(aleatorio = Math.random) {
  let c = '';
  for (let i = 0; i < LONGITUD_SALA; i++) c += ALFABETO_SALA[Math.floor(aleatorio() * ALFABETO_SALA.length)];
  return c;
}

export function esCodigoSalaValido(c) {
  if (typeof c !== 'string' || c.length !== LONGITUD_SALA) return false;
  return [...c].every((ch) => ALFABETO_SALA.includes(ch));
}

export function normalizarCodigoSala(c) {
  return String(c ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Alias seguro: 1–20 caracteres, letras, números, espacios y - _ . */
export function limpiarAlias(a) {
  if (typeof a !== 'string') return null;
  const t = a.normalize('NFC').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 20);
  return t.length ? t : null;
}

const esObjetoPlano = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * Valida un mensaje recibido de un cliente.
 * @returns {{ok: true, msg: object} | {ok: false, error: string}}
 */
export function validarMensajeCliente(msg) {
  let m = msg;
  if (typeof m === 'string') {
    if (m.length > TAM_MAX_MENSAJE) return { ok: false, error: 'mensaje demasiado grande' };
    try { m = JSON.parse(m); } catch { return { ok: false, error: 'JSON inválido' }; }
  }
  if (!esObjetoPlano(m)) return { ok: false, error: 'mensaje no es un objeto' };
  let tam = 0;
  try { tam = JSON.stringify(m).length; } catch { return { ok: false, error: 'mensaje no serializable' }; }
  if (tam > TAM_MAX_MENSAJE) return { ok: false, error: 'mensaje demasiado grande' };
  if (!MENSAJES_CLIENTE.includes(m.tipo)) return { ok: false, error: `tipo desconocido: ${String(m.tipo).slice(0, 30)}` };
  if (m.v !== VERSION_PROTOCOLO) return { ok: false, error: `versión de protocolo incompatible: ${m.v}` };
  if (!Number.isFinite(m.ts)) return { ok: false, error: 'ts inválido' };
  switch (m.tipo) {
    case 'HOLA': {
      const alias = limpiarAlias(m.alias);
      if (!alias) return { ok: false, error: 'alias inválido' };
      if (typeof m.rolDeseado !== 'string' || !(ROLES_DESEABLES.includes(m.rolDeseado) || /^(distribuidor|comprador)-\d$/.test(m.rolDeseado))) {
        return { ok: false, error: 'rol deseado inválido' };
      }
      if (m.sector !== undefined && m.sector !== null && !SECTORES.includes(m.sector)) return { ok: false, error: 'sector inválido' };
      return { ok: true, msg: { tipo: m.tipo, v: m.v, ts: m.ts, alias, rolDeseado: m.rolDeseado, sector: m.sector ?? null, idSesion: typeof m.idSesion === 'string' ? m.idSesion.slice(0, 40) : null } };
    }
    case 'CAMBIAR_PARAMETROS': {
      if (!esObjetoPlano(m.cambios)) return { ok: false, error: 'cambios debe ser un objeto' };
      const claves = Object.keys(m.cambios);
      if (!claves.length || claves.length > 12) return { ok: false, error: 'número de cambios inválido' };
      for (const k of claves) {
        const v = m.cambios[k];
        if (!/^[a-zA-Z]{1,30}$/.test(k)) return { ok: false, error: `parámetro inválido: ${k.slice(0, 30)}` };
        if (!['number', 'string', 'boolean'].includes(typeof v)) return { ok: false, error: `valor inválido en ${k}` };
        if (typeof v === 'string' && v.length > 40) return { ok: false, error: `valor demasiado largo en ${k}` };
      }
      return { ok: true, msg: m };
    }
    case 'RESPUESTA_PROPUESTA':
      if (typeof m.idPropuesta !== 'string' || m.idPropuesta.length > 40) return { ok: false, error: 'idPropuesta inválido' };
      if (typeof m.acepta !== 'boolean') return { ok: false, error: 'acepta debe ser booleano' };
      return { ok: true, msg: m };
    case 'CHAT': {
      if (typeof m.texto !== 'string') return { ok: false, error: 'texto inválido' };
      const texto = m.texto.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);
      if (!texto) return { ok: false, error: 'texto vacío' };
      return { ok: true, msg: { ...m, texto } };
    }
    case 'PING':
      return { ok: true, msg: { tipo: 'PING', v: m.v, ts: m.ts, t: Number.isFinite(m.t) ? m.t : m.ts } };
    default:
      return { ok: true, msg: { tipo: m.tipo, v: m.v, ts: m.ts } };
  }
}

/** Valida (de forma ligera) un mensaje del anfitrión recibido por un cliente. */
export function validarMensajeAnfitrion(m) {
  if (!esObjetoPlano(m)) return { ok: false, error: 'mensaje no es un objeto' };
  if (!MENSAJES_ANFITRION.includes(m.tipo)) return { ok: false, error: 'tipo desconocido' };
  if (m.v !== VERSION_PROTOCOLO) return { ok: false, error: 'versión incompatible' };
  return { ok: true, msg: m };
}

// ---------- Vistas del estado por rol ----------

function kpisEtiqueta(a, k) {
  if (!k) return [];
  if (a.tipo === 'productor') return [{ etiqueta: 'OEE', valor: `${Math.round(k.oee)} %` }, { etiqueta: 'Stock', valor: String(k.invProducto) }];
  if (a.tipo === 'distribuidor') return [{ etiqueta: 'OTIF', valor: `${Math.round(k.otif)} %` }, { etiqueta: 'Margen', valor: `${Math.round(k.margen)} €` }];
  return [{ etiqueta: 'Servicio', valor: `${Math.round(k.servicio)} %` }, { etiqueta: 'Satisf.', valor: String(Math.round(k.satisfaccion)) }];
}

/** Resumen público de todos los actores (etiquetas de la escena, tabla de jugadores). */
export function resumenPublico(estado) {
  const ultimo = estado.historial.at(-1);
  return Object.values(estado.actores).map((a) => {
    const k = ultimo?.kpis[a.id];
    return {
      id: a.id, tipo: a.tipo, sector: a.tipo === 'comprador' ? a.params.sector : a.sector, nombre: a.nombre,
      controlador: a.controlador, alias: a.alias, conectado: a.conectado ?? null,
      kpis: kpisEtiqueta(a, k), averiado: Boolean(a.averiado), rotura: Boolean(k?.rotura),
      margen: k?.margen ?? 0, servicio: k?.servicio ?? 100, caja: a.caja ?? 0,
    };
  });
}

/** Ofertas vigentes de los distribuidores (lo que ve un comprador). */
export function ofertas(estado) {
  return Object.values(estado.actores).filter((a) => a.tipo === 'distribuidor').map((d) => ({
    id: d.id, nombre: d.nombre,
    precios: Object.fromEntries(SECTORES.filter((s) => manejaSector(d, s)).map((s) => [s, precioDistribuidor(d, s)])),
  }));
}

/** Instantánea con solo los datos que necesita cada rol. */
export function snapshotParaRol(estado, actorId, opciones = {}) {
  const base = {
    ronda: estado.ronda, fase: estado.fase, rondas: estado.config.rondas,
    duracionRonda: estado.config.duracionRonda,
    publico: resumenPublico(estado),
    global: estado.historial.at(-1)?.global ?? null,
    fuenteDatos: estado.mercado.fuente,
  };
  if (actorId === 'anfitrion') return { ...base, ...opciones };
  const a = estado.actores[actorId];
  if (!a) return base;
  const { r, bot, ...propio } = a;
  const historia = estado.historial.slice(-12).map((h) => ({ ronda: h.ronda, kpis: h.kpis[actorId] }));
  const extra = {};
  if (a.tipo === 'productor') {
    extra.proveedores = Object.values(estado.proveedores).filter((p) => p.sector === a.sector)
      .map(({ id, nombre, precio, plazo, fiabilidad }) => ({ id, nombre, precio, plazo, fiabilidad }));
    extra.pedidosInsumo = estado.pedidosInsumo.filter((p) => p.productor === actorId);
    extra.datosSector = DATOS_SECTOR[a.sector];
  } else if (a.tipo === 'distribuidor') {
    extra.pedidos = estado.pedidosCompra.filter((p) => p.distribuidor === actorId);
    extra.preciosProductores = Object.fromEntries(SECTORES.map((s) => [s, estado.actores[`productor-${s}`].params.precioVenta]));
  } else {
    extra.ofertas = ofertas(estado);
    extra.pedidos = estado.pedidosCompra.filter((p) => p.comprador === actorId);
    extra.datosSector = DATOS_SECTOR[a.params.sector];
  }
  return {
    ...base,
    actor: propio,
    historia,
    cambiosPendientes: estado.cambiosPendientes[actorId] ?? null,
    propuestas: estado.propuestas.filter((p) => p.actorId === actorId).slice(-10),
    ...extra,
  };
}

/** KPIs actuales (para tests y HUD). */
export { kpisActor };
