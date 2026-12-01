// Tarjetas de propuesta (Monte Carlo o manuales) con mini histograma y Aceptar/Rechazar.
import { h, pct, eur, vaciar } from './dom.js';
import { dibujarHistograma } from './graficos.js';

const NOMBRE_RIESGO = { bajo: '🟢 Riesgo bajo', medio: '🟠 Riesgo medio', alto: '🔴 Riesgo alto' };
const NOMBRE_ESTADO = { pendiente: '⏳ Pendiente', aceptada: '✔ Aceptada', rechazada: '✖ Rechazada', caducada: '⌛ Caducada' };

export function tarjetaPropuesta(p, { alResponder, compacta = false } = {}) {
  const imp = p.impactoEsperado ?? {};
  const canvas = h('canvas', { class: 'hist-mini', height: 120 });
  const pendiente = p.estado === 'pendiente' || !p.estado;
  const t = h('article', { class: `propuesta estado-${p.estado ?? 'pendiente'}`, 'aria-label': 'Propuesta del anfitrión' },
    h('header', {}, h('strong', {}, p.origen === 'manual' ? '✍ Propuesta del anfitrión' : '🎲 Propuesta Monte Carlo'),
      h('span', { class: `riesgo riesgo-${p.riesgo}` }, NOMBRE_RIESGO[p.riesgo] ?? p.riesgo)),
    h('p', { class: 'texto-propuesta' }, p.texto),
    compacta ? null : canvas,
    h('dl', { class: 'impacto' },
      h('dt', {}, 'Margen P50'), h('dd', {}, `${eur(imp.margenP50Antes, false)} → ${eur(imp.margenP50Despues, false)} (${imp.margenP50Pct > 0 ? '+' : ''}${pct(imp.margenP50Pct)})`),
      h('dt', {}, 'Servicio'), h('dd', {}, `${pct(imp.servicioAntes)} → ${pct(imp.servicioDespues)}`),
      h('dt', {}, 'Prob. rotura'), h('dd', {}, `${pct((imp.roturaAntes ?? 0) * 100)} → ${pct((imp.roturaDespues ?? 0) * 100)}`)),
    pendiente && alResponder
      ? h('div', { class: 'botones' },
        h('button', { class: 'btn primario', onclick: () => alResponder(p.id, true) }, '✔ Aceptar'),
        h('button', { class: 'btn', onclick: () => alResponder(p.id, false) }, '✖ Rechazar'),
        h('span', { class: 'nota' }, 'Caduca al final de la fase de decisión.'))
      : h('p', { class: 'estado-propuesta' }, NOMBRE_ESTADO[p.estado] ?? p.estado));
  if (!compacta && p.histograma) requestAnimationFrame(() => dibujarHistograma(canvas, p.histograma, { alto: 120 }));
  return t;
}

/** Lista de propuestas de un jugador (las pendientes primero). */
export function pintarPropuestas(contenedor, propuestas, alResponder) {
  vaciar(contenedor);
  const lista = (propuestas ?? []).slice().reverse();
  if (!lista.length) { contenedor.append(h('p', { class: 'nota' }, 'Aún no has recibido propuestas. Llegan al cierre de cada ronda si Monte Carlo encuentra una mejora.')); return; }
  const pendientes = lista.filter((p) => p.estado === 'pendiente');
  const resto = lista.filter((p) => p.estado !== 'pendiente').slice(0, 4);
  for (const p of pendientes) contenedor.append(tarjetaPropuesta(p, { alResponder }));
  for (const p of resto) contenedor.append(tarjetaPropuesta(p, { compacta: true }));
}
