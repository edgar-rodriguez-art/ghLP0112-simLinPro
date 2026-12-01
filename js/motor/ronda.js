// Fases de la ronda (= 1 día simulado). Lógica pura y determinista con la semilla.
import { FASES, SECTORES, DATOS_SECTOR, PRODUCCION, PARAMETROS, DIAS_POR_MES } from '../config.js';
import { Rng } from './prng.js';
import { actoresDeTipo, aplicarCambiosPendientes, encolarCambios, nuevoAcumulador, round2 } from './estado.js';
import { generarPedidosCompradores, ventaMayorista, entregas, factorRiesgo } from './mercado.js';
import { kpisActor, kpisGlobales, anadirLatigo } from './metricas.js';
import { decidirBots, actualizarProveedores, botRespondePropuesta } from './bots.js';

/** Ejecuta `fn(rng)` con el PRNG guardado en el estado y guarda su nuevo estado. */
function conRng(estado, fn) {
  const rng = Rng.desdeEstado(estado.rng);
  const r = fn(rng);
  estado.rng = rng.estado;
  return r;
}

export function siguienteFase(fase) {
  const i = FASES.indexOf(fase);
  return i < 0 || i === FASES.length - 1 ? null : FASES[i + 1];
}

/** Abre una ronda nueva: fase de decisión. */
export function iniciarRonda(estado, opciones = {}) {
  if (estado.fase === 'fin') return [];
  estado.ronda += 1;
  estado.fase = 'decision';
  for (const a of Object.values(estado.actores)) a.r = nuevoAcumulador();
  return conRng(estado, (rng) => {
    const eventos = [{ tipo: 'FASE', datos: { ronda: estado.ronda, fase: 'decision' } }];
    // Índices de precios de los insumos (paseo aleatorio con la tendencia y volatilidad de Eurostat).
    for (const s of SECTORES) {
      const m = estado.mercado.sectores[s];
      const deriva = (m.tendenciaPrecio ?? 0) / (12 * DIAS_POR_MES);
      const vol = (m.volatilidadPrecio ?? 0.01) / Math.sqrt(DIAS_POR_MES);
      const ind = estado.indices[s];
      ind.precio = Math.round(Math.min(2, Math.max(0.5, ind.precio * Math.exp(deriva + rng.normal(0, vol)))) * 1000) / 1000;
    }
    actualizarProveedores(estado);
    const decisiones = decidirBots(estado, rng, opciones.excluir);
    eventos.push({ tipo: 'DECISIONES_BOTS', datos: { n: decisiones.length } });
    // Los bots responden a las propuestas que tengan pendientes.
    for (const p of estado.propuestas) {
      if (p.estado !== 'pendiente') continue;
      const a = estado.actores[p.actorId];
      if (a?.controlador === 'bot') {
        const acepta = botRespondePropuesta(p, rng);
        eventos.push(...responderPropuesta(estado, p.id, acepta, { porBot: true }));
      }
    }
    return eventos;
  });
}

/** Registra la respuesta a una propuesta y, si se acepta, encola sus cambios. */
export function responderPropuesta(estado, idPropuesta, acepta, { actorId, porBot = false } = {}) {
  const p = estado.propuestas.find((x) => x.id === idPropuesta);
  if (!p || p.estado !== 'pendiente') return [];
  if (actorId && actorId !== p.actorId) return [];
  p.estado = acepta ? 'aceptada' : 'rechazada';
  p.respondida = { ronda: estado.ronda, porBot };
  if (acepta) {
    encolarCambios(estado, p.actorId, p.cambios);
    const a = estado.actores[p.actorId];
    // Un bot mantiene lo aceptado durante el horizonte simulado (así se puede comparar previsto y real).
    if (a && a.controlador === 'bot') {
      a.bloqueos = a.bloqueos ?? {};
      for (const k of Object.keys(p.cambios)) a.bloqueos[k] = estado.ronda + (p.horizonte ?? 5) - 1;
      // El margen aceptado pasa a ser el objetivo propio del distribuidor bot.
      if (a.tipo === 'distribuidor' && 'margen' in p.cambios && a.bot) a.bot.margen = p.cambios.margen;
    }
  }
  return [{ tipo: 'PROPUESTA_RESPUESTA', datos: { id: p.id, actorId: p.actorId, acepta, porBot } }];
}

/** Añade una propuesta (generada por Monte Carlo o redactada por el anfitrión). */
export function registrarPropuesta(estado, propuesta) {
  const p = {
    estado: 'pendiente', rondaDecision: estado.ronda + (estado.fase === 'decision' ? 0 : 1),
    ...propuesta, id: propuesta.id ?? `prop-${++estado.seq}`, creada: estado.ronda,
  };
  estado.propuestas.push(p);
  return p;
}

function faseCompras(estado, rng) {
  const eventos = [];
  // Caducan las propuestas no respondidas al acabar la fase de decisión.
  for (const p of estado.propuestas) {
    if (p.estado === 'pendiente' && p.rondaDecision <= estado.ronda) {
      p.estado = 'caducada';
      eventos.push({ tipo: 'PROPUESTA_CADUCADA', datos: { id: p.id, actorId: p.actorId } });
    }
  }
  // Llegadas de insumos (pueden retrasarse según la fiabilidad del proveedor).
  const pendientes = [];
  for (const pe of estado.pedidosInsumo) {
    if (pe.llegada > estado.ronda) { pendientes.push(pe); continue; }
    const prov = estado.proveedores[pe.proveedor];
    const pRetraso = (1 - prov.fiabilidad) * factorRiesgo(estado, prov.sector);
    if (!pe.retrasado && rng.bernoulli(pRetraso)) {
      pe.retrasado = true;
      pe.llegada += 1;
      pendientes.push(pe);
      eventos.push({ tipo: 'RETRASO', datos: { actorId: pe.proveedor, hacia: pe.productor, sector: prov.sector, cantidad: pe.cantidad } });
      continue;
    }
    const p = estado.actores[pe.productor];
    // Coste medio ponderado del insumo en almacén (el coste se imputa al consumirlo).
    const unit = pe.coste / Math.max(1, pe.cantidad);
    p.costeMedioInsumo = round2(((p.costeMedioInsumo ?? unit) * p.stockInsumo + unit * pe.cantidad) / Math.max(1, p.stockInsumo + pe.cantidad));
    p.stockInsumo += pe.cantidad;
    estado.contabilidad[p.sector].insumoRecibido += pe.cantidad;
    eventos.push({ tipo: 'CAMION', datos: { ruta: 'insumo', sector: p.sector, desde: pe.proveedor, hasta: p.id, cantidad: pe.cantidad } });
  }
  estado.pedidosInsumo = pendientes;
  // Nuevos pedidos: punto de pedido sobre la posición de inventario.
  for (const p of actoresDeTipo(estado, 'productor')) {
    const enCamino = estado.pedidosInsumo.filter((x) => x.productor === p.id).reduce((a, x) => a + x.cantidad, 0);
    if (p.stockInsumo + enCamino <= p.params.puntoPedido) {
      const prov = estado.proveedores[p.params.proveedor];
      const q = p.params.cantidadPedido;
      const coste = round2(q * prov.precio);
      estado.pedidosInsumo.push({ id: `pi-${++estado.seq}`, productor: p.id, proveedor: prov.id, cantidad: q, llegada: estado.ronda + prov.plazo, coste });
      p.r.insumoPedido += q;
      eventos.push({ tipo: 'PEDIDO_INSUMO', datos: { actorId: p.id, proveedor: prov.id, sector: p.sector, cantidad: q, llegada: estado.ronda + prov.plazo } });
    }
  }
  return eventos;
}

function faseProduccion(estado, rng) {
  const eventos = [];
  const aplicados = aplicarCambiosPendientes(estado);
  if (aplicados.length) eventos.push({ tipo: 'CAMBIOS_APLICADOS', datos: { actores: aplicados.map((x) => x.actorId), detalle: aplicados } });
  for (const p of actoresDeTipo(estado, 'productor')) {
    const d = DATOS_SECTOR[p.sector];
    const par = p.params;
    let disponibilidad = 1;
    const eraAveria = p.averiado;
    p.averiado = false;
    if (estado.config.averias) {
      const mantMax = PARAMETROS.productor.mantenimiento.max;
      const prob = PRODUCCION.probAveriaBase * factorRiesgo(estado, p.sector) * (1 - PRODUCCION.reduccionAveriaMax * (par.mantenimiento / mantMax));
      if (rng.bernoulli(prob)) {
        p.averiado = true;
        disponibilidad = rng.uniforme(...PRODUCCION.disponibilidadAveria);
      }
    }
    if (p.averiado || eraAveria) eventos.push({ tipo: 'AVERIA', datos: { actorId: p.id, sector: p.sector, activa: p.averiado } });
    const rendimiento = rng.triangular(0.88, PRODUCCION.rendimientoMedio, 1.0);
    const teorica = par.capacidad * par.turnos;
    const posible = Math.floor(teorica * disponibilidad * rendimiento);
    const limitado = Math.min(posible, p.stockInsumo);
    const lotes = Math.floor(limitado / par.tamanoLote);
    const producido = lotes * par.tamanoLote;
    const tasa = PRODUCCION.tasaDefectosBase * (1 - PRODUCCION.eficaciaControl * par.controlCalidad / 100);
    const defectos = Math.min(producido, Math.max(0, Math.round(producido * tasa + rng.normal(0, Math.sqrt(producido * tasa * (1 - tasa) + 1e-9)))));
    const buenos = producido - defectos;
    p.stockInsumo -= producido;
    p.stockProducto += buenos;
    const cont = estado.contabilidad[p.sector];
    cont.insumoConsumido += producido;
    cont.producido += producido;
    cont.descartado += defectos;
    const costeQC = PRODUCCION.costeControlPorPunto * par.controlCalidad * d.costeInsumo;
    const costeInsumo = producido * (p.costeMedioInsumo ?? d.costeInsumo);
    p.r.costes += costeInsumo + par.turnos * d.costeTurno + producido * (d.costeVariable + costeQC) + lotes * d.costeLote + par.mantenimiento;
    Object.assign(p.r, {
      producido, buenos, defectos, insumoConsumido: producido, capacidadTeorica: teorica, disponibilidad,
    });
    if (posible > p.stockInsumo) {
      p.r.faltanteInsumo = true;
      eventos.push({ tipo: 'FALTANTE_INSUMO', datos: { actorId: p.id, sector: p.sector, faltante: posible - limitado } });
    }
    eventos.push({ tipo: 'PRODUCCION', datos: { actorId: p.id, sector: p.sector, cantidad: producido, defectos, lotes, throughput: teorica > 0 ? round2(producido / teorica) : 0 } });
  }
  return eventos;
}

function faseVenta(estado, rng) {
  return [...generarPedidosCompradores(estado, rng), ...ventaMayorista(estado, rng)];
}

function faseCierre(estado) {
  // Costes de almacenamiento.
  for (const p of actoresDeTipo(estado, 'productor')) {
    const c = DATOS_SECTOR[p.sector].costeAlmacen;
    p.r.costes += p.stockProducto * c + p.stockInsumo * c * 0.5;
  }
  for (const d of actoresDeTipo(estado, 'distribuidor')) {
    for (const s of SECTORES) d.r.costes += d.stock[s] * DATOS_SECTOR[s].costeAlmacen;
  }
  // Satisfacción de los compradores: servicio, precio y calidad del producto.
  for (const c of actoresDeTipo(estado, 'comprador')) {
    const demanda = c.r.pedido + c.r.sinOferta;
    if (demanda === 0) continue;
    const servicio = c.r.recibidoATiempo / demanda;
    const tarde = (c.r.recibido - c.r.recibidoATiempo) / demanda;
    const precioMedio = c.r.recibido > 0 ? c.r.gasto / c.r.recibido : c.params.precioMax;
    const factorPrecio = Math.max(0, 1 - precioMedio / c.params.precioMax) * 2;
    const prod = estado.actores[`productor-${c.params.sector}`];
    const calidad = prod.r.producido > 0 ? prod.r.buenos / prod.r.producido : 0.9;
    const puntos = 100 * Math.min(1, 0.6 * servicio + 0.25 * tarde + 0.2 * Math.min(1, factorPrecio) + 0.2 * (calidad - 0.8) / 0.2);
    c.satisfaccion = round2(0.7 * c.satisfaccion + 0.3 * Math.max(0, puntos));
  }
  const kpis = {};
  for (const a of Object.values(estado.actores)) {
    kpis[a.id] = kpisActor(a);
    if (a.tipo !== 'comprador') a.caja = round2(a.caja + kpis[a.id].margen);
  }
  const global = anadirLatigo(estado, kpisGlobales(estado, kpis));
  const parametros = Object.fromEntries(Object.values(estado.actores).map((a) => [a.id, { ...a.params }]));
  estado.historial.push({ ronda: estado.ronda, kpis, global, parametros });
  const eventos = [{ tipo: 'FIN_RONDA', datos: { ronda: estado.ronda, global } }];
  if (estado.ronda >= estado.config.rondas) {
    estado.fase = 'fin';
    eventos.push({ tipo: 'FIN_PARTIDA', datos: { ronda: estado.ronda } });
  }
  return eventos;
}

/** Ejecuta la acción de una fase (se llama al empezar la fase). */
export function ejecutarFase(estado, fase, opciones = {}) {
  if (fase === 'decision') return iniciarRonda(estado, opciones);
  estado.fase = fase;
  const eventos = [{ tipo: 'FASE', datos: { ronda: estado.ronda, fase } }];
  const r = conRng(estado, (rng) => {
    switch (fase) {
      case 'compras': return faseCompras(estado, rng);
      case 'produccion': return faseProduccion(estado, rng);
      case 'venta': return faseVenta(estado, rng);
      case 'entrega': return entregas(estado, rng);
      case 'cierre': return faseCierre(estado, rng);
      default: return [];
    }
  });
  return eventos.concat(r);
}

/** Simula una ronda completa (todas las fases). Útil para Node, Monte Carlo y pruebas. */
export function simularRonda(estado, opciones = {}) {
  const eventos = [];
  for (const f of FASES) {
    if (estado.fase === 'fin') break;
    eventos.push(...ejecutarFase(estado, f, opciones));
    if (f === 'decision' && opciones.alDecidir) opciones.alDecidir(estado);
  }
  return eventos;
}

/** Comprueba la conservación de unidades por sector. Devuelve los descuadres (vacío si todo cuadra). */
export function comprobarConservacion(estado) {
  const errores = [];
  for (const s of SECTORES) {
    const c = estado.contabilidad[s];
    const prod = estado.actores[`productor-${s}`];
    const insumoEsperado = c.inicialInsumo + c.insumoRecibido - c.insumoConsumido;
    if (insumoEsperado !== prod.stockInsumo) errores.push(`${s}: insumo ${prod.stockInsumo} ≠ ${insumoEsperado}`);
    const enDistribuidores = actoresDeTipo(estado, 'distribuidor').reduce((a, d) => a + d.stock[s], 0);
    const enRuta = estado.enRuta.filter((e) => e.sector === s).reduce((a, e) => a + e.cantidad, 0);
    const izquierda = c.inicialProducto + c.producido;
    const derecha = c.descartado + prod.stockProducto + enDistribuidores + enRuta + c.entregado;
    if (izquierda !== derecha) errores.push(`${s}: producto ${izquierda} ≠ ${derecha}`);
    if (prod.stockInsumo < 0 || prod.stockProducto < 0) errores.push(`${s}: stock negativo`);
  }
  return errores;
}
