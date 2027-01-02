# BigBBoy Agent Pulse UI

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · **Français** · [Español](./README.es.md) · [Português](./README.pt-BR.md)

**0.20.6 · Ordinateur uniquement**

## Activité locale

Créez ou révoquez une clé par IA ou client MCP dans les paramètres. Consultez jusqu’à sept jours de reçus, de modifications, de sessions et de consommation horaire de jetons. Les signatures et déclarations sont identifiées comme telles. Les coûts et limites absents restent indisponibles. La lecture respecte les horodatages de 0.5× / 1× / 2×.

[0.20.6 · MCP / REST / JSON](./docs/local-monitoring.md#individual-clients)

## Fonctions principales

Le graphe et les inspections fonctionnent sans IA externe. Réunissez les trois fichiers dans le même dossier. Sauvegardez le module et ses paramètres avant la mise à jour.

`.obsidian/plugins/bigbboy-agent-pulse-ui/` · `manifest.json` · `main.js` · `styles.css`

Dans le graphe, l’œil ouvre le panneau. Le bouton d’inspection lance la vérification et regroupe les résultats au même endroit. Le vert indique une réparation et les alertes rouges signalent les problèmes.

Les inspections sont en lecture seule. Chaque réparation choisie peut être annulée. La liste des chemins protégés est vide au départ. Indiquez un fichier ou un dossier par ligne dans les paramètres.

Le panneau permet de relire les activités et de créer un rapport quotidien. Lancez un test avec la fiole du menu de l’œil ou dans les paramètres. Un second clic, la fin du test ou le redémarrage rétablit le direct. Le suivi reste verrouillé jusqu’au déverrouillage manuel. La taille des étoiles dépend des liens et des lectures, écritures et recherches vérifiées des IA sur sept jours.

## Hôtes et confidentialité

À droite, chaque conversation Codex active et chaque rôle Grok Bot a son avatar. L’anneau cyan indique une lecture, le vert tournant une écriture et le gris le repos. Survolez pour voir les 20 premiers caractères du titre. Cliquez pour isoler une activité puis à nouveau pour rétablir la vue. Survolez +N pour voir la liste complète. Dans le menu de l’œil, développez les tâches. Les avatars actifs passent au-dessus des avatars en veille, plus petits et estompés. Des pistes coudées relient les avatars. Si elle est activée, la vérification reprend quand aucune tâche ne vise une note de ce coffre.

- ChatGPT · Claude · Grok / Grok Bot
- Codex `~/.codex/sessions` · Claude Code `~/.claude/projects` · Cursor `~/.cursor/projects/*/agent-transcripts` · Gemini CLI `~/.gemini/tmp/*/chats`

Seul l’œil est relié aux notes vérifiées. Le rouge sort pour les écritures, le bleu revient pour les lectures. La recherche utilise une ligne plus fine. Le survol indique l’auteur. Dans le graphe actif, maintenez Espace pour verrouiller le suivi et appuyez sur Échap pour le libérer. Les avatars détectés participent au test. Le suivi verrouillé permet de visiter toutes les notes du graphe, même hors écran. Activité filtre les opérations par auteur, fichier et période. Le clic droit retrouve les anciens noms. Le décompte retient les actions vérifiées. Les signatures restent séparées. Un clic enregistre uniquement le canevas de relecture.

Sur ordinateur, la détection lit les installations, les processus, les événements des outils de programmation et les dossiers de compétences et d’extensions hors du coffre. Les objectifs Codex restent en lecture seule. Aucun accès aux discussions, au cache du navigateur ou aux identifiants. La version pour ordinateur est requise. La détection, la lecture des journaux et le port local utilisent Node.js. IndexedDB garde localement sept jours de métadonnées, au plus 50 000 lignes, avec purge au démarrage et pendant l’utilisation. Aucune analyse externe.

Désactivez un hôte ou changez son dossier dans les réglages. Seule une autorisation explicite ajoute les hooks utilisateur ci-dessous. Node.js déjà installé et le module Rust local filtrent les entrées. La télémétrie facultative de Claude Code et Gemini CLI reste locale, sans prompts ni contenu superflu. Les réglages existants sont conservés. Validez la confiance dans l’application si nécessaire. La révocation ou la fermeture normale retire uniquement nos ajouts.

`~/.codex/hooks.json` · `~/.claude/settings.json` · `~/.cursor/hooks.json` · `~/.gemini/settings.json`

Les identifiants distinguent seulement les canaux locaux par coffre et appelant. Le profil indiqué contient les clés et filtres. La connexion automatique et les déclarations externes partagent un port local et sont désactivées par défaut. Pour revenir en arrière, révoquez l’accès puis restaurez les trois fichiers et les réglages sauvegardés.

`~/.local/share/bigbboy-agent-pulse-ui/` · `127.0.0.1` · [Hooks, OTLP, MCP, REST](./docs/local-monitoring.md)

Grok Bot est détecté via le processus, le dossier d’installation et les données locales. Consultez les noms dans Paramètres → Hôtes → Grok Bot ou survolez l’avatar. La liste est vérifiée avec la sélection active, sans les groupes ni les entrées supprimées ou masquées. En cas de doute, un message le signale. Le cache des avatars ne remplace pas la liste. Aucun nom n’est enregistré dans les notes ou les paramètres.

[Claude Code](https://code.claude.com/docs/en/sessions) · [Gemini CLI](https://geminicli.com/docs/cli/session-management/) · [Obsidian](https://docs.obsidian.md/Developer%20policies#Disclosures)

## Sous-agents

Les réglages affichent les canaux MCP et les émetteurs locaux. Seuls le nom, la taille et la date de modification des journaux sont consultés. Le contenu reste privé. La connexion doit être confirmée explicitement. Les extensions IA sont regroupées sous Obsidian selon les manifestes et la liste d’activation. Leur présence ne permet pas d’attribuer une modification. Consultez leur historique dans la chronologie.

Activez les rapports locaux ou un canal, puis copiez l’adresse et l’identifiant. Seul l’anneau indique l’activité de l’avatar. Le point d’entrée accepte des métadonnées sans fournir ni modifier les notes.

`POST /check-in` · [MCP / REST](./docs/local-monitoring.md#subagents)

## Événements locaux facultatifs

L’entrée locale est désactivée par défaut. Activez-la et copiez le jeton dans les paramètres. Une seule adresse de boucle locale accepte les objets JSON, les tableaux et JSONL. Les rôles signalés disparaissent une fois terminés. Les applications de discussion affichent leur statut. Aucun envoi de tâche ni exécution de commande reçue.

```http
POST /event HTTP/1.1
Host: 127.0.0.1:18923
Authorization: Bearer <TOKEN>
Content-Type: application/x-ndjson

{"actor":"Editor","action":"reading","note":"Notes/Outline.md","task_id":"example-1","phase":"start"}
{"actor":"Editor","action":"idle","task_id":"example-1","phase":"done"}
```

## Compilation et tests

```sh
npm ci
npm run build
npm test
npm run test:rust
```

[LICENSE](./LICENSE) · [Rust dependencies](./rust/THIRD_PARTY_NOTICES.txt)
