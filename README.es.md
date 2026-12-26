# BigBBoy Agent Pulse UI (`v0.13.0`)

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português (BR)](./README.pt-BR.md)

> **Convierte el Graph View nativo de Obsidian en un centro de mando multi-agente en tiempo real: avatares reales, haces simultáneos de lectura/escritura, ranking dinámico, telemetría de 6 dimensiones y replay 5x.**

- **Autor**: `orchidboy92jerry` (Marca **BigBBoy**)
- **Versión**: `0.13.0` (Obsidian `1.7.2+` Escritorio)
- **Tienda oficial**: [Obsidian Community Plugins · BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui)
- **Licencia**: **All Rights Reserved** — Gratis para uso personal en Obsidian; prohibido el uso comercial, redistribución y obras derivadas.

- **v0.13.0 Mejora interactiva y colaborativa**: tarjeta rápida al pasar el cursor, menú contextual, `Shift+arrastrar` a avatares Bot o al ojo Codex, chispas de relevo `Bot ↔ Nota ↔ Codex`, escudo de conflictos de escritura, feedback físico lectura/escritura/error y replay cronológico unificado (8 idiomas 1:1).

![Light Mode](./assets/hero-light.png)
![Dark Mode](./assets/hero-dark.png)

---


### Novedades en v0.13.0
- **Rediseño total del ojo ciber-circuito**: se eliminó el parpadeo y se reemplazó por flujo eléctrico en tiempo real en las venas-circuito 3D de la esclerótica (con pads energizados y pulsos de carga), anticipación de mirada, trayectoria curva elástica, exploración en reposo, escala 1:1 con el zoom y seguimiento elástico de cámara.
- **Modo demo continuo totalmente aleatorio**: se quitaron los 5 guiones fijos y los envíos en bloque; cantidad de bots activos, nodos objetivo aleatorios en todo el grafo, duración de cada enlace (`3.6s–10.8s`) y recorrido lejano del ojo son independientes y aleatorios.
- **Paridad estricta 1:1 en 8 idiomas y mejora visual**: alineación total entre el plugin y los 8 documentos, icono oficial de BigBBoy y haces de alto contraste en modo oscuro.

## Guía completa de funciones

- **Superposición nativa en Graph View**: conserva intacta la física y el arrastre nativos de Obsidian; los haces se fijan sin deriva al centro de cada nota real con velo de contraste (`0.46` claro / `0.52` oscuro).
- **Dock dinámico de Bots y avatares reales**: alterna con 1 clic entre columna sin marco y cápsulas concéntricas de `44px`. Los agentes activos suben automáticamente arriba y los inactivos se atenúan sin haces.
- **Haces concurrentes y separación izquierda/derecha**: a la izquierda los haces hacia notas reales (**6–8+ agentes en paralelo**), a la derecha los arcos de colaboración entre bots. Líneas continuas/discontinuas sincronizadas y orden Z estricto según ranking.
- **Telemetría de 6 dimensiones y foco al pasar**: estado, bots activos, frecuencia lectura/escritura, duración, resumen de cambios y dependencias. Atenúa el resto al 18 %, clic solo y salto directo a notas con alerta.
- **Reloj 1 Hz, alerta de bloqueo 90 s, replay 5x y auditoría del Vault**: replay `▶ 5x`, `🔥 Mapa de calor 7d`, `🧭 Notas huérfanas` y `🔗 Enlaces faltantes` con inserción `[[wikilink]]` en 1 clic.
- **Demo continua de 6–8 agentes con aislamiento total**: corre sin pausas hasta volver a pulsar Demo; `realSessions` y `testSessions` nunca se mezclan.
- **Integración en 30 s (API HTTP local + JSONL sin puerto)**: `http://127.0.0.1:18923` y `live-events.jsonl`, con plantillas de 1 clic para Grok Bot, Claude Code, Codex, Python, PowerShell y cURL.

![Telemetry](./assets/telemetry-card.png)
![Audit & Replay](./assets/audit-replay.png)

---

## Instalación

### Método 1: Plugins comunitarios de Obsidian (Recomendado)
1. Abre Obsidian → **Ajustes → Plugins de la comunidad** → desactiva el modo restringido.
2. Pulsa **Explorar**, busca **`BigBBoy Agent Pulse UI`** y pulsa **Instalar** → **Activar**.
3. Para futuras actualizaciones, pulsa **Buscar actualizaciones** en la misma pantalla.

### Método 2: Instalación manual desde GitHub Releases
1. Descarga `main.js`, `manifest.json` y `styles.css` desde la [última Release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest).
2. Cópialos en `<Tu Vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/`, actualiza la lista y activa el plugin.

### Inicio rápido en 3 pasos
1. Pulsa `Ctrl + G` (`Cmd + G` en macOS) para abrir Graph View.
2. Pulsa **Demo** en la barra superior para ver 6–8 agentes trabajando en paralelo (pulsa de nuevo para detener).
3. Entra en **Ajustes → BigBBoy Agent Pulse UI** y copia la plantilla de integración para tu agente IA.

---

## Derechos de autor y licencia (All Rights Reserved)

Copyright © 2026 **`orchidboy92jerry`** (Brand: **BigBBoy**). All Rights Reserved. Instalación y uso gratuitos para fines personales y no comerciales en Obsidian. La visibilidad del código fuente responde únicamente a transparencia y revisión de seguridad oficial de Obsidian; queda prohibido el uso comercial, redistribución o publicación de versiones derivadas sin permiso escrito.
