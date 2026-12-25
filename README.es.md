# BigBBoy Agent Pulse UI

[简体中文](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.md) · [English](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.en.md) · [日本語](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ja.md) · [한국어](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ko.md) · [Deutsch](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.de.md) · [Français](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.fr.md) · **Español** · [Português](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.pt-BR.md)

Visualización en tiempo real de pulsos de lectura/escritura multi-agente superpuesta directamente sobre la **vista de gráfico nativa de Obsidian**.

![BigBBoy Agent Pulse UI — Superposición en tiempo real en la vista de gráfico nativa](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/preview.png)

## Características principales

- **100 % vista de gráfico nativa**: Sin nodos falsos ni lienzos alternativos. Conserva tus notas reales, grupos de color (`.obsidian/graph.json`), zoom, desplazamiento y física nativa de arrastre.
- **Lista dinámica de agentes y avatares reales**: Funciona de inmediato con tus propios Grok Bots o agentes de IA locales. Se registran solos con el primer evento o mediante `POST /agents/sync`, mostrando avatares circulares reales (`https://` o `data:image` sin conexión).
- **Lectura / escritura y concurrencia claras**:
  - **Escritura (`Agente → Nota`)**: Curva Bézier luminosa continua con esferas de luz hacia el nodo de la nota.
  - **Lectura (`Nota → Agente`)**: Curva Bézier luminosa discontinua con esferas de luz hacia la tarjeta del agente.
  - **Agentes simultáneos y nodos compartidos**: Todos los agentes activos se conectan a la vez; si varios acceden a la misma nota, aparecen anillos concéntricos multicolor. Los agentes inactivos permanecen apagados.
- **Ciclo de animación en 3 fases**: Crecimiento de 220 ms + onda de 350 ms al conectar, flujo constante en ejecución y desvanecimiento en el sitio de 300 ms al terminar (100 % estático en reposo).
- **Adaptable a temas claro y oscuro**: Sigue las variables CSS nativas de Obsidian.

## Inicio rápido (3 pasos)

1. **Instalar y activar**: Abre **Ajustes → Complementos de la comunidad → Explorar**, busca **BigBBoy Agent Pulse UI**, instala, activa y abre la **Vista de gráfico** nativa.
2. **Sincronizar tus agentes (opcional)**: Envía tus bots y avatares a `POST http://127.0.0.1:18923/agents/sync` (o omítelo; se registran automáticamente con el primer evento).
3. **Enviar eventos en vivo**: Envía eventos JSON a `POST http://127.0.0.1:18923/event` cuando tus agentes lean o escriban notas para ver los haces conectarse en tiempo real.

## API local de eventos (`http://127.0.0.1:18923`)

Servidor HTTP ligero enlazado estrictamente a `127.0.0.1` (puerto configurable en ajustes, predeterminado `18923`):

- `GET /health` — Versión, estado, vistas de gráfico conectadas y agentes activos.
- `POST /agents/sync` — Sincronizar lista de agentes: `{ "agents": [{ "id", "name", "duty", "avatar_url", "color" }] }`.
- `POST /event` — Enviar evento en vivo: `{ "bot_id", "bot_name", "avatar_url", "direction": "read"|"write", "target_notes": ["ruta/nota.md"], "process_label", "stage": "processing"|"done"|"error", "ttl_ms" }`.

```bash
curl http://127.0.0.1:18923/health

curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"architect","bot_name":"Architect","direction":"write","target_notes":["Architecture.md"],"stage":"processing"}'
```

## Privacidad y ejecución 100 % local

- Escucha estrictamente en **`127.0.0.1`** — nunca se expone a la red local ni a Internet.
- **Cero llamadas de red externas**, cero telemetría y cero subidas de datos.
- **Nunca modifica tus notas** (capa visual de solo lectura).
- Guarda únicamente la configuración del plugin en `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/data.json`.

## Instalación y actualizaciones

- **Desde Obsidian Community Plugins (recomendado)**: Busca **BigBBoy Agent Pulse UI** en **Ajustes → Complementos de la comunidad → Explorar** y usa **Buscar actualizaciones** para futuras versiones.
- **Instalación manual**: Descarga `main.js`, `manifest.json` y `styles.css` desde la [última versión](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest) en `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/`.

> **Solo escritorio**: requiere Node.js para el servidor HTTP local en `127.0.0.1`.
