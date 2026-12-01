// Anfitrión: servidor autoritativo. El estado del mundo solo existe aquí.
import { FASES, FRACCION_FASE, RED, MONTECARLO, PARAMETROS, VERSION_APP, PROVEEDORES } from '../config.js';
import { crearEstado, crearPlaza, esPlazaFijaDeBot, encolarCambios, actoresDeTipo, clonarParaSimulacion } from '../motor/estado.js';
import { ejecutarFase, responderPropuesta, registrarPropuesta } from '../motor/ronda.js';
import { crearMensaje, validarMensajeCliente, snapshotParaRol, resumenPublico } from './protocolo.js';
import { crearServidor } from './transporte.js';
import { entradaRonda, sincronizarPropuestas } from '../bitacora.js';

const EVENTOS_A_BITACORA = new Set(['AVERIA', 'ROTURA', 'CAMBIOS_APLICADOS', 'PROPUESTA_RESPUESTA', 'PROPUESTA_CADUCADA', 'CANCELACION', 'FIN_PARTIDA', 'RETRASO', 'FALTANTE_INSUMO', 'SIN_OFERTA']);

export class Anfitrion {
  /**
   * @param {object} o { codigo, config, mercado, bitacora, ejecutarMC(tarea, alProgresar) → Promise, alActualizar(), alEvento(ev), alChat(msg), alError(err) }
   */
  constructor(o) {
    this.codigo = o.codigo;
    this.bitacora = o.bitacora;
    this.ejecutarMC = o.ejecutarMC;
    this.alActualizar = o.alActualizar ?? (() => {});
    this.alEvento = o.alEvento ?? (() => {});
    this.alChat = o.alChat ?? (() => {});
    this.alError = o.alError ?? (() => {});
    this.estado = crearEstado({ semilla: o.config?.semilla, config: o.config, mercado: o.mercado });
    this.jugadores = new Map(); // idConexion → { conn, alias, actorId, latencia, listo }
    this.reservas = new Map(); // alias (minúsculas) → { actorId, hasta }
    this.pausada = false;
    this.iniciada = false;
    this.inicioFase = 0;
    this.restantePausa = 0;
    this.chat = [];
    this.mc = { enCurso: false, progreso: 0, ultimo: null, cola: [] };
    this.pendientesBot = new Set();
    this._timers = [];
  }

  /** Abre la sala. Se resuelve cuando el servidor de señalización confirma el código (o falla). */
  async abrir(modo) {
    let listo = false;
    await new Promise((resolver, rechazar) => {
      Promise.resolve(crearServidor(this.codigo, {
        alConexion: (c) => this._nuevaConexion(c),
        alError: (e) => {
          this.bitacora.registrar('ERROR_RED', { tipo: e?.type ?? String(e?.message ?? e) }, this.estado.ronda);
          if (!listo) rechazar(e); else this.alError(e);
        },
        alListo: () => { listo = true; resolver(); this.alActualizar(); },
      }, modo)).then((srv) => { this.servidor = srv; }, rechazar);
    });
    this._timers.push(setInterval(() => this._tick(), 200));
    this._timers.push(setInterval(() => this._difundirEstado(), RED.frecuenciaEstadoMs));
    return this;
  }

  cerrar() {
    for (const j of this.jugadores.values()) j.conn.enviar(crearMensaje('SALA_CERRADA', { motivo: 'El anfitrión cerró la sala' }));
    for (const t of this._timers) clearInterval(t);
    setTimeout(() => this.servidor?.cerrar(), 200);
  }

  // ---------- Conexiones ----------

  _nuevaConexion(conn) {
    const j = { conn, alias: null, actorId: null, latencia: null, listo: false, conectadoEn: Date.now(), ultimaVez: Date.now() };
    this.jugadores.set(conn.id, j);
    conn.alRecibir((datos) => this._mensaje(j, datos));
    conn.alCerrar(() => this._desconexion(j));
    conn.enviar(crearMensaje('ROLES', { roles: this.rolesDisponibles(), sala: this.codigo, version: VERSION_APP }));
  }

  _desconexion(j) {
    if (!this.jugadores.has(j.conn.id)) return;
    this.jugadores.delete(j.conn.id);
    if (j.actorId) {
      const a = this.estado.actores[j.actorId];
      if (a) a.conectado = false;
      this.pendientesBot.add(j.actorId);
      this.reservas.set(j.alias.toLowerCase(), { actorId: j.actorId, hasta: Date.now() + RED.graciaReconexionMs });
      this.bitacora.registrar('DESCONEXION', { alias: j.alias, actorId: j.actorId }, this.estado.ronda);
      this._sistema(`${j.alias} se ha desconectado; un bot cubrirá ${j.actorId} desde la siguiente fase.`);
    }
    this._difundirRoles();
    this.alActualizar();
  }

  expulsar(actorId) {
    for (const j of this.jugadores.values()) {
      if (j.actorId === actorId) {
        j.conn.enviar(crearMensaje('EXPULSADO', { motivo: 'El anfitrión te ha expulsado de la sala' }));
        this.reservas.delete(j.alias.toLowerCase());
        this.jugadores.delete(j.conn.id);
        const a = this.estado.actores[actorId];
        if (a) { a.controlador = 'bot'; a.alias = null; a.conectado = null; }
        this.bitacora.registrar('EXPULSION', { alias: j.alias, actorId }, this.estado.ronda);
        setTimeout(() => j.conn.cerrar(), 300);
      }
    }
    this._difundirRoles();
    this.alActualizar();
  }

  /** Roles y su ocupación (para el lobby de los clientes). */
  rolesDisponibles() {
    const lista = [];
    for (const a of Object.values(this.estado.actores)) {
      lista.push({
        id: a.id, tipo: a.tipo, sector: a.tipo === 'comprador' ? a.params.sector : a.sector, nombre: a.nombre,
        ocupado: a.controlador === 'jugador', alias: a.alias, soloBot: esPlazaFijaDeBot(a.id),
      });
    }
    const nD = actoresDeTipo(this.estado, 'distribuidor').length;
    const nC = actoresDeTipo(this.estado, 'comprador').length;
    return { actores: lista, plazasNuevas: { distribuidor: 4 - nD, comprador: 8 - nC } };
  }

  _difundirRoles() {
    const roles = this.rolesDisponibles();
    for (const j of this.jugadores.values()) j.conn.enviar(crearMensaje('ROLES', { roles, sala: this.codigo }));
  }

  _rechazo(j, error, datos = {}) {
    this.bitacora.registrar('MENSAJE_RECHAZADO', { alias: j.alias, actorId: j.actorId, error, ...datos }, this.estado.ronda);
    j.conn.enviar(crearMensaje('ERROR', { error, ...datos }));
  }

  _mensaje(j, bruto) {
    j.ultimaVez = Date.now();
    const v = validarMensajeCliente(bruto);
    if (!v.ok) { this._rechazo(j, v.error); return; }
    const m = v.msg;
    if (m.tipo === 'PING') { j.conn.enviar(crearMensaje('PONG', { t: m.t })); if (Number.isFinite(bruto.latencia)) j.latencia = bruto.latencia; return; }
    if (m.tipo === 'HOLA') { this._hola(j, m); return; }
    if (!j.actorId) { this._rechazo(j, 'primero debes unirte con HOLA'); return; }
    switch (m.tipo) {
      case 'CAMBIAR_PARAMETROS': {
        if (this.estado.fase === 'fin') { this._rechazo(j, 'la partida ha terminado'); return; }
        const r = encolarCambios(this.estado, j.actorId, m.cambios);
        if (Object.keys(r.aceptados).length) this.bitacora.registrar('CAMBIO_PARAMETRO', { actorId: j.actorId, cambios: r.aceptados, origen: 'jugador' }, this.estado.ronda);
        if (r.rechazados.length) this._rechazo(j, 'parámetros rechazados', { rechazados: r.rechazados });
        break;
      }
      case 'RESPUESTA_PROPUESTA': {
        const ev = responderPropuesta(this.estado, m.idPropuesta, m.acepta, { actorId: j.actorId });
        if (!ev.length) { this._rechazo(j, 'propuesta inexistente, caducada o de otro actor', { idPropuesta: m.idPropuesta }); return; }
        this._emitir(ev);
        break;
      }
      case 'LISTO':
        j.listo = true;
        break;
      case 'CHAT': {
        const msg = { de: j.alias, actorId: j.actorId, texto: m.texto, ts: Date.now() };
        this.chat.push(msg);
        this.alChat(msg);
        break;
      }
      case 'ADIOS':
        j.conn.cerrar();
        break;
      default:
    }
    this.alActualizar();
  }

  _hola(j, m) {
    if (j.actorId) { this._rechazo(j, 'ya tienes un rol asignado'); return; }
    const alias = m.alias;
    const clave = alias.toLowerCase();
    const enUso = [...this.jugadores.values()].some((x) => x !== j && x.alias?.toLowerCase() === clave);
    if (enUso) { this._rechazo(j, 'ese alias ya está en uso en la sala', { codigo: 'ALIAS_EN_USO' }); return; }
    let actor = null;
    // Reconexión: mismo alias en menos de 2 minutos → recupera su rol.
    const reserva = this.reservas.get(clave);
    if (reserva && reserva.hasta > Date.now()) {
      actor = this.estado.actores[reserva.actorId];
      this.reservas.delete(clave);
      this.pendientesBot.delete(actor.id);
    } else {
      actor = this._asignarRol(m.rolDeseado, m.sector);
    }
    if (!actor) {
      this._rechazo(j, 'el rol pedido no está libre', { codigo: 'ROL_OCUPADO', roles: this.rolesDisponibles() });
      return;
    }
    actor.controlador = 'jugador';
    actor.alias = alias;
    actor.conectado = true;
    j.alias = alias;
    j.actorId = actor.id;
    this.bitacora.registrar('CONEXION', { alias, actorId: actor.id, recuperado: Boolean(reserva) }, this.estado.ronda);
    j.conn.enviar(crearMensaje('BIENVENIDA', {
      idJugador: j.conn.id, rol: actor.id, tipoActor: actor.tipo, sector: actor.sector,
      sala: this.codigo, semilla: this.estado.semilla, config: this.estado.config,
      estadoInicial: snapshotParaRol(this.estado, actor.id), parametros: PARAMETROS[actor.tipo],
      proveedores: PROVEEDORES, chat: this.chat.filter((c) => c.para === undefined || c.para === actor.id).slice(-20),
    }));
    this._sistema(`${alias} se ha unido como ${actor.nombre}.`);
    this._difundirRoles();
    this.alActualizar();
  }

  _asignarRol(rolDeseado, sector) {
    const e = this.estado;
    const libre = (a) => a && a.controlador === 'bot' && !esPlazaFijaDeBot(a.id) && !this._reservado(a.id);
    if (rolDeseado.startsWith('productor-')) {
      const a = e.actores[rolDeseado];
      return libre(a) ? a : null;
    }
    if (/^(distribuidor|comprador)-\d$/.test(rolDeseado)) {
      const a = e.actores[rolDeseado];
      return libre(a) ? a : null;
    }
    if (rolDeseado === 'distribuidor') {
      return actoresDeTipo(e, 'distribuidor').find(libre) ?? crearPlaza(e, 'distribuidor');
    }
    if (rolDeseado === 'comprador') {
      const existente = actoresDeTipo(e, 'comprador').find((a) => libre(a) && (!sector || a.params.sector === sector));
      if (existente) return existente;
      return crearPlaza(e, 'comprador', sector);
    }
    return null;
  }

  _reservado(actorId) {
    for (const r of this.reservas.values()) if (r.actorId === actorId && r.hasta > Date.now()) return true;
    return false;
  }

  // ---------- Partida ----------

  configurar(cambios) {
    const c = this.estado.config;
    const def = PARAMETROS.anfitrion;
    for (const [k, v] of Object.entries(cambios)) {
      if (!def[k]) continue;
      if (this.iniciada && ['rondas', 'semilla', 'duracionRonda'].includes(k) && k !== 'duracionRonda') continue;
      if (def[k].tipo === 'bool') c[k] = Boolean(v);
      else {
        const n = Number(v);
        if (Number.isFinite(n)) c[k] = Math.min(def[k].max, Math.max(def[k].min, def[k].tipo === 'entero' ? Math.round(n) : n));
      }
    }
    if (!this.iniciada && 'semilla' in cambios) {
      // Reinicia el mundo con la nueva semilla conservando las plazas ocupadas.
      const ocupados = Object.values(this.estado.actores).filter((a) => a.controlador === 'jugador');
      const mercado = this.estado.mercado;
      this.estado = crearEstado({ semilla: c.semilla, config: { ...c }, mercado });
      for (const o of ocupados) {
        let a = this.estado.actores[o.id];
        if (!a) a = crearPlaza(this.estado, o.tipo, o.params?.sector);
        if (a) { a.controlador = 'jugador'; a.alias = o.alias; a.conectado = true; }
      }
    }
    this.bitacora.fijar({ semilla: this.estado.semilla, config: { ...this.estado.config } });
    this.bitacora.registrar('CONFIGURACION', { ...this.estado.config }, this.estado.ronda);
    this.alActualizar();
  }

  iniciar() {
    if (this.iniciada) return;
    this.iniciada = true;
    this.bitacora.fijar({ semilla: this.estado.semilla, config: { ...this.estado.config }, inicio: new Date().toISOString() });
    this.bitacora.registrar('INICIO_PARTIDA', { jugadores: [...this.jugadores.values()].map((j) => ({ alias: j.alias, actorId: j.actorId })) }, 0);
    this._empezarFase('decision');
  }

  pausar(p = !this.pausada) {
    if (!this.iniciada || this.estado.fase === 'fin') return;
    if (p && !this.pausada) {
      this.restantePausa = this.tiempoRestanteFase();
      this.pausada = true;
    } else if (!p && this.pausada) {
      this.pausada = false;
      this.inicioFase = Date.now() - (this.duracionFase(this.estado.fase) - this.restantePausa);
    }
    this.bitacora.registrar(this.pausada ? 'PAUSA' : 'REANUDAR', {}, this.estado.ronda);
    this._sistema(this.pausada ? 'Partida en pausa.' : 'Partida reanudada.');
    this.alActualizar();
  }

  duracionFase(fase) { return Math.round(this.estado.config.duracionRonda * 1000 * (FRACCION_FASE[fase] ?? 0.1)); }

  tiempoRestanteFase() {
    if (!this.iniciada || this.estado.fase === 'fin') return 0;
    if (this.pausada) return this.restantePausa;
    return Math.max(0, this.duracionFase(this.estado.fase) - (Date.now() - this.inicioFase));
  }

  /** Segundos que quedan de ronda (para el temporizador). */
  tiempoRestanteRonda() {
    const f = this.estado.fase;
    const i = FASES.indexOf(f);
    if (i < 0) return 0;
    let t = this.tiempoRestanteFase();
    for (let k = i + 1; k < FASES.length; k++) t += this.duracionFase(FASES[k]);
    return t;
  }

  /** Latido: WebRTC no siempre avisa del cierre remoto; sin PING en 3 intervalos se da por desconectado. */
  _comprobarLatidos() {
    const limite = Date.now() - RED.intervaloPingMs * 3.5;
    for (const j of [...this.jugadores.values()]) {
      if (j.ultimaVez < limite) {
        this.bitacora.registrar('LATIDO_PERDIDO', { alias: j.alias, actorId: j.actorId }, this.estado.ronda);
        this._desconexion(j);
        try { j.conn.cerrar(); } catch { /* ya cerrada */ }
      }
    }
  }

  _tick() {
    this._comprobarLatidos();
    if (!this.iniciada || this.pausada || this.estado.fase === 'fin') return;
    const f = this.estado.fase;
    let terminar = this.tiempoRestanteFase() <= 0;
    // Si todos los humanos están listos, la fase de decisión termina antes.
    if (f === 'decision' && !terminar) {
      const humanos = [...this.jugadores.values()].filter((j) => j.actorId);
      if (humanos.length && humanos.every((j) => j.listo) && Date.now() - this.inicioFase > 3000) terminar = true;
    }
    if (!terminar) return;
    if (f === 'cierre' && this.mc.enCurso && Date.now() - this.inicioFase < this.duracionFase('cierre') + 20000) return; // espera breve al Monte Carlo
    const sig = f === 'cierre' ? 'decision' : FASES[FASES.indexOf(f) + 1];
    this._empezarFase(sig);
  }

  _empezarFase(fase) {
    // Roles de jugadores desconectados pasan a bots al empezar la fase.
    for (const id of this.pendientesBot) {
      const a = this.estado.actores[id];
      if (a && a.conectado === false) { a.controlador = 'bot'; this.bitacora.registrar('BOT_CUBRE_ROL', { actorId: id, alias: a.alias }, this.estado.ronda); }
    }
    this.pendientesBot.clear();
    if (fase === 'decision') for (const j of this.jugadores.values()) j.listo = false;
    const eventos = ejecutarFase(this.estado, fase);
    this.inicioFase = Date.now();
    this._emitir(eventos);
    if (this.estado.fase === 'cierre') this._alCerrarRonda();
    if (this.estado.fase === 'fin') this._finPartida();
    this.alActualizar();
  }

  _emitir(eventos) {
    const duracion = this.duracionFase(this.estado.fase);
    for (const ev of eventos) {
      ev.datos = { ...ev.datos, duracionFase: duracion };
      this.alEvento(ev);
      if (EVENTOS_A_BITACORA.has(ev.tipo)) this.bitacora.registrar(ev.tipo === 'CAMBIOS_APLICADOS' ? 'CAMBIO_PARAMETRO' : ev.tipo, ev.datos, this.estado.ronda);
    }
    const msg = crearMensaje('EVENTO', { ronda: this.estado.ronda, eventos });
    for (const j of this.jugadores.values()) if (j.actorId) j.conn.enviar(msg);
  }

  _difundirEstado() {
    if (!this.jugadores.size) return;
    const comun = {
      tiempoRestante: this.tiempoRestanteRonda(), tiempoFase: this.tiempoRestanteFase(), pausada: this.pausada,
      iniciada: this.iniciada, duracionFase: this.duracionFase(this.estado.fase),
    };
    for (const j of this.jugadores.values()) {
      if (!j.actorId) continue;
      j.conn.enviar(crearMensaje('ESTADO', { ronda: this.estado.ronda, fase: this.estado.fase, ...comun, snapshot: snapshotParaRol(this.estado, j.actorId) }));
    }
  }

  _enviarA(actorId, msg) {
    for (const j of this.jugadores.values()) if (j.actorId === actorId) j.conn.enviar(msg);
  }

  enviarChat(texto, para = null) {
    const t = String(texto ?? '').trim().slice(0, 300);
    if (!t) return;
    const msg = { de: 'Anfitrión', texto: t, ts: Date.now(), para: para ?? undefined };
    this.chat.push(msg);
    const m = crearMensaje('CHAT', msg);
    for (const j of this.jugadores.values()) if (!para || j.actorId === para) j.conn.enviar(m);
    this.alChat(msg);
  }

  _sistema(texto) {
    const msg = { de: 'Sistema', texto, ts: Date.now() };
    this.chat.push(msg);
    this.alChat(msg);
    const m = crearMensaje('CHAT', msg);
    for (const j of this.jugadores.values()) if (j.actorId) j.conn.enviar(m);
  }

  // ---------- Monte Carlo y propuestas ----------

  _alCerrarRonda() {
    const n = this.estado.ronda;
    const fin = this.estado.fase === 'fin';
    const h = this.estado.historial.at(-1);
    this.bitacora.registrarRonda(entradaRonda(this.estado, n));
    const finRonda = crearMensaje('FIN_RONDA', { ronda: n, metricas: { global: h.global } });
    for (const j of this.jugadores.values()) {
      if (j.actorId) j.conn.enviar(crearMensaje('FIN_RONDA', { ronda: n, metricas: { global: h.global, propias: h.kpis[j.actorId] } }));
    }
    void finRonda;
    if (fin) return;
    // Objetivos: cada jugador humano (máx. 1 propuesta por ronda) + un bot por ronda, rotando.
    const humanos = [...new Set([...this.jugadores.values()].map((j) => j.actorId).filter(Boolean))];
    const bots = Object.values(this.estado.actores).filter((a) => a.controlador === 'bot').map((a) => a.id);
    const objetivos = humanos.slice();
    if (bots.length) objetivos.push(bots[(n - 1) % bots.length]);
    this.mc.cola = objetivos.map((actorId) => ({ actorId, ronda: n }));
    this._procesarColaMC();
  }

  async _procesarColaMC() {
    if (this.mc.enCurso) return;
    const tarea = this.mc.cola.shift();
    if (!tarea) return;
    this.mc.enCurso = true;
    this.mc.actual = tarea.actorId;
    this.mc.progreso = 0;
    this.alActualizar();
    try {
      const humano = this.estado.actores[tarea.actorId]?.controlador === 'jugador';
      const resultado = await this.ejecutarMC({
        tipo: 'generar', estado: clonarParaSimulacion(this.estado), actorId: tarea.actorId,
        opciones: { iteraciones: humano ? this.iteracionesMC() : Math.min(400, this.iteracionesMC()), horizonte: MONTECARLO.horizonte },
      }, (p) => { this.mc.progreso = p; this.alActualizar(); });
      this.mc.ultimo = { ...resultado, ronda: tarea.ronda };
      this.bitacora.registrar('MONTECARLO', { actorId: tarea.actorId, actual: resultado.actual?.margen, propone: Boolean(resultado.propuesta) }, tarea.ronda);
      const vigente = this.estado.ronda === tarea.ronda || (this.estado.ronda === tarea.ronda + 1 && this.estado.fase === 'decision');
      if (resultado.propuesta && vigente) this.enviarPropuesta(resultado.propuesta);
    } catch (e) {
      this.bitacora.error(`Monte Carlo: ${e?.message ?? e}`, e?.stack);
    } finally {
      this.mc.enCurso = false;
      this.mc.progreso = 1;
      this.alActualizar();
      if (this.mc.cola.length) this._procesarColaMC();
    }
  }

  iteracionesMC() { return Math.min(MONTECARLO.iteracionesMax, Math.max(MONTECARLO.iteracionesMin, this.mc.iteraciones ?? MONTECARLO.iteraciones)); }

  /** Registra y envía una propuesta (de Monte Carlo o manual). Máximo 1 por actor y ronda. */
  enviarPropuesta(propuesta) {
    const rondaDecision = this.estado.ronda + (this.estado.fase === 'decision' ? 0 : 1);
    const yaHay = this.estado.propuestas.some((p) => p.actorId === propuesta.actorId && p.rondaDecision === rondaDecision);
    if (yaHay) return null;
    const p = registrarPropuesta(this.estado, propuesta);
    this.bitacora.registrar('PROPUESTA', { id: p.id, actorId: p.actorId, cambios: p.cambios, riesgo: p.riesgo, texto: p.texto, origen: p.origen }, this.estado.ronda);
    this._enviarA(p.actorId, crearMensaje('PROPUESTA', {
      id: p.id, rol: p.actorId, cambios: p.cambios, impactoEsperado: p.impactoEsperado, riesgo: p.riesgo,
      texto: p.texto, histograma: p.histograma, rondaDecision: p.rondaDecision,
    }));
    this._emitir([{ tipo: 'PROPUESTA_ENVIADA', datos: { actorId: p.actorId, id: p.id } }]);
    this.alActualizar();
    return p;
  }

  /** Propuesta manual del anfitrión: simula el cambio y lo envía aunque no cumpla la regla. */
  async simularManual(actorId, param, valor) {
    const resultado = await this.ejecutarMC({
      tipo: 'generar', estado: clonarParaSimulacion(this.estado), actorId,
      opciones: { iteraciones: this.iteracionesMC(), candidatos: [{ [param]: valor }], forzar: true, origen: 'manual' },
    }, (p) => { this.mc.progreso = p; this.alActualizar(); });
    this.mc.ultimo = { ...resultado, ronda: this.estado.ronda, manual: true };
    this.alActualizar();
    return resultado;
  }

  _finPartida() {
    sincronizarPropuestas(this.bitacora, this.estado);
    const ranking = this.ranking();
    this.bitacora.registrar('FIN_PARTIDA', { ranking }, this.estado.ronda);
    const m = crearMensaje('FIN_PARTIDA', { ranking });
    for (const j of this.jugadores.values()) j.conn.enviar(m);
  }

  /** Ranking por margen acumulado y nivel de servicio medio. */
  ranking() {
    const h = this.estado.historial;
    return Object.values(this.estado.actores).map((a) => {
      const ks = h.map((x) => x.kpis[a.id]).filter(Boolean);
      const margen = ks.reduce((s, k) => s + (k.margen ?? 0), 0);
      const servicio = ks.length ? ks.reduce((s, k) => s + (k.servicio ?? 0), 0) / ks.length : 0;
      return { id: a.id, nombre: a.nombre, tipo: a.tipo, controlador: a.controlador, alias: a.alias, margen: Math.round(margen), servicio: Math.round(servicio * 10) / 10 };
    }).sort((x, y) => y.margen - x.margen);
  }

  bitacoraSala(comentario) {
    sincronizarPropuestas(this.bitacora, this.estado);
    const b = this.bitacora.aJSON({ comentario });
    b.jugadores = [...this.jugadores.values()].filter((j) => j.actorId).map((j) => ({ alias: j.alias, actorId: j.actorId, latenciaMs: j.latencia }));
    b.resumenFinal = this.estado.historial.length ? { ranking: this.ranking(), ronda: this.estado.ronda } : null;
    return b;
  }

  resumen() { return resumenPublico(this.estado); }
}
