# SimLinPro

Simulación multijugador **low-poly en 3D** de líneas de producción —**panadería**, **textil** y **ensamble electrónico**— que funciona entera en el navegador y se publica en GitHub Pages sin compilar nada.

**Jugar:** <https://edgar-rodriguez-art.github.io/ghLP0112-simLinPro/>

![Escena 3D de SimLinPro](docs/captura-escena.png)

- **Three.js 0.187.0** para la escena (low-poly, `flatShading`, sin texturas) y **PeerJS 1.5.5** (WebRTC) para el multijugador, ambos por CDN (jsDelivr) con versión fijada.
- El **anfitrión** es el servidor: guarda el estado, mueve a los bots, ejecuta **Monte Carlo** en un Web Worker y envía propuestas a los jugadores.
- Demanda y precios parametrizados con series de **Eurostat (España)**: producción y precios industriales (NACE C10, C13 y C26) e IPCA.
- Cada jugador descarga su **bitácora** JSON. Al subirla a `logs/`, Claude Code puede analizar las partidas y mejorar el juego (modo B de `CLAUDE.md`).

## Cómo se juega

1. **Anfitrión:** abre la página, configura la partida (duración de la ronda, nº de rondas, semilla, volatilidad y averías) y pulsa **Crear sala**. Comparte el **código** de 6 caracteres o el enlace `?sala=CODIGO`.
2. **Jugadores:** abren el enlace (o escriben el código) y pulsan **Conectar**. Ven en tiempo real qué roles están libres u ocupados. Eligen un rol libre y un alias, y pulsan **Entrar**.
3. El anfitrión pulsa **Iniciar partida**. Los roles que nadie ocupa los juegan **bots**, y los proveedores son siempre bots.
4. Cada **ronda equivale a un día**: decisión (40 % del tiempo) → compras de insumos → producción → venta mayorista → entrega → cierre.
5. Durante la **decisión** ajustas tus parámetros. Los cambios se aplican **al inicio de la siguiente fase de producción**. Con **✔ Listo** avisas de que has terminado: si todos lo pulsan, la fase de decisión acaba antes.
6. Al **cierre**, Monte Carlo simula tus próximas 5 rondas (1.000 iteraciones). Si encuentra una mejora clara, te llega una **propuesta** con su explicación y un mini histograma: **Aceptar** o **Rechazar**. La propuesta caduca al final de la fase de decisión.
7. Al terminar verás el **ranking** (margen y nivel de servicio). Descarga tu bitácora con **⬇ Descargar bitácora** y súbela a `logs/` (ver [logs/README.md](logs/README.md)).

| Rol | Plazas | Decide |
|---|---|---|
| Anfitrión | 1 (crea la sala) | duración, rondas, semilla, volatilidad, averías, pausa, expulsar, propuestas manuales |
| Productor · Panadería / Textil / Electrónica | 1 cada uno | proveedor, insumo por pedido, punto de pedido, capacidad por turno, turnos (1–3), lote, % de control de calidad, precio mayorista, mantenimiento |
| Distribuidor | hasta 4 (el 1 siempre es bot) | productos, margen, camiones, capacidad por camión, frecuencia de reparto, stock de seguridad |
| Comprador | hasta 8 (los 3 primeros son bots, uno por sector) | sector, cantidad, precio máximo, prioridad (precio, plazo o calidad), distribuidor preferido, tolerancia a retrasos |
| Proveedores | 2 por sector, siempre bots | — |

**Controles de la escena:** arrastra para girar, usa la rueda o pellizca para hacer zoom, y pulsa un edificio para enfocarlo y ver su ficha. **🧭 Vista isométrica** restablece la cámara. Con `?debug=1` se muestran los FPS.

## Red y limitaciones conocidas

- La conexión es **WebRTC entre navegadores** (PeerJS). La señalización usa el PeerServer público y gratuito `0.peerjs.com` (no requiere cuenta). Solo se configuran servidores **STUN** públicos (Google), **sin TURN**.
- **Sin servidor TURN, algunas redes corporativas, de universidades o con NAT estricta pueden impedir la conexión.** En ese caso, conectaos a **la misma red** (la misma wifi) o usad un **punto de acceso móvil**.
- El estado del mundo **solo existe en el navegador del anfitrión**: si recarga o cierra la pestaña, la sala se cierra y los jugadores ven «Sala cerrada» (pueden descargar su bitácora).
- Si un jugador se desconecta, un **bot** juega su rol desde la siguiente fase, con los mismos parámetros. Si vuelve **con el mismo alias en menos de 2 minutos**, recupera el rol (el cliente intenta reconectar una vez por sí solo).
- La barra superior muestra siempre el estado de la conexión y la **latencia** (PING/PONG cada 2 s). La desconexión se detecta por latido, porque WebRTC no siempre avisa cuando el otro extremo se cierra.
- **Modo local** (`?red=local`): anfitrión y jugadores en **pestañas del mismo navegador**, sin red (BroadcastChannel). Es útil para probar y para hacer demostraciones sin conexión.
- **PeerServer propio** (opcional): `?peerhost=mi.servidor&peerport=443&peerpath=/`.

## Datos de Eurostat

- API de difusión de Eurostat (JSON-stat 2.0, sin clave), España (`geo=ES`), últimos 36 meses, con caché de 24 h en `localStorage`.
- Series (configurables en `js/config.js → EUROSTAT_SERIES`): producción industrial `sts_inpr_m` y precios industriales `sts_inpp_m` para NACE C10, C13 y C26, e IPCA. Para el IPCA se prueba primero `prc_hicp_minr` (ECOICOP v2, base 2025 = 100, vigente desde los datos de enero de 2026) y, si no responde, la tabla antigua `prc_hicp_midx`.
- De cada serie se calcula la **tendencia** (variación interanual media), la **volatilidad** (desviación típica de las variaciones mensuales desestacionalizadas) y la **estacionalidad** (índice mensual medio). Con ellas se fijan la demanda de los compradores bot, el precio de los insumos y la probabilidad de retrasos y averías. El calendario está comprimido: un mes simulado son 5 rondas.
- Si la API falla (red, CORS o código no válido), se usa `data/eurostat-respaldo.json` y el panel del anfitrión muestra «Datos de respaldo del AAAA-MM».
- **Atención:** el respaldo actual contiene **valores sintéticos plausibles** (`"sintetico": true`), porque la API no era accesible desde el entorno de desarrollo. Con conexión, el juego descarga los datos reales y los guarda en caché. También puedes sustituir el archivo por datos reales con el mismo formato.

## Desarrollo

No hay compilación: módulos ES nativos más un *import map* en `index.html`.

```bash
python3 -m http.server 8000      # y abre http://localhost:8000/ (o ?red=local para dos pestañas)
node --test tests/               # pruebas del motor, bots, Monte Carlo, protocolo, datos y bitácora
node tools/simular.mjs --rondas 30 --semilla 1          # partida solo con bots → logs/ejemplos/
node tools/analizar-logs.mjs logs/ejemplos/*.json       # resumen de bitácoras (modo B)
```

La lógica pura (`js/motor/`, `js/red/protocolo.js`, `js/bitacora.js`, `js/datos/eurostat.js`) no depende del DOM ni de Three.js, así que se puede ejecutar en Node. La arquitectura está en [docs/arquitectura.md](docs/arquitectura.md) y las reglas del proyecto, en [CLAUDE.md](CLAUDE.md).

**Publicación:** GitHub Pages desde la rama `main`, carpeta `/` (raíz). El archivo `.nojekyll` evita el procesado con Jekyll.

## Accesibilidad

- Contraste AA en los paneles.
- Los estados nunca dependen solo del color: llevan iconos y texto (BOT o 👤 alias, ⚠ Sin stock, 🔧 Avería).
- Se puede navegar con el teclado: pestañas con flechas, foco visible y etiquetas de la escena enfocables.
- Las fases y los avisos se anuncian con `aria-live`.
