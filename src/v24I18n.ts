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
  idlePatrolCtl: string;
}

const zh = (): V24Strings => ({
  l3Orbit: "受保护",
  legendActive: "活跃",
  legendHealed: "治愈/通过",
  legendStalled: "等待更新",
  legendConflict: "冲突",
  legendRecur: "复发",
  legendL3: "受保护",
  legendCore: "中心黑洞",
  dimLinks: "链接",
  dimContent: "内容",
  dimRelation: "关联",
  dimFresh: "时效",
  dimConsistent: "一致",
  dimSafe: "安全",
  recentTouch: "最近碰过",
  snoozed: "已静音该节点提醒 1 小时",
  dragSnooze: "松开以静音 1 小时",
  recycled: "本小时回收",
  offline: "离线",
  idlePatrolCtl: "待机巡检",
});
const en = (): V24Strings => ({
  l3Orbit: "Protected",
  legendActive: "Active",
  legendHealed: "Healed / passed",
  legendStalled: "Stalled",
  legendConflict: "Conflict",
  legendRecur: "Recurring",
  legendL3: "Protected",
  legendCore: "Center black hole",
  dimLinks: "Links",
  dimContent: "Content",
  dimRelation: "Relations",
  dimFresh: "Freshness",
  dimConsistent: "Consistency",
  dimSafe: "Safety",
  recentTouch: "Recently touched by",
  snoozed: "Alerts for this node muted for 1 hour",
  dragSnooze: "Release to mute for 1 hour",
  recycled: "Recycled this hour",
  offline: "Offline",
  idlePatrolCtl: "Idle patrol",
});
const ja = (): V24Strings => ({
  l3Orbit: "保護対象",
  legendActive: "稼働中",
  legendHealed: "修復/合格",
  legendStalled: "更新待ち",
  legendConflict: "競合",
  legendRecur: "再発",
  legendL3: "保護対象",
  legendCore: "中心ブラックホール",
  dimLinks: "リンク",
  dimContent: "内容",
  dimRelation: "関連",
  dimFresh: "鮮度",
  dimConsistent: "一貫性",
  dimSafe: "安全",
  recentTouch: "最近触れた",
  snoozed: "このノードの通知を1時間ミュートしました",
  dragSnooze: "離すと1時間ミュート",
  recycled: "この1時間の回収",
  offline: "オフライン",
  idlePatrolCtl: "待機パトロール",
});
const ko = (): V24Strings => ({
  l3Orbit: "보호됨",
  legendActive: "활성",
  legendHealed: "치유/통과",
  legendStalled: "업데이트 대기",
  legendConflict: "충돌",
  legendRecur: "재발",
  legendL3: "보호됨",
  legendCore: "중심 블랙홀",
  dimLinks: "링크",
  dimContent: "내용",
  dimRelation: "연관",
  dimFresh: "최신성",
  dimConsistent: "일관성",
  dimSafe: "안전",
  recentTouch: "최근 작업자",
  snoozed: "이 노드 알림을 1시간 동안 껐습니다",
  dragSnooze: "놓으면 1시간 동안 알림 끄기",
  recycled: "이번 시간 회수",
  offline: "오프라인",
  idlePatrolCtl: "대기 순찰",
});
const de = (): V24Strings => ({
  l3Orbit: "Geschützt",
  legendActive: "Aktiv",
  legendHealed: "Geheilt / bestanden",
  legendStalled: "Verzögert",
  legendConflict: "Konflikt",
  legendRecur: "Wiederholt",
  legendL3: "Geschützt",
  legendCore: "Zentrales Schwarzes Loch",
  dimLinks: "Links",
  dimContent: "Inhalt",
  dimRelation: "Bezug",
  dimFresh: "Aktualität",
  dimConsistent: "Konsistenz",
  dimSafe: "Sicherheit",
  recentTouch: "Zuletzt bearbeitet von",
  snoozed: "Hinweise für diesen Knoten 1 Stunde stumm",
  dragSnooze: "Loslassen, um 1 Stunde stummzuschalten",
  recycled: "Diese Stunde recycelt",
  offline: "Offline",
  idlePatrolCtl: "Leerlauf-Patrouille",
});
const fr = (): V24Strings => ({
  l3Orbit: "Protégé",
  legendActive: "Actif",
  legendHealed: "Guéri / réussi",
  legendStalled: "En attente",
  legendConflict: "Conflit",
  legendRecur: "Récidive",
  legendL3: "Protégé",
  legendCore: "Trou noir central",
  dimLinks: "Liens",
  dimContent: "Contenu",
  dimRelation: "Relations",
  dimFresh: "Fraîcheur",
  dimConsistent: "Cohérence",
  dimSafe: "Sécurité",
  recentTouch: "Touché récemment par",
  snoozed: "Alertes de ce nœud coupées pendant 1 heure",
  dragSnooze: "Relâchez pour couper pendant 1 heure",
  recycled: "Recyclés cette heure",
  offline: "Hors ligne",
  idlePatrolCtl: "Patrouille au repos",
});
const es = (): V24Strings => ({
  l3Orbit: "Protegido",
  legendActive: "Activo",
  legendHealed: "Curado / aprobado",
  legendStalled: "Sin actualizar",
  legendConflict: "Conflicto",
  legendRecur: "Reincidente",
  legendL3: "Protegido",
  legendCore: "Agujero negro central",
  dimLinks: "Enlaces",
  dimContent: "Contenido",
  dimRelation: "Relación",
  dimFresh: "Actualidad",
  dimConsistent: "Coherencia",
  dimSafe: "Seguridad",
  recentTouch: "Tocado recientemente por",
  snoozed: "Alertas de este nodo silenciadas 1 hora",
  dragSnooze: "Suelta para silenciar 1 hora",
  recycled: "Reciclados esta hora",
  offline: "Desconectado",
  idlePatrolCtl: "Patrulla en reposo",
});
const pt = (): V24Strings => ({
  l3Orbit: "Protegido",
  legendActive: "Ativo",
  legendHealed: "Curado / aprovado",
  legendStalled: "Sem atualização",
  legendConflict: "Conflito",
  legendRecur: "Reincidente",
  legendL3: "Protegido",
  legendCore: "Buraco negro central",
  dimLinks: "Links",
  dimContent: "Conteúdo",
  dimRelation: "Relação",
  dimFresh: "Atualidade",
  dimConsistent: "Consistência",
  dimSafe: "Segurança",
  recentTouch: "Tocado recentemente por",
  snoozed: "Alertas deste nó silenciados por 1 hora",
  dragSnooze: "Solte para silenciar por 1 hora",
  recycled: "Reciclados nesta hora",
  offline: "Offline",
  idlePatrolCtl: "Patrulha ociosa",
});

export const V24_STRINGS = languageTable<V24Strings>({ zh, en, ja, ko, de, fr, es, pt });

export function getV24Strings(pref?: string): V24Strings {
  return V24_STRINGS[resolveV24Lang(pref)];
}

/** Resolve "auto" against the Obsidian UI language, defaulting to Simplified Chinese. */
export function resolveV24Lang(pref: string | undefined, obsLocale?: string): LangCode {
  return chooseLanguage(pref,obsLocale||"",true);
}
