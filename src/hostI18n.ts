import { resolveLang, type LangCode } from "./i18n";
import type { HostRole, HostStatus } from "./hostModel";

const columns: Record<LangCode, number> = {zh:0, en:1, ja:2, ko:3, de:4, fr:5, es:6, pt:7};

export const hostLabels = {
  hosts: ["宿主","Hosts","ホスト","호스트","Hosts","Hôtes","Anfitriones","Anfitriões"],
  help: ["只读识别本机 AI。可为每个应用指定目录，清空后点击应用恢复自动识别。","Detect local AI apps without modifying them. Set a folder for each app or clear it and select Apply to resume automatic detection.","ローカルの AI を読み取り専用で検出します。アプリごとにフォルダーを指定できます。空欄にして適用すると自動検出に戻ります。","로컬 AI 앱을 읽기 전용으로 감지합니다. 앱마다 폴더를 지정할 수 있습니다. 입력란을 비우고 적용하면 자동 감지로 돌아갑니다.","Lokale KI-Apps werden ohne Änderungen erkannt. Lege pro App einen Ordner fest oder leere das Feld und wähle „Übernehmen“, um die automatische Erkennung wiederherzustellen.","Les IA locales sont détectées en lecture seule. Définissez un dossier par application ou videz le champ et cliquez sur Appliquer pour rétablir la détection automatique.","Detecta las aplicaciones de IA locales en modo de solo lectura. Indica una carpeta por aplicación o borra la ruta y pulsa Aplicar para volver a la detección automática.","Detecta os aplicativos locais de IA em modo somente leitura. Indique uma pasta por aplicativo ou limpe o campo e clique em Aplicar para voltar à detecção automática."],
  brain: ["对话与规划","Chat and planning","対話と計画","대화 및 계획","Chat und Planung","Discussion et planification","Conversación y planificación","Conversa e planejamento"],
  hand: ["编程会话","Coding sessions","コーディングセッション","코딩 세션","Programmiersitzungen","Sessions de programmation","Sesiones de programación","Sessões de programação"],
  directory: ["目录","Folder","フォルダー","폴더","Ordner","Dossier","Carpeta","Pasta"],
  automatic: ["自动识别","Automatic detection","自動検出","자동 감지","Automatische Erkennung","Détection automatique","Detección automática","Detecção automática"],
  searching: ["正在查找","Searching","検索中","검색 중","Suche läuft","Recherche en cours","Buscando","Procurando"],
  connected: ["已连接","Connected","接続済み","연결됨","Verbunden","Connecté","Conectado","Conectado"],
  offline: ["已识别，离线","Detected, offline","検出済み、オフライン","감지됨, 오프라인","Erkannt, offline","Détecté, hors ligne","Detectado, sin conexión","Detectado, offline"],
  missing: ["没认出","Not detected","未検出","감지되지 않음","Nicht erkannt","Non détecté","No detectado","Não detectado"],
  disabled: ["已关闭","Disabled","無効","꺼짐","Deaktiviert","Désactivé","Desactivado","Desativado"],
  working: ["正在运行","Running","実行中","실행 중","Aktiv","En cours","En ejecución","Em execução"],
  roster: ["当前 Bot","Current bots","現在のボット","현재 봇","Aktuelle Bots","Bots actuels","Bots actuales","Bots atuais"],
  rosterUnavailable: ["暂时无法确认当前 Bot 名单","Current bot list unavailable","現在のボット一覧を確認できません","현재 봇 목록을 확인할 수 없습니다","Aktuelle Bot-Liste nicht verfügbar","Liste des bots indisponible","Lista de bots no disponible","Lista de bots indisponível"],
  saveError: ["无法保存宿主设置。","Could not save host settings.","ホスト設定を保存できませんでした。","호스트 설정을 저장하지 못했습니다.","Host-Einstellungen konnten nicht gespeichert werden.","Impossible d’enregistrer les paramètres de l’hôte.","No se pudieron guardar los ajustes del anfitrión.","Não foi possível salvar as configurações do anfitrião."],
} as const satisfies Record<HostRole | HostStatus | "hosts" | "help" | "directory" | "automatic" | "working" | "roster" | "rosterUnavailable" | "saveError", readonly [string,string,string,string,string,string,string,string]>;

export type HostKey = keyof typeof hostLabels;
export function hostText(language: string, key: HostKey): string {
  return hostLabels[key][columns[resolveLang(language)]];
}
