// Transporte de mensajes: PeerJS (WebRTC) o BroadcastChannel (modo local, mismo navegador).
// Ambos exponen la misma interfaz de conexión: { id, enviar(obj), alRecibir(cb), alCerrar(cb), cerrar() }.
import { PREFIJO_PEER, RED } from '../config.js';

/** Opciones de PeerJS: STUN públicos; servidor propio opcional con ?peerhost=&peerport=&peerpath=&peersecure= */
export function opcionesPeer(params = new URLSearchParams(globalThis.location?.search ?? '')) {
  const o = { debug: params.get('debug') === '1' ? 2 : 0, config: { iceServers: RED.servidoresIce } };
  if (params.get('peerhost')) {
    o.host = params.get('peerhost');
    o.port = Number(params.get('peerport') ?? 443);
    o.path = params.get('peerpath') ?? '/';
    o.secure = params.get('peersecure') ? params.get('peersecure') === '1' : o.port === 443;
  }
  return o;
}

async function cargarPeer() {
  const mod = await import('peerjs');
  return mod.Peer ?? mod.default?.Peer ?? mod.default;
}

function envolverConexionPeer(conn) {
  const recibir = [];
  const cerrar = [];
  let cerrada = false;
  conn.on('data', (d) => { for (const cb of recibir) cb(d); });
  const fin = () => { if (cerrada) return; cerrada = true; for (const cb of cerrar) cb(); };
  conn.on('close', fin);
  conn.on('error', fin);
  conn.peerConnection?.addEventListener?.('iceconnectionstatechange', () => {
    const s = conn.peerConnection.iceConnectionState;
    if (s === 'failed' || s === 'closed') fin();
  });
  return {
    id: conn.peer,
    enviar: (obj) => { if (!cerrada && conn.open) conn.send(obj); },
    alRecibir: (cb) => recibir.push(cb),
    alCerrar: (cb) => cerrar.push(cb),
    cerrar: () => { try { conn.close(); } catch { /* ya cerrada */ } fin(); },
    get abierta() { return !cerrada && conn.open; },
  };
}

// ---------- PeerJS ----------

export async function crearServidorPeer(codigo, { alConexion, alError, alListo }) {
  const Peer = await cargarPeer();
  const peer = new Peer(PREFIJO_PEER + codigo, opcionesPeer());
  peer.on('open', (id) => alListo?.(id));
  peer.on('connection', (conn) => {
    conn.on('open', () => alConexion(envolverConexionPeer(conn)));
  });
  peer.on('error', (e) => alError?.(e));
  peer.on('disconnected', () => { try { peer.reconnect(); } catch { /* sin señalización */ } });
  return { tipo: 'peerjs', cerrar: () => peer.destroy() };
}

export async function conectarClientePeer(codigo, { alError } = {}) {
  const Peer = await cargarPeer();
  return new Promise((resolver, rechazar) => {
    const peer = new Peer(opcionesPeer());
    let hecho = false;
    const t = setTimeout(() => { if (!hecho) { hecho = true; peer.destroy(); rechazar(new Error('Tiempo de espera agotado al conectar con la sala')); } }, 15000);
    peer.on('open', () => {
      const conn = peer.connect(PREFIJO_PEER + codigo, { reliable: true });
      conn.on('open', () => {
        if (hecho) return;
        hecho = true;
        clearTimeout(t);
        const c = envolverConexionPeer(conn);
        c.alCerrar(() => setTimeout(() => peer.destroy(), 100));
        resolver(c);
      });
    });
    peer.on('error', (e) => {
      alError?.(e);
      if (hecho) return;
      hecho = true;
      clearTimeout(t);
      peer.destroy();
      const msg = e?.type === 'peer-unavailable' ? 'No existe ninguna sala con ese código (o el anfitrión no está conectado)' : `Error de conexión: ${e?.type ?? e?.message ?? e}`;
      rechazar(new Error(msg));
    });
  });
}

// ---------- Modo local (BroadcastChannel) ----------

const idAleatorio = () => Math.random().toString(36).slice(2, 10);

export function crearServidorLocal(codigo, { alConexion, alListo }) {
  const canal = new BroadcastChannel(`simlinpro-local-${codigo}`);
  const conexiones = new Map();
  canal.onmessage = (ev) => {
    const m = ev.data;
    if (!m || m.para !== 'anfitrion') return;
    if (m.tipo === 'conectar' && !conexiones.has(m.de)) {
      const recibir = [];
      const cerrar = [];
      let viva = true;
      const fin = () => { if (!viva) return; viva = false; conexiones.delete(m.de); for (const cb of cerrar) cb(); };
      const c = {
        id: m.de,
        enviar: (obj) => { if (viva) canal.postMessage({ de: 'anfitrion', para: m.de, tipo: 'datos', datos: obj }); },
        alRecibir: (cb) => recibir.push(cb),
        alCerrar: (cb) => cerrar.push(cb),
        cerrar: () => { canal.postMessage({ de: 'anfitrion', para: m.de, tipo: 'cerrar' }); fin(); },
        get abierta() { return viva; },
        _recibir: recibir, _fin: fin,
      };
      conexiones.set(m.de, c);
      canal.postMessage({ de: 'anfitrion', para: m.de, tipo: 'aceptar' });
      alConexion(c);
    } else if (m.tipo === 'datos') conexiones.get(m.de)?._recibir.forEach((cb) => cb(m.datos));
    else if (m.tipo === 'cerrar') conexiones.get(m.de)?._fin();
    else if (m.tipo === 'sondeo') canal.postMessage({ de: 'anfitrion', para: m.de, tipo: 'existe' });
  };
  setTimeout(() => alListo?.(`local-${codigo}`), 0);
  const alSalir = () => { for (const c of [...conexiones.values()]) c.cerrar(); };
  globalThis.addEventListener?.('pagehide', alSalir);
  return { tipo: 'local', cerrar: () => { alSalir(); canal.close(); } };
}

export function conectarClienteLocal(codigo) {
  return new Promise((resolver, rechazar) => {
    const canal = new BroadcastChannel(`simlinpro-local-${codigo}`);
    const yo = idAleatorio();
    const recibir = [];
    const cerrar = [];
    let viva = false;
    const fin = () => { if (!viva) return; viva = false; for (const cb of cerrar) cb(); canal.close(); };
    const t = setTimeout(() => { canal.close(); rechazar(new Error('No existe ninguna sala local con ese código en este navegador')); }, 3000);
    canal.onmessage = (ev) => {
      const m = ev.data;
      if (!m || m.para !== yo) return;
      if (m.tipo === 'aceptar' && !viva) {
        viva = true;
        clearTimeout(t);
        resolver({
          id: yo,
          enviar: (obj) => { if (viva) canal.postMessage({ de: yo, para: 'anfitrion', tipo: 'datos', datos: obj }); },
          alRecibir: (cb) => recibir.push(cb),
          alCerrar: (cb) => cerrar.push(cb),
          cerrar: () => { if (viva) canal.postMessage({ de: yo, para: 'anfitrion', tipo: 'cerrar' }); fin(); },
          get abierta() { return viva; },
        });
      } else if (m.tipo === 'datos') recibir.forEach((cb) => cb(m.datos));
      else if (m.tipo === 'cerrar') fin();
    };
    globalThis.addEventListener?.('pagehide', () => { if (viva) canal.postMessage({ de: yo, para: 'anfitrion', tipo: 'cerrar' }); });
    canal.postMessage({ de: yo, para: 'anfitrion', tipo: 'conectar' });
  });
}

/** Modo de red según la URL: ?red=local usa BroadcastChannel; si no, PeerJS. */
export function modoRed(params = new URLSearchParams(globalThis.location?.search ?? '')) {
  return params.get('red') === 'local' ? 'local' : 'peerjs';
}

export function crearServidor(codigo, manejadores, modo = modoRed()) {
  return modo === 'local' ? crearServidorLocal(codigo, manejadores) : crearServidorPeer(codigo, manejadores);
}

export function conectarCliente(codigo, opciones = {}, modo = modoRed()) {
  return modo === 'local' ? conectarClienteLocal(codigo) : conectarClientePeer(codigo, opciones);
}
