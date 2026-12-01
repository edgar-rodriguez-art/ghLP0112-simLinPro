// Animaciones impulsadas por los EVENTO del anfitrión: cubos en cintas, camiones,
// humo, parpadeo de avería, pulso de la torre y línea discontinua de propuestas.
import * as THREE from 'three';
import { PALETA, SECTORES } from '../config.js';
import { mat } from './edificios.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Animador {
  constructor(escena, { movil = false } = {}) {
    this.escena = escena;
    this.movil = movil;
    this.tiempo = 0;
    this.camiones = [];
    this.cintas = {};
    this.humos = [];
    this.flashes = new Map(); // actorId -> materiales
    this.pulsos = [];
    this.lineas = [];
    this.rotores = [];
    this._crearPoolCamiones(movil ? 14 : 36);
  }

  // ---------------- Camiones ----------------
  _crearPoolCamiones(n) {
    const gChasis = new THREE.BoxGeometry(1.6, 0.25, 0.7);
    const gCabina = new THREE.BoxGeometry(0.55, 0.55, 0.68);
    const gCarga = new THREE.BoxGeometry(1.05, 0.62, 0.66);
    const gRueda = new THREE.CylinderGeometry(0.16, 0.16, 0.12, 6);
    gRueda.rotateX(Math.PI / 2);
    const gCristal = new THREE.BoxGeometry(0.05, 0.22, 0.56);
    const mNegro = mat('#2A2A2A');
    const mChasis = mat('#4B4F54');
    const mCristal = mat('#BFE6F5');
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group();
      const chasis = new THREE.Mesh(gChasis, mChasis);
      chasis.position.y = 0.3;
      const cabina = new THREE.Mesh(gCabina, mat(PALETA.distribuidor));
      cabina.position.set(0.52, 0.7, 0);
      const cristal = new THREE.Mesh(gCristal, mCristal);
      cristal.position.set(0.8, 0.78, 0);
      const carga = new THREE.Mesh(gCarga, mat(PALETA.pan));
      carga.position.set(-0.27, 0.74, 0);
      g.add(chasis, cabina, cristal, carga);
      for (const [x, z] of [[0.5, 0.36], [0.5, -0.36], [-0.5, 0.36], [-0.5, -0.36]]) {
        const r = new THREE.Mesh(gRueda, mNegro);
        r.position.set(x, 0.17, z);
        g.add(r);
      }
      g.traverse((o) => { if (o.isMesh) o.castShadow = !this.movil; });
      g.visible = false;
      this.escena.add(g);
      this.camiones.push({ g, cabina, carga, activo: false });
    }
  }

  /**
   * Lanza un camión por una ruta (lista de puntos XZ en el suelo).
   * @param {THREE.Vector3[]} puntos
   */
  lanzarCamion(puntos, { sector, ruta, cantidad = 1, duracion = 4000, retraso = 0 }) {
    const c = this.camiones.find((x) => !x.activo);
    if (!c || puntos.length < 2) return false;
    const tramos = [];
    let total = 0;
    for (let i = 1; i < puntos.length; i++) {
      const l = puntos[i].distanceTo(puntos[i - 1]);
      tramos.push(l);
      total += l;
    }
    const colorSector = PALETA[sector] ?? '#999';
    c.cabina.material = mat(ruta === 'insumo' ? PALETA.proveedor : ruta === 'mayorista' ? colorSector : PALETA.distribuidor);
    c.carga.material = ruta === 'insumo' ? mat(new THREE.Color(colorSector).lerp(new THREE.Color('#D9C3A0'), 0.55).getStyle()) : mat(colorSector);
    const escala = 0.75 + Math.min(1, Math.log10(1 + cantidad) / 2.2) * 0.45;
    c.carga.scale.set(1, escala, 1);
    Object.assign(c, {
      activo: true, puntos, tramos, total, t: -retraso / 1000, dur: Math.max(1.2, duracion / 1000),
    });
    c.g.visible = false;
    return true;
  }

  _actualizarCamiones(dt) {
    for (const c of this.camiones) {
      if (!c.activo) continue;
      c.t += dt;
      if (c.t < 0) continue;
      const f = Math.min(1, c.t / c.dur);
      // Suavizado: arranca y frena.
      const s = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2;
      let d = s * c.total;
      let i = 0;
      while (i < c.tramos.length - 1 && d > c.tramos[i]) { d -= c.tramos[i]; i++; }
      const a = c.puntos[i];
      const b = c.puntos[i + 1];
      const k = c.tramos[i] > 0 ? Math.min(1, d / c.tramos[i]) : 1;
      c.g.position.lerpVectors(a, b, k);
      c.g.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      c.g.visible = true;
      if (f >= 1) { c.activo = false; c.g.visible = false; }
    }
  }

  // ---------------- Cintas y cubos ----------------
  registrarCinta(sector, inicio, fin) {
    const max = this.movil ? 12 : 28;
    const geo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
    const malla = new THREE.InstancedMesh(geo, mat(PALETA[sector]), max);
    malla.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    malla.castShadow = !this.movil;
    const cero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) malla.setMatrixAt(i, cero);
    malla.frustumCulled = false;
    this.escena.add(malla);
    this.cintas[sector] = {
      malla, inicio, fin, largo: inicio.distanceTo(fin), max,
      cubos: Array.from({ length: max }, () => ({ activo: false, d: 0 })),
      cola: 0, intervalo: 0.3, acumulado: 0, velocidad: 1.5,
    };
  }

  produccion(sector, { n, duracion, throughput }) {
    const c = this.cintas[sector];
    if (!c || n <= 0) return;
    c.cola += n;
    c.intervalo = Math.max(0.08, (duracion / 1000) * 0.8 / Math.max(1, c.cola));
    // Velocidad ∝ throughput (unidades/s en la escena).
    c.velocidad = 0.8 + 3.2 * Math.max(0, Math.min(1.2, throughput ?? 0.8));
  }

  _actualizarCintas(dt) {
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const esc = new THREE.Vector3(1, 1, 1);
    const cero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const c of Object.values(this.cintas)) {
      if (c.cola > 0) {
        c.acumulado += dt;
        while (c.cola > 0 && c.acumulado >= c.intervalo) {
          c.acumulado -= c.intervalo;
          const libre = c.cubos.find((x) => !x.activo);
          if (!libre) break;
          libre.activo = true;
          libre.d = 0;
          c.cola--;
        }
      } else c.acumulado = 0;
      let cambio = false;
      c.cubos.forEach((cubo, i) => {
        if (!cubo.activo) return;
        cubo.d += c.velocidad * dt;
        if (cubo.d >= c.largo) {
          cubo.activo = false;
          c.malla.setMatrixAt(i, cero);
        } else {
          pos.lerpVectors(c.inicio, c.fin, cubo.d / c.largo);
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.3);
          m4.compose(pos, q, esc);
          c.malla.setMatrixAt(i, m4);
        }
        cambio = true;
      });
      if (cambio) c.malla.instanceMatrix.needsUpdate = true;
    }
  }

  // ---------------- Humo ----------------
  registrarChimenea(id, origen) {
    const n = this.movil ? 4 : 8;
    const geo = new THREE.IcosahedronGeometry(0.35, 0);
    const material = mat('#E6E3DF', { transparent: true, opacity: 0.85 });
    const bocanadas = [];
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, material);
      m.visible = false;
      this.escena.add(m);
      bocanadas.push({ m, vida: (i / n) * 2.4 });
    }
    this.humos.push({ id, origen, bocanadas, hasta: 0 });
  }

  humo(id, segundos) {
    const h = this.humos.find((x) => x.id === id);
    if (h) h.hasta = Math.max(h.hasta, this.tiempo + segundos);
  }

  _actualizarHumo(dt) {
    for (const h of this.humos) {
      const activo = this.tiempo < h.hasta;
      for (const b of h.bocanadas) {
        b.vida += dt;
        if (b.vida > 2.4) {
          b.vida -= 2.4;
          b.m.visible = activo;
        }
        if (!b.m.visible) continue;
        const f = b.vida / 2.4;
        b.m.position.set(h.origen.x + f * 0.9, h.origen.y + f * 2.6, h.origen.z - f * 0.4);
        const s = 0.5 + f * 1.3 - (f > 0.8 ? (f - 0.8) * 5 : 0);
        b.m.scale.setScalar(Math.max(0.01, s));
        b.m.rotation.set(f * 2, f * 3, 0);
      }
    }
  }

  // ---------------- Averías (parpadeo rojo) ----------------
  registrarFlash(id, materiales) { this.flashes.set(id, { materiales, activo: false }); }

  averia(id, activa) {
    const f = this.flashes.get(id);
    if (!f) return;
    f.activo = activa;
    if (!activa) for (const m of f.materiales) m.emissive.setRGB(0, 0, 0);
  }

  _actualizarFlash() {
    const k = (Math.sin(this.tiempo * 8) + 1) / 2;
    for (const f of this.flashes.values()) {
      if (!f.activo) continue;
      for (const m of f.materiales) m.emissive.setRGB(0.75 * k, 0.02, 0.02);
    }
  }

  // ---------------- Torre: pulso y línea discontinua ----------------
  pulso(origen, destino) {
    const material = new THREE.MeshBasicMaterial({ color: PALETA.anfitrion, transparent: true, opacity: 0.9, depthWrite: false });
    const anillo = new THREE.Mesh(this._geoAnillo ??= new THREE.TorusGeometry(1, 0.08, 4, 20), material);
    anillo.rotation.x = Math.PI / 2;
    anillo.position.copy(origen);
    this.escena.add(anillo);
    this.pulsos.push({ m: anillo, t: 0 });
    // Segundo anillo, ligeramente retrasado.
    const anillo2 = anillo.clone();
    anillo2.material = material.clone();
    this.escena.add(anillo2);
    this.pulsos.push({ m: anillo2, t: -0.35 });
    if (destino) {
      const medio = origen.clone().lerp(destino, 0.5);
      medio.y += 4;
      const curva = new THREE.QuadraticBezierCurve3(origen.clone(), medio, destino.clone());
      const geo = new THREE.BufferGeometry().setFromPoints(curva.getPoints(40));
      const linea = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: PALETA.anfitrion, dashSize: 0.6, gapSize: 0.35, transparent: true, opacity: 0.95 }));
      linea.computeLineDistances();
      this.escena.add(linea);
      this.lineas.push({ l: linea, t: 0 });
    }
  }

  _actualizarPulsos(dt) {
    for (const p of this.pulsos) {
      p.t += dt;
      const f = Math.max(0, p.t) / 1.6;
      p.m.visible = p.t >= 0;
      p.m.scale.setScalar(0.6 + f * 3.2);
      p.m.material.opacity = Math.max(0, 0.9 * (1 - f));
    }
    for (const p of this.pulsos.filter((x) => x.t > 1.6)) {
      this.escena.remove(p.m);
      p.m.material.dispose();
    }
    this.pulsos = this.pulsos.filter((x) => x.t <= 1.6);
    for (const l of this.lineas) {
      l.t += dt;
      l.l.material.opacity = l.t < 3 ? 0.95 : Math.max(0, 0.95 * (1 - (l.t - 3)));
    }
    for (const l of this.lineas.filter((x) => x.t > 4)) {
      this.escena.remove(l.l);
      l.l.geometry.dispose();
      l.l.material.dispose();
    }
    this.lineas = this.lineas.filter((x) => x.t <= 4);
  }

  registrarRotor(objeto, velocidad = 1.2) { this.rotores.push({ objeto, velocidad }); }

  actualizar(dt) {
    this.tiempo += dt;
    for (const r of this.rotores) r.objeto.rotation.z += r.velocidad * dt;
    this._actualizarCamiones(dt);
    this._actualizarCintas(dt);
    this._actualizarHumo(dt);
    this._actualizarFlash();
    this._actualizarPulsos(dt);
  }

  get camionesActivos() { return this.camiones.filter((c) => c.activo).length; }
}

export { V, SECTORES };
