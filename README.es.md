<p align="center">
  <img src="./assets/icon.png" alt="Logo oficial de BigBBoy Agent Pulse UI" width="112" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI</h1>

<p align="center">
  <strong>Haces de pulso multiagente en tiempo real, Ojo Cibernético de Codex y telemetría de bóveda en 6 dimensiones directamente sobre el Graph View nativo de Obsidian (<code>v0.15.0</code>)</strong>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.en.md">English</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.de.md">Deutsch</a> · <a href="./README.fr.md">Français</a> · <a href="./README.es.md"><strong>Español</strong></a> · <a href="./README.pt-BR.md">Português (BR)</a>
</p>

> [!NOTE]
> **Escenario oficial del video demostrativo en vivo (en producción)**
> Este espacio está reservado para el video oficial de `v0.15.0` (haces concurrentes multi-bot, seguimiento en vivo del Ojo Cibernético de Codex, envío con `Shift+Arrastrar`, arcos de relevo tripartito y repetición unificada 5x). Una vez listo, el video se incrustará aquí directamente en lugar de capturas estáticas antiguas.

---

## v0.15.0 Notas de la versión

**BigBBoy Agent Pulse UI v0.15.0** — El grafo de relaciones nativo se convierte en una galaxia que orbita un agujero negro central, el ojo cibernético de Codex lo patrulla y el estado de salud de los nodos se ve de un vistazo.

### Destacados

1. **Diseño de galaxia**: los nodos de notas forman galaxias por grupo de conocimiento y orbitan lentamente el agujero negro del centro de la vista. Los nodos grandes actúan como núcleo de galaxia, y el diseño se mantiene fuera del agujero negro.
2. **Estados de salud de los nodos**: los nodos muestran resultados como sano, advertencia, error y conflicto mediante anillos de estado y marcas. Los nodos sanos se mantienen discretos; solo los que requieren atención conservan una marca.
3. **Patrulla del ojo y autorreparación**: cuando no hay una tarea real de Codex, el ojo revisa los nodos de notas en orden y da un resultado. La reparación automática L1 está desactivada por defecto y solo repara problemas que se pueden corregir con seguridad después de activarla en los ajustes.
4. **Vasos vivos**: los vasos de lectura y escritura entre el ojo y los nodos crecen desde la raíz y se retraen por el mismo trazado al terminar la tarea o cambiar de estado. Son más finos que antes. Pensar, esperar, error y llamada solo se expresan con los colores y la forma del propio ojo.
5. **Enlaces de avatares estilo circuito**: los enlaces entre avatares Bot usan un trazado de circuito con codos de 45 grados, y los enlaces de los avatares a los nodos son más finos.
6. **Sala de control**: al hacer clic en el agujero negro central se abre la sala de control, que reúne la revisión del almacén, el historial de reparaciones y los estados.
7. **Bloqueo de seguimiento**: al bloquearlo, la cámara sigue al ojo con suavidad mientras el ojo sigue patrullando y moviéndose y la galaxia sigue girando.
8. **Exportaciones censuradas**: los informes y diagnósticos copiados o guardados ocultan automáticamente secretos, tokens y rutas absolutas locales.
9. **Bloqueo integrado de solo lectura**: las carpetas de proyecto y los archivos bloqueados integrados son siempre de solo lectura y no se pueden desactivar en los ajustes.

### Capturas reales más recientes

<p align="center">
  <img src="./assets/v0.15.0-hero.png" alt="v0.15.0 Galaxia" width="780" /><br/>
  <sub><b>Vista general de la galaxia</b> · Agujero negro central, galaxias de nodos a su alrededor y riel de avatares Bot a la derecha</sub>
</p>

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./assets/v0.15.0-write.png" alt="Vasos vivos" width="290" /><br/>
      <sub><b>① Vasos vivos</b><br/>Al escribir, un vaso fino sale del ojo hacia el nodo de destino</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/v0.15.0-wait.png" alt="Espera" width="290" /><br/>
      <sub><b>② Espera</b><br/>En espera, el propio ojo se vuelve ámbar</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/v0.15.0-error.png" alt="Error" width="290" /><br/>
      <sub><b>③ Error</b><br/>Ante un error, el propio ojo se ilumina en rojo de aviso</sub>
    </td>
  </tr>
</table>

### Notas

- La patrulla solo lee notas y enlaces. No escribe nada en el almacén.
- El idioma de la interfaz puede cambiar al momento entre 8 idiomas, y el texto de revisión del lienzo de patrulla sigue el idioma actual.

---

## Detalle de funciones y guía paso a paso

### 1. Superposición fluida en el Graph View nativo y modo Enfoque

- **Qué hace**: Se superpone directamente al gráfico global y al gráfico local (Local Graph) nativos de Obsidian sin sustituir el lienzo original, manteniendo intactos el zoom, desplazamiento, filtros y física. Incluye atenuación suave de enlaces, ajuste automático de vista y modo presentación Zen sin distracciones.
- **Cómo se usa**:
  1. Haz clic en el **ícono Orbit** de la barra lateral izquierda de Obsidian o ejecuta `Open Native Graph with Agent Pulse` desde la paleta de comandos.
  2. Desde la paleta de comandos puedes activar/desactivar la superposición, centrar los nodos activos o suavizar los enlaces de fondo en cualquier momento.
  3. Pulsa `Shift+P` con el gráfico activo (o usa el comando) para entrar o salir del **modo presentación Zen**; pulsa `Esc` para salir de Zen, limpiar el enfoque de Bot o cerrar popovers.

### 2. Riel flotante de avatares Bot y acoplamiento izquierda/derecha

- **Qué hace**: Un riel flotante sin bordes con avatares de Bots junto a un orbe de control tipo vidrio líquido. Ordena dinámicamente los Bots activos en tiempo real con avatares reales, puntos de estado y conteo de tareas, con acoplamiento magnético a izquierda/derecha y modos Full/Mini.
- **Cómo se usa**:
  1. **Abrir controles rápidos**: Haz clic en el orbe de vidrio líquido para desplegar la barra de herramientas hacia el interior del lienzo (sin tapar el riel inferior).
  2. **Arrastrar a izquierda o derecha**: Mantén presionado y arrastra el orbe o el riel horizontalmente hacia el borde izquierdo o derecho del gráfico y suelta para acoplarlo automáticamente.
  3. **Enfocar un solo Bot**: Haz clic en cualquier avatar del riel para destacar únicamente sus haces y notas vinculadas; vuelve a hacer clic o pulsa `Esc` para quitar el filtro.
  4. **Cambiar densidad**: Alterna `dockMode` (Full / Mini) desde la barra rápida o los ajustes del plugin.

### 3. Ojo Cibernético de Codex y monitor local sin configuración

- **Qué hace**: Una entidad animada de ojo cibernético dedicada a tus sesiones locales de Codex. Vigila por defecto en modo solo lectura `~/.codex/sessions/*.jsonl` (o una carpeta `codexSessionsDir` personalizada), mostrando lecturas, escrituras, comandos shell, razonamiento y esperas de aprobación en tiempo real.
- **Cómo se usa**:
  1. **Inicio sin configuración**: `enableCodexWatcher` viene activado por defecto; en cuanto corre una sesión local de Codex, el ojo aparece y rastrea las notas activas automáticamente.
  2. **Doble clic para inspeccionar**: Haz **doble clic en el ojo cibernético** para abrir la tarjeta de inspección en vivo con estado, rutas y actividad.
  3. **Menú contextual con clic derecho**: Haz **clic derecho en el ojo** para inspeccionar detalles, iniciar la repetición de Codex, encuadrar el ojo y sus objetivos (Best Fit) o alternar el bloqueo de seguimiento.
  4. **Restablecer cámara**: Arrastrar manualmente el gráfico libera el seguimiento; ejecuta `Reset Eyeball View` en la paleta de comandos para volver a centrar.

### 4. Interacción directa en el gráfico: tarjetas al pasar el cursor, menús contextuales, envío `Shift+Arrastrar`, relevo tripartito y escudo de conflicto

- **Qué hace**: Convierte el Graph View de un monitor pasivo en un tablero de mando interactivo con telemetría al pasar el cursor, menú derecho en nodos, envío de tareas por arrastre, arcos de relevo tripartito con chispas direccionales y un anillo escudo rojo/ámbar ante escrituras simultáneas en la misma nota.
- **Cómo se usa**:
  1. **Tarjeta rápida al pasar el cursor**: Sitúa el cursor sobre cualquier nodo o Bot para ver métricas en vivo y los agentes recientes.
  2. **Menú derecho en nodos**: Haz **clic derecho en cualquier nodo** para enviarlo a tus Bots principales, invocar el ojo de Codex, ver el historial de accesos o abrir la nota.
  3. **Envío con `Shift+Arrastrar` (clic izquierdo)**: Mantén `Shift`, arrastra un nodo sobre un avatar Bot o el ojo de Codex y suelta. El plugin copia el contexto, lo añade a `.obsidian/plugins/bigbboy-agent-pulse-ui/dispatch-queue.jsonl` y lanza un pulso de envío.
  4. **Arcos de relevo y escudo de conflicto**: Los relevos entre Bots y Codex dibujan arcos con chispas; las escrituras concurrentes sobre el mismo archivo encienden de inmediato el anillo escudo rojo/ámbar.

### 5. Telemetría de nodo en 6 dimensiones, cronómetro en vivo y repetición unificada 5x

- **Qué hace**: Recopila 6 dimensiones por nota (tamaño y deltas, topología de enlaces y huérfanas, frontmatter y tareas, focos de lectura/escritura/errores, conflictos simultáneos/rutas protegidas/riesgo de secretos, antigüedad/exceso de tamaño y fuente humano/Bot), con reloj 1Hz, alerta de bloqueo a los 90 s, repetición unificada 5x y exportación de reporte diario.
- **Cómo se usa**:
  1. **Reloj y alerta de bloqueo**: Consulta la duración activa en el orbe y el riel; tras 90 segundos sin avance (ajustable con `stalledAfterSec`) aparece una alerta automática.
  2. **Barra de repetición unificada**: Pulsa **Replay** en el orbe o ejecuta `Replay Recent Agent Pulse` para abrir la barra inferior con **Pausa/Reanudar**, **deslizador de línea de tiempo** y **Detener**.
  3. **Exportar reporte diario**: Usa la paleta de comandos para copiar el reporte diario al portapapeles o guardarlo en Markdown dentro de `Agent-Pulse-Reports`.

### 6. Auditoría de salud de la bóveda, mapa de calor y reparación de wikienlaces en un clic (deshacer en varias rondas)

- **Qué hace**: Motor integrado de diagnóstico y reparación que superpone un mapa de calor de 7 días, notas huérfanas, enlaces faltantes sugeridos y alertas de enlaces rotos/antiguos/extensos/conflictos, con reparación `[[wikienlace]]` en un clic y deshacer persistente por rondas.
- **Cómo se usa**:
  1. **Activar capas de auditoría**: Abre el **Health Center** desde el orbe y activa individualmente Mapa de calor, Huérfanas, Enlaces faltantes, Rotos/Antiguos, Conflictos o Notas extensas.
  2. **Reparación en un clic**: Revisa los enlaces faltantes sugeridos y pulsa reparar para insertar wikienlaces de forma segura con un pulso verde.
  3. **Deshacer por rondas**: Cada ronda guarda una instantánea en la carpeta del plugin; revisa el contador y pulsa Deshacer para revertir ronda por ronda.
  4. **Configurar límites de protección**: Define `protectedPaths` y `exemptFolders` (por defecto `templates`, `drafts`, `模板`, `草稿`) en ajustes.

### 7. Modo Demo continuo verdaderamente aleatorio (aislamiento estricto real/demo)

- **Qué hace**: Simulación continua integrada para probar toda la experiencia visual e interactiva sin conectar nada externo. Los eventos de demostración viven en un contenedor aislado y nunca contaminan la telemetría real, el historial ni tus notas.
- **Cómo se usa**:
  1. Haz clic en **Demo** en la barra rápida del orbe o ejecuta `Toggle Continuous Demo` en la paleta de comandos.
  2. Mientras corre la demo, prueba libremente el acoplamiento lateral, enfoque de Bot, `Shift+Arrastrar`, tarjetas al pasar el cursor y repetición; pulsa de nuevo para salir limpiamente.

### 8. Integración local en 30 segundos (HTTP API + JSONL sin puerto) y cambio en caliente de 8 idiomas

- **Qué hace**: Dos rutas locales inmediatas (API HTTP local y lectura continua de archivo JSONL sin puerto) para cualquier script o agente externo, junto con 8 idiomas integrados (chino simplificado `zh` por defecto) que cambian al instante sin reiniciar Obsidian.
- **Cómo se usa**:
  1. **HTTP API (por defecto `127.0.0.1:18923`)**: Expone `GET /health`, `GET /agents`, `GET /telemetry`, `GET /graph/context`, `GET /stream` (SSE) y `POST /event`, `POST /events/batch`, `POST /agents/sync`. Si configuras `authToken`, envía `X-Pulse-Token: <token>` o `?token=<token>`.
  2. **JSONL sin puerto**: Configura `jsonlPath` apuntando a cualquier archivo `.jsonl` y añade un JSON de evento por línea.
  3. **Cambio en caliente de 8 idiomas**: Haz clic en el botón de idioma del orbe o cambia el idioma en ajustes (`zh`, `en`, `ja`, `ko`, `de`, `fr`, `es`, `pt-BR`) para actualizar toda la interfaz al momento.

```bash
# Prueba rápida de 30 segundos: enviar un pulso de lectura local
curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"demo","bot_name":"Bot de prueba","state":"reading","input_path":"README.md","summary":"Revisando la estructura de documentación"}'
```

---

## Tabla rápida de controles

| Punto de entrada / Disparador | Acción | Resultado |
| --- | --- | --- |
| Barra izquierda **Ícono Orbit** | Clic | Abrir el Graph View nativo con la superposición Agent Pulse |
| **Orbe de control Liquid-Glass** | Clic | Desplegar / ocultar la barra lateral de acciones rápidas |
| **Orbe / Riel Bot** | Arrastrar al borde izquierdo o derecho | Acoplar el riel flotante a la izquierda o derecha |
| **Avatar Bot** | Clic | Activar / desactivar el enfoque exclusivo de ese Bot |
| **`Shift + Arrastrar` (clic izquierdo)** | Soltar nota sobre Bot u ojo | Copiar contexto y añadir tarea a `dispatch-queue.jsonl` |
| **Nodo del gráfico** | Clic derecho | Enviar a Bot / Invocar ojo Codex / Ver historial / Abrir nota |
| **Ojo Cibernético de Codex** | Doble clic / Clic derecho | Doble clic: inspeccionar; clic derecho: inspeccionar, replay, encuadre, bloqueo |
| **`Shift + P`** | Atajo de teclado | Activar / desactivar el modo presentación Zen |
| **`Esc`** | Atajo de teclado | Salir de Zen, limpiar enfoque de Bot o cerrar popovers |

---

## Instalación y primeros pasos

> **Requisitos**: Solo **Obsidian de escritorio** (Windows / macOS / Linux), `Obsidian >= 1.7.2`.

### Opción 1: Instalación manual mediante GitHub Release

1. Entra a la [página de GitHub Releases](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases) y descarga `main.js`, `manifest.json` y `styles.css` de la última versión (`v0.15.0`).
2. Crea `<TuBóveda>/.obsidian/plugins/bigbboy-agent-pulse-ui/` y copia los 3 archivos dentro.
3. Abre Obsidian → **Ajustes → Plugins de la comunidad**, recarga la lista y activa **BigBBoy Agent Pulse UI**.

### Opción 2: Tienda oficial de plugins de la comunidad de Obsidian (recomendada)

Abre la lista de complementos de la comunidad en los ajustes de Obsidian y busca `BigBBoy Agent Pulse UI` para instalarlo. Las actualizaciones también se comprueban en los ajustes. También puedes abrir la [página del complemento](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui).

### Guía inicial en 3 pasos

1. **Abre la superposición**: Haz clic en el ícono Orbit de la barra izquierda y comprueba que aparece el orbe de vidrio líquido en el Graph View.
2. **Prueba el modo Demo**: Pulsa el orbe → activa **Demo** y experimenta arrastrando el panel, haciendo clic derecho en un nodo, usando `Shift+Arrastrar` y moviendo la barra de repetición.
3. **Conecta agentes reales**: Las sesiones locales de Codex (`~/.codex/sessions/*.jsonl`) se detectan solas; para scripts propios, envía POST a `http://127.0.0.1:18923/event` o configura `jsonlPath`.

---

## Licencia y derechos de autor (All Rights Reserved)

Copyright (c) 2026 `orchidboy92jerry` (Brand: **BigBBoy**). All rights reserved.

- **Uso personal gratuito**: Instalación y uso gratuitos dentro de Obsidian únicamente para fines personales y no comerciales.
- **Restricciones**: Se prohíbe el uso comercial, distribución de pago, redistribución/espejo/reempaquetado, sublicencia o publicación de obras derivadas sin permiso escrito previo del titular.
- **Visibilidad del código fuente**: El código se publica únicamente por transparencia y revisión de seguridad de Obsidian Community Plugins; no otorga ninguna licencia de código abierto. Consulta [LICENSE](./LICENSE).
