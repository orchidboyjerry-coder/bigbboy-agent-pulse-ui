import { resolveLang, type LangCode } from "./i18n";

export type InteractionKey =
  | "heatOn"
  | "heatEmpty"
  | "missingOn"
  | "missingEmpty"
  | "orphanOn"
  | "orphanEmpty"
  | "matrixHeat"
  | "matrixMissing"
  | "matrixOrphan"
  | "cellDay"
  | "cellLocate"
  | "rescanning"
  | "rescanDone"
  | "actionFailed"
  | "fixFailed"
  | "undoPartial"
  | "modeStatus";

type InteractionDict = Record<InteractionKey, string>;

const DICT: Record<LangCode, InteractionDict> = {
  zh: {
    undoPartial: "已撤销 {0} 篇，冲突跳过 {1} 篇，无法恢复 {2} 篇。保留待处理项 {3}",
    heatOn: "热力图已开启 · 近35天活跃 {0} 篇",
    heatEmpty: "近35天暂无活跃笔记",
    missingOn: "缺链模式 · 共 {0} 项",
    missingEmpty: "当前无缺链节点",
    orphanOn: "孤岛模式 · 共 {0} 篇",
    orphanEmpty: "当前无孤岛节点",
    matrixHeat: "近35天活跃分布",
    matrixMissing: "缺链节点列表",
    matrixOrphan: "孤岛笔记列表",
    cellDay: "{0} · 更新 {1} 篇",
    cellLocate: "定位 {0}",
    rescanning: "扫描中…",
    rescanDone: "刚刚已复检 · 全库 {0} 篇 · {1} 项需确认 · {2}",
    actionFailed: "操作没有完成：{0}",
    fixFailed: "这项修复没能执行，可能已改过或受保护",
    modeStatus: "当前视图：{0}",
  },
  en: {
    undoPartial: "Restored {0} · Conflicts skipped {1} · Unavailable {2} · Retained for review {3}",
    heatOn: "Heatmap on · {0} active in 35 days",
    heatEmpty: "No active notes in the last 35 days",
    missingOn: "Missing-link mode · {0} items",
    missingEmpty: "No missing-link nodes right now",
    orphanOn: "Orphan mode · {0} notes",
    orphanEmpty: "No orphan nodes right now",
    matrixHeat: "35-day activity",
    matrixMissing: "Missing-link nodes",
    matrixOrphan: "Orphan notes",
    cellDay: "{0} · {1} notes updated",
    cellLocate: "Locate {0}",
    rescanning: "Scanning…",
    rescanDone: "Just rescanned · {0} notes · {1} need review · {2}",
    actionFailed: "Action failed: {0}",
    fixFailed: "This fix could not be applied; it may be changed or protected",
    modeStatus: "Current view: {0}",
  },
  ja: {
    undoPartial: "復元 {0} 件・競合でスキップ {1} 件・復元不可 {2} 件・確認待ち {3}",
    heatOn: "ヒートマップON · 直近35日で{0}件が活動",
    heatEmpty: "直近35日に活動したノートはありません",
    missingOn: "欠落リンクモード · 計{0}件",
    missingEmpty: "現在、欠落リンクのノードはありません",
    orphanOn: "孤立ノートモード · 計{0}件",
    orphanEmpty: "現在、孤立ノードはありません",
    matrixHeat: "直近35日の活動分布",
    matrixMissing: "欠落リンクのノード一覧",
    matrixOrphan: "孤立ノート一覧",
    cellDay: "{0} · {1}件更新",
    cellLocate: "{0}へ移動",
    rescanning: "スキャン中…",
    rescanDone: "再チェック完了 · 全{0}件 · 要確認{1}件 · {2}",
    actionFailed: "操作を完了できませんでした：{0}",
    fixFailed: "この修正は適用できませんでした。変更済みか保護されています",
    modeStatus: "現在の表示：{0}",
  },
  ko: {
    undoPartial: "복원 {0}건 · 충돌로 건너뜀 {1}건 · 복원 불가 {2}건 · 검토 대기 {3}",
    heatOn: "히트맵 켜짐 · 최근 35일 활동 {0}개",
    heatEmpty: "최근 35일 동안 활동한 노트가 없습니다",
    missingOn: "누락 링크 모드 · 총 {0}건",
    missingEmpty: "현재 누락 링크 노드가 없습니다",
    orphanOn: "고립 노트 모드 · 총 {0}개",
    orphanEmpty: "현재 고립 노드가 없습니다",
    matrixHeat: "최근 35일 활동 분포",
    matrixMissing: "누락 링크 노드 목록",
    matrixOrphan: "고립 노트 목록",
    cellDay: "{0} · {1}개 업데이트",
    cellLocate: "{0} 위치 보기",
    rescanning: "스캔 중…",
    rescanDone: "방금 재검사함 · 전체 {0}개 · 확인 필요 {1}건 · {2}",
    actionFailed: "작업을 완료하지 못했습니다: {0}",
    fixFailed: "이 수정을 적용할 수 없습니다. 이미 변경되었거나 보호 중입니다",
    modeStatus: "현재 보기: {0}",
  },
  de: {
    undoPartial: "Wiederhergestellt {0} · Konflikte übersprungen {1} · Nicht verfügbar {2} · Zur Prüfung {3}",
    heatOn: "Heatmap an · {0} aktiv in 35 Tagen",
    heatEmpty: "Keine aktiven Notizen in den letzten 35 Tagen",
    missingOn: "Fehlende-Links-Modus · {0} Einträge",
    missingEmpty: "Derzeit keine Knoten mit fehlenden Links",
    orphanOn: "Waisenmodus · {0} Notizen",
    orphanEmpty: "Derzeit keine verwaisten Knoten",
    matrixHeat: "Aktivität der letzten 35 Tage",
    matrixMissing: "Knoten mit fehlenden Links",
    matrixOrphan: "Verwaiste Notizen",
    cellDay: "{0} · {1} Notizen aktualisiert",
    cellLocate: "{0} finden",
    rescanning: "Scanne…",
    rescanDone: "Gerade neu geprüft · {0} Notizen · {1} zu bestätigen · {2}",
    actionFailed: "Aktion fehlgeschlagen: {0}",
    fixFailed: "Diese Korrektur konnte nicht angewendet werden; evtl. geändert oder geschützt",
    modeStatus: "Aktuelle Ansicht: {0}",
  },
  fr: {
    undoPartial: "Restaurés {0} · Conflits ignorés {1} · Indisponibles {2} · À vérifier {3}",
    heatOn: "Carte thermique activée · {0} actives sur 35 jours",
    heatEmpty: "Aucune note active ces 35 derniers jours",
    missingOn: "Mode liens manquants · {0} éléments",
    missingEmpty: "Aucun nœud à lien manquant pour l’instant",
    orphanOn: "Mode orphelins · {0} notes",
    orphanEmpty: "Aucun nœud orphelin pour l’instant",
    matrixHeat: "Activité sur 35 jours",
    matrixMissing: "Nœuds à liens manquants",
    matrixOrphan: "Notes orphelines",
    cellDay: "{0} · {1} notes modifiées",
    cellLocate: "Localiser {0}",
    rescanning: "Analyse…",
    rescanDone: "Revérifié à l’instant · {0} notes · {1} à confirmer · {2}",
    actionFailed: "Action impossible : {0}",
    fixFailed: "Ce correctif n’a pas pu être appliqué ; il est peut-être modifié ou protégé",
    modeStatus: "Vue actuelle : {0}",
  },
  es: {
    undoPartial: "Restauradas {0} · Conflictos omitidos {1} · No disponibles {2} · Pendientes {3}",
    heatOn: "Mapa de calor activo · {0} activas en 35 días",
    heatEmpty: "Sin notas activas en los últimos 35 días",
    missingOn: "Modo enlaces faltantes · {0} elementos",
    missingEmpty: "No hay nodos con enlaces faltantes",
    orphanOn: "Modo huérfanos · {0} notas",
    orphanEmpty: "No hay nodos huérfanos ahora",
    matrixHeat: "Actividad de 35 días",
    matrixMissing: "Nodos con enlaces faltantes",
    matrixOrphan: "Notas huérfanas",
    cellDay: "{0} · {1} notas actualizadas",
    cellLocate: "Ubicar {0}",
    rescanning: "Escaneando…",
    rescanDone: "Revisado ahora · {0} notas · {1} por confirmar · {2}",
    actionFailed: "No se pudo completar la acción: {0}",
    fixFailed: "No se pudo aplicar esta corrección; quizá cambió o está protegida",
    modeStatus: "Vista actual: {0}",
  },
  pt: {
    undoPartial: "Restauradas {0} · Conflitos ignorados {1} · Indisponíveis {2} · Para revisão {3}",
    heatOn: "Mapa de calor ativo · {0} ativas em 35 dias",
    heatEmpty: "Nenhuma nota ativa nos últimos 35 dias",
    missingOn: "Modo links ausentes · {0} itens",
    missingEmpty: "Nenhum nó com link ausente agora",
    orphanOn: "Modo órfãos · {0} notas",
    orphanEmpty: "Nenhum nó órfão agora",
    matrixHeat: "Atividade de 35 dias",
    matrixMissing: "Nós com links ausentes",
    matrixOrphan: "Notas órfãs",
    cellDay: "{0} · {1} notas atualizadas",
    cellLocate: "Localizar {0}",
    rescanning: "Verificando…",
    rescanDone: "Reverificado agora · {0} notas · {1} a confirmar · {2}",
    actionFailed: "Não foi possível concluir a ação: {0}",
    fixFailed: "Não foi possível aplicar esta correção; talvez tenha mudado ou esteja protegida",
    modeStatus: "Visualização atual: {0}",
  },
};

export function getInteractionDict(pref?: string): InteractionDict {
  return DICT[resolveLang(pref)] || DICT.zh;
}

export function ix(pref: string | undefined, key: InteractionKey, ...args: Array<string | number>): string {
  const tpl = getInteractionDict(pref)[key] || "";
  return tpl.replace(/\{(\d)\}/g, (_m, i) => String(args[Number(i)] ?? ""));
}
