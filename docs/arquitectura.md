# Arquitectura de SimLinPro

## Plan (modo A)

1. **Lógica pura** (`js/motor/`) con pruebas en `tests/` y `tools/simular.mjs`. Requisito para seguir: `node --test tests/` en verde y 30 rondas solo con bots sin bloqueos.
2. **Datos** (`js/datos/eurostat.js`) y respaldo `data/eurostat-respaldo.json`.
3. **Red** (`js/red/`): anfitrión autoritativo, protocolo validado, roles libres cubiertos por bots y reconexión.
4. **Escena** (`js/escena/`) y **HUD** (`js/ui/`), con animaciones impulsadas por los eventos del motor.
5. **Bitácora** (`js/bitacora.js`) y documentación.

## Capas

```
            ┌──────────── navegador del ANFITRIÓN ─────────────┐        ┌──── navegador del JUGADOR ────┐
 lobby ───► │ red/anfitrion.js  ── estado autoritativo ──┐     │ WebRTC │ red/cliente.js                │
            │   │  temporizador de fases                 │     │◄──────►│   │ ESTADO (3/s), EVENTO,     │
            │   │  valida mensajes (red/protocolo.js)    │     │ PeerJS │   │ PROPUESTA, FIN_RONDA…     │
            │   ▼                                        ▼     │        │   ▼                           │
            │ motor/ronda.js → mercado, bots, métricas   worker/montecarlo.worker.js                  │
            │   │ eventos                                │     │        │ ui/hud-<rol>.js               │
            │   ▼                                        ▼     │        │ escena/* (mismos eventos)     │
            │ escena/* (Three.js)        ui/hud-anfitrion.js   │        │ bitacora.js                   │
            └──────────────────────────────────────────────────┘        └───────────────────────────────┘
```

- **`js/motor/`** no importa nada del DOM ni de Three.js. El estado es JSON puro, así que se clona con `structuredClone` y viaja al worker tal cual. El PRNG (mulberry32) guarda su estado como un entero dentro del propio estado: una partida con la misma semilla y las mismas decisiones se reproduce exactamente.
- **`ronda.js`** ejecuta la acción de cada fase al empezarla y devuelve **eventos** (`CAMION`, `PRODUCCION`, `AVERIA`, `ROTURA`, `RETRASO`…). El anfitrión reparte esos eventos a la escena local y a los clientes. Por eso el movimiento 3D refleja lo que de verdad ocurre, sin temporizadores falsos.
- **Conservación**: `comprobarConservacion` cuadra, por sector, insumo recibido = consumido + stock, y producido = descartado + stock del productor + stock de los distribuidores + en ruta + entregado.
- **Cambios de parámetros**: se validan (rango, tipo y permiso del rol) y se encolan en `cambiosPendientes`. Se aplican al empezar la fase de producción.
- **Bots** (`bots.js`):
  - productor: política (s, S), ritmo de producción suavizado, precio = coste × (1 + 20–35 %) con ruido, y un turno más tras dos rondas con faltante;
  - distribuidor: pedidos en firme + stock de seguridad (calculado con la media móvil de 3 rondas) y margen del 10 al 20 %, que baja si se queda sin clientes;
  - comprador: demanda Eurostat × estacionalidad × ruido;
  - proveedor: precio base × índice de precios.
  - Cuando un bot acepta una propuesta, mantiene el cambio durante el horizonte simulado, para poder comparar lo previsto con lo real.
- **Monte Carlo** (`montecarlo.js`):
  - parte del estado actual más un escenario: los cambios fijos para un actor, mientras el resto sigue con sus bots;
  - usa números aleatorios comunes (la misma semilla por iteración) para comparar escenarios con menos ruido;
  - devuelve P5, P50 y P95 del margen acumulado, el servicio y el inventario medios, y la probabilidad de rotura;
  - propone según la regla de `CLAUDE.md` §5.3.
- **Red**:
  - `transporte.js` abstrae PeerJS y BroadcastChannel (modo local) con la misma interfaz;
  - el anfitrión difunde a cada rol una **vista filtrada** (`snapshotParaRol`): el resumen público de todos los actores más los datos privados de ese rol;
  - la desconexión se detecta por latido (PING cada 2 s; sin noticias en unos 7 s, el jugador se da por desconectado).

## Fases y tiempos

| Fase | % de la ronda | Qué pasa |
|---|---|---|
| decisión | 40 % | los bots deciden y responden a propuestas; los humanos ajustan |
| compras | 12 % | llegan los insumos (con retrasos según la fiabilidad) y se hacen nuevos pedidos (punto de pedido) |
| producción | 12 % | se aplican los cambios encolados, puede haber averías, se produce en lotes y se descartan los defectos |
| venta | 12 % | los compradores piden a los distribuidores y estos compran a los productores (reparto proporcional si falta stock) |
| entrega | 12 % | camiones con capacidad limitada y retrasos por camión; se cancelan los pedidos que superan la tolerancia |
| cierre | 12 % | costes de almacén, satisfacción, KPIs, efecto látigo y Monte Carlo (cada jugador humano y un bot por ronda) |

## Decisiones y alternativas tomadas

- **Eurostat inaccesible desde el entorno de desarrollo** (proxy 403):
  - el respaldo se generó con valores sintéticos plausibles y marcados como tales;
  - los códigos de las series se dejan como **lista de candidatos** que se prueban en orden en tiempo de ejecución: `prc_hicp_minr` (ECOICOP v2) → `prc_hicp_midx`, y la dimensión `nace_r2` → `nace_r21`;
  - el panel muestra qué consulta funcionó.
- **jsDelivr también estaba bloqueado**: las versiones se verificaron en el registro npm, del que jsDelivr sirve los paquetes (`three@0.187.0`, publicado el 30-10-2026; `peerjs@1.5.5`).
  - Las pruebas en el navegador se hicieron con Playwright, sirviendo esos mismos paquetes en local.
  - PeerJS se probó contra un PeerServer local con WebRTC real entre dos contextos de navegador.
