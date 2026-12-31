import { resolveLang } from "./i18n";
const terms={
  used:"额度已用|Quota used|使用済み|한도 사용량|Kontingent verbraucht|Quota utilisé|Cuota usada|Cota usada",
  fit:"适配全图|Fit graph to view|グラフ全体を表示|그래프 전체 보기|Graph einpassen|Ajuster le graphe|Ajustar el grafo|Ajustar grafo",
  title:"工作监控|Work monitor|作業モニター|작업 모니터|Aktivitätsmonitor|Suivi des tâches|Monitor de tareas|Monitor de tarefas",
  review:"知识巡检|Review notes|ノート点検|노트 검토|Notizen prüfen|Vérifier les notes|Revisar notas|Rever notas",
  local:"本地巡检|Local patrol|ローカル巡回|로컬 순찰|Lokale Prüfung|Contrôle local|Control local|Verificação local",
  source:"外部上报|External reports|外部通知|외부 보고|Externe Meldungen|Rapports externes|Informes externos|Relatos externos",
  none:"未收到工作事件|No work events|作業通知なし|작업 이벤트 없음|Keine Ereignisse|Aucun événement|Sin eventos|Sem eventos",
  latest:"最近事件|Last event|直近の通知|마지막 이벤트|Letztes Ereignis|Dernier événement|Último evento|Último evento",
  bind:"连接 Grok Bot|Connect Grok Bot|Grok Bot を接続|Grok Bot 연결|Grok Bot verbinden|Connecter Grok Bot|Conectar Grok Bot|Conectar Grok Bot",
  routine:"复制例程指令|Copy routine instructions|ルーチン指示をコピー|루틴 지침 복사|Routine kopieren|Copier les instructions|Copiar instrucciones|Copiar instruções",
  unbind:"断开并撤销回传许可|Disconnect and revoke callbacks|切断して通知を無効化|연결 및 콜백 취소|Verbindung und Rückruf trennen|Déconnecter et révoquer les retours|Desconectar y anular retornos|Desconectar e revogar retornos",
  guide:"在官方 Grok Bot 创建 Webhook 例程，粘贴例程指令，允许本机执行回传。下方地址和令牌保存在 Obsidian 密钥库。|Create an official Webhook routine, paste the instructions and enable local callbacks. Obsidian stores both secrets.|公式 Webhook に指示を貼り付け、ローカル通知を許可。認証情報は Obsidian に保存。|공식 Webhook에 지침을 붙이고 로컬 콜백을 허용하세요. 비밀은 Obsidian에 저장됩니다.|Anweisung in die offizielle Webhook-Routine einfügen. Lokale Rückmeldungen erlauben. Speicherung in Obsidian.|Collez les instructions dans la routine Webhook officielle et autorisez les retours locaux. Secrets dans Obsidian.|Pegue las instrucciones en la rutina Webhook oficial y permita retornos locales. Secretos en Obsidian.|Cole as instruções na rotina Webhook oficial e permita retornos locais. Segredos no Obsidian.",
  received:"已绑定，等待实际回传|Bound, awaiting reports|接続設定済み・通知待ち|연결 설정됨·보고 대기|Konfiguriert, wartet|Configuré, en attente|Configurado, en espera|Configurado, aguardando",
  changed:"资料、连接或权限有变，请重新预览|Check sources, binding and permissions|資料と接続、権限を再確認|자료·연결·권한 확인|Quellen und Verbindung prüfen|Vérifiez les sources et accès|Revise las fuentes y permisos|Verifique fontes e permissões",
  manual:"仅手动派单，未绑定|Manual delivery only|手動のみ|수동 전송|Nur manuell|Envoi manuel|Envío manual|Envio manual",
  export:"下面的内容将发给所选 Grok Bot，可能消耗套餐额度。|This sends the content below to Grok Bot and may use your allowance.|以下を Grok Bot に送信。利用枠を消費する場合があります。|아래 내용을 전송하며 사용량이 발생할 수 있습니다.|Inhalte an Grok Bot senden. Kontingent kann verbraucht werden.|Envoi à Grok Bot. Peut consommer votre quota.|Envío a Grok Bot. Puede consumir cuota.|Envia ao Grok Bot. Pode consumir a cota.",
  instruction:"输入任务要求|Enter instructions|依頼内容|작업 지시|Anweisung|Consigne|Instrucciones|Instruções",
  error:"未完成，请检查监听、密钥、资料权限及大小|Check listener, secrets, source access and size|接続と資料を確認|수신·키·자료 확인|Zugriff und Größe prüfen|Vérifiez les accès et la taille|Compruebe permisos y tamaño|Verifique acesso e tamanho",
  expired:"回传已过期，结果未知|Callback expired, result unknown|期限切れ・結果不明|만료·결과 미상|Abgelaufen, Ergebnis unbekannt|Expiré, résultat inconnu|Caducado, resultado desconocido|Expirado, resultado desconhecido",
  stalled:"长时间未更新|No recent updates|更新途絶|업데이트 지연|Keine Aktualisierung|Sans nouvelle|Sin novedades|Sem atualização",
  sending:"正在投递|Sending|送信中|전송 중|Übertragung|Envoi|Enviando|Enviando",
  submitted:"请求已送达，待接单|Delivered, awaiting acceptance|送信済み・受信待ち|전송됨·수락 대기|Gesendet, Annahme offen|Envoyé, en attente|Enviado, falta aceptación|Enviado, aguardando aceite",
  rejected:"投递被拒|Rejected|拒否|거부됨|Abgelehnt|Rejeté|Rechazado|Rejeitado",
  uncertain:"投递未确认，请勿重复发送|Unconfirmed, do not resend|送信未確認・再送しない|전송 불명·재전송 금지|Unbestätigt, nicht erneut senden|Incertain, ne pas renvoyer|Sin confirmar, no reenviar|Pendente, não reenviar",
  started:"已接单|Accepted|受付済|수락됨|Angenommen|Accepté|Aceptado|Aceito",
  progress:"执行中|Working|実行中|작업 중|Aktiv|En cours|En curso|Em curso",
  waiting:"等待中|Waiting|待機中|대기 중|Wartet|En attente|En espera|Aguardando",
  done:"已回传|Result received|結果受信|결과 수신|Ergebnis erhalten|Résultat reçu|Resultado recibido|Resultado recebido",
  failed:"执行失败|Failed|失敗|실패|Fehler|Échec|Fallo|Falha",
  detached:"已解绑|Disconnected|切断済|연결 해제|Getrennt|Déconnecté|Desconectado|Desconectado",
  storage:"本地存储失败，请立即复制结果|Storage failed, copy results now|保存失敗・結果をコピー|저장 실패·결과 복사|Speicherfehler, Ergebnis kopieren|Échec du stockage, copiez le résultat|Error de guardado, copie el resultado|Falha ao salvar, copie o resultado",
  delete:"清除已结束的记录|Clear closed records|終了履歴を消去|종료 기록 삭제|Erledigte löschen|Effacer les tâches closes|Borrar finalizados|Limpar encerradas",
  pending:"待查|Queued|確認待ち|대기|Offen|En attente|Pendientes|Pendentes",
  checked:"已查|Checked|確認済み|확인됨|Geprüft|Vérifié|Revisadas|Verificadas",
  disabled:"未启用|Off|オフ|꺼짐|Aus|Désactivé|Desactivado|Desativado"
};
export const monitorString=(lang:string,key:string)=>{
  const col={zh:0,en:1,ja:2,ko:3,de:4,fr:5,es:6,pt:7}[resolveLang(lang)];
  return Object.prototype.hasOwnProperty.call(terms,key)?terms[key as keyof typeof terms].split("|")[col]:key;
};
export const monitorTitle=(lang:string)=>monitorString(lang,"title");
