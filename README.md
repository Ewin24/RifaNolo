# RifaNolo

Una página para organizar rifas: registras quién compró cada número, quién ya pagó, y sacas recibos e imágenes para compartir.

## De dónde salió

A un amigo le pusieron un comparendo de tránsito. La solución fue la de toda la vida: hacer una rifa para pagarlo.

Llevar la rifa en un cuaderno y un chat de WhatsApp se volvió un desorden rápido (quién apartó el 27, quién ya pagó, cuántos números quedan), así que nació esta página. El comparendo es el motivo; la herramienta sirve para cualquier rifa.

## Qué hace

- **Datos de la rifa:** nombre, premio, valor por número y cantidad de números, sin máximo.
- **Sorteo:** con qué lotería juega, la fecha y con qué cifras se gana.
- **Tablero:** tocas un número y registras al participante, su teléfono y si ya pagó. Los números ocupados se ven rellenos (verde si están pagados, ámbar si están pendientes) y los libres, vacíos.
- **Participantes:** lista con búsqueda por nombre, teléfono o número y filtro por pagados o pendientes. Desde cada uno se edita, y si tiene teléfono se abre WhatsApp con el mensaje de cobro o de confirmación ya escrito.
- **Varios números a la vez:** al vender, se pueden anotar más números para la misma persona.
- **Deshacer:** si liberas un número por error, el aviso trae un botón para devolverlo.
- **Ganador:** registras el número que salió, la app muestra quién lo tiene y genera la imagen del resultado.
- **Sin internet:** después de la primera visita, la página abre y guarda sin conexión (`public/sw.js`).
- **Recibo por número:** una imagen para descargar o compartir. Si el número no está pagado, sale como "Número apartado".
- **Imagen del tablero:** para mostrar qué números siguen libres.
- **Imagen para promocionar:** cuatro estilos (Fiesta, Elegante, Minimalista y Neón) con el premio, el valor, el sorteo y un contacto.
- **Excel:** exporta la lista y carga una lista existente, por si la rifa ya iba empezada.
- **Varias rifas** a la vez: la página abre en el listado de tus rifas y cada una tiene su propia vista. Con modo claro y oscuro.

## Dónde quedan los datos

Todo se guarda en el navegador donde abres la página (`localStorage`). No hay servidor, cuentas ni base de datos: nadie más ve tu rifa.

La contracara es que los datos viven solo en ese navegador. Para pasarlos a otro equipo, o para no perderlos si borras los datos de navegación:

1. En **Respaldo**, pulsa **Exportar respaldo**. Se descarga un archivo `.json` con todas tus rifas.
2. En el otro equipo, pulsa **Cargar respaldo** y elige ese archivo.

La app pide al navegador que no borre sus datos cuando falte espacio, avisa cuando hay números vendidos sin respaldo reciente y, en iPhone y iPad, advierte que Safari puede borrar los datos tras 7 días sin abrir la página si no está agregada a la pantalla de inicio.

## Cargar una lista desde Excel

La primera fila debe tener los nombres de las columnas:

| Columna | Obligatoria | Contenido |
|---|---|---|
| `Numero` | Sí | El número de la rifa (`7` o `07`) |
| `Participante` | Sí | Quién lo tiene. Las filas sin participante se ignoran |
| `Telefono` | No | Teléfono del participante |
| `Estado` | No | `Pagado` o `Pendiente`. Si la columna no existe, todo se carga como pagado |
| `Fecha` | No | Fecha de compra |

La forma más fácil de empezar es pulsar **Exportar lista a Excel**, llenar ese archivo y volver a cargarlo.

Los números van de 0 a la cantidad menos uno: una rifa de 100 números usa del `00` al `99`, que es lo que encaja con las dos últimas cifras de una lotería.

## Desarrollo

Es un sitio estático sin paso de compilación: HTML, CSS y JavaScript. Solo necesitas [Node.js](https://nodejs.org) para las pruebas y para Wrangler.

```bash
npm test                          # pruebas de la lógica
npx wrangler dev --port 8791      # servidor local en http://localhost:8791
```

| Archivo | Contenido |
|---|---|
| `public/index.html` | La página |
| `public/styles.css` | Estilos y temas claro y oscuro |
| `public/raffle.js` | Lógica pura: validación, Excel, respaldo, paginación |
| `public/app.js` | Interfaz y guardado en el navegador |
| `public/images.js` | Dibujo del recibo, el tablero y la promoción |
| `public/theme.js` | Aplica el tema guardado antes de pintar la página |
| `public/vendor/` | [SheetJS](https://sheetjs.com), para leer y escribir Excel |
| `public/_headers` | Cabeceras de seguridad para Cloudflare |
| `test/raffle.test.js` | Pruebas de la lógica |

## Desplegar en Cloudflare

```bash
npx wrangler login
npm run deploy
```

`wrangler.jsonc` publica la carpeta `public/` como archivos estáticos de Cloudflare Workers.

La dirección pública está escrita en `public/index.html` (canonical, Open Graph y datos estructurados), `public/robots.txt` y `public/sitemap.xml`. Si cambias de dominio, actualízala en esos tres archivos.

## Antes de hacer tu rifa

En muchos lugares las rifas abiertas al público están reguladas. Si la tuya va más allá de amigos y familia, revisa la norma de tu ciudad o país.
