import { resolveLang, type LangCode } from "./i18n";

const index: Record<LangCode, number> = { zh: 0, en: 1, ja: 2, ko: 3, de: 4, fr: 5, es: 6, pt: 7 };
export const coreLabels = {
  core: ["核心功能","Core","基本機能","핵심 기능","Kernfunktionen","Fonctions principales","Funciones principales","Recursos principais"],
  eye: ["眼球面板","Eye panel","アイパネル","눈 패널","Augenmenü","Panneau de l’œil","Panel del ojo","Painel do olho"],
  scan: ["立即巡检","Scan now","今すぐ点検","지금 검사","Jetzt prüfen","Inspecter maintenant","Revisar ahora","Inspecionar agora"],
  healAction: ["已修复","Repaired","修復済み","복구 완료","Repariert","Réparé","Reparado","Reparado"],
  scanShort: ["巡检中","Scan","点検中","검사 중","Prüfung","Analyse","Revisión","Inspeção"],
  testStart: ["测试 · 运行一轮演示","Test · Run one demo","テスト · デモを1回実行","테스트 · 데모 한 번 실행","Test · Demo einmal starten","Test · Lancer une démo","Prueba · Ejecutar una demostración","Teste · Executar uma demonstração"],
  testStop: ["停止测试并返回实况","Stop test and return to live","テストを停止してライブに戻る","테스트 중지 후 실시간으로 복귀","Test beenden und zur Liveansicht zurückkehren","Arrêter le test et revenir au direct","Detener la prueba y volver al modo en vivo","Parar o teste e voltar ao vivo"],
  demoShort: ["演示","Demo","デモ","데모","Demo","Démo","Demo","Demo"],
  scanning: ["巡检中","Scanning","点検中","검사 중","Prüfung läuft","Inspection en cours","Revisando","Inspecionando"],
  results: ["巡检结果","Inspection results","点検結果","검사 결과","Prüfergebnisse","Résultats de l’inspection","Resultados de la revisión","Resultados da inspeção"],
  scanFailed: ["巡检未完成，请重试。","Scan incomplete. Try again.","点検が完了しませんでした。再試行してください。","검사를 완료하지 못했습니다. 다시 시도하세요.","Prüfung unvollständig. Bitte erneut versuchen.","Inspection incomplète. Réessayez.","Revisión incompleta. Vuelve a intentarlo.","Inspeção incompleta. Tente novamente."],
  noNotes: ["请打开包含笔记的图谱。","Open a graph that contains notes.","ノートのあるグラフを開いてください。","노트가 있는 그래프를 여세요.","Öffne einen Graphen mit Notizen.","Ouvrez un graphe contenant des notes.","Abre un grafo con notas.","Abra um grafo com notas."],
  readOnly: ["巡检只读。点击修复才会修改笔记，每次修复都可撤销。","Scans are read-only. Only a repair you select changes notes. Each repair can be undone.","点検は読み取り専用です。選択した修復だけがノートを変更し、修復ごとに元に戻せます。","검사는 읽기 전용입니다. 직접 선택한 복구만 노트를 변경하며 각 복구를 취소할 수 있습니다.","Prüfungen lesen nur. Nur ausgewählte Reparaturen ändern Notizen und lassen sich einzeln rückgängig machen.","L’inspection est en lecture seule. Chaque réparation choisie modifie les notes et peut être annulée.","La revisión solo lee. Solo las reparaciones que elijas cambian notas y puedes deshacer cada una.","A inspeção é somente leitura. Só os reparos escolhidos alteram notas e cada um pode ser desfeito."],
  demo: ["演示模式","Demo mode","デモモード","데모 모드","Demomodus","Mode démo","Modo de demostración","Modo de demonstração"],
  demoHelp: ["眼球模拟巡视一轮，不改笔记，结束或重启后自动回到实况。","The eye simulates one patrol without editing notes, then returns to live mode on completion or restart.","ノートを変更せずに一巡するデモです。終了時や再起動時に通常表示に戻ります。","노트를 변경하지 않고 한 번 순찰을 시연하며, 완료하거나 재시작하면 실시간 모드로 돌아갑니다.","Das Auge simuliert eine Runde ohne Änderungen und kehrt danach oder beim Neustart zum Livebetrieb zurück.","L’œil simule une tournée sans modifier les notes et revient au direct à la fin ou au redémarrage.","El ojo simula una ronda sin editar notas y vuelve al modo en vivo al terminar o reiniciar.","O olho simula uma ronda sem editar notas e volta ao modo ao vivo ao terminar ou reiniciar."],
  codexActive: ["Codex 运行中","Codex running","Codex 実行中","Codex 실행 중","Codex läuft","Codex en cours","Codex en ejecución","Codex em execução"],
  observe: ["观察 Codex 会话","Watch Codex sessions","Codex セッションを表示","Codex 세션 관찰","Codex-Sitzungen beobachten","Suivre les sessions Codex","Observar sesiones de Codex","Observar sessões do Codex"],
  sessionFolder: ["本地会话目录","Local session folder","ローカルセッションのフォルダー","로컬 세션 폴더","Lokaler Sitzungsordner","Dossier des sessions locales","Carpeta de sesiones locales","Pasta de sessões locais"],
  sessionHelp: ["留空自动查找。仅在目录存在时观察本机活动。","Leave blank for automatic discovery. Local activity is shown only when the folder exists.","空欄で自動検出します。フォルダーが存在する場合のみローカルの活動を表示します。","비워 두면 자동 검색합니다. 폴더가 있을 때만 로컬 활동을 표시합니다.","Leer lassen für automatische Suche. Lokale Aktivität erscheint nur bei vorhandenem Ordner.","Laissez vide pour la détection automatique. L’activité locale s’affiche si le dossier existe.","Deja en blanco para detectar la carpeta. La actividad local solo aparece si existe.","Deixe em branco para detectar a pasta. A atividade local só aparece se ela existir."],
  events: ["扩展 · 本地事件","Extension · Local events","拡張機能 · ローカルイベント","확장 기능 · 로컬 이벤트","Erweiterung · Lokale Ereignisse","Extension · Événements locaux","Extensión · Eventos locales","Extensão · Eventos locais"],
  receive: ["接收本机活动","Receive local activity","ローカルの活動を受信","로컬 활동 수신","Lokale Aktivität empfangen","Recevoir l’activité locale","Recibir actividad local","Receber atividade local"],
  receiveHelp: ["仅显示外部工具推送的角色、动作和笔记。使用同一地址接收 JSON 或 JSONL。","Display only the actor, action and note sent by local tools. One endpoint accepts JSON or JSONL.","外部ツールの役割、操作、ノートを表示します。同じ宛先で JSON と JSONL を受け取ります。","외부 도구가 보낸 역할, 작업, 노트만 표시합니다. 같은 주소에서 JSON과 JSONL을 받습니다.","Zeigt Akteur, Aktion und Notiz lokaler Tools an. Ein Endpunkt für JSON oder JSONL.","Affiche l’acteur, l’action et la note envoyés par les outils locaux. Une seule adresse pour JSON et JSONL.","Muestra el actor, la acción y la nota enviados por herramientas locales. Una dirección para JSON y JSONL.","Mostra o agente, a ação e a nota enviados por ferramentas locais. Um endereço para JSON ou JSONL."],
  token: ["本地事件令牌","Local event token","ローカルイベントのトークン","로컬 이벤트 토큰","Token für lokale Ereignisse","Jeton des événements locaux","Token de eventos locales","Token de eventos locais"],
  copyToken: ["复制令牌","Copy token","トークンをコピー","토큰 복사","Token kopieren","Copier le jeton","Copiar token","Copiar token"],
  tokenHelp: ["仅向获准的本地工具提供此令牌。重新生成后旧令牌立即失效。","Share only with trusted local tools. Regenerating the token invalidates the old one immediately.","信頼できるローカルツールのみに渡してください。再生成すると古いトークンはすぐに無効になります。","허용된 로컬 도구에만 제공하세요. 다시 생성하면 이전 토큰은 즉시 만료됩니다.","Nur für vertrauenswürdige lokale Tools. Nach der Neuerstellung ist der alte Token sofort ungültig.","Réservez-le aux outils locaux autorisés. La régénération invalide immédiatement l’ancien jeton.","Compártelo solo con herramientas locales autorizadas. Al regenerarlo, el anterior se invalida de inmediato.","Forneça apenas a ferramentas locais autorizadas. Gerar outro invalida o anterior imediatamente."],
  unavailable: ["本地输入未启动","Local input unavailable","ローカル入力が起動していません","로컬 입력이 시작되지 않음","Lokaler Eingang inaktiv","Entrée locale indisponible","Entrada local no disponible","Entrada local indisponível"],
  protect: ["受保护路径","Protected paths","保護するパス","보호 경로","Geschützte Pfade","Chemins protégés","Rutas protegidas","Caminhos protegidos"],
  protectHelp: ["每行填写一个库内文件或文件夹。修复不会写入这些路径。默认留空。","One vault file or folder per line. Repairs never write to these paths. Empty by default.","保管庫内のファイルまたはフォルダーを1行に1つ指定します。修復では変更されません。初期値は空欄です。","한 줄에 하나씩 보관함 파일이나 폴더를 입력하세요. 복구할 때 변경하지 않습니다. 기본값은 비어 있습니다.","Pro Zeile eine Datei oder ein Ordner im Vault. Reparaturen ändern diese Pfade nie. Standardmäßig leer.","Un fichier ou dossier du coffre par ligne. Les réparations ne modifient jamais ces chemins. Vide par défaut.","Un archivo o carpeta de la bóveda por línea. Las reparaciones no modifican esas rutas. Vacío por defecto.","Um arquivo ou pasta do cofre por linha. Os reparos não alteram esses caminhos. Vazio por padrão."],
  roles: ["活动角色","Active roles","活動中の役割","활동 역할","Aktive Rollen","Rôles actifs","Roles activos","Funções ativas"],
  display: ["图谱显示","Graph display","グラフ表示","그래프 표시","Graphansicht","Affichage du graphe","Visualización del grafo","Exibição do grafo"],
  exempt: ["忽略文件夹","Excluded folders","除外フォルダー","제외 폴더","Ausgeschlossene Ordner","Dossiers exclus","Carpetas excluidas","Pastas excluídas"],
  reports: ["日报","Daily report","日報","일일 보고서","Tagesbericht","Rapport quotidien","Informe diario","Relatório diário"],
  local: ["本地活动","Local activity","ローカルの活動","로컬 활동","Lokale Aktivität","Activité locale","Actividad local","Atividade local"],
  fit: ["适配图谱","Fit graph","グラフ全体を表示","그래프 맞추기","Graph einpassen","Ajuster le graphe","Ajustar grafo","Ajustar grafo"],
  apply: ["应用","Apply","適用","적용","Übernehmen","Appliquer","Aplicar","Aplicar"],
  links: ["平时淡化背景连线，适配图谱时短暂显示真实链接。","Dim background links and briefly show actual links when fitting the graph.","背景の線を弱め、全体表示時に実際のリンクを短く表示します。","배경 연결선을 흐리게 하고 그래프를 맞출 때 실제 링크를 잠시 표시합니다.","Hintergrundlinien abblenden und beim Einpassen echte Links kurz zeigen.","Atténuer les liens et montrer brièvement les liens réels lors de l’ajustement.","Atenúa las conexiones y muestra los enlaces reales al ajustar el grafo.","Suavize as conexões e mostre os links reais ao ajustar o grafo."],
} as const satisfies Record<string, readonly [string,string,string,string,string,string,string,string]>;

export type CoreKey = keyof typeof coreLabels;
export function coreText(language: string, key: CoreKey): string {
  return coreLabels[key][index[resolveLang(language)]];
}
