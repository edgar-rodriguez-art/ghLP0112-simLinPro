// Edificios low-poly: proveedores, fábricas, almacén, casas, puesto de mercado y torre.
// Todos miran hacia +z (hacia su carretera). Geometrías y materiales compartidos.
import * as THREE from 'three';
import { PALETA } from '../config.js';

const cacheMat = new Map();
const cacheGeo = new Map();

/** Material Lambert facetado compartido por color. */
export function mat(color, opciones = {}) {
  const clave = `${color}|${JSON.stringify(opciones)}`;
  if (!cacheMat.has(clave)) cacheMat.set(clave, new THREE.MeshLambertMaterial({ color, flatShading: true, ...opciones }));
  return cacheMat.get(clave);
}

function geo(clave, crear) {
  if (!cacheGeo.has(clave)) cacheGeo.set(clave, crear());
  return cacheGeo.get(clave);
}

export const geoCaja = () => geo('caja', () => new THREE.BoxGeometry(1, 1, 1));

/** Caja de tamaño (w, h, d) apoyada en y = base. */
export function caja(w, h, d, material, x = 0, base = 0, z = 0) {
  const m = new THREE.Mesh(geoCaja(), material);
  m.scale.set(w, h, d);
  m.position.set(x, base + h / 2, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Tejado a dos aguas: prisma triangular de ancho w (x), altura h y fondo d (z). */
export function tejado(w, h, d, material, base = 0, sobresale = 0.25) {
  const g = geo(`tejado|${w}|${h}|${d}|${sobresale}`, () => {
    const s = new THREE.Shape();
    const a = w / 2 + sobresale;
    s.moveTo(-a, 0); s.lineTo(a, 0); s.lineTo(0, h); s.lineTo(-a, 0);
    const e = new THREE.ExtrudeGeometry(s, { depth: d + sobresale * 2, bevelEnabled: false });
    e.translate(0, 0, -(d + sobresale * 2) / 2);
    return e;
  });
  const m = new THREE.Mesh(g, material);
  m.position.y = base;
  m.castShadow = true;
  return m;
}

/** Tejado en diente de sierra (n dientes a lo largo de x). */
function dienteSierra(w, h, d, n, material, base) {
  const g = geo(`sierra|${w}|${h}|${d}|${n}`, () => {
    const s = new THREE.Shape();
    const seg = w / n;
    s.moveTo(-w / 2, 0);
    for (let i = 0; i < n; i++) {
      s.lineTo(-w / 2 + (i + 1) * seg, h);
      s.lineTo(-w / 2 + (i + 1) * seg, i === n - 1 ? 0 : 0.12);
    }
    s.lineTo(-w / 2, 0);
    const e = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
    e.translate(0, 0, -d / 2);
    return e;
  });
  const m = new THREE.Mesh(g, material);
  m.position.y = base;
  m.castShadow = true;
  return m;
}

function cilindro(rArriba, rAbajo, h, segs, material, x = 0, base = 0, z = 0) {
  const g = geo(`cil|${rArriba}|${rAbajo}|${h}|${segs}`, () => new THREE.CylinderGeometry(rArriba, rAbajo, h, segs));
  const m = new THREE.Mesh(g, material);
  m.position.set(x, base + h / 2, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Material propio (no compartido) para poder parpadear en rojo con averías. */
function matPropio(color) {
  return new THREE.MeshLambertMaterial({ color, flatShading: true, emissive: 0x000000 });
}

// ---------------- Proveedores ----------------

export function molino() {
  const g = new THREE.Group();
  g.add(caja(3, 0.3, 3, mat('#CDBBA4'), 0, 0, 0));
  g.add(cilindro(0.85, 1.35, 3.6, 8, mat('#EFE6D8'), 0, 0.3, 0));
  const techo = new THREE.Mesh(geo('cono-molino', () => new THREE.ConeGeometry(1.15, 1.3, 8)), mat('#B5532C'));
  techo.position.y = 4.55;
  techo.castShadow = true;
  g.add(techo);
  // Aspas: grupo que gira sobre su eje z local, orientado hacia la cámara.
  const aspas = new THREE.Group();
  aspas.position.set(0, 3.7, 1.05);
  const matAspa = mat('#FBF7EF');
  for (let i = 0; i < 4; i++) {
    const brazo = new THREE.Group();
    const a = caja(0.42, 2.4, 0.06, matAspa, 0, 0.25, 0);
    brazo.add(a);
    brazo.rotation.z = (i * Math.PI) / 2;
    aspas.add(brazo);
  }
  aspas.add(cilindro(0.16, 0.16, 0.3, 6, mat('#6B4A33'), 0, -0.15, 0));
  aspas.children.at(-1).rotation.x = Math.PI / 2;
  g.add(aspas);
  // Sacos de harina
  g.add(caja(0.6, 0.45, 0.45, mat('#F2E3C6'), 1.3, 0.3, 1.0));
  g.add(caja(0.6, 0.45, 0.45, mat('#E9D5AE'), 1.3, 0.75, 1.0));
  g.userData.aspas = aspas;
  g.userData.alto = 5.3;
  return g;
}

export function naveAlgodon() {
  const g = new THREE.Group();
  g.add(caja(3.6, 1.9, 2.8, mat('#D8CFC2'), 0, 0, 0));
  g.add(tejado(3.6, 1.2, 2.8, mat('#7B4F9E'), 1.9));
  const matBala = mat('#F7F5F0');
  for (const [x, z, y] of [[2.4, 0.6, 0], [2.4, -0.4, 0], [3.2, 0.1, 0], [2.8, 0.1, 0.8]]) {
    const b = cilindro(0.38, 0.38, 0.75, 7, matBala, x, y, z);
    g.add(b);
  }
  g.add(caja(0.9, 1.2, 0.08, mat('#5A4A3A'), 0, 0, 1.43));
  g.userData.alto = 3.4;
  return g;
}

export function naveComponentes() {
  const g = new THREE.Group();
  g.add(caja(3.8, 1.8, 3.0, mat('#2E5C7A'), 0, 0, 0));
  g.add(caja(3.9, 0.15, 3.1, mat('#244A63'), 0, 1.8, 0));
  const verde = mat('#3FBF5F');
  for (const x of [-0.9, 0.5]) {
    const p = caja(1.1, 0.08, 2.2, verde, x, 2.0, 0);
    p.rotation.x = -0.25;
    g.add(p);
  }
  g.add(cilindro(0.12, 0.12, 1.4, 6, mat('#9AA5AE'), 1.5, 1.9, -1.0));
  for (const x of [2.6, 3.1]) g.add(caja(0.45, 0.45, 0.45, mat('#22B8CF'), x, 0, 0.9));
  g.userData.alto = 3.2;
  return g;
}

// ---------------- Fábricas ----------------

export function panaderia() {
  const g = new THREE.Group();
  const cuerpo = matPropio('#F1E3C8');
  const techo = matPropio('#C8372D');
  g.add(caja(4.6, 2.3, 3.6, cuerpo, 0, 0, 0));
  g.add(tejado(4.6, 1.6, 3.6, techo, 2.3));
  g.add(caja(0.7, 2.2, 0.7, mat('#8B4A2B'), 1.3, 2.6, -0.6));
  g.add(caja(1.0, 1.3, 0.08, mat('#6B4A33'), -0.9, 0, 1.83));
  for (const x of [0.6, 1.6]) g.add(caja(0.6, 0.6, 0.08, mat('#FFE9A8'), x, 1.0, 1.83));
  // Cajas de pan delante
  g.add(caja(0.6, 0.45, 0.6, mat('#C89A5A'), 2.9, 0, 1.2));
  g.add(caja(0.6, 0.45, 0.6, mat('#B88848'), 2.9, 0.45, 1.2));
  g.userData.chimenea = new THREE.Vector3(1.3, 4.9, -0.6);
  g.userData.flash = [cuerpo, techo];
  g.userData.alto = 4.9;
  return g;
}

export function naveTextil() {
  const g = new THREE.Group();
  const cuerpo = matPropio('#DCCDEB');
  const techo = matPropio('#B04DB9');
  g.add(caja(4.8, 2.2, 3.6, cuerpo, 0, 0, 0));
  g.add(dienteSierra(4.8, 1.0, 3.6, 4, techo, 2.2));
  g.add(caja(1.1, 1.4, 0.08, mat('#5B3B66'), -1.2, 0, 1.83));
  // Rollos de tela
  const rollo = mat('#D0479B');
  for (const [x, z] of [[3.1, 0.9], [3.1, 0.2]]) {
    const r = cilindro(0.3, 0.3, 1.1, 7, rollo, x, 0.3, z);
    r.rotation.z = Math.PI / 2;
    r.position.y = 0.3;
    g.add(r);
  }
  g.userData.flash = [cuerpo, techo];
  g.userData.alto = 3.6;
  return g;
}

export function naveElectronica() {
  const g = new THREE.Group();
  const cuerpo = matPropio('#C9D2DA');
  const techo = matPropio('#AEB9C3');
  g.add(caja(4.8, 2.4, 3.8, cuerpo, 0, 0, 0));
  g.add(caja(4.9, 0.15, 3.9, techo, 0, 2.4, 0));
  const panel = mat('#1F3F8F');
  for (let i = 0; i < 4; i++) {
    const p = caja(0.8, 0.06, 2.6, panel, -1.65 + i * 1.1, 2.7, 0);
    p.rotation.z = 0.35;
    g.add(p);
  }
  g.add(caja(1.3, 1.5, 0.08, mat('#3E5566'), 0.9, 0, 1.93));
  g.add(caja(2.6, 0.5, 0.08, mat('#8FD9E6'), -0.9, 1.3, 1.93));
  g.userData.flash = [cuerpo, techo];
  g.userData.alto = 3.6;
  return g;
}

// ---------------- Distribución y compradores ----------------

export function almacen(escala = 1) {
  const g = new THREE.Group();
  g.add(caja(5.6, 2.6, 4.4, mat('#5D6D7E'), 0, 0, 0));
  g.add(tejado(5.6, 1.4, 4.4, mat('#3F4C59'), 2.6));
  const puerta = mat('#2B333B');
  for (const x of [-1.8, 0, 1.8]) g.add(caja(1.3, 1.9, 0.08, puerta, x, 0, 2.23));
  // Cajas apiladas
  const carton = mat('#B08A5C');
  g.add(caja(0.8, 0.7, 0.8, carton, 3.4, 0, 1.5));
  g.add(caja(0.8, 0.7, 0.8, mat('#9C7A50'), 3.4, 0.7, 1.5));
  g.add(caja(0.8, 0.7, 0.8, carton, 3.4, 0, 0.5));
  g.scale.setScalar(escala);
  g.userData.alto = 4.2 * escala;
  return g;
}

export function casa(variante = 0) {
  const g = new THREE.Group();
  const paredes = ['#F4ECE1', '#EDE3D3', '#F2E8DA'][variante % 3];
  g.add(caja(2.0, 1.4, 1.8, mat(paredes), 0, 0, 0));
  g.add(tejado(2.0, 0.95, 1.8, mat(PALETA.comprador), 1.4, 0.18));
  g.add(caja(0.45, 0.8, 0.06, mat('#7A4A35'), -0.4, 0, 0.93));
  g.add(caja(0.45, 0.4, 0.06, mat('#9FD3F0'), 0.45, 0.6, 0.93));
  g.userData.alto = 2.6;
  return g;
}

export function casaDecorativa(color = '#2F7FC0') {
  const g = new THREE.Group();
  g.add(caja(1.8, 1.3, 1.7, mat('#F0F2F4'), 0, 0, 0));
  g.add(tejado(1.8, 0.9, 1.7, mat(color), 1.3, 0.15));
  return g;
}

export function puestoMercado() {
  const g = new THREE.Group();
  g.add(caja(2.2, 0.8, 1.2, mat('#C9A27A'), 0, 0, 0));
  const poste = mat('#7A5A3A');
  for (const [x, z] of [[-1, -0.5], [1, -0.5], [-1, 0.5], [1, 0.5]]) g.add(caja(0.1, 1.8, 0.1, poste, x, 0, z));
  for (let i = 0; i < 5; i++) {
    const t = caja(0.44, 0.08, 1.5, mat(i % 2 ? '#F7F3EC' : PALETA.comprador), -0.88 + i * 0.44, 1.8, 0);
    t.rotation.x = 0.25;
    g.add(t);
  }
  for (const [x, c] of [[-0.6, PALETA.pan], [0, PALETA.textil], [0.6, PALETA.electronica]]) g.add(caja(0.35, 0.3, 0.35, mat(c), x, 0.8, 0));
  g.userData.alto = 2.3;
  return g;
}

export function torre() {
  const g = new THREE.Group();
  g.add(caja(3.2, 0.5, 3.2, mat('#C5CCD3'), 0, 0, 0));
  g.add(caja(1.4, 0.9, 1.0, mat('#B4BCC4'), 2.4, 0, 0.6));
  g.add(cilindro(0.55, 1.05, 6.2, 6, mat('#F1F3F5'), 0, 0.5, 0));
  g.add(cilindro(1.35, 1.0, 0.5, 8, mat('#5E2D86'), 0, 6.7, 0));
  g.add(cilindro(1.25, 1.35, 1.0, 8, mat(PALETA.anfitrion), 0, 7.2, 0));
  g.add(cilindro(1.45, 1.25, 0.35, 8, mat('#5E2D86'), 0, 8.2, 0));
  g.add(cilindro(0.06, 0.08, 1.8, 5, mat('#DDE2E6'), 0, 8.55, 0));
  const punta = new THREE.Mesh(geo('esfera-antena', () => new THREE.IcosahedronGeometry(0.16, 0)), mat('#E04ADF', { emissive: '#7D3CAA' }));
  punta.position.y = 10.45;
  g.add(punta);
  g.userData.emisor = new THREE.Vector3(0, 9.6, 0);
  g.userData.alto = 10.6;
  return g;
}

/** Cinta transportadora entre proveedor y fábrica (a lo largo de x). */
export function cinta(largo) {
  const g = new THREE.Group();
  g.add(caja(largo, 0.35, 1.0, mat('#3B4249'), 0, 0.15, 0));
  g.add(caja(largo, 0.05, 0.8, mat('#22272C'), 0, 0.5, 0));
  const pata = mat('#6C757D');
  for (let x = -largo / 2 + 0.4; x <= largo / 2 - 0.3; x += 1.4) {
    g.add(caja(0.12, 0.15, 0.9, pata, x, 0, 0));
  }
  g.userData.altoCinta = 0.55;
  return g;
}

/** Marca todas las mallas de un grupo con el id del actor (para el raycaster). */
export function marcar(grupo, id) {
  grupo.userData.actorId = id;
  grupo.traverse((o) => { o.userData.actorId = id; });
  return grupo;
}
