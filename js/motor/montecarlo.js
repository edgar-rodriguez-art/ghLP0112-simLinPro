// Monte Carlo: simulación estocástica de escenarios y generación de propuestas. Lógica pura.
import { MONTECARLO, PARAMETROS, PROVEEDORES } from '../config.js';
import { clonarParaSimulacion, validarParametro, round2 } from './estado.js';
import { mezclarSemilla } from './prng.js';
import { simularRonda } from './ronda.js';
import { percentil, histograma, media } from './metricas.js';

function resumen(xs) {
  return { p5: round2(percentil(xs, 5)), p50: round2(percentil(xs, 50)), p95: round2(percentil(xs, 95)), media: round2(media(xs)) };
}

/**
 * Simula `iteraciones` futuros de `horizonte` rondas con unos cambios fijos en un actor.
 * Usa números aleatorios comunes (misma semilla por iteración) para comparar escenarios con menos ruido.
 */
export function evaluarEscenario(estadoBase, actorId, cambios = {}, opciones = {}) {
  const iteraciones = Math.max(1, Math.round(opciones.iteraciones ?? MONTECARLO.iteraciones));
  const horizonte = opciones.horizonte ?? MONTECARLO.horizonte;
  const semilla = opciones.semilla ?? estadoBase.semilla;
  const excluir = new Set([actorId]);
  const margenes = [];
  const servicios = [];
  const inventarios = [];
  let roturas = 0;
  const base = clonarParaSimulacion(estadoBase);
  if (base.fase === 'fin') base.fase = 'cierre';
  base.cambiosPendientes = {};
  for (let i = 0; i < iteraciones; i++) {
    const e = clonarParaSimulacion(base);
    e.rng = mezclarSemilla(semilla, i + 1);
    e.config.rondas = e.ronda + horizonte + 1;
    Object.assign(e.actores[actorId].params, cambios);
    if ('sector' in cambios) e.actores[actorId].sector = cambios.sector;
    let margen = 0;
    let servicio = 0;
    let inventario = 0;
    let rotura = 0;
    for (let h = 0; h < horizonte; h++) {
      simularRonda(e, { excluir });
      const k = e.historial.at(-1).kpis[actorId];
      margen += k.margen;
      servicio += k.servicio;
      inventario += k.inventario;
      if (k.rotura) rotura = 1;
    }
    margenes.push(margen);
    servicios.push(servicio / horizonte);
    inventarios.push(inventario / horizonte);
    roturas += rotura;
    if (opciones.alProgresar && (i % 50 === 49 || i === iteraciones - 1)) opciones.alProgresar((i + 1) / iteraciones);
  }
  return {
    cambios,
    margen: resumen(margenes), servicio: resumen(servicios), inventario: resumen(inventarios),
    probRotura: round2(roturas / iteraciones), muestras: { margen: margenes },
  };
}

/** Grupos de parámetros que se barren por tipo de actor (1–2 por ronda, rotando). */
const GRUPOS = {
  productor: ['puntoPedido', 'cantidadPedido', 'turnos', 'precioVenta', 'controlCalidad', 'mantenimiento', 'proveedor', 'capacidad'],
  distribuidor: ['stockSeguridad', 'margen', 'camiones', 'frecuencia'],
  comprador: ['precioMax', 'toleranciaRetraso', 'prioridad'],
};

/** Variantes locales de un parámetro: ±10 %, ±25 %, ±1 turno, cambio de proveedor… */
export function variantes(estado, actor, param) {
  const v = actor.params[param];
  const def = PARAMETROS[actor.tipo][param];
  const r = [];
  if (param === 'proveedor') {
    for (const p of PROVEEDORES) if (p.sector === actor.sector && p.id !== v) r.push(p.id);
  } else if (def.tipo === 'opcion') {
    for (const o of def.opciones) if (o !== v) r.push(o);
  } else if (param === 'turnos' || param === 'camiones' || param === 'frecuencia' || param === 'toleranciaRetraso') {
    r.push(v - 1, v + 1);
  } else if (param === 'controlCalidad' || param === 'margen') {
    r.push(v - (param === 'margen' ? 3 : 10), v + (param === 'margen' ? 3 : 10));
  } else if (param === 'precioVenta' || param === 'precioMax') {
    r.push(v * 0.9, v * 1.1);
  } else {
    const base = v === 0 ? 20 : v;
    r.push(v === 0 ? 0 : base * 0.75, base * 1.25);
  }
  const salida = [];
  for (const x of r) {
    const paso = def.paso ?? 1;
    const redondeado = typeof x === 'number' ? (paso >= 1 ? Math.round(x / paso) * paso : round2(x)) : x;
    const val = validarParametro(estado, actor, param, redondeado);
    if (val.ok && val.valor !== v && !salida.includes(val.valor)) salida.push(val.valor);
  }
  return salida;
}

export function candidatos(estado, actor, n = 2) {
  const grupos = GRUPOS[actor.tipo] ?? [];
  const lista = [];
  const paso = Math.max(1, Math.floor(grupos.length / Math.max(1, n)));
  for (let k = 0; k < Math.min(n, grupos.length); k++) {
    const param = grupos[(estado.ronda + k * paso) % grupos.length];
    for (const v of variantes(estado, actor, param)) lista.push({ [param]: v });
  }
  return lista;
}

const escala = (x, minimo) => Math.max(Math.abs(x), minimo);

/** Aplica la regla de propuesta a un escenario candidato frente al actual. */
export function evaluarRegla(actual, cand, umbrales = MONTECARLO) {
  const s = Math.max(30, Math.abs(actual.margen.p50) * 0.1);
  const margenP50Pct = (100 * (cand.margen.p50 - actual.margen.p50)) / escala(actual.margen.p50, s);
  const servicioPp = cand.servicio.media - actual.servicio.media;
  const p5Pct = (100 * (cand.margen.p5 - actual.margen.p5)) / escala(actual.margen.p5, s);
  const mejora = margenP50Pct >= umbrales.umbralMargenP50 * 100 || servicioPp >= umbrales.umbralServicioPp;
  const sinEmpeorarP5 = p5Pct >= -umbrales.toleranciaP5 * 100;
  return {
    cumple: mejora && sinEmpeorarP5,
    margenP50Pct: round2(margenP50Pct), servicioPp: round2(servicioPp), p5Pct: round2(p5Pct),
    puntos: margenP50Pct / 5 + servicioPp / 3,
  };
}

function nombreValor(estado, param, v) {
  if (param === 'proveedor') return estado.proveedores[v]?.nombre ?? v;
  if (typeof v === 'boolean') return v ? 'sí' : 'no';
  const def = Object.values(PARAMETROS).find((g) => g[param])?.[param];
  const u = def?.unidad;
  if (u === '%') return `${v} %`;
  if (u === '€' || u === '€/ronda') return `${String(v).replace('.', ',')} €`;
  return String(v);
}

/** Texto claro de una propuesta. */
export function textoPropuesta(estado, actor, param, impacto) {
  const def = PARAMETROS[actor.tipo][param];
  const antes = actor.params[param];
  const despues = impacto.valorPropuesto;
  const etiqueta = def.etiqueta.charAt(0).toLowerCase() + def.etiqueta.slice(1);
  let verbo = 'cambias';
  if (typeof antes === 'number' && typeof despues === 'number') verbo = despues > antes ? 'subes' : 'bajas';
  const partes = [];
  const m = impacto.margenP50Pct;
  const etiquetaMargen = actor.tipo === 'comprador' ? 'el excedente mediano' : 'el margen mediano';
  if (Math.abs(m) >= 0.5) partes.push(`${etiquetaMargen} ${m > 0 ? 'sube' : 'baja'} un ${Math.abs(Math.round(m))} %`);
  if (Math.abs(impacto.servicioPp) >= 0.5) partes.push(`el nivel de servicio ${impacto.servicioPp > 0 ? 'mejora' : 'empeora'} ${Math.abs(Math.round(impacto.servicioPp))} pp`);
  const ra = Math.round(impacto.roturaAntes * 100);
  const rd = Math.round(impacto.roturaDespues * 100);
  if (ra !== rd) partes.push(`el riesgo de rotura ${rd < ra ? 'baja' : 'sube'} del ${ra} % al ${rd} %`);
  else partes.push(`el riesgo de rotura se mantiene en el ${ra} %`);
  const ultima = partes.pop();
  const cuerpo = partes.length ? `${partes.join(', ')} y ${ultima}` : ultima;
  return `Si ${verbo} ${param === 'proveedor' ? 'de proveedor' : `el ${etiqueta}`} de ${nombreValor(estado, param, antes)} a ${nombreValor(estado, param, despues)}, ${cuerpo}.`;
}

function riesgo(actual, cand) {
  const dRot = cand.probRotura - actual.probRotura;
  const dispersion = (cand.margen.p95 - cand.margen.p5) / escala(cand.margen.p50, 30);
  if (dRot > 0.1 || dispersion > 3) return 'alto';
  if (dRot > 0.02 || dispersion > 1.2) return 'medio';
  return 'bajo';
}

/**
 * Evalúa el escenario actual y los candidatos de un actor y devuelve la mejor propuesta (o null).
 * @returns {{propuesta: object|null, actual, escenarios: Array}}
 */
export function generarPropuesta(estado, actorId, opciones = {}) {
  const actor = estado.actores[actorId];
  if (!actor) return { propuesta: null, actual: null, escenarios: [] };
  const lista = opciones.candidatos ?? candidatos(estado, actor, opciones.nParametros ?? 2);
  const total = lista.length + 1;
  let hechos = 0;
  const progreso = (f) => opciones.alProgresar?.((hechos + f) / total);
  const actual = evaluarEscenario(estado, actorId, {}, { ...opciones, alProgresar: progreso });
  hechos++;
  const escenarios = [];
  for (const cambios of lista) {
    const r = evaluarEscenario(estado, actorId, cambios, { ...opciones, alProgresar: progreso });
    hechos++;
    r.regla = evaluarRegla(actual, r, opciones.umbrales);
    escenarios.push(r);
  }
  const validos = escenarios.filter((e) => e.regla.cumple).sort((a, b) => b.regla.puntos - a.regla.puntos);
  const mejor = validos[0];
  const resumenSin = (e) => ({ cambios: e.cambios, margen: e.margen, servicio: e.servicio, inventario: e.inventario, probRotura: e.probRotura, regla: e.regla });
  const resultado = { actorId, actual: resumenSin(actual), escenarios: escenarios.map(resumenSin), propuesta: null };
  const elegido = mejor ?? (opciones.forzar ? escenarios.sort((a, b) => b.regla.puntos - a.regla.puntos)[0] : null);
  if (!elegido) {
    resultado.histograma = construirHistograma(actual, escenarios[0] ?? actual);
    return resultado;
  }
  const [param, valor] = Object.entries(elegido.cambios)[0];
  const impacto = {
    parametro: param, valorActual: actor.params[param], valorPropuesto: valor,
    margenP50Antes: actual.margen.p50, margenP50Despues: elegido.margen.p50, margenP50Pct: elegido.regla.margenP50Pct,
    servicioAntes: actual.servicio.media, servicioDespues: elegido.servicio.media, servicioPp: elegido.regla.servicioPp,
    p5Antes: actual.margen.p5, p5Despues: elegido.margen.p5, p5Pct: elegido.regla.p5Pct,
    roturaAntes: actual.probRotura, roturaDespues: elegido.probRotura,
    inventarioAntes: actual.inventario.media, inventarioDespues: elegido.inventario.media,
  };
  resultado.histograma = construirHistograma(actual, elegido);
  resultado.propuesta = {
    actorId, rol: actorId, cambios: elegido.cambios, impactoEsperado: impacto,
    riesgo: riesgo(actual, elegido), texto: textoPropuesta(estado, actor, param, impacto),
    histograma: resultado.histograma, origen: opciones.origen ?? 'montecarlo',
    iteraciones: opciones.iteraciones ?? MONTECARLO.iteraciones, horizonte: opciones.horizonte ?? MONTECARLO.horizonte,
    cumpleRegla: Boolean(mejor),
  };
  return resultado;
}

export function construirHistograma(actual, propuesto, bins = MONTECARLO.bins) {
  const a = actual.muestras?.margen ?? [];
  const b = propuesto.muestras?.margen ?? [];
  const todos = a.concat(b);
  if (!todos.length) return { min: 0, max: 0, actual: [], propuesto: [] };
  const min = percentil(todos, 1);
  const max = percentil(todos, 99);
  return {
    min: round2(min), max: round2(max === min ? min + 1 : max),
    actual: histograma(a, bins, min, max === min ? min + 1 : max),
    propuesto: histograma(b, bins, min, max === min ? min + 1 : max),
    p: {
      actual: { p5: actual.margen.p5, p50: actual.margen.p50, p95: actual.margen.p95 },
      propuesto: { p5: propuesto.margen.p5, p50: propuesto.margen.p50, p95: propuesto.margen.p95 },
    },
  };
}
