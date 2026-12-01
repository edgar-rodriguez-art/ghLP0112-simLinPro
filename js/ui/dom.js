// Utilidades DOM compartidas por los HUD.
import { PARAMETROS, DATOS_SECTOR, NOMBRE_FASE } from '../config.js';

/** Crea un elemento: h('div', {class: 'x', onclick}, hijo1, 'texto'). */
export function h(tag, attrs = {}, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'texto') el.textContent = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of hijos.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const $ = (sel, raiz = document) => raiz.querySelector(sel);

export function vaciar(el) { while (el.firstChild) el.firstChild.remove(); return el; }

const fmtNum = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
const fmtEur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
const fmtEur0 = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

export const num = (x) => (Number.isFinite(x) ? fmtNum.format(x) : '—');
export const eur = (x, dec = true) => (Number.isFinite(x) ? (dec ? fmtEur : fmtEur0).format(x) : '—');
export const pct = (x) => (Number.isFinite(x) ? `${fmtNum.format(x)} %` : '—');

export function tiempo(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const nombreFase = (f) => NOMBRE_FASE[f] ?? f;
export const nombreSector = (s) => DATOS_SECTOR[s]?.nombre ?? s;

/** Mensaje temporal (aria-live). */
export function aviso(texto, tipo = 'info') {
  let zona = $('#avisos');
  if (!zona) { zona = h('div', { id: 'avisos', 'aria-live': 'polite' }); document.body.append(zona); }
  const el = h('div', { class: `aviso aviso-${tipo}`, role: tipo === 'error' ? 'alert' : 'status' }, texto);
  zona.append(el);
  setTimeout(() => el.classList.add('saliendo'), 4200);
  setTimeout(() => el.remove(), 4800);
}

/** Ventana modal accesible. Devuelve una promesa con el valor de cierre. */
export function modal({ titulo, contenido, botones = [{ texto: 'Cerrar', valor: null }], cerrable = true }) {
  return new Promise((resolver) => {
    const previo = document.activeElement;
    const fondo = h('div', { class: 'modal-fondo' });
    const cuerpo = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modal-titulo' });
    const cerrar = (v) => { fondo.remove(); previo?.focus?.(); resolver(typeof v === 'function' ? v() : v); };
    cuerpo.append(
      h('h2', { id: 'modal-titulo' }, titulo),
      contenido instanceof Node ? contenido : h('p', {}, contenido),
      h('div', { class: 'modal-botones' }, botones.map((b) => h('button', { class: b.clase ?? (b.principal ? 'btn primario' : 'btn'), onclick: () => cerrar(b.valor) }, b.texto))),
    );
    fondo.append(cuerpo);
    if (cerrable) fondo.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrar(null); });
    document.body.append(fondo);
    (cuerpo.querySelector('textarea, input, button.primario') ?? cuerpo.querySelector('button'))?.focus();
  });
}

/** Pide el comentario opcional al descargar la bitácora. */
export async function pedirComentario() {
  const ta = h('textarea', { id: 'comentario-bitacora', rows: 4, maxlength: 2000, placeholder: 'Opcional' });
  const r = await modal({
    titulo: 'Descargar bitácora',
    contenido: h('div', {}, h('label', { for: 'comentario-bitacora' }, '¿Qué falló o qué mejorarías?'), ta,
      h('p', { class: 'nota' }, 'La bitácora no guarda datos personales: solo el alias que elegiste. Súbela a mano a la carpeta logs/ del repositorio.')),
    botones: [{ texto: 'Cancelar', valor: null }, { texto: 'Descargar', valor: () => ta.value, principal: true }],
  });
  return r;
}

/**
 * Formulario de parámetros con deslizadores y campos numéricos.
 * @param {object} o { tipoRol, valores, pendientes, opcionesExtra: {proveedor:[{id,nombre}], distribuidor:[...]}, alEnviar(cambios), soloLectura }
 */
export function formularioParametros(o) {
  const defs = PARAMETROS[o.tipoRol];
  const controles = {};
  const form = h('form', { class: 'form-parametros', onsubmit: (e) => { e.preventDefault(); enviar(); } });
  const lista = o.parametros ?? Object.keys(defs);
  for (const p of lista) {
    const d = defs[p];
    if (!d) continue;
    const id = `param-${o.tipoRol}-${p}`;
    const fila = h('div', { class: 'param' });
    const etiqueta = h('label', { for: id }, d.etiqueta, d.unidad ? h('span', { class: 'unidad' }, ` (${d.unidad})`) : null);
    let control;
    if (d.tipo === 'entero' || d.tipo === 'numero') {
      const paso = d.paso ?? 1;
      const rango = h('input', { type: 'range', min: d.min, max: d.max, step: paso, 'aria-label': `${d.etiqueta} (deslizador)` });
      const campo = h('input', { type: 'number', id, min: d.min, max: d.max, step: paso, inputmode: 'decimal' });
      rango.addEventListener('input', () => { campo.value = rango.value; marcar(); });
      campo.addEventListener('input', () => { rango.value = campo.value; marcar(); });
      control = { el: h('div', { class: 'control-num' }, rango, campo), leer: () => Number(campo.value), poner: (v) => { campo.value = v; rango.value = v; } };
    } else if (d.tipo === 'bool') {
      const c = h('input', { type: 'checkbox', id, onchange: () => marcar() });
      control = { el: c, leer: () => c.checked, poner: (v) => { c.checked = Boolean(v); } };
    } else {
      let opciones = [];
      if (d.tipo === 'opcion') opciones = d.opciones.map((x) => ({ id: x, nombre: x[0].toUpperCase() + x.slice(1) }));
      else if (d.tipo === 'sector') opciones = Object.keys(DATOS_SECTOR).map((s) => ({ id: s, nombre: DATOS_SECTOR[s].nombre }));
      else if (d.tipo === 'proveedor') opciones = o.opcionesExtra?.proveedor ?? [];
      else if (d.tipo === 'distribuidor') opciones = [{ id: 'cualquiera', nombre: 'Cualquiera' }, ...(o.opcionesExtra?.distribuidor ?? [])];
      const s = h('select', { id, onchange: () => marcar() }, opciones.map((x) => h('option', { value: x.id }, x.nombre)));
      control = { el: s, leer: () => s.value, poner: (v) => { s.value = v; }, opciones: s };
    }
    controles[p] = control;
    fila.append(etiqueta, control.el, h('span', { class: 'pendiente', id: `${id}-pend`, 'aria-live': 'polite' }));
    form.append(fila);
  }
  const boton = h('button', { type: 'submit', class: 'btn primario', disabled: o.soloLectura }, 'Aplicar cambios');
  const nota = h('p', { class: 'nota' }, 'Los cambios se aplican al inicio de la siguiente fase de producción.');
  form.append(boton, nota);
  let valores = { ...(o.valores ?? {}) };
  let tocado = new Set();
  function marcar() {
    tocado = new Set(Object.keys(controles).filter((p) => String(controles[p].leer()) !== String(valores[p])));
    boton.textContent = tocado.size ? `Aplicar ${tocado.size} cambio${tocado.size > 1 ? 's' : ''}` : 'Aplicar cambios';
    o.alCambiarBorrador?.(leerBorrador());
  }
  function leerBorrador() {
    const b = { ...valores };
    for (const p of Object.keys(controles)) b[p] = controles[p].leer();
    return b;
  }
  function enviar() {
    const cambios = {};
    for (const p of tocado) cambios[p] = controles[p].leer();
    if (!Object.keys(cambios).length) { aviso('No hay cambios que aplicar'); return; }
    o.alEnviar(cambios);
    tocado.clear();
    marcar();
  }
  for (const p of Object.keys(controles)) controles[p].poner(valores[p]);
  return {
    el: form,
    actualizar(nuevos, pendientes = null, extra = null) {
      if (extra?.proveedor && controles.proveedor) {
        const s = controles.proveedor.opciones;
        if (s.options.length !== extra.proveedor.length) { vaciar(s); extra.proveedor.forEach((x) => s.append(h('option', { value: x.id }, x.nombre))); }
        [...s.options].forEach((op, i) => { op.textContent = extra.proveedor[i].nombre; });
      }
      if (extra?.distribuidor && controles.distribuidorPreferido) {
        const s = controles.distribuidorPreferido.opciones;
        if (s.options.length !== extra.distribuidor.length + 1) {
          vaciar(s);
          [{ id: 'cualquiera', nombre: 'Cualquiera' }, ...extra.distribuidor].forEach((x) => s.append(h('option', { value: x.id }, x.nombre)));
        }
      }
      const anteriores = valores;
      valores = { ...nuevos };
      for (const p of Object.keys(controles)) {
        // No pisa lo que el jugador está editando.
        if (!tocado.has(p) && String(anteriores[p]) !== String(valores[p])) controles[p].poner(valores[p]);
        else if (!tocado.has(p)) controles[p].poner(valores[p]);
        const span = form.querySelector(`#param-${o.tipoRol}-${p}-pend`);
        if (span) span.textContent = pendientes && p in pendientes ? `→ ${pendientes[p]} (pendiente)` : '';
      }
      marcar();
    },
    borrador: leerBorrador,
  };
}

/** Tabla simple clave → valor. */
export function tablaKpis(filas) {
  return h('table', { class: 'kpis' }, h('tbody', {}, filas.map(([k, v, titulo]) => h('tr', {}, h('th', { scope: 'row', title: titulo ?? null }, k), h('td', {}, v)))));
}

/** Insignia de controlador accesible (texto + color). */
export function insignia(controlador, alias) {
  return controlador === 'jugador'
    ? h('span', { class: 'insignia jugador' }, `👤 ${alias ?? 'Jugador'}`)
    : h('span', { class: 'insignia bot' }, 'BOT');
}
