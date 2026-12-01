// IA de los roles libres y de los proveedores. Deterministas con la semilla, razonables, no perfectos.
import { SECTORES, DATOS_SECTOR, PARAMETROS, PRODUCCION, DIAS_POR_MES, PLAZAS } from '../config.js';
import { actoresDeTipo, encolarCambios, round2 } from './estado.js';
import { manejaSector } from './mercado.js';
import { media } from './metricas.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const redondearA = (x, paso) => Math.round(x / paso) * paso;
function enRango(tipoRol, param, valor) {
  const d = PARAMETROS[tipoRol][param];
  const v = clamp(valor, d.min, d.max);
  return d.tipo === 'entero' ? Math.round(v) : round2(v);
}

/** Mes simulado (0..11) de la ronda actual con el calendario comprimido. */
export function mesSimulado(estado, ronda = estado.ronda) {
  return ((estado.mercado.mesInicio ?? 0) + Math.floor(Math.max(0, ronda - 1) / DIAS_POR_MES)) % 12;
}

function ultimos(estado, id, kpi, n = 3) {
  return estado.historial.slice(-n).map((h) => h.kpis[id]?.[kpi]).filter((v) => Number.isFinite(v));
}

/** Coste unitario esperado de un productor con sus parámetros actuales. */
export function costeUnitarioEsperado(estado, p, volumen) {
  const d = DATOS_SECTOR[p.sector];
  const prov = estado.proveedores[p.params.proveedor];
  const q = Math.max(1, volumen);
  const insumo = prov.precio * estado.indices[p.sector].precio;
  const qc = PRODUCCION.costeControlPorPunto * p.params.controlCalidad * d.costeInsumo;
  const lote = d.costeLote / Math.max(1, p.params.tamanoLote);
  const fijos = (p.params.turnos * d.costeTurno + p.params.mantenimiento) / q;
  const defectos = PRODUCCION.tasaDefectosBase * (1 - PRODUCCION.eficaciaControl * p.params.controlCalidad / 100);
  return (insumo + d.costeVariable + qc + lote) / (1 - defectos) + fijos;
}

export function decidirProductor(estado, p, rng) {
  const d = DATOS_SECTOR[p.sector];
  const sol = ultimos(estado, p.id, 'solicitado');
  const demanda = sol.length ? Math.max(media(sol), d.demandaBase * 0.3) : d.demandaBase;
  const cambios = {};

  // Proveedor: de vez en cuando compara coste efectivo (precio penalizado por la falta de fiabilidad y el plazo).
  if (rng.bernoulli(0.15)) {
    const opciones = Object.values(estado.proveedores).filter((x) => x.sector === p.sector);
    const coste = (x) => x.precio * (1 + (1 - x.fiabilidad) * 2.5 + 0.03 * x.plazo) * rng.uniforme(0.97, 1.03);
    const mejor = opciones.reduce((a, b) => (coste(a) <= coste(b) ? a : b));
    if (mejor.id !== p.params.proveedor) cambios.proveedor = mejor.id;
  }
  const prov = estado.proveedores[cambios.proveedor ?? p.params.proveedor];

  // Turnos: sube si hay faltante dos rondas seguidas; baja si sobra mucho producto.
  const ultimo = estado.historial.at(-1)?.kpis[p.id];
  if (ultimo) {
    p.rachaFaltante = ultimo.rotura ? (p.rachaFaltante ?? 0) + 1 : 0;
    p.rachaExceso = p.stockProducto > demanda * 2.5 ? (p.rachaExceso ?? 0) + 1 : 0;
  }
  // Turnos: sube si hay faltante dos rondas seguidas; baja si sobra producto y la capacidad máxima lo permite.
  const capMax = PARAMETROS.productor.capacidad.porSector[p.sector] * 1.25;
  let turnos = p.params.turnos;
  if (p.rachaFaltante >= 2 && turnos < 3) { turnos++; p.rachaFaltante = 0; }
  else if (p.rachaExceso >= 2 && turnos > 1 && capMax * (turnos - 1) >= demanda * 1.1) { turnos--; p.rachaExceso = 0; }
  if (turnos !== p.params.turnos) cambios.turnos = turnos;

  // Ritmo planificado por turno (suavizado): producir la demanda y llevar el stock hacia ~1 ronda de demanda.
  const objetivoProd = demanda * 1.05 + (demanda - p.stockProducto) * 0.4;
  const capacidad = clamp(redondearA((0.5 * p.params.capacidad * turnos + 0.5 * objetivoProd) / turnos, 5), 10, capMax);
  if (capacidad !== p.params.capacidad) cambios.capacidad = enRango('productor', 'capacidad', capacidad);

  // Política (s, S) sobre el insumo, dimensionada con el ritmo planificado (no solo con la demanda).
  const ritmo = capacidad * turnos;
  const consumo = Math.min(ritmo, demanda * 1.05);
  const s = redondearA(Math.max(ritmo, demanda) * (prov.plazo + 1) * 1.1, 5);
  const S = redondearA(Math.max(ritmo, demanda) * 2.5, 5);
  cambios.puntoPedido = enRango('productor', 'puntoPedido', s);
  cambios.cantidadPedido = enRango('productor', 'cantidadPedido', S);

  // Lote: que quepan al menos 4 lotes por ronda.
  const maxLote = Math.max(5, Math.floor(ritmo / 4 / 5) * 5);
  if (p.params.tamanoLote > maxLote) cambios.tamanoLote = enRango('productor', 'tamanoLote', maxLote);

  // Precio = coste unitario × (1 + margen objetivo) con ruido, suavizado.
  const coste = costeUnitarioEsperado(estado, { ...p, params: { ...p.params, ...cambios } }, Math.min(consumo, demanda));
  const objetivo = coste * (1 + p.bot.margenObjetivo) * (1 + rng.normal(0, 0.02));
  cambios.precioVenta = enRango('productor', 'precioVenta', 0.7 * p.params.precioVenta + 0.3 * objetivo);

  // Mantenimiento: más si hubo avería reciente.
  const averias = ultimos(estado, p.id, 'disponibilidad', 3).filter((v) => v < 100).length;
  const mantBase = PARAMETROS.productor.mantenimiento.porSector[p.sector];
  cambios.mantenimiento = enRango('productor', 'mantenimiento', mantBase * (1 + 0.5 * averias));
  return cambios;
}

export function decidirDistribuidor(estado, dist) {
  const sectores = SECTORES.filter((s) => manejaSector(dist, s));
  const demandas = sectores.map((s) => {
    const h = dist.demandaHist[s].slice(-3);
    return h.length ? Math.max(media(h), h.at(-1)) : 0;
  });
  const total = demandas.reduce((a, b) => a + b, 0);
  // Precio: si se queda sin clientes, baja el margen para recuperarlos; si los tiene, vuelve a su objetivo.
  const ultimaRonda = estado.historial.at(-1)?.kpis[dist.id];
  const sinDemanda = ultimaRonda ? ultimaRonda.demandado === 0 : false;
  dist.rachaSinDemanda = sinDemanda ? (dist.rachaSinDemanda ?? 0) + 1 : 0;
  const margen = dist.rachaSinDemanda >= 2 ? Math.max(5, dist.params.margen - 2) : Math.min(dist.bot.margen, dist.params.margen + 1);
  const cambios = { margen };
  // Sin clientes, reduce la flota (coste fijo) pero conserva capacidad para recuperarlos.
  if (total === 0 && dist.rachaSinDemanda >= 2) cambios.camiones = 2;
  if (total > 0) {
    const ss = enRango('distribuidor', 'stockSeguridad', redondearA(media(demandas.filter((x) => x > 0)) * 0.5, 5));
    if (Math.abs(ss - dist.params.stockSeguridad) > dist.params.stockSeguridad * 0.2) cambios.stockSeguridad = ss;
    const pendiente = estado.pedidosCompra.filter((p) => p.distribuidor === dist.id).reduce((a, p) => a + p.pendiente, 0);
    // Mantiene al menos 3 camiones: los clientes pueden cambiar de distribuidor de un día para otro.
    cambios.camiones = enRango('distribuidor', 'camiones', Math.max(3, Math.ceil(((total + pendiente) * 1.25) / dist.params.capacidadCamion)));
  }
  return cambios;
}

export function demandaBot(estado, c, rng) {
  const s = c.params.sector;
  const m = estado.mercado.sectores[s];
  const mes = mesSimulado(estado);
  const meses = Math.floor(Math.max(0, estado.ronda - 1) / DIAS_POR_MES);
  const tendencia = Math.pow(1 + (m.tendencia ?? 0), meses / 12);
  const estac = m.estacionalidad?.[mes] ?? 1;
  // Ruido diario: la volatilidad mensual de Eurostat escalada (un día es más ruidoso que la media de un mes).
  const vol = Math.max(0.01, m.volatilidad ?? 0.03) * 4 * (estado.config.volatilidad ?? 1);
  const ruido = Math.max(0.2, 1 + rng.normal(0, vol));
  // Si hay compradores humanos del mismo sector, el bot reduce su cuota para que el mercado no se dispare.
  const humanos = actoresDeTipo(estado, 'comprador').filter((x) => x.params.sector === s && x.controlador === 'jugador').length;
  const cuota = 1 / (1 + 0.35 * humanos);
  return Math.max(0, Math.round(DATOS_SECTOR[s].demandaBase * cuota * c.bot.factorDemanda * tendencia * estac * ruido));
}

export function decidirComprador(estado, c, rng) {
  const cambios = { cantidad: enRango('comprador', 'cantidad', demandaBot(estado, c, rng)) };
  const ultimo = estado.historial.at(-1)?.kpis[c.id];
  const ref = DATOS_SECTOR[c.params.sector].precioReferencia;
  // Si la ronda anterior no encontró oferta, acepta pagar algo más (con tope); si todo fue bien, vuelve despacio.
  if (ultimo && ultimo.sinOferta > 0) cambios.precioMax = enRango('comprador', 'precioMax', Math.min(ref * 2.2, c.params.precioMax * 1.04));
  else if (ultimo && c.params.precioMax > ref * 1.6) cambios.precioMax = enRango('comprador', 'precioMax', c.params.precioMax * 0.99);
  return cambios;
}

/** Proveedores: precio base × índice de precios de Eurostat. */
export function actualizarProveedores(estado) {
  for (const p of Object.values(estado.proveedores)) {
    p.precio = round2(DATOS_SECTOR[p.sector].costeInsumo * p.factorPrecio * estado.indices[p.sector].precio);
  }
}

/**
 * Los bots deciden y encolan sus cambios (se aplicarán al inicio de la producción).
 * @param {Set<string>} [excluir] actores cuyos parámetros no deben tocarse (p. ej., en Monte Carlo)
 */
export function decidirBots(estado, rng, excluir = new Set()) {
  const decisiones = [];
  for (const a of Object.values(estado.actores)) {
    if (a.controlador !== 'bot' || excluir.has(a.id)) continue;
    let cambios;
    if (a.tipo === 'productor') cambios = decidirProductor(estado, a, rng);
    else if (a.tipo === 'distribuidor') cambios = decidirDistribuidor(estado, a, rng);
    else cambios = decidirComprador(estado, a, rng);
    // Respeta durante unas rondas los parámetros que el bot aceptó en una propuesta.
    for (const [param, hasta] of Object.entries(a.bloqueos ?? {})) {
      if (estado.ronda <= hasta) delete cambios[param];
      else delete a.bloqueos[param];
    }
    const { aceptados } = encolarCambios(estado, a.id, cambios);
    decisiones.push({ actorId: a.id, cambios: aceptados });
  }
  return decisiones;
}

const RIESGO_NUM = { bajo: 0.1, medio: 0.3, alto: 0.6 };

/** Un bot acepta o rechaza una propuesta según impacto esperado y riesgo, con algo de aleatoriedad. */
export function botRespondePropuesta(propuesta, rng) {
  const imp = propuesta.impactoEsperado ?? {};
  const x = 0.6 * ((imp.margenP50Pct ?? 0) / 5) + 0.4 * ((imp.servicioPp ?? 0) / 3) - 1.5 * (RIESGO_NUM[propuesta.riesgo] ?? 0.3);
  const p = clamp(1 / (1 + Math.exp(-2 * (x - 0.2))), 0.1, 0.9);
  return rng.bernoulli(p);
}

export { PLAZAS };
