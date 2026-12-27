# BigBBoy Agent Pulse UI · v0.14.0 发布说明

> 作者：`orchidboy92jerry` · 品牌：`BigBBoy Agent Pulse UI`
> 默认语言：简体中文。以下 8 国语言按同一结构 1:1 对齐，点击下方语言可直达对应文档，或展开对应语言版本说明。

**8 国语言文档 / Languages**：[简体中文](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.md) · [English](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.en.md) · [日本語](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ja.md) · [한국어](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ko.md) · [Deutsch](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.de.md) · [Français](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.fr.md) · [Español](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.es.md) · [Português (BR)](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.pt-BR.md)

---

## 简体中文（默认）

**BigBBoy Agent Pulse UI v0.14.0** —— 让 Codex 赛博眼球在你不操作时，安静地替你巡看整张原生关系图谱。

### 本版亮点

1. **眼球自主巡检**：没有真实 Codex 任务时，眼球会按「最近改动 → 异常与盲区 → 知识簇 → 全库轮转」的顺序，一次巡看约 5 个真实笔记节点，并逐个给出体检结果。
2. **智能避让节点**：眼球停靠在巡检目标旁边的空位，自动避开这批节点，不挡住笔记本身。
3. **只标异常，不扰健康**：健康节点不会留下常驻圈或徽章；只有警告和异常节点保持标记，恢复健康后标记自动消失。体检通过时，眼球下方只短暂显示「体检通过 ×5」。
4. **只点亮原生真实双链**：巡检完成后，只点亮这批节点之间在 Obsidian 里真实存在的双链。没有真实连线就不画线，绝不补画按完成顺序串起来的合成连线。
5. **全图缓慢漂浮的生命感**：原生图谱节点以很慢的幅度轻轻漂浮，悬停或拖动某个节点时，该节点会平稳停住，不影响你原来的缩放、拖拽和物理手感。
6. **真实 Codex 任务瞬时接管**：真实 Codex 任务一到，巡检控制立刻让出；闲置巡检的细血管只保留约 180ms 的收回淡出，不和真实任务抢画面。闲置的 Bot 头像保持静默，不会自己拉出巡检线。

### 最新实机效果截图

![眼球自主巡检与智能避让](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-patrol.png)
![只标异常节点](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-anomaly.png)
![原生真实双链点亮](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-links.png)
![缓慢漂浮与真实任务接管](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-takeover.png)

### 说明

- 巡检只读取笔记与双链，不会因为巡检向 Vault 写入内容。
- 界面语言可在 8 国语言之间即时切换，巡检画布上的体检文案会跟随当前语言。

---

<details>
<summary><strong>English</strong>（点击展开完整说明与截图）</summary>

**BigBBoy Agent Pulse UI v0.14.0** — When you are not driving it, the Codex cyber eyeball quietly patrols the native relationship graph for you.

### Highlights

1. **Autonomous eyeball patrol**: With no real Codex task running, the eyeball inspects about 5 real note nodes at a time, in the order of recent changes, then anomalies and blind spots, then knowledge clusters, then a full-vault rotation, and reports a health result for each.
2. **Smart node avoidance**: The eyeball parks in open space beside the inspection targets and stays clear of those nodes, so the notes themselves are not covered.
3. **Mark only anomalies, leave healthy nodes quiet**: Healthy nodes keep no standing ring or badge. Only warning and error nodes stay marked, and the mark clears when a node recovers. When every inspected node is healthy, the eyeball briefly shows “Health check passed ×5”.
4. **Light up only real native links**: After an inspection, only links that actually exist in Obsidian between those nodes are lit. If there is no real link, nothing is drawn. No synthetic line is added in completion order.
5. **Slow full-graph floating**: Native graph nodes drift very gently. Hovering or dragging a node settles that node in place, without changing the usual zoom, drag, or physics feel.
6. **Instant takeover by a real Codex task**: As soon as a real Codex task arrives, patrol control yields. The idle patrol vessels only keep a retract-and-fade of about 180ms, so they do not compete with the real task. Idle Bot avatars stay silent and do not draw patrol lines on their own.

### Latest live screenshots

![Autonomous patrol and smart avoidance](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-patrol.png)
![Only anomaly nodes are marked](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-anomaly.png)
![Real native links lit](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-links.png)
![Slow floating and real-task takeover](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-takeover.png)

### Notes

- Patrol only reads notes and links. Patrol itself does not write to the Vault.
- The interface can switch live among 8 languages, and the health-check text on the patrol canvas follows the current language.

</details>

---

<details>
<summary><strong>日本語</strong>（点击展开完整说明与截图）</summary>

**BigBBoy Agent Pulse UI v0.14.0** —— 操作していないあいだ、Codex サイバーアイがネイティブの関係グラフを静かに巡回します。

### ハイライト

1. **アイの自律巡回**：実際の Codex タスクがないとき、アイは「最近の変更 → 異常と未巡回 → 知識クラスタ → 保管庫全体のローテーション」の順で、一度に約 5 件の実在ノートを点検し、それぞれに点検結果を出します。
2. **ノードのスマート回避**：アイは点検対象のそばの空き位置に止まり、そのノード群を避けて、ノート自体を隠しません。
3. **異常だけを示し、正常ノードは邪魔しない**：正常なノードには常駐のリングやバッジを残しません。警告と異常のノードだけが印を保ち、正常に戻ると印は消えます。すべて正常なら、アイの下に「点検合格 ×5」が短く表示されます。
4. **ネイティブの実在リンクだけを点灯**：点検後に点灯するのは、そのノード同士のあいだに Obsidian 上で実在するリンクだけです。実在リンクがなければ線は描かず、完了順につないだ合成リンクも描きません。
5. **グラフ全体のゆっくりした浮遊感**：ネイティブグラフのノードがごく小さくゆっくり漂います。ノードにホバーまたはドラッグすると、そのノードは穏やかに止まり、従来のズーム、ドラッグ、物理の操作感は変わりません。
6. **実際の Codex タスクによる即時引き継ぎ**：実際の Codex タスクが来ると、巡回の制御はすぐに譲ります。待機中の巡回の細い血管は約 180ms の収納フェードだけ残り、実際のタスクと画面を奪い合いません。待機中の Bot アバターは静かなままで、自分から巡回線を引きません。

### 最新の実機スクリーンショット

![自律巡回とスマート回避](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-patrol.png)
![異常ノードだけを表示](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-anomaly.png)
![ネイティブの実在リンク点灯](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-links.png)
![ゆっくりした浮遊と実タスク引き継ぎ](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-takeover.png)

### 補足

- 巡回はノートとリンクを読むだけで、巡回のために保管庫へ書き込みません。
- 画面言語は 8 言語のあいだで即時に切り替えられ、巡回キャンバスの点検文言も現在の言語に従います。

</details>

---

<details>
<summary><strong>한국어</strong>（点击展开完整说明与截图）</summary>

**BigBBoy Agent Pulse UI v0.14.0** — 직접 조작하지 않는 동안 Codex 사이버 안구가 네이티브 관계 그래프를 조용히 순찰합니다.

### 주요 변경

1. **안구 자율 순찰**: 실제 Codex 작업이 없을 때 안구는 「최근 변경 → 이상과 미순찰 지점 → 지식 묶음 → 전체 보관함 순환」 순서로 한 번에 약 5개의 실제 노트 노드를 점검하고, 각각 점검 결과를 보여 줍니다.
2. **노드 스마트 회피**: 안구는 점검 대상 옆의 빈 자리에 머물러 그 노드들을 피하므로, 노트 자체를 가리지 않습니다.
3. **이상만 표시하고 정상 노드는 방해하지 않음**: 정상 노드에는 계속 남는 원이나 배지를 두지 않습니다. 경고와 이상 노드만 표시가 유지되고, 정상으로 돌아오면 표시가 사라집니다. 모두 정상이면 안구 아래에 「점검 통과 ×5」가 잠깐 표시됩니다.
4. **네이티브 실제 링크만 점등**: 점검이 끝나면 그 노드들 사이에 Obsidian에 실제로 있는 링크만 점등합니다. 실제 링크가 없으면 선을 그리지 않으며, 완료 순서로 이어 붙인 합성 연결선도 그리지 않습니다.
5. **그래프 전체의 느린 부유감**: 네이티브 그래프 노드가 아주 작은 폭으로 천천히 떠다닙니다. 노드에 마우스를 올리거나 끌면 그 노드는 부드럽게 멈추며, 기존의 확대, 드래그, 물리 조작감은 바뀌지 않습니다.
6. **실제 Codex 작업의 즉시 인수**: 실제 Codex 작업이 오면 순찰 제어는 바로 넘어갑니다. 대기 순찰의 가는 혈관은 약 180ms 동안 거두어지며 사라질 뿐이고, 실제 작업과 화면을 다투지 않습니다. 대기 중인 Bot 아바타는 조용히 있으며 스스로 순찰선을 긋지 않습니다.

### 최신 실제 화면 스크린샷

![자율 순찰과 스마트 회피](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-patrol.png)
![이상 노드만 표시](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-anomaly.png)
![네이티브 실제 링크 점등](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-links.png)
![느린 부유와 실제 작업 인수](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-takeover.png)

### 안내

- 순찰은 노트와 링크를 읽기만 하며, 순찰 때문에 보관함에 쓰지 않습니다.
- 화면 언어는 8개 언어 사이에서 즉시 전환되며, 순찰 캔버스의 점검 문구도 현재 언어를 따릅니다.

</details>

---

<details>
<summary><strong>Deutsch</strong>（点击展开完整说明与截图）</summary>

**BigBBoy Agent Pulse UI v0.14.0** — Wenn Sie es nicht selbst steuern, patrouilliert das Codex-Cyber-Auge den nativen Beziehungsgraphen ruhig für Sie.

### Höhepunkte

1. **Selbstständige Augen-Patrouille**: Ohne echte Codex-Aufgabe prüft das Auge jeweils etwa 5 echte Notizknoten, in der Reihenfolge letzte Änderungen, dann Auffälligkeiten und blinde Stellen, dann Wissenscluster, dann Rotation über den ganzen Vault, und zeigt für jeden ein Prüfergebnis.
2. **Intelligentes Ausweichen vor Knoten**: Das Auge hält in freiem Raum neben den Prüfzielen und bleibt von diesen Knoten fern, damit die Notizen selbst nicht verdeckt werden.
3. **Nur Auffälligkeiten markieren, gesunde Knoten in Ruhe lassen**: Gesunde Knoten behalten keinen dauerhaften Ring und kein Abzeichen. Nur Warn- und Fehlerknoten bleiben markiert, und die Markierung verschwindet, wenn ein Knoten wieder gesund ist. Sind alle geprüften Knoten gesund, zeigt das Auge kurz „Prüfung bestanden ×5“.
4. **Nur echte native Verknüpfungen aufleuchten lassen**: Nach einer Prüfung leuchten nur Verknüpfungen auf, die zwischen diesen Knoten in Obsidian wirklich existieren. Gibt es keine echte Verknüpfung, wird nichts gezeichnet. Es wird keine synthetische Linie in der Reihenfolge der Fertigstellung ergänzt.
5. **Langsames Schweben über den ganzen Graphen**: Die Knoten des nativen Graphen treiben sehr sanft. Beim Überfahren oder Ziehen bleibt genau dieser Knoten ruhig stehen, ohne Zoom, Ziehen oder das gewohnte Physikgefühl zu verändern.
6. **Sofortige Übernahme durch eine echte Codex-Aufgabe**: Sobald eine echte Codex-Aufgabe eintrifft, gibt die Patrouillensteuerung sofort ab. Die feinen Gefäße der Leerlauf-Patrouille behalten nur ein Zurückziehen und Ausblenden von etwa 180 ms und konkurrieren nicht mit der echten Aufgabe. Untätige Bot-Avatare bleiben still und ziehen von sich aus keine Patrouillenlinien.

### Neueste Live-Screenshots

![Selbstständige Patrouille und intelligentes Ausweichen](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-patrol.png)
![Nur auffällige Knoten sind markiert](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-anomaly.png)
![Echte native Verknüpfungen leuchten](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-links.png)
![Langsames Schweben und Übernahme durch echte Aufgabe](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-takeover.png)

### Hinweise

- Die Patrouille liest nur Notizen und Verknüpfungen. Sie schreibt dabei nichts in den Vault.
- Die Oberflächensprache lässt sich live zwischen 8 Sprachen wechseln, und der Prüftext auf der Patrouillenfläche folgt der aktuellen Sprache.

</details>

---

<details>
<summary><strong>Français</strong>（点击展开完整说明与截图）</summary>

**BigBBoy Agent Pulse UI v0.14.0** — Lorsque vous ne le pilotez pas, l’œil cyber Codex parcourt calmement le graphe de relations natif pour vous.

### Points forts

1. **Patrouille autonome de l’œil** : Sans tâche Codex réelle, l’œil inspecte environ 5 vrais nœuds de notes à la fois, dans l’ordre des modifications récentes, puis des anomalies et des zones jamais vues, puis des groupes de connaissances, puis une rotation sur tout le coffre, et donne un résultat de contrôle pour chacun.
2. **Évitement intelligent des nœuds** : L’œil se place dans un espace libre à côté des cibles inspectées et reste à l’écart de ces nœuds, afin de ne pas masquer les notes elles-mêmes.
3. **Signaler seulement les anomalies, sans déranger les nœuds sains** : Les nœuds sains ne gardent ni anneau permanent ni badge. Seuls les nœuds en avertissement ou en erreur restent marqués, et la marque disparaît quand le nœud redevient sain. Si tous les nœuds inspectés sont sains, l’œil affiche brièvement « Contrôle réussi ×5 ».
4. **N’allumer que les vrais liens natifs** : Après un contrôle, seuls les liens qui existent réellement dans Obsidian entre ces nœuds sont allumés. S’il n’y a pas de vrai lien, rien n’est dessiné. Aucune ligne synthétique n’est ajoutée selon l’ordre de fin.
5. **Flottement lent sur tout le graphe** : Les nœuds du graphe natif dérivent très doucement. Survoler ou faire glisser un nœud immobilise ce nœud, sans changer le zoom, le glisser-déposer ni la sensation physique habituelle.
6. **Prise en main immédiate par une vraie tâche Codex** : Dès qu’une vraie tâche Codex arrive, le contrôle de patrouille cède aussitôt. Les fins vaisseaux de la patrouille au repos ne gardent qu’un retrait en fondu d’environ 180 ms, sans disputer l’écran à la vraie tâche. Les avatars Bot au repos restent silencieux et ne tracent pas de lignes de patrouille d’eux-mêmes.

### Dernières captures réelles

![Patrouille autonome et évitement intelligent](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-patrol.png)
![Seuls les nœuds en anomalie sont marqués](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-anomaly.png)
![Vrais liens natifs allumés](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-links.png)
![Flottement lent et prise en main par une vraie tâche](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-takeover.png)

### Notes

- La patrouille lit seulement les notes et les liens. Elle n’écrit rien dans le coffre.
- La langue de l’interface peut changer en direct parmi 8 langues, et le texte de contrôle sur le canevas de patrouille suit la langue actuelle.

</details>

---

<details>
<summary><strong>Español</strong>（点击展开完整说明与截图）</summary>

**BigBBoy Agent Pulse UI v0.14.0** — Cuando no lo estás manejando, el ojo cibernético de Codex recorre en silencio el grafo de relaciones nativo por ti.

### Destacados

1. **Patrulla autónoma del ojo**: Si no hay una tarea real de Codex, el ojo revisa unos 5 nodos de notas reales cada vez, en este orden: cambios recientes, anomalías y puntos sin revisar, grupos de conocimiento y rotación por todo el almacén, y muestra un resultado de revisión para cada uno.
2. **Evasión inteligente de nodos**: El ojo se detiene en un espacio libre junto a los objetivos de revisión y se mantiene apartado de esos nodos, para no tapar las notas.
3. **Marcar solo anomalías, sin molestar a los nodos sanos**: Los nodos sanos no conservan un aro ni una insignia permanente. Solo los nodos con aviso o error siguen marcados, y la marca desaparece cuando el nodo vuelve a estar sano. Si todos los nodos revisados están sanos, el ojo muestra un momento «Revisión correcta ×5».
4. **Encender solo los enlaces nativos reales**: Al terminar una revisión, solo se encienden los enlaces que existen de verdad en Obsidian entre esos nodos. Si no hay un enlace real, no se dibuja nada. No se añade una línea sintética según el orden de finalización.
5. **Flotación lenta en todo el grafo**: Los nodos del grafo nativo se desplazan con mucha suavidad. Al pasar el cursor o arrastrar un nodo, ese nodo se queda quieto, sin cambiar el zoom, el arrastre ni la sensación física habitual.
6. **Toma de control inmediata por una tarea real de Codex**: En cuanto llega una tarea real de Codex, el control de la patrulla cede al instante. Los vasos finos de la patrulla en reposo solo conservan una recogida con desvanecimiento de unos 180 ms, sin competir con la tarea real. Los avatares de Bot en reposo permanecen en silencio y no trazan líneas de patrulla por su cuenta.

### Capturas reales más recientes

![Patrulla autónoma y evasión inteligente](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-patrol.png)
![Solo se marcan los nodos con anomalía](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-anomaly.png)
![Enlaces nativos reales encendidos](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-links.png)
![Flotación lenta y toma de control por una tarea real](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-takeover.png)

### Notas

- La patrulla solo lee notas y enlaces. No escribe nada en el almacén.
- El idioma de la interfaz puede cambiar al momento entre 8 idiomas, y el texto de revisión del lienzo de patrulla sigue el idioma actual.

</details>

---

<details>
<summary><strong>Português (BR)</strong>（点击展开完整说明与截图）</summary>

**BigBBoy Agent Pulse UI v0.14.0** — Quando você não está no controle, o olho cibernético do Codex percorre em silêncio o grafo de relações nativo por você.

### Destaques

1. **Patrulha autônoma do olho**: Sem uma tarefa real do Codex, o olho inspeciona cerca de 5 nós de notas reais por vez, nesta ordem: alterações recentes, anomalias e pontos ainda não vistos, grupos de conhecimento e rodízio pelo cofre inteiro, e mostra um resultado de verificação para cada um.
2. **Desvio inteligente dos nós**: O olho para em um espaço livre ao lado dos alvos da inspeção e fica afastado desses nós, para não cobrir as notas.
3. **Marcar só anomalias, sem incomodar nós saudáveis**: Nós saudáveis não mantêm anel nem selo permanente. Só nós com aviso ou erro continuam marcados, e a marca some quando o nó volta a ficar saudável. Se todos os nós inspecionados estiverem saudáveis, o olho mostra por um instante “Verificação aprovada ×5”.
4. **Acender só os links nativos reais**: Depois da inspeção, só acendem os links que existem de fato no Obsidian entre esses nós. Se não houver link real, nada é desenhado. Nenhuma linha sintética é acrescentada pela ordem de conclusão.
5. **Flutuação lenta no grafo inteiro**: Os nós do grafo nativo derivam bem de leve. Passar o cursor ou arrastar um nó faz esse nó ficar parado, sem mudar o zoom, o arrasto nem a sensação física de sempre.
6. **Assunção imediata por uma tarefa real do Codex**: Assim que chega uma tarefa real do Codex, o controle da patrulha cede na hora. Os vasos finos da patrulha ociosa só mantêm um recolhimento com fade de cerca de 180 ms, sem disputar a tela com a tarefa real. Avatares de Bot ociosos ficam em silêncio e não traçam linhas de patrulha por conta própria.

### Capturas reais mais recentes

![Patrulha autônoma e desvio inteligente](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-patrol.png)
![Só nós com anomalia são marcados](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-anomaly.png)
![Links nativos reais acesos](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-links.png)
![Flutuação lenta e assunção por tarefa real](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-takeover.png)

### Notas

- A patrulha só lê notas e links. Ela não grava nada no cofre.
- O idioma da interface pode mudar na hora entre 8 idiomas, e o texto de verificação na tela da patrulha acompanha o idioma atual.

</details>
