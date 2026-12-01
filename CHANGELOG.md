# Registro de cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). El proyecto sigue [SemVer](https://semver.org/lang/es/).

## [1.0.0] - 2026-12-01

### Añadido
- Escena 3D low-poly (Three.js 0.187.0), fiel a `docs/diagrama-lowpoly.png`:
  - diorama con espesor, montañas nevadas, lago y árboles instanciados;
  - tres líneas proveedor → cinta → fábrica → almacén → compradores, y la torre del anfitrión.
- Animaciones impulsadas por los eventos del motor:
  - cubos en las cintas y camiones con la carga coloreada;
  - humo de la panadería y aspas del molino;
  - parpadeo de averías, aviso «sin stock», y pulso de la torre con una línea discontinua hacia el destinatario de cada propuesta.
- Motor de simulación puro y determinista con semilla: estado, fases de la ronda, mercado, KPIs (OEE, fill rate, OTIF, lead time, efecto látigo…) y bots de productor, distribuidor, comprador y proveedor.
- Monte Carlo en Web Worker:
  - 1.000 iteraciones por defecto (configurable de 200 a 5.000), con distribuciones normal, lognormal y triangular;
  - barrido local de parámetros y P5/P50/P95;
  - regla de propuesta (+5 % del P50 del margen o +3 pp de servicio sin empeorar el P5 más de un 2 %) y propuestas manuales del anfitrión.
- Red PeerJS 1.5.5 con anfitrión autoritativo, protocolo versionado y validado, roles libres cubiertos por bots, reconexión por alias (2 min), latido y modo local (`?red=local`).
- HUD por rol:
  - lobby con la ocupación de roles en tiempo real;
  - panel del anfitrión con jugadores, KPIs, Eurostat, Monte Carlo, propuestas y controles;
  - paneles de productor, distribuidor y comprador con vista previa, KPIs y propuestas;
  - chat.
- Datos de Eurostat (España) con parseo genérico de JSON-stat 2.0, caché de 24 h y respaldo `data/eurostat-respaldo.json` (sintético, marcado como tal).
- Bitácora descargable (formato `simlinpro-bitacora` v1) con captura de errores, límite de unos 5 MB y comentario del jugador.
- `tools/simular.mjs` (partida solo con bots) y `tools/analizar-logs.mjs` (análisis del modo B).
- Pruebas con `node --test` y workflow de GitHub Actions que las ejecuta.
