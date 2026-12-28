<p align="center">
  <img src="./assets/icon.png" alt="Logo officiel BigBBoy Agent Pulse UI" width="112" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI</h1>

<p align="center">
  <strong>Faisceaux d'impulsions multi-agents en temps réel, Œil Cyber Codex & télémétrie de coffre en 6 dimensions directement sur le Graph View natif d'Obsidian (<code>v0.15.0</code>)</strong>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.en.md">English</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.de.md">Deutsch</a> · <a href="./README.fr.md"><strong>Français</strong></a> · <a href="./README.es.md">Español</a> · <a href="./README.pt-BR.md">Português (BR)</a>
</p>

> [!NOTE]
> **Scène vidéo officielle de démonstration en direct (en production)**
> Cet emplacement est réservé à la vidéo officielle `v0.15.0` (faisceaux multi-bots simultanés, suivi en direct de l'Œil Cyber Codex, envoi par `Maj+Glisser`, arcs de relais tripartite et replay unifié 5x). Une fois finalisée, la vidéo sera intégrée directement ici à la place des anciennes captures statiques.

---

## v0.15.0 Notes de version

**BigBBoy Agent Pulse UI v0.15.0** — Le graphe de relations natif devient une galaxie en orbite autour d’un trou noir central, l’œil cyber Codex le patrouille, et l’état de santé des nœuds se lit d’un coup d’œil.

### Points forts

1. **Disposition en galaxie** : les nœuds de notes forment des galaxies par groupe de connaissances et tournent lentement autour du trou noir au centre de la vue. Les grands nœuds servent de cœur de galaxie, et la disposition reste à l’extérieur du trou noir.
2. **États de santé des nœuds** : les nœuds affichent les résultats de contrôle (sain, avertissement, erreur, conflit) par des anneaux d’état et des marques. Les nœuds sains restent discrets ; seuls ceux qui demandent attention gardent une marque.
3. **Patrouille de l’œil et auto-réparation** : sans tâche Codex réelle, l’œil inspecte les nœuds de notes dans l’ordre et donne un résultat. La réparation automatique L1 est désactivée par défaut et ne corrige les problèmes réparables sans risque qu’après activation dans les réglages.
4. **Vaisseaux vivants** : les vaisseaux de lecture et d’écriture entre l’œil et les nœuds poussent depuis la racine et se rétractent sur le même tracé à la fin de la tâche ou lors d’un changement d’état. Ils sont plus fins qu’avant. La réflexion, l’attente, l’erreur et l’appel ne s’expriment que par les couleurs et la forme de l’œil lui-même.
5. **Liens d’avatars façon circuit** : les liens entre avatars Bot adoptent un tracé de circuit à coudes de 45 degrés, et les liens des avatars vers les nœuds sont plus fins.
6. **Salle de contrôle** : un clic sur le trou noir central ouvre la salle de contrôle, qui réunit le contrôle du coffre, l’historique des réparations et les états.
7. **Verrou de suivi** : une fois verrouillée, la caméra suit l’œil en douceur pendant que l’œil continue de patrouiller et de se déplacer et que la galaxie continue de tourner.
8. **Exports expurgés** : les rapports et diagnostics copiés ou enregistrés masquent automatiquement les secrets, les jetons et les chemins absolus locaux.
9. **Verrou intégré en lecture seule** : les dossiers de projet et fichiers verrouillés intégrés sont toujours en lecture seule et ne peuvent pas être désactivés dans les réglages.

### Dernières captures réelles

<p align="center">
  <img src="./assets/v0.15.0-hero.png" alt="v0.15.0 Galaxie" width="780" /><br/>
  <sub><b>Vue d’ensemble de la galaxie</b> · Trou noir central, galaxies de nœuds en orbite et rail d’avatars Bot à droite</sub>
</p>

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./assets/v0.15.0-write.png" alt="Vaisseaux vivants" width="290" /><br/>
      <sub><b>① Vaisseaux vivants</b><br/>Pendant l’écriture, un fin vaisseau part de l’œil vers le nœud cible</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/v0.15.0-wait.png" alt="Attente" width="290" /><br/>
      <sub><b>② Attente</b><br/>En attente, l’œil lui-même devient ambré</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/v0.15.0-error.png" alt="Erreur" width="290" /><br/>
      <sub><b>③ Erreur</b><br/>En cas d’erreur, l’œil lui-même s’allume en rouge d’alerte</sub>
    </td>
  </tr>
</table>

### Notes

- La patrouille lit seulement les notes et les liens. Elle n’écrit rien dans le coffre.
- La langue de l’interface peut changer en direct parmi 8 langues, et le texte de contrôle sur le canevas de patrouille suit la langue actuelle.

---

## Détail des fonctionnalités & guide d'utilisation

### 1. Superposition fluide sur le Graph View natif & mode Focus

- **Ce que ça fait** : Se superpose directement au graphe global et au graphe local (Local Graph) natifs d'Obsidian sans remplacer le canevas d'origine, en conservant zoom, déplacement, filtres et physique. Inclut l'atténuation douce des liens, le recadrage automatique et un mode présentation Zen sans distraction.
- **Comment l'utiliser** :
  1. Cliquez sur l'**icône Orbit** dans le ruban gauche d'Obsidian ou exécutez `Open Native Graph with Agent Pulse` depuis la palette de commandes.
  2. Depuis la palette de commandes, activez/désactivez la superposition, recadrez automatiquement les nœuds actifs ou atténuez les liens d'arrière-plan.
  3. Appuyez sur `Shift+P` lorsque le graphe est actif (ou via commande) pour basculer en **mode présentation Zen** ; appuyez sur `Esc` pour quitter Zen, annuler le focus Bot ou fermer les popovers.

### 2. Rail d'avatars Bot flottant & ancrage gauche/droite

- **Ce que ça fait** : Un rail d'avatars Bot flottant sans bordure associé à un orbe de contrôle en verre liquide. Classe les Bots actifs en temps réel avec avatars réels, indicateurs de statut et tâches en cours, avec ancrage magnétique gauche/droite et modes Full/Mini.
- **Comment l'utiliser** :
  1. **Ouvrir la barre rapide** : Cliquez sur l'orbe de contrôle en verre liquide pour déployer la barre d'outils latéralement vers le canevas (sans jamais masquer le rail en dessous).
  2. **Glisser pour ancrer à gauche ou à droite** : Maintenez et glissez l'orbe ou le rail horizontalement vers le bord gauche ou droit du graphe puis relâchez pour l'ancrer automatiquement.
  3. **Mettre un Bot en lumière** : Cliquez sur un avatar Bot pour n'afficher que ses faisceaux et notes liées ; cliquez à nouveau ou appuyez sur `Esc` pour annuler.
  4. **Changer de densité** : Basculez `dockMode` (Full / Mini) depuis la barre rapide ou les paramètres du plugin.

### 3. Œil Cyber Codex & surveillance locale sans configuration

- **Ce que ça fait** : Une entité animée en forme d'œil cybernétique dédiée aux sessions Codex locales. Surveille par défaut en lecture seule `~/.codex/sessions/*.jsonl` (ou un dossier `codexSessionsDir` personnalisé) pour afficher lectures, écritures, exécutions shell, raisonnement et attentes d'approbation en temps réel.
- **Comment l'utiliser** :
  1. **Démarrage zéro configuration** : `enableCodexWatcher` est actif par défaut ; dès qu'une session Codex locale tourne, l'œil apparaît et suit automatiquement les notes actives.
  2. **Double-clic pour inspecter** : **Double-cliquez sur l'œil cyber** dans le graphe pour ouvrir le panneau d'inspection en direct avec statut et chemins.
  3. **Menu clic droit** : **Faites un clic droit sur l'œil** pour inspecter la session, lancer le replay Codex, cadrer au mieux l'œil et ses cibles, ou activer/désactiver le verrouillage de suivi.
  4. **Réinitialiser la vue** : Déplacer manuellement le graphe libère le verrouillage ; exécutez `Reset Eyeball View` depuis la palette pour recentrer.

### 4. Interactions directes : cartes au survol, menus contextuels, envoi `Shift+Glisser`, relais tripartite & bouclier de conflit

- **Ce que ça fait** : Transforme le graphe d'un écran passif en poste de commande interactif : télémétrie au survol, menu contextuel sur nœud, envoi par glisser-déposer, arcs de relais tripartite avec étincelles directionnelles et anneau bouclier rouge/ambre lors d'écritures concurrentes sur une même note.
- **Comment l'utiliser** :
  1. **Carte rapide au survol** : Survolez n'importe quel nœud ou Bot pour afficher la télémétrie en direct et les agents récents.
  2. **Menu clic droit sur nœud** : **Faites un clic droit sur un nœud** pour l'envoyer aux principaux Bots, appeler l'œil Codex, consulter l'historique des accès ou ouvrir la note.
  3. **Envoi par `Shift+Glisser` (clic gauche)** : Maintenez `Shift`, glissez une note sur un avatar Bot ou l'œil Codex puis relâchez. Le contexte est copié, ajouté à `.obsidian/plugins/bigbboy-agent-pulse-ui/dispatch-queue.jsonl` et déclenche une impulsion d'envoi.
  4. **Relais tripartite & bouclier de conflit** : Les passages de relais entre Bots et Codex dessinent des arcs directionnels ; deux écritures simultanées sur la même note allument immédiatement l'anneau bouclier rouge/ambre.

### 5. Télémétrie 6 dimensions, chronomètre en direct & replay unifié 5x

- **Ce que ça fait** : Suit en continu 6 dimensions par note (taille et deltas, topologie des liens & orphelins, frontmatter & tâches, points chauds lecture/écriture/erreurs, conflits concurrents/chemins protégés/risques de secrets, fraîcheur/obésité & source humain/Bot), avec chrono 1Hz, alerte de blocage à 90 s, replay unifié 5x et export du rapport quotidien.
- **Comment l'utiliser** :
  1. **Chrono et alerte de blocage** : Suivez la durée en direct sur l'orbe et le rail ; au-delà de 90 s sans activité (configurable via `stalledAfterSec`), une alerte apparaît.
  2. **Barre de replay unifiée** : Cliquez sur **Replay** dans l'orbe ou lancez `Replay Recent Agent Pulse` pour ouvrir la barre inférieure avec **Pause/Reprise**, **curseur de chronologie** et **Arrêt**.
  3. **Exporter le rapport quotidien** : Depuis la palette de commandes, copiez le rapport dans le presse-papiers ou enregistrez-le en Markdown dans `Agent-Pulse-Reports`.

### 6. Audit de santé du coffre, carte thermique & réparation de wikiliens en un clic (annulation multi-tours)

- **Ce que ça fait** : Moteur intégré d'audit et de réparation affichant sur le graphe une carte thermique sur 7 jours, les notes orphelines, les liens manquants suggérés et les alertes (liens cassés, obsolescence, surcharge, conflits), avec réparation `[[wikilien]]` en un clic et annulation multi-tours persistante.
- **Comment l'utiliser** :
  1. **Activer les couches d'audit** : Ouvrez le **Health Center** depuis l'orbe et cochez individuellement Carte thermique, Orphelins, Liens manquants, Cassés/Obsolètes, Conflits ou Notes surchargées.
  2. **Réparer en un clic** : Validez les liens suggérés et cliquez sur Réparer pour insérer les wikiliens en sécurité avec une impulsion verte.
  3. **Annulation multi-tours** : Chaque tour de réparation sauvegarde un instantané dans le dossier du plugin ; utilisez le bouton Annuler pour revenir en arrière tour par tour.
  4. **Définir les zones protégées** : Configurez `protectedPaths` et `exemptFolders` (par défaut `templates`, `drafts`, `模板`, `草稿`) dans les paramètres.

### 7. Mode Démo continu aléatoire (isolation stricte réel/démo)

- **Ce que ça fait** : Simulation continue intégrée pour tester tous les visuels et interactions sans configuration externe. Les événements de démo restent isolés et ne polluent ni la télémétrie réelle, ni l'historique de replay, ni vos notes.
- **Comment l'utiliser** :
  1. Cliquez sur **Démo** dans la barre rapide de l'orbe ou exécutez `Toggle Continuous Demo` dans la palette de commandes.
  2. Testez librement l'ancrage gauche/droite, le focus Bot, `Shift+Glisser`, les cartes au survol et le replay ; recliquez pour quitter proprement.

### 8. Intégration locale en 30 secondes (HTTP API + JSONL sans port) & changement de langue à chaud (8 langues)

- **Ce que ça fait** : Deux voies locales immédiates (API HTTP locale et suivi de fichier JSONL sans port) pour connecter scripts ou agents externes, ainsi que 8 langues d'interface intégrées (chinois simplifié `zh` par défaut) commutables sans redémarrer.
- **Comment l'utiliser** :
  1. **API HTTP (défaut `127.0.0.1:18923`)** : Expose `GET /health`, `GET /agents`, `GET /telemetry`, `GET /graph/context`, `GET /stream` (SSE) et `POST /event`, `POST /events/batch`, `POST /agents/sync`. Si `authToken` est défini, envoyez `X-Pulse-Token: <token>` ou `?token=<token>`.
  2. **Suivi JSONL sans port** : Renseignez `jsonlPath` dans les paramètres vers un fichier `.jsonl` et ajoutez un objet JSON par ligne.
  3. **Changer parmi 8 langues** : Cliquez sur le bouton de langue dans l'orbe ou dans les paramètres (`zh`, `en`, `ja`, `ko`, `de`, `fr`, `es`, `pt-BR`) pour tout mettre à jour instantanément.

```bash
# Test rapide en 30 secondes : envoyer une impulsion de lecture locale
curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"demo","bot_name":"Bot démo","state":"reading","input_path":"README.md","summary":"Vérification de la documentation"}'
```

---

## Aide-mémoire des commandes rapides

| Point d'entrée / Déclencheur | Action | Résultat |
| --- | --- | --- |
| Ruban gauche **Icône Orbit** | Clic | Ouvrir le Graph View natif avec la superposition Agent Pulse |
| **Orbe de contrôle Liquid-Glass** | Clic | Déployer / replier la barre d'outils latérale |
| **Orbe / Rail Bot** | Glisser vers le bord gauche ou droit | Ancrer le rail flottant à gauche ou à droite |
| **Avatar Bot** | Clic | Activer / désactiver le filtre projecteur sur ce Bot |
| **`Shift + Glisser` (clic gauche)** | Glisser une note sur un Bot ou l'œil | Copier le contexte & ajouter à `dispatch-queue.jsonl` |
| **Nœud du graphe** | Clic droit | Envoyer à un Bot / Appeler l'œil Codex / Voir l'historique / Ouvrir la note |
| **Œil Cyber Codex** | Double-clic / Clic droit | Double-clic : inspecter ; clic droit : inspecter, replay, cadrage, verrouillage |
| **`Shift + P`** | Raccourci clavier | Basculer le mode présentation Zen |
| **`Esc`** | Raccourci clavier | Quitter Zen, effacer le focus Bot ou fermer les popovers |

---

## Installation & prise en main rapide

> **Prérequis** : **Obsidian Desktop uniquement** (Windows / macOS / Linux), `Obsidian >= 1.7.2`.

### Option 1 : Installation manuelle via GitHub Release

1. Rendez-vous sur la [page GitHub Releases](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases) et téléchargez `main.js`, `manifest.json` et `styles.css` de la dernière version (`v0.15.0`).
2. Créez `<VotreCoffre>/.obsidian/plugins/bigbboy-agent-pulse-ui/` et placez-y ces 3 fichiers.
3. Ouvrez Obsidian → **Paramètres → Plugins communautaires**, rechargez la liste et activez **BigBBoy Agent Pulse UI**.

### Option 2 : Boutique officielle des plugins communautaires Obsidian (recommandée)

Ouvrez la liste des modules complémentaires de la communauté dans les paramètres d’Obsidian et recherchez `BigBBoy Agent Pulse UI` pour l’installer. Les mises à jour se vérifient aussi dans les paramètres. Vous pouvez aussi ouvrir la [page du plugin](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui).

### Démarrage en 3 étapes

1. **Ouvrir la superposition** : Cliquez sur l'icône Orbit dans le ruban gauche et vérifiez l'apparition de l'orbe sur votre Graph View.
2. **Essayer le mode Démo** : Cliquez sur l'orbe → activez **Démo**, puis testez l'ancrage gauche/droite, le clic droit sur un nœud, `Shift+Glisser` et le curseur de replay.
3. **Connecter vos vrais agents** : Les sessions Codex locales (`~/.codex/sessions/*.jsonl`) sont détectées automatiquement ; pour vos scripts, envoyez des événements sur `http://127.0.0.1:18923/event` ou configurez `jsonlPath`.

---

## Licence & droits d'auteur (All Rights Reserved)

Copyright (c) 2026 `orchidboy92jerry` (Brand: **BigBBoy**). All rights reserved.

- **Usage personnel gratuit** : Installation et utilisation gratuites dans Obsidian à des fins personnelles et non commerciales uniquement.
- **Restrictions** : Toute utilisation commerciale, distribution payante, redistribution/miroir/reconditionnement, sous-licence ou publication de versions dérivées est interdite sans accord écrit préalable.
- **Visibilité du code source** : Le code source est visible publiquement uniquement pour la transparence et l'examen de sécurité d'Obsidian Community Plugins ; cela n'accorde aucune licence open source. Voir [LICENSE](./LICENSE).
