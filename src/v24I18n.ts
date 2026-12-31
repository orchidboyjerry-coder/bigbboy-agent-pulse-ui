/**
 * v2.4 Gargantua galaxy + unified war-room drawer + graphical settings strings.
 * 8 languages, strict 1:1 key parity. zh = Simplified Chinese (default).
 */
import { languageTable, chooseLanguage,type LangCode } from "./i18n";

export interface V24Strings {
  l3Orbit: string;
  legendActive: string;
  legendHealed: string;
  legendStalled: string;
  legendConflict: string;
  legendRecur: string;
  legendL3: string;
  legendCore: string;
  roleAvatar: string;
  roleNode: string;
  roleEye: string;
  roleCore: string;
  warTitle: string;
  warOpen: string;
  warClose: string;
  tabQueue: string;
  tabTrail: string;
  tabUndo: string;
  tabDaily: string;
  kpiHealth: string;
  kpiPending: string;
  kpiHeal: string;
  l1: string;
  l2: string;
  l3: string;
  l1Short: string;
  l2Short: string;
  l3Short: string;
  readOnly: string;
  conflict: string;
  recur: string;
  empty: string;
  trailTitle: string;
  trailRead: string;
  trailWrite: string;
  trailError: string;
  undoTitle: string;
  undoBtn: string;
  dailyTitle: string;
  dailyCopy: string;
  dailySave: string;
  noIndex: string;
  redacted: string;
  exportDiag: string;
  l3Uuid: string;
  l3Mc04: string;
  setTitle: string;
  presetQuiet: string;
  presetHolo: string;
  carrierMain: string;
  carrierDrawer: string;
  carrierPopout: string;
  secA: string;
  secB: string;
  secC: string;
  secD: string;
  secE: string;
  fps: string;
  lod: string;
  lodNodes: string;
  healthyPlain: string;
  sources: string;
  srcAi: string;
  srcLocal: string;
  srcExternal: string;
  stall: string;
  conflictRadar: string;
  autoHeal: string;
  fuse: string;
  memRing: string;
  noIndexSetting: string;
  redactLocked: string;
  addReadonly: string;
  probes: string;
  probeConflict: string;
  probeRecur: string;
  probeStall: string;
  probeOffline: string;
  probeHeal: string;
  probeCollide: string;
  probeRedact: string;
  probeReset: string;
  zeroWrite: string;
  phase3Removed: string;
  corePill: string;
  dimLinks: string;
  dimContent: string;
  dimRelation: string;
  dimFresh: string;
  dimConsistent: string;
  dimSafe: string;
  recentTouch: string;
  snoozed: string;
  dragSnooze: string;
  recycled: string;
  offline: string;
  l1Auto: string;
  idlePatrolCtl: string;
  assignLocal: string;
}

const zh = (): V24Strings => ({
  dimLinks: "链接", dimContent: "内容", dimRelation: "关联", dimFresh: "时效", dimConsistent: "一致", dimSafe: "安全", recentTouch: "最近碰过", snoozed: "已静音该节点提醒 1 小时", dragSnooze: "松开以静音 1 小时", recycled: "本小时回收", offline: "离线", l1Auto: "L1 自动修复", idlePatrolCtl: "待机巡检", assignLocal: "已派给",
  l3Orbit: "🔒 L3 外环只读保护轨（零粒子被黑洞吸入）",
  legendActive: "活跃", legendHealed: "治愈/通过", legendStalled: "90s假活", legendConflict: "冲突", legendRecur: "复发", legendL3: "L3锁", legendCore: "中心黑洞",
  roleAvatar: "头像", roleNode: "节点", roleEye: "眼球", roleCore: "中心黑洞",
  warTitle: "作战室", warOpen: "打开作战室", warClose: "关闭",
  tabQueue: "队列", tabTrail: "轨迹", tabUndo: "撤回", tabDaily: "日报",
  kpiHealth: "全库健康度", kpiPending: "待处理分布", kpiHeal: "主眼球自愈成效",
  l1: "L1 零损可批修", l2: "L2 需人工确认", l3: "L3 内置永久只读",
  l1Short: "L1 自动", l2Short: "L2 确认", l3Short: "L3 锁",
  readOnly: "只读锁", conflict: "冲突", recur: "复发停手", empty: "暂无",
  trailTitle: "1 小时内存活动轨迹", trailRead: "读", trailWrite: "写", trailError: "异常",
  undoTitle: "自愈留痕与一键反悔", undoBtn: "撤回",
  dailyTitle: "今日工程日报", dailyCopy: "复制", dailySave: "一键生成", noIndex: "不写索引.md", redacted: "强制脱敏",
  exportDiag: "导出诊断（已脱敏）",
  l3Uuid: "项目目录只读", l3Mc04: "锁定文件只读",
  setTitle: "图形化设置台", presetQuiet: "静音守望 · 默认", presetHolo: "全息指挥",
  carrierMain: "主画布", carrierDrawer: "轻抽屉", carrierPopout: "副屏窗",
  secA: "主图谱舞台", secB: "Agent 实况与协作", secC: "主眼球体检与自愈", secD: "时间轴、日报与中心黑洞回收", secE: "安全边界与纯内存 QA 探针",
  fps: "实时帧率", lod: "大库降级阈值", lodNodes: "节点", healthyPlain: "健康节点零装饰",
  sources: "3 组来源", srcAi: "AI 团队", srcLocal: "本机工具", srcExternal: "外部接入", stall: "假活阈值", conflictRadar: "外部同步冲突雷达",
  autoHeal: "自动自愈总开关", fuse: "安全熔断：1 次自动 → 复发即停",
  memRing: "环形内存缓存", noIndexSetting: "日报禁写「索引.md」",
  redactLocked: "强制脱敏已锁定", addReadonly: "添加只读目录",
  probes: "点击图标即触发纯内存演练", probeConflict: "同步冲突", probeRecur: "复发停手", probeStall: "90s假活", probeOffline: "离线态", probeHeal: "自愈波", probeCollide: "写撞车", probeRedact: "脱敏检", probeReset: "复位",
  zeroWrite: "0 写盘", phase3Removed: "Phase 3 硬件雷达已移除",
  corePill: "🕳 中心黑洞 · 🔒 L3 锁 · 强制脱敏 · 点击打开战情室",
});

const en = (): V24Strings => ({
  dimLinks: "Links", dimContent: "Content", dimRelation: "Relations", dimFresh: "Freshness", dimConsistent: "Consistency", dimSafe: "Safety", recentTouch: "Recently touched by", snoozed: "Alerts for this node muted for 1 hour", dragSnooze: "Release to mute for 1 hour", recycled: "Recycled this hour", offline: "Offline", l1Auto: "L1 auto-repair", idlePatrolCtl: "Idle patrol", assignLocal: "Assigned to",
  l3Orbit: "🔒 L3 outer read-only shield orbit (nothing pulled into the black hole)",
  legendActive: "Active", legendHealed: "Healed / passed", legendStalled: "90s stalled", legendConflict: "Conflict", legendRecur: "Recurring", legendL3: "L3 lock", legendCore: "Center black hole",
  roleAvatar: "Avatar", roleNode: "Node", roleEye: "Eyeball", roleCore: "Center black hole",
  warTitle: "War room", warOpen: "Open war room", warClose: "Close",
  tabQueue: "Queue", tabTrail: "Trail", tabUndo: "Undo", tabDaily: "Daily",
  kpiHealth: "Vault health", kpiPending: "Pending breakdown", kpiHeal: "Eyeball healing results",
  l1: "L1 lossless batch fix", l2: "L2 needs confirmation", l3: "L3 built-in permanent read-only",
  l1Short: "L1 auto", l2Short: "L2 confirm", l3Short: "L3 lock",
  readOnly: "Read-only lock", conflict: "Conflict", recur: "Recurred, stopped", empty: "None",
  trailTitle: "1-hour in-memory activity trail", trailRead: "Read", trailWrite: "Write", trailError: "Error",
  undoTitle: "Healing log and one-click undo", undoBtn: "Undo",
  dailyTitle: "Today's engineering report", dailyCopy: "Copy", dailySave: "Generate", noIndex: "No index file written", redacted: "Redaction enforced",
  exportDiag: "Export diagnostics (redacted)",
  l3Uuid: "Project folders read-only", l3Mc04: "Locked files read-only",
  setTitle: "Graphical settings", presetQuiet: "Quiet watch · default", presetHolo: "Holo command",
  carrierMain: "Main canvas", carrierDrawer: "Light drawer", carrierPopout: "Popout",
  secA: "Main graph stage", secB: "Agent live status and collaboration", secC: "Eyeball health check and healing", secD: "Timeline, daily report and black-hole cleanup", secE: "Safety boundary and in-memory QA probes",
  fps: "Live frame rate", lod: "Large-vault LOD threshold", lodNodes: "nodes", healthyPlain: "Healthy nodes undecorated",
  sources: "3 source groups", srcAi: "AI team", srcLocal: "Local tools", srcExternal: "External", stall: "Stall threshold", conflictRadar: "External sync conflict radar",
  autoHeal: "Auto-heal master switch", fuse: "Safety fuse: 1 auto fix → stop on recurrence",
  memRing: "In-memory ring cache", noIndexSetting: "Daily report never writes an index file",
  redactLocked: "Redaction locked on", addReadonly: "Add read-only folder",
  probes: "Click an icon to run an in-memory drill", probeConflict: "Sync conflict", probeRecur: "Recur stop", probeStall: "90s stall", probeOffline: "Offline", probeHeal: "Heal wave", probeCollide: "Write collision", probeRedact: "Redaction check", probeReset: "Reset",
  zeroWrite: "0 disk writes", phase3Removed: "Phase 3 hardware radar removed",
  corePill: "🕳 Center black hole · 🔒 L3 lock · Redaction on · Click to open War-Room",
});

const ja = (): V24Strings => ({
  dimLinks: "リンク", dimContent: "内容", dimRelation: "関連", dimFresh: "鮮度", dimConsistent: "一貫性", dimSafe: "安全", recentTouch: "最近触れた", snoozed: "このノードの通知を1時間ミュートしました", dragSnooze: "離すと1時間ミュート", recycled: "この1時間の回収", offline: "オフライン", l1Auto: "L1 自動修復", idlePatrolCtl: "待機パトロール", assignLocal: "割り当て先",
  l3Orbit: "🔒 L3 外周の読み取り専用保護軌道（ブラックホールに吸い込まれない）",
  legendActive: "稼働中", legendHealed: "修復/合格", legendStalled: "90秒停滞", legendConflict: "競合", legendRecur: "再発", legendL3: "L3ロック", legendCore: "中心ブラックホール",
  roleAvatar: "アバター", roleNode: "ノード", roleEye: "アイボール", roleCore: "中心ブラックホール",
  warTitle: "作戦室", warOpen: "作戦室を開く", warClose: "閉じる",
  tabQueue: "キュー", tabTrail: "軌跡", tabUndo: "元に戻す", tabDaily: "日報",
  kpiHealth: "保管庫の健全度", kpiPending: "保留の内訳", kpiHeal: "アイボール修復の成果",
  l1: "L1 無損失の一括修正", l2: "L2 確認が必要", l3: "L3 組み込みの恒久読み取り専用",
  l1Short: "L1 自動", l2Short: "L2 確認", l3Short: "L3 ロック",
  readOnly: "読み取り専用ロック", conflict: "競合", recur: "再発のため停止", empty: "なし",
  trailTitle: "1時間のメモリ内アクティビティ軌跡", trailRead: "読取", trailWrite: "書込", trailError: "エラー",
  undoTitle: "修復履歴とワンクリック取り消し", undoBtn: "元に戻す",
  dailyTitle: "本日のエンジニアリング日報", dailyCopy: "コピー", dailySave: "生成", noIndex: "インデックスファイルは書き込まない", redacted: "マスキング強制",
  exportDiag: "診断をエクスポート（マスク済み）",
  l3Uuid: "プロジェクトフォルダーは読み取り専用", l3Mc04: "ロックされたファイルは読み取り専用",
  setTitle: "グラフィカル設定", presetQuiet: "静音ウォッチ · 既定", presetHolo: "ホロコマンド",
  carrierMain: "メインキャンバス", carrierDrawer: "軽量ドロワー", carrierPopout: "ポップアウト",
  secA: "メイングラフステージ", secB: "エージェントの稼働と連携", secC: "アイボール点検と修復", secD: "タイムライン、日報、ブラックホール回収", secE: "安全境界とメモリ内 QA プローブ",
  fps: "リアルタイム FPS", lod: "大規模保管庫の LOD しきい値", lodNodes: "ノード", healthyPlain: "健全ノードは装飾なし",
  sources: "3 つのソースグループ", srcAi: "AI チーム", srcLocal: "ローカルツール", srcExternal: "外部接続", stall: "停滞しきい値", conflictRadar: "外部同期競合レーダー",
  autoHeal: "自動修復マスタースイッチ", fuse: "安全ヒューズ：自動 1 回 → 再発で停止",
  memRing: "メモリ内リングキャッシュ", noIndexSetting: "日報はインデックスファイルを書き込まない",
  redactLocked: "マスキングはロック済み", addReadonly: "読み取り専用フォルダーを追加",
  probes: "アイコンをクリックするとメモリ内ドリルを実行", probeConflict: "同期競合", probeRecur: "再発停止", probeStall: "90秒停滞", probeOffline: "オフライン", probeHeal: "修復ウェーブ", probeCollide: "書き込み衝突", probeRedact: "マスク検査", probeReset: "リセット",
  zeroWrite: "ディスク書き込み 0", phase3Removed: "Phase 3 ハードウェアレーダーは削除済み",
  corePill: "🕳 中心ブラックホール · 🔒 L3ロック · マスキング有効 · クリックで作戦室を開く",
});

const ko = (): V24Strings => ({
  dimLinks: "링크", dimContent: "내용", dimRelation: "연관", dimFresh: "최신성", dimConsistent: "일관성", dimSafe: "안전", recentTouch: "최근 작업자", snoozed: "이 노드 알림을 1시간 동안 껐습니다", dragSnooze: "놓으면 1시간 동안 알림 끄기", recycled: "이번 시간 회수", offline: "오프라인", l1Auto: "L1 자동 복구", idlePatrolCtl: "대기 순찰", assignLocal: "배정 대상",
  l3Orbit: "🔒 L3 외곽 읽기 전용 보호 궤도(블랙홀로 빨려 들지 않음)",
  legendActive: "활성", legendHealed: "치유/통과", legendStalled: "90초 멈춤", legendConflict: "충돌", legendRecur: "재발", legendL3: "L3 잠금", legendCore: "중심 블랙홀",
  roleAvatar: "아바타", roleNode: "노드", roleEye: "아이볼", roleCore: "중심 블랙홀",
  warTitle: "작전실", warOpen: "작전실 열기", warClose: "닫기",
  tabQueue: "대기열", tabTrail: "궤적", tabUndo: "되돌리기", tabDaily: "일일 보고",
  kpiHealth: "볼트 건강도", kpiPending: "대기 항목 분포", kpiHeal: "아이볼 치유 성과",
  l1: "L1 무손실 일괄 수정", l2: "L2 확인 필요", l3: "L3 내장 영구 읽기 전용",
  l1Short: "L1 자동", l2Short: "L2 확인", l3Short: "L3 잠금",
  readOnly: "읽기 전용 잠금", conflict: "충돌", recur: "재발로 중지", empty: "없음",
  trailTitle: "1시간 메모리 활동 궤적", trailRead: "읽기", trailWrite: "쓰기", trailError: "오류",
  undoTitle: "치유 기록 및 원클릭 되돌리기", undoBtn: "되돌리기",
  dailyTitle: "오늘의 엔지니어링 보고", dailyCopy: "복사", dailySave: "생성", noIndex: "인덱스 파일을 쓰지 않음", redacted: "마스킹 강제",
  exportDiag: "진단 내보내기(마스킹됨)",
  l3Uuid: "프로젝트 폴더 읽기 전용", l3Mc04: "잠긴 파일 읽기 전용",
  setTitle: "그래픽 설정", presetQuiet: "조용한 감시 · 기본", presetHolo: "홀로 지휘",
  carrierMain: "메인 캔버스", carrierDrawer: "가벼운 서랍", carrierPopout: "팝아웃",
  secA: "메인 그래프 무대", secB: "에이전트 실시간 상태와 협업", secC: "아이볼 점검과 치유", secD: "타임라인, 일일 보고, 블랙홀 정리", secE: "안전 경계와 메모리 내 QA 프로브",
  fps: "실시간 프레임", lod: "대형 볼트 LOD 임계값", lodNodes: "노드", healthyPlain: "건강한 노드는 장식 없음",
  sources: "3개 소스 그룹", srcAi: "AI 팀", srcLocal: "로컬 도구", srcExternal: "외부 연결", stall: "멈춤 임계값", conflictRadar: "외부 동기화 충돌 레이더",
  autoHeal: "자동 치유 마스터 스위치", fuse: "안전 퓨즈: 자동 1회 → 재발 시 중지",
  memRing: "메모리 링 캐시", noIndexSetting: "일일 보고는 인덱스 파일을 쓰지 않음",
  redactLocked: "마스킹 잠김", addReadonly: "읽기 전용 폴더 추가",
  probes: "아이콘을 클릭하면 메모리 내 훈련 실행", probeConflict: "동기화 충돌", probeRecur: "재발 중지", probeStall: "90초 멈춤", probeOffline: "오프라인", probeHeal: "치유 파동", probeCollide: "쓰기 충돌", probeRedact: "마스킹 검사", probeReset: "초기화",
  zeroWrite: "디스크 쓰기 0", phase3Removed: "Phase 3 하드웨어 레이더 제거됨",
  corePill: "🕳 중심 블랙홀 · 🔒 L3 잠금 · 비식별화 적용 · 클릭하면 작전실 열기",
});

const de = (): V24Strings => ({
  dimLinks: "Links", dimContent: "Inhalt", dimRelation: "Bezug", dimFresh: "Aktualität", dimConsistent: "Konsistenz", dimSafe: "Sicherheit", recentTouch: "Zuletzt bearbeitet von", snoozed: "Hinweise für diesen Knoten 1 Stunde stumm", dragSnooze: "Loslassen, um 1 Stunde stummzuschalten", recycled: "Diese Stunde recycelt", offline: "Offline", l1Auto: "L1-Autoreparatur", idlePatrolCtl: "Leerlauf-Patrouille", assignLocal: "Zugewiesen an",
  l3Orbit: "🔒 Äußere L3-Schutzbahn, nur Lesen (nichts wird ins Schwarze Loch gezogen)",
  legendActive: "Aktiv", legendHealed: "Geheilt / bestanden", legendStalled: "90 s Stillstand", legendConflict: "Konflikt", legendRecur: "Wiederholt", legendL3: "L3-Sperre", legendCore: "Zentrales Schwarzes Loch",
  roleAvatar: "Avatar", roleNode: "Knoten", roleEye: "Auge", roleCore: "Zentrales Schwarzes Loch",
  warTitle: "Lagezentrum", warOpen: "Lagezentrum öffnen", warClose: "Schließen",
  tabQueue: "Warteschlange", tabTrail: "Verlauf", tabUndo: "Rückgängig", tabDaily: "Tagesbericht",
  kpiHealth: "Vault-Gesundheit", kpiPending: "Offene Punkte", kpiHeal: "Heilerfolge des Auges",
  l1: "L1 verlustfreie Sammelkorrektur", l2: "L2 Bestätigung nötig", l3: "L3 fest eingebaut, dauerhaft nur Lesen",
  l1Short: "L1 auto", l2Short: "L2 prüfen", l3Short: "L3-Sperre",
  readOnly: "Schreibschutz", conflict: "Konflikt", recur: "Wiederholt, gestoppt", empty: "Keine",
  trailTitle: "Aktivitätsverlauf der letzten Stunde im Speicher", trailRead: "Lesen", trailWrite: "Schreiben", trailError: "Fehler",
  undoTitle: "Heilungsprotokoll und Ein-Klick-Rücknahme", undoBtn: "Rückgängig",
  dailyTitle: "Heutiger Engineering-Bericht", dailyCopy: "Kopieren", dailySave: "Erzeugen", noIndex: "Keine Indexdatei geschrieben", redacted: "Schwärzung erzwungen",
  exportDiag: "Diagnose exportieren (geschwärzt)",
  l3Uuid: "Projektordner schreibgeschützt", l3Mc04: "Gesperrte Dateien schreibgeschützt",
  setTitle: "Grafische Einstellungen", presetQuiet: "Stille Wache · Standard", presetHolo: "Holo-Kommando",
  carrierMain: "Hauptleinwand", carrierDrawer: "Leichte Schublade", carrierPopout: "Popout",
  secA: "Hauptgraph-Bühne", secB: "Agent-Livestatus und Zusammenarbeit", secC: "Augen-Prüfung und Heilung", secD: "Zeitachse, Tagesbericht und Schwarzes-Loch-Bereinigung", secE: "Sicherheitsgrenze und QA-Sonden im Speicher",
  fps: "Live-Bildrate", lod: "LOD-Schwelle für große Vaults", lodNodes: "Knoten", healthyPlain: "Gesunde Knoten ohne Deko",
  sources: "3 Quellgruppen", srcAi: "KI-Team", srcLocal: "Lokale Tools", srcExternal: "Extern", stall: "Stillstandsschwelle", conflictRadar: "Radar für externe Sync-Konflikte",
  autoHeal: "Hauptschalter Auto-Heilung", fuse: "Sicherung: 1 Auto-Korrektur → Stopp bei Wiederholung",
  memRing: "Ringpuffer im Speicher", noIndexSetting: "Tagesbericht schreibt nie eine Indexdatei",
  redactLocked: "Schwärzung fest aktiv", addReadonly: "Schreibgeschützten Ordner hinzufügen",
  probes: "Symbol anklicken startet eine Übung im Speicher", probeConflict: "Sync-Konflikt", probeRecur: "Wiederholungsstopp", probeStall: "90 s Stillstand", probeOffline: "Offline", probeHeal: "Heilungswelle", probeCollide: "Schreibkollision", probeRedact: "Schwärzungscheck", probeReset: "Zurücksetzen",
  zeroWrite: "0 Schreibvorgänge", phase3Removed: "Phase-3-Hardware-Radar entfernt",
  corePill: "🕳 Zentrales Schwarzes Loch · 🔒 L3-Sperre · Schwärzung aktiv · Klicken öffnet den Lage-Raum",
});

const fr = (): V24Strings => ({
  dimLinks: "Liens", dimContent: "Contenu", dimRelation: "Relations", dimFresh: "Fraîcheur", dimConsistent: "Cohérence", dimSafe: "Sécurité", recentTouch: "Touché récemment par", snoozed: "Alertes de ce nœud coupées pendant 1 heure", dragSnooze: "Relâchez pour couper pendant 1 heure", recycled: "Recyclés cette heure", offline: "Hors ligne", l1Auto: "Réparation auto L1", idlePatrolCtl: "Patrouille au repos", assignLocal: "Assigné à",
  l3Orbit: "🔒 Orbite externe L3 en lecture seule (rien n'est aspiré par le trou noir)",
  legendActive: "Actif", legendHealed: "Guéri / réussi", legendStalled: "Bloqué 90 s", legendConflict: "Conflit", legendRecur: "Récidive", legendL3: "Verrou L3", legendCore: "Trou noir central",
  roleAvatar: "Avatar", roleNode: "Nœud", roleEye: "Œil", roleCore: "Trou noir central",
  warTitle: "Salle d'opérations", warOpen: "Ouvrir la salle d'opérations", warClose: "Fermer",
  tabQueue: "File", tabTrail: "Trace", tabUndo: "Annuler", tabDaily: "Rapport",
  kpiHealth: "Santé du coffre", kpiPending: "Répartition en attente", kpiHeal: "Résultats de guérison de l'œil",
  l1: "L1 correction groupée sans perte", l2: "L2 confirmation requise", l3: "L3 lecture seule permanente intégrée",
  l1Short: "L1 auto", l2Short: "L2 confirmer", l3Short: "Verrou L3",
  readOnly: "Verrou lecture seule", conflict: "Conflit", recur: "Récidive, arrêté", empty: "Aucun",
  trailTitle: "Trace d'activité en mémoire sur 1 heure", trailRead: "Lecture", trailWrite: "Écriture", trailError: "Erreur",
  undoTitle: "Journal de guérison et annulation en un clic", undoBtn: "Annuler",
  dailyTitle: "Rapport d'ingénierie du jour", dailyCopy: "Copier", dailySave: "Générer", noIndex: "Aucun fichier d'index écrit", redacted: "Masquage imposé",
  exportDiag: "Exporter le diagnostic (masqué)",
  l3Uuid: "Dossiers de projet en lecture seule", l3Mc04: "Fichiers verrouillés en lecture seule",
  setTitle: "Réglages graphiques", presetQuiet: "Veille silencieuse · défaut", presetHolo: "Commande holo",
  carrierMain: "Toile principale", carrierDrawer: "Tiroir léger", carrierPopout: "Fenêtre détachée",
  secA: "Scène du graphe principal", secB: "État en direct et collaboration des agents", secC: "Contrôle et guérison par l'œil", secD: "Chronologie, rapport et nettoyage du trou noir", secE: "Limite de sécurité et sondes QA en mémoire",
  fps: "Images par seconde", lod: "Seuil LOD des grands coffres", lodNodes: "nœuds", healthyPlain: "Nœuds sains sans décor",
  sources: "3 groupes de sources", srcAi: "Équipe IA", srcLocal: "Outils locaux", srcExternal: "Externe", stall: "Seuil de blocage", conflictRadar: "Radar de conflits de synchro externes",
  autoHeal: "Interrupteur principal d'auto-guérison", fuse: "Fusible : 1 correction auto → arrêt en cas de récidive",
  memRing: "Cache circulaire en mémoire", noIndexSetting: "Le rapport n'écrit jamais de fichier d'index",
  redactLocked: "Masquage verrouillé", addReadonly: "Ajouter un dossier en lecture seule",
  probes: "Cliquer une icône lance un exercice en mémoire", probeConflict: "Conflit de synchro", probeRecur: "Arrêt récidive", probeStall: "Blocage 90 s", probeOffline: "Hors ligne", probeHeal: "Vague de guérison", probeCollide: "Collision d'écriture", probeRedact: "Contrôle masquage", probeReset: "Réinitialiser",
  zeroWrite: "0 écriture disque", phase3Removed: "Radar matériel Phase 3 retiré",
  corePill: "🕳 Trou noir central · 🔒 Verrou L3 · Masquage actif · Cliquer pour ouvrir la salle de crise",
});

const es = (): V24Strings => ({
  dimLinks: "Enlaces", dimContent: "Contenido", dimRelation: "Relación", dimFresh: "Actualidad", dimConsistent: "Coherencia", dimSafe: "Seguridad", recentTouch: "Tocado recientemente por", snoozed: "Alertas de este nodo silenciadas 1 hora", dragSnooze: "Suelta para silenciar 1 hora", recycled: "Reciclados esta hora", offline: "Desconectado", l1Auto: "Reparación auto L1", idlePatrolCtl: "Patrulla en reposo", assignLocal: "Asignado a",
  l3Orbit: "🔒 Órbita exterior L3 de solo lectura (nada es absorbido por el agujero negro)",
  legendActive: "Activo", legendHealed: "Curado / aprobado", legendStalled: "Detenido 90 s", legendConflict: "Conflicto", legendRecur: "Reincidente", legendL3: "Bloqueo L3", legendCore: "Agujero negro central",
  roleAvatar: "Avatar", roleNode: "Nodo", roleEye: "Ojo", roleCore: "Agujero negro central",
  warTitle: "Sala de operaciones", warOpen: "Abrir sala de operaciones", warClose: "Cerrar",
  tabQueue: "Cola", tabTrail: "Traza", tabUndo: "Deshacer", tabDaily: "Informe",
  kpiHealth: "Salud de la bóveda", kpiPending: "Distribución pendiente", kpiHeal: "Resultados de curación del ojo",
  l1: "L1 corrección por lotes sin pérdida", l2: "L2 requiere confirmación", l3: "L3 solo lectura permanente integrada",
  l1Short: "L1 auto", l2Short: "L2 confirmar", l3Short: "Bloqueo L3",
  readOnly: "Bloqueo de solo lectura", conflict: "Conflicto", recur: "Reincidente, detenido", empty: "Ninguno",
  trailTitle: "Traza de actividad en memoria de 1 hora", trailRead: "Lectura", trailWrite: "Escritura", trailError: "Error",
  undoTitle: "Registro de curación y deshacer con un clic", undoBtn: "Deshacer",
  dailyTitle: "Informe de ingeniería de hoy", dailyCopy: "Copiar", dailySave: "Generar", noIndex: "No se escribe archivo de índice", redacted: "Redacción obligatoria",
  exportDiag: "Exportar diagnóstico (redactado)",
  l3Uuid: "Carpetas de proyecto de solo lectura", l3Mc04: "Archivos bloqueados de solo lectura",
  setTitle: "Ajustes gráficos", presetQuiet: "Vigilia silenciosa · predeterminado", presetHolo: "Mando holo",
  carrierMain: "Lienzo principal", carrierDrawer: "Cajón ligero", carrierPopout: "Ventana emergente",
  secA: "Escenario del grafo principal", secB: "Estado en vivo y colaboración de agentes", secC: "Revisión y curación del ojo", secD: "Línea de tiempo, informe y limpieza del agujero negro", secE: "Límite de seguridad y sondas QA en memoria",
  fps: "Fotogramas en vivo", lod: "Umbral LOD de bóvedas grandes", lodNodes: "nodos", healthyPlain: "Nodos sanos sin decoración",
  sources: "3 grupos de fuentes", srcAi: "Equipo IA", srcLocal: "Herramientas locales", srcExternal: "Externo", stall: "Umbral de detención", conflictRadar: "Radar de conflictos de sincronización externos",
  autoHeal: "Interruptor maestro de autocuración", fuse: "Fusible: 1 corrección auto → parar si reincide",
  memRing: "Caché circular en memoria", noIndexSetting: "El informe nunca escribe un archivo de índice",
  redactLocked: "Redacción bloqueada", addReadonly: "Añadir carpeta de solo lectura",
  probes: "Pulsa un icono para un simulacro en memoria", probeConflict: "Conflicto de sincronización", probeRecur: "Parada por reincidencia", probeStall: "Detenido 90 s", probeOffline: "Sin conexión", probeHeal: "Onda de curación", probeCollide: "Colisión de escritura", probeRedact: "Control de redacción", probeReset: "Restablecer",
  zeroWrite: "0 escrituras en disco", phase3Removed: "Radar de hardware Phase 3 eliminado",
  corePill: "🕳 Agujero negro central · 🔒 Bloqueo L3 · Redacción activa · Clic para abrir la sala de control",
});

const pt = (): V24Strings => ({
  dimLinks: "Links", dimContent: "Conteúdo", dimRelation: "Relação", dimFresh: "Atualidade", dimConsistent: "Consistência", dimSafe: "Segurança", recentTouch: "Tocado recentemente por", snoozed: "Alertas deste nó silenciados por 1 hora", dragSnooze: "Solte para silenciar por 1 hora", recycled: "Reciclados nesta hora", offline: "Offline", l1Auto: "Reparo auto L1", idlePatrolCtl: "Patrulha ociosa", assignLocal: "Atribuído a",
  l3Orbit: "🔒 Órbita externa L3 somente leitura (nada é sugado pelo buraco negro)",
  legendActive: "Ativo", legendHealed: "Curado / aprovado", legendStalled: "Parado 90 s", legendConflict: "Conflito", legendRecur: "Reincidente", legendL3: "Trava L3", legendCore: "Buraco negro central",
  roleAvatar: "Avatar", roleNode: "Nó", roleEye: "Olho", roleCore: "Buraco negro central",
  warTitle: "Sala de operações", warOpen: "Abrir sala de operações", warClose: "Fechar",
  tabQueue: "Fila", tabTrail: "Trilha", tabUndo: "Desfazer", tabDaily: "Relatório",
  kpiHealth: "Saúde do cofre", kpiPending: "Distribuição pendente", kpiHeal: "Resultados de cura do olho",
  l1: "L1 correção em lote sem perda", l2: "L2 requer confirmação", l3: "L3 somente leitura permanente integrada",
  l1Short: "L1 auto", l2Short: "L2 confirmar", l3Short: "Trava L3",
  readOnly: "Trava somente leitura", conflict: "Conflito", recur: "Reincidente, parado", empty: "Nenhum",
  trailTitle: "Trilha de atividade em memória de 1 hora", trailRead: "Leitura", trailWrite: "Escrita", trailError: "Erro",
  undoTitle: "Registro de cura e desfazer com um clique", undoBtn: "Desfazer",
  dailyTitle: "Relatório de engenharia de hoje", dailyCopy: "Copiar", dailySave: "Gerar", noIndex: "Nenhum arquivo de índice gravado", redacted: "Redação obrigatória",
  exportDiag: "Exportar diagnóstico (redigido)",
  l3Uuid: "Pastas de projeto somente leitura", l3Mc04: "Arquivos travados somente leitura",
  setTitle: "Configurações gráficas", presetQuiet: "Vigília silenciosa · padrão", presetHolo: "Comando holo",
  carrierMain: "Tela principal", carrierDrawer: "Gaveta leve", carrierPopout: "Janela destacada",
  secA: "Palco do grafo principal", secB: "Estado ao vivo e colaboração dos agentes", secC: "Verificação e cura do olho", secD: "Linha do tempo, relatório e limpeza do buraco negro", secE: "Limite de segurança e sondas QA em memória",
  fps: "Quadros ao vivo", lod: "Limite LOD de cofres grandes", lodNodes: "nós", healthyPlain: "Nós saudáveis sem decoração",
  sources: "3 grupos de fontes", srcAi: "Equipe IA", srcLocal: "Ferramentas locais", srcExternal: "Externo", stall: "Limite de parada", conflictRadar: "Radar de conflitos de sincronização externos",
  autoHeal: "Chave mestra de autocura", fuse: "Fusível: 1 correção auto → parar se reincidir",
  memRing: "Cache circular em memória", noIndexSetting: "O relatório nunca grava arquivo de índice",
  redactLocked: "Redação travada", addReadonly: "Adicionar pasta somente leitura",
  probes: "Clique num ícone para um exercício em memória", probeConflict: "Conflito de sincronização", probeRecur: "Parada por reincidência", probeStall: "Parado 90 s", probeOffline: "Offline", probeHeal: "Onda de cura", probeCollide: "Colisão de escrita", probeRedact: "Checagem de redação", probeReset: "Redefinir",
  zeroWrite: "0 gravações em disco", phase3Removed: "Radar de hardware Phase 3 removido",
  corePill: "🕳 Buraco negro central · 🔒 Trava L3 · Redação ativa · Clique para abrir a sala de controle",
});

export const V24_STRINGS = languageTable<V24Strings>({ zh, en, ja, ko, de, fr, es, pt });

export function getV24Strings(pref?: string): V24Strings {
  return V24_STRINGS[resolveV24Lang(pref)];
}

/** Resolve "auto" against the Obsidian UI language, defaulting to Simplified Chinese. */
export function resolveV24Lang(pref: string | undefined, obsLocale?: string): LangCode {
  return chooseLanguage(pref,obsLocale||"",true);
}
