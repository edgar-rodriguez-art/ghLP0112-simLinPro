// Web Worker: ejecuta Monte Carlo fuera del hilo principal para no bajar los FPS.
import { generarPropuesta, evaluarEscenario } from '../motor/montecarlo.js';

self.onmessage = (ev) => {
  const { id, tarea } = ev.data ?? {};
  try {
    let ultimo = 0;
    const alProgresar = (p) => {
      const ahora = Date.now();
      if (ahora - ultimo > 100 || p >= 1) { ultimo = ahora; self.postMessage({ id, progreso: p }); }
    };
    let resultado;
    if (tarea.tipo === 'evaluar') {
      resultado = evaluarEscenario(tarea.estado, tarea.actorId, tarea.cambios, { ...tarea.opciones, alProgresar });
      delete resultado.muestras;
    } else {
      resultado = generarPropuesta(tarea.estado, tarea.actorId, { ...tarea.opciones, alProgresar });
    }
    self.postMessage({ id, resultado });
  } catch (e) {
    self.postMessage({ id, error: e?.message ?? String(e), pila: e?.stack });
  }
};
