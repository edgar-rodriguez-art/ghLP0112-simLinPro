// HUD del anfitrión: jugadores y bots, KPIs, Eurostat, Monte Carlo, propuestas y controles de partida.
import { PARAMETROS, PALETA, SECTORES, DATOS_SECTOR, MONTECARLO } from '../config.js';
import { h, vaciar, num, eur, pct, insignia, aviso, tablaKpis, nombreFase } from './dom.js';
import { dibujarHistograma, dibujarSeries } from './graficos.js';
import { textoFuente } from '../datos/eurostat.js';
import { tarjetaPropuesta } from './propuestas.js';
import { validarParametro } from '../motor/estado.js';

const COLOR_ACTOR = (a) => (a.tipo === 'productor' ? PALETA[a.sector] : a.tipo === 'distribuidor' ? PALETA.distribuidor : PALETA.comprador);

export function crearHudAnfitrion(panel, o) {
  const anf = o.anfitrion;
  vaciar(panel);
  const secciones = {
    partida: h('div', {}), jugadores: h('div', {}), kpis: h('div', {}), eurostat: h('div', {}), montecarlo: h('div', {}), propuestas: h('div', {}),
  };
  const nombres = { partida: 'Partida', jugadores: 'Jugadores', kpis: 'KPIs', eurostat: 'Eurostat', montecarlo: 'Monte Carlo', propuestas: 'Propuestas' };
  const botones = h('div', { class: 'pestanas', role: 'tablist' });
  let activa = 'partida';
  for (const [k, el] of Object.entries(secciones)) {
    el.setAttribute('role', 'tabpanel');
    el.id = `panel-anf-${k}`;
    el.hidden = k !== activa;
    botones.append(h('button', { role: 'tab', class: 'pestana', id: `tab-anf-${k}`, 'aria-controls': el.id, 'aria-selected': String(k === activa), onclick: () => elegir(k) }, nombres[k]));
  }
  function elegir(k) {
    activa = k;
    for (const [kk, el] of Object.entries(secciones)) el.hidden = kk !== k;
    [...botones.children].forEach((b) => b.setAttribute('aria-selected', String(b.id === `tab-anf-${k}`)));
    actualizar(true);
  }
  panel.append(h('h2', { class: 'titulo-panel' }, '🗼 Anfitrión · servidor'), botones, ...Object.values(secciones));

  // ---------- Partida ----------
  const enlace = `${location.origin}${location.pathname}?sala=${anf.codigo}${new URLSearchParams(location.search).get('red') === 'local' ? '&red=local' : ''}`;
  const btnIniciar = h('button', { class: 'btn primario', onclick: () => { anf.iniciar(); actualizar(true); } }, '▶ Iniciar partida');
  const btnPausa = h('button', { class: 'btn', onclick: () => anf.pausar() }, '⏸ Pausar');
  const cfg = {};
  const filaCfg = (k) => {
    const d = PARAMETROS.anfitrion[k];
    const id = `anf-cfg-${k}`;
    const input = d.tipo === 'bool'
      ? h('input', { type: 'checkbox', id, checked: anf.estado.config[k], onchange: (e) => anf.configurar({ [k]: e.target.checked }) })
      : h('input', { type: 'number', id, min: d.min, max: d.max, step: d.paso, value: anf.estado.config[k], onchange: (e) => anf.configurar({ [k]: Number(e.target.value) }) });
    cfg[k] = input;
    return h('div', { class: d.tipo === 'bool' ? 'param fila' : 'param' }, d.tipo === 'bool' ? [input, h('label', { for: id }, d.etiqueta)] : [h('label', { for: id }, `${d.etiqueta}${d.unidad ? ` (${d.unidad})` : ''}`), input]);
  };
  const resumenPartida = h('div', { 'aria-live': 'polite' });
  secciones.partida.append(
    h('div', { class: 'codigo-sala' },
      h('span', {}, 'Código de sala'), h('strong', { class: 'codigo', id: 'codigo-sala' }, anf.codigo),
      h('button', { class: 'btn', onclick: () => copiar(enlace) }, '🔗 Copiar enlace')),
    h('p', { class: 'nota enlace' }, enlace),
    h('div', { class: 'botones' }, btnIniciar, btnPausa),
    resumenPartida,
    h('h3', {}, 'Configuración'),
    filaCfg('duracionRonda'), filaCfg('rondas'), filaCfg('semilla'), filaCfg('volatilidad'), filaCfg('averias'),
    h('p', { class: 'nota' }, 'Semilla y nº de rondas solo se pueden cambiar antes de iniciar. La volatilidad multiplica la derivada de Eurostat.'),
    h('h3', {}, 'Chat con los jugadores'),
    o.chat,
  );

  // ---------- Jugadores ----------
  const tablaJug = h('div', {});
  secciones.jugadores.append(tablaJug);

  // ---------- KPIs ----------
  const canvasGlobal = h('canvas', { class: 'grafico', height: 130 });
  const selActor = h('select', { id: 'kpi-actor', 'aria-label': 'Actor' });
  const selKpi = h('select', { id: 'kpi-campo', 'aria-label': 'KPI' }, ['margen', 'servicio', 'inventario', 'oee', 'otif', 'satisfaccion', 'produccion', 'costeUnitario'].map((k) => h('option', { value: k }, k)));
  const canvasActor = h('canvas', { class: 'grafico', height: 130 });
  const tablaGlobal = h('div', {});
  selActor.addEventListener('change', () => actualizar(true));
  selKpi.addEventListener('change', () => actualizar(true));
  secciones.kpis.append(h('h3', {}, 'Globales'), tablaGlobal, canvasGlobal, h('h3', {}, 'Por actor'), h('div', { class: 'fila-controles' }, selActor, selKpi), canvasActor);

  // ---------- Eurostat ----------
  const zonaEurostat = h('div', {});
  secciones.eurostat.append(zonaEurostat);

  // ---------- Monte Carlo ----------
  const barra = h('progress', { max: 1, value: 0, 'aria-label': 'Progreso de Monte Carlo' });
  const canvasMC = h('canvas', { class: 'grafico', height: 150 });
  const tablaMC = h('div', {});
  const selIter = h('select', { id: 'mc-iter', 'aria-label': 'Iteraciones' }, [200, 500, 1000, 2000, 5000].map((n) => h('option', { value: n, selected: n === MONTECARLO.iteraciones }, `${n} iteraciones`)));
  selIter.addEventListener('change', () => { anf.mc.iteraciones = Number(selIter.value); });
  const manActor = h('select', { id: 'man-actor', 'aria-label': 'Actor destinatario' });
  const manParam = h('select', { id: 'man-param', 'aria-label': 'Parámetro' });
  const manValor = h('input', { id: 'man-valor', type: 'text', 'aria-label': 'Valor propuesto' });
  const manResultado = h('div', { 'aria-live': 'polite' });
  let propuestaManual = null;
  const rellenarParams = () => {
    const a = anf.estado.actores[manActor.value];
    vaciar(manParam);
    if (!a) return;
    for (const [k, d] of Object.entries(PARAMETROS[a.tipo])) manParam.append(h('option', { value: k }, d.etiqueta));
    manValor.value = a.params[manParam.value];
  };
  manActor.addEventListener('change', rellenarParams);
  manParam.addEventListener('change', () => { const a = anf.estado.actores[manActor.value]; if (a) manValor.value = a.params[manParam.value]; });
  const btnSimular = h('button', { class: 'btn', onclick: async () => {
    const a = anf.estado.actores[manActor.value];
    if (!a) return;
    const d = PARAMETROS[a.tipo][manParam.value];
    let valor = manValor.value;
    if (d.tipo === 'entero' || d.tipo === 'numero') valor = Number(valor.replace(',', '.'));
    if (d.tipo === 'bool') valor = valor === 'true' || valor === 'sí' || valor === '1';
    const v = validarParametro(anf.estado, a, manParam.value, valor);
    if (!v.ok) { aviso(v.error, 'error'); return; }
    btnSimular.disabled = true;
    vaciar(manResultado).append(h('p', {}, 'Simulando…'));
    try {
      const r = await anf.simularManual(a.id, manParam.value, v.valor);
      propuestaManual = r.propuesta;
      vaciar(manResultado);
      if (propuestaManual) {
        manResultado.append(tarjetaPropuesta({ ...propuestaManual, estado: 'borrador' }),
          h('p', { class: propuestaManual.cumpleRegla ? 'positivo' : 'nota' }, propuestaManual.cumpleRegla ? '✔ Cumple la regla de propuesta.' : 'ℹ No cumple la regla automática, pero puedes enviarla.'),
          h('button', { class: 'btn primario', onclick: () => {
            const p = anf.enviarPropuesta(propuestaManual);
            aviso(p ? 'Propuesta enviada' : 'Ese actor ya tiene una propuesta en esta ronda', p ? 'info' : 'error');
            if (p) { propuestaManual = null; vaciar(manResultado); }
          } }, '📡 Enviar propuesta'));
      }
    } finally { btnSimular.disabled = false; }
  } }, '🎲 Simular');
  secciones.montecarlo.append(
    h('div', { class: 'fila-controles' }, selIter, h('span', { class: 'nota', id: 'mc-estado' }, '')), barra,
    h('h3', {}, 'Último análisis: actual vs. propuesto'), canvasMC, tablaMC,
    h('h3', {}, 'Redactar propuesta manual'),
    h('div', { class: 'fila-controles' }, manActor, manParam, manValor, btnSimular), manResultado,
  );

  // ---------- Propuestas ----------
  const bandeja = h('div', {});
  secciones.propuestas.append(bandeja);

  function copiar(t) {
    navigator.clipboard?.writeText(t).then(() => aviso('Enlace copiado'), () => aviso(t));
  }

  let ultimaFirma = '';
  let ultimoPintado = 0;
  function actualizar(forzar = false) {
    const ahora = performance.now();
    if (!forzar && ahora - ultimoPintado < 250) return;
    ultimoPintado = ahora;
    const e = anf.estado;
    btnIniciar.disabled = anf.iniciada;
    btnIniciar.textContent = anf.iniciada ? '▶ En curso' : '▶ Iniciar partida';
    btnPausa.disabled = !anf.iniciada || e.fase === 'fin';
    btnPausa.textContent = anf.pausada ? '▶ Reanudar' : '⏸ Pausar';
    cfg.semilla.disabled = anf.iniciada; cfg.rondas.disabled = anf.iniciada;
    const g = e.historial.at(-1)?.global;
    vaciar(resumenPartida).append(tablaKpis([
      ['Ronda', `${e.ronda} / ${e.config.rondas} · ${nombreFase(e.fase)}${anf.pausada ? ' (pausa)' : ''}`],
      ['Jugadores conectados', String([...anf.jugadores.values()].filter((j) => j.actorId).length)],
      ['Servicio global (última ronda)', g ? pct(g.servicio) : '—'],
      ['Fuente de datos', textoFuente(e.mercado.fuente)],
    ]));
    const firmaActores = Object.keys(e.actores).join();
    if (firmaActores !== ultimaFirma) {
      ultimaFirma = firmaActores;
      const valorPrevio = selActor.value;
      vaciar(selActor); vaciar(manActor);
      for (const a of Object.values(e.actores)) {
        selActor.append(h('option', { value: a.id }, a.nombre));
        manActor.append(h('option', { value: a.id }, a.nombre));
      }
      if (valorPrevio && e.actores[valorPrevio]) selActor.value = valorPrevio;
      rellenarParams();
    }
    if (activa === 'jugadores') pintarJugadores();
    if (activa === 'kpis') pintarKpis();
    if (activa === 'eurostat') pintarEurostat();
    if (activa === 'montecarlo') pintarMC();
    if (activa === 'propuestas') pintarBandeja();
    const pend = e.propuestas.filter((p) => p.estado === 'pendiente').length;
    botones.querySelector('#tab-anf-propuestas').textContent = pend ? `Propuestas (${pend})` : 'Propuestas';
    botones.querySelector('#tab-anf-montecarlo').textContent = anf.mc.enCurso ? `Monte Carlo ${Math.round(anf.mc.progreso * 100)} %` : 'Monte Carlo';
  }

  function pintarJugadores() {
    const e = anf.estado;
    const ult = e.historial.at(-1)?.kpis ?? {};
    const latencia = Object.fromEntries([...anf.jugadores.values()].filter((j) => j.actorId).map((j) => [j.actorId, j.latencia]));
    vaciar(tablaJug).append(h('table', { class: 'tabla' },
      h('caption', { class: 'nota' }, 'Los proveedores son siempre bots. Comprador 1–3 y Distribuidor 1 están reservados para bots.'),
      h('thead', {}, h('tr', {}, ['Actor', 'Control', 'Conexión', 'Margen', 'Servicio', ''].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, Object.values(e.actores).map((a) => h('tr', {},
        h('td', {}, h('span', { class: 'punto', style: `background:${COLOR_ACTOR(a)}`, 'aria-hidden': 'true' }), a.nombre),
        h('td', {}, insignia(a.controlador, a.alias)),
        h('td', {}, a.controlador === 'jugador' ? (a.conectado === false ? '⚠ desconectado' : `✔ ${latencia[a.id] ?? '…'} ms`) : '—'),
        h('td', {}, eur(ult[a.id]?.margen, false)),
        h('td', {}, pct(ult[a.id]?.servicio)),
        h('td', {}, a.controlador === 'jugador' ? h('button', { class: 'btn peligro', onclick: () => anf.expulsar(a.id) }, 'Expulsar') : ''),
      )))));
  }

  function pintarKpis() {
    const e = anf.estado;
    const hs = e.historial;
    const g = hs.at(-1)?.global;
    vaciar(tablaGlobal).append(tablaKpis(g ? [
      ['Producción total', `${num(g.produccion)} ud`],
      ['Demanda / nivel de servicio', `${num(g.demanda)} ud · ${pct(g.servicio)}`],
      ['Margen total (prod. + distr.)', eur(g.margenTotal, false)],
      ['Satisfacción media', num(g.satisfaccion)],
      ['Efecto látigo (máx. sector)', `${num(g.latigoMax)} ${g.latigoMax > 2 ? '⚠' : ''}`],
      ...SECTORES.map((s) => [`${DATOS_SECTOR[s].nombre}`, `demanda ${num(g.sectores[s].demanda)} · servido ${num(g.sectores[s].servido)} · insumo ${eur(g.sectores[s].precioInsumo)}`]),
    ] : [['Sin datos', 'La primera ronda aún no ha cerrado']]));
    const ventana = hs.slice(-20);
    dibujarSeries(canvasGlobal, [
      { etiqueta: 'Servicio %', color: PALETA.textil, valores: ventana.map((x) => x.global.servicio) },
      { etiqueta: 'Satisfacción', color: PALETA.comprador, discontinua: true, valores: ventana.map((x) => x.global.satisfaccion) },
    ], { rondaInicial: ventana[0]?.ronda ?? 1 });
    const a = e.actores[selActor.value];
    if (a) {
      dibujarSeries(canvasActor, [{ etiqueta: `${a.nombre} · ${selKpi.value}`, color: COLOR_ACTOR(a), valores: ventana.map((x) => x.kpis[a.id]?.[selKpi.value]) }], { rondaInicial: ventana[0]?.ronda ?? 1 });
    }
  }

  function pintarEurostat() {
    const m = anf.estado.mercado;
    const f = m.fuente ?? {};
    const filas = SECTORES.map((s) => {
      const x = m.sectores[s];
      return h('tr', {}, h('th', { scope: 'row' }, `${DATOS_SECTOR[s].nombre} (${DATOS_SECTOR[s].nace})`),
        h('td', {}, pct(x.tendencia * 100)), h('td', {}, pct(x.volatilidad * 100)), h('td', {}, pct((x.tendenciaPrecio ?? 0) * 100)));
    });
    const canvases = [];
    const zona = h('div', {});
    for (const [clave, titulo] of [['produccion', 'Producción industrial (índice)'], ['precios', 'Precios industriales (índice)']]) {
      const c = h('canvas', { class: 'grafico', height: 120 });
      canvases.push([c, clave]);
      zona.append(h('h3', {}, titulo), c);
    }
    vaciar(zonaEurostat).append(
      h('p', { class: `fuente ${f.origen === 'eurostat' ? 'positivo' : 'aviso-texto'}` }, `Fuente: ${textoFuente(f)}`),
      h('p', { class: 'nota' }, 'Eurostat · API de difusión (JSON-stat 2.0, sin clave) · España (ES) · últimos 36 meses · caché local 24 h.'),
      h('table', { class: 'tabla' }, h('thead', {}, h('tr', {}, ['Sector', 'Tendencia interanual', 'Volatilidad mensual', 'Tendencia precios'].map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, filas)),
      h('p', { class: 'nota' }, `IPCA: tendencia ${pct((m.ipca?.tendencia ?? 0) * 100)} · mes inicial simulado: ${(m.mesInicio ?? 0) + 1}`),
      zona,
      f.detalles?.length ? h('details', {}, h('summary', {}, 'Detalle de las consultas'), h('ul', {}, f.detalles.map((d) => h('li', {}, `${d.serie} · ${d.dataset ?? ''} · ${d.estado}`)))) : null,
    );
    requestAnimationFrame(() => {
      for (const [c, clave] of canvases) {
        const series = SECTORES.map((s) => ({ etiqueta: DATOS_SECTOR[s].nace, color: PALETA[s], valores: (m.series?.[clave]?.[DATOS_SECTOR[s].nace] ?? []).map((d) => d.valor) }));
        dibujarSeries(c, series, { rondaInicial: 1 });
      }
    });
  }

  function pintarMC() {
    const mc = anf.mc;
    barra.value = mc.enCurso ? mc.progreso : (mc.ultimo ? 1 : 0);
    const est = secciones.montecarlo.querySelector('#mc-estado');
    est.textContent = mc.enCurso ? `Simulando ${anf.estado.actores[mc.actual]?.nombre ?? ''} (${Math.round(mc.progreso * 100)} %)` : (mc.ultimo ? `Último: ${anf.estado.actores[mc.ultimo.actorId]?.nombre ?? ''} · ronda ${mc.ultimo.ronda}` : 'Se ejecuta al cierre de cada ronda');
    const u = mc.ultimo;
    if (!u) { dibujarHistograma(canvasMC, null); return; }
    dibujarHistograma(canvasMC, u.histograma ?? u.propuesta?.histograma, { alto: 150 });
    const fila = (nombre, x) => h('tr', {}, h('th', { scope: 'row' }, nombre), h('td', {}, eur(x.margen.p5, false)), h('td', {}, eur(x.margen.p50, false)), h('td', {}, eur(x.margen.p95, false)), h('td', {}, pct(x.servicio.media)), h('td', {}, num(x.inventario.media)), h('td', {}, pct(x.probRotura * 100)));
    const elegido = u.propuesta ? u.escenarios.find((x) => JSON.stringify(x.cambios) === JSON.stringify(u.propuesta.cambios)) : null;
    vaciar(tablaMC).append(
      h('table', { class: 'tabla' },
        h('thead', {}, h('tr', {}, ['Escenario', 'P5 margen', 'P50', 'P95', 'Servicio', 'Inventario', 'P(rotura)'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, fila('Actual', u.actual), ...u.escenarios.map((x) => fila(`${Object.entries(x.cambios).map(([k, v]) => `${k}=${v}`).join(', ')}${x === elegido ? ' ★' : ''}${x.regla?.cumple ? ' ✔' : ''}`, x)))),
      h('p', { class: 'nota' }, u.propuesta ? `★ Propuesta: ${u.propuesta.texto}` : 'Ningún candidato cumple la regla (P50 del margen +5 % o servicio +3 pp sin empeorar el P5 más de un 2 %).'),
    );
  }

  function pintarBandeja() {
    const lista = anf.estado.propuestas.slice().reverse();
    const cuenta = (est) => lista.filter((p) => p.estado === est).length;
    vaciar(bandeja).append(
      h('p', {}, `Enviadas ${lista.length} · aceptadas ${cuenta('aceptada')} · rechazadas ${cuenta('rechazada')} · caducadas ${cuenta('caducada')} · pendientes ${cuenta('pendiente')}`),
      h('table', { class: 'tabla' },
        h('thead', {}, h('tr', {}, ['Ronda', 'Actor', 'Cambio', 'Estado', 'Riesgo'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, lista.slice(0, 40).map((p) => h('tr', { title: p.texto },
          h('td', {}, String(p.creada)), h('td', {}, anf.estado.actores[p.actorId]?.nombre ?? p.actorId),
          h('td', {}, Object.entries(p.cambios).map(([k, v]) => `${k} → ${v}`).join(', ')),
          h('td', {}, { pendiente: '⏳ pendiente', aceptada: '✔ aceptada', rechazada: '✖ rechazada', caducada: '⌛ caducada' }[p.estado] ?? p.estado),
          h('td', {}, p.riesgo))))),
    );
  }

  actualizar(true);
  return { actualizar, elegir };
}
