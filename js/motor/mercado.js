// Mercado: pedidos de compradores, venta mayorista y entregas. Lógica pura.
import { SECTORES, DATOS_SECTOR, DISTRIBUCION } from '../config.js';
import { actoresDeTipo, idProductor, round2 } from './estado.js';

export const CLAVE_MANEJA = { pan: 'manejaPan', textil: 'manejaTextil', electronica: 'manejaElectronica' };

export function manejaSector(dist, sector) { return Boolean(dist.params[CLAVE_MANEJA[sector]]); }

/** Precio al que un distribuidor vende un producto. */
export function precioDistribuidor(dist, sector) {
  return round2(dist.costeMedio[sector] * (1 + dist.params.margen / 100));
}

/** Factor de riesgo (retrasos y averías) que escala con la volatilidad de la serie del sector. */
export function factorRiesgo(estado, sector) {
  const vol = estado.mercado.sectores?.[sector]?.volatilidad ?? 0.03;
  return Math.min(2, Math.max(0.5, vol / 0.03));
}

/** Fiabilidad histórica (OTIF medio de las últimas rondas) de un distribuidor, 0..1. */
export function fiabilidadDistribuidor(estado, distId) {
  const h = estado.historial.slice(-3).map((x) => x.kpis[distId]?.otif).filter((v) => Number.isFinite(v));
  if (!h.length) return 0.9;
  return h.reduce((a, b) => a + b, 0) / h.length / 100;
}

/** Elige distribuidor para un comprador según su preferencia y prioridad. */
export function elegirDistribuidor(estado, comprador, rng) {
  const sector = comprador.params.sector;
  const precioMax = comprador.params.precioMax;
  const ofertas = actoresDeTipo(estado, 'distribuidor')
    .filter((d) => manejaSector(d, sector))
    .map((d) => ({ d, precio: precioDistribuidor(d, sector) }))
    .filter((o) => o.precio <= precioMax);
  if (!ofertas.length) return null;
  const pref = comprador.params.distribuidorPreferido;
  const preferida = ofertas.find((o) => o.d.id === pref);
  if (preferida) return preferida;
  // Fidelidad: repite con el último distribuidor si le sirvió bien y su precio no es claramente peor.
  const anterior = ofertas.find((o) => o.d.id === comprador.ultimoDistribuidor);
  if (anterior) {
    const servicioPrevio = estado.historial.at(-1)?.kpis[comprador.id]?.servicio ?? 100;
    const masBarata = Math.min(...ofertas.map((o) => o.precio));
    const umbral = comprador.params.prioridad === 'precio' ? 1.05 : 1.1;
    if (servicioPrevio >= 70 && anterior.precio <= masBarata * umbral && !rng.bernoulli(0.05)) return anterior;
  }
  const prioridad = comprador.params.prioridad;
  let mejor = null;
  let mejorPuntos = -Infinity;
  for (const o of ofertas) {
    const fiab = fiabilidadDistribuidor(estado, o.d.id);
    const disponible = Math.min(1, o.d.stock[sector] / Math.max(1, comprador.params.cantidad));
    const baratura = 1 - o.precio / precioMax; // 0..1
    let puntos;
    if (prioridad === 'precio') puntos = baratura * 3 + fiab * 0.5;
    else if (prioridad === 'plazo') puntos = disponible * 2 + fiab * 1.5 + baratura * 0.3;
    else puntos = fiab * 3 + baratura * 0.5; // calidad del servicio
    puntos += rng.uniforme(0, 0.05); // desempate determinista
    if (puntos > mejorPuntos) { mejorPuntos = puntos; mejor = o; }
  }
  return mejor;
}

/** Fase de venta (1/2): los compradores lanzan sus pedidos a los distribuidores. */
export function generarPedidosCompradores(estado, rng) {
  const eventos = [];
  const demandaPorDist = {};
  for (const c of rng.barajar(actoresDeTipo(estado, 'comprador'))) {
    const cantidad = Math.max(0, Math.round(c.params.cantidad));
    if (cantidad === 0) continue;
    const oferta = elegirDistribuidor(estado, c, rng);
    if (!oferta) {
      c.r.sinOferta += cantidad;
      eventos.push({ tipo: 'SIN_OFERTA', datos: { actorId: c.id, sector: c.params.sector, cantidad } });
      continue;
    }
    c.ultimoDistribuidor = oferta.d.id;
    const pedido = {
      id: `pc-${++estado.seq}`,
      comprador: c.id, distribuidor: oferta.d.id, sector: c.params.sector,
      cantidad, pendiente: cantidad, precio: oferta.precio,
      ronda: estado.ronda, vence: estado.ronda + c.params.toleranciaRetraso,
      precioMax: c.params.precioMax,
    };
    estado.pedidosCompra.push(pedido);
    c.r.pedido += cantidad;
    oferta.d.r.demandado += cantidad;
    const k = `${oferta.d.id}|${pedido.sector}`;
    demandaPorDist[k] = (demandaPorDist[k] ?? 0) + cantidad;
  }
  for (const d of actoresDeTipo(estado, 'distribuidor')) {
    for (const s of SECTORES) {
      d.demandaHist[s].push(demandaPorDist[`${d.id}|${s}`] ?? 0);
      if (d.demandaHist[s].length > 6) d.demandaHist[s].shift();
    }
  }
  return eventos;
}

/** Necesidad de compra mayorista de un distribuidor para un sector. */
export function necesidadDistribuidor(estado, dist, sector) {
  if (!manejaSector(dist, sector)) return 0;
  // Pedidos en firme pendientes + stock de seguridad (el bot fija ese stock a partir de la media móvil de 3 rondas).
  const pendiente = estado.pedidosCompra
    .filter((p) => p.distribuidor === dist.id && p.sector === sector)
    .reduce((a, p) => a + p.pendiente, 0);
  const objetivo = pendiente + dist.params.stockSeguridad;
  return Math.max(0, Math.ceil(objetivo - dist.stock[sector]));
}

/** Fase de venta (2/2): emparejamiento distribuidor ↔ productor por stock (reparto proporcional). */
export function ventaMayorista(estado, rng) {
  const eventos = [];
  for (const s of SECTORES) {
    const prod = estado.actores[idProductor(s)];
    const solicitudes = actoresDeTipo(estado, 'distribuidor')
      .map((d) => ({ d, q: necesidadDistribuidor(estado, d, s) }))
      .filter((x) => x.q > 0);
    const total = solicitudes.reduce((a, x) => a + x.q, 0);
    prod.r.solicitado += total;
    if (total === 0) continue;
    const disponible = prod.stockProducto;
    let asignaciones;
    if (disponible >= total) {
      asignaciones = solicitudes.map((x) => ({ ...x, a: x.q }));
    } else {
      asignaciones = solicitudes.map((x) => ({ ...x, a: Math.floor((x.q * disponible) / total) }));
      let resto = disponible - asignaciones.reduce((a, x) => a + x.a, 0);
      for (const x of rng.barajar(asignaciones)) {
        if (resto <= 0) break;
        if (x.a < x.q) { x.a++; resto--; }
      }
      // Rotura significativa: falta más del 5 % de lo pedido (el faltante siempre queda en el fill rate).
      if (total - disponible > total * 0.05) {
        prod.r.rotura = true;
        eventos.push({ tipo: 'ROTURA', datos: { actorId: prod.id, sector: s, activa: true, faltante: total - disponible } });
      }
    }
    const precio = prod.params.precioVenta;
    for (const x of asignaciones) {
      if (x.a <= 0) continue;
      prod.stockProducto -= x.a;
      prod.r.vendido += x.a;
      prod.r.ingresos += x.a * precio;
      const d = x.d;
      const stockPrevio = d.stock[s];
      d.costeMedio[s] = round2((d.costeMedio[s] * stockPrevio + precio * x.a) / (stockPrevio + x.a));
      d.stock[s] += x.a;
      d.r.comprado += x.a;
      d.r.compras = (d.r.compras ?? 0) + x.a * precio; // pago al productor (el coste se imputa al vender)
      eventos.push({ tipo: 'CAMION', datos: { ruta: 'mayorista', sector: s, desde: prod.id, hasta: d.id, cantidad: x.a } });
    }
  }
  return eventos;
}

function registrarEntrega(estado, pedido, q, retrasoRondas) {
  const c = estado.actores[pedido.comprador];
  const d = estado.actores[pedido.distribuidor];
  const importe = q * pedido.precio;
  if (c) {
    c.r.recibido += q;
    c.r.gasto += importe;
    // Excedente del comprador: valoración del producto (fija por sector) menos el precio pagado.
    c.r.excedente += q * (DATOS_SECTOR[pedido.sector].precioReferencia * 1.5 - pedido.precio);
    if (retrasoRondas === 0) c.r.recibidoATiempo += q;
    c.r.sumaLeadTime = (c.r.sumaLeadTime ?? 0) + q * retrasoRondas;
    c.r.nLeadTime = (c.r.nLeadTime ?? 0) + q;
  }
  if (d) {
    d.r.ingresos += importe;
    d.r.entregado += q;
    if (retrasoRondas === 0) d.r.entregadoATiempo += q;
    else d.r.retrasado += q;
    d.r.sumaLeadTime += q * retrasoRondas;
    d.r.nLeadTime += q;
  }
  estado.contabilidad[pedido.sector].entregado += q;
}

/** Fase de entrega: llegadas retrasadas, reparto con camiones y cancelaciones. */
export function entregas(estado, rng) {
  const eventos = [];
  // 1) Cargas retrasadas que llegan hoy.
  const quedan = [];
  for (const e of estado.enRuta) {
    if (e.llegada <= estado.ronda) {
      const dist = estado.actores[e.distribuidor];
      if (dist) dist.r.costes += e.cantidad * (e.costeUnit ?? dist.costeMedio[e.sector]);
      registrarEntrega(estado, e, e.cantidad, estado.ronda - e.ronda);
      eventos.push({ tipo: 'CAMION', datos: { ruta: 'entrega', sector: e.sector, desde: e.distribuidor, hasta: e.comprador, cantidad: e.cantidad, retrasado: true } });
    } else quedan.push(e);
  }
  estado.enRuta = quedan;

  // 2) Reparto del día.
  for (const d of actoresDeTipo(estado, 'distribuidor')) {
    const frecuencia = Math.max(1, d.params.frecuencia);
    if (estado.ronda % frecuencia !== 0) continue;
    d.r.costes += d.params.camiones * DISTRIBUCION.costeCamion;
    let capacidad = d.params.camiones * d.params.capacidadCamion;
    const pedidos = estado.pedidosCompra
      .filter((p) => p.distribuidor === d.id && p.pendiente > 0)
      .sort((a, b) => a.ronda - b.ronda || (a.id < b.id ? -1 : 1));
    for (const p of pedidos) {
      if (capacidad <= 0) break;
      const q = Math.min(p.pendiente, d.stock[p.sector], capacidad);
      if (q <= 0) continue;
      d.stock[p.sector] -= q;
      const costeUnit = d.costeMedio[p.sector]; // coste de la mercancía vendida (se imputa al entregar)
      p.pendiente -= q;
      capacidad -= q;
      // Cada camión (carga de hasta capacidadCamion) puede retrasarse por separado.
      const pRetraso = DISTRIBUCION.probRetrasoCamion * factorRiesgo(estado, p.sector);
      let restante = q;
      let aTiempo = 0;
      let tarde = 0;
      while (restante > 0) {
        const carga = Math.min(restante, d.params.capacidadCamion);
        restante -= carga;
        if (rng.bernoulli(pRetraso)) tarde += carga;
        else aTiempo += carga;
      }
      if (tarde > 0) {
        estado.enRuta.push({ ...p, cantidad: tarde, llegada: estado.ronda + 1, costeUnit });
        eventos.push({ tipo: 'RETRASO', datos: { actorId: d.id, hacia: p.comprador, sector: p.sector, cantidad: tarde } });
      }
      if (aTiempo > 0) {
        d.r.costes += aTiempo * costeUnit;
        registrarEntrega(estado, p, aTiempo, estado.ronda - p.ronda);
        eventos.push({ tipo: 'CAMION', datos: { ruta: 'entrega', sector: p.sector, desde: d.id, hasta: p.comprador, cantidad: aTiempo } });
      }
    }
    for (const s of SECTORES) if (d.r.demandado > 0 && d.stock[s] === 0 && pedidos.some((p) => p.sector === s && p.pendiente > 0)) d.r.rotura = true;
  }

  // 3) Cancelaciones por superar la tolerancia de retraso.
  const vivos = [];
  for (const p of estado.pedidosCompra) {
    if (p.pendiente <= 0) continue;
    if (estado.ronda >= p.vence) {
      const d = estado.actores[p.distribuidor];
      const c = estado.actores[p.comprador];
      if (d) d.r.cancelado += p.pendiente;
      if (c) c.r.cancelado = (c.r.cancelado ?? 0) + p.pendiente;
      eventos.push({ tipo: 'CANCELACION', datos: { actorId: p.comprador, distribuidor: p.distribuidor, sector: p.sector, cantidad: p.pendiente } });
    } else vivos.push(p);
  }
  estado.pedidosCompra = vivos;
  return eventos;
}

export { DATOS_SECTOR };
