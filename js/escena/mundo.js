// Escena 3D low-poly: diorama con terreno, montañas, lago, árboles y carreteras,
// los edificios de cada actor, etiquetas y animaciones impulsadas por eventos.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { PALETA, SECTORES, DATOS_SECTOR, PROVEEDORES } from '../config.js';
import * as E from './edificios.js';
import { Animador } from './animaciones.js';
import { inyectarEstilos, crearEtiqueta, crearBurbuja } from './etiquetas.js';

// ---------------- Distribución del diorama ----------------
const MITAD = 22;                                   // el tablero va de -22 a 22
const Z_LINEA = { pan: -10, textil: 0, electronica: 10 };
const R = (s) => Z_LINEA[s] + 3;                    // carretera de cada sector
const X_CRUCE = 5;                                  // carretera transversal (almacén en el cruce)
const Z_CRUCE = [-14, MITAD - 0.5];
const X_PROV = [-16, -18.5];
// El segundo proveedor de cada sector va delante de su carretera (no tapa al primero).
const Z_PROV = (s, i) => (i === 0 ? Z_LINEA[s] : R(s) + 3.2);
const X_FABRICA = -2.5;
const CINTA = [-13.4, -5.3];
const POS_DIST = [[9.5, -1.6, 1], [9.5, 7.4, 0.7], [9.5, -11, 0.7], [1.6, -4.3, 0.62]];
const SLOTS_CASA = (s) => [[13.5, Z_LINEA[s]], [17.5, Z_LINEA[s]], [13.5, R(s) + 3], [17.5, R(s) + 3], [20.6, Z_LINEA[s]]];
const POS_TORRE = [5, -17.2];
const LAGO = [16.8, -17.2];
const VISTA = { pos: new THREE.Vector3(46, 40, 46), objetivo: new THREE.Vector3(-0.5, 1.5, -0.5), zoom: 1 };

const NOMBRE_INSUMO = { pan: 'harina', textil: 'tela', electronica: 'componentes' };
const SUB_INSUMO = { pan: 'insumos para panadería', textil: 'algodón e hilos', electronica: 'chips y placas' };

/** PRNG local (decorado determinista, independiente del motor). */
function rngDecorado(semilla = 7) {
  let s = semilla >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function terreno(sombras) {
  const g = new THREE.Group();
  const azar = rngDecorado(11);
  const plano = new THREE.PlaneGeometry(MITAD * 2, MITAD * 2, 16, 16);
  plano.rotateX(-Math.PI / 2);
  const p = plano.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const borde = Math.abs(Math.abs(p.getX(i)) - MITAD) < 0.01 || Math.abs(Math.abs(p.getZ(i)) - MITAD) < 0.01;
    if (!borde) p.setY(i, (azar() - 0.5) * 0.12);
  }
  const facetado = plano.toNonIndexed();
  const colores = [];
  const c1 = new THREE.Color(PALETA.terreno);
  const c2 = new THREE.Color(PALETA.terreno2);
  for (let t = 0; t < facetado.attributes.position.count / 3; t++) {
    const c = c1.clone().lerp(c2, azar());
    for (let k = 0; k < 3; k++) colores.push(c.r, c.g, c.b);
  }
  facetado.setAttribute('color', new THREE.Float32BufferAttribute(colores, 3));
  facetado.computeVertexNormals();
  const suelo = new THREE.Mesh(facetado, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  suelo.receiveShadow = sombras;
  g.add(suelo);
  // Espesor visible del diorama (dos franjas).
  const lado = new THREE.Mesh(new THREE.BoxGeometry(MITAD * 2, 1.4, MITAD * 2), E.mat(PALETA.lateral));
  lado.position.y = -0.72;
  const base = new THREE.Mesh(new THREE.BoxGeometry(MITAD * 2 - 0.01, 0.6, MITAD * 2 - 0.01), E.mat('#9E5422'));
  base.position.y = -1.7;
  g.add(lado, base);
  return g;
}

function carreteras(movil) {
  const g = new THREE.Group();
  const m = E.mat(PALETA.carretera);
  const ancho = 2.2;
  for (const s of SECTORES) {
    const c = E.caja(MITAD * 2 - 0.6, 0.08, ancho, m, 0, 0.01, R(s));
    c.castShadow = false;
    g.add(c);
  }
  const largo = Z_CRUCE[1] - Z_CRUCE[0];
  const t = E.caja(ancho, 0.081, largo, m, X_CRUCE, 0.01, (Z_CRUCE[0] + Z_CRUCE[1]) / 2);
  t.castShadow = false;
  g.add(t);
  // Marcas viales discontinuas (InstancedMesh).
  const marcas = [];
  for (const s of SECTORES) {
    for (let x = -MITAD + 1; x < MITAD - 1; x += 1.7) if (Math.abs(x - X_CRUCE) > 1.6) marcas.push([x, R(s), 0]);
  }
  for (let z = Z_CRUCE[0] + 0.8; z < Z_CRUCE[1] - 0.5; z += 1.7) {
    if (SECTORES.every((s) => Math.abs(z - R(s)) > 1.6)) marcas.push([X_CRUCE, z, Math.PI / 2]);
  }
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.75, 0.02, 0.14), E.mat('#F7F1E6'), marcas.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  marcas.forEach(([x, z, r], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r);
    m4.compose(new THREE.Vector3(x, 0.1, z), q, new THREE.Vector3(1, 1, 1));
    im.setMatrixAt(i, m4);
  });
  g.add(im);
  if (!movil) {
    // Flechas de sentido pintadas cerca de cada fábrica.
    const geoF = new THREE.ConeGeometry(0.35, 0.8, 3);
    geoF.rotateZ(-Math.PI / 2);
    for (const s of SECTORES) {
      const f = new THREE.Mesh(geoF, E.mat(PALETA[s]));
      f.scale.y = 0.15;
      f.position.set(-8, 0.12, R(s) - 0.45);
      g.add(f);
    }
  }
  return g;
}

function montana(x, z, r, h, rotacion) {
  const g = new THREE.Group();
  const cono = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6, 2), E.mat('#D9782F'));
  // Facetas irregulares.
  const p = cono.geometry.attributes.position;
  const azar = rngDecorado(Math.round(x * 13 + z * 7));
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > -h / 2 + 0.01 && p.getY(i) < h / 2 - 0.01) {
      p.setX(i, p.getX(i) * (0.85 + azar() * 0.3));
      p.setZ(i, p.getZ(i) * (0.85 + azar() * 0.3));
    }
  }
  cono.geometry.computeVertexNormals();
  cono.position.y = h / 2;
  cono.castShadow = true;
  cono.receiveShadow = true;
  const nieve = new THREE.Mesh(new THREE.ConeGeometry(r * 0.36, h * 0.33, 6), E.mat(PALETA.nieve));
  nieve.position.y = h - (h * 0.33) / 2 + 0.03;
  g.add(cono, nieve);
  g.position.set(x, 0, z);
  g.rotation.y = rotacion;
  return g;
}

function lago() {
  const forma = new THREE.Shape();
  const pts = [[-4.6, 0.2], [-3.2, 3.4], [0.4, 4.2], [3.8, 3.0], [4.8, -0.4], [3.1, -3.9], [-0.8, -4.4], [-3.9, -2.6]];
  forma.moveTo(...pts[0]);
  for (const q of pts.slice(1)) forma.lineTo(...q);
  const geo = new THREE.ShapeGeometry(forma);
  geo.rotateX(-Math.PI / 2);
  const agua = new THREE.Mesh(geo, E.mat(PALETA.agua));
  agua.position.set(LAGO[0], 0.07, LAGO[1]);
  agua.receiveShadow = true;
  const orilla = new THREE.Mesh(geo, E.mat('#5DB0E8'));
  orilla.scale.set(1.1, 1, 1.1);
  orilla.position.set(LAGO[0], 0.05, LAGO[1]);
  const g = new THREE.Group();
  g.add(orilla, agua);
  return g;
}

/** ¿Está el punto (x, z) libre de carreteras, edificios y lago? */
function libre(x, z) {
  if (Math.abs(x) > MITAD - 1.2 || Math.abs(z) > MITAD - 1.2) return false;
  for (const s of SECTORES) {
    if (Math.abs(z - R(s)) < 2) return false;
    if (Math.abs(z - Z_LINEA[s]) < 3 && x < 1) return false; // proveedores, cinta y fábrica
    if (Math.abs(z - (R(s) + 3.2)) < 2.2 && x < -15) return false; // segundo proveedor
  }
  if (Math.abs(x - X_CRUCE) < 2.2 && z > Z_CRUCE[0] - 1) return false;
  for (const [dx, dz, e] of POS_DIST) if (Math.abs(x - dx) < 4 * e + 0.8 && Math.abs(z - dz) < 3.3 * e + 0.8) return false;
  for (const s of SECTORES) for (const [hx, hz] of SLOTS_CASA(s)) if (Math.abs(x - hx) < 2 && Math.abs(z - hz) < 1.9) return false;
  if (Math.hypot(x - LAGO[0], z - LAGO[1]) < 6) return false;
  if (Math.hypot(x - POS_TORRE[0], z - POS_TORRE[1]) < 3.4) return false;
  if (Math.hypot(x + 15, z + 17.5) < 6.2 || Math.hypot(x + 6.5, z + 19) < 4.3 || Math.hypot(x + 20, z + 15) < 3.2) return false;
  if (Math.abs(x - 20.3) < 1.8 && Math.abs(z - 6.3) < 1.6) return false;
  return true;
}

function arbolesYRocas(movil, sombras) {
  const g = new THREE.Group();
  const azar = rngDecorado(23);
  const n = movil ? 18 : 40;
  const pos = [];
  let intentos = 0;
  while (pos.length < n && intentos++ < 4000) {
    const x = (azar() * 2 - 1) * MITAD;
    const z = (azar() * 2 - 1) * MITAD;
    if (libre(x, z) && pos.every(([a, b]) => Math.hypot(a - x, b - z) > 1.7)) pos.push([x, z, 0.75 + azar() * 0.6]);
  }
  const copa = new THREE.InstancedMesh(new THREE.ConeGeometry(0.75, 2.1, 6), E.mat(PALETA.arbol), pos.length);
  const copa2 = new THREE.InstancedMesh(new THREE.ConeGeometry(0.55, 1.4, 6), E.mat('#3A9BC6'), pos.length);
  const tronco = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.15, 0.6, 5), E.mat('#7A4E2D'), pos.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  pos.forEach(([x, z, s], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), azar() * 6);
    m4.compose(new THREE.Vector3(x, 0.3 * s, z), q, new THREE.Vector3(s, s, s));
    tronco.setMatrixAt(i, m4);
    m4.compose(new THREE.Vector3(x, (0.6 + 1.05) * s, z), q, new THREE.Vector3(s, s, s));
    copa.setMatrixAt(i, m4);
    m4.compose(new THREE.Vector3(x, (0.6 + 1.9) * s, z), q, new THREE.Vector3(s, s, s));
    copa2.setMatrixAt(i, m4);
  });
  for (const m of [copa, copa2, tronco]) { m.castShadow = sombras; m.receiveShadow = sombras; }
  g.add(copa, copa2, tronco);
  // Rocas blancas facetadas.
  const rocas = [[-9.5, -14.5, 0.9], [-1.5, -20, 0.8], [11.5, -19.5, 1.1], [21, -9, 0.7], [11, -14.2, 0.6], [-21, -6.5, 0.7], [2.5, -12.5, 0.55], [20.5, -14, 0.9]];
  const roca = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), E.mat(PALETA.nieve), rocas.length);
  rocas.forEach(([x, z, s], i) => {
    q.setFromEuler(new THREE.Euler(azar(), azar() * 6, azar()));
    m4.compose(new THREE.Vector3(x, s * 0.45, z), q, new THREE.Vector3(s, s * 0.8, s));
    roca.setMatrixAt(i, m4);
  });
  roca.castShadow = sombras;
  g.add(roca);
  return g;
}

function nubes() {
  const g = new THREE.Group();
  const m = E.mat('#FFFFFF', { transparent: true, opacity: 0.92 });
  const geo = new THREE.IcosahedronGeometry(1, 0);
  for (const [x, y, z, s] of [[-26, 15, -8, 1.6], [-10, 17, -28, 1.3], [14, 16, -30, 1.4]]) {
    const n = new THREE.Group();
    for (const [dx, dy, ds] of [[0, 0, 1.3], [1.6, -0.2, 1], [-1.5, -0.3, 0.9], [0.6, 0.5, 0.8]]) {
      const b = new THREE.Mesh(geo, m);
      b.position.set(dx * s, dy * s, 0);
      b.scale.set(ds * s * 1.3, ds * s * 0.7, ds * s);
      n.add(b);
    }
    n.position.set(x, y, z);
    g.add(n);
  }
  return g;
}

/**
 * Crea la escena dentro de `contenedor`.
 * @param {HTMLElement} contenedor
 * @param {{movil?: boolean, sombras?: boolean, debug?: boolean, actores?: Array, proveedores?: Array, alSeleccionar?: Function}} opciones
 */
export async function crearEscena(contenedor, opciones = {}) {
  const movil = Boolean(opciones.movil);
  const sombras = opciones.sombras ?? !movil;
  inyectarEstilos();
  if (getComputedStyle(contenedor).position === 'static') contenedor.style.position = 'relative';
  contenedor.style.background = `linear-gradient(180deg, ${PALETA.cieloArriba} 0%, #D9DFE3 55%, ${PALETA.cieloAbajo} 100%)`;
  contenedor.style.overflow = 'hidden';

  const renderer = new THREE.WebGLRenderer({ antialias: !movil, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, movil ? 1.5 : 2));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = sombras;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.setAttribute('aria-label', 'Escena 3D de las líneas de producción');
  contenedor.appendChild(renderer.domElement);

  const etiquetasRenderer = new CSS2DRenderer();
  Object.assign(etiquetasRenderer.domElement.style, { position: 'absolute', top: '0', left: '0', pointerEvents: 'none' });
  contenedor.appendChild(etiquetasRenderer.domElement);

  const escena = new THREE.Scene();
  escena.fog = new THREE.Fog('#E9E2D6', 75, 150);

  const camara = new THREE.OrthographicCamera(-30, 30, 20, -20, 0.1, 300);
  camara.position.copy(VISTA.pos);
  camara.lookAt(VISTA.objetivo);

  // Luces: hemisférica + direccional cálida.
  escena.add(new THREE.HemisphereLight('#DCE8F5', '#B8743A', 1.35));
  const sol = new THREE.DirectionalLight('#FFE2B8', 2.2);
  sol.position.set(-18, 38, 14);
  sol.castShadow = sombras;
  if (sombras) {
    sol.shadow.mapSize.set(2048, 2048);
    Object.assign(sol.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 100 });
    sol.shadow.bias = -0.0008;
    sol.shadow.normalBias = 0.02;
    sol.shadow.radius = 3;
  }
  escena.add(sol);

  escena.add(terreno(sombras), carreteras(movil), lago(), arbolesYRocas(movil, sombras));
  for (const [x, z, r, h, rot] of [[-15, -17.5, 5.6, 10, 0.2], [-6.5, -19, 3.8, 6.8, 0.9], [-20, -15, 2.6, 4.4, 0.4], [-0.5, -20.3, 2.2, 3.6, 1.3]]) {
    escena.add(montana(x, z, r, h, rot));
  }
  if (!movil) escena.add(nubes());

  const animador = new Animador(escena, { movil });
  const entidades = new Map();      // id -> { grupo, pos, ancla, alto, etiqueta, info }
  const seleccionables = [];
  const alPulsar = (id) => { opciones.alSeleccionar?.(id); api.enfocar(id); };

  function registrar(id, grupo, info, ancla, x, z) {
    grupo.position.set(x, 0, z);
    E.marcar(grupo, id);
    escena.add(grupo);
    seleccionables.push(grupo);
    const alto = grupo.userData.alto ?? 3;
    const etiqueta = crearEtiqueta({ id, ...info }, alPulsar);
    etiqueta.objeto.position.set(x, alto + 0.9, z);
    escena.add(etiqueta.objeto);
    const ent = { id, grupo, pos: new THREE.Vector3(x, 0, z), ancla, alto, etiqueta, info: { id, ...info } };
    entidades.set(id, ent);
    return ent;
  }

  // ---------- Proveedores ----------
  const proveedores = opciones.proveedores?.length ? opciones.proveedores : PROVEEDORES;
  for (const s of SECTORES) {
    proveedores.filter((p) => p.sector === s).slice(0, 2).forEach((p, i) => {
      const g = s === 'pan' ? E.molino() : s === 'textil' ? E.naveAlgodon() : E.naveComponentes();
      if (i === 1) { g.scale.setScalar(0.72); g.userData.alto = (g.userData.alto ?? 3) * 0.72; }
      if (i === 1 && s !== 'pan') g.rotation.y = Math.PI; // mira a su carretera
      const ent = registrar(p.id, g, { tipo: 'proveedor', sector: s, nombre: p.nombre, subtitulo: i === 0 ? `Proveedor · ${NOMBRE_INSUMO[s]} · ${SUB_INSUMO[s]}` : `Proveedor · ${NOMBRE_INSUMO[s]}` },
        { tipo: 's', s, x: X_PROV[i] }, X_PROV[i], Z_PROV(s, i));
      if (s === 'pan') {
        g.rotation.y = Math.PI / 4;
        animador.registrarRotor(g.userData.aspas, i === 0 ? 1.1 : 0.8);
      }
      ent.info.controlador = 'bot';
      ent.etiqueta.actualizar(ent.info);
    });
    // Cinta transportadora proveedor → fábrica.
    const largo = CINTA[1] - CINTA[0];
    const c = E.cinta(largo);
    c.position.set((CINTA[0] + CINTA[1]) / 2, 0, Z_LINEA[s]);
    escena.add(c);
    const y = c.userData.altoCinta + 0.22;
    animador.registrarCinta(s, new THREE.Vector3(CINTA[0] + 0.3, y, Z_LINEA[s]), new THREE.Vector3(CINTA[1] + 0.2, y, Z_LINEA[s]));
  }

  // ---------- Torre del anfitrión ----------
  const gTorre = E.torre();
  const torre = registrar('anfitrion', gTorre, { tipo: 'anfitrion', nombre: 'Anfitrión · servidor', subtitulo: 'métricas · Monte Carlo · propuestas', controlador: 'jugador', alias: 'anfitrión' },
    { tipo: 'c', z: Z_CRUCE[0] }, POS_TORRE[0], POS_TORRE[1]);
  const emisor = gTorre.userData.emisor.clone().add(torre.pos);

  // ---------- Decorado: puesto de mercado y casas ----------
  const puesto = E.puestoMercado();
  puesto.position.set(20.3, 0, 6.3);
  puesto.rotation.y = -Math.PI / 2;
  escena.add(puesto);
  for (const [x, z, c] of [[-9, 17.5, '#2F7FC0'], [13.8, 19.6, '#2F7FC0'], [20.4, -4.6, '#3A8FD0']]) {
    const d = E.casaDecorativa(c);
    d.position.set(x, 0, z);
    escena.add(d);
  }

  // ---------- Actores dinámicos ----------
  const slotsUsados = Object.fromEntries(SECTORES.map((s) => [s, 0]));
  let nCasas = 0;
  function crearActor(a) {
    if (entidades.has(a.id)) return entidades.get(a.id);
    if (a.tipo === 'productor') {
      const s = a.sector;
      const g = s === 'pan' ? E.panaderia() : s === 'textil' ? E.naveTextil() : E.naveElectronica();
      const ent = registrar(a.id, g, { ...a, nombre: a.nombre ?? `Productor · ${DATOS_SECTOR[s].nombre}` }, { tipo: 's', s, x: X_FABRICA }, X_FABRICA, Z_LINEA[s]);
      if (g.userData.flash) animador.registrarFlash(a.id, g.userData.flash);
      if (g.userData.chimenea) animador.registrarChimenea(a.id, g.userData.chimenea.clone().add(ent.pos));
      return ent;
    }
    if (a.tipo === 'distribuidor') {
      const n = Math.max(1, Number(/(\d+)$/.exec(a.id)?.[1] ?? 1));
      const [x, z, esc] = POS_DIST[Math.min(n, POS_DIST.length) - 1];
      const g = E.almacen(esc);
      g.rotation.y = x > X_CRUCE ? 0 : 0;
      return registrar(a.id, g, { ...a, subtitulo: 'compra · vende · entrega' }, { tipo: 'c', z }, x, z);
    }
    if (a.tipo === 'comprador') {
      const s = SECTORES.includes(a.sector) ? a.sector : 'pan';
      let slots = SLOTS_CASA(s);
      let i = slotsUsados[s]++;
      if (i >= slots.length) { // sector lleno: busca hueco en otro
        const otro = SECTORES.find((k) => slotsUsados[k] < SLOTS_CASA(k).length) ?? s;
        slots = SLOTS_CASA(otro);
        i = slotsUsados[otro]++ % slots.length;
      }
      const [x, z] = slots[i];
      const sectorRoad = SECTORES.reduce((a2, k) => (Math.abs(R(k) - z) < Math.abs(R(a2) - z) ? k : a2), s);
      const g = E.casa(nCasas++);
      if (z > R(sectorRoad)) g.rotation.y = Math.PI; // mira a la carretera
      return registrar(a.id, g, { ...a }, { tipo: 's', s: sectorRoad, x }, x, z);
    }
    return null;
  }
  for (const a of opciones.actores ?? []) crearActor(a);

  // ---------- Rutas ----------
  const Y_CAMION = 0.09;
  const P = (x, z) => new THREE.Vector3(x, Y_CAMION, z);
  function ruta(desde, hasta) {
    const a = entidades.get(desde)?.ancla;
    const b = entidades.get(hasta)?.ancla;
    if (!a || !b) return null;
    const pts = [];
    if (a.tipo === 's') pts.push(P(a.x, R(a.s))); else pts.push(P(X_CRUCE, a.z));
    if (a.tipo === 's' && b.tipo === 's' && a.s === b.s) {
      pts.push(P(b.x, R(b.s)));
    } else {
      if (a.tipo === 's') pts.push(P(X_CRUCE, R(a.s)));
      if (b.tipo === 's') { pts.push(P(X_CRUCE, R(b.s))); pts.push(P(b.x, R(b.s))); } else pts.push(P(X_CRUCE, b.z));
    }
    // Carril: desplaza ligeramente según el sentido para que no se solapen.
    return pts;
  }

  // ---------- Bucle, cámara y controles ----------
  const controles = new OrbitControls(camara, renderer.domElement);
  Object.assign(controles, {
    enableDamping: true, dampingFactor: 0.08, minZoom: 0.6, maxZoom: 4.5,
    minPolarAngle: 0.35, maxPolarAngle: 1.22, rotateSpeed: 0.5, zoomSpeed: 0.8, panSpeed: 0.6,
  });
  controles.target.copy(VISTA.objetivo);
  controles.addEventListener('change', () => {
    controles.target.x = THREE.MathUtils.clamp(controles.target.x, -MITAD, MITAD);
    controles.target.z = THREE.MathUtils.clamp(controles.target.z, -MITAD, MITAD);
    controles.target.y = THREE.MathUtils.clamp(controles.target.y, 0, 6);
  });
  controles.update();

  let transicion = null;
  function animarCamara(objetivo, posicion, zoom) {
    transicion = {
      t: 0, dur: 0.7,
      o0: controles.target.clone(), o1: objetivo.clone(),
      p0: camara.position.clone(), p1: posicion.clone(),
      z0: camara.zoom, z1: zoom,
    };
  }

  function redimensionar() {
    const w = Math.max(1, contenedor.clientWidth);
    const h = Math.max(1, contenedor.clientHeight);
    const aspecto = w / h;
    const mitadAlto = Math.max(21, 32 / aspecto);
    camara.left = -mitadAlto * aspecto;
    camara.right = mitadAlto * aspecto;
    camara.top = mitadAlto;
    camara.bottom = -mitadAlto;
    camara.updateProjectionMatrix();
    renderer.setSize(w, h);
    etiquetasRenderer.setSize(w, h);
  }
  const observador = new ResizeObserver(redimensionar);
  observador.observe(contenedor);
  redimensionar();

  // Selección por clic (sin arrastre).
  const raycaster = new THREE.Raycaster();
  let abajo = null;
  const onDown = (e) => { abajo = { x: e.clientX, y: e.clientY }; };
  const onUp = (e) => {
    if (!abajo || Math.hypot(e.clientX - abajo.x, e.clientY - abajo.y) > 6) { abajo = null; return; }
    abajo = null;
    const r = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camara);
    const hit = raycaster.intersectObjects(seleccionables, true)[0];
    const id = hit?.object.userData.actorId;
    if (id) alPulsar(id);
  };
  renderer.domElement.addEventListener('pointerdown', onDown);
  renderer.domElement.addEventListener('pointerup', onUp);

  // FPS
  let fpsMedio = 60;
  let frames = 0;
  let acumuladoFps = 0;
  let divFps = null;
  if (opciones.debug) {
    divFps = document.createElement('div');
    divFps.className = 'sl-fps';
    contenedor.appendChild(divFps);
  }

  const burbujas = [];
  let duracionFase = 5000;
  let escalonado = 0;
  const roturas = new Set();

  let ultimoT = performance.now();
  renderer.setAnimationLoop(() => {
    const ahoraMs = performance.now();
    const dt = Math.min(0.1, (ahoraMs - ultimoT) / 1000);
    ultimoT = ahoraMs;
    frames++;
    acumuladoFps += dt;
    if (acumuladoFps >= 0.5) {
      const f = frames / acumuladoFps;
      fpsMedio = fpsMedio * 0.7 + f * 0.3;
      frames = 0;
      acumuladoFps = 0;
      if (divFps) divFps.textContent = `${Math.round(f)} FPS`;
    }
    if (transicion) {
      transicion.t += dt;
      const k = Math.min(1, transicion.t / transicion.dur);
      const s = k * k * (3 - 2 * k);
      controles.target.lerpVectors(transicion.o0, transicion.o1, s);
      camara.position.lerpVectors(transicion.p0, transicion.p1, s);
      camara.zoom = transicion.z0 + (transicion.z1 - transicion.z0) * s;
      camara.updateProjectionMatrix();
      if (k >= 1) transicion = null;
    }
    controles.update();
    animador.actualizar(dt);
    const ahora = animador.tiempo;
    for (let i = burbujas.length - 1; i >= 0; i--) {
      if (ahora > burbujas[i].hasta) { escena.remove(burbujas[i].obj); burbujas[i].obj.element.remove(); burbujas.splice(i, 1); }
    }
    renderer.render(escena, camara);
    etiquetasRenderer.render(escena, camara);
  });

  function burbuja(id, texto) {
    const ent = entidades.get(id);
    if (!ent || burbujas.length > 24) return;
    const b = crearBurbuja(texto);
    b.position.set(ent.pos.x, ent.alto + 2.4, ent.pos.z);
    escena.add(b);
    burbujas.push({ obj: b, hasta: animador.tiempo + 2.3 });
  }

  const api = {
    aplicarEvento(evento) {
      const d = evento?.datos ?? {};
      switch (evento?.tipo) {
        case 'FASE':
          escalonado = 0;
          if (d.fase === 'decision') {
            for (const id of roturas) entidades.get(id)?.etiqueta.estado({ rotura: false });
            roturas.clear();
          }
          break;
        case 'CAMION': {
          const pts = ruta(d.desde, d.hasta);
          if (!pts) break;
          const retraso = Math.min(duracionFase * 0.4, escalonado * 260);
          escalonado++;
          animador.lanzarCamion(pts, {
            sector: d.sector, ruta: d.ruta, cantidad: d.cantidad,
            duracion: Math.max(1200, duracionFase * 0.85 - retraso) * (d.retrasado ? 1.15 : 1), retraso,
          });
          break;
        }
        case 'PRODUCCION': {
          if (!(d.cantidad > 0)) break;
          const n = Math.max(2, Math.min(24, Math.round(d.lotes ?? d.cantidad / 10)));
          animador.produccion(d.sector, { n, duracion: duracionFase, throughput: d.throughput });
          animador.humo(d.actorId ?? `productor-${d.sector}`, duracionFase / 1000 + 1.5);
          break;
        }
        case 'AVERIA': {
          const id = d.actorId ?? `productor-${d.sector}`;
          animador.averia(id, Boolean(d.activa));
          entidades.get(id)?.etiqueta.estado({ averia: Boolean(d.activa) });
          if (d.activa) burbuja(id, '🔧 Avería');
          break;
        }
        case 'ROTURA': {
          const id = d.actorId ?? `productor-${d.sector}`;
          entidades.get(id)?.etiqueta.estado({ rotura: d.activa !== false });
          if (d.activa !== false) roturas.add(id); else roturas.delete(id);
          break;
        }
        case 'RETRASO': burbuja(d.actorId, '⏱ Retraso'); break;
        case 'CANCELACION': burbuja(d.actorId, '✖ Pedido cancelado'); break;
        case 'PEDIDO_INSUMO': burbuja(d.actorId, '📦 Pedido de insumo'); break;
        case 'FALTANTE_INSUMO': burbuja(d.actorId, '⚠ Falta insumo'); break;
        case 'SIN_OFERTA': burbuja(d.actorId, '✖ Sin oferta'); break;
        case 'PROPUESTA_ENVIADA': {
          const ent = entidades.get(d.actorId);
          animador.pulso(emisor, ent ? new THREE.Vector3(ent.pos.x, ent.alto + 0.4, ent.pos.z) : null);
          break;
        }
        default: break; // tipos desconocidos: se ignoran
      }
    },
    actualizarActores(lista = []) {
      for (const a of lista) {
        const ent = entidades.get(a.id) ?? crearActor(a);
        if (!ent) continue;
        Object.assign(ent.info, a);
        ent.etiqueta.actualizar(ent.info);
        if (a.averiado !== undefined && ent.info.tipo === 'productor') {
          animador.averia(a.id, Boolean(a.averiado));
          ent.etiqueta.estado({ averia: Boolean(a.averiado) });
        }
        if (a.rotura !== undefined) {
          ent.etiqueta.estado({ rotura: Boolean(a.rotura) });
          if (a.rotura) roturas.add(a.id); else roturas.delete(a.id);
        }
      }
    },
    fijarDuracionFase(ms) { if (Number.isFinite(ms) && ms > 0) duracionFase = ms; },
    vistaIsometrica() { animarCamara(VISTA.objetivo, VISTA.pos, VISTA.zoom); },
    enfocar(id) {
      const ent = entidades.get(id);
      if (!ent) return;
      const objetivo = new THREE.Vector3(ent.pos.x, 1, ent.pos.z);
      const desplazamiento = camara.position.clone().sub(controles.target);
      animarCamara(objetivo, objetivo.clone().add(desplazamiento), Math.max(camara.zoom, 2.2));
    },
    get fps() { return Math.round(fpsMedio); },
    get entidades() { return [...entidades.keys()]; },
    get camionesActivos() { return animador.camionesActivos; },
    destruir() {
      renderer.setAnimationLoop(null);
      observador.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      controles.dispose();
      escena.traverse((o) => { if (o.isMesh || o.isLine) o.geometry?.dispose?.(); });
      renderer.dispose();
      renderer.domElement.remove();
      etiquetasRenderer.domElement.remove();
      divFps?.remove();
    },
  };
  return api;
}
