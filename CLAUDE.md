# CLAUDE.md — SimLinPro (ghLP0112-simLinPro)

Simulación multijugador **low-poly en 3D** de líneas de producción (panadería, textil y ensamble electrónico), publicada en **GitHub Pages**. Este archivo es la fuente de verdad para Claude Code Web: léelo completo antes de cualquier cambio.

- Idioma: toda la interfaz, los comentarios, los commits y los informes van en **español**.
- Referencia visual obligatoria: `docs/diagrama-lowpoly.png`. La escena 3D debe reproducir su distribución, su paleta y su estilo.

---

## 0. Modos de trabajo

Determina el modo antes de empezar:

| Situación del repositorio | Modo | Qué hacer |
|---|---|---|
| No existe `index.html` | **A. Desarrollo inicial** | Construye todo según las secciones 1 a 9 |
| Hay archivos `.json` en `logs/` que no figuran en `logs/INDEX.md` | **B. Mejora por bitácoras** | Sigue la sección 10 |
| Petición concreta del usuario | **C. Cambio puntual** | Aplica el cambio y respeta todas las reglas |

En cualquier modo, termina con la **lista de verificación** de la sección 11.

---

## 1. Restricciones técnicas (no negociables)

1. **Sitio 100 % estático sin compilación.** Nada de Vite, webpack, npm build ni frameworks que necesiten bundler. GitHub Pages sirve los archivos tal cual desde la rama `main`, carpeta raíz `/`.
2. **Módulos ES nativos** (`<script type="module">`) y un **import map** en `index.html` para las dependencias de CDN.
3. **Dependencias por CDN (jsDelivr), con versión exacta fijada.** No uses `@latest`. Antes de fijar una versión, verifica que existe:
   - `three` (y `three/addons/` para `OrbitControls`)
   - `peerjs` (cliente WebRTC; usa el PeerServer público y gratuito `0.peerjs.com`, que no requiere cuenta)
   - Opcional: una librería ligera de gráficos. Si no, dibuja con `<canvas>` 2D propio, que es la opción preferida.
4. **Sin backend, sin cuentas y sin claves.** No añadas Firebase, Supabase ni APIs con API key.
5. Crea un archivo **`.nojekyll`** vacío en la raíz.
6. **Rutas relativas** siempre (`./js/...`). El sitio vive en `https://<usuario>.github.io/ghLP0112-simLinPro/`.
7. **Lógica pura separada del DOM y de Three.js.** El motor, los bots y Monte Carlo deben poder ejecutarse en Node (`node --test`) sin navegador.
8. Debe funcionar en las versiones actuales de Chrome, Edge, Firefox y Safari de escritorio. En móvil se acepta una versión simplificada (menos sombras y menos instancias).

---

## 2. Estructura del repositorio

```
/
├── index.html                 # lobby + contenedor de la app + import map
├── .nojekyll
├── CLAUDE.md
├── README.md                  # cómo jugar + enlace a Pages
├── CHANGELOG.md
├── css/
│   └── estilos.css
├── js/
│   ├── main.js                # arranque, enrutado lobby → juego
│   ├── config.js              # constantes: duración de ronda, sectores, colores, versión
│   ├── red/
│   │   ├── anfitrion.js       # Peer del anfitrión: sala, estado autoritativo, difusión
│   │   ├── cliente.js         # Peer del jugador: envía intenciones, recibe estado
│   │   └── protocolo.js       # tipos de mensaje + validación
│   ├── motor/                 # *** lógica pura, testeable en Node ***
│   │   ├── estado.js          # modelo del mundo
│   │   ├── ronda.js           # fases de la ronda
│   │   ├── mercado.js         # pedidos, precios, emparejamiento
│   │   ├── metricas.js        # KPIs
│   │   ├── bots.js            # IA de los roles libres y de los proveedores
│   │   ├── montecarlo.js      # simulación estocástica + generación de propuestas
│   │   └── prng.js            # PRNG con semilla (mulberry32 o similar)
│   ├── datos/
│   │   └── eurostat.js        # fetch + parseo JSON-stat + caché + respaldo
│   ├── escena/                # Three.js
│   │   ├── mundo.js           # terreno, montañas, lago, árboles, carreteras
│   │   ├── edificios.js       # proveedores, fábricas, almacén, casas y torre
│   │   ├── animaciones.js     # cubos en cintas, camiones, humo, señal
│   │   └── etiquetas.js       # etiquetas 2D sobre los objetos 3D
│   ├── ui/
│   │   ├── lobby.js
│   │   ├── hud-anfitrion.js   # panel de métricas, Monte Carlo y propuestas
│   │   ├── hud-productor.js
│   │   ├── hud-comprador.js
│   │   ├── hud-distribuidor.js
│   │   └── graficos.js        # histogramas y series en canvas 2D
│   ├── worker/
│   │   └── montecarlo.worker.js   # ejecuta montecarlo.js fuera del hilo principal
│   └── bitacora.js            # registro de eventos y descarga del JSON
├── data/
│   └── eurostat-respaldo.json # instantánea de las series usadas (sin conexión o si la API falla)
├── tests/
│   ├── motor.test.mjs
│   ├── montecarlo.test.mjs
│   ├── bots.test.mjs
│   └── protocolo.test.mjs
├── tools/
│   ├── simular.mjs            # partida sin interfaz: N rondas solo con bots → genera una bitácora de ejemplo
│   └── analizar-logs.mjs      # resume las bitácoras de /logs (usado en el modo B)
├── logs/
│   ├── README.md              # cómo subir bitácoras
│   ├── INDEX.md               # registro de bitácoras ya procesadas
│   └── ejemplos/              # bitácoras generadas por tools/simular.mjs
└── docs/
    ├── diagrama-lowpoly.png   # referencia visual (proporcionada por el usuario)
    ├── arquitectura.md
    └── mejoras/               # informes del modo B
```

---

## 3. Red en tiempo real (PeerJS / WebRTC)

**El anfitrión es el servidor autoritativo**: el estado del mundo solo existe en su navegador.

- **Crear sala** (anfitrión): `new Peer('simlinpro-' + codigo)`, donde `codigo` tiene 6 caracteres alfanuméricos legibles (sin 0/O ni 1/I). Muestra el código y un enlace `?sala=CODIGO` para copiar.
- **Unirse** (jugador): abre una conexión `peer.connect('simlinpro-' + codigo, { reliable: true })` y envía `HOLA { alias, rolDeseado, sector? }`.
- El anfitrión asigna el rol si está libre. Si no lo está, ofrece los roles libres. El rol de **anfitrión es único**.
- **Flujo de mensajes** (definir en `protocolo.js`, con `tipo`, `v` de versión del protocolo y `ts`):
  - Cliente → anfitrión: `HOLA`, `CAMBIAR_PARAMETROS {param: valor}`, `RESPUESTA_PROPUESTA {idPropuesta, acepta}`, `LISTO`, `CHAT`, `PING`.
  - Anfitrión → clientes: `BIENVENIDA {idJugador, rol, estadoInicial}`, `ESTADO {ronda, fase, tiempoRestante, snapshot}` (2–4 veces por segundo, solo con los datos que el rol necesita), `EVENTO {tipo, datos}` para animaciones como «camión sale» o «lote producido», `PROPUESTA {id, rol, cambios, impactoEsperado, riesgo}`, `FIN_RONDA {metricas}`, `ERROR`, `PONG`.
- **Valida todo** lo que llegue del cliente: rangos, tipos y que el rol tenga permiso para ese parámetro. Descarta lo inválido y regístralo en la bitácora.
- **Desconexión**: si un jugador se va, su rol pasa a un **bot** en la siguiente fase, conservando sus parámetros. Si vuelve con el mismo alias en menos de 2 minutos, recupera el rol.
- Si el anfitrión se desconecta, los clientes ven «Sala cerrada» y pueden descargar su bitácora.
- Muestra siempre la latencia (PING/PONG) y el estado de conexión en el HUD.
- Documenta en `README.md` la limitación conocida: sin servidor TURN, algunas redes corporativas o NAT estrictas pueden impedir la conexión. Recomienda en ese caso usar la misma red o un punto de acceso móvil. Configura en PeerJS solo servidores STUN públicos (p. ej., los de Google).

---

## 4. Roles, entidades y parámetros

### 4.1 Plazas
| Rol | Plazas | Si está libre |
|---|---|---|
| Anfitrión | 1 (obligatorio; es quien crea la sala) | — |
| Productor · Panadería | 1 | bot |
| Productor · Textil | 1 | bot |
| Productor · Ensamble electrónico | 1 | bot |
| Distribuidor | 1..4 (mínimo 1 bot activo) | bot |
| Comprador | 1..8 (mínimo 3 bots, uno por sector, para que haya demanda) | bot |
| Proveedores | siempre bots: 2 por sector (p. ej., «Harinas Norte» y «Molino Sur») con precio, plazo y fiabilidad distintos | — |

### 4.2 Parámetros editables (con rango y valor inicial en `config.js`)
- **Productor**: proveedor elegido, cantidad de insumo por pedido, punto de pedido (stock mínimo), capacidad por turno (unidades/ronda), nº de turnos (1–3), tamaño de lote, % de control de calidad (afecta defectos y coste), precio de venta mayorista, inversión en mantenimiento (reduce averías).
- **Comprador**: sector y producto, cantidad por ronda, precio máximo aceptable, prioridad (precio, plazo o calidad), distribuidor preferido, tolerancia a retrasos.
- **Distribuidor**: productos que maneja, margen sobre compra, nº de camiones (coste fijo), capacidad por camión, ruta o frecuencia de entrega, stock de seguridad por producto.
- **Anfitrión**: duración de la ronda (30–180 s, 60 s por defecto), nº de rondas (5–50), semilla, volatilidad de la demanda (multiplica la derivada de Eurostat), activar o desactivar averías aleatorias, pausar o reanudar, expulsar a un jugador.

Los cambios de parámetros de un jugador **se aplican al inicio de la siguiente fase de producción**, no a mitad de una ronda.

### 4.3 Ciclo de una ronda (= 1 día simulado)
1. **Decisión** (≈40 % del tiempo): los jugadores ajustan parámetros y responden a las propuestas. Los bots deciden.
2. **Compras de insumos**: productor → proveedor (llega con el plazo del proveedor; puede retrasarse según su fiabilidad).
3. **Producción**: capacidad × turnos × disponibilidad (averías) × rendimiento; los defectos se calculan según el % de control de calidad.
4. **Venta mayorista**: emparejamiento distribuidor ↔ productor por precio y stock.
5. **Entrega**: distribuidor → comprador según los camiones disponibles; puede haber retrasos.
6. **Cierre**: cálculo de KPIs, Monte Carlo del anfitrión y generación de propuestas.

### 4.4 Comportamiento de los bots (`bots.js`)
Los bots deben ser deterministas con la semilla y razonables, nunca perfectos:
- Productor bot: política (s, S) sobre los insumos, precio = coste unitario × (1 + margen objetivo 20–35 %) con ruido, sube turnos si hay faltante dos rondas seguidas.
- Distribuidor bot: compra según la demanda media móvil de 3 rondas más el stock de seguridad, y margen del 10–20 %.
- Comprador bot: demanda base derivada de Eurostat × estacionalidad × ruido. Acepta si precio ≤ precio máximo.
- Proveedor bot: precio base × índice de precios de Eurostat. Fiabilidad entre el 85 y el 98 %.
- Los bots **aceptan o rechazan propuestas** del anfitrión según el impacto esperado y el riesgo, con algo de aleatoriedad. Así la dinámica de propuestas se puede probar sin humanos.

### 4.5 KPIs (`metricas.js`), por actor y globales
Producción, throughput, OEE simplificado (disponibilidad × rendimiento × calidad), inventario de insumos/WIP/producto terminado, roturas de stock, nivel de servicio (fill rate), entregas a tiempo (OTIF), lead time medio, coste unitario, ingresos, margen, satisfacción del comprador y efecto látigo (varianza de pedidos aguas arriba ÷ aguas abajo).

---

## 5. Datos de Eurostat (España) y Monte Carlo

### 5.1 API
- Base: `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/{CODIGO}?format=JSON&lang=ES&geo=ES&...` (JSON-stat 2.0, sin clave).
- Series de referencia (configurables en `config.js → EUROSTAT_SERIES`):
  - **Producción industrial mensual** `sts_inpr_m`, con `nace_r2` = `C10` (alimentación), `C13` (textil) y `C26` (informática y electrónica), y ajuste por calendario. Da la tendencia y la volatilidad de la demanda o capacidad por sector.
  - **Precios industriales** `sts_inpp_m` para los mismos NACE. Da la evolución del coste de los insumos.
  - **IPC armonizado (IPCA)**. **Atención:** desde los datos de enero de 2026 Eurostat aplica ECOICOP versión 2 y base 2025=100, y las tablas antiguas quedan congeladas. **Verifica el código vigente del dataset** (consulta el catálogo o la respuesta de la API) antes de fijarlo, y aplica la misma comprobación a los códigos NACE por si cambiaron con la migración a NACE Rev. 2.1.
- Pide solo los últimos 36 meses (`sinceTimePeriod`). Parsea JSON-stat de forma genérica (dimensiones `id`/`size`/`index`), no por posiciones fijas.
- **Caché** en `localStorage` durante 24 h (con `try/catch`). Si la API falla (CORS, red o código inválido), usa `data/eurostat-respaldo.json` y muestra en el HUD del anfitrión: «Datos de respaldo del AAAA-MM».
- Crea `data/eurostat-respaldo.json` en el modo A con valores reales si la API responde desde el entorno. Si no responde, usa valores plausibles marcados `"sintetico": true`, para que el anfitrión los sustituya.
- Muestra siempre la fuente y el último periodo disponible en el panel del anfitrión.

### 5.2 Cómo usar las series
De cada serie calcula: tendencia (variación interanual media), volatilidad (desviación típica de las variaciones mensuales) y estacionalidad (índice mensual medio). Estos tres valores parametrizan las distribuciones de:
- demanda del comprador bot por sector,
- precio de los insumos de los proveedores,
- probabilidad de retraso y avería (escala con la volatilidad).

### 5.3 Monte Carlo (`montecarlo.js` + Web Worker)
- Entrada: estado actual + parámetros de un actor + N rondas futuras (5 por defecto).
- **1.000 iteraciones** por defecto (configurables de 200 a 5.000), con un PRNG con semilla y distribuciones normal, lognormal y triangular.
- Compara **escenario actual frente a escenarios candidatos**: barrido local de 1–2 parámetros por actor (±10 %, ±25 %, ±1 turno, cambiar de proveedor…).
- Salida por escenario: P5, P50 y P95 de margen, nivel de servicio e inventario medio, más la probabilidad de rotura de stock.
- **Regla de propuesta**: se propone un cambio si mejora el **P50 del margen ≥ 5 %** o el **nivel de servicio ≥ 3 pp** **sin empeorar el P5** más de un 2 %. Como máximo 1 propuesta por jugador y ronda.
- La propuesta se muestra al jugador con un texto claro («Si subes el punto de pedido de 40 a 55, el margen mediano sube un 7 % y el riesgo de rotura baja del 18 % al 6 %»), un mini histograma actual frente a propuesto, y los botones **Aceptar** y **Rechazar**. Caduca al final de la fase de decisión.
- El anfitrión también puede **redactar una propuesta manual**: elige actor y parámetro, la simula y la envía.
- Todo el cálculo en el **Web Worker** para no bajar los FPS. Muestra una barra de progreso.

---

## 6. Escena 3D low-poly (Three.js)

Reproduce `docs/diagrama-lowpoly.png`:

- **Estilo**: geometrías de pocos polígonos con `flatShading: true` (`MeshLambertMaterial` o `MeshStandardMaterial`), sin texturas, luz direccional cálida + hemisférica, sombras suaves (desactivables), niebla ligera, cielo degradado de azul grisáceo a crema.
- **Paleta** (en `config.js`): terreno naranja `#E8913A`/`#F2A24A`, laterales del diorama `#B8652A`, agua `#2F8FD8`, nieve y rocas `#F4F6F8`, árboles azul petróleo `#2F8FB8`, carretera `#8C7B6E`; sectores pan `#F4B400`, textil `#D0479B`, electrónica `#22B8CF`; anfitrión `#7D3CAA`; distribuidor `#5D6D7E`; compradores `#C0392B`.
- **Distribución** (diorama cuadrado con espesor visible):
  - Fondo: montañas facetadas con nieve, rocas blancas y lago a la derecha.
  - **Tres líneas paralelas** (una carretera por sector). En cada una, de izquierda a derecha: proveedor (molino de viento para harina, nave con balas de algodón, nave de componentes) → **cinta transportadora** → fábrica (panadería con chimenea, nave textil con techo de diente de sierra, nave electrónica con paneles) → camino al **almacén del distribuidor** (en el cruce con una carretera transversal) → **casas de compradores** y un puesto de mercado.
  - **Torre de control del anfitrión** al fondo, en el centro, con antena y ondas de señal.
- **Movimiento** (obligatorio, impulsado por los `EVENTO` del anfitrión, no por temporizadores falsos):
  - Cubos del color del sector avanzan por la cinta durante la producción (velocidad ∝ throughput).
  - Camiones (`InstancedMesh` o pool de objetos) recorren las carreteras en compras, ventas y entregas; el color de la carga indica el producto.
  - Humo low-poly en la chimenea de la panadería mientras produce; aspas del molino girando.
  - La fábrica parpadea en rojo si tiene una avería y aparece un icono «sin stock» si hay rotura.
  - La torre emite un pulso morado cuando envía una propuesta, y se dibuja una línea discontinua hacia el actor destinatario.
- **Etiquetas** HTML/CSS2D sobre cada actor: nombre, «Jugador: alias» o una insignia **BOT**, y 1–2 KPIs.
- **Cámara**: isométrica por defecto (como el diagrama) con `OrbitControls` limitado (zoom y rotación suave, sin pasar bajo el terreno). Un botón «Vista isométrica» la restablece. Al pulsar un edificio, se enfoca y se abre su panel.
- **Rendimiento**: ≥ 50 FPS en un portátil medio. Usa geometrías compartidas e `InstancedMesh` para árboles, cubos y camiones. Muestra los FPS en el modo depuración (`?debug=1`).

---

## 7. Interfaz (HUD) por rol

- **Lobby**: crear sala (anfitrión) o unirse con código, alias y selección de rol (se ven los roles ocupados y libres en tiempo real).
- **Común**: barra superior con ronda, fase, temporizador, estado de conexión y latencia; botón **Descargar bitácora**; chat simple con el anfitrión.
- **Anfitrión**: tabla de jugadores y bots; KPIs globales y por actor con series de las últimas rondas; panel Eurostat (series, fuente, fecha); panel **Monte Carlo** (histogramas actual frente a propuesto, percentiles); bandeja de propuestas (enviadas, aceptadas, rechazadas, caducadas); controles de partida; **Descargar bitácora de la sala** (incluye la de todos los actores).
- **Productor, comprador y distribuidor**: sus parámetros con deslizadores y campos (con rangos), una vista previa de su coste o margen, sus KPIs, y las propuestas recibidas con **Aceptar/Rechazar** y la explicación.
- Accesible: contraste AA, que no dependa solo del color (iconos y texto), navegable con teclado.
- Al terminar la partida: resumen final con ranking por margen y nivel de servicio, y la invitación a descargar y subir la bitácora.

---

## 8. Bitácora (`bitacora.js`) — formato fijo

Cada cliente registra su propia bitácora. La del anfitrión incluye el estado global. Se descarga como:

`AAAAMMDD-HHMM_<rol>_<sala>.json` (p. ej., `20261201-1430_productor-textil_K7PQ2M.json`)

```json
{
  "formato": "simlinpro-bitacora",
  "version_formato": 1,
  "version_app": "1.0.0",
  "sala": "K7PQ2M",
  "rol": "productor-textil",
  "alias": "Ana",
  "inicio": "2026-12-01T14:30:00Z",
  "fin": "2026-12-01T14:52:10Z",
  "semilla": 12345,
  "config": { "duracionRonda": 60, "rondas": 15 },
  "entorno": { "navegador": "…", "pantalla": "1920x1080", "fpsMedio": 57, "latenciaMediaMs": 64 },
  "fuenteDatos": { "origen": "eurostat|respaldo", "ultimoPeriodo": "2026-09" },
  "rondas": [ { "n": 1, "parametros": {}, "kpis": {}, "propuestas": [] } ],
  "eventos": [ { "ts": "…", "tipo": "CAMBIO_PARAMETRO|PROPUESTA|AVERIA|DESCONEXION|ERROR|…", "datos": {} } ],
  "errores": [ { "ts": "…", "mensaje": "…", "pila": "…" } ],
  "comentarioJugador": "texto libre opcional que se pide al descargar"
}
```

Reglas:
- Captura los errores con `window.onerror` y `unhandledrejection` y guárdalos en `errores`.
- Limita la bitácora a unos 5 MB (si se supera, agrega los eventos de animación por ronda).
- **No guardes datos personales**: solo el alias que el jugador elige.
- Al descargar, pide un comentario opcional («¿Qué falló o qué mejorarías?»).
- Los jugadores suben el archivo **a mano** a `logs/` (instrucciones en `logs/README.md`).
- Cualquier cambio de estructura **incrementa `version_formato`** y mantiene la lectura del formato anterior en `tools/analizar-logs.mjs`.

---

## 9. Calidad, pruebas y publicación

- `node --test tests/` debe pasar siempre. Cubre al menos: conservación de inventario (no se crean ni destruyen unidades), determinismo con semilla, regla de propuesta de Monte Carlo, validación del protocolo, y bots que no dejan el sistema bloqueado en 50 rondas.
- `node tools/simular.mjs --rondas 30 --semilla 1` debe completar una partida solo con bots y generar una bitácora válida en `logs/ejemplos/`.
- Prueba manual mínima: abre el sitio en dos pestañas (una de anfitrión y otra de jugador) con un servidor estático local (`python3 -m http.server`) y verifica la conexión, el cambio de parámetros, una propuesta aceptada y la descarga de la bitácora.
- **Publicación**: GitHub Pages desde la rama `main`, carpeta `/` (root). No hace falta workflow de despliegue. Opcional: `.github/workflows/pruebas.yml` que ejecute `node --test` en cada push o PR (sin compilar nada).
- Mantén `CHANGELOG.md` (formato «Keep a Changelog») y sube `version_app` en `config.js` siguiendo SemVer.

### Acciones de GitHub que Claude Code Web debe hacer por su cuenta
- Crear la rama de trabajo, hacer commits atómicos con mensajes en español (`feat:`, `fix:`, `docs:`, `test:`), hacer push y **abrir un Pull Request** hacia `main` con un resumen, las pruebas ejecutadas y las capturas o descripción de la escena.
- Si la sesión tiene `gh` autenticado con permisos suficientes, **intenta** activar Pages con `gh api -X POST repos/{owner}/ghLP0112-simLinPro/pages -f "source[branch]=main" -f "source[path]=/"`. Si falla por permisos, no insistas: indica en el PR que el usuario debe activarlo a mano (ver instrucciones de configuración).
- No cambies la configuración del repositorio, la visibilidad ni los secretos, y no borres ramas ajenas.

---

## 10. Modo B — Mejora a partir de bitácoras

Se activa cuando hay archivos `logs/*.json` (fuera de `logs/ejemplos/`) que no figuran en `logs/INDEX.md`.

1. **Inventario**: lista las bitácoras nuevas y valida `formato` y `version_formato`. Las inválidas se anotan en el informe y no se borran.
2. **Análisis** con `node tools/analizar-logs.mjs logs/<archivos>` (créalo o amplíalo si hace falta). Busca como mínimo:
   - **Errores técnicos**: `errores[]`, desconexiones, mensajes rechazados por validación, FPS medio < 45, latencia > 250 ms.
   - **Dinámica del juego**: roturas de stock persistentes, efecto látigo > 2, inventario que crece sin límite, precios que divergen, actores con margen negativo durante más de 5 rondas, rondas en las que nadie compra.
   - **Propuestas**: tasa de aceptación, si las aceptadas mejoraron de verdad el KPI prometido (compara lo previsto con lo real) y propuestas repetitivas o inútiles.
   - **Bots**: comportamientos absurdos (pedidos cero o infinitos, oscilaciones).
   - **Comentarios de los jugadores** (`comentarioJugador`): agrúpalos por tema.
3. **Informe** en `docs/mejoras/AAAA-MM-DD-informe.md` con: bitácoras analizadas, hallazgos ordenados por gravedad (crítico, alto, medio, bajo) con evidencia (archivo, ronda, evento), causa probable, cambio propuesto y si se implementa ahora o se deja pendiente.
4. **Implementación**: corrige primero los fallos críticos y altos. Para cada cambio de equilibrio del juego, añade o ajusta una prueba y valida con `tools/simular.mjs` que la métrica problemática mejora sin romper otras. Incluye la comparación antes/después en el informe.
5. **Registro**: añade cada bitácora procesada a `logs/INDEX.md` (fecha, archivo, rol, rondas, informe que la cubre). **Nunca borres ni modifiques las bitácoras originales.**
6. Actualiza `CHANGELOG.md`, sube `version_app` y abre un **PR** titulado `mejora: análisis de bitácoras AAAA-MM-DD`, con enlace al informe.
7. Si los hallazgos piden decisiones de diseño (p. ej., cambiar las reglas del mercado), no las impongas: déjalas como «Pendiente de decisión» en el informe y en el PR.

---

## 11. Lista de verificación antes de terminar

- [ ] `node --test tests/` pasa.
- [ ] `node tools/simular.mjs --rondas 30 --semilla 1` termina y genera una bitácora válida.
- [ ] El sitio carga desde un servidor estático local sin errores en la consola.
- [ ] Anfitrión y jugador se conectan en dos pestañas; los roles libres los ocupan bots.
- [ ] La escena coincide con `docs/diagrama-lowpoly.png` (distribución, paleta y objetos) y hay movimiento de producción, venta y entrega.
- [ ] Eurostat carga, o en su defecto el respaldo, y la fuente está indicada.
- [ ] Una propuesta Monte Carlo llega al jugador y Aceptar/Rechazar cambia (o no) sus parámetros.
- [ ] Bitácora descargable con el formato de la sección 8.
- [ ] README, CHANGELOG y `logs/INDEX.md` actualizados; PR abierto con resumen.
