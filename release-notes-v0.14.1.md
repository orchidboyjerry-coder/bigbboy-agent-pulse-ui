<p align="center">
  <img src="https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/icon.png" alt="BigBBoy Agent Pulse UI Logo" width="88" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI · v0.14.1</h1>

<p align="center">
  <strong>修复版：通过 Obsidian 社区插件审核的样式规范检查，界面外观与操作手感保持不变。</strong>
</p>

<p align="center">
  <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.md"><strong>简体中文</strong></a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.en.md">English</a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ja.md">日本語</a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ko.md">한국어</a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.de.md">Deutsch</a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.fr.md">Français</a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.es.md">Español</a> · <a href="https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.pt-BR.md">Português (BR)</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-links.png" alt="v0.14.0 Close-up" width="780" /><br/>
  <sub><b>细节特写（宽幅）</b> · 赛博眼球近景、暗红有机微血管与 1:1 点亮的原生真实双链</sub>
</p>

<table>
  <tr>
    <td align="center" width="33%">
      <img src="https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-patrol.png" alt="Patrol" width="290" /><br/>
      <sub><b>① 自主巡检 & 智能避让</b><br/>停靠在留白处零遮挡 · 右侧 10 Bot 静默</sub>
    </td>
    <td align="center" width="33%">
      <img src="https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-anomaly.png" alt="Anomaly" width="290" /><br/>
      <sub><b>② 滑行零拖尾 & 仅标异常</b><br/>健康节点不留常驻圈 · 仅异常留琥珀环</sub>
    </td>
    <td align="center" width="33%">
      <img src="https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/v0.14.0-takeover.png" alt="Takeover" width="290" /><br/>
      <sub><b>③ 真实 Codex 任务接管</b><br/>高能任务光脉瞬切 · 两套连线一眼分清</sub>
    </td>
  </tr>
</table>

---

## 简体中文（默认）

**BigBBoy Agent Pulse UI v0.14.1** —— 修复 Obsidian 社区审核指出的样式规范问题，功能和外观不变。

### 本次修复

1. **修复 11 处内联样式硬错误**：`src/dockPanel.ts` 中 11 处直接写入元素的固定内联样式（Obsidian 社区审核规则 `obsidianmd/no-static-styles-assignment` 判定为错误），已全部改为 CSS 类或按属性移除，审核规则复检为 0 错误。
2. **修复 2 处 CSS 检查警告**：`styles.css` 中 1 处重复的 `transition` 声明已删除；1 处浏览器不完全支持的字体写法已换成兼容写法。
3. **外观与操作保持不变**：回放波形条的初始高度、弹窗定位测量、卡片排序时的平移动画与拖动复位，显示效果和手感与 0.14.0 一致。
4. **验证**：生产编译零报错，自动化测试 65/65 全部通过。

### 说明

- 本版不新增功能，也不改变任何设置项。
- 界面语言仍可在 8 国语言之间即时切换。

---

<details>
<summary><strong>English</strong></summary>

**BigBBoy Agent Pulse UI v0.14.1** — Fixes the style-rule issues raised by the Obsidian community review. Features and appearance are unchanged.

### Fixes in this release

1. **Fixed 11 inline-style errors**: 11 fixed inline styles written directly onto elements in `src/dockPanel.ts` (reported as errors by the Obsidian community review rule `obsidianmd/no-static-styles-assignment`) were moved into CSS classes or removed per property. The review rule now reports 0 errors.
2. **Fixed 2 CSS lint warnings**: 1 duplicate `transition` declaration in `styles.css` was removed, and 1 font declaration that browsers only partly support was replaced with a compatible one.
3. **Appearance and behavior unchanged**: The initial height of the replay waveform bars, popover position measurement, the slide animation when cards are reordered, and drag reset look and feel the same as in 0.14.0.
4. **Verification**: The production build finishes with no errors, and all 65 of 65 automated tests pass.

### Notes

- This release adds no features and changes no settings.
- The interface can still switch live among 8 languages.

</details>

---

<details>
<summary><strong>日本語</strong></summary>

**BigBBoy Agent Pulse UI v0.14.1** —— Obsidian コミュニティ審査で指摘されたスタイル規約の問題を修正しました。機能と見た目は変わりません。

### 今回の修正

1. **インラインスタイルのエラー 11 件を修正**：`src/dockPanel.ts` で要素に直接書き込まれていた固定インラインスタイル 11 件（Obsidian コミュニティ審査ルール `obsidianmd/no-static-styles-assignment` によりエラー判定）を、すべて CSS クラスへの移動またはプロパティ単位の削除に置き換えました。審査ルールの再チェックではエラー 0 件です。
2. **CSS チェックの警告 2 件を修正**：`styles.css` の重複した `transition` 宣言 1 件を削除し、ブラウザで一部しか対応していないフォント指定 1 件を互換性のある指定に置き換えました。
3. **見た目と操作は従来どおり**：リプレイ波形バーの初期の高さ、ポップオーバー位置の計測、カード並べ替え時のスライドアニメーション、ドラッグ後の位置リセットは、0.14.0 と同じ表示と操作感です。
4. **検証**：本番ビルドはエラーなしで完了し、自動テストは 65/65 すべて合格しました。

### 補足

- このバージョンでは機能の追加や設定項目の変更はありません。
- 画面の言語は引き続き 8 言語のあいだで即座に切り替えられます。

</details>

---

<details>
<summary><strong>한국어</strong></summary>

**BigBBoy Agent Pulse UI v0.14.1** —— Obsidian 커뮤니티 심사에서 지적된 스타일 규칙 문제를 수정했습니다. 기능과 외관은 그대로입니다.

### 이번 수정 내용

1. **인라인 스타일 오류 11곳 수정**: `src/dockPanel.ts`에서 요소에 직접 기록된 고정 인라인 스타일 11곳(Obsidian 커뮤니티 심사 규칙 `obsidianmd/no-static-styles-assignment`에서 오류로 판정)을 모두 CSS 클래스로 옮기거나 속성 단위로 제거했습니다. 심사 규칙 재검사 결과 오류는 0건입니다.
2. **CSS 검사 경고 2건 수정**: `styles.css`의 중복된 `transition` 선언 1건을 삭제했고, 브라우저가 일부만 지원하는 글꼴 지정 1건을 호환되는 지정으로 바꿨습니다.
3. **외관과 조작은 그대로**: 리플레이 파형 막대의 초기 높이, 팝오버 위치 측정, 카드 정렬 시 이동 애니메이션, 드래그 후 위치 복원은 0.14.0과 같은 모습과 조작감을 유지합니다.
4. **검증**: 프로덕션 빌드는 오류 없이 완료되었고, 자동 테스트 65/65가 모두 통과했습니다.

### 안내

- 이번 버전은 기능을 추가하지 않으며 설정 항목도 바꾸지 않습니다.
- 화면 언어는 계속 8개 언어 사이에서 즉시 전환할 수 있습니다.

</details>

---

<details>
<summary><strong>Deutsch</strong></summary>

**BigBBoy Agent Pulse UI v0.14.1** — Behebt die Stilregel-Probleme aus der Obsidian-Community-Prüfung. Funktionen und Aussehen bleiben unverändert.

### Korrekturen in dieser Version

1. **11 Inline-Stil-Fehler behoben**: 11 feste Inline-Stile, die in `src/dockPanel.ts` direkt an Elemente geschrieben wurden (von der Prüfregel `obsidianmd/no-static-styles-assignment` der Obsidian-Community als Fehler gemeldet), wurden in CSS-Klassen verschoben oder pro Eigenschaft entfernt. Die erneute Prüfung meldet 0 Fehler.
2. **2 CSS-Lint-Warnungen behoben**: 1 doppelte `transition`-Deklaration in `styles.css` wurde entfernt, und 1 Schriftangabe, die Browser nur teilweise unterstützen, wurde durch eine kompatible ersetzt.
3. **Aussehen und Bedienung unverändert**: Die Anfangshöhe der Wellenform-Balken der Wiedergabe, die Positionsmessung der Popover, die Verschiebe-Animation beim Umsortieren der Karten und das Zurücksetzen nach dem Ziehen sehen aus und verhalten sich wie in 0.14.0.
4. **Prüfung**: Der Produktions-Build läuft ohne Fehler durch, und alle 65 von 65 automatisierten Tests bestehen.

### Hinweise

- Diese Version fügt keine Funktionen hinzu und ändert keine Einstellungen.
- Die Oberflächensprache lässt sich weiterhin sofort zwischen 8 Sprachen umschalten.

</details>

---

<details>
<summary><strong>Français</strong></summary>

**BigBBoy Agent Pulse UI v0.14.1** — Corrige les problèmes de règles de style relevés par la revue communautaire d’Obsidian. Les fonctions et l’apparence restent inchangées.

### Corrections de cette version

1. **11 erreurs de style en ligne corrigées** : 11 styles en ligne fixes écrits directement sur des éléments dans `src/dockPanel.ts` (signalés comme erreurs par la règle de revue communautaire d’Obsidian `obsidianmd/no-static-styles-assignment`) ont été déplacés dans des classes CSS ou retirés propriété par propriété. La nouvelle vérification de la règle donne 0 erreur.
2. **2 avertissements CSS corrigés** : 1 déclaration `transition` en double dans `styles.css` a été supprimée, et 1 déclaration de police que les navigateurs ne prennent en charge qu’en partie a été remplacée par une écriture compatible.
3. **Apparence et utilisation inchangées** : la hauteur initiale des barres de forme d’onde du replay, la mesure de position des fenêtres contextuelles, l’animation de glissement lors du réordonnancement des cartes et la remise en place après un glisser-déposer gardent le même rendu et la même sensation qu’en 0.14.0.
4. **Vérification** : la compilation de production se termine sans erreur, et les 65 tests automatisés sur 65 réussissent.

### Notes

- Cette version n’ajoute aucune fonction et ne modifie aucun réglage.
- La langue de l’interface peut toujours être changée instantanément parmi 8 langues.

</details>

---

<details>
<summary><strong>Español</strong></summary>

**BigBBoy Agent Pulse UI v0.14.1** — Corrige los problemas de reglas de estilo señalados por la revisión comunitaria de Obsidian. Las funciones y la apariencia no cambian.

### Correcciones de esta versión

1. **Corregidos 11 errores de estilo en línea**: 11 estilos en línea fijos escritos directamente en elementos de `src/dockPanel.ts` (marcados como errores por la regla de revisión comunitaria de Obsidian `obsidianmd/no-static-styles-assignment`) se movieron a clases CSS o se quitaron por propiedad. La nueva comprobación de la regla da 0 errores.
2. **Corregidas 2 advertencias de CSS**: se eliminó 1 declaración `transition` duplicada en `styles.css`, y 1 declaración de fuente que los navegadores solo admiten en parte se sustituyó por una compatible.
3. **Apariencia y manejo sin cambios**: la altura inicial de las barras de onda de la repetición, la medición de posición de las ventanas emergentes, la animación de desplazamiento al reordenar las tarjetas y el restablecimiento tras arrastrar se ven y se sienten igual que en 0.14.0.
4. **Verificación**: la compilación de producción termina sin errores y las 65 pruebas automatizadas de 65 pasan.

### Notas

- Esta versión no añade funciones ni cambia ningún ajuste.
- El idioma de la interfaz se puede seguir cambiando al instante entre 8 idiomas.

</details>

---

<details>
<summary><strong>Português (BR)</strong></summary>

**BigBBoy Agent Pulse UI v0.14.1** — Corrige os problemas de regras de estilo apontados pela revisão da comunidade do Obsidian. As funções e a aparência continuam iguais.

### Correções desta versão

1. **Corrigidos 11 erros de estilo inline**: 11 estilos inline fixos escritos diretamente em elementos de `src/dockPanel.ts` (apontados como erros pela regra de revisão da comunidade do Obsidian `obsidianmd/no-static-styles-assignment`) foram movidos para classes CSS ou removidos por propriedade. A nova verificação da regra mostra 0 erros.
2. **Corrigidos 2 avisos de CSS**: 1 declaração `transition` duplicada em `styles.css` foi removida, e 1 declaração de fonte com suporte apenas parcial nos navegadores foi trocada por uma compatível.
3. **Aparência e uso sem mudanças**: a altura inicial das barras de onda da repetição, a medição de posição dos popovers, a animação de deslizamento ao reordenar os cartões e a volta ao lugar depois de arrastar mantêm o mesmo visual e a mesma sensação da 0.14.0.
4. **Verificação**: a compilação de produção termina sem erros, e os 65 testes automatizados de 65 passam.

### Notas

- Esta versão não adiciona funções nem altera nenhuma configuração.
- O idioma da interface continua podendo ser trocado na hora entre 8 idiomas.

</details>
