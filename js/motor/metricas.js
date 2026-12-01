// KPIs por actor y globales. Lógica pura.
import { SECTORES, DATOS_SECTOR } from '../config.js';
import { actoresDeTipo, idProductor, round2 } from './estado.js';

export function media(xs) { return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0; }

export function varianza(xs) {
  if (xs.length < 2) return 0;
  const m = media(xs);
  return xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1);
}

export function desviacion(xs) { return Math.sqrt(varianza(xs)); }

/** Percentil p (0..100) con interpolación lineal. */
export function percentil(xs, p) {
  if (!xs.length) return 0;
  const a = xs.slice().sort((x, y) => x - y);
  const pos = (p / 100) * (a.length - 1);
  const i = Math.floor(pos);
  const f = pos - i;
  return a[i] + (a[Math.min(i + 1, a.length - 1)] - a[i]) * f;
}

/** Histograma con bordes comunes [min, max]. */
export function histograma(xs, bins, min, max) {
  const cuentas = Array(bins).fill(0);
  const ancho = (max - min) / bins || 1;
  for (const x of xs) {
    const i = Math.min(bins - 1, Math.max(0, Math.floor((x - min) / ancho)));
    cuentas[i]++;
  }
  return cuentas;
}

const pct = (num, den) => (den > 0 ? round2((100 * num) / den) : 100);

export function kpisProductor(a) {
  const r = a.r;
  const disponibilidad = r.disponibilidad;
  const rendimiento = r.capacidadTeorica > 0 ? r.producido / (r.capacidadTeorica * disponibilidad || 1) : 0;
  const calidad = r.producido > 0 ? r.buenos / r.producido : 1;
  const margen = r.ingresos - r.costes;
  return {
    produccion: r.producido, buenos: r.buenos, defectos: r.defectos, throughput: r.vendido,
    disponibilidad: round2(disponibilidad * 100), rendimiento: round2(Math.min(1, rendimiento) * 100), calidad: round2(calidad * 100),
    oee: round2(disponibilidad * Math.min(1, rendimiento) * calidad * 100),
    invInsumo: a.stockInsumo, invProducto: a.stockProducto, inventario: a.stockProducto,
    rotura: r.rotura ? 1 : 0, faltanteInsumo: r.faltanteInsumo ? 1 : 0, fillRate: pct(r.vendido, r.solicitado), servicio: pct(r.vendido, r.solicitado),
    insumoPedido: r.insumoPedido, solicitado: r.solicitado,
    costeUnitario: r.buenos > 0 ? round2(r.costes / r.buenos) : 0,
    ingresos: round2(r.ingresos), costes: round2(r.costes), margen: round2(margen),
    margenPct: r.ingresos > 0 ? round2((100 * margen) / r.ingresos) : 0,
    precio: a.params.precioVenta,
  };
}

export function kpisDistribuidor(a) {
  const r = a.r;
  const margen = r.ingresos - r.costes;
  const inventario = SECTORES.reduce((s, k) => s + a.stock[k], 0);
  return {
    comprado: r.comprado, demandado: r.demandado, entregado: r.entregado, retrasado: r.retrasado, cancelado: r.cancelado,
    fillRate: pct(r.entregadoATiempo, r.demandado), servicio: pct(r.entregadoATiempo, r.demandado),
    otif: pct(r.entregadoATiempo, r.demandado),
    leadTime: r.nLeadTime > 0 ? round2(r.sumaLeadTime / r.nLeadTime) : 0,
    inventario, rotura: r.rotura ? 1 : 0,
    ingresos: round2(r.ingresos), costes: round2(r.costes), margen: round2(margen),
    margenPct: r.ingresos > 0 ? round2((100 * margen) / r.ingresos) : 0,
  };
}

export function kpisComprador(a) {
  const r = a.r;
  const demanda = r.pedido + r.sinOferta;
  return {
    pedido: r.pedido, sinOferta: r.sinOferta, recibido: r.recibido, cancelado: r.cancelado ?? 0,
    fillRate: pct(r.recibidoATiempo, demanda), servicio: pct(r.recibidoATiempo, demanda),
    otif: pct(r.recibidoATiempo, demanda),
    leadTime: r.nLeadTime > 0 ? round2(r.sumaLeadTime / r.nLeadTime) : 0,
    gasto: round2(r.gasto), margen: round2(r.excedente), excedente: round2(r.excedente),
    satisfaccion: round2(a.satisfaccion), inventario: 0, rotura: demanda > 0 && r.recibidoATiempo < demanda ? 1 : 0,
    ingresos: 0, costes: round2(r.gasto),
  };
}

export function kpisActor(a) {
  if (a.tipo === 'productor') return kpisProductor(a);
  if (a.tipo === 'distribuidor') return kpisDistribuidor(a);
  return kpisComprador(a);
}

/**
 * Efecto látigo de un sector: varianza de las compras mayoristas de los distribuidores
 * (aguas arriba) ÷ varianza de los pedidos de los compradores (aguas abajo), últimas 10 rondas.
 * Incluye también la cadena completa (pedidos de insumo del productor).
 */
export function efectoLatigo(historial, sector, ventana = 10) {
  const h = historial.slice(-ventana);
  if (h.length < 5) return { mayorista: 1, cadena: 1 };
  const abajo = h.map((x) => x.global.sectores[sector].demanda);
  const medio = h.map((x) => x.global.sectores[sector].compraMayorista);
  const arriba = h.map((x) => x.global.sectores[sector].pedidoInsumo);
  const vAbajo = varianza(abajo);
  if (vAbajo <= 1e-9) return { mayorista: 1, cadena: 1 };
  return { mayorista: round2(varianza(medio) / vAbajo), cadena: round2(varianza(arriba) / vAbajo) };
}

/** KPIs globales de una ronda (se llama tras calcular los de cada actor). */
export function kpisGlobales(estado, kpis) {
  const sectores = {};
  for (const s of SECTORES) {
    const compradores = actoresDeTipo(estado, 'comprador').filter((c) => c.params.sector === s);
    const demanda = compradores.reduce((a, c) => a + c.r.pedido + c.r.sinOferta, 0);
    const aTiempo = compradores.reduce((a, c) => a + c.r.recibidoATiempo, 0);
    const prod = estado.actores[idProductor(s)];
    sectores[s] = {
      demanda, servido: aTiempo, servicio: pct(aTiempo, demanda),
      produccion: prod.r.producido, compraMayorista: prod.r.vendido, pedidoInsumo: prod.r.insumoPedido,
      precioInsumo: round2(DATOS_SECTOR[s].costeInsumo * estado.indices[s].precio),
    };
  }
  const demandaTotal = Object.values(sectores).reduce((a, x) => a + x.demanda, 0);
  const servidoTotal = Object.values(sectores).reduce((a, x) => a + x.servido, 0);
  const margenTotal = Object.entries(kpis)
    .filter(([id]) => estado.actores[id]?.tipo !== 'comprador')
    .reduce((a, [, k]) => a + k.margen, 0);
  const compradores = actoresDeTipo(estado, 'comprador');
  return {
    sectores,
    produccion: Object.values(sectores).reduce((a, x) => a + x.produccion, 0),
    demanda: demandaTotal,
    servicio: pct(servidoTotal, demandaTotal),
    otif: pct(servidoTotal, demandaTotal),
    margenTotal: round2(margenTotal),
    satisfaccion: round2(media(compradores.map((c) => c.satisfaccion))),
    roturas: Object.values(kpis).reduce((a, k) => a + (k.rotura ? 1 : 0), 0),
  };
}

export function anadirLatigo(estado, global) {
  const lat = {};
  let max = 0;
  for (const s of SECTORES) {
    lat[s] = efectoLatigo([...estado.historial, { global }], s);
    max = Math.max(max, lat[s].mayorista);
  }
  global.latigo = lat;
  global.latigoMax = round2(max);
  return global;
}

/** Serie de un KPI de un actor a lo largo del historial. */
export function serieKpi(historial, actorId, kpi) {
  return historial.map((h) => h.kpis[actorId]?.[kpi] ?? null);
}
