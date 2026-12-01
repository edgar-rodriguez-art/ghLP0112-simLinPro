# Bitácoras de partidas

Las bitácoras sirven para que Claude Code analice las partidas reales y mejore el juego (modo B de `CLAUDE.md`).

## Cómo subir tu bitácora

1. Al terminar (o cuando quieras), pulsa **⬇ Descargar bitácora** en la barra superior. Si eres el anfitrión, el botón es **⬇ Bitácora de la sala** e incluye los KPIs y parámetros de todos los actores.
2. Escribe, si quieres, un comentario («¿Qué falló o qué mejorarías?»).
3. En GitHub, entra en la carpeta `logs/` del repositorio → **Add file → Upload files**, arrastra el archivo `AAAAMMDD-HHMM_<rol>_<sala>.json` y haz *commit* (directamente o en un Pull Request).
4. No cambies el nombre ni el contenido del archivo.

## Privacidad

La bitácora **no guarda datos personales**: solo el alias que elegiste, el navegador y la resolución (para diagnosticar rendimiento), la latencia, los FPS, tus parámetros y KPIs, los eventos y los errores técnicos.

## Formato

`formato: "simlinpro-bitacora"`, `version_formato: 1` (ver la sección 8 de `CLAUDE.md`). La bitácora del anfitrión añade dos campos opcionales: `jugadores` (alias, rol y latencia) y `resumenFinal` (ranking). En ella, `rondas[].kpis` tiene la forma `{ global, actores: {id: kpis} }` y `rondas[].parametros` es un mapa por actor.

## Carpetas

- `logs/*.json`: bitácoras reales subidas por los jugadores. **No se borran ni se modifican.**
- `logs/ejemplos/`: bitácoras generadas con `node tools/simular.mjs` (solo bots).
- `logs/INDEX.md`: registro de las bitácoras ya procesadas y del informe que las cubre.

Para analizar: `node tools/analizar-logs.mjs --nuevas` (las que aún no están en el índice) o `node tools/analizar-logs.mjs logs/<archivo>.json`.
