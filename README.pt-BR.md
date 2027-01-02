# BigBBoy Agent Pulse UI

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · **Português**

**0.20.6 · Somente para computador**

## Atividade local

Nas configurações, emita ou revogue uma chave para cada IA ou cliente MCP. Consulte até sete dias de comprovantes, alterações, sessões e consumo de tokens por hora. Assinaturas e relatos aparecem como declarações. Custos e limites ausentes ficam indisponíveis. A reprodução segue os horários originais de 0.5× / 1× / 2×.

[0.20.6 · MCP / REST / JSON](./docs/local-monitoring.md#individual-clients)

## Recursos principais

O grafo e as inspeções funcionam sem IA externa. Mantenha os três arquivos na mesma pasta do plugin. Faça uma cópia do plugin e das configurações antes da atualização.

`.obsidian/plugins/bigbboy-agent-pulse-ui/` · `manifest.json` · `main.js` · `styles.css`

O olho no grafo abre o painel. O botão de verificação inicia a inspeção e reúne os resultados em um só lugar. Verde indica reparo e alertas vermelhos indicam problemas.

As inspeções são somente leitura. Só os reparos selecionados alteram notas. Cada rodada pode ser desfeita. A lista de caminhos protegidos começa vazia. Adicione um arquivo ou uma pasta por linha nas configurações.

No painel, reproduza atividades e gere relatórios diários. Inicie um teste pelo frasco no menu do olho ou nas configurações. Outro clique, o fim do teste ou a reinicialização restaura o modo ao vivo. A câmera permanece travada até o desbloqueio manual. O tamanho de cada estrela reflete os links e as leituras, gravações e pesquisas verificadas de IA dos últimos sete dias.

## Hosts e privacidade

A coluna direita mostra cada conversa ativa do Codex e cada função do Grok Bot. O anel ciano indica leitura, o verde giratório gravação e o cinza repouso. Passe o mouse para ver os primeiros 20 caracteres do título. Clique para destacar uma atividade e novamente para restaurar. Passe o mouse em +N para ver todos. Expanda as tarefas no menu do olho. Os avatares ativos sobem e os que estão em espera ficam menores e esmaecidos. Trilhas angulares ligam os avatares. Se ativada, a verificação recomeça quando não há tarefas em notas deste cofre.

- ChatGPT · Claude · Grok / Grok Bot
- Codex `~/.codex/sessions` · Claude Code `~/.claude/projects` · Cursor `~/.cursor/projects/*/agent-transcripts` · Gemini CLI `~/.gemini/tmp/*/chats`

Somente o olho se conecta às notas verificadas. O vermelho sai na gravação e o azul volta na leitura. A pesquisa tem uma linha mais fina. Passe o mouse para ver quem executa a ação. Com o grafo em foco, segure Espaço para travar a câmera e pressione Esc para destravar. Os avatares detectados participam do teste. Com a câmera travada, o olho visita todas as notas do grafo, inclusive as que estão fora da tela. Atividade permite filtrar por executor, arquivo e período. O menu de contexto mostra o histórico de nomes. Apenas operações verificadas entram nas contagens. Assinaturas aparecem em separado. O botão de gravação salva apenas a tela da reprodução.

No computador, o plugin lê instalações, processos, registros estruturados de ferramentas de programação e pastas de habilidades e extensões fora do cofre. Os objetivos do Codex são somente leitura. Não há acesso a conversas, caches de navegador ou dados de login. Somente para computadores. Detecção, leitura de registros e porta local exigem Node.js. O IndexedDB retém no aparelho até 50 mil registros dos últimos sete dias, com limpeza ao iniciar e durante o uso. Sem análise externa.

Em configurações, desative aplicativos ou indique pastas. Somente com autorização explícita os hooks de usuário abaixo são adicionados. A instalação existente do Node.js e o módulo Rust local filtram os dados. A telemetria opcional do Claude Code e Gemini CLI é local, sem prompts ou conteúdo desnecessário. Configurações existentes são preservadas. Confirme a confiança no aplicativo quando necessário. Revogar ou encerrar normalmente remove apenas as entradas próprias.

`~/.codex/hooks.json` · `~/.claude/settings.json` · `~/.cursor/hooks.json` · `~/.gemini/settings.json`

As credenciais locais são separadas por cofre e cliente e identificam somente o canal de envio. O perfil indicado guarda as chaves e os filtros. A configuração automática e os informes externos compartilham uma porta local e vêm desativados. Para reverter, revogue o acesso e restaure os três arquivos e as configurações do backup.

`~/.local/share/bigbboy-agent-pulse-ui/` · `127.0.0.1` · [Hooks, OTLP, MCP, REST](./docs/local-monitoring.md)

O Grok Bot é detectado pelo processo, pela instalação e pelos dados locais. Consulte os nomes em Configurações → Hosts → Grok Bot ou passe o cursor sobre o avatar. A lista é conferida com a seleção atual. Grupos e itens removidos ou ocultos são excluídos. Se não for possível confirmar, aparece um aviso. O cache de avatares não é usado como lista. Os nomes não são gravados em notas ou configurações.

[Claude Code](https://code.claude.com/docs/en/sessions) · [Gemini CLI](https://geminicli.com/docs/cli/session-management/) · [Obsidian](https://docs.obsidian.md/Developer%20policies#Disclosures)

## Subagentes

Os canais MCP e os clientes locais aparecem nas configurações. Apenas nomes, tamanhos e datas dos arquivos de log são verificados. O conteúdo não é lido. A conexão requer confirmação explícita. Os plugins de IA aparecem no grupo Obsidian conforme os manifestos e a lista de ativação. A ativação não comprova autoria. Consulte o histórico na linha do tempo.

Ative o envio local ou um canal e copie o endereço e a credencial. A atividade do avatar aparece apenas no anel externo. O endereço recebe apenas metadados e não fornece nem altera notas.

`POST /check-in` · [MCP / REST](./docs/local-monitoring.md#subagents)

## Eventos locais opcionais

A entrada local começa desligada. Ative-a e copie o token nas configurações. O mesmo endereço de loopback aceita objetos JSON, listas ou JSONL. Os papéis informados saem ao concluir. Os aplicativos de conversa mantêm seus estados. O plugin não atribui tarefas nem executa comandos recebidos.

```http
POST /event HTTP/1.1
Host: 127.0.0.1:18923
Authorization: Bearer <TOKEN>
Content-Type: application/x-ndjson

{"actor":"Editor","action":"reading","note":"Notes/Outline.md","task_id":"example-1","phase":"start"}
{"actor":"Editor","action":"idle","task_id":"example-1","phase":"done"}
```

## Compilação e testes

```sh
npm ci
npm run build
npm test
npm run test:rust
```

[LICENSE](./LICENSE) · [Rust dependencies](./rust/THIRD_PARTY_NOTICES.txt)
