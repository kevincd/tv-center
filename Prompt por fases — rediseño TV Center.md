# Prompt por fases — rediseño TV Center

Dec 16, 2026 · @Kevin

## Cómo usar este prompt

El rediseño se aplica en 9 fases (0 a 8), y cada una termina en un punto de control donde tú revisas antes de seguir.

1. Abre una sesión nueva del agente (Claude Code u otro) en el repositorio de TV Center.
2. Pega como primer mensaje las secciones **Contexto**, **Reglas de trabajo** y **Especificación visual**. Termina con: "Confirma que lo has entendido y ejecuta solo la Fase 0".
3. Revisa el informe de la Fase 0. Corrige lo que haga falta en las fases siguientes antes de pegarlas.
4. Pega cada fase por separado. Al terminar, el agente debe parar y entregar el informe de cierre. Pruébalo en el navegador, haz commit y pega la siguiente.
5. Al final, pega el **Prompt de revisión final**.

Cada prompt está en un bloque de código Markdown. Cópialo con el botón de copiar del bloque, así el agente recibe el `.md` exacto, con encabezados, listas y negritas. Para tener el documento entero como archivo `.md`, expórtalo en Markdown.

Si una fase sale mal, pide "revierte la Fase N" (cada fase es un commit) y repítela con más detalle. Si el agente propone algo fuera de la fase, apúntalo para después.

Referencia visual: el lienzo [TV Center — rediseño de interfaz](https://claude.ai/artifact/ByvjkKJBscymd4LEK2bNjn). Si el agente puede ver imágenes, adjunta una captura de cada pantalla.

## Contexto

*(Pegar al agente)*

```markdown
# Contexto

Vas a rediseñar la interfaz de **TV Center**, una aplicación web personal para explorar un catálogo de películas y series (metadatos de IMDb), elegir una fuente de reproducción y reproducirla. Tiene perfiles compartidos entre dispositivos.

## Estado actual

- Fondo negro, logo rojo.
- Barra superior con 9 controles en fila: Reproducir URL, Usuario (select), Nuevo usuario, Ver (Catálogo), Catálogo IMDb, Fuente (IMDb), Fuentes, Tipo (Todos), Idioma y Seeds ≥.
- Texto de ayuda y rejilla de pósters con título, tipo, año, nota IMDb y botón "Ver torrents".
- Lo descargado se marca a mano.

## Objetivo

Una interfaz moderna, limpia y eficiente, al nivel de las plataformas de streaming actuales, sin perder ninguna función:

- Cabecera con navegación por secciones, buscador grande y perfil.
- Barra de filtros compacta: tipo segmentado, géneros como chips, Idioma, Calidad y Orden.
- Sección "Continuar viendo" con progreso.
- Tarjetas con calidad, idioma y nota encima del póster, botón de reproducir al pasar el ratón y check de "Visto".
- Ficha lateral (panel deslizante) con sinopsis, acciones y lista de fuentes ordenada por salud y calidad.
- Diseño adaptable a escritorio, tablet y móvil, con barra de navegación inferior en móvil.
- Accesible (teclado, contraste, lectores de pantalla) y rápido con catálogos grandes.
```

## Reglas de trabajo

*(Pegar al agente)*

```markdown
# Reglas de trabajo

1. **Una fase cada vez.** Ejecuta solo la fase que te indique. No adelantes trabajo de fases futuras aunque lo veas fácil.
2. **No rompas la lógica existente.** Llamadas a la API, perfiles, reproducción por URL, filtros y marcado de descargados deben seguir funcionando igual. Cambia la presentación; si hace falta tocar lógica, explícalo antes y espera confirmación.
3. **Usa el stack actual.** No añadas frameworks ni librerías de UI nuevas sin preguntar. Si el proyecto es Angular, usa componentes standalone, signals donde ya se usen y `ChangeDetectionStrategy.OnPush` en los componentes nuevos.
4. **Componentes pequeños y reutilizables.** Un componente por pieza (cabecera, barra de filtros, tarjeta, ficha, fila de fuente). Nada de estilos inline sueltos: todo sale de los tokens de la Fase 1.
5. **Idioma.** Textos de la interfaz en español. Nombres de código en inglés.
6. **Commit por fase** con el mensaje `feat(ui): fase N — <resumen>`. No hagas push.
7. **Verifica antes de cerrar.** Compila, pasa el linter y los tests existentes, y comprueba la pantalla a 1440, 1024, 768 y 390 px de ancho.
8. **Informe de cierre** al terminar cada fase, y luego PARA y espera:
    - Archivos creados y modificados.
    - Qué se ha hecho y qué no.
    - Decisiones tomadas y por qué.
    - Cómo probarlo (pasos concretos).
    - Riesgos o dudas para la siguiente fase.
9. **Si algo no encaja** con lo que encuentras en el código, no improvises: pregunta con opciones concretas.
```

## Especificación visual

*(Pegar al agente)*

```markdown
# Especificación visual

Tema oscuro único. Todos los valores se definen como variables CSS en la Fase 1 y no se escriben a mano en ningún otro sitio.

## Colores

| Token | Valor | Uso |
| --- | --- | --- |
| `--bg` | `#0D0E11` | Fondo de la página |
| `--surface` | `#16181D` | Tarjetas, paneles |
| `--surface-2` | `#1A1C21` | Botones secundarios, inputs |
| `--surface-hover` | `#262931` | Hover de botones fantasma |
| `--border` | `#2A2D35` | Bordes de controles |
| `--divider` | `#22252C` | Separadores y bordes suaves |
| `--text` | `#ECEDEF` | Texto principal |
| `--text-2` | `#C4C8CF` | Texto secundario (sinopsis) |
| `--muted` | `#9BA1AB` | Metadatos, etiquetas |
| `--accent` | `#C9363C` | Botón primario, progreso, play (texto blanco encima) |
| `--focus` | `#8AB4FF` | Anillo de foco |
| `--rating` | `#FFD43B` | Estrella y nota |
| `--ok` / `--warn` / `--off` | `#51CF66` / `#FCC419` / `#868E96` | Salud de fuentes: más de 200, 50–200, menos de 50 seeds |
| `--seen` | `#2F9E44` | Insignia "Visto" |

## Tipografía

- Inter (400, 500, 600, 700) para la interfaz; Space Grotesk (500, 700) para el logo y los títulos de sección.
- Cargar con `font-display: swap`.
- Tamaños: cuerpo 14 px, metadatos 12–13 px, títulos de sección 20 px, título de la ficha 34 px, insignias 11 px en negrita.

## Espaciado y forma

- Escala de 4 px: 4, 8, 12, 16, 20, 24, 32, 48, 64.
- Radios: 5 px insignias, 8 px chips cuadrados, 10 px botones e inputs, 12 px tarjetas, 17–18 px chips de género (píldora).
- Contenido centrado, ancho máximo 1360 px, margen lateral 32 px (16 px en móvil).

## Controles

- Altura mínima 40 px en escritorio y 44 px en táctil.
- Iconos SVG de trazo de 1,6 px, nunca emojis.
- Transiciones de 150–200 ms con `ease`, desactivadas con `prefers-reduced-motion`.

## Contraste

- Texto normal 4,5:1 como mínimo; texto grande 3:1.
- El blanco sobre `--accent` cumple; no pongas texto de color acento sobre el fondo oscuro.
```

## Fase 0 — Auditoría (sin cambios)

*(Pegar al agente)*

```markdown
# Fase 0 — Auditoría (sin cambios)

**Objetivo:** entender el código antes de tocarlo. En esta fase no modifiques ningún archivo.

Entrega un informe con:

1. Stack y versiones: framework, gestor de estado, librería de UI si la hay, sistema de estilos (CSS, SCSS, Tailwind…), build y tests.
2. Mapa de la pantalla actual: qué componente pinta la cabecera, los filtros, la rejilla y la tarjeta, y dónde está el flujo de "Ver torrents".
3. Datos disponibles por título: campos que llegan de la API (título, tipo, año, nota, póster, sinopsis, duración, géneros, idioma, calidad…). Marca los que faltan para el nuevo diseño.
4. Datos por fuente: calidad, tamaño, idioma, seeds, peers, códec, audio. Marca los que faltan o habría que calcular a partir del nombre.
5. Cómo funcionan hoy los perfiles, el marcado de descargados y la reproducción por URL. ¿Existe ya algún dato de progreso de visionado?
6. Estilos globales actuales y qué conflictos pueden dar con los tokens nuevos.
7. Riesgos detectados y una propuesta de ajuste del plan de fases, si ves algo que cambiar.

Termina con esta tabla:

| Requisito del diseño | ¿Hay datos? | Qué haría falta |
| --- | --- | --- |
```

## Fase 1 — Tokens y estilos base

*(Pegar al agente)*

```markdown
# Fase 1 — Tokens y estilos base

**Objetivo:** crear la base visual sin cambiar todavía la estructura de las pantallas.

1. Crea un archivo de tokens (`styles/tokens.css` o `_tokens.scss`, según el proyecto) con todas las variables de la Especificación visual, más:
    - Escala de espaciado `--space-1` … `--space-16`.
    - Radios `--radius-sm`, `--radius-md`, `--radius-lg`, `--radius-pill`.
    - Sombra `--shadow-panel: -20px 0 60px rgba(0,0,0,.5)`.
2. Carga Inter y Space Grotesk con `preconnect` y `display=swap`. Si es posible, alójalas en local.
3. Estilos globales: `body` con `--bg`, `--text` e Inter 14 px; reset ligero; `box-sizing: border-box`; `button`, `input` y `select` heredan la fuente.
4. Anillo de foco global con `:focus-visible`: 2 px de `--focus` y 2 px de separación. Quita cualquier `outline: none` sin sustituto.
5. Bloque `@media (prefers-reduced-motion: reduce)` que anule transiciones y animaciones.
6. Clases utilitarias mínimas:
    - `.sr-only`: texto solo para lectores de pantalla.
    - `.container`: máximo 1360 px, centrado, margen lateral responsive.
7. Componentes base reutilizables:
    - **Button**: variantes `primary`, `secondary`, `ghost` e `icon`, con estados hover, active, disabled y focus.
    - **Chip**: con `aria-pressed`.
    - **Select** estilizado.
    - **Badge**: insignia oscura semitransparente para los pósters.
8. Sustituye los colores escritos a mano en los estilos actuales por los tokens equivalentes, sin cambiar la maquetación.

## Criterio de aceptación

- La app se ve casi igual, pero con la paleta y la tipografía nuevas.
- No queda ningún color hexadecimal fuera del archivo de tokens. Compruébalo con una búsqueda y pon el resultado en el informe.
```

## Fase 2 — Cabecera

*(Pegar al agente)*

```markdown
# Fase 2 — Cabecera

**Objetivo:** sustituir la barra de 9 controles por una cabecera limpia, fija arriba.

## Contenedor

- Componente `AppHeader`, 64 px de alto, `position: sticky; top: 0`.
- Fondo `rgba(13,14,17,.92)` con `backdrop-filter: blur(12px)` y borde inferior `--divider`.
- Contenido dentro de `.container`, en fila, con 28 px de separación.

## Elementos (de izquierda a derecha)

1. **Logo:** icono SVG de pantalla con play en `--accent` y "TV Center" en Space Grotesk 700, 19 px. Enlace a Inicio.
2. **Navegación** (`<nav aria-label="Secciones">`): Inicio, Películas, Series, Mi lista, Descargados.
    - Botones fantasma de 40 px; el activo con fondo `#22252C`, texto blanco y `aria-current="page"`.
    - Películas y Series fijan el filtro de tipo. Descargados muestra solo lo marcado.
    - Mi lista puede quedar vacía con un estado vacío si aún no existe el dato.
3. **Buscador:** ocupa el espacio libre (mínimo 160 px, máximo 420 px, pegado a la derecha).
    - Input de 40 px con icono de lupa y placeholder "Buscar títulos, actores, géneros…".
    - `<label>` oculto con `.sr-only` e indicador "Ctrl K".
    - Atajo Ctrl/Cmd + K para darle el foco (escucha solo ese atajo y no bloquees otros).
    - Filtrado con debounce de 250 ms. Esc vacía el texto.
4. **Botón icono "Reproducir desde URL o magnet"** (`aria-label` y `title`): abre un diálogo modal con un input y el botón Reproducir. Reutiliza la lógica actual de "Reproducir URL".
5. **Botón icono "Ajustes y fuentes"**: abre un panel o diálogo con lo que antes estaba en la barra (Fuente IMDb, gestión de Fuentes, Ver/Catálogo) y el texto "Perfiles compartidos entre dispositivos y redes".
6. **Perfil:** avatar circular de 34 px con la inicial y un color por perfil, nombre y flecha.
    - Abre un menú con la lista de perfiles (cambia de perfil al elegir), "Nuevo usuario" y el identificador corto (p. ej. `cffe8ac2`) en texto pequeño `--muted`.
    - El menú se cierra con Esc y al hacer clic fuera, y es navegable con flechas.

## Al terminar

- Elimina de la vista principal los controles antiguos que hayan pasado a estos menús.
- **Comprueba que cada función antigua sigue siendo accesible** y lista en el informe dónde ha quedado cada una.
```

## Fase 3 — Barra de filtros

*(Pegar al agente)*

```markdown
# Fase 3 — Barra de filtros

**Objetivo:** filtros compactos en una sola línea que se reparte en varias si no cabe.

Componente `FilterBar` debajo de la cabecera: flex con `flex-wrap: wrap`, 12 px de separación, 20 px de margen inferior y borde inferior `--divider`.

1. **Tipo** (segmentado, `role="group" aria-label="Tipo"`): Todos, Películas, Series.
    - Contenedor `--surface` con borde y 3 px de relleno; botones de 34 px.
    - El activo con fondo `#2E323B`, texto blanco y `aria-pressed="true"`.
2. **Géneros** (chips en píldora de 34 px): Todos más los géneros reales del catálogo.
    - Calcúlalos a partir de los datos; máximo 8 visibles y "Más…" si hay más.
    - El activo con fondo `--text` y texto `--bg`. Selección única de momento.
3. **A la derecha** (`margin-left: auto`), selects con etiqueta visible:
    - **Idioma:** Cualquiera, Español, VOSE…
    - **Calidad:** Todas, 4K, 1080p, 720p.
    - **Orden:** Mejor valoradas, Más recientes, A–Z.
4. El filtro **Seeds ≥** desaparece de la vista. Pasa a Ajustes como "Ocultar fuentes con menos de N seeds" y se aplica en la lista de fuentes de la ficha (Fase 6).
5. **Estado en la URL:** refleja tipo, género, idioma, calidad, orden y búsqueda en query params (`?tipo=serie&genero=drama&orden=year`) para que el botón Atrás y los enlaces funcionen. Al cargar, lee esos parámetros.
6. **Contador** encima de la rejilla: "Catálogo · 12 títulos" ("1 título" en singular). Con filtros activos, añade un botón "Limpiar filtros".
7. **Estado vacío:** recuadro con borde discontinuo, "Sin resultados", "Prueba con otro término o quita algún filtro." y el botón "Limpiar filtros".

Toda la lógica de filtrado debe quedar en un servicio o store, no dentro de los componentes visuales.
```

## Fase 4 — Grid y tarjetas

*(Pegar al agente)*

```markdown
# Fase 4 — Grid y tarjetas

**Objetivo:** rejilla adaptable y tarjeta nueva con la información clave a la vista.

## Rejilla

`display: grid; grid-template-columns: repeat(auto-fill, minmax(176px, 1fr)); gap: 24px 18px`. Salen unas 6–7 columnas a 1440 px y 3 en móvil (Fase 7).

## Componente `TitleCard` (`<article>`)

1. **Póster** dentro de un `<button>` con `aria-label="Abrir ficha de <título>"`:
    - `aspect-ratio: 2/3`, radio de 12 px, `object-fit: cover`, `loading="lazy"`, `decoding="async"`.
    - `srcset` con 2–3 tamaños si la fuente de imágenes lo permite.
    - Mientras carga: bloque `--surface` con animación de brillo suave.
    - Si la imagen falla: fondo de color derivado del título con el título en Space Grotesk 22 px.
2. **Insignias** arriba a la izquierda: calidad máxima disponible (4K, 1080p, 720p) e idioma (ES, VOSE). Fondo `rgba(0,0,0,.62)`, texto blanco, 11 px en negrita, radio de 5 px.
3. **Nota** arriba a la derecha: "★ 8.8" en `--rating`, con el mismo fondo.
4. **Hover y foco:** la tarjeta sube 4 px y aparece una capa `rgba(0,0,0,.55)` con un círculo de play de 56 px en `--accent`. Con teclado debe verse lo mismo con `:focus-visible`.
5. **Visto:** si está marcado, capa oscura con la insignia "✓ Visto" en `--seen`.
6. **Debajo del póster:**
    - Título: 14 px, 600, una línea con elipsis y `title` con el nombre completo.
    - Metadatos: "Película · 2014" (12 px, `--muted`).
    - A la derecha, botón icono de 32 px para marcar o quitar Visto (`aria-label` dinámico). Sustituye al marcado manual de descargados actual y usa su misma lógica y persistencia.
7. **Clic en el póster** → abre la ficha (Fase 6). El antiguo botón "Ver torrents" desaparece de la tarjeta, porque las fuentes se ven en la ficha.

## Rendimiento

Si el catálogo puede pasar de unos 200 títulos, usa scroll virtual o paginación infinita con `IntersectionObserver` y un `trackBy` estable por id. Indica en el informe cuál has elegido y por qué.
```

## Fase 5 — Continuar viendo

*(Pegar al agente)*

````markdown
# Fase 5 — Continuar viendo

**Objetivo:** que retomar lo que se estaba viendo cueste un clic.

1. **Datos:** si la Fase 0 confirmó que no hay progreso de visionado, crea un modelo mínimo por perfil:
    ```ts
    { titleId, season?, episode?, positionSec, durationSec, updatedAt }
    ```
    - Guárdalo donde se guardan los perfiles, para que se comparta entre dispositivos.
    - Actualízalo desde el reproductor cada 15 s y al pausar o cerrar.
    - Si guardarlo en el servidor necesita un endpoint nuevo, para y propónlo antes de implementarlo.
2. **Sección** encima del catálogo, título "Continuar viendo" (Space Grotesk 20 px).
    - Solo aparece en Inicio, sin búsqueda activa y si hay elementos.
    - Máximo 6, ordenados por `updatedAt` descendente.
3. **Tarjeta horizontal** (rejilla `repeat(auto-fill, minmax(300px, 1fr))`, 16 px de separación):
    - Miniatura de 96 px de ancho a la izquierda.
    - Título (15 px, 600).
    - Episodio "T2 · E5 — «Nombre»" o "Película" (13 px, `--muted`).
    - Barra de progreso de 4 px en `--accent` y tiempo restante "24 min restantes".
4. **Clic** → reproduce directamente desde la posición guardada con la última fuente usada. Botón secundario o menú contextual con "Ver ficha" y "Quitar de Continuar viendo".
5. Si se ha visto más del 90 %, el título sale de la lista y se marca como Visto. En una serie, pasa al siguiente episodio con progreso 0.
````

## Fase 6 — Ficha lateral y fuentes

*(Pegar al agente)*

```markdown
# Fase 6 — Ficha lateral y fuentes

**Objetivo:** ver detalle y elegir fuente sin salir del catálogo.

## Panel `TitleDrawer`

1. Se abre desde la derecha (560 px de ancho, 100 % en móvil) sobre un fondo `rgba(0,0,0,.6)`. Animación de entrada de 200 ms. `role="dialog"`, `aria-modal="true"` y `aria-label` con el título.
2. **Gestión del foco:**
    - Al abrir, el foco va al botón Cerrar y queda atrapado dentro del panel.
    - Al cerrar, vuelve a la tarjeta de origen.
    - Se cierra con Esc, con el botón ✕ y con clic en el fondo.
    - Bloquea el scroll de la página mientras está abierto.
3. **Ruta propia:** `/titulo/:id` o `?titulo=:id`, para poder compartir el enlace y que Atrás cierre el panel.
4. **Cabecera de 220 px:** imagen de fondo (backdrop o póster ampliado con degradado inferior para legibilidad), metadatos "Película · 2014 · 2 h 49 min" y título en Space Grotesk 34 px.
5. **Acciones:** "▶ Reproducir mejor fuente" (primario, 46 px), "+ Mi lista" y "Marcar como visto / ✓ Visto" (secundarios).
6. **Sinopsis** (15 px, `--text-2`, interlineado 1,6) y fila de datos: Valoración, Género, Duración. En series, selector de temporada y lista de episodios con su estado de visto.

## Lista de fuentes (sustituye a la pantalla "Ver torrents")

- Título "Fuentes disponibles" y subtítulo "Ordenadas por salud y calidad".
- **Cada fila:**
    - Insignia de calidad.
    - Idioma y tamaño: "Castellano · 2,4 GB".
    - Códec y audio en `--muted`: "HEVC · HDR10 · EAC3 5.1".
    - Indicador de salud: punto de color **más** texto "512 seeds" (nunca solo color).
    - Botón Reproducir de 40 px con `aria-label` completo.
- **Orden:** primero las que cumplen las preferencias del perfil (idioma y calidad máxima), después por seeds. La primera lleva la etiqueta "Recomendada" y es la que usa "Reproducir mejor fuente".
- Aplica aquí el umbral de seeds de Ajustes. Las fuentes ocultas se muestran con "Mostrar N fuentes con pocas seeds".
- Si la calidad, el idioma o el códec no vienen como campos, extráelos del nombre del archivo con una función pura y testeada (`parseReleaseName`), con al menos 10 casos de test.
- **Estados:** cargando (filas esqueleto), error (mensaje y botón Reintentar) y sin fuentes (mensaje claro).
```

## Fase 7 — Responsive y móvil

*(Pegar al agente)*

```markdown
# Fase 7 — Responsive y móvil

**Objetivo:** que todo funcione bien en tablet y móvil, con controles táctiles cómodos.

## Puntos de corte

| Dispositivo | Ancho |
| --- | --- |
| Escritorio | ≥ 1024 px |
| Tablet | 768–1023 px |
| Móvil | < 768 px |

## Cambios

1. **Tablet:** la navegación de la cabecera se queda solo con iconos o pasa a un menú; el buscador se encoge; los selects de filtros bajan a una segunda línea.
2. **Móvil, cabecera:**
    - Primera fila: logo y avatar.
    - Segunda fila: buscador a todo el ancho (44 px).
    - Debajo: chips de tipo con scroll horizontal y botón "Filtros · N" (N = filtros activos).
    - "Filtros" abre una hoja inferior (*bottom sheet*) con género, idioma, calidad y orden, y botones Aplicar y Limpiar.
3. **Móvil, navegación inferior fija:**
    - 72 px + `env(safe-area-inset-bottom)`.
    - 4 destinos con icono y texto de 11 px: Inicio, Mi lista, Descargados, Abrir URL.
    - El activo en blanco, el resto en `--muted`.
    - Añade relleno inferior al contenido para que no quede tapado.
4. **Rejilla en móvil:** 3 columnas fijas con 10–14 px de separación; insignias de 10 px; solo la nota encima del póster (calidad e idioma pasan a la ficha).
5. **Continuar viendo en móvil:** carrusel horizontal con `scroll-snap`; tarjetas de 220 px y se ve asomar la siguiente.
6. **Ficha en móvil:** a pantalla completa, con cierre deslizando hacia abajo si es fácil de implementar; si no, solo el botón ✕.
7. **Táctil:** todos los objetivos de toque de 44 px como mínimo; nada que dependa solo del hover (el play de la tarjeta se sustituye por el toque directo).

Prueba en 390×844 y 768×1024 y añade capturas al informe si puedes.
```

## Fase 8 — Accesibilidad, rendimiento y pulido

*(Pegar al agente)*

```markdown
# Fase 8 — Accesibilidad, rendimiento y pulido

**Objetivo:** cerrar con calidad de producción.

## Accesibilidad

1. Recorre toda la app solo con teclado (Tab, Shift+Tab, Enter, Esc, flechas en menús): todo se puede usar, el orden es lógico y el foco siempre se ve.
2. Pasa axe o Lighthouse en Inicio, con la ficha abierta y en móvil. Objetivo: 0 errores críticos y Lighthouse Accesibilidad ≥ 95.
3. Revisa que:
    - No haya elementos clicables que no sean `<button>` o `<a>`.
    - Todos los botones solo de icono tengan `aria-label`.
    - Los SVG decorativos lleven `aria-hidden="true"`.
    - Haya un solo `<h1>` por vista y la jerarquía de encabezados sea correcta.
4. Avisa con `aria-live="polite"` de los cambios de resultados ("12 títulos") y de las acciones ("Marcado como visto").

## Rendimiento

5. Lighthouse Rendimiento ≥ 90 en escritorio. LCP < 2,5 s y CLS < 0,1. Reserva el espacio de las imágenes con `aspect-ratio` para que no haya saltos.
6. Carga diferida de la ficha y del diálogo de URL (lazy loading del componente o de la ruta).
7. Caché en memoria de los resultados del catálogo y de las fuentes por título, con un tiempo de vida razonable (p. ej. 10 min).

## Pulido

8. Notificaciones breves (*toasts*) para confirmar acciones: "Añadido a Mi lista" o "Marcado como visto", con opción Deshacer durante 5 s.
9. Estados de carga con esqueletos en la rejilla, en Continuar viendo y en las fuentes. Nunca una pantalla en blanco.
10. Página de error amable si falla la API, con el botón Reintentar.
11. Revisa microcopias: todo en español, sin mezclar "torrents" y "fuentes" (usa "fuentes"), plurales correctos.

Incluye en el informe las puntuaciones de Lighthouse antes y después.
```

## Prompt de revisión final

*(Pegar al agente al terminar la Fase 8)*

```markdown
# Revisión final

Revisa todo el trabajo de las fases 1 a 8 como si fueras un revisor exigente que no lo ha hecho. No añadas funciones nuevas. Entrega:

1. Lista de funciones de la interfaz antigua y dónde está cada una ahora. Señala cualquiera que se haya perdido.
2. Inconsistencias visuales: colores o tamaños fuera de los tokens, espaciados irregulares, estados hover o foco que falten.
3. Código: componentes duplicados, lógica dentro de la vista, `any` o tipos débiles, suscripciones sin cerrar, `console.log` olvidados.
4. Tests: qué está cubierto y qué falta (como mínimo filtros, `parseReleaseName`, orden de fuentes y progreso).
5. Lista priorizada de correcciones (alta, media, baja). Aplica solo las de prioridad alta y para.
```

**Checklist para ti antes de dar el rediseño por terminado:**

- [ ] Todas las funciones antiguas siguen accesibles (perfiles, nuevo usuario, reproducir URL, fuentes, filtros, descargados).
- [ ] Ningún color fuera del archivo de tokens.
- [ ] Se puede usar entero con teclado, y Esc cierra ficha, menús y diálogos.
- [ ] Funciona bien a 1440, 1024, 768 y 390 px.
- [ ] Los filtros sobreviven a recargar la página y al botón Atrás.
- [ ] El enlace a una ficha se puede compartir.
- [ ] "Reproducir mejor fuente" elige según las preferencias del perfil.
- [ ] Lighthouse: Accesibilidad ≥ 95 y Rendimiento ≥ 90.
- [ ] Un commit por fase, sin push hasta revisarlo.
