<p align="center">
  <img src="./assets/icon.png" alt="Logo oficial do BigBBoy Agent Pulse UI" width="112" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI</h1>

<p align="center">
  <strong>Feixes de pulso multiagente em tempo real, Olho Cibernético do Codex e telemetria de cofre em 6 dimensões diretamente no Graph View nativo do Obsidian (<code>v0.15.0</code>)</strong>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.en.md">English</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.de.md">Deutsch</a> · <a href="./README.fr.md">Français</a> · <a href="./README.es.md">Español</a> · <a href="./README.pt-BR.md"><strong>Português (BR)</strong></a>
</p>

> [!NOTE]
> **Palco oficial do vídeo demonstrativo ao vivo (em produção)**
> Este espaço está reservado para o vídeo oficial da `v0.15.0` (feixes concorrentes multi-bot, rastreamento ao vivo do Olho Cibernético do Codex, envio com `Shift+Arrastar`, arcos de revezamento tripartido e replay unificado 5x). Assim que finalizado, o vídeo será incorporado diretamente aqui no lugar de capturas estáticas antigas.

---

## v0.15.0 Notas da versão

**BigBBoy Agent Pulse UI v0.15.0** — O grafo de relações nativo vira uma galáxia orbitando um buraco negro central, o olho cibernético do Codex faz a patrulha, e o estado de saúde dos nós fica visível de relance.

### Destaques

1. **Layout de galáxia**: os nós de notas formam galáxias por grupo de conhecimento e orbitam lentamente o buraco negro no centro da visão. Nós grandes funcionam como núcleo da galáxia, e o layout fica fora do buraco negro.
2. **Estados de saúde dos nós**: os nós mostram resultados como saudável, aviso, erro e conflito com anéis de estado e marcas. Nós saudáveis ficam discretos; só os que precisam de atenção mantêm uma marca.
3. **Patrulha do olho e autorreparo**: quando não há tarefa real do Codex, o olho inspeciona os nós de notas em ordem e informa o resultado. O reparo automático L1 vem desligado e só corrige problemas seguros de reparar depois de ser ativado nas configurações.
4. **Vasos vivos**: os vasos de leitura e escrita entre o olho e os nós crescem a partir da raiz e se retraem pelo mesmo caminho quando a tarefa termina ou o estado muda. Eles ficaram mais finos. Pensamento, espera, erro e chamada aparecem apenas pelas cores e pela forma do próprio olho.
5. **Ligações de avatares em estilo circuito**: as ligações entre avatares Bot usam um traçado de circuito com dobras de 45 graus, e as ligações dos avatares até os nós ficaram mais finas.
6. **Sala de controle**: clicar no buraco negro central abre a sala de controle, que reúne a verificação do cofre, o histórico de reparos e os estados.
7. **Trava de acompanhamento**: quando travada, a câmera segue o olho suavemente enquanto o olho continua patrulhando e se movendo e a galáxia continua girando.
8. **Exportações com dados ocultos**: relatórios e diagnósticos copiados ou salvos ocultam automaticamente segredos, tokens e caminhos absolutos locais.
9. **Trava integrada somente leitura**: pastas de projeto e arquivos travados integrados são sempre somente leitura e não podem ser desativados nas configurações.

### Capturas reais mais recentes

<p align="center">
  <img src="./assets/v0.15.0-hero.png" alt="v0.15.0 Galáxia" width="780" /><br/>
  <sub><b>Visão geral da galáxia</b> · Buraco negro central, galáxias de nós ao redor e trilho de avatares Bot à direita</sub>
</p>

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./assets/v0.15.0-write.png" alt="Vasos vivos" width="290" /><br/>
      <sub><b>① Vasos vivos</b><br/>Durante a escrita, um vaso fino sai do olho até o nó de destino</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/v0.15.0-wait.png" alt="Espera" width="290" /><br/>
      <sub><b>② Espera</b><br/>Em espera, o próprio olho fica âmbar</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/v0.15.0-error.png" alt="Erro" width="290" /><br/>
      <sub><b>③ Erro</b><br/>Em caso de erro, o próprio olho acende em vermelho de alerta</sub>
    </td>
  </tr>
</table>

### Notas

- A patrulha só lê notas e links. Ela não grava nada no cofre.
- O idioma da interface pode mudar na hora entre 8 idiomas, e o texto de verificação na tela da patrulha acompanha o idioma atual.

---

## Detalhes dos recursos e guia passo a passo

### 1. Sobreposição fluida no Graph View nativo e modo Foco

- **O que faz**: Sobrepõe-se diretamente ao gráfico global e ao gráfico local (Local Graph) nativos do Obsidian sem substituir o canvas original, preservando zoom, navegação, filtros e física. Inclui suavização de links, ajuste automático de enquadramento e modo apresentação Zen sem distrações.
- **Como usar**:
  1. Clique no **ícone Orbit** na faixa esquerda do Obsidian ou execute `Open Native Graph with Agent Pulse` na paleta de comandos.
  2. Pela paleta de comandos você pode ligar/desligar a sobreposição, centralizar nós ativos ou suavizar links de fundo a qualquer momento.
  3. Pressione `Shift+P` com o gráfico em foco (ou use o comando) para alternar o **modo apresentação Zen**; pressione `Esc` para sair do Zen, limpar o destaque de Bot ou fechar popovers.

### 2. Trilho flutuante de avatares Bot e encaixe esquerda/direita

- **O que faz**: Um trilho flutuante sem bordas com avatares dos Bots acompanhado de um orbe de controle em vidro líquido. Classifica os Bots ativos em tempo real com avatares reais, pontos de status e contagem de tarefas, com encaixe magnético à esquerda/direita e modos Full/Mini.
- **Como usar**:
  1. **Abrir controles rápidos**: Clique no orbe de vidro líquido para expandir a barra de ferramentas lateralmente para dentro do canvas (sem cobrir o trilho abaixo).
  2. **Arrastar para esquerda ou direita**: Segure e arraste o orbe ou o trilho horizontalmente até a borda esquerda ou direita do gráfico e solte para encaixar automaticamente.
  3. **Destacar um único Bot**: Clique em qualquer avatar do trilho para focar apenas nos feixes e notas desse Bot; clique novamente ou pressione `Esc` para limpar.
  4. **Alternar densidade**: Troque `dockMode` (Full / Mini) na barra rápida ou nas configurações do plugin.

### 3. Olho Cibernético do Codex e monitor local sem configuração

- **O que faz**: Uma entidade animada de olho cibernético dedicada às sessões locais do Codex. Monitora por padrão em somente leitura `~/.codex/sessions/*.jsonl` (ou uma pasta `codexSessionsDir` personalizada), exibindo leituras, escritas, execução de shell, raciocínio e esperas de aprovação em tempo real.
- **Como usar**:
  1. **Início zero configuração**: `enableCodexWatcher` vem ativado por padrão; assim que uma sessão local do Codex roda, o olho aparece e acompanha as notas ativas automaticamente.
  2. **Clique duplo para inspecionar**: Dê **clique duplo no olho cibernético** para abrir o cartão de inspeção ao vivo com status, caminhos e atividade.
  3. **Menu de clique direito**: Clique com o **botão direito no olho** para inspecionar detalhes, iniciar o replay do Codex, enquadrar melhor o olho e seus alvos (Best Fit) ou alternar o bloqueio de acompanhamento.
  4. **Redefinir câmera**: Mover o gráfico manualmente libera o acompanhamento; execute `Reset Eyeball View` na paleta de comandos para centralizar novamente.

### 4. Interação direta no gráfico: cartões ao passar o mouse, menus contextuais, envio `Shift+Arrastar`, revezamento tripartido e escudo de conflito

- **O que faz**: Transforma o Graph View de um painel passivo em uma mesa de comando interativa com telemetria ao passar o mouse, menu direito em nós, envio de tarefas por arraste, arcos de revezamento tripartido com faíscas direcionais e um anel escudo vermelho/âmbar em escritas simultâneas na mesma nota.
- **Como usar**:
  1. **Cartão rápido ao passar o mouse**: Passe o cursor sobre qualquer nó ou Bot para ver a telemetria ao vivo e os agentes recentes.
  2. **Menu direito em nós**: Clique com o **botão direito em qualquer nó** para enviar aos principais Bots, chamar o olho do Codex, ver o histórico de acessos ou abrir a nota.
  3. **Envio com `Shift+Arrastar` (botão esquerdo)**: Segure `Shift`, arraste uma nota até um avatar Bot ou o olho do Codex e solte. O plugin copia o contexto, registra em `.obsidian/plugins/bigbboy-agent-pulse-ui/dispatch-queue.jsonl` e dispara um pulso de envio.
  4. **Revezamento tripartido e escudo de conflito**: Passagens de bastão entre Bots e Codex desenham arcos direcionais; escritas concorrentes no mesmo arquivo acendem na hora o anel escudo vermelho/âmbar.

### 5. Telemetria de nó em 6 dimensões, cronômetro ao vivo e replay unificado 5x

- **O que faz**: Acompanha continuamente 6 dimensões por nota (tamanho e deltas, topologia de links e órfãs, frontmatter e tarefas, focos de leitura/escrita/erro, conflitos simultâneos/caminhos protegidos/risco de segredos, obsolescência/inchaço e origem humano/Bot), com relógio 1Hz, alerta de travamento em 90 s, replay unificado 5x e exportação de relatório diário.
- **Como usar**:
  1. **Relógio e alerta de travamento**: Acompanhe a duração no orbe e no trilho; após 90 segundos sem avanço (ajustável via `stalledAfterSec`), surge um alerta automático.
  2. **Barra de replay unificada**: Clique em **Replay** no orbe ou execute `Replay Recent Agent Pulse` para abrir a barra inferior com **Pausar/Retomar**, **controle deslizante da linha do tempo** e **Parar**.
  3. **Exportar relatório diário**: Pela paleta de comandos, copie o relatório diário para a área de transferência ou salve em Markdown na pasta `Agent-Pulse-Reports`.

### 6. Auditoria de saúde do cofre, mapa de calor e reparo de wikilinks em um clique (desfazer em várias rodadas)

- **O que faz**: Motor integrado de diagnóstico e reparo que sobrepõe mapa de calor de 7 dias, notas órfãs, sugestões de links ausentes e alertas de links quebrados/antigos/inchados/conflitos, com reparo seguro de `[[wikilinks]]` em um clique e desfazer persistente por rodadas.
- **Como usar**:
  1. **Ativar camadas de auditoria**: Abra o **Health Center** no orbe e marque individualmente Mapa de calor, Órfãs, Links ausentes, Quebrados/Antigos, Conflitos ou Notas inchadas.
  2. **Reparo em um clique**: Confirme os links sugeridos e clique em reparar para inserir os wikilinks com segurança e ver o pulso verde de cura.
  3. **Desfazer por rodadas**: Cada rodada grava um snapshot na pasta do plugin; acompanhe o contador e clique em Desfazer para reverter rodada a rodada.
  4. **Definir limites de proteção**: Configure `protectedPaths` e `exemptFolders` (padrão: `templates`, `drafts`, `模板`, `草稿`) nas configurações.

### 7. Modo Demo contínuo aleatório (isolamento rigoroso real/demo)

- **O que faz**: Simulação contínua integrada para experimentar todos os efeitos visuais e interações sem configurar nada externo. Os eventos de demonstração ficam em um compartimento isolado e nunca poluem a telemetria real, o histórico ou suas notas.
- **Como usar**:
  1. Clique em **Demo** na barra rápida do orbe ou execute `Toggle Continuous Demo` na paleta de comandos.
  2. Com a demo rodando, teste livremente o encaixe esquerda/direita, destaque de Bot, `Shift+Arrastar`, cartões ao passar o mouse e replay; clique novamente para sair.

### 8. Integração local em 30 segundos (HTTP API + JSONL sem porta) e troca instantânea de 8 idiomas

- **O que faz**: Dois caminhos locais simples (API HTTP loopback e leitura contínua de arquivo JSONL sem porta) para qualquer script ou agente externo, além de 8 idiomas integrados (chinês simplificado `zh` como padrão) com troca instantânea sem reiniciar o Obsidian.
- **Como usar**:
  1. **HTTP API (padrão `127.0.0.1:18923`)**: Expõe `GET /health`, `GET /agents`, `GET /telemetry`, `GET /graph/context`, `GET /stream` (SSE) e `POST /event`, `POST /events/batch`, `POST /agents/sync`. Se `authToken` estiver definido, envie `X-Pulse-Token: <token>` ou `?token=<token>`.
  2. **JSONL sem porta**: Aponte `jsonlPath` nas configurações para qualquer arquivo `.jsonl` e adicione um JSON de evento por linha.
  3. **Troca instantânea de 8 idiomas**: Clique no botão de idioma no orbe ou altere nas configurações (`zh`, `en`, `ja`, `ko`, `de`, `fr`, `es`, `pt-BR`) para atualizar toda a interface na hora.

```bash
# Teste rápido de 30 segundos: enviar um pulso de leitura local
curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"demo","bot_name":"Bot demo","state":"reading","input_path":"README.md","summary":"Verificando estrutura da documentação"}'
```

---

## Tabela rápida de controles

| Ponto de entrada / Gatilho | Ação | Resultado |
| --- | --- | --- |
| Faixa esquerda **Ícone Orbit** | Clique | Abrir o Graph View nativo com a sobreposição Agent Pulse |
| **Orbe de controle Liquid-Glass** | Clique | Expandir / recolher a barra lateral de ações rápidas |
| **Orbe / Trilho Bot** | Arrastar até a borda esquerda ou direita | Encaixar o trilho flutuante à esquerda ou direita |
| **Avatar Bot** | Clique | Ativar / desativar o foco exclusivo daquele Bot |
| **`Shift + Arrastar` (botão esquerdo)** | Soltar nota sobre Bot ou olho | Copiar contexto e adicionar à fila `dispatch-queue.jsonl` |
| **Nó do gráfico** | Clique direito | Enviar para Bot / Chamar olho Codex / Ver histórico / Abrir nota |
| **Olho Cibernético do Codex** | Clique duplo / Clique direito | Clique duplo: inspecionar; clique direito: inspecionar, replay, enquadramento, trava |
| **`Shift + P`** | Atalho de teclado | Alternar modo apresentação Zen |
| **`Esc`** | Atalho de teclado | Sair do Zen, limpar foco de Bot ou fechar popovers |

---

## Instalação e primeiros passos

> **Requisitos**: Somente **Obsidian Desktop** (Windows / macOS / Linux), `Obsidian >= 1.7.2`.

### Opção 1: Instalação manual via GitHub Release

1. Acesse a [página de GitHub Releases](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases) e baixe `main.js`, `manifest.json` e `styles.css` da versão mais recente (`v0.15.0`).
2. Crie `<SeuCofre>/.obsidian/plugins/bigbboy-agent-pulse-ui/` e copie os 3 arquivos para essa pasta.
3. Abra o Obsidian → **Configurações → Plugins da comunidade**, recarregue a lista e ative **BigBBoy Agent Pulse UI**.

### Opção 2: Loja oficial de plugins da comunidade do Obsidian (recomendada)

Abra a lista de plugins da comunidade nas configurações do Obsidian e pesquise `BigBBoy Agent Pulse UI` para instalar. As atualizações também são verificadas nas configurações. Você também pode abrir a [página do plugin](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui).

### Guia inicial em 3 passos

1. **Abra a sobreposição**: Clique no ícone Orbit na faixa esquerda e confirme o orbe de vidro líquido no Graph View.
2. **Teste o modo Demo**: Clique no orbe → ative **Demo**, experimente arrastar o trilho, clicar com o botão direito em um nó, usar `Shift+Arrastar` e controlar a barra de replay.
3. **Conecte agentes reais**: Sessões locais do Codex (`~/.codex/sessions/*.jsonl`) são detectadas automaticamente; para scripts próprios, envie POST para `http://127.0.0.1:18923/event` ou configure `jsonlPath`.

---

## Licença e direitos autorais (All Rights Reserved)

Copyright (c) 2026 `orchidboy92jerry` (Brand: **BigBBoy**). All rights reserved.

- **Uso pessoal gratuito**: Gratuito para instalar e usar no Obsidian apenas para fins pessoais e não comerciais.
- **Restrições**: Uso comercial, distribuição paga, redistribuição/espelhamento/reempacotamento, sublicenciamento ou publicação de versões derivadas são proibidos sem permissão prévia por escrito.
- **Visibilidade do código-fonte**: O código-fonte é público apenas para transparência e revisão de segurança do Obsidian Community Plugins, não concedendo licença open source. Veja [LICENSE](./LICENSE).
