// Arranque y enrutado lobby → juego.
import { VERSION_APP, DATOS_SECTOR, PROVEEDORES, NOMBRE_FASE } from './config.js';
import { Bitacora, instalarCapturaErrores, descargarJSON, datosEntornoNavegador, nombreArchivo } from './bitacora.js';
import { crearLobby } from './ui/lobby.js';
import { h, $, vaciar, aviso, modal, pedirComentario, tiempo, insignia, tablaKpis, eur, pct } from './ui/dom.js';
import { modoRed } from './red/transporte.js';
import { generarCodigoSala } from './red/protocolo.js';
import { cargarDatosMercado, textoFuente } from './datos/eurostat.js';
import { Anfitrion } from './red/anfitrion.js';
import { Cliente } from './red/cliente.js';
import { crearHudAnfitrion } from './ui/hud-anfitrion.js';
import { crearHudProductor } from './ui/hud-productor.js';
import { crearHudDistribuidor } from './ui/hud-distribuidor.js';
import { crearHudComprador } from './ui/hud-comprador.js';

const params = new URLSearchParams(location.search);
const DEBUG = params.get('debug') === '1';
const MOVIL = params.has('movil') || matchMedia('(max-width: 820px), (pointer: coarse)').matches;
const MODO = modoRed(params);

const bitacora = new Bitacora({ rol: 'lobby' });
bitacora.fijarEntorno(datosEntornoNavegador());
instalarCapturaErrores(bitacora);

const app = { rol: null, escena: null, hud: null, anfitrion: null, cliente: null, snapshot: null, fps: [], tiempoRef: null };
window.simlinpro = app; // ayuda para depurar desde la consola

// ---------- Lobby ----------

const lobby = crearLobby($('#lobby'), {
  codigoInicial: params.get('sala') ?? '',
  modoRed: MODO,
  alCrear: crearSala,
  alConectar: conectar,
  alEntrar: entrar,
});

async function crearSala(config) {
  const btn = $('#btn-crear');
  btn.disabled = true;
  btn.textContent = 'Cargando datos de Eurostat…';
  try {
    const mercado = await cargarDatosMercado();
    bitacora.fijarFuente(mercado.fuente);
    let ultimoError = null;
    for (let intento = 0; intento < 3; intento++) {
      const codigo = generarCodigoSala();
      btn.textContent = `Abriendo la sala ${codigo}…`;
      const anf = new Anfitrion({
        codigo, config, mercado, bitacora, ejecutarMC: crearEjecutorMC(),
        alActualizar: () => app.hud?.actualizar(),
        alEvento: (ev) => eventoEscena(ev),
        alChat: (m) => pintarChat(m),
        alError: (e) => aviso(`Red: ${e?.type ?? e?.message ?? e}`, 'error'),
      });
      try {
        await anf.abrir(MODO);
        app.anfitrion = anf;
        bitacora.fijar({ sala: codigo, rol: 'anfitrion', alias: 'anfitrión', semilla: anf.estado.semilla, config: { ...anf.estado.config } });
        bitacora.registrar('SALA_CREADA', { sala: codigo, modo: MODO, fuente: mercado.fuente?.origen });
        history.replaceState(null, '', `${location.pathname}?anfitrion=${codigo}${MODO === 'local' ? '&red=local' : ''}${DEBUG ? '&debug=1' : ''}`);
        await iniciarApp('anfitrion');
        addEventListener('pagehide', () => anf.cerrar());
        addEventListener('beforeunload', (e) => { if (anf.jugadores.size) { e.preventDefault(); e.returnValue = ''; } });
        return;
      } catch (e) {
        ultimoError = e;
        anf.servidor?.cerrar?.();
        if (e?.type !== 'unavailable-id') break;
      }
    }
    throw ultimoError ?? new Error('No se pudo abrir la sala');
  } catch (e) {
    const texto = e?.type === 'server-error' || e?.type === 'network' || e?.type === 'socket-error'
      ? 'No se pudo contactar con el servidor de señalización de PeerJS (0.peerjs.com). Revisa la conexión o prueba el modo local (?red=local).'
      : `No se pudo crear la sala: ${e?.message ?? e?.type ?? e}`;
    aviso(texto, 'error');
    bitacora.error(texto, e?.stack);
    btn.disabled = false;
    btn.textContent = 'Crear sala';
  }
}

async function conectar(codigo) {
  if (app.cliente) app.cliente.cerrar();
  const cliente = new Cliente({ codigo, bitacora, alMensaje: mensajeCliente, alEstadoConexion: () => pintarBarra() });
  await cliente.conectar(MODO);
  app.cliente = cliente;
  app.codigo = codigo;
  bitacora.fijar({ sala: codigo });
}

let ultimaEntrada = null;
function entrar({ alias, rol, sector }) {
  ultimaEntrada = { alias, rol, sector };
  app.cliente.hola(alias, rol, sector);
}

// ---------- Mensajes del anfitrión (cliente) ----------

function mensajeCliente(m) {
  switch (m.tipo) {
    case 'ROLES':
      if (!app.rol) lobby.actualizarRoles(m.roles);
      break;
    case 'BIENVENIDA':
      app.rol = m.rol;
      app.tipoActor = m.tipoActor;
      app.bienvenida = m;
      bitacora.fijar({ rol: rolBitacora(m.rol), alias: ultimaEntrada?.alias, semilla: m.semilla, config: m.config });
      bitacora.registrar('BIENVENIDA', { rol: m.rol });
      app.snapshot = m.estadoInicial;
      bitacora.fijarFuente(m.estadoInicial?.fuenteDatos);
      iniciarApp(m.rol).then(() => { app.hud?.actualizar(app.snapshot); (m.chat ?? []).forEach(pintarChat); });
      break;
    case 'ESTADO':
      app.snapshot = m.snapshot;
      app.tiempoRef = { restante: m.tiempoRestante, recibido: performance.now(), pausada: m.pausada, fase: m.fase, ronda: m.ronda, iniciada: m.iniciada };
      app.hud?.actualizar(m.snapshot);
      actualizarEtiquetas();
      break;
    case 'EVENTO':
      for (const ev of m.eventos) eventoEscena(ev);
      break;
    case 'PROPUESTA':
      aviso('📡 Nueva propuesta del anfitrión', 'info');
      bitacora.registrar('PROPUESTA', { id: m.id, cambios: m.cambios, riesgo: m.riesgo, texto: m.texto, recibida: true });
      app.hud?.mostrarPropuestas?.();
      break;
    case 'FIN_RONDA':
      if (app.snapshot?.actor) {
        bitacora.registrarRonda({
          n: m.ronda, parametros: { ...app.snapshot.actor.params }, kpis: m.metricas?.propias ?? {},
          propuestas: (app.snapshot.propuestas ?? []).filter((p) => p.creada === m.ronda - 1 || p.rondaDecision === m.ronda)
            .map((p) => ({ id: p.id, cambios: p.cambios, estado: p.estado, impactoEsperado: p.impactoEsperado, riesgo: p.riesgo })),
        });
      }
      break;
    case 'CHAT':
      pintarChat(m);
      break;
    case 'ERROR':
      if (m.codigo === 'ROL_OCUPADO') { lobby.actualizarRoles(m.roles); aviso('Ese rol ya no está libre: elige otro.', 'error'); }
      else if (m.codigo === 'ALIAS_EN_USO') aviso('Ese alias ya está en uso en la sala.', 'error');
      else aviso(`El anfitrión rechazó la acción: ${m.error}${m.rechazados ? ` (${m.rechazados.map((r) => r.error).join('; ')})` : ''}`, 'error');
      bitacora.registrar('ERROR', { error: m.error, rechazados: m.rechazados });
      break;
    case 'FIN_PARTIDA':
      finPartida(m.ranking);
      break;
    case 'EXPULSADO':
    case 'SALA_CERRADA':
      salaCerrada(m.motivo ?? 'El anfitrión ha cerrado la sala.');
      break;
    case 'CONEXION_PERDIDA':
      conexionPerdida();
      break;
    default:
  }
}

function rolBitacora(id) {
  return id.replace(/-\d+$/, (x) => x); // productor-textil, distribuidor-2, comprador-4…
}

// ---------- Aplicación ----------

async function iniciarApp(rol) {
  if (app.iniciada) return;
  app.iniciada = true;
  app.rol = rol;
  $('#lobby').hidden = true;
  $('#app').hidden = false;
  document.body.classList.add('en-juego');
  montarBarra();
  const panel = $('#panel');
  const chat = crearChat();
  if (rol === 'anfitrion') {
    app.hud = crearHudAnfitrion(panel, { anfitrion: app.anfitrion, chat });
  } else {
    const tipo = rol.split('-')[0];
    const titulo = app.snapshot?.actor?.nombre ?? rol;
    const o = {
      titulo,
      alEnviar: (cambios) => { app.cliente.cambiarParametros(cambios); aviso('Cambios enviados: se aplicarán al inicio de la producción.'); },
      alResponder: (id, acepta) => { app.cliente.responderPropuesta(id, acepta); aviso(acepta ? 'Propuesta aceptada' : 'Propuesta rechazada'); },
    };
    app.hud = tipo === 'productor' ? crearHudProductor(panel, o) : tipo === 'distribuidor' ? crearHudDistribuidor(panel, o) : crearHudComprador(panel, o);
    $('#chat-jugador').append(chat);
    $('#chat-jugador').hidden = false;
  }
  setInterval(pintarBarra, 250);
  setInterval(muestrearEntorno, 2000);
  setInterval(actualizarEtiquetas, 1000);
  await montarEscena();
}

async function montarEscena() {
  const cont = $('#escena');
  try {
    const { crearEscena } = await import('./escena/mundo.js');
    const actores = listaPublica().map(({ id, tipo, sector, nombre }) => ({ id, tipo, sector, nombre }));
    app.escena = await crearEscena(cont, {
      movil: MOVIL, sombras: !MOVIL && params.get('sombras') !== '0', debug: DEBUG, actores, proveedores: PROVEEDORES,
      alSeleccionar: (id) => mostrarFicha(id),
    });
    actualizarEtiquetas();
  } catch (e) {
    bitacora.error(`No se pudo cargar la escena 3D: ${e?.message ?? e}`, e?.stack);
    cont.append(h('div', { class: 'escena-error', role: 'alert' }, 'No se pudo cargar la escena 3D (¿sin conexión con el CDN o sin WebGL?). Puedes seguir jugando con los paneles.'));
  }
}

function listaPublica() {
  if (app.anfitrion) {
    const lista = app.anfitrion.resumen();
    lista.push({ id: 'anfitrion', tipo: 'anfitrion', nombre: 'Anfitrión · servidor', controlador: 'jugador', alias: 'anfitrión', kpis: [] });
    return lista;
  }
  return app.snapshot?.publico ?? [];
}

function actualizarEtiquetas() {
  if (!app.escena) return;
  app.escena.actualizarActores(listaPublica().filter((a) => a.id !== 'anfitrion'));
}

function eventoEscena(ev) {
  if (ev.tipo === 'FASE') {
    app.escena?.fijarDuracionFase(ev.datos.duracionFase);
    anunciarFase(ev.datos);
  }
  if (ev.tipo === 'PROPUESTA_ENVIADA' && app.rol !== 'anfitrion' && ev.datos.actorId === app.rol) {
    // El pulso también se ve en el cliente destinatario.
  }
  try { app.escena?.aplicarEvento(ev); } catch (e) { bitacora.error(`Escena: ${e.message}`, e.stack); }
}

function anunciarFase({ ronda, fase }) {
  const zona = $('#anuncio-fase');
  if (zona) zona.textContent = `Ronda ${ronda}: ${NOMBRE_FASE[fase] ?? fase}`;
}

function muestrearEntorno() {
  if (app.escena?.fps) app.fps.push(app.escena.fps);
  if (app.fps.length > 300) app.fps.shift();
  const fpsMedio = app.fps.length ? Math.round(app.fps.reduce((a, b) => a + b, 0) / app.fps.length) : null;
  let latencia = app.cliente?.latenciaMedia() ?? null;
  if (app.anfitrion) {
    const ls = [...app.anfitrion.jugadores.values()].map((j) => j.latencia).filter(Number.isFinite);
    latencia = ls.length ? Math.round(ls.reduce((a, b) => a + b, 0) / ls.length) : null;
  }
  bitacora.fijarEntorno({ fpsMedio, latenciaMediaMs: latencia });
}

// ---------- Barra superior ----------

function montarBarra() {
  const barra = $('#barra');
  vaciar(barra).append(
    h('div', { class: 'marca' }, h('strong', {}, 'SimLinPro'), h('span', { class: 'nota' }, ` v${VERSION_APP}`)),
    h('div', { class: 'estado-partida', id: 'estado-partida', 'aria-live': 'off' }),
    h('div', { class: 'acciones' },
      h('button', { class: 'btn', onclick: () => app.escena?.vistaIsometrica(), title: 'Restablecer la cámara' }, '🧭 Vista isométrica'),
      app.rol !== 'anfitrion' ? h('button', { class: 'btn', onclick: () => { app.cliente?.enviar('LISTO'); aviso('Has indicado que estás listo'); } }, '✔ Listo') : null,
      h('button', { class: 'btn primario', onclick: descargarBitacora }, app.rol === 'anfitrion' ? '⬇ Bitácora de la sala' : '⬇ Descargar bitácora')),
  );
}

function pintarBarra() {
  const zona = $('#estado-partida');
  if (!zona) return;
  let ronda; let rondas; let fase; let restante; let conexion; let latencia; let pausada;
  if (app.anfitrion) {
    const a = app.anfitrion;
    ronda = a.estado.ronda; rondas = a.estado.config.rondas; fase = a.estado.fase; pausada = a.pausada;
    restante = a.tiempoRestanteRonda();
    conexion = `🟢 Sala ${a.codigo} · ${[...a.jugadores.values()].filter((j) => j.actorId).length} jugador(es)`;
    const ls = [...a.jugadores.values()].map((j) => j.latencia).filter(Number.isFinite);
    latencia = ls.length ? `${Math.round(ls.reduce((x, y) => x + y, 0) / ls.length)} ms` : '—';
    if (!a.iniciada) fase = 'espera';
  } else {
    const t = app.tiempoRef;
    ronda = t?.ronda ?? 0; rondas = app.snapshot?.rondas ?? '?'; fase = t?.iniciada === false ? 'espera' : (t?.fase ?? 'espera'); pausada = t?.pausada;
    restante = t ? (t.pausada ? t.restante : t.restante - (performance.now() - t.recibido)) : 0;
    const est = app.cliente?.estadoConexion;
    conexion = est === 'conectado' ? `🟢 Conectado · sala ${app.codigo}` : est === 'conectando' ? '🟡 Conectando…' : '🔴 Desconectado';
    latencia = app.cliente?.latencia != null ? `${app.cliente.latencia} ms` : '—';
  }
  vaciar(zona).append(
    h('span', {}, `Ronda ${ronda}/${rondas}`),
    h('span', { class: `fase fase-${fase}` }, `${NOMBRE_FASE[fase] ?? fase}${pausada ? ' · ⏸ pausa' : ''}`),
    h('span', { class: 'temporizador', 'aria-label': 'Tiempo restante de la ronda' }, `⏱ ${tiempo(restante)}`),
    h('span', {}, conexion),
    h('span', { title: 'Latencia (PING/PONG)' }, `📶 ${latencia}`),
    ...(DEBUG && app.escena ? [h('span', {}, `${app.escena.fps} FPS`)] : []),
  );
}

// ---------- Chat ----------

function crearChat() {
  const lista = h('ul', { class: 'chat-lista', id: 'chat-lista', 'aria-live': 'polite' });
  const input = h('input', { type: 'text', maxlength: 300, placeholder: 'Escribe un mensaje…', 'aria-label': 'Mensaje de chat' });
  const form = h('form', { class: 'chat-form', onsubmit: (e) => {
    e.preventDefault();
    const t = input.value.trim();
    if (!t) return;
    if (app.anfitrion) app.anfitrion.enviarChat(t);
    else { app.cliente?.enviar('CHAT', { texto: t }); pintarChat({ de: 'Tú', texto: t, ts: Date.now() }); }
    input.value = '';
  } }, input, h('button', { class: 'btn', type: 'submit' }, 'Enviar'));
  return h('div', { class: 'chat' }, lista, form);
}

function pintarChat(m) {
  const lista = $('#chat-lista');
  if (!lista) return;
  const hora = new Date(m.ts ?? Date.now()).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  lista.append(h('li', { class: m.de === 'Sistema' ? 'sistema' : '' }, h('span', { class: 'hora' }, hora), ' ', h('strong', {}, m.de), ': ', m.texto));
  while (lista.children.length > 80) lista.firstChild.remove();
  lista.scrollTop = lista.scrollHeight;
}

// ---------- Ficha de actor (al pulsar un edificio) ----------

function mostrarFicha(id) {
  const ficha = $('#ficha');
  const a = listaPublica().find((x) => x.id === id);
  const prov = PROVEEDORES.find((p) => p.id === id);
  vaciar(ficha);
  ficha.hidden = false;
  const cerrar = h('button', { class: 'btn cerrar', 'aria-label': 'Cerrar ficha', onclick: () => { ficha.hidden = true; } }, '✕');
  if (prov) {
    const actual = app.anfitrion?.estado.proveedores[id];
    ficha.append(cerrar, h('h3', {}, prov.nombre, ' ', insignia('bot')), tablaKpis([
      ['Sector', DATOS_SECTOR[prov.sector].nombre], ['Plazo', `${prov.plazo} ronda(s)`], ['Fiabilidad', pct(prov.fiabilidad * 100)],
      ['Precio', actual ? eur(actual.precio) : `${prov.factorPrecio * 100} % del precio base`],
    ]));
  } else if (a) {
    ficha.append(cerrar, h('h3', {}, a.nombre, ' ', insignia(a.controlador, a.alias)),
      tablaKpis([...(a.kpis ?? []).map((k) => [k.etiqueta, k.valor]), ['Margen (última ronda)', eur(a.margen, false)], ['Servicio', pct(a.servicio)], ['Caja', eur(a.caja, false)]]));
    if (app.anfitrion && id !== 'anfitrion') ficha.append(h('button', { class: 'btn', onclick: () => { app.hud.elegir('montecarlo'); $('#man-actor').value = id; $('#man-actor').dispatchEvent(new Event('change')); } }, '🎲 Redactar propuesta'));
  } else {
    ficha.hidden = true;
  }
  ficha.querySelector('button')?.focus();
}

// ---------- Bitácora, fin y cierre ----------

async function descargarBitacora() {
  const comentario = await pedirComentario();
  if (comentario === null) return;
  muestrearEntorno();
  const datos = app.anfitrion ? app.anfitrion.bitacoraSala(comentario) : bitacora.aJSON({ comentario });
  const nombre = nombreArchivo(datos.rol, datos.sala);
  descargarJSON(nombre, datos);
  aviso(`Bitácora descargada: ${nombre}`);
}

function finPartida(ranking) {
  const tabla = h('table', { class: 'tabla' },
    h('thead', {}, h('tr', {}, ['#', 'Actor', 'Control', 'Margen total', 'Servicio medio'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, ranking.filter((r) => r.tipo !== 'comprador').map((r, i) => h('tr', {}, h('td', {}, String(i + 1)), h('td', {}, r.nombre), h('td', {}, insignia(r.controlador, r.alias)), h('td', {}, eur(r.margen, false)), h('td', {}, pct(r.servicio))))));
  const compradores = ranking.filter((r) => r.tipo === 'comprador').sort((a, b) => b.servicio - a.servicio);
  modal({
    titulo: '🏁 Partida terminada',
    contenido: h('div', {}, h('h3', {}, 'Ranking por margen'), tabla,
      h('h3', {}, 'Compradores por nivel de servicio'), h('ol', {}, compradores.map((c) => h('li', {}, `${c.nombre} (${c.controlador === 'jugador' ? c.alias : 'BOT'}): ${pct(c.servicio)}`))),
      h('p', {}, '¡Gracias por jugar! Descarga tu bitácora y súbela a la carpeta logs/ del repositorio para que el juego mejore.')),
    botones: [{ texto: 'Cerrar', valor: null }, { texto: '⬇ Descargar bitácora', valor: 'descargar', principal: true }],
  }).then((v) => { if (v === 'descargar') descargarBitacora(); });
}

function finPartidaAnfitrion() {
  if (app.anfitrion?.estado.fase === 'fin' && !app.finMostrado) { app.finMostrado = true; finPartida(app.anfitrion.ranking()); }
}
setInterval(finPartidaAnfitrion, 1000);

function salaCerrada(motivo) {
  if (app.cerrada) return;
  app.cerrada = true;
  bitacora.registrar('SALA_CERRADA', { motivo });
  modal({
    titulo: 'Sala cerrada',
    contenido: h('div', {}, h('p', {}, motivo), h('p', {}, 'Puedes descargar tu bitácora para subirla a logs/.')),
    botones: [{ texto: 'Volver al inicio', valor: 'inicio' }, { texto: '⬇ Descargar bitácora', valor: 'descargar', principal: true }],
    cerrable: false,
  }).then(async (v) => {
    if (v === 'descargar') await descargarBitacora();
    location.href = location.pathname + (MODO === 'local' ? '?red=local' : '');
  });
}

async function conexionPerdida() {
  if (app.cerrada || app.reconectando) return;
  if (!app.iniciada) { aviso('Se perdió la conexión con la sala', 'error'); return; }
  // Un intento automático: si el anfitrión sigue ahí, se recupera el rol (mismo alias, < 2 min).
  app.reconectando = true;
  aviso('Conexión perdida: intentando reconectar…', 'error');
  try {
    await conectar(app.codigo);
    const e = ultimaEntrada;
    app.cliente.hola(e.alias, e.rol, e.sector);
    bitacora.registrar('RECONEXION', { alias: e.alias });
    aviso('Reconectado: recuperas tu rol.');
  } catch (err) {
    salaCerrada('Sala cerrada: el anfitrión se ha desconectado.');
  } finally {
    app.reconectando = false;
  }
}

// ---------- Monte Carlo en Web Worker ----------

function crearEjecutorMC() {
  let worker = null;
  let seq = 0;
  const pendientes = new Map();
  try {
    worker = new Worker(new URL('./worker/montecarlo.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (ev) => {
      const { id, progreso, resultado, error } = ev.data;
      const p = pendientes.get(id);
      if (!p) return;
      if (progreso !== undefined) p.alProgresar?.(progreso);
      if (resultado || error) {
        pendientes.delete(id);
        if (error) p.rechazar(new Error(error)); else p.resolver(resultado);
      }
    };
    worker.onerror = (e) => {
      bitacora.error(`Worker de Monte Carlo: ${e.message ?? 'error'}`);
      for (const p of pendientes.values()) p.rechazar(new Error('worker caído'));
      pendientes.clear();
      worker = null;
    };
  } catch (e) {
    bitacora.error(`Sin Web Worker: ${e.message}`);
  }
  return async (tarea, alProgresar) => {
    if (worker) {
      return new Promise((resolver, rechazar) => {
        const id = ++seq;
        pendientes.set(id, { resolver, rechazar, alProgresar });
        worker.postMessage({ id, tarea });
      });
    }
    const { generarPropuesta } = await import('./motor/montecarlo.js');
    return generarPropuesta(tarea.estado, tarea.actorId, { ...tarea.opciones, alProgresar });
  };
}

// Si llega ?anfitrion=CODIGO (recarga de la pestaña del anfitrión) el estado se perdió: avisamos.
if (params.get('anfitrion')) aviso('La sala anterior se cerró al recargar la página. Crea una nueva.', 'error');
if (DEBUG) console.info('SimLinPro', VERSION_APP, { modo: MODO, movil: MOVIL, fuente: textoFuente });
