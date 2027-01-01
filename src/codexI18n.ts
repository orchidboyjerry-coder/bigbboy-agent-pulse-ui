import { LangCode, resolveLang } from "./i18n";

// Column order follows the eight languages already supported by the plugin.
const column: Record<LangCode, number> = {zh:0, en:1, ja:2, ko:3, de:4, fr:5, es:6, pt:7};
const labels = {
  undoRead:["无法核对撤销记录，本次未修改笔记。请检查文件访问权限后重试。","Cannot read undo history. No notes changed. Check file access and retry.","取り消し履歴を読めません。変更はありません。アクセスを確認してください。","실행 취소 기록을 읽지 못했습니다. 변경 사항이 없습니다. 파일 접근을 확인하세요.","Verlauf nicht lesbar. Keine Änderungen. Dateizugriff prüfen.","Historique illisible. Aucune note modifiée. Vérifiez les accès.","No se pudo leer el historial. Sin cambios. Revisa el acceso.","Não foi possível ler o histórico. Nenhuma alteração. Verifique o acesso."],
  undoDamaged:["撤销记录格式损坏，已保留原记录。请先恢复记录再修复。","Undo history is damaged. The original was kept. Restore it before repairing.","取り消し履歴が破損しています。元の履歴は保持しました。復元してください。","실행 취소 기록이 손상되어 원본을 보존했습니다. 복구 후 다시 시도하세요.","Verlauf beschädigt und unverändert. Vor der Reparatur wiederherstellen.","Historique endommagé et conservé. Restaurez-le avant de corriger.","Historial dañado y conservado. Restáuralo antes de reparar.","Histórico danificado e preservado. Restaure antes de reparar."],
  undoWrite:["未能保存并核对撤销记录，笔记未修改。请检查可用空间及写入权限。","Could not verify the undo record. No notes changed. Check disk space and write access.","取り消し履歴を保存できません。変更はありません。空き容量と権限を確認してください。","기록을 저장하지 못했습니다. 변경 사항이 없습니다. 공간과 권한을 확인하세요.","Verlauf nicht gespeichert. Nichts geändert. Speicher und Schreibrechte prüfen.","Historique non enregistré. Aucun changement. Vérifiez l’espace et les droits.","No se guardó el historial. Sin cambios. Revisa espacio y permisos.","Histórico não salvo. Sem alterações. Verifique espaço e permissões."],
  undoPending:["笔记可能已变更，撤销记录未能最终确认。请保留记录并在重试前核对原文与撤销列表。","Notes may have changed. Undo history could not be finalized. Keep it and review notes and undo entries before retrying.","履歴の確定に失敗しました。再試行前に履歴とノートを確認してください。","기록을 확정하지 못했습니다. 재시도 전 노트와 기록을 확인하세요.","Verlauf nicht bestätigt. Vor dem Wiederholen Notizen und Verlauf prüfen.","Historique non confirmé. Vérifiez les notes et l’historique avant de réessayer.","Historial sin confirmar. Revisa notas e historial antes de repetir.","Histórico não confirmado. Confira as notas e o histórico antes de repetir."],
  undoStorage:["撤销存储不可用，已暂停写入。请检查库是否可用。","Undo storage unavailable. No write attempted. Check the vault.","履歴の保存先を利用できません。保管庫を確認してください。","기록 저장소를 사용할 수 없습니다. 보관함을 확인하세요.","Verlaufsspeicher nicht verfügbar. Tresor prüfen.","Stockage indisponible. Vérifiez le coffre.","Almacenamiento no disponible. Revisa la bóveda.","Armazenamento indisponível. Verifique o cofre."],
  rescanChanged:["笔记已变化或不可写，已跳过并重新扫描。","Changed or unwritable notes skipped. Rescanning.","変更済みまたは書き込めないノートをスキップして再検査します。","변경되거나 쓸 수 없는 노트를 건너뛰고 다시 검사합니다.","Geänderte oder nicht beschreibbare Notizen übersprungen. Neue Prüfung.","Notes modifiées ou non accessibles en écriture ignorées. Nouvelle analyse.","Notas modificadas o de solo lectura omitidas. Analizando de nuevo.","Notas alteradas ou sem permissão de escrita ignoradas. Analisando novamente."],
  kernelError: ["计算模块未能加载，请核对插件文件或更新桌面应用。","Could not load the computation module. Check the plugin files or update the desktop app.","計算モジュールを読み込めません。ファイルを確認するかアプリを更新してください。","계산 모듈을 불러올 수 없습니다. 파일을 확인하거나 앱을 업데이트하세요.","Modul konnte nicht geladen werden. Dateien prüfen oder App aktualisieren.","Chargement du module impossible. Vérifiez les fichiers ou mettez à jour l’application.","No se pudo cargar el módulo. Revisa los archivos o actualiza la aplicación.","Não foi possível carregar o módulo. Verifique os arquivos ou atualize o aplicativo."],
  badTitle: ["请使用有效的标题和已有文件夹。","Use a valid title and existing folder.","有効な題名と既存のフォルダを選んでください。","올바른 제목과 기존 폴더를 사용하세요.","Gültigen Titel und vorhandenen Ordner wählen.","Utilisez un titre valide et un dossier existant.","Elige un título válido y una carpeta existente.","Escolha título válido e pasta existente."],
  saved: ["已保存","Saved","保存済み","저장됨","Gespeichert","Enregistrées","Guardadas","Salvas"],
  sensitive:["检测到疑似密钥或令牌，请先移除敏感内容。","Remove possible keys or tokens before sending.","キーやトークンを削除してから送信してください。","키나 토큰을 제거한 뒤 보내세요.","Entferne mögliche Schlüssel oder Token.","Retirez les clés ou jetons avant l’envoi.","Elimina claves o tokens antes de enviar.","Remova chaves ou tokens antes do envio."],
  copied:["已复制","Copied","コピー済み","복사됨","Kopiert","Copié","Copiado","Copiado"],
  copyFail:["复制失败","Copy failed","コピー失敗","복사 실패","Kopieren fehlgeschlagen","Échec de copie","Error al copiar","Falha ao copiar"],
  reading:["正在读取所选笔记","Reading selected notes","ノートを読み込み中","선택한 노트 읽는 중","Notizen werden gelesen","Lecture des notes","Leyendo notas","Lendo notas"],
  running:["正在分析","Analyzing","分析中","분석 중","Analyse läuft","Analyse en cours","Analizando","Analisando"],
  generating:["正在生成答复","Generating answer","回答を生成中","답변 생성 중","Antwort wird erstellt","Rédaction en cours","Generando respuesta","Gerando resposta"],
  cancelled:["已取消","Cancelled","キャンセル済み","취소됨","Abgebrochen","Annulée","Cancelada","Cancelada"],
  failed:["执行失败","Failed","失敗","실패","Fehlgeschlagen","Échec","Error","Falha"],
  unknown:["状态待确认，请查询原任务","Status unknown. Check the original task.","状態不明・元のタスクを確認","상태 확인 필요","Status unklar. Aufgabe prüfen.","État inconnu. Vérifiez la tâche.","Estado pendiente de confirmar.","Estado a confirmar."],
  blocked:["超出本次只读范围，操作未获授权。","Operation outside read-only scope. Not granted.","読み取り専用範囲外です。","읽기 전용 범위를 벗어났습니다.","Außerhalb des Lesezugriffs.","Hors du périmètre de lecture.","Fuera del alcance de lectura.","Fora do escopo de leitura."],
} as const satisfies Record<string, readonly [string,string,string,string,string,string,string,string]>;

export type CXKey = keyof typeof labels;
export function cx(lang: string | undefined, key: CXKey): string {
  // Loading can fail before the Rust language resolver is available.
  if(key==="kernelError"){
    const locale=lang&&Object.prototype.hasOwnProperty.call(column,lang)?lang:
      (typeof navigator!=="undefined"&&navigator.language||"en").toLowerCase().slice(0,2);
    return labels.kernelError[column[locale as LangCode]??column.en];
  }
  return labels[key][column[resolveLang(lang)]];
}
