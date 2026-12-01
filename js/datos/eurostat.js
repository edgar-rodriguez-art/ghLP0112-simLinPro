// Datos de Eurostat (España): fetch + parseo genérico JSON-stat 2.0 + caché + respaldo.
// Las funciones de parseo y derivación son puras (se prueban en Node).
import { EUROSTAT, EUROSTAT_SERIES, SECTORES, DATOS_SECTOR } from '../config.js';
import { mercadoNeutro } from '../motor/estado.js';

const NACE_SECTOR = Object.fromEntries(SECTORES.map((s) => [DATOS_SECTOR[s].nace, s]));

/** AAAA-MM de hace `meses` meses. */
export function periodoDesde(meses, hoy = new Date()) {
  const d = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - meses, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function construirUrl(candidato, codigos, opciones = {}) {
  const p = new URLSearchParams({ format: 'JSON', lang: 'ES', geo: EUROSTAT.geo });
  for (const [k, v] of Object.entries(candidato.filtros ?? {})) p.append(k, v);
  if (candidato.dimNace) for (const c of codigos) p.append(candidato.dimNace, c);
  p.append('sinceTimePeriod', opciones.desde ?? periodoDesde(EUROSTAT.meses));
  return `${EUROSTAT.base}${candidato.dataset}?${p.toString()}`;
}

function indiceCategorias(dim) {
  const idx = dim?.category?.index;
  if (Array.isArray(idx)) return idx;
  if (idx && typeof idx === 'object') return Object.entries(idx).sort((a, b) => a[1] - b[1]).map(([k]) => k);
  return Object.keys(dim?.category?.label ?? {});
}

/**
 * Parseo genérico de JSON-stat 2.0: devuelve una lista de series, una por combinación
 * de categorías de las dimensiones distintas del tiempo.
 * @returns {{dimensiones: string[], series: Array<{claves: object, datos: Array<{periodo, valor}>}>, actualizado: string|null}}
 */
export function parsearJsonStat(json) {
  if (!json || !Array.isArray(json.id) || !Array.isArray(json.size) || !json.dimension) {
    throw new Error('Respuesta JSON-stat no válida');
  }
  const ids = json.id;
  const tamanos = json.size;
  const cats = ids.map((id) => indiceCategorias(json.dimension[id]));
  const iTiempo = ids.findIndex((id) => id === 'time' || json.role?.time?.includes(id));
  if (iTiempo < 0) throw new Error('JSON-stat sin dimensión temporal');
  const pasos = Array(ids.length).fill(1);
  for (let i = ids.length - 2; i >= 0; i--) pasos[i] = pasos[i + 1] * tamanos[i + 1];
  const valorEn = (pos) => {
    const v = Array.isArray(json.value) ? json.value[pos] : json.value?.[pos];
    return v === null || v === undefined ? null : Number(v);
  };
  const otras = ids.map((_, i) => i).filter((i) => i !== iTiempo);
  const combinaciones = otras.reduce((acc, i) => acc * tamanos[i], 1);
  const series = [];
  for (let c = 0; c < combinaciones; c++) {
    let resto = c;
    const posiciones = {};
    for (let k = otras.length - 1; k >= 0; k--) {
      const i = otras[k];
      posiciones[i] = resto % tamanos[i];
      resto = Math.floor(resto / tamanos[i]);
    }
    let base = 0;
    const claves = {};
    for (const i of otras) { base += posiciones[i] * pasos[i]; claves[ids[i]] = cats[i][posiciones[i]]; }
    const datos = [];
    for (let t = 0; t < tamanos[iTiempo]; t++) {
      const v = valorEn(base + t * pasos[iTiempo]);
      if (v !== null && Number.isFinite(v)) datos.push({ periodo: cats[iTiempo][t], valor: v });
    }
    if (datos.length) series.push({ claves, datos });
  }
  return { dimensiones: ids, series, actualizado: json.updated ?? null };
}

/** Serie por código NACE (o 'TOTAL' si la serie no tiene dimensión NACE). */
export function seriesPorCodigo(parseado, dimNace) {
  const r = {};
  for (const s of parseado.series) {
    const codigo = dimNace ? s.claves[dimNace] : 'TOTAL';
    if (codigo && !r[codigo]) r[codigo] = s.datos.map((d) => ({ periodo: normalizarPeriodo(d.periodo), valor: d.valor }));
  }
  return r;
}

export function normalizarPeriodo(p) {
  const m = /^(\d{4})-?M?(\d{2})$/.exec(String(p));
  return m ? `${m[1]}-${m[2]}` : String(p);
}

const mediaDe = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * Tendencia (variación interanual media), volatilidad (desviación típica de las variaciones
 * mensuales) y estacionalidad (índice mensual medio, media 1).
 */
export function derivarParametros(serie) {
  const datos = serie.filter((d) => Number.isFinite(d.valor) && d.valor > 0);
  if (datos.length < 13) return { tendencia: 0, volatilidad: 0.03, estacionalidad: Array(12).fill(1), ultimoPeriodo: datos.at(-1)?.periodo ?? null, n: datos.length };
  const v = datos.map((d) => d.valor);
  const interanual = [];
  for (let i = 12; i < v.length; i++) interanual.push(v[i] / v[i - 12] - 1);
  // Estacionalidad: valor / media móvil centrada de 12 meses, promediado por mes.
  const porMes = Array.from({ length: 12 }, () => []);
  for (let i = 6; i < v.length - 6; i++) {
    let suma = 0;
    for (let k = i - 6; k <= i + 6; k++) suma += (k === i - 6 || k === i + 6) ? v[k] / 2 : v[k];
    const mm = suma / 12;
    const mes = Number(datos[i].periodo.slice(5, 7)) - 1;
    if (mes >= 0 && mes < 12) porMes[mes].push(v[i] / mm);
  }
  let estacionalidad = porMes.map((xs) => (xs.length ? mediaDe(xs) : 1));
  const norm = mediaDe(estacionalidad) || 1;
  estacionalidad = estacionalidad.map((x) => Math.round((x / norm) * 1000) / 1000);
  // Volatilidad: desviación típica de las variaciones mensuales de la serie desestacionalizada.
  const des = v.map((x, i) => x / (estacionalidad[Number(datos[i].periodo.slice(5, 7)) - 1] || 1));
  const mensual = [];
  for (let i = 1; i < des.length; i++) mensual.push(des[i] / des[i - 1] - 1);
  const m = mediaDe(mensual);
  const volatilidad = Math.sqrt(mensual.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, mensual.length - 1));
  return {
    tendencia: Math.round(mediaDe(interanual) * 10000) / 10000,
    volatilidad: Math.round(volatilidad * 10000) / 10000,
    estacionalidad,
    ultimoPeriodo: datos.at(-1).periodo,
    n: datos.length,
  };
}

/** Construye los datos de mercado del motor a partir de las series por sector. */
export function construirMercado(series, fuente) {
  const m = mercadoNeutro();
  m.fuente = fuente;
  const ult = [];
  for (const s of SECTORES) {
    const nace = DATOS_SECTOR[s].nace;
    const prod = series.produccion?.[nace];
    const prec = series.precios?.[nace];
    if (prod?.length) {
      const d = derivarParametros(prod);
      Object.assign(m.sectores[s], { tendencia: d.tendencia, volatilidad: Math.max(0.005, d.volatilidad), estacionalidad: d.estacionalidad });
      if (d.ultimoPeriodo) ult.push(d.ultimoPeriodo);
    }
    if (prec?.length) {
      const d = derivarParametros(prec);
      Object.assign(m.sectores[s], { tendenciaPrecio: d.tendencia, volatilidadPrecio: Math.max(0.002, d.volatilidad) });
    }
  }
  const ipca = series.ipca?.TOTAL;
  if (ipca?.length) m.ipca = { tendencia: derivarParametros(ipca).tendencia };
  const ultimo = ult.sort().at(-1) ?? fuente.ultimoPeriodo ?? null;
  m.fuente = { ...fuente, ultimoPeriodo: fuente.ultimoPeriodo ?? ultimo };
  // La partida empieza el mes siguiente al último dato disponible.
  m.mesInicio = ultimo ? Number(ultimo.slice(5, 7)) % 12 : 0;
  m.series = series;
  return m;
}

// ---------- Carga (navegador) ----------

function leerCache(almacen) {
  try {
    const t = almacen?.getItem(EUROSTAT.claveCache);
    if (!t) return null;
    const c = JSON.parse(t);
    if (Date.now() - c.guardado > EUROSTAT.cacheHoras * 3600 * 1000) return null;
    return c.series ? c : null;
  } catch { return null; }
}

function guardarCache(almacen, entrada) {
  try { almacen?.setItem(EUROSTAT.claveCache, JSON.stringify({ ...entrada, guardado: Date.now() })); } catch { /* sin almacenamiento */ }
}

async function pedirSerie(fetchFn, clave, codigos, detalles, timeoutMs) {
  for (const cand of EUROSTAT_SERIES[clave].candidatos) {
    const url = construirUrl(cand, codigos);
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const t = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      const r = await fetchFn(url, ctrl ? { signal: ctrl.signal } : undefined);
      if (t) clearTimeout(t);
      if (!r.ok) { detalles.push({ serie: clave, dataset: cand.dataset, estado: `HTTP ${r.status}` }); continue; }
      const json = await r.json();
      const series = seriesPorCodigo(parsearJsonStat(json), cand.dimNace);
      const faltan = codigos.filter((c) => !series[c]?.length);
      if (faltan.length === codigos.length) { detalles.push({ serie: clave, dataset: cand.dataset, estado: 'sin datos' }); continue; }
      detalles.push({ serie: clave, dataset: cand.dataset, estado: 'ok', filtros: cand.filtros, faltan, actualizado: json.updated ?? null });
      return series;
    } catch (e) {
      detalles.push({ serie: clave, dataset: cand.dataset, estado: `error de red: ${e?.message ?? e}`.slice(0, 120) });
      // Error de red o CORS: la API no es accesible; no tiene sentido probar más candidatos.
      return null;
    }
  }
  return null;
}

/**
 * Carga los datos de mercado: caché (24 h) → API de Eurostat → respaldo local.
 * @returns {Promise<object>} mercado para el motor, con `fuente` {origen, ultimoPeriodo, sintetico?, detalles}
 */
export async function cargarDatosMercado({
  fetchFn = globalThis.fetch?.bind(globalThis), almacen = globalThis.localStorage,
  urlRespaldo = './data/eurostat-respaldo.json', timeoutMs = 8000, usarApi = true,
} = {}) {
  const cache = leerCache(almacen);
  if (cache) return construirMercado(cache.series, { ...cache.fuente, cache: true });
  const detalles = [];
  if (usarApi && fetchFn) {
    const codigos = SECTORES.map((s) => DATOS_SECTOR[s].nace);
    // Primero la producción: si la API no responde, se pasa directamente al respaldo.
    const produccion = await pedirSerie(fetchFn, 'produccion', codigos, detalles, timeoutMs);
    const [precios, ipca] = produccion
      ? await Promise.all([pedirSerie(fetchFn, 'precios', codigos, detalles, timeoutMs), pedirSerie(fetchFn, 'ipca', [], detalles, timeoutMs)])
      : [null, null];
    if (produccion && precios) {
      const series = { produccion, precios, ipca: ipca ?? undefined };
      const ultimo = Object.values(produccion).map((s) => s.at(-1)?.periodo).filter(Boolean).sort().at(-1) ?? null;
      const fuente = { origen: 'eurostat', ultimoPeriodo: ultimo, detalles, descargado: new Date().toISOString() };
      guardarCache(almacen, { series, fuente });
      return construirMercado(series, fuente);
    }
  }
  try {
    const r = await fetchFn(urlRespaldo);
    const resp = await r.json();
    return mercadoDesdeRespaldo(resp, detalles);
  } catch (e) {
    const m = mercadoNeutro();
    m.fuente = { origen: 'neutro', ultimoPeriodo: null, detalles: [...detalles, { serie: 'respaldo', estado: `error: ${e?.message ?? e}` }] };
    return m;
  }
}

/** Mercado a partir del archivo data/eurostat-respaldo.json. */
export function mercadoDesdeRespaldo(resp, detalles = []) {
  const series = {};
  for (const clave of ['produccion', 'precios', 'ipca']) {
    const s = resp.series?.[clave];
    if (!s) continue;
    series[clave] = Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'dataset').map(([k, v]) => [k, v]));
  }
  return construirMercado(series, {
    origen: 'respaldo', ultimoPeriodo: resp.ultimoPeriodo ?? null, sintetico: Boolean(resp.sintetico), detalles,
  });
}

/** Texto para el HUD del anfitrión. */
export function textoFuente(fuente) {
  if (!fuente) return 'Sin datos';
  if (fuente.origen === 'eurostat') return `Eurostat (API${fuente.cache ? ', caché local' : ''}) · último periodo ${fuente.ultimoPeriodo ?? '¿?'}`;
  if (fuente.origen === 'respaldo') return `Datos de respaldo del ${fuente.ultimoPeriodo ?? '¿?'}${fuente.sintetico ? ' (sintéticos: sustitúyelos por datos reales)' : ''}`;
  return 'Parámetros neutros (sin Eurostat ni respaldo)';
}

export { NACE_SECTOR };
