import { resolveLang } from "./i18n";

const strings = {
  islands:"孤岛归属|Unlinked notes|孤立ノート|고립 노트|Verwaiste Notizen|Notes isolées|Notas aisladas|Notas isoladas",
  names:"同名核对|Same-name notes|同名ノート|동명 노트|Gleichnamige Notizen|Notes homonymes|Notas homónimas|Notas homónimas",
  back:"返回列表|Back to list|一覧に戻る|목록으로|Zur Liste|Retour à la liste|Volver a la lista|Voltar à lista",
  empty:"没有待核对的笔记|No notes to review|確認するノートはありません|검토할 노트 없음|Keine Notizen zur Prüfung|Aucune note à vérifier|No hay notas que revisar|Sem notas para rever",
  none:"未找到明确提及或共同标签|No title mention or shared tag|題名の言及や共通タグなし|제목 언급이나 공통 태그 없음|Kein Titelbezug oder gemeinsames Tag|Aucun titre cité ou mot-clé commun|Sin título citado ni etiquetas comunes|Sem título citado ou etiquetas em comum",
  title:"正文提及标题|Title mentioned|題名への言及|제목 언급|Titel erwähnt|Titre cité|Título citado|Título citado",
  tags:"共同标签|Shared tags|共通タグ|공통 태그|Gemeinsame Tags|Mots-clés communs|Etiquetas comunes|Etiquetas em comum",
  preview:"补链预览|Preview link|リンクのプレビュー|링크 미리 보기|Linkvorschau|Aperçu du lien|Vista previa del enlace|Pré-visualizar ligação",
  add:"确认在文末补链|Append link|末尾にリンクを追加|끝에 링크 추가|Link am Ende einfügen|Ajouter le lien à la fin|Añadir enlace al final|Adicionar ligação no fim",
  undo:"撤销补链|Undo link|リンクを元に戻す|링크 실행 취소|Link rückgängig|Annuler le lien|Deshacer enlace|Desfazer ligação",
  added:"已补链|Link added|リンク追加済み|링크 추가됨|Link hinzugefügt|Lien ajouté|Enlace añadido|Ligação adicionada",
  removed:"已撤销补链|Link undone|リンクを元に戻しました|링크 취소됨|Link entfernt|Lien annulé|Enlace deshecho|Ligação desfeita",
  mark:"确认为不同笔记|Keep as distinct notes|別ノートとして確認|다른 노트로 확인|Getrennt beibehalten|Conserver séparément|Mantener separadas|Manter separadas",
  separate:"已分开保留|Marked distinct|別ノートとして保持|별도로 유지됨|Getrennt markiert|Marquées distinctes|Marcadas como distintas|Marcadas como distintas",
  unmark:"撤销标记|Remove mark|印を解除|표시 삭제|Markierung entfernen|Retirer la marque|Quitar marca|Remover marca",
  same:"正文相同|Identical text|本文が同じ|본문 같음|Gleicher Text|Texte identique|Texto idéntico|Texto idêntico",
  different:"正文不同|Different text|本文が異なります|본문 다름|Unterschiedlicher Text|Textes différents|Texto diferente|Texto diferente",
  failed:"操作未确认，请复核笔记和最近一次修复记录。|Unconfirmed. Check the notes and latest repair.|未確認です。ノートと最新の修復を確認してください。|노트와 최근 복구 기록을 확인하세요.|Bitte Notizen und letzte Reparatur prüfen.|Vérifiez les notes et la dernière réparation.|Revisa las notas y la última reparación.|Verifique as notas e a última reparação.",
};
export type ReviewKey = keyof typeof strings;
export function reviewLabel(lang:string|undefined,key:ReviewKey){
  const i={zh:0,en:1,ja:2,ko:3,de:4,fr:5,es:6,pt:7}[resolveLang(lang)];
  return strings[key].split("|")[i];
}
