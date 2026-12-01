// Cliente (jugador): envía intenciones y recibe el estado del anfitrión.
import { RED } from '../config.js';
import { crearMensaje, validarMensajeAnfitrion } from './protocolo.js';
import { conectarCliente } from './transporte.js';

export class Cliente {
  /**
   * @param {object} o { codigo, bitacora, alMensaje(msg), alEstadoConexion(estado) }
   */
  constructor(o) {
    this.codigo = o.codigo;
    this.bitacora = o.bitacora;
    this.alMensaje = o.alMensaje ?? (() => {});
    this.alEstadoConexion = o.alEstadoConexion ?? (() => {});
    this.conn = null;
    this.latencias = [];
    this.latencia = null;
    this.estadoConexion = 'desconectado';
    this.cerradaPorAnfitrion = false;
  }

  async conectar(modo) {
    this._fijarEstado('conectando');
    try {
      this.conn = await conectarCliente(this.codigo, { alError: (e) => this.bitacora?.registrar('ERROR_RED', { tipo: e?.type ?? String(e) }) }, modo);
    } catch (e) {
      this._fijarEstado('error');
      throw e;
    }
    this._fijarEstado('conectado');
    this.conn.alRecibir((d) => this._recibir(d));
    this.conn.alCerrar(() => {
      clearInterval(this._ping);
      this.bitacora?.registrar('DESCONEXION', { porAnfitrion: this.cerradaPorAnfitrion });
      this._fijarEstado('cerrado');
      this.alMensaje({ tipo: this.cerradaPorAnfitrion ? 'SALA_CERRADA' : 'CONEXION_PERDIDA' });
    });
    this.ultimaVez = Date.now();
    this._ping = setInterval(() => {
      this.enviar('PING', { t: performance.now(), latencia: this.latencia });
      // Latido: si el anfitrión no responde en 4 intervalos, se considera perdida la conexión.
      if (Date.now() - this.ultimaVez > RED.intervaloPingMs * 4) {
        this.bitacora?.registrar('LATIDO_PERDIDO', {});
        this.conn.cerrar();
      }
    }, RED.intervaloPingMs);
    return this;
  }

  _fijarEstado(e) { this.estadoConexion = e; this.alEstadoConexion(e); }

  _recibir(d) {
    this.ultimaVez = Date.now();
    const v = validarMensajeAnfitrion(d);
    if (!v.ok) { this.bitacora?.registrar('MENSAJE_RECHAZADO', { error: v.error }); return; }
    const m = v.msg;
    if (m.tipo === 'PONG') {
      const l = performance.now() - m.t;
      this.latencias.push(l);
      if (this.latencias.length > 30) this.latencias.shift();
      this.latencia = Math.round(l);
      return this.alMensaje(m);
    }
    if (m.tipo === 'SALA_CERRADA' || m.tipo === 'EXPULSADO') this.cerradaPorAnfitrion = true;
    this.alMensaje(m);
  }

  latenciaMedia() {
    if (!this.latencias.length) return null;
    return Math.round(this.latencias.reduce((a, b) => a + b, 0) / this.latencias.length);
  }

  enviar(tipo, datos = {}) {
    if (!this.conn?.abierta) return false;
    this.conn.enviar(crearMensaje(tipo, datos));
    return true;
  }

  hola(alias, rolDeseado, sector) { return this.enviar('HOLA', { alias, rolDeseado, sector: sector ?? undefined }); }

  cambiarParametros(cambios) {
    this.bitacora?.registrar('CAMBIO_PARAMETRO', { cambios, origen: 'jugador' });
    return this.enviar('CAMBIAR_PARAMETROS', { cambios });
  }

  responderPropuesta(idPropuesta, acepta) {
    this.bitacora?.registrar('PROPUESTA', { id: idPropuesta, respuesta: acepta ? 'aceptada' : 'rechazada' });
    return this.enviar('RESPUESTA_PROPUESTA', { idPropuesta, acepta });
  }

  cerrar() {
    clearInterval(this._ping);
    this.enviar('ADIOS');
    setTimeout(() => this.conn?.cerrar(), 100);
  }
}
