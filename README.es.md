# BigBBoy Agent Pulse UI

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · **Español** · [Português](./README.pt-BR.md)

**0.20.6 · Solo escritorio**

## Actividad local

Emite o revoca una clave por IA o cliente MCP en los ajustes. Consulta hasta siete días de comprobantes, cambios, sesiones y consumo de tokens por hora. Las firmas y los informes propios se indican como declaraciones. Los costes y límites ausentes no se calculan. La reproducción respeta los tiempos originales de 0.5× / 1× / 2×.

[0.20.6 · MCP / REST / JSON](./docs/local-monitoring.md#individual-clients)

## Funciones principales

El grafo y las revisiones funcionan sin IA externa. Guarda los tres archivos en la misma carpeta del complemento. Guarda una copia del complemento y los ajustes antes de actualizar.

`.obsidian/plugins/bigbboy-agent-pulse-ui/` · `manifest.json` · `main.js` · `styles.css`

El ojo del grafo abre el panel. El botón de escaneo inicia la revisión y muestra todos los resultados en un solo lugar. El verde indica una reparación y las alertas rojas señalan problemas.

Las revisiones son de solo lectura. Solo las reparaciones elegidas modifican notas. Puedes deshacer cada ronda. La lista de rutas protegidas empieza vacía. Añade un archivo o carpeta por línea en los ajustes.

Desde el panel puedes reproducir actividad y generar el informe diario. Inicia una prueba con el matraz del menú del ojo o desde los ajustes. Otro clic, el fin de la prueba o un reinicio restaura el modo en vivo. La cámara sigue bloqueada hasta que la desbloquees. El tamaño de cada estrella refleja los enlaces y las lecturas, escrituras y búsquedas de IA verificadas de los últimos siete días.

## Anfitriones y privacidad

Cada conversación activa de Codex y cada función de Grok Bot tiene su propio avatar a la derecha. El anillo cian indica lectura, el verde giratorio escritura y el gris reposo. Pasa el ratón para ver los primeros 20 caracteres del título. Pulsa para destacar un participante y vuelve a pulsar para restaurar. Pasa el ratón por +N para ver la lista completa. En el menú del ojo, expande las tareas. Los avatares activos suben y los que están en espera se reducen y atenúan. Las pistas en ángulo conectan avatares. Si está activa, la revisión se reanuda cuando ninguna tarea afecta a una nota de esta bóveda.

- ChatGPT · Claude · Grok / Grok Bot
- Codex `~/.codex/sessions` · Claude Code `~/.claude/projects` · Cursor `~/.cursor/projects/*/agent-transcripts` · Gemini CLI `~/.gemini/tmp/*/chats`

Solo el ojo se conecta a notas verificadas. El rojo sale al escribir y el azul vuelve al leer. Las búsquedas usan una línea más fina. Pasa el ratón para ver el responsable. Con el grafo enfocado, mantén Espacio para bloquear y pulsa Esc para desbloquear. Los avatares detectados participan en la prueba. El ojo bloqueado visita todas las notas del grafo, incluso fuera de la vista. Actividad permite filtrar por ejecutor, archivo y periodo. El menú contextual conserva el historial de nombres. Se cuentan las operaciones verificadas y las firmas se muestran aparte. Al pulsar Grabar solo se guarda el lienzo de reproducción.

En escritorio se leen instalaciones, procesos, registros estructurados de herramientas de programación y carpetas de habilidades y complementos fuera de la bóveda. Los objetivos de Codex son de solo lectura. No se accede a conversaciones, cachés ni datos de inicio de sesión. Solo para Obsidian de escritorio. La detección, los registros y el puerto local requieren Node.js. IndexedDB conserva localmente hasta 50 000 entradas de siete días y se limpia al inicio y durante el uso. No hay análisis externo.

En Ajustes puedes desactivar anfitriones o indicar carpetas. Solo con autorización explícita se añaden los hooks de usuario indicados. Se filtran con Node.js instalado y el módulo Rust local. La telemetría opcional de Claude Code y Gemini CLI se limita a la dirección local, sin prompts ni contenido innecesario. Se respetan los ajustes existentes y la confianza del anfitrión. Revocar el permiso o cerrar normalmente elimina solo las entradas propias.

`~/.codex/hooks.json` · `~/.claude/settings.json` · `~/.cursor/hooks.json` · `~/.gemini/settings.json`

Las credenciales solo distinguen canales locales por bóveda y cliente. El perfil indicado contiene claves y filtros. La conexión automática y los informes externos comparten un puerto local y están desactivados por defecto. Para volver atrás, revoca el acceso y recupera los tres archivos y los ajustes de la copia de seguridad.

`~/.local/share/bigbboy-agent-pulse-ui/` · `127.0.0.1` · [Hooks, OTLP, MCP, REST](./docs/local-monitoring.md)

Grok Bot se detecta mediante el proceso, la instalación y los datos locales. Consulta los nombres en Ajustes → Anfitriones → Grok Bot o al pasar el cursor sobre el avatar. La lista se coteja con la selección actual y excluye grupos y elementos retirados u ocultos. Si no se puede verificar, se muestra un aviso. No se reconstruye con la caché de avatares ni se guardan nombres en notas o ajustes.

[Claude Code](https://code.claude.com/docs/en/sessions) · [Gemini CLI](https://geminicli.com/docs/cli/session-management/) · [Obsidian](https://docs.obsidian.md/Developer%20policies#Disclosures)

## Subagentes

Los canales MCP y los emisores locales se muestran en los ajustes. Solo se revisan los nombres, tamaños y fechas de los archivos de registro. No se lee su contenido. La conexión requiere confirmación. Los complementos de IA se agrupan en Obsidian según los manifiestos y la lista de activación. La activación no demuestra la autoría de un cambio. Consulta su historial en la cronología.

Activa el registro local o un canal y copia la dirección y la credencial. Solo el anillo indica la actividad del avatar. El punto de registro no proporciona ni cambia las notas.

`POST /check-in` · [MCP / REST](./docs/local-monitoring.md#subagents)

## Eventos locales opcionales

La entrada local está desactivada por defecto. Actívala y copia el token en los ajustes. La dirección de bucle local admite un objeto JSON, una matriz o JSONL. Los roles enviados se retiran al finalizar. Los chats muestran su propio estado. No se asignan tareas ni se ejecutan órdenes recibidas.

```http
POST /event HTTP/1.1
Host: 127.0.0.1:18923
Authorization: Bearer <TOKEN>
Content-Type: application/x-ndjson

{"actor":"Editor","action":"reading","note":"Notes/Outline.md","task_id":"example-1","phase":"start"}
{"actor":"Editor","action":"idle","task_id":"example-1","phase":"done"}
```

## Compilación y pruebas

```sh
npm ci
npm run build
npm test
npm run test:rust
```

[LICENSE](./LICENSE) · [Rust dependencies](./rust/THIRD_PARTY_NOTICES.txt)
