// Etiquetas HTML (CSS2D) sobre los objetos 3D: nombre, jugador o BOT y 1–2 KPIs.
// No dependen solo del color: incluyen texto e iconos.
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { PALETA } from '../config.js';

const ESTILOS = `
.sl-etq{pointer-events:auto;cursor:pointer;font:600 11px/1.25 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  color:#1E2430;background:rgba(255,255,255,.94);border-left:4px solid var(--c,#555);border-radius:6px;
  padding:3px 7px 4px;box-shadow:0 2px 6px rgba(40,30,20,.25);white-space:nowrap;transform:translateY(-6px);
  max-width:220px;user-select:none}
.sl-etq:focus-visible{outline:2px solid #7D3CAA;outline-offset:2px}
.sl-etq .sl-nom{font-weight:700;font-size:11.5px;display:flex;gap:6px;align-items:center}
.sl-etq .sl-bot{background:#2C3E50;color:#fff;border-radius:4px;padding:0 4px;font-size:9px;letter-spacing:.04em}
.sl-etq .sl-jug{color:#4A2A6A;font-weight:600;font-size:10px}
.sl-etq .sl-kpi{color:#3B4350;font-weight:500;font-size:10px}
.sl-etq.sl-mini{font-size:10px;padding:2px 6px}
.sl-etq .sl-alerta{display:none;margin-top:2px;color:#fff;background:#B3261E;border-radius:4px;padding:0 4px;font-size:10px}
.sl-etq.sl-rotura .sl-alerta.sl-a-rotura,.sl-etq.sl-averia .sl-alerta.sl-a-averia{display:inline-block}
.sl-burbuja{pointer-events:none;font:700 11px system-ui,sans-serif;color:#fff;background:rgba(30,36,48,.88);
  border-radius:10px;padding:2px 7px;animation:sl-sube 2.2s ease-out forwards;white-space:nowrap}
@keyframes sl-sube{0%{opacity:0;transform:translateY(0)}15%{opacity:1}100%{opacity:0;transform:translateY(-34px)}}
.sl-fps{position:absolute;left:8px;bottom:8px;font:600 12px ui-monospace,monospace;background:rgba(0,0,0,.6);
  color:#7CFC9A;padding:2px 6px;border-radius:4px;pointer-events:none;z-index:5}
`;

export function inyectarEstilos() {
  if (typeof document === 'undefined' || document.getElementById('sl-estilos-escena')) return;
  const s = document.createElement('style');
  s.id = 'sl-estilos-escena';
  s.textContent = ESTILOS;
  document.head.appendChild(s);
}

export function colorRol(info) {
  if (info.tipo === 'productor') return PALETA[info.sector] ?? '#555';
  if (info.tipo === 'distribuidor') return PALETA.distribuidor;
  if (info.tipo === 'comprador') return PALETA.comprador;
  if (info.tipo === 'anfitrion') return PALETA.anfitrion;
  return PALETA.proveedor;
}

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Crea una etiqueta para un actor.
 * @returns {{objeto: CSS2DObject, el: HTMLElement, actualizar: Function, estado: Function}}
 */
export function crearEtiqueta(info, alPulsar) {
  const el = document.createElement('div');
  el.className = 'sl-etq';
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.style.setProperty('--c', colorRol(info));
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.addEventListener('click', (e) => { e.stopPropagation(); alPulsar?.(info.id); });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alPulsar?.(info.id); }
  });
  const objeto = new CSS2DObject(el);
  let ultimo = '';
  function actualizar(datos) {
    const d = { ...info, ...datos };
    const esBot = d.controlador !== 'jugador';
    const kpis = (d.kpis ?? []).slice(0, 2);
    const html = `<div class="sl-nom">${esc(d.nombre)}${esBot ? '<span class="sl-bot" aria-label="Controlado por bot">BOT</span>' : ''}</div>`
      + (!esBot ? `<div class="sl-jug">👤 Jugador: ${esc(d.alias ?? '—')}</div>` : '')
      + (d.subtitulo ? `<div class="sl-kpi">${esc(d.subtitulo)}</div>` : '')
      + kpis.map((k) => `<div class="sl-kpi">${esc(k.etiqueta)}: <b>${esc(k.valor)}</b></div>`).join('')
      + '<span class="sl-alerta sl-a-rotura">⚠ Sin stock</span> <span class="sl-alerta sl-a-averia">🔧 Avería</span>';
    if (html !== ultimo) { el.innerHTML = html; ultimo = html; }
    el.setAttribute('aria-label', `${d.nombre}${esBot ? ', bot' : `, jugador ${d.alias ?? ''}`}`);
  }
  function estado({ rotura, averia } = {}) {
    if (rotura !== undefined) el.classList.toggle('sl-rotura', Boolean(rotura));
    if (averia !== undefined) el.classList.toggle('sl-averia', Boolean(averia));
  }
  actualizar({});
  return { objeto, el, actualizar, estado };
}

/** Burbuja de texto transitoria (retraso, cancelación, pedido…). */
export function crearBurbuja(texto) {
  const el = document.createElement('div');
  el.className = 'sl-burbuja';
  el.textContent = texto;
  return new CSS2DObject(el);
}
