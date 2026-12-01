// HUD del productor: insumos, capacidad, calidad, precio y mantenimiento.
import { DATOS_SECTOR, PRODUCCION, PALETA } from '../config.js';
import { h, num, eur, pct, tablaKpis } from './dom.js';
import { crearHudJugador } from './hud-jugador.js';

/** Coste unitario y margen esperados con un borrador de parámetros (vista previa local). */
export function previsionProductor(b, s) {
  const d = DATOS_SECTOR[s.actor.sector];
  const prov = s.proveedores?.find((p) => p.id === b.proveedor) ?? { precio: d.costeInsumo, plazo: 1, fiabilidad: 0.9 };
  const demanda = s.historia?.length ? s.historia.slice(-3).reduce((a, x) => a + (x.kpis?.solicitado ?? 0), 0) / Math.min(3, s.historia.length) : d.demandaBase;
  const volumen = Math.max(1, Math.min(b.capacidad * b.turnos * PRODUCCION.rendimientoMedio, Math.max(demanda, 1)));
  const tasa = PRODUCCION.tasaDefectosBase * (1 - PRODUCCION.eficaciaControl * b.controlCalidad / 100);
  const variable = (prov.precio + d.costeVariable + PRODUCCION.costeControlPorPunto * b.controlCalidad * d.costeInsumo + d.costeLote / Math.max(1, b.tamanoLote)) / (1 - tasa);
  const fijos = (b.turnos * d.costeTurno + b.mantenimiento) / volumen;
  const coste = variable + fijos;
  return { coste, margenUnit: b.precioVenta - coste, margenRonda: (b.precioVenta - coste) * volumen * (1 - tasa), volumen, tasa, demanda, prov };
}

export function crearHudProductor(panel, o) {
  return crearHudJugador(panel, {
    titulo: o.titulo, tipoRol: 'productor', alEnviar: o.alEnviar, alResponder: o.alResponder,
    opcionesExtra: (s) => ({ proveedor: (s.proveedores ?? []).map((p) => ({ id: p.id, nombre: `${p.nombre} · ${eur(p.precio)} · ${p.plazo} d · ${Math.round(p.fiabilidad * 100)} % fiable` })) }),
    vistaPrevia: (b, s) => {
      const f = previsionProductor(b, s);
      return tablaKpis([
        ['Coste unitario estimado', eur(f.coste)],
        ['Margen por unidad', h('span', { class: f.margenUnit >= 0 ? 'positivo' : 'negativo' }, `${f.margenUnit >= 0 ? '▲' : '▼'} ${eur(f.margenUnit)}`)],
        ['Margen estimado por ronda', eur(f.margenRonda, false)],
        ['Capacidad / demanda media', `${num(b.capacidad * b.turnos)} / ${num(f.demanda)} ud`],
        ['Defectos esperados', pct(f.tasa * 100)],
      ]);
    },
    kpis: (s) => {
      const k = s.historia?.at(-1)?.kpis;
      const a = s.actor;
      const pendientes = (s.pedidosInsumo ?? []).map((p) => `${p.cantidad} ud (llega R${p.llegada})`).join(', ') || 'ninguno';
      return tablaKpis([
        ['Stock de insumo', `${num(a.stockInsumo)} ud`],
        ['Stock de producto', `${num(a.stockProducto)} ud`],
        ['Pedidos de insumo en camino', pendientes],
        ['Producción (última ronda)', k ? `${num(k.produccion)} ud (${num(k.defectos)} defectos)` : '—'],
        ['Ventas / solicitado', k ? `${num(k.throughput)} / ${num(k.solicitado)} ud` : '—'],
        ['OEE (disp. × rend. × calidad)', k ? `${pct(k.oee)} = ${pct(k.disponibilidad)} × ${pct(k.rendimiento)} × ${pct(k.calidad)}` : '—'],
        ['Nivel de servicio', k ? pct(k.servicio) : '—'],
        ['Coste unitario real', k ? eur(k.costeUnitario) : '—'],
        ['Ingresos / costes', k ? `${eur(k.ingresos, false)} / ${eur(k.costes, false)}` : '—'],
        ['Margen de la ronda', k ? eur(k.margen, false) : '—'],
        ['Caja acumulada', eur(a.caja, false)],
        ['Estado', a.averiado ? '🔧 Avería' : (k?.rotura ? '⚠ Rotura de stock' : '✔ Normal')],
      ]);
    },
    series: (s) => ({
      series: [
        { etiqueta: 'Margen €', color: PALETA[s.actor.sector], valores: (s.historia ?? []).map((x) => x.kpis?.margen) },
        { etiqueta: 'Producción', color: '#5D6D7E', discontinua: true, valores: (s.historia ?? []).map((x) => x.kpis?.produccion) },
      ],
    }),
  });
}
