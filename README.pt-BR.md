# BigBBoy Agent Pulse UI

[简体中文](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.md) · [English](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.en.md) · [日本語](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ja.md) · [한국어](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ko.md) · [Deutsch](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.de.md) · [Français](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.fr.md) · [Español](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.es.md) · **Português**

Visualização em tempo real de pulsos de leitura e escrita multi-agente sobreposta diretamente na **Visualização de Gráfico nativa do Obsidian**.

![BigBBoy Agent Pulse UI — Sobreposição em tempo real no Gráfico nativo](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/preview.png)

## Destaques

- **100% Gráfico nativo**: Sem nós falsos nem tela substituta. Mantém suas notas reais, grupos de cor (`.obsidian/graph.json`), zoom, pan e a física nativa de arrastar.
- **Lista dinâmica de agentes e avatares reais**: Pronto para usar com seus próprios Grok Bots ou agentes de IA locais. Registro automático no primeiro evento ou via `POST /agents/sync`, com avatares circulares reais (`https://` ou `data:image` offline).
- **Linguagem visual clara de leitura / escrita**:
  - **Escrita (`Agente → Nota`)**: Curva Bézier luminosa contínua com esferas direcionais do agente até a nota.
  - **Leitura (`Nota → Agente`)**: Curva Bézier luminosa tracejada com esferas direcionais da nota até o agente.
  - **Agentes simultâneos e nós compartilhados**: Todos os agentes ativos se conectam ao mesmo tempo; notas compartilhadas exibem anéis concêntricos multicoloridos. Agentes ociosos ficam apagados.
- **Ciclo de animação em 3 etapas**: Crescimento em 220 ms + ondulação de 350 ms ao conectar, fluxo contínuo durante a tarefa e fade-out no local em 300 ms ao concluir (100% estático em repouso).
- **Temas claro e escuro**: Segue automaticamente as variáveis CSS nativas do Obsidian.

## Início rápido (3 passos)

1. **Instalar e ativar**: Abra **Configurações → Plugins da comunidade → Navegar**, procure **BigBBoy Agent Pulse UI**, instale, ative e abra o **Gráfico** nativo.
2. **Sincronizar seus agentes (opcional)**: Envie seus bots e avatares para `POST http://127.0.0.1:18923/agents/sync` (ou pule — o registro acontece automaticamente no primeiro evento).
3. **Enviar eventos em tempo real**: Envie JSON para `POST http://127.0.0.1:18923/event` sempre que um agente ler ou escrever uma nota para ver os feixes conectados ao vivo.

## API local de eventos (`http://127.0.0.1:18923`)

Servidor HTTP leve vinculado estritamente a `127.0.0.1` (porta configurável nas opções do plugin, padrão `18923`):

- `GET /health` — Versão, status, gráficos conectados e agentes ativos.
- `POST /agents/sync` — Sincronizar agentes: `{ "agents": [{ "id", "name", "duty", "avatar_url", "color" }] }`.
- `POST /event` — Enviar evento ao vivo: `{ "bot_id", "bot_name", "avatar_url", "direction": "read"|"write", "target_notes": ["caminho/nota.md"], "process_label", "stage": "processing"|"done"|"error", "ttl_ms" }`.

```bash
curl http://127.0.0.1:18923/health

curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"architect","bot_name":"Architect","direction":"write","target_notes":["Architecture.md"],"stage":"processing"}'
```

## Privacidade e execução 100% local

- Escuta estritamente em **`127.0.0.1`** — nunca exposto à rede local ou à internet.
- **Zero requisições externas**, zero telemetria e zero envio de dados.
- **Nunca altera suas notas** (camada visual somente leitura).
- Salva apenas as configurações do plugin em `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/data.json`.

## Instalação e atualizações

- **Via Obsidian Community Plugins (recomendado)**: Procure **BigBBoy Agent Pulse UI** em **Configurações → Plugins da comunidade → Navegar** e use **Verificar atualizações** nas próximas versões.
- **Instalação manual**: Baixe `main.js`, `manifest.json` e `styles.css` da [última release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest) em `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/`.

> **Somente desktop**: requer Node.js para o servidor HTTP local em `127.0.0.1`.
