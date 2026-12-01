// Esqueleto común de los HUD de productor, distribuidor y comprador.
import { h, vaciar, formularioParametros } from './dom.js';
import { pintarPropuestas } from './propuestas.js';
import { dibujarSeries } from './graficos.js';

/**
 * @param {HTMLElement} panel
 * @param {object} o { titulo, tipoRol, parametros?, alEnviar(cambios), alResponder(id, acepta), vistaPrevia(borrador, snapshot) → Node, kpis(snapshot) → Node, series(snapshot) → {series, unidad}, extra(snapshot) }
 */
export function crearHudJugador(panel, o) {
  vaciar(panel);
  let ultimo = null;
  const zonaPropuestas = h('div', { class: 'propuestas-lista', 'aria-live': 'polite' });
  const zonaKpis = h('div', {});
  const zonaPrevia = h('div', { class: 'vista-previa', 'aria-live': 'polite' });
  const zonaExtra = h('div', {});
  const canvas = h('canvas', { class: 'grafico', height: 130 });
  const form = formularioParametros({
    tipoRol: o.tipoRol, parametros: o.parametros, valores: {},
    alEnviar: o.alEnviar,
    alCambiarBorrador: (b) => { if (ultimo) { vaciar(zonaPrevia); zonaPrevia.append(o.vistaPrevia(b, ultimo)); } },
  });
  const tabs = [
    ['Parámetros', h('div', {}, form.el, h('h3', {}, 'Vista previa'), zonaPrevia)],
    ['KPIs', h('div', {}, zonaKpis, canvas, zonaExtra)],
    ['Propuestas', zonaPropuestas],
  ];
  const botones = h('div', { class: 'pestanas', role: 'tablist' });
  const cuerpos = h('div', {});
  tabs.forEach(([nombre, cuerpo], i) => {
    const b = h('button', { role: 'tab', class: 'pestana', 'aria-selected': i === 0 ? 'true' : 'false', id: `tab-${o.tipoRol}-${i}`, onclick: () => elegir(i) }, nombre);
    botones.append(b);
    cuerpo.setAttribute('role', 'tabpanel');
    cuerpo.setAttribute('aria-labelledby', `tab-${o.tipoRol}-${i}`);
    cuerpo.hidden = i !== 0;
    cuerpos.append(cuerpo);
  });
  function elegir(i) {
    [...botones.children].forEach((b, k) => b.setAttribute('aria-selected', String(k === i)));
    [...cuerpos.children].forEach((c, k) => { c.hidden = k !== i; });
    if (i === 1 && ultimo) pintarGrafico(ultimo);
  }
  botones.addEventListener('keydown', (e) => {
    const i = [...botones.children].indexOf(document.activeElement);
    if (i < 0) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const j = (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
      botones.children[j].focus(); elegir(j);
    }
  });
  panel.append(h('h2', { class: 'titulo-panel' }, o.titulo), botones, cuerpos);
  function pintarGrafico(s) {
    const { series, unidad } = o.series(s);
    dibujarSeries(canvas, series, { unidad, rondaInicial: s.historia?.[0]?.ronda ?? 1 });
  }
  let firmaPropuestas = '';
  return {
    actualizar(s) {
      if (!s?.actor) return;
      ultimo = s;
      form.actualizar(s.actor.params, s.cambiosPendientes, o.opcionesExtra?.(s));
      vaciar(zonaPrevia); zonaPrevia.append(o.vistaPrevia(form.borrador(), s));
      vaciar(zonaKpis); zonaKpis.append(o.kpis(s));
      if (!cuerpos.children[1].hidden) pintarGrafico(s);
      if (o.extra) { vaciar(zonaExtra); zonaExtra.append(o.extra(s)); }
      const firma = JSON.stringify((s.propuestas ?? []).map((p) => [p.id, p.estado]));
      if (firma !== firmaPropuestas) {
        firmaPropuestas = firma;
        pintarPropuestas(zonaPropuestas, s.propuestas, o.alResponder);
        const pendientes = (s.propuestas ?? []).filter((p) => p.estado === 'pendiente').length;
        botones.children[2].textContent = pendientes ? `Propuestas (${pendientes})` : 'Propuestas';
        if (pendientes) botones.children[2].classList.add('alerta'); else botones.children[2].classList.remove('alerta');
      }
    },
    mostrarPropuestas() { elegir(2); },
  };
}
