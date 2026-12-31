<p align="center">
  <img src="./assets/icon.png" alt="Logo oficial do BigBBoy Agent Pulse UI" width="112" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI</h1>

<p align="center">
  <strong>Veja no grafo do Obsidian quais notas seus agentes de IA estão lendo ou alterando · <code>0.16.0</code></strong>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.en.md">English</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.de.md">Deutsch</a> · <a href="./README.fr.md">Français</a> · <a href="./README.es.md">Español</a> · <a href="./README.pt-BR.md"><strong>Português (BR)</strong></a>
</p>

Cada nota é uma estrela. O BigBBoy usa os links visíveis para agrupar as notas em torno de até sete estrelas centrais. Abra a visualização de grafo do Obsidian para ver seus sistemas. Você pode explorar o grafo sem conta de IA e sem iniciar a demonstração.

![Grafo no tema escuro com vários sistemas, o olho do Codex e dois avatares de bots](./assets/r16-galaxies.png)

*Exemplo com 257 notas de teste, 236 links e atividade simulada. O formato dos grupos depende dos links do seu cofre e dos filtros ativos.*

## Instalação

**Obsidian para computador, versão 1.7.2 ou posterior.** Nas configurações, abra o catálogo de plugins da comunidade. Procure [BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui), instale e ative o plugin. Se ele já estiver instalado, verifique se há atualizações na mesma seção.

Para instalar manualmente, feche o Obsidian. Na seção **Assets** da [versão 0.16.0](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/tag/0.16.0), baixe `main.js`, `manifest.json` e `styles.css`. Coloque os três arquivos diretamente em `.obsidian/plugins/bigbboy-agent-pulse-ui/` na raiz do cofre. Ao atualizar, mantenha o arquivo `data.json`. Reabra o cofre e ative o plugin. O núcleo em Rust já vem integrado em WebAssembly.

Você também pode baixar e extrair o [ZIP com os três arquivos do plugin](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.0/BigBBoy-v0.16.0-R16-Plugin.zip).

**Experimente os sistemas do vídeo.** Baixe o [cofre de demonstração](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.0/BigBBoy-Demo-Vault-0.16.0.zip), extraia o ZIP e abra a pasta no Obsidian como um cofre separado. Ele contém 257 notas fictícias em chinês, 236 links internos e 14 notas isoladas. Instale e ative o plugin também nesse cofre. Abra o grafo global e clique em **Demo**.

## Primeiros passos

1. Abra o grafo e clique na esfera flutuante. Use o ícone do globo para escolher o idioma. Clique em **Ajustar grafo** para ver o conjunto.
2. Aproxime a visualização de um grupo. Sem contar a estrela central, de 1 a 12 notas formam uma órbita e de 13 a 27 formam várias. A partir de 28 notas, surgem de 6 a 9 braços em espiral. Notas sem links deixam uma cauda de cometa. As cores de grupo que você definiu têm prioridade.
3. Clique em **Demo**. Se houver notas visíveis suficientes, o olho percorre grupos de 3 a 5 nós. A demonstração roda no computador, sem enviar tarefas à IA nem consumir sua cota. Clique em **Parar** para voltar à atividade real.
4. O movimento azul para dentro indica leitura e o vermelho para fora indica gravação. O turquesa sinaliza uma revisão e o âmbar, uma espera. Com os links atenuados, as conexões existentes se iluminam de vez em quando. O polígono fino delimita os alvos do olho sem criar links entre as notas.

## Trabalhe com IA

O ícone de pulso abre o **Monitor de tarefas**. Em repouso, o olho verifica as notas localmente. Os avatares mostram os eventos enviados pelos bots. Uma porta aberta, por si só, não indica que uma tarefa está em andamento.

- **Codex** exige uma instalação local compatível com a conta conectada. Segure Shift e arraste uma nota até o olho. Confira a prévia e confirme o envio. Para enviar um trecho, escolha **Enviar seleção ao Codex**. Consulte as respostas em **Tarefas e resultados do Codex**.
- **Grok Bot** exige o armazenamento de segredos do Obsidian 1.11.4 ou posterior. Abra **Conectar Grok Bot**, copie as instruções para uma rotina de webhook exclusiva no cliente oficial e associe a URL e o token Bearer a um avatar. O computador conectado precisa permitir retornos locais. O código HTTP 200 confirma apenas a entrega. O progresso e o resultado aparecem quando o bot os envia.
- **Rever notas** ajuda a localizar notas isoladas e arquivos com o mesmo nome. Confira os links sugeridos antes de inseri-los.

### Privacidade

Por padrão, o serviço local de eventos escuta em `127.0.0.1:18923`. O plugin pode consultar registros locais de sessões acessíveis e guardar tarefas e respostas no computador. Ao confirmar uma tarefa de IA, você envia o conteúdo da prévia ao provedor escolhido e pode consumir sua cota. Compartilhe apenas dados que você tem autorização para enviar.

## Licença

© 2026 orchidboy92jerry · BigBBoy. Todos os direitos reservados. O uso no Obsidian é gratuito e exclusivo para fins pessoais e não comerciais. Uso comercial, redistribuição e obras derivadas exigem autorização prévia por escrito. O código é público e segue a [licença](./LICENSE) do autor, sem concessão de licença de código aberto.
