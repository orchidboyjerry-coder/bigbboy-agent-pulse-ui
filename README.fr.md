# BigBBoy Agent Pulse UI

[简体中文](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.md) · [English](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.en.md) · [日本語](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ja.md) · [한국어](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ko.md) · [Deutsch](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.de.md) · **Français** · [Español](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.es.md) · [Português](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.pt-BR.md)

Visualisation en temps réel des impulsions de lecture/écriture multi-agents, superposée directement sur la **vue graphique native d'Obsidian**.

![BigBBoy Agent Pulse UI — Superposition temps réel sur la vue graphique native](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/preview.png)

## Points forts

- **100 % vue graphique native** : Aucun faux nœud ni canevas de remplacement. Conserve vos vraies notes, groupes de couleurs (`.obsidian/graph.json`), zoom, déplacement et physique de glisser-déposer native.
- **Liste d'agents dynamique et vrais avatars** : Prêt à l'emploi avec vos propres Grok Bots ou agents IA locaux. Enregistrement automatique dès le premier événement ou via `POST /agents/sync`, avec avatars circulaires (`https://` ou `data:image` hors ligne).
- **Code visuel lecture / écriture limpide** :
  - **Écriture (`Agent → Note`)** : Courbe de Bézier lumineuse continue avec flux orienté de l'agent vers la note.
  - **Lecture (`Note → Agent`)** : Courbe de Bézier lumineuse en pointillés avec flux orienté de la note vers l'agent.
  - **Agents simultanés & nœuds partagés** : Chaque agent actif se connecte en parallèle ; plusieurs agents sur une même note affichent des anneaux concentriques multicolores. Les agents inactifs restent éteints.
- **Cycle d'animation en 3 étapes** : Croissance 220 ms + onde 350 ms à la connexion, flux constant pendant l'action, fondu sur place 300 ms à la fin (100 % statique au repos).
- **Thèmes clair & sombre** : Suit automatiquement les variables CSS natives d'Obsidian.

## Démarrage rapide (3 étapes)

1. **Installer et activer** : Ouvrez **Paramètres → Modules complémentaires → Parcourir**, recherchez **BigBBoy Agent Pulse UI**, installez, activez puis ouvrez la **Vue graphique** native.
2. **Synchroniser vos agents (optionnel)** : Envoyez vos bots et avatars à `POST http://127.0.0.1:18923/agents/sync` (ou passez cette étape : ils s'enregistrent automatiquement au premier événement).
3. **Diffuser les événements** : Envoyez un JSON à `POST http://127.0.0.1:18923/event` lors des lectures/écritures de vos agents pour animer les faisceaux en temps réel.

## API locale d'événements (`http://127.0.0.1:18923`)

Serveur HTTP léger lié strictement à `127.0.0.1` (port réglable dans les paramètres, `18923` par défaut) :

- `GET /health` — Version, état, nombre de vues graphiques attachées et agents actifs.
- `POST /agents/sync` — Synchroniser les agents : `{ "agents": [{ "id", "name", "duty", "avatar_url", "color" }] }`.
- `POST /event` — Envoyer un événement temps réel : `{ "bot_id", "bot_name", "avatar_url", "direction": "read"|"write", "target_notes": ["chemin/note.md"], "process_label", "stage": "processing"|"done"|"error", "ttl_ms" }`.

```bash
curl http://127.0.0.1:18923/health

curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"architect","bot_name":"Architect","direction":"write","target_notes":["Architecture.md"],"stage":"processing"}'
```

## Confidentialité & 100 % local

- Écoute strictement sur **`127.0.0.1`** — jamais exposé sur le réseau local ou Internet.
- **Zéro requête réseau externe**, zéro télémétrie, zéro envoi de données.
- **Aucune modification de vos notes** (couche d'affichage en lecture seule).
- Enregistre uniquement les réglages dans `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/data.json`.

## Installation & mises à jour

- **Via la boutique officielle Obsidian (recommandé)** : Recherchez **BigBBoy Agent Pulse UI** dans **Paramètres → Modules complémentaires → Parcourir**, puis utilisez **Vérifier les mises à jour** pour les nouvelles versions.
- **Installation manuelle** : Téléchargez `main.js`, `manifest.json` et `styles.css` depuis la [dernière release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest) dans `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/`.

> **Bureau uniquement** : nécessite Node.js pour le serveur HTTP local `127.0.0.1`.
