// Lobby: crear sala (anfitrión) o unirse con código, alias y rol (ocupación en tiempo real).
import { PARAMETROS, DATOS_SECTOR, SECTORES, VERSION_APP } from '../config.js';
import { h, $, vaciar, aviso } from './dom.js';
import { normalizarCodigoSala, esCodigoSalaValido, limpiarAlias } from '../red/protocolo.js';

const ROLES_UNIRSE = [
  { id: 'productor-pan', nombre: 'Productor · Panadería', color: 'pan', icono: '🥖' },
  { id: 'productor-textil', nombre: 'Productor · Textil', color: 'textil', icono: '🧵' },
  { id: 'productor-electronica', nombre: 'Productor · Ensamble electrónico', color: 'electronica', icono: '🔌' },
  { id: 'distribuidor', nombre: 'Distribuidor', color: 'distribuidor', icono: '🚚' },
  { id: 'comprador', nombre: 'Comprador', color: 'comprador', icono: '🛒' },
];

/**
 * @param {HTMLElement} raiz
 * @param {object} o { codigoInicial, modoRed, alCrear(config) , alConectar(codigo) → Promise, alEntrar({alias, rol, sector}) }
 */
export function crearLobby(raiz, o) {
  vaciar(raiz);
  const defs = PARAMETROS.anfitrion;
  const campo = (id, etiqueta, attrs) => h('div', { class: 'param' }, h('label', { for: id }, etiqueta), h('input', { id, ...attrs }));
  const aliasGuardado = (() => { try { return localStorage.getItem('simlinpro-alias') ?? ''; } catch { return ''; } })();

  // --- Crear sala ---
  const crear = h('section', { class: 'tarjeta', 'aria-labelledby': 'tit-crear' },
    h('h2', { id: 'tit-crear' }, '🗼 Crear sala (anfitrión)'),
    h('p', {}, 'El anfitrión es el servidor de la partida: guarda el estado, ejecuta Monte Carlo y envía propuestas. Los roles libres los cubren bots.'),
    campo('cfg-duracion', `Duración de la ronda (${defs.duracionRonda.min}–${defs.duracionRonda.max} s)`, { type: 'number', min: defs.duracionRonda.min, max: defs.duracionRonda.max, value: defs.duracionRonda.inicial }),
    campo('cfg-rondas', `Número de rondas (${defs.rondas.min}–${defs.rondas.max})`, { type: 'number', min: defs.rondas.min, max: defs.rondas.max, value: defs.rondas.inicial }),
    campo('cfg-semilla', 'Semilla', { type: 'number', min: 0, value: Math.floor(Math.random() * 100000) }),
    campo('cfg-volatilidad', 'Volatilidad de la demanda (×)', { type: 'number', min: 0, max: 3, step: 0.1, value: 1 }),
    h('div', { class: 'param fila' }, h('input', { id: 'cfg-averias', type: 'checkbox', checked: true }), h('label', { for: 'cfg-averias' }, 'Averías aleatorias')),
    h('button', { class: 'btn primario', id: 'btn-crear', onclick: () => {
      const leer = (id) => Number($(`#${id}`).value);
      o.alCrear({
        duracionRonda: leer('cfg-duracion'), rondas: leer('cfg-rondas'), semilla: leer('cfg-semilla'),
        volatilidad: leer('cfg-volatilidad'), averias: $('#cfg-averias').checked,
      });
    } }, 'Crear sala'),
  );

  // --- Unirse ---
  const listaRoles = h('div', { class: 'roles', role: 'radiogroup', 'aria-labelledby': 'tit-roles' });
  const selSector = h('select', { id: 'unir-sector' }, SECTORES.map((s) => h('option', { value: s }, DATOS_SECTOR[s].nombre)));
  const filaSector = h('div', { class: 'param', hidden: true }, h('label', { for: 'unir-sector' }, 'Sector del comprador'), selSector);
  const estadoConexion = h('p', { class: 'nota', id: 'unir-estado', 'aria-live': 'polite' }, '');
  const pasoRol = h('div', { hidden: true, id: 'paso-rol' },
    h('h3', { id: 'tit-roles' }, 'Elige rol'),
    listaRoles, filaSector,
    campo('unir-alias', 'Alias (lo verán los demás; no uses datos personales)', { type: 'text', maxlength: 20, value: aliasGuardado, autocomplete: 'nickname' }),
    h('button', { class: 'btn primario', id: 'btn-entrar', onclick: () => {
      const alias = limpiarAlias($('#unir-alias').value);
      const rol = listaRoles.querySelector('input:checked')?.value;
      if (!alias) { aviso('Escribe un alias (letras y números).', 'error'); return; }
      if (!rol) { aviso('Elige un rol libre.', 'error'); return; }
      try { localStorage.setItem('simlinpro-alias', alias); } catch { /* sin almacenamiento */ }
      o.alEntrar({ alias, rol, sector: rol === 'comprador' ? selSector.value : undefined });
    } }, 'Entrar en la partida'),
  );
  const unirse = h('section', { class: 'tarjeta', 'aria-labelledby': 'tit-unirse' },
    h('h2', { id: 'tit-unirse' }, '🎮 Unirse a una sala'),
    campo('unir-codigo', 'Código de sala (6 caracteres)', { type: 'text', maxlength: 8, value: o.codigoInicial ?? '', autocomplete: 'off', style: 'text-transform:uppercase' }),
    h('button', { class: 'btn', id: 'btn-conectar', onclick: async () => {
      const codigo = normalizarCodigoSala($('#unir-codigo').value);
      if (!esCodigoSalaValido(codigo)) { aviso('El código debe tener 6 caracteres (sin 0, O, 1 ni I).', 'error'); return; }
      estadoConexion.textContent = 'Conectando…';
      $('#btn-conectar').disabled = true;
      try {
        await o.alConectar(codigo);
        estadoConexion.textContent = `Conectado a la sala ${codigo}. Los roles se actualizan en tiempo real.`;
        pasoRol.hidden = false;
      } catch (e) {
        estadoConexion.textContent = e.message;
        aviso(e.message, 'error');
      } finally {
        $('#btn-conectar').disabled = false;
      }
    } }, 'Conectar'),
    estadoConexion, pasoRol,
  );

  raiz.append(
    h('header', { class: 'cabecera-lobby' },
      h('h1', {}, 'SimLinPro'),
      h('p', {}, 'Simulación low-poly de líneas de producción · multijugador en tiempo real'),
      h('p', { class: 'nota' }, `v${VERSION_APP} · ${o.modoRed === 'local' ? 'Modo local (pestañas del mismo navegador)' : 'Red PeerJS (WebRTC)'}`)),
    h('div', { class: 'lobby-tarjetas' }, crear, unirse),
    h('section', { class: 'tarjeta ayuda' },
      h('h2', {}, 'Cómo se juega'),
      h('ol', {},
        h('li', {}, 'El anfitrión crea la sala y comparte el código o el enlace.'),
        h('li', {}, 'Cada jugador elige un rol libre: productor (panadería, textil o electrónica), distribuidor o comprador.'),
        h('li', {}, 'Cada ronda es un día: decisión → compras → producción → venta mayorista → entrega → cierre.'),
        h('li', {}, 'Ajusta tus parámetros en la fase de decisión; se aplican al empezar la producción.'),
        h('li', {}, 'Al cierre, Monte Carlo puede enviarte una propuesta: acéptala o recházala.'),
        h('li', {}, 'Al final, descarga la bitácora y súbela a logs/ para mejorar el juego.')))
  );
  if (o.codigoInicial) setTimeout(() => $('#btn-conectar')?.click(), 50);

  return {
    /** Pinta la ocupación de roles que envía el anfitrión. */
    actualizarRoles(roles) {
      const seleccionado = listaRoles.querySelector('input:checked')?.value;
      vaciar(listaRoles);
      for (const r of ROLES_UNIRSE) {
        let libre;
        let detalle;
        if (r.id.startsWith('productor-')) {
          const a = roles.actores.find((x) => x.id === r.id);
          libre = a && !a.ocupado;
          detalle = a?.ocupado ? `Ocupado por ${a.alias}` : 'Libre (ahora lo lleva un bot)';
        } else {
          const tipo = r.id;
          const libresBot = roles.actores.filter((x) => x.tipo === tipo && !x.ocupado && !x.soloBot).length;
          const ocupados = roles.actores.filter((x) => x.tipo === tipo && x.ocupado);
          const nuevas = roles.plazasNuevas[tipo] ?? 0;
          libre = libresBot + nuevas > 0;
          detalle = `${libresBot + nuevas} plaza(s) libre(s)${ocupados.length ? ` · jugando: ${ocupados.map((x) => x.alias).join(', ')}` : ''}`;
        }
        const id = `rol-${r.id}`;
        listaRoles.append(h('label', { class: `rol rol-${r.color}${libre ? '' : ' ocupado'}`, for: id },
          h('input', { type: 'radio', name: 'rol', id, value: r.id, disabled: !libre, checked: libre && seleccionado === r.id, onchange: () => { filaSector.hidden = r.id !== 'comprador'; } }),
          h('span', { class: 'rol-icono', 'aria-hidden': 'true' }, r.icono),
          h('span', { class: 'rol-nombre' }, r.nombre),
          h('span', { class: 'rol-detalle' }, libre ? `✔ ${detalle}` : `✖ ${detalle}`)));
      }
      filaSector.hidden = listaRoles.querySelector('input:checked')?.value !== 'comprador';
    },
  };
}
