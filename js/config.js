// SimLinPro · constantes globales.
// Este módulo no depende del DOM ni de Three.js: lo usan el navegador y Node.

export const VERSION_APP = '1.0.0';
export const VERSION_PROTOCOLO = 1;
export const VERSION_FORMATO_BITACORA = 1;

// Versiones fijadas (verificadas en el registro npm que replica jsDelivr).
export const CDN = {
  three: 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js',
  threeAddons: 'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/',
  peerjs: 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/+esm',
};

export const PREFIJO_PEER = 'simlinpro-';
// Alfabeto legible para el código de sala: sin 0/O ni 1/I.
export const ALFABETO_SALA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const LONGITUD_SALA = 6;

export const RED = {
  frecuenciaEstadoMs: 330, // ~3 difusiones por segundo
  intervaloPingMs: 2000,
  graciaReconexionMs: 120000, // 2 minutos para recuperar el rol
  servidoresIce: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

// Fases de una ronda y fracción del tiempo que ocupan.
export const FASES = ['decision', 'compras', 'produccion', 'venta', 'entrega', 'cierre'];
export const FRACCION_FASE = {
  decision: 0.40, compras: 0.12, produccion: 0.12, venta: 0.12, entrega: 0.12, cierre: 0.12,
};
export const NOMBRE_FASE = {
  espera: 'En espera', decision: 'Decisión', compras: 'Compras de insumos', produccion: 'Producción',
  venta: 'Venta mayorista', entrega: 'Entrega', cierre: 'Cierre', fin: 'Partida terminada',
};

// Calendario comprimido: cada DIAS_POR_MES rondas avanza un mes simulado,
// para que la estacionalidad de Eurostat se note en una partida corta.
export const DIAS_POR_MES = 5;

export const SECTORES = ['pan', 'textil', 'electronica'];

export const DATOS_SECTOR = {
  pan: {
    nombre: 'Panadería', producto: 'pan', insumo: 'harina', nace: 'C10',
    costeInsumo: 1.2, costeVariable: 0.4, costeTurno: 25, costeLote: 4, costeAlmacen: 0.03,
    precioReferencia: 4.5, demandaBase: 130,
  },
  textil: {
    nombre: 'Textil', producto: 'tela', insumo: 'algodón', nace: 'C13',
    costeInsumo: 4.0, costeVariable: 1.5, costeTurno: 40, costeLote: 10, costeAlmacen: 0.1,
    precioReferencia: 14, demandaBase: 65,
  },
  electronica: {
    nombre: 'Ensamble electrónico', producto: 'placa', insumo: 'componentes', nace: 'C26',
    costeInsumo: 18, costeVariable: 5, costeTurno: 60, costeLote: 10, costeAlmacen: 0.4,
    precioReferencia: 55, demandaBase: 32,
  },
};

// Proveedores: siempre bots, 2 por sector, con precio, plazo y fiabilidad distintos.
export const PROVEEDORES = [
  { id: 'harinas-norte', sector: 'pan', nombre: 'Harinas Norte', factorPrecio: 1.00, plazo: 1, fiabilidad: 0.95 },
  { id: 'molino-sur', sector: 'pan', nombre: 'Molino Sur', factorPrecio: 0.90, plazo: 2, fiabilidad: 0.86 },
  { id: 'algodones-levante', sector: 'textil', nombre: 'Algodones Levante', factorPrecio: 1.00, plazo: 1, fiabilidad: 0.97 },
  { id: 'hilaturas-oeste', sector: 'textil', nombre: 'Hilaturas Oeste', factorPrecio: 0.88, plazo: 2, fiabilidad: 0.88 },
  { id: 'componentes-iberia', sector: 'electronica', nombre: 'Componentes Iberia', factorPrecio: 1.00, plazo: 1, fiabilidad: 0.98 },
  { id: 'chips-atlantico', sector: 'electronica', nombre: 'Chips Atlántico', factorPrecio: 0.85, plazo: 3, fiabilidad: 0.85 },
];

export const PRODUCCION = {
  tasaDefectosBase: 0.10,      // defectos sin control de calidad
  eficaciaControl: 0.9,        // fracción de defectos evitados con un 100 % de control
  costeControlPorPunto: 0.004, // coste por unidad y punto porcentual de control, × coste insumo
  probAveriaBase: 0.08,
  reduccionAveriaMax: 0.8,     // el mantenimiento máximo reduce la probabilidad un 80 %
  disponibilidadAveria: [0.35, 0.7],
  rendimientoMedio: 0.95,
};

// Parámetros editables por rol: rango, paso e inicial.
// `porSector` permite valores iniciales distintos según el sector.
export const PARAMETROS = {
  productor: {
    proveedor: { tipo: 'proveedor', etiqueta: 'Proveedor' },
    cantidadPedido: { tipo: 'entero', min: 10, max: 2000, paso: 5, etiqueta: 'Insumo por pedido', unidad: 'ud',
      porSector: { pan: 280, textil: 140, electronica: 70 } },
    puntoPedido: { tipo: 'entero', min: 0, max: 2000, paso: 5, etiqueta: 'Punto de pedido (stock mínimo)', unidad: 'ud',
      porSector: { pan: 200, textil: 100, electronica: 50 } },
    capacidad: { tipo: 'entero', min: 10, max: 400, paso: 5, etiqueta: 'Capacidad por turno', unidad: 'ud/turno',
      porSector: { pan: 80, textil: 40, electronica: 20 } },
    turnos: { tipo: 'entero', min: 1, max: 3, paso: 1, etiqueta: 'Turnos', unidad: '', inicial: 2 },
    tamanoLote: { tipo: 'entero', min: 5, max: 200, paso: 5, etiqueta: 'Tamaño de lote', unidad: 'ud',
      porSector: { pan: 20, textil: 10, electronica: 5 } },
    controlCalidad: { tipo: 'numero', min: 0, max: 100, paso: 5, etiqueta: 'Control de calidad', unidad: '%', inicial: 40 },
    precioVenta: { tipo: 'numero', min: 0.5, max: 300, paso: 0.1, etiqueta: 'Precio mayorista', unidad: '€',
      porSector: { pan: 3.6, textil: 11.5, electronica: 45 } },
    mantenimiento: { tipo: 'numero', min: 0, max: 200, paso: 5, etiqueta: 'Mantenimiento', unidad: '€/ronda',
      porSector: { pan: 15, textil: 25, electronica: 40 } },
  },
  distribuidor: {
    manejaPan: { tipo: 'bool', etiqueta: 'Maneja pan', inicial: true },
    manejaTextil: { tipo: 'bool', etiqueta: 'Maneja tela', inicial: true },
    manejaElectronica: { tipo: 'bool', etiqueta: 'Maneja placas', inicial: true },
    margen: { tipo: 'numero', min: 0, max: 60, paso: 1, etiqueta: 'Margen sobre compra', unidad: '%', inicial: 15 },
    camiones: { tipo: 'entero', min: 1, max: 10, paso: 1, etiqueta: 'Camiones', unidad: '', inicial: 3 },
    capacidadCamion: { tipo: 'entero', min: 20, max: 200, paso: 5, etiqueta: 'Capacidad por camión', unidad: 'ud', inicial: 60 },
    frecuencia: { tipo: 'entero', min: 1, max: 3, paso: 1, etiqueta: 'Entrega cada (rondas)', unidad: 'rondas', inicial: 1 },
    stockSeguridad: { tipo: 'entero', min: 0, max: 500, paso: 5, etiqueta: 'Stock de seguridad por producto', unidad: 'ud', inicial: 20 },
  },
  comprador: {
    sector: { tipo: 'sector', etiqueta: 'Sector', inicial: 'pan' },
    cantidad: { tipo: 'entero', min: 0, max: 500, paso: 1, etiqueta: 'Cantidad por ronda', unidad: 'ud',
      porSector: { pan: 40, textil: 20, electronica: 10 } },
    precioMax: { tipo: 'numero', min: 0.5, max: 400, paso: 0.1, etiqueta: 'Precio máximo aceptable', unidad: '€',
      porSector: { pan: 6.5, textil: 20, electronica: 80 } },
    prioridad: { tipo: 'opcion', opciones: ['precio', 'plazo', 'calidad'], etiqueta: 'Prioridad', inicial: 'precio' },
    distribuidorPreferido: { tipo: 'distribuidor', etiqueta: 'Distribuidor preferido', inicial: 'cualquiera' },
    toleranciaRetraso: { tipo: 'entero', min: 0, max: 3, paso: 1, etiqueta: 'Tolerancia a retrasos', unidad: 'rondas', inicial: 1 },
  },
  anfitrion: {
    duracionRonda: { tipo: 'entero', min: 30, max: 180, paso: 5, etiqueta: 'Duración de la ronda', unidad: 's', inicial: 60 },
    rondas: { tipo: 'entero', min: 5, max: 50, paso: 1, etiqueta: 'Número de rondas', unidad: '', inicial: 15 },
    semilla: { tipo: 'entero', min: 0, max: 2147483647, paso: 1, etiqueta: 'Semilla', unidad: '', inicial: 12345 },
    volatilidad: { tipo: 'numero', min: 0, max: 3, paso: 0.1, etiqueta: 'Volatilidad de la demanda', unidad: '×', inicial: 1 },
    averias: { tipo: 'bool', etiqueta: 'Averías aleatorias', inicial: true },
  },
};

export const DISTRIBUCION = {
  costeCamion: 15,        // € por camión y día de reparto (coste fijo)
  probRetrasoCamion: 0.06, // probabilidad base de que un camión llegue en la ronda siguiente
};

export const PLAZAS = {
  distribuidoresMax: 4,
  distribuidoresIniciales: 2,
  compradoresMax: 8,
  compradoresBot: 3, // comprador-1..3: siempre bots, uno por sector
};

export const MONTECARLO = {
  iteraciones: 1000,
  iteracionesMin: 200,
  iteracionesMax: 5000,
  horizonte: 5,
  umbralMargenP50: 0.05,  // +5 % del margen mediano
  umbralServicioPp: 3,    // +3 puntos porcentuales de nivel de servicio
  toleranciaP5: 0.02,     // el P5 no puede empeorar más de un 2 %
  bins: 16,
};

export const EUROSTAT = {
  base: 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/',
  geo: 'ES',
  meses: 36,
  cacheHoras: 24,
  claveCache: 'simlinpro-eurostat-v1',
};

// Series de referencia. `candidatos` se prueban en orden: el primero que
// responda con datos se usa y se anota en el panel del anfitrión.
export const EUROSTAT_SERIES = {
  produccion: {
    descripcion: 'Producción industrial mensual (ajustada por calendario, 2021=100)',
    candidatos: [
      { dataset: 'sts_inpr_m', filtros: { s_adj: 'CA', unit: 'I21', indic_bt: 'PRD' }, dimNace: 'nace_r2' },
      { dataset: 'sts_inpr_m', filtros: { s_adj: 'CA', unit: 'I21' }, dimNace: 'nace_r2' },
      { dataset: 'sts_inpr_m', filtros: { s_adj: 'CA' }, dimNace: 'nace_r21' },
    ],
  },
  precios: {
    descripcion: 'Precios industriales (mercado interior, 2021=100)',
    candidatos: [
      { dataset: 'sts_inpp_m', filtros: { s_adj: 'NSA', unit: 'I21', indic_bt: 'PRC_PRR_DOM' }, dimNace: 'nace_r2' },
      { dataset: 'sts_inpp_m', filtros: { s_adj: 'NSA', unit: 'I21' }, dimNace: 'nace_r2' },
      { dataset: 'sts_inpp_m', filtros: { s_adj: 'NSA' }, dimNace: 'nace_r21' },
    ],
  },
  ipca: {
    descripcion: 'IPCA general (ECOICOP v2, base 2025=100 desde enero de 2026)',
    candidatos: [
      // Nuevo dataset tras la migración a ECOICOP v2; el antiguo queda congelado.
      { dataset: 'prc_hicp_minr', filtros: { unit: 'I25', coicop18: 'TOTAL' } },
      { dataset: 'prc_hicp_minr', filtros: { coicop18: 'TOTAL' } },
      { dataset: 'prc_hicp_midx', filtros: { unit: 'I15', coicop: 'CP00' } },
    ],
  },
};

export const PALETA = {
  terreno: '#E8913A', terreno2: '#F2A24A', lateral: '#B8652A', agua: '#2F8FD8',
  nieve: '#F4F6F8', arbol: '#2F8FB8', carretera: '#8C7B6E',
  pan: '#F4B400', textil: '#D0479B', electronica: '#22B8CF',
  anfitrion: '#7D3CAA', distribuidor: '#5D6D7E', comprador: '#C0392B', proveedor: '#7F8C8D',
  cieloArriba: '#9FB3C8', cieloAbajo: '#F3EBDD',
};

export const BITACORA = {
  limiteBytes: 5 * 1024 * 1024,
};

/** Valor inicial de un parámetro (resuelve `porSector`). */
export function valorInicial(tipoRol, param, sector) {
  const def = PARAMETROS[tipoRol][param];
  if (def.porSector) return def.porSector[sector] ?? Object.values(def.porSector)[0];
  if (def.tipo === 'proveedor') return PROVEEDORES.find((p) => p.sector === sector)?.id;
  return def.inicial;
}

/** Parámetros iniciales completos de un rol. */
export function parametrosIniciales(tipoRol, sector) {
  const r = {};
  for (const p of Object.keys(PARAMETROS[tipoRol])) r[p] = valorInicial(tipoRol, p, sector);
  return r;
}
