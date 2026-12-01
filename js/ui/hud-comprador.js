// HUD del comprador: sector, cantidad, precio máximo, prioridad, distribuidor y tolerancia.
import { DATOS_SECTOR, PALETA } from '../config.js';
import { h, num, eur, pct, tablaKpis } from './dom.js';
import { crearHudJugador } from './hud-jugador.js';

export function crearHudComprador(panel, o) {
  return crearHudJugador(panel, {
    titulo: o.titulo, tipoRol: 'comprador', alEnviar: o.alEnviar, alResponder: o.alResponder,
    opcionesExtra: (s) => ({ distribuidor: (s.ofertas ?? []).map((d) => ({ id: d.id, nombre: d.nombre })) }),
    vistaPrevia: (b, s) => {
      const ofertas = (s.ofertas ?? []).filter((d) => d.precios[b.sector] !== undefined)
        .map((d) => ({ ...d, precio: d.precios[b.sector] })).sort((x, y) => x.precio - y.precio);
      const validas = ofertas.filter((d) => d.precio <= b.precioMax);
      return h('div', {},
        tablaKpis(ofertas.map((d) => [d.nombre, `${eur(d.precio)} ${d.precio <= b.precioMax ? '✔ dentro de tu precio máximo' : '✖ por encima de tu precio máximo'}`])),
        h('p', { class: validas.length ? 'positivo' : 'negativo' }, validas.length
          ? `Comprarías ${num(b.cantidad)} ud de ${DATOS_SECTOR[b.sector].producto} por unos ${eur(validas[0].precio * b.cantidad, false)}.`
          : 'Ningún distribuidor vende por debajo de tu precio máximo: no recibirás nada.'));
    },
    kpis: (s) => {
      const k = s.historia?.at(-1)?.kpis;
      return tablaKpis([
        ['Pedido / recibido', k ? `${num(k.pedido)} / ${num(k.recibido)} ud` : '—'],
        ['Sin oferta (precio)', k ? `${num(k.sinOferta)} ud` : '—'],
        ['Nivel de servicio (a tiempo)', k ? pct(k.servicio) : '—'],
        ['Lead time medio', k ? `${num(k.leadTime)} rondas` : '—'],
        ['Gasto de la ronda', k ? eur(k.gasto, false) : '—'],
        ['Excedente (valor − precio)', k ? eur(k.excedente, false) : '—'],
        ['Satisfacción', k ? `${num(k.satisfaccion)} / 100` : '—'],
        ['Pedidos abiertos', String((s.pedidos ?? []).length)],
      ]);
    },
    series: (s) => ({
      series: [
        { etiqueta: 'Satisfacción', color: PALETA.comprador, valores: (s.historia ?? []).map((x) => x.kpis?.satisfaccion) },
        { etiqueta: 'Servicio %', color: PALETA.pan, discontinua: true, valores: (s.historia ?? []).map((x) => x.kpis?.servicio) },
      ],
    }),
  });
}
