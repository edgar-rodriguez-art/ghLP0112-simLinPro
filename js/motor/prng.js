// PRNG con semilla (mulberry32). El estado es un único entero de 32 bits,
// así que se puede guardar dentro del estado del mundo y clonarse con él.

export function mulberry32Paso(s) {
  s = (s + 0x6D2B79F5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { s, u: ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
}

/** Mezcla una semilla (y un desplazamiento opcional) en un entero sin signo. */
export function mezclarSemilla(semilla, extra = 0) {
  let h = (Number(semilla) >>> 0) ^ Math.imul((extra >>> 0) + 0x9E3779B9, 0x85EBCA6B);
  h = Math.imul(h ^ (h >>> 16), 0x7FEB352D);
  h = Math.imul(h ^ (h >>> 15), 0x846CA68B);
  return (h ^ (h >>> 16)) >>> 0;
}

export class Rng {
  constructor(semilla = 1) {
    this.estado = mezclarSemilla(semilla);
    this._normalGuardada = null;
  }

  static desdeEstado(estado) {
    const r = new Rng(0);
    r.estado = estado >>> 0;
    return r;
  }

  /** Uniforme en [0, 1). */
  siguiente() {
    const { s, u } = mulberry32Paso(this.estado);
    this.estado = s;
    return u;
  }

  uniforme(a = 0, b = 1) { return a + (b - a) * this.siguiente(); }

  entero(a, b) { return a + Math.floor(this.siguiente() * (b - a + 1)); }

  bernoulli(p) { return this.siguiente() < p; }

  elegir(lista) { return lista[Math.floor(this.siguiente() * lista.length)]; }

  /** Normal por Box-Muller (sin caché para que el estado sea un solo entero). */
  normal(media = 0, desv = 1) {
    let u = 0;
    while (u === 0) u = this.siguiente();
    const v = this.siguiente();
    return media + desv * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /** Lognormal parametrizada por la media y la desviación típica de la variable (no del logaritmo). */
  lognormal(media, desv) {
    if (media <= 0) return 0;
    const s2 = Math.log(1 + (desv * desv) / (media * media));
    const mu = Math.log(media) - s2 / 2;
    return Math.exp(this.normal(mu, Math.sqrt(s2)));
  }

  /** Triangular con mínimo a, moda c y máximo b. */
  triangular(a, c, b) {
    const u = this.siguiente();
    const f = (c - a) / (b - a || 1);
    if (u < f) return a + Math.sqrt(u * (b - a) * (c - a));
    return b - Math.sqrt((1 - u) * (b - a) * (b - c));
  }

  /** Baraja una copia del array (Fisher-Yates). */
  barajar(lista) {
    const a = lista.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.siguiente() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}
