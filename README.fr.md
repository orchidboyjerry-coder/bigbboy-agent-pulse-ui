# BigBBoy Agent Pulse UI (`v0.13.0`)

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português (BR)](./README.pt-BR.md)

> **Transformez le Graph View natif d'Obsidian en centre de contrôle multi-agents IA en temps réel : vrais avatars, faisceaux lecture/écriture simultanés, classement dynamique, télémétrie 6 dimensions et replay 5x.**

- **Auteur** : `orchidboy92jerry` (Marque **BigBBoy**)
- **Version** : `0.13.0` (Obsidian `1.7.2+` Desktop)
- **Boutique officielle** : [Obsidian Community Plugins · BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui)
- **Licence** : **All Rights Reserved** — Gratuit pour usage personnel dans Obsidian ; usage commercial, redistribution et œuvres dérivées interdits.

- **v0.13.0 Refonte interactive & collaborative** : carte rapide au survol, menu contextuel, `Shift+glisser` vers un avatar Bot ou l'œil Codex, étincelles `Bot ↔ Note ↔ Codex`, bouclier de conflit d'écriture, retour physique lecture/écriture/erreur et relecture chronologique unifiée (8 langues 1:1).

![Light Mode](./assets/hero-light.png)
![Dark Mode](./assets/hero-dark.png)

---


### Nouveautés de la v0.13.0
- **Refonte complète de l’œil cyber-circuit** : suppression du clignement au profit d’une alimentation électrique en temps réel dans les veines-circuits 3D de la sclère (pastilles illuminées et surtensions selon la charge), avec anticipation du regard, trajectoires courbes élastiques, exploration au repos, zoom 1:1 et suivi caméra élastique.
- **Mode démo continu 100 % aléatoire** : suppression des 5 scénarios fixes et des salves synchronisées ; nombre de bots actifs, nœuds cibles aléatoires sur toute la vue, durée par faisceau (`3.6s–10.8s`) et patrouille longue distance de l’œil sont tous indépendants et aléatoires.
- **Parité stricte 1:1 en 8 langues & finition visuelle** : alignement complet du plugin et des 8 documentations, icône officielle BigBBoy et faisceaux haute lisibilité en mode sombre.

## Guide complet des fonctionnalités

- **Superposition native sur Graph View** : préserve totalement la physique et le glisser-déposer natifs d'Obsidian ; les faisceaux restent verrouillés sans dérive sur les vraies notes avec voile de contraste (`0.46` clair / `0.52` sombre).
- **Dock Bot dynamique & vrais avatars** : bascule en 1 clic entre colonne d'avatars sans cadre et capsules concentriques `44px`. Les agents actifs remontent automatiquement en tête ; les inactifs s'éteignent sans faisceau.
- **Faisceaux multi-agents simultanés & séparation gauche/droite** : à gauche les faisceaux vers les notes du coffre (**6 à 8+ agents en parallèle**), à droite les arcs de collaboration inter-bots. Styles plein/pointillé alignés et superposition stricte selon le rang.
- **Télémétrie 6 dimensions & mode projecteur** : statut, bots actifs, fréquence lecture/écriture, durée, résumé des changements et dépendances. Survol à 18 % pour les autres faisceaux, clic solo et saut direct vers la note en erreur.
- **Chrono 1 Hz, alerte blocage 90 s, replay 5x & audit du coffre** : replay `▶ 5x`, `🔥 Carte de chaleur 7j`, `🧭 Notes orphelines` et `🔗 Liens manquants` avec insertion `[[wikilink]]` en 1 clic.
- **Démo continue 6–8 agents & isolation stricte** : tourne en continu jusqu'au second clic ; `realSessions` et `testSessions` restent totalement isolés.
- **Intégration en 30 s (API HTTP locale + JSONL sans port)** : `http://127.0.0.1:18923` et `live-events.jsonl`, avec modèles prêts à copier pour Grok Bot, Claude Code, Codex, Python, PowerShell et cURL.

![Telemetry](./assets/telemetry-card.png)
![Audit & Replay](./assets/audit-replay.png)

---

## Installation

### Méthode 1 : Plugins communautaires Obsidian (Recommandé)
1. Ouvrez Obsidian → **Paramètres → Plugins communautaires** → désactivez le mode restreint.
2. Cliquez sur **Parcourir**, cherchez **`BigBBoy Agent Pulse UI`**, puis cliquez sur **Installer** → **Activer**.
3. Mettez à jour ensuite en 1 clic via **Vérifier les mises à jour**.

### Méthode 2 : Installation manuelle via GitHub Releases
1. Téléchargez `main.js`, `manifest.json` et `styles.css` depuis la [dernière Release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest).
2. Placez-les dans `<Votre Coffre>/.obsidian/plugins/bigbboy-agent-pulse-ui/`, actualisez la liste et activez le plugin.

### Démarrage rapide en 3 étapes
1. Ouvrez Graph View avec `Ctrl + G` (`Cmd + G` sur macOS).
2. Cliquez sur **Démo** dans la barre supérieure pour voir 6–8 agents travailler en parallèle (recliquez pour arrêter).
3. Ouvrez **Paramètres → BigBBoy Agent Pulse UI** pour copier le modèle d'intégration de votre agent IA.

---

## Droits d'auteur et licence (All Rights Reserved)

Copyright © 2026 **`orchidboy92jerry`** (Brand : **BigBBoy**). All Rights Reserved. Utilisation personnelle et non commerciale gratuite dans Obsidian. La visibilité du code source sert uniquement à la transparence et à l'audit de sécurité officiel d'Obsidian ; tout usage commercial, redistribution ou modification publiée sans autorisation écrite est interdit.
