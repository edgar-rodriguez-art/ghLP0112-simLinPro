// HUD del distribuidor: productos, margen, flota, frecuencia y stock de seguridad.
import { SECTORES, DATOS_SECTOR, DISTRIBUCION, PALETA } from '../config.js';
import { h, num, eur, pct, tablaKpis } from './dom.js';
import { crearHudJugador } from './hud-jugador.js';

const CLAVE = { pan: 'manejaPan', textil: 'manejaTextil', electronica: 'manejaElectronica' };

export function crearHudDistribuidor(panel, o) {
  return crearHudJugador(panel, {
    titulo: o.titulo, tipoRol: 'distribuidor', alEnviar: o.alEnviar, alResponder: o.alResponder,
    vistaPrevia: (b, s) => {
      const filas = SECTORES.filter((x) => b[CLAVE[x]]).map((x) => {
        const coste = s.actor.costeMedio[x];
        return [`Precio de venta ${DATOS_SECTOR[x].producto}`, `${eur(coste * (1 + b.margen / 100))} (coste medio ${eur(coste)})`];
      });
      const frecuencia = Math.max(1, b.frecuencia);
      return tablaKpis([
        ...filas,
        ['Capacidad de reparto', `${num(b.camiones * b.capacidadCamion)} ud cada ${frecuencia} ronda(s)`],
        ['Coste de flota', `${eur(b.camiones * DISTRIBUCION.costeCamion, false)} por día de reparto`],
      ]);
    },
    kpis: (s) => {
      const k = s.historia?.at(-1)?.kpis;
      const a = s.actor;
      const pendientes = (s.pedidos ?? []).reduce((x, p) => x + p.pendiente, 0);
      return h('div', {},
        tablaKpis([
          ['Stock', SECTORES.map((x) => `${DATOS_SECTOR[x].producto}: ${num(a.stock[x])}`).join(' · ')],
          ['Pedidos pendientes', `${num(pendientes)} ud`],
          ['Precio de los productores', SECTORES.map((x) => `${DATOS_SECTOR[x].producto} ${eur(s.preciosProductores?.[x])}`).join(' · ')],
          ['Demandado / entregado', k ? `${num(k.demandado)} / ${num(k.entregado)} ud` : '—'],
          ['OTIF (a tiempo y completo)', k ? pct(k.otif) : '—'],
          ['Lead time medio', k ? `${num(k.leadTime)} rondas` : '—'],
          ['Retrasos / cancelaciones', k ? `${num(k.retrasado)} / ${num(k.cancelado)} ud` : '—'],
          ['Margen de la ronda', k ? eur(k.margen, false) : '—'],
          ['Caja acumulada', eur(a.caja, false)],
        ]));
    },
    series: (s) => ({
      series: [
        { etiqueta: 'Margen €', color: PALETA.distribuidor, valores: (s.historia ?? []).map((x) => x.kpis?.margen) },
        { etiqueta: 'Entregado', color: PALETA.textil, discontinua: true, valores: (s.historia ?? []).map((x) => x.kpis?.entregado) },
      ],
    }),
  });
}
