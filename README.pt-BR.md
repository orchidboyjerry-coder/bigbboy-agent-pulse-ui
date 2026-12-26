# BigBBoy Agent Pulse UI (`v0.13.0`)

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português (BR)](./README.pt-BR.md)

> **Transforme o Graph View nativo do Obsidian em uma central multi-agente de IA em tempo real: avatares reais, feixes simultâneos de leitura/escrita, ranking dinâmico, telemetria em 6 dimensões e replay 5x.**

- **Autor**: `orchidboy92jerry` (Marca **BigBBoy**)
- **Versão**: `0.13.0` (Obsidian `1.7.2+` Desktop)
- **Loja oficial**: [Obsidian Community Plugins · BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui)
- **Licença**: **All Rights Reserved** — Gratuito para uso pessoal no Obsidian; uso comercial, redistribuição e obras derivadas proibidos.

- **v0.13.0 Atualização interativa e colaborativa**: cartão rápido ao passar o mouse, menu de contexto, `Shift+arrastar` para avatares Bot ou olho Codex, faíscas de revezamento `Bot ↔ Nota ↔ Codex`, escudo de conflito de escrita, feedback físico leitura/escrita/erro e replay cronológico unificado (8 idiomas 1:1).

![Light Mode](./assets/hero-light.png)
![Dark Mode](./assets/hero-dark.png)

---


### Novidades na v0.13.0
- **Reformulação completa do olho ciber-circuito**: o piscar foi removido e substituído por fluxo elétrico em tempo real nas veias-circuito 3D da esclera (com pads energizados e pulsos de carga), além de antecipação do olhar, trajetória curva elástica, inspeção ociosa, escala 1:1 com o zoom e câmera elástica ao clicar.
- **Modo demo contínuo totalmente aleatório**: removidos os 5 roteiros fixos e disparos simultâneos; quantidade de bots ativos, nós aleatórios em toda a tela, duração individual (`3.6s–10.8s`) e patrulha de longa distância do olho agora são totalmente independentes e aleatórios.
- **Paridade estrita 1:1 em 8 idiomas e polimento visual**: alinhamento completo entre plugin e os 8 documentos, ícone oficial BigBBoy e feixes de alto contraste no modo escuro.

## Guia completo de recursos

- **Sobreposição nativa no Graph View**: preserva toda a física e arraste nativos do Obsidian; os feixes travam no centro exato das notas reais sem desvios, com véu de contraste (`0.46` claro / `0.52` escuro).
- **Dock dinâmico de Bots e avatares reais**: alterne com 1 clique entre coluna sem moldura e cápsulas concêntricas de `44px`. Agentes ativos sobem automaticamente ao topo; inativos ficam apagados sem feixes.
- **Feixes simultâneos e separação esquerda/direita**: à esquerda feixes para notas reais do Vault (**6–8+ agentes em paralelo**), à direita arcos de colaboração entre bots. Linhas contínuas/tracejadas sincronizadas e camadas Z rigorosamente na ordem do ranking.
- **Telemetria em 6 dimensões e holofote**: status, bots ativos, frequência de leitura/escrita, duração, resumo de alterações e dependências. Holofote ao passar o mouse (18 % no restante), clique solo e salto direto para notas com alerta.
- **Relógio 1 Hz, alerta de travamento 90 s, replay 5x e auditoria do Vault**: replay `▶ 5x`, `🔥 Mapa de calor 7d`, `🧭 Notas órfãs` e `🔗 Links ausentes` com inserção `[[wikilink]]` em 1 clique.
- **Demo contínua com 6–8 agentes e isolamento rigoroso**: roda sem pausar até clicar novamente; `realSessions` e `testSessions` ficam completamente isolados.
- **Integração em 30 s (API HTTP local + JSONL sem porta)**: `http://127.0.0.1:18923` e `live-events.jsonl`, com modelos prontos para Grok Bot, Claude Code, Codex, Python, PowerShell e cURL.

![Telemetry](./assets/telemetry-card.png)
![Audit & Replay](./assets/audit-replay.png)

---

## Instalação

### Método 1: Plugins da Comunidade Obsidian (Recomendado)
1. Abra o Obsidian → **Configurações → Plugins da comunidade** → desative o modo restrito.
2. Clique em **Explorar**, pesquise por **`BigBBoy Agent Pulse UI`** e clique em **Instalar** → **Ativar**.
3. Para atualizações futuras, clique em **Verificar atualizações**.

### Método 2: Instalação manual via GitHub Releases
1. Baixe `main.js`, `manifest.json` e `styles.css` na [última Release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest).
2. Copie-os para `<Seu Vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/`, atualize a lista e ative o plugin.

### Início rápido em 3 passos
1. Pressione `Ctrl + G` (`Cmd + G` no macOS) para abrir o Graph View.
2. Clique em **Demo** na barra superior para ver 6–8 agentes em paralelo nas suas notas reais (clique novamente para parar).
3. Abra **Configurações → BigBBoy Agent Pulse UI** e copie o modelo de integração para o seu agente de IA.

---

## Direitos autorais e licença (All Rights Reserved)

Copyright © 2026 **`orchidboy92jerry`** (Brand: **BigBBoy**). All Rights Reserved. Instalação e uso gratuitos para fins pessoais e não comerciais no Obsidian. A visibilidade do código-fonte existe apenas para transparência e auditoria oficial de segurança do Obsidian; uso comercial, redistribuição ou obras derivadas sem permissão por escrito são proibidos.
