#!/usr/bin/env node
// Resume bitácoras de SimLinPro (modo B de CLAUDE.md).
// Uso: node tools/analizar-logs.mjs logs/a.json logs/b.json [--json] [--nuevas]
//   --nuevas  analiza los logs/*.json (fuera de logs/ejemplos/) que no figuran en logs/INDEX.md
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORMATOS_SOPORTADOS = [1];

/** Normaliza una bitácora de cualquier versión soportada al modelo interno (v1). */
export function normalizar(b) {
  if (!b || b.formato !== 'simlinpro-bitacora') throw new Error(`formato desconocido: ${b?.formato}`);
  if (!FORMATOS_SOPORTADOS.includes(b.version_formato)) throw new Error(`version_formato ${b.version_formato} no soportada`);
  // v1 es la única versión por ahora. Si sale la v2, convertir aquí v1 → v2 sin perder lectura.
  return b;
}

/** KPIs de un actor por ronda: en la del anfitrión están en kpis.actores; en la de un jugador, en kpis. */
function kpisPorActor(b) {
  const r = {};
  for (const ronda of b.rondas ?? []) {
    const actores = ronda.kpis?.actores ?? (b.rol !== 'anfitrion' ? { [b.rol]: ronda.kpis } : {});
    for (const [id, k] of Object.entries(actores)) (r[id] ??= []).push({ n: ronda.n, ...k });
  }
  return r;
}

const media = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 0);
const maxRacha = (xs, pred) => { let m = 0; let c = 0; for (const x of xs) { c = pred(x) ? c + 1 : 0; m = Math.max(m, c); } return m; };

/** Analiza una bitácora y devuelve hallazgos con gravedad y evidencia. */
export function analizar(b, archivo = '') {
  const h = [];
  const add = (gravedad, categoria, mensaje, evidencia = {}) => h.push({ gravedad, categoria, mensaje, evidencia: { archivo, ...evidencia } });
  // --- Errores técnicos ---
  for (const e of b.errores ?? []) add('alto', 'técnico', `Error capturado: ${e.mensaje}`, { ts: e.ts });
  const ev = b.eventos ?? [];
  const cuenta = (t) => ev.filter((e) => e.tipo === t).length;
  if (cuenta('DESCONEXION')) add('medio', 'técnico', `${cuenta('DESCONEXION')} desconexión(es)`, { eventos: 'DESCONEXION' });
  if (cuenta('LATIDO_PERDIDO')) add('medio', 'técnico', `${cuenta('LATIDO_PERDIDO')} latido(s) perdidos`, {});
  const rechazados = ev.filter((e) => e.tipo === 'MENSAJE_RECHAZADO');
  if (rechazados.length) add('medio', 'técnico', `${rechazados.length} mensaje(s) rechazados por validación`, { ejemplos: rechazados.slice(0, 3).map((e) => e.datos) });
  const conservacion = ev.filter((e) => e.tipo === 'ERROR' && e.datos?.conservacion);
  if (conservacion.length) add('crítico', 'técnico', 'Descuadre de inventario (conservación)', { rondas: conservacion.map((e) => e.ronda) });
  const fps = b.entorno?.fpsMedio;
  if (Number.isFinite(fps) && fps < 45) add('medio', 'técnico', `FPS medio bajo: ${fps}`, {});
  const lat = b.entorno?.latenciaMediaMs;
  if (Number.isFinite(lat) && lat > 250) add('medio', 'técnico', `Latencia media alta: ${lat} ms`, {});
  // --- Dinámica del juego ---
  const porActor = kpisPorActor(b);
  for (const [id, serie] of Object.entries(porActor)) {
    const rotura = maxRacha(serie, (k) => k.rotura);
    if (rotura >= 4) add('alto', 'dinámica', `${id}: roturas de stock persistentes (${rotura} rondas seguidas)`, { actor: id });
    const neg = maxRacha(serie, (k) => Number.isFinite(k.margen) && k.margen < 0);
    if (neg > 5 && !id.startsWith('comprador')) add('alto', 'dinámica', `${id}: margen negativo ${neg} rondas seguidas`, { actor: id });
    const inv = serie.map((k) => k.inventario ?? k.invProducto).filter(Number.isFinite);
    if (inv.length >= 8) {
      const primero = media(inv.slice(0, 3)); const ultimo = media(inv.slice(-3));
      const crece = inv.slice(-6).every((x, i, a) => i === 0 || x >= a[i - 1]);
      if (crece && ultimo > Math.max(50, primero * 3)) add('medio', 'dinámica', `${id}: el inventario crece sin límite (${Math.round(primero)} → ${Math.round(ultimo)})`, { actor: id });
    }
    if (serie[0]?.precio !== undefined) {
      const ps = serie.map((k) => k.precio).filter(Number.isFinite);
      if (ps.length > 3 && Math.max(...ps) / Math.min(...ps) > 2) add('medio', 'dinámica', `${id}: precios que divergen (${Math.min(...ps)} – ${Math.max(...ps)})`, { actor: id });
    }
    const pedidos = serie.map((k) => k.pedido ?? k.insumoPedido).filter(Number.isFinite);
    if (pedidos.length > 5 && pedidos.every((x) => x === 0) && !id.startsWith('productor')) add('medio', 'bots', `${id}: pedidos siempre a cero`, { actor: id });
  }
  const globales = (b.rondas ?? []).map((r) => r.kpis?.global).filter(Boolean);
  const latigo = globales.map((g) => g.latigoMax).filter(Number.isFinite);
  if (latigo.length && media(latigo.slice(-5)) > 2) add('medio', 'dinámica', `Efecto látigo medio (últimas 5 rondas) ${media(latigo.slice(-5)).toFixed(2)} > 2`, {});
  const sinCompras = (b.rondas ?? []).filter((r) => r.kpis?.global && r.kpis.global.demanda > 0 && r.kpis.global.servicio === 0).map((r) => r.n);
  if (sinCompras.length) add('alto', 'dinámica', `Rondas en las que nadie recibe producto: ${sinCompras.join(', ')}`, { rondas: sinCompras });
  // --- Propuestas: aceptación y previsto vs. real ---
  const props = (b.rondas ?? []).flatMap((r) => (r.propuestas ?? []).map((p) => ({ ...p, n: r.n })));
  const aceptadas = props.filter((p) => p.estado === 'aceptada');
  const resumenProp = { total: props.length, aceptadas: aceptadas.length, tasaAceptacion: props.length ? aceptadas.length / props.length : null, comparaciones: [] };
  for (const p of aceptadas) {
    const serie = porActor[p.actorId ?? b.rol];
    const imp = p.impactoEsperado;
    if (!serie || !imp) continue;
    const horizonte = 5;
    const real = serie.filter((k) => k.n > p.n && k.n <= p.n + horizonte);
    if (real.length < horizonte) continue;
    const margenReal = real.reduce((a, k) => a + (k.margen ?? 0), 0);
    resumenProp.comparaciones.push({ id: p.id, actor: p.actorId, cambios: p.cambios, previstoP50: imp.margenP50Despues, real: Math.round(margenReal), p5: imp.p5Despues, dentroP5: margenReal >= (imp.p5Despues ?? -Infinity) });
  }
  const fuera = resumenProp.comparaciones.filter((c) => !c.dentroP5);
  if (resumenProp.comparaciones.length >= 3 && fuera.length / resumenProp.comparaciones.length > 0.3) {
    add('alto', 'propuestas', `${fuera.length}/${resumenProp.comparaciones.length} propuestas aceptadas quedaron por debajo del P5 previsto`, { ejemplos: fuera.slice(0, 3) });
  }
  const repetidas = {};
  for (const p of props) { const k = `${p.actorId}|${JSON.stringify(p.cambios)}`; repetidas[k] = (repetidas[k] ?? 0) + 1; }
  for (const [k, n] of Object.entries(repetidas)) if (n >= 3) add('bajo', 'propuestas', `Propuesta repetida ${n} veces: ${k}`, {});
  if (props.length >= 5 && resumenProp.tasaAceptacion < 0.2) add('medio', 'propuestas', `Tasa de aceptación baja: ${(resumenProp.tasaAceptacion * 100).toFixed(0)} %`, {});
  return { archivo, rol: b.rol, sala: b.sala, version_formato: b.version_formato, rondas: (b.rondas ?? []).length, comentario: b.comentarioJugador || null, hallazgos: h, propuestas: resumenProp };
}

const ORDEN = { crítico: 0, alto: 1, medio: 2, bajo: 3 };

/** Bitácoras de logs/ (fuera de ejemplos/) que no aparecen en logs/INDEX.md. */
export function bitacorasNuevas(dir = path.join(raiz, 'logs')) {
  const indice = fs.existsSync(path.join(dir, 'INDEX.md')) ? fs.readFileSync(path.join(dir, 'INDEX.md'), 'utf8') : '';
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json') && !indice.includes(f)).map((f) => path.join(dir, f));
}

function principal(argv) {
  const json = argv.includes('--json');
  let archivos = argv.filter((a) => !a.startsWith('--'));
  if (argv.includes('--nuevas')) archivos = archivos.concat(bitacorasNuevas());
  if (!archivos.length) { console.log('Uso: node tools/analizar-logs.mjs <bitácoras.json…> [--json] [--nuevas]'); return 0; }
  const informes = [];
  const invalidas = [];
  for (const f of archivos) {
    try {
      const b = normalizar(JSON.parse(fs.readFileSync(f, 'utf8')));
      informes.push(analizar(b, path.relative(raiz, path.resolve(f))));
    } catch (e) { invalidas.push({ archivo: f, error: e.message }); }
  }
  if (json) { console.log(JSON.stringify({ informes, invalidas }, null, 1)); return 0; }
  for (const i of informes) {
    console.log(`\n## ${i.archivo} · rol ${i.rol} · sala ${i.sala} · ${i.rondas} rondas · formato v${i.version_formato}`);
    const hs = i.hallazgos.sort((a, b) => ORDEN[a.gravedad] - ORDEN[b.gravedad]);
    if (!hs.length) console.log('  Sin hallazgos.');
    for (const x of hs) console.log(`  [${x.gravedad}] (${x.categoria}) ${x.mensaje}`);
    const p = i.propuestas;
    console.log(`  Propuestas: ${p.total}, aceptadas ${p.aceptadas}${p.tasaAceptacion !== null ? ` (${(p.tasaAceptacion * 100).toFixed(0)} %)` : ''}; previsto vs. real: ${p.comparaciones.length} comparables, ${p.comparaciones.filter((c) => c.dentroP5).length} dentro del P5.`);
    if (i.comentario) console.log(`  Comentario: «${i.comentario}»`);
  }
  for (const x of invalidas) console.log(`\n[INVÁLIDA] ${x.archivo}: ${x.error}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = principal(process.argv.slice(2));
