<p align="center">
  <img src="https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/icon.png" alt="BigBBoy Agent Pulse UI Logo" width="88" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI · v0.15.0</h1>

<p align="center">
  <strong>星系布局、节点健康状态、眼球巡检与自愈、生命血管、作战室与视角跟随锁定。</strong>
</p>

<p align="center">
  <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.md"><strong>简体中文</strong></a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.en.md">English</a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ja.md">日本語</a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ko.md">한국어</a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.de.md">Deutsch</a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.fr.md">Français</a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.es.md">Español</a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.pt-BR.md">Português (BR)</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.15.0-hero.png" alt="v0.15.0 Galaxy" width="780" /><br/>
  <sub><b>星系全景</b> · 中心黑洞、围绕它运转的节点星系与右侧 Bot 头像轨</sub>
</p>

<table>
  <tr>
    <td align="center" width="33%">
      <img src="https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.15.0-write.png" alt="生命血管" width="290" /><br/>
      <sub><b>① 生命血管</b><br/>写入时，细血管从眼球伸向目标节点</sub>
    </td>
    <td align="center" width="33%">
      <img src="https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.15.0-wait.png" alt="等待状态" width="290" /><br/>
      <sub><b>② 等待状态</b><br/>等待时，眼球本身换成琥珀色</sub>
    </td>
    <td align="center" width="33%">
      <img src="https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.15.0-error.png" alt="报错状态" width="290" /><br/>
      <sub><b>③ 报错状态</b><br/>报错时，眼球本身亮起红色警示</sub>
    </td>
  </tr>
</table>

---

## 简体中文（默认）

**BigBBoy Agent Pulse UI v0.15.0** —— 原生关系图谱变成围绕中心黑洞运转的星系，Codex 赛博眼球负责巡检，节点健康状态一眼可见。

### 本次更新

1. **星系布局**：笔记节点按知识簇组成星系，围绕画面中央的黑洞缓慢公转，大节点作为星系核心，整体布局保持在黑洞外围。
2. **节点健康状态**：节点以状态圈和标记显示健康、警告、异常、冲突等体检结果，健康节点保持安静，只有需要注意的节点留下标记。
3. **眼球巡检与自愈**：没有真实 Codex 任务时，眼球按顺序巡看笔记节点并给出体检结果；L1 自动修复默认关闭，只有在设置里打开后才会自动修复可安全修复的问题。
4. **生命血管**：眼球与节点之间的读写血管会从根部伸出，任务结束或状态切换时沿原路径收回，血管比之前更细。思考、等待、报错和召唤只通过眼球本身的颜色与形态表达。
5. **电路风格头像连线**：Bot 头像之间的连线采用 45 度折线的电路走线风格，头像到节点的连线也变得更细。
6. **作战室**：点击中心黑洞打开作战室，集中查看知识库体检、修复记录与各项状态。
7. **视角跟随锁定**：锁定后镜头平滑跟随眼球，眼球照常巡检和游走，星系继续运转。
8. **导出强制脱敏**：复制或保存的报告与诊断内容会自动隐去密钥、令牌和本机绝对路径。
9. **内置只读锁**：内置的项目目录与锁定文件始终只读，不能在设置中关闭。

### 说明

- 眼球巡检默认开启，可在设置中关闭；L1 自动修复默认关闭。
- 界面语言可在 8 国语言之间即时切换。

---

<details>
<summary><strong>English</strong></summary>

**BigBBoy Agent Pulse UI v0.15.0** — The native relationship graph becomes a galaxy orbiting a central black hole, the Codex cyber eyeball patrols it, and node health is visible at a glance.

### What is new

1. **Galaxy layout**: Note nodes form galaxies by knowledge cluster and slowly orbit the black hole at the center of the view. Large nodes act as galaxy cores, and the layout stays outside the black hole.
2. **Node health states**: Nodes show health-check results such as healthy, warning, error, and conflict with state rings and marks. Healthy nodes stay quiet; only nodes that need attention keep a mark.
3. **Eyeball patrol and self-healing**: When no real Codex task is running, the eyeball inspects note nodes in order and reports a health result. L1 automatic repair is off by default and only repairs safely fixable issues after you turn it on in settings.
4. **Living vessels**: Read and write vessels between the eyeball and nodes grow out from the root and retract along the same path when the task ends or the state changes. Vessels are thinner than before. Thinking, waiting, errors, and summoning are shown only through the eyeball's own colors and shape.
5. **Circuit-style avatar links**: Links between Bot avatars use a circuit-trace style with 45-degree bends, and links from avatars to nodes are thinner.
6. **War room**: Click the central black hole to open the war room, which gathers vault health, repair history, and status in one place.
7. **Follow lock**: When locked, the camera smoothly follows the eyeball while the eyeball keeps patrolling and wandering and the galaxy keeps moving.
8. **Redacted exports**: Copied or saved reports and diagnostics automatically hide secrets, tokens, and local absolute paths.
9. **Built-in read-only lock**: Built-in project folders and locked files are always read-only and cannot be turned off in settings.

### Notes

- Eyeball patrol is on by default and can be turned off in settings; L1 automatic repair is off by default.
- The interface can switch live among 8 languages.

</details>

---

<details>
<summary><strong>日本語</strong></summary>

**BigBBoy Agent Pulse UI v0.15.0** —— ネイティブの関係グラフが中心のブラックホールを回る銀河になり、Codex サイバーアイボールが巡回し、ノードの健康状態が一目でわかります。

### 今回の更新

1. **銀河レイアウト**：ノートノードは知識クラスタごとに銀河を作り、画面中央のブラックホールの周りをゆっくり公転します。大きなノードが銀河の中心になり、配置はブラックホールの外側に保たれます。
2. **ノードの健康状態**：ノードは状態リングとマークで、正常・警告・異常・競合などの点検結果を示します。正常なノードは静かなままで、注意が必要なノードだけにマークが残ります。
3. **アイボール巡回と自己修復**：実際の Codex タスクがないとき、アイボールはノートノードを順番に巡回して点検結果を示します。L1 自動修復は初期状態でオフで、設定でオンにしたときだけ安全に直せる問題を自動修復します。
4. **生きている血管**：アイボールとノードの間の読み書きの血管は根元から伸び、タスクの終了や状態の切り替えで同じ経路を戻って縮みます。血管は以前より細くなりました。思考・待機・エラー・呼び出しは、アイボール自体の色と形だけで表します。
5. **回路風アバターリンク**：Bot アバター同士のリンクは 45 度に折れる回路配線風になり、アバターからノードへのリンクはより細くなりました。
6. **作戦室**：中心のブラックホールをクリックすると作戦室が開き、保管庫の点検、修復履歴、各種状態をまとめて確認できます。
7. **視点追従ロック**：ロックするとカメラがアイボールをなめらかに追いかけます。アイボールは通常どおり巡回して移動し、銀河も動き続けます。
8. **エクスポートの強制マスキング**：コピーまたは保存したレポートと診断内容から、秘密鍵、トークン、ローカルの絶対パスが自動的に隠されます。
9. **組み込みの読み取り専用ロック**：組み込みのプロジェクトフォルダーとロックされたファイルは常に読み取り専用で、設定ではオフにできません。

### 補足

- アイボール巡回は初期状態でオンで、設定でオフにできます。L1 自動修復は初期状態でオフです。
- 画面言語は 8 言語のあいだで即時に切り替えられます。

</details>

---

<details>
<summary><strong>한국어</strong></summary>

**BigBBoy Agent Pulse UI v0.15.0** —— 기본 관계 그래프가 중앙 블랙홀을 도는 은하가 되고, Codex 사이버 아이볼이 순찰하며, 노드 건강 상태를 한눈에 볼 수 있습니다.

### 이번 업데이트

1. **은하 레이아웃**: 노트 노드는 지식 클러스터별로 은하를 이루고 화면 중앙의 블랙홀 주위를 천천히 공전합니다. 큰 노드가 은하의 중심이 되며, 배치는 블랙홀 바깥에 유지됩니다.
2. **노드 건강 상태**: 노드는 상태 링과 표시로 정상, 경고, 오류, 충돌 같은 점검 결과를 보여 줍니다. 정상 노드는 조용히 두고, 주의가 필요한 노드에만 표시가 남습니다.
3. **아이볼 순찰과 자가 치유**: 실제 Codex 작업이 없을 때 아이볼은 노트 노드를 순서대로 순찰하며 점검 결과를 알려 줍니다. L1 자동 복구는 기본적으로 꺼져 있으며, 설정에서 켠 뒤에만 안전하게 고칠 수 있는 문제를 자동으로 복구합니다.
4. **살아 있는 혈관**: 아이볼과 노드 사이의 읽기/쓰기 혈관은 뿌리에서 뻗어 나오고, 작업이 끝나거나 상태가 바뀌면 같은 경로를 따라 되돌아갑니다. 혈관은 이전보다 가늘어졌습니다. 생각, 대기, 오류, 호출은 아이볼 자체의 색과 형태로만 표현합니다.
5. **회로 스타일 아바타 연결선**: Bot 아바타끼리의 연결선은 45도로 꺾이는 회로 배선 스타일이며, 아바타에서 노드로 가는 연결선은 더 가늘어졌습니다.
6. **작전실**: 중앙 블랙홀을 클릭하면 작전실이 열리고, 보관함 점검, 복구 기록, 각종 상태를 한곳에서 볼 수 있습니다.
7. **시점 추적 잠금**: 잠그면 카메라가 아이볼을 부드럽게 따라갑니다. 아이볼은 평소처럼 순찰하고 이동하며, 은하도 계속 움직입니다.
8. **내보내기 강제 마스킹**: 복사하거나 저장한 보고서와 진단 내용에서 비밀 키, 토큰, 로컬 절대 경로가 자동으로 가려집니다.
9. **내장 읽기 전용 잠금**: 내장 프로젝트 폴더와 잠긴 파일은 항상 읽기 전용이며 설정에서 끌 수 없습니다.

### 안내

- 아이볼 순찰은 기본적으로 켜져 있으며 설정에서 끌 수 있습니다. L1 자동 복구는 기본적으로 꺼져 있습니다.
- 화면 언어는 8개 언어 사이에서 즉시 전환할 수 있습니다.

</details>

---

<details>
<summary><strong>Deutsch</strong></summary>

**BigBBoy Agent Pulse UI v0.15.0** — Der native Beziehungsgraph wird zu einer Galaxie um ein zentrales Schwarzes Loch, das Codex-Cyber-Auge patrouilliert, und der Zustand der Knoten ist auf einen Blick sichtbar.

### Neu in dieser Version

1. **Galaxie-Layout**: Notizknoten bilden nach Wissenscluster Galaxien und kreisen langsam um das Schwarze Loch in der Mitte der Ansicht. Große Knoten bilden den Kern einer Galaxie, und das Layout bleibt außerhalb des Schwarzen Lochs.
2. **Knotenzustände**: Knoten zeigen Prüfergebnisse wie gesund, Warnung, Fehler und Konflikt mit Zustandsringen und Markierungen. Gesunde Knoten bleiben ruhig; nur Knoten, die Aufmerksamkeit brauchen, behalten eine Markierung.
3. **Augen-Patrouille und Selbstheilung**: Läuft keine echte Codex-Aufgabe, prüft das Auge die Notizknoten der Reihe nach und meldet ein Ergebnis. Die automatische L1-Reparatur ist standardmäßig aus und repariert erst nach dem Einschalten in den Einstellungen sicher behebbare Probleme.
4. **Lebende Gefäße**: Lese- und Schreibgefäße zwischen Auge und Knoten wachsen von der Wurzel aus und ziehen sich bei Aufgabenende oder Zustandswechsel auf demselben Weg zurück. Die Gefäße sind dünner als zuvor. Denken, Warten, Fehler und Herbeirufen zeigt nur das Auge selbst über Farbe und Form.
5. **Avatar-Verbindungen im Leiterbahn-Stil**: Verbindungen zwischen Bot-Avataren nutzen einen Leiterbahn-Stil mit 45-Grad-Knicken; Verbindungen von Avataren zu Knoten sind dünner.
6. **Lagezentrum**: Ein Klick auf das zentrale Schwarze Loch öffnet das Lagezentrum mit Vault-Prüfung, Reparaturverlauf und Status an einem Ort.
7. **Folgesperre**: Ist sie aktiv, folgt die Kamera dem Auge sanft, während das Auge weiter patrouilliert und umherzieht und die Galaxie sich weiterbewegt.
8. **Geschwärzte Exporte**: Kopierte oder gespeicherte Berichte und Diagnosen verbergen automatisch Geheimnisse, Tokens und lokale absolute Pfade.
9. **Eingebaute Schreibschutz-Sperre**: Eingebaute Projektordner und gesperrte Dateien sind immer schreibgeschützt und lassen sich in den Einstellungen nicht abschalten.

### Hinweise

- Die Augen-Patrouille ist standardmäßig an und lässt sich in den Einstellungen ausschalten; die automatische L1-Reparatur ist standardmäßig aus.
- Die Oberflächensprache lässt sich live zwischen 8 Sprachen wechseln.

</details>

---

<details>
<summary><strong>Français</strong></summary>

**BigBBoy Agent Pulse UI v0.15.0** — Le graphe de relations natif devient une galaxie en orbite autour d’un trou noir central, l’œil cyber Codex le patrouille, et l’état de santé des nœuds se lit d’un coup d’œil.

### Nouveautés

1. **Disposition en galaxie** : les nœuds de notes forment des galaxies par groupe de connaissances et tournent lentement autour du trou noir au centre de la vue. Les grands nœuds servent de cœur de galaxie, et la disposition reste à l’extérieur du trou noir.
2. **États de santé des nœuds** : les nœuds affichent les résultats de contrôle (sain, avertissement, erreur, conflit) par des anneaux d’état et des marques. Les nœuds sains restent discrets ; seuls ceux qui demandent attention gardent une marque.
3. **Patrouille de l’œil et auto-réparation** : sans tâche Codex réelle, l’œil inspecte les nœuds de notes dans l’ordre et donne un résultat. La réparation automatique L1 est désactivée par défaut et ne corrige les problèmes réparables sans risque qu’après activation dans les réglages.
4. **Vaisseaux vivants** : les vaisseaux de lecture et d’écriture entre l’œil et les nœuds poussent depuis la racine et se rétractent sur le même tracé à la fin de la tâche ou lors d’un changement d’état. Ils sont plus fins qu’avant. La réflexion, l’attente, l’erreur et l’appel ne s’expriment que par les couleurs et la forme de l’œil lui-même.
5. **Liens d’avatars façon circuit** : les liens entre avatars Bot adoptent un tracé de circuit à coudes de 45 degrés, et les liens des avatars vers les nœuds sont plus fins.
6. **Salle de contrôle** : un clic sur le trou noir central ouvre la salle de contrôle, qui réunit le contrôle du coffre, l’historique des réparations et les états.
7. **Verrou de suivi** : une fois verrouillée, la caméra suit l’œil en douceur pendant que l’œil continue de patrouiller et de se déplacer et que la galaxie continue de tourner.
8. **Exports expurgés** : les rapports et diagnostics copiés ou enregistrés masquent automatiquement les secrets, les jetons et les chemins absolus locaux.
9. **Verrou intégré en lecture seule** : les dossiers de projet et fichiers verrouillés intégrés sont toujours en lecture seule et ne peuvent pas être désactivés dans les réglages.

### Notes

- La patrouille de l’œil est activée par défaut et peut être désactivée dans les réglages ; la réparation automatique L1 est désactivée par défaut.
- La langue de l’interface peut changer en direct parmi 8 langues.

</details>

---

<details>
<summary><strong>Español</strong></summary>

**BigBBoy Agent Pulse UI v0.15.0** — El grafo de relaciones nativo se convierte en una galaxia que orbita un agujero negro central, el ojo cibernético de Codex lo patrulla y el estado de salud de los nodos se ve de un vistazo.

### Novedades

1. **Diseño de galaxia**: los nodos de notas forman galaxias por grupo de conocimiento y orbitan lentamente el agujero negro del centro de la vista. Los nodos grandes actúan como núcleo de galaxia, y el diseño se mantiene fuera del agujero negro.
2. **Estados de salud de los nodos**: los nodos muestran resultados como sano, advertencia, error y conflicto mediante anillos de estado y marcas. Los nodos sanos se mantienen discretos; solo los que requieren atención conservan una marca.
3. **Patrulla del ojo y autorreparación**: cuando no hay una tarea real de Codex, el ojo revisa los nodos de notas en orden y da un resultado. La reparación automática L1 está desactivada por defecto y solo repara problemas que se pueden corregir con seguridad después de activarla en los ajustes.
4. **Vasos vivos**: los vasos de lectura y escritura entre el ojo y los nodos crecen desde la raíz y se retraen por el mismo trazado al terminar la tarea o cambiar de estado. Son más finos que antes. Pensar, esperar, error y llamada solo se expresan con los colores y la forma del propio ojo.
5. **Enlaces de avatares estilo circuito**: los enlaces entre avatares Bot usan un trazado de circuito con codos de 45 grados, y los enlaces de los avatares a los nodos son más finos.
6. **Sala de control**: al hacer clic en el agujero negro central se abre la sala de control, que reúne la revisión del almacén, el historial de reparaciones y los estados.
7. **Bloqueo de seguimiento**: al bloquearlo, la cámara sigue al ojo con suavidad mientras el ojo sigue patrullando y moviéndose y la galaxia sigue girando.
8. **Exportaciones censuradas**: los informes y diagnósticos copiados o guardados ocultan automáticamente secretos, tokens y rutas absolutas locales.
9. **Bloqueo integrado de solo lectura**: las carpetas de proyecto y los archivos bloqueados integrados son siempre de solo lectura y no se pueden desactivar en los ajustes.

### Notas

- La patrulla del ojo está activada por defecto y se puede desactivar en los ajustes; la reparación automática L1 está desactivada por defecto.
- El idioma de la interfaz puede cambiar al momento entre 8 idiomas.

</details>

---

<details>
<summary><strong>Português (BR)</strong></summary>

**BigBBoy Agent Pulse UI v0.15.0** — O grafo de relações nativo vira uma galáxia orbitando um buraco negro central, o olho cibernético do Codex faz a patrulha, e o estado de saúde dos nós fica visível de relance.

### Novidades

1. **Layout de galáxia**: os nós de notas formam galáxias por grupo de conhecimento e orbitam lentamente o buraco negro no centro da visão. Nós grandes funcionam como núcleo da galáxia, e o layout fica fora do buraco negro.
2. **Estados de saúde dos nós**: os nós mostram resultados como saudável, aviso, erro e conflito com anéis de estado e marcas. Nós saudáveis ficam discretos; só os que precisam de atenção mantêm uma marca.
3. **Patrulha do olho e autorreparo**: quando não há tarefa real do Codex, o olho inspeciona os nós de notas em ordem e informa o resultado. O reparo automático L1 vem desligado e só corrige problemas seguros de reparar depois de ser ativado nas configurações.
4. **Vasos vivos**: os vasos de leitura e escrita entre o olho e os nós crescem a partir da raiz e se retraem pelo mesmo caminho quando a tarefa termina ou o estado muda. Eles ficaram mais finos. Pensamento, espera, erro e chamada aparecem apenas pelas cores e pela forma do próprio olho.
5. **Ligações de avatares em estilo circuito**: as ligações entre avatares Bot usam um traçado de circuito com dobras de 45 graus, e as ligações dos avatares até os nós ficaram mais finas.
6. **Sala de controle**: clicar no buraco negro central abre a sala de controle, que reúne a verificação do cofre, o histórico de reparos e os estados.
7. **Trava de acompanhamento**: quando travada, a câmera segue o olho suavemente enquanto o olho continua patrulhando e se movendo e a galáxia continua girando.
8. **Exportações com dados ocultos**: relatórios e diagnósticos copiados ou salvos ocultam automaticamente segredos, tokens e caminhos absolutos locais.
9. **Trava integrada somente leitura**: pastas de projeto e arquivos travados integrados são sempre somente leitura e não podem ser desativados nas configurações.

### Notas

- A patrulha do olho vem ligada e pode ser desligada nas configurações; o reparo automático L1 vem desligado.
- O idioma da interface pode mudar na hora entre 8 idiomas.

</details>
