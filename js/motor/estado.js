// Modelo del mundo. Lógica pura: sin DOM ni Three.js.
import {
  SECTORES, DATOS_SECTOR, PROVEEDORES, PARAMETROS, PLAZAS, parametrosIniciales,
} from '../config.js';
import { Rng, mezclarSemilla } from './prng.js';

export const TIPOS_ACTOR = ['productor', 'distribuidor', 'comprador'];

/** Datos de mercado neutros (sin Eurostat): sin tendencia, volatilidad moderada, sin estacionalidad. */
export function mercadoNeutro() {
  const m = { fuente: { origen: 'neutro', ultimoPeriodo: null }, mesInicio: 0, sectores: {} };
  for (const s of SECTORES) {
    m.sectores[s] = {
      tendencia: 0, volatilidad: 0.03, estacionalidad: Array(12).fill(1),
      tendenciaPrecio: 0, volatilidadPrecio: 0.01,
    };
  }
  m.ipca = { tendencia: 0.02 };
  return m;
}

function nuevoAcumulador() {
  return {
    // productor
    producido: 0, buenos: 0, defectos: 0, vendido: 0, solicitado: 0, insumoPedido: 0,
    insumoConsumido: 0, capacidadTeorica: 0, disponibilidad: 1, rotura: false,
    // distribuidor
    comprado: 0, demandado: 0, entregado: 0, entregadoATiempo: 0, retrasado: 0, cancelado: 0,
    sumaLeadTime: 0, nLeadTime: 0,
    // comprador
    pedido: 0, recibido: 0, recibidoATiempo: 0, gasto: 0, excedente: 0, sinOferta: 0,
    // común
    ingresos: 0, costes: 0,
  };
}

export function idProductor(sector) { return `productor-${sector}`; }

export function crearActor(estado, tipo, opciones = {}) {
  const sector = opciones.sector ?? (tipo === 'comprador' ? 'pan' : null);
  const params = parametrosIniciales(tipo, sector);
  const base = {
    id: opciones.id, tipo, sector, nombre: opciones.nombre ?? opciones.id,
    controlador: 'bot', alias: null, params, caja: 0, r: nuevoAcumulador(),
  };
  // Personalidad del bot: fija y determinista con la semilla.
  const rngBot = new Rng(mezclarSemilla(estado.semilla, hashTexto(opciones.id)));
  if (tipo === 'productor') {
    Object.assign(base, {
      stockInsumo: params.puntoPedido + Math.round(params.cantidadPedido / 2),
      stockProducto: Math.round(DATOS_SECTOR[sector].demandaBase * 0.4),
      averiado: false, rachaFaltante: 0, rachaExceso: 0, costeMedioInsumo: DATOS_SECTOR[sector].costeInsumo,
      bot: { margenObjetivo: rngBot.uniforme(0.20, 0.35) },
    });
  } else if (tipo === 'distribuidor') {
    params.margen = Math.round(rngBot.uniforme(10, 20));
    Object.assign(base, {
      stock: Object.fromEntries(SECTORES.map((s) => [s, 0])),
      costeMedio: Object.fromEntries(SECTORES.map((s) => [s, DATOS_SECTOR[s].precioReferencia * 0.8])),
      demandaHist: Object.fromEntries(SECTORES.map((s) => [s, []])),
      bot: { margen: params.margen },
    });
  } else if (tipo === 'comprador') {
    params.sector = sector;
    params.cantidad = parametrosIniciales('comprador', sector).cantidad;
    params.precioMax = Math.round(DATOS_SECTOR[sector].precioReferencia * rngBot.uniforme(1.3, 1.6) * 10) / 10;
    params.prioridad = rngBot.elegir(['precio', 'plazo', 'calidad']);
    Object.assign(base, {
      satisfaccion: 70,
      bot: { factorDemanda: rngBot.uniforme(0.9, 1.1) },
    });
  }
  return base;
}

export function hashTexto(t) {
  let h = 2166136261;
  for (let i = 0; i < String(t).length; i++) h = Math.imul(h ^ String(t).charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Crea el estado inicial del mundo.
 * @param {object} o { semilla, config: {duracionRonda, rondas, volatilidad, averias}, mercado }
 */
export function crearEstado(o = {}) {
  const semilla = (o.semilla ?? o.config?.semilla ?? 12345) >>> 0;
  const estado = {
    version: 1,
    semilla,
    rng: mezclarSemilla(semilla, 7),
    ronda: 0,
    fase: 'espera',
    seq: 0,
    config: {
      duracionRonda: 60, rondas: 15, volatilidad: 1, averias: true, semilla,
      ...(o.config ?? {}),
    },
    mercado: o.mercado ?? mercadoNeutro(),
    indices: {},
    proveedores: {},
    actores: {},
    pedidosInsumo: [],
    pedidosCompra: [],
    enRuta: [],
    cambiosPendientes: {},
    propuestas: [],
    contabilidad: {},
    historial: [],
  };
  for (const s of SECTORES) {
    estado.indices[s] = { precio: 1, demanda: 1 };
    estado.contabilidad[s] = {
      insumoRecibido: 0, insumoConsumido: 0, producido: 0, descartado: 0, entregado: 0, inicialProducto: 0, inicialInsumo: 0,
    };
  }
  for (const p of PROVEEDORES) {
    estado.proveedores[p.id] = {
      ...p, tipo: 'proveedor', controlador: 'bot',
      precio: round2(DATOS_SECTOR[p.sector].costeInsumo * p.factorPrecio),
    };
  }
  for (const s of SECTORES) {
    agregarActor(estado, crearActor(estado, 'productor', { id: idProductor(s), sector: s, nombre: `Productor · ${DATOS_SECTOR[s].nombre}` }));
  }
  for (let i = 1; i <= PLAZAS.distribuidoresIniciales; i++) {
    agregarActor(estado, crearActor(estado, 'distribuidor', { id: `distribuidor-${i}`, nombre: `Distribuidor ${i}` }));
  }
  SECTORES.forEach((s, i) => {
    const c = agregarActor(estado, crearActor(estado, 'comprador', { id: `comprador-${i + 1}`, sector: s, nombre: `Comprador ${i + 1} · ${DATOS_SECTOR[s].producto}` }));
    // Reparto inicial de clientes entre distribuidores.
    c.ultimoDistribuidor = `distribuidor-${(i % PLAZAS.distribuidoresIniciales) + 1}`;
  });
  for (const s of SECTORES) {
    const p = estado.actores[idProductor(s)];
    estado.contabilidad[s].inicialProducto = p.stockProducto;
    estado.contabilidad[s].inicialInsumo = p.stockInsumo;
  }
  return estado;
}

export function agregarActor(estado, actor) {
  estado.actores[actor.id] = actor;
  return actor;
}

export function actoresDeTipo(estado, tipo) {
  return Object.values(estado.actores).filter((a) => a.tipo === tipo);
}

/** Crea una plaza nueva de distribuidor o comprador (para jugadores humanos). Devuelve null si no hay plazas. */
export function crearPlaza(estado, tipo, sector) {
  if (tipo === 'distribuidor') {
    const n = actoresDeTipo(estado, 'distribuidor').length;
    if (n >= PLAZAS.distribuidoresMax) return null;
    const id = `distribuidor-${n + 1}`;
    const a = agregarActor(estado, crearActor(estado, 'distribuidor', { id, nombre: `Distribuidor ${n + 1}` }));
    return a;
  }
  if (tipo === 'comprador') {
    const n = actoresDeTipo(estado, 'comprador').length;
    if (n >= PLAZAS.compradoresMax) return null;
    const s = SECTORES.includes(sector) ? sector : 'pan';
    const id = `comprador-${n + 1}`;
    return agregarActor(estado, crearActor(estado, 'comprador', { id, sector: s, nombre: `Comprador ${n + 1} · ${DATOS_SECTOR[s].producto}` }));
  }
  return null;
}

/** Plazas que nunca puede ocupar un humano (bots obligatorios). */
export function esPlazaFijaDeBot(id) {
  if (id === 'distribuidor-1') return true;
  const m = /^comprador-(\d+)$/.exec(id);
  return Boolean(m && Number(m[1]) <= PLAZAS.compradoresBot);
}

/** Clon profundo (el estado es JSON puro). */
export function clonar(estado) {
  return typeof structuredClone === 'function' ? structuredClone(estado) : JSON.parse(JSON.stringify(estado));
}

/** Clon ligero para simulación: recorta historial y propuestas. */
export function clonarParaSimulacion(estado) {
  const { historial, propuestas, ...resto } = estado;
  const c = clonar(resto);
  c.historial = historial.slice(-4).map((h) => clonar(h));
  c.propuestas = [];
  return c;
}

export function round2(x) { return Math.round(x * 100) / 100; }

// ---------- Validación de parámetros ----------

/**
 * Valida un cambio de parámetro para un actor.
 * @returns {{ok: boolean, valor?: any, error?: string}}
 */
export function validarParametro(estado, actor, param, valor) {
  if (!actor || !PARAMETROS[actor.tipo]) return { ok: false, error: 'actor desconocido' };
  const def = PARAMETROS[actor.tipo][param];
  if (!def) return { ok: false, error: `parámetro no permitido: ${param}` };
  switch (def.tipo) {
    case 'entero':
    case 'numero': {
      const n = Number(valor);
      if (typeof valor === 'boolean' || valor === null || valor === '' || !Number.isFinite(n)) return { ok: false, error: `${param}: no es un número` };
      if (n < def.min || n > def.max) return { ok: false, error: `${param}: fuera de rango [${def.min}, ${def.max}]` };
      return { ok: true, valor: def.tipo === 'entero' ? Math.round(n) : round2(n) };
    }
    case 'bool':
      if (typeof valor !== 'boolean') return { ok: false, error: `${param}: debe ser verdadero o falso` };
      return { ok: true, valor };
    case 'opcion':
      if (!def.opciones.includes(valor)) return { ok: false, error: `${param}: opción no válida` };
      return { ok: true, valor };
    case 'sector':
      if (!SECTORES.includes(valor)) return { ok: false, error: `${param}: sector no válido` };
      return { ok: true, valor };
    case 'proveedor': {
      const p = estado.proveedores[valor];
      if (!p || p.sector !== actor.sector) return { ok: false, error: `${param}: proveedor no válido para el sector` };
      return { ok: true, valor };
    }
    case 'distribuidor':
      if (valor !== 'cualquiera' && estado.actores[valor]?.tipo !== 'distribuidor') return { ok: false, error: `${param}: distribuidor no válido` };
      return { ok: true, valor };
    default:
      return { ok: false, error: 'tipo de parámetro desconocido' };
  }
}

/**
 * Encola cambios de parámetros; se aplican al inicio de la siguiente fase de producción.
 * @returns {{aceptados: object, rechazados: Array<{param, error}>}}
 */
export function encolarCambios(estado, actorId, cambios) {
  const actor = estado.actores[actorId];
  const aceptados = {};
  const rechazados = [];
  if (!actor) return { aceptados, rechazados: [{ param: '*', error: 'actor desconocido' }] };
  if (!cambios || typeof cambios !== 'object' || Array.isArray(cambios)) return { aceptados, rechazados: [{ param: '*', error: 'formato inválido' }] };
  for (const [param, valor] of Object.entries(cambios)) {
    const v = validarParametro(estado, actor, param, valor);
    if (v.ok) aceptados[param] = v.valor;
    else rechazados.push({ param, error: v.error });
  }
  if (Object.keys(aceptados).length) {
    estado.cambiosPendientes[actorId] = { ...(estado.cambiosPendientes[actorId] ?? {}), ...aceptados };
  }
  return { aceptados, rechazados };
}

/** Aplica los cambios encolados a los parámetros (inicio de producción). */
export function aplicarCambiosPendientes(estado) {
  const aplicados = [];
  for (const [id, cambios] of Object.entries(estado.cambiosPendientes)) {
    const a = estado.actores[id];
    if (!a) continue;
    Object.assign(a.params, cambios);
    if (a.tipo === 'comprador' && 'sector' in cambios) a.sector = cambios.sector;
    aplicados.push({ actorId: id, cambios });
  }
  estado.cambiosPendientes = {};
  return aplicados;
}

export { nuevoAcumulador };
