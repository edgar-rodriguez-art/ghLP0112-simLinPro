// Gráficos propios en <canvas> 2D: histogramas (actual vs propuesto), series y minigráficas.

const COLOR_TEXTO = '#2B2D42';
const COLOR_EJE = '#9AA0A6';
export const COLOR_ACTUAL = '#A6B3BD';
export const COLOR_PROPUESTO = '#7D3CAA';

function preparar(canvas, alto) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const ancho = canvas.clientWidth || canvas.parentElement?.clientWidth || 300;
  const h = alto ?? (canvas.clientHeight || 120);
  if (canvas.width !== Math.round(ancho * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(ancho * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, ancho, h);
  ctx.font = '11px system-ui, sans-serif';
  return { ctx, ancho, alto: h };
}

const fmt = (x) => (Math.abs(x) >= 1000 ? `${(x / 1000).toFixed(1)}k` : Math.round(x).toString());

/**
 * Histograma doble con barras intercaladas y marcas de P5/P50/P95.
 * @param {object} hist { min, max, actual:[], propuesto:[], p:{actual:{p5,p50,p95}, propuesto:{...}} }
 */
export function dibujarHistograma(canvas, hist, { alto = 140, etiquetas = ['actual', 'propuesto'] } = {}) {
  const { ctx, ancho } = preparar(canvas, alto);
  if (!hist || !hist.actual?.length) {
    ctx.fillStyle = COLOR_EJE;
    ctx.fillText('Sin simulación todavía', 10, alto / 2);
    return;
  }
  const m = { izq: 8, der: 8, arr: 18, abj: 26 };
  const w = ancho - m.izq - m.der;
  const hh = alto - m.arr - m.abj;
  const n = hist.actual.length;
  const max = Math.max(1, ...hist.actual, ...hist.propuesto);
  const bw = w / n;
  const x = (v) => m.izq + ((v - hist.min) / (hist.max - hist.min || 1)) * w;
  for (let i = 0; i < n; i++) {
    const ha = (hist.actual[i] / max) * hh;
    const hp = (hist.propuesto[i] / max) * hh;
    ctx.fillStyle = COLOR_ACTUAL;
    ctx.fillRect(m.izq + i * bw + 1, m.arr + hh - ha, bw / 2 - 1, ha);
    ctx.fillStyle = COLOR_PROPUESTO;
    ctx.fillRect(m.izq + i * bw + bw / 2, m.arr + hh - hp, bw / 2 - 1, hp);
  }
  ctx.strokeStyle = COLOR_EJE;
  ctx.beginPath();
  ctx.moveTo(m.izq, m.arr + hh + 0.5);
  ctx.lineTo(m.izq + w, m.arr + hh + 0.5);
  ctx.stroke();
  // Medianas como líneas verticales.
  for (const [clave, color, dash] of [['actual', '#5F6B73', [3, 3]], ['propuesto', COLOR_PROPUESTO, []]]) {
    const p = hist.p?.[clave];
    if (!p) continue;
    ctx.strokeStyle = color;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x(p.p50), m.arr - 4);
    ctx.lineTo(x(p.p50), m.arr + hh);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.fillStyle = COLOR_TEXTO;
  ctx.textAlign = 'left';
  ctx.fillText(`${fmt(hist.min)} €`, m.izq, alto - 10);
  ctx.textAlign = 'right';
  ctx.fillText(`${fmt(hist.max)} €`, m.izq + w, alto - 10);
  ctx.textAlign = 'left';
  ctx.fillStyle = COLOR_ACTUAL;
  ctx.fillRect(m.izq, 4, 9, 9);
  ctx.fillStyle = COLOR_TEXTO;
  ctx.fillText(etiquetas[0], m.izq + 12, 12);
  ctx.fillStyle = COLOR_PROPUESTO;
  ctx.fillRect(m.izq + 70, 4, 9, 9);
  ctx.fillStyle = COLOR_TEXTO;
  ctx.fillText(etiquetas[1], m.izq + 82, 12);
  ctx.textAlign = 'right';
  ctx.fillText('margen acumulado (líneas: P50)', m.izq + w, 12);
  canvas.setAttribute('role', 'img');
  const pa = hist.p?.actual; const pp = hist.p?.propuesto;
  if (pa && pp) canvas.setAttribute('aria-label', `Histograma del margen. Actual: P5 ${fmt(pa.p5)}, P50 ${fmt(pa.p50)}, P95 ${fmt(pa.p95)}. Propuesto: P5 ${fmt(pp.p5)}, P50 ${fmt(pp.p50)}, P95 ${fmt(pp.p95)}.`);
}

/**
 * Series temporales.
 * @param {Array<{valores:number[], color:string, etiqueta:string}>} series
 */
export function dibujarSeries(canvas, series, { alto = 120, unidad = '', rondaInicial = 1 } = {}) {
  const { ctx, ancho } = preparar(canvas, alto);
  const todos = series.flatMap((s) => s.valores.filter(Number.isFinite));
  if (!todos.length) { ctx.fillStyle = COLOR_EJE; ctx.fillText('Sin datos todavía', 10, alto / 2); return; }
  const m = { izq: 38, der: 8, arr: 16, abj: 18 };
  const w = ancho - m.izq - m.der;
  const hh = alto - m.arr - m.abj;
  let min = Math.min(...todos);
  let max = Math.max(...todos);
  if (min === max) { min -= 1; max += 1; }
  const n = Math.max(...series.map((s) => s.valores.length));
  const x = (i) => m.izq + (n <= 1 ? w / 2 : (i / (n - 1)) * w);
  const y = (v) => m.arr + hh - ((v - min) / (max - min)) * hh;
  ctx.strokeStyle = '#E3E6E8';
  ctx.fillStyle = COLOR_EJE;
  ctx.textAlign = 'right';
  for (const v of [min, (min + max) / 2, max]) {
    ctx.beginPath(); ctx.moveTo(m.izq, y(v)); ctx.lineTo(m.izq + w, y(v)); ctx.stroke();
    ctx.fillText(`${fmt(v)}${unidad}`, m.izq - 4, y(v) + 4);
  }
  if (min < 0 && max > 0) { ctx.strokeStyle = COLOR_EJE; ctx.beginPath(); ctx.moveTo(m.izq, y(0)); ctx.lineTo(m.izq + w, y(0)); ctx.stroke(); }
  ctx.textAlign = 'left';
  ctx.fillText(`R${rondaInicial}`, m.izq, alto - 4);
  ctx.textAlign = 'right';
  ctx.fillText(`R${rondaInicial + n - 1}`, m.izq + w, alto - 4);
  let lx = m.izq;
  ctx.textAlign = 'left';
  for (const s of series) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2;
    ctx.setLineDash(s.discontinua ? [4, 3] : []);
    ctx.beginPath();
    let empezado = false;
    s.valores.forEach((v, i) => {
      if (!Number.isFinite(v)) return;
      if (!empezado) { ctx.moveTo(x(i), y(v)); empezado = true; } else ctx.lineTo(x(i), y(v));
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    ctx.fillStyle = s.color;
    ctx.fillRect(lx, 3, 10, 3);
    ctx.fillStyle = COLOR_TEXTO;
    ctx.fillText(s.etiqueta, lx + 13, 10);
    lx += ctx.measureText(s.etiqueta).width + 26;
  }
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', series.map((s) => `${s.etiqueta}: último ${fmt(s.valores.at(-1) ?? 0)}${unidad}`).join('; '));
}

/** Minigráfica en línea. */
export function minigrafica(canvas, valores, color = COLOR_PROPUESTO) {
  dibujarSeries(canvas, [{ valores, color, etiqueta: '' }], { alto: 36 });
}
