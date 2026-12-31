<p align="center">
  <img src="./assets/icon.png" alt="Logo officiel BigBBoy Agent Pulse UI" width="112" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI</h1>

<p align="center">
  <strong>Repérez dans le graphe d’Obsidian les notes que vos agents d’IA lisent ou modifient · <code>0.16.2</code></strong>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.en.md">English</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.de.md">Deutsch</a> · <a href="./README.fr.md"><strong>Français</strong></a> · <a href="./README.es.md">Español</a> · <a href="./README.pt-BR.md">Português (BR)</a>
</p>

Chaque note est une étoile. BigBBoy s’appuie sur les liens visibles pour regrouper les notes autour de sept étoiles centrales au maximum. Ouvrez la vue graphique d’Obsidian pour découvrir vos systèmes. Vous pouvez explorer le graphe sans compte d’IA et sans lancer la démo.

![Graphe en thème sombre avec plusieurs systèmes, l’œil de Codex et deux avatars de bots](./assets/r16-galaxies.png)

*Exemple avec 257 notes fictives, 236 liens et une activité simulée. La forme des groupes dépend des liens de votre coffre et des filtres actifs.*

## Installation

**Obsidian pour ordinateur, version 1.7.2 ou ultérieure.** Dans les paramètres, ouvrez le catalogue des modules complémentaires communautaires. Recherchez [BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui), installez le module et activez-le. S’il est déjà installé, recherchez les mises à jour au même endroit.

Pour une installation manuelle, fermez Obsidian. Dans la section **Assets** de la [version 0.16.2](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/tag/0.16.2), téléchargez `main.js`, `manifest.json` et `styles.css`. Placez ces trois fichiers directement dans `.obsidian/plugins/bigbboy-agent-pulse-ui/` à la racine du coffre. En cas de mise à jour, conservez `data.json`. Rouvrez le coffre et activez le module. Le moteur Rust est intégré au format WebAssembly.

Vous pouvez également télécharger et décompresser le [ZIP contenant les trois fichiers du module](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.2/BigBBoy-v0.16.2-R16-Plugin.zip).

**Explorez les systèmes de la vidéo.** Téléchargez le [coffre de démonstration](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.2/BigBBoy-Demo-Vault-0.16.2.zip), décompressez l’archive et ouvrez le dossier dans Obsidian comme un coffre distinct. Il contient 257 notes fictives en chinois, 236 liens internes et 14 notes isolées. Installez et activez le module dans ce coffre également. Ouvrez le graphe global et cliquez sur **Démo**.

## Prise en main

1. Ouvrez le graphe et cliquez sur la sphère flottante. L’icône en forme de globe permet de choisir la langue. Cliquez sur **Ajuster le graphe** pour voir l’ensemble.
2. Zoomez sur un groupe. Sans compter l’étoile centrale, 1 à 12 notes forment une orbite et 13 à 27 en forment plusieurs. À partir de 28 notes, 6 à 9 bras en spirale apparaissent. Les notes isolées laissent une traînée de comète. Vos couleurs de groupe personnalisées sont prioritaires.
3. Cliquez sur **Démo**. Si assez de notes sont visibles, l’œil parcourt des groupes de 3 à 5 nœuds. La démo fonctionne en local, sans envoyer de tâche à un modèle ni consommer votre quota. Cliquez sur **Arrêter** pour revenir à l’activité réelle.
4. Le bleu dirigé vers le centre indique une lecture et le rouge vers l’extérieur, une écriture. Le turquoise signale une vérification et l’ambre, une attente. Lorsque les liens sont atténués, les connexions existantes s’illuminent par intermittence. Le fin polygone délimite les cibles de l’œil sans créer de liens entre les notes.

## Travailler avec l’IA

L’icône de pulsation ouvre le **Suivi des tâches**. Au repos, l’œil vérifie les notes en local. Les avatars affichent les événements transmis par les bots. Un port à l’écoute ne suffit pas à indiquer qu’une tâche est en cours.

- **Codex** nécessite une installation locale compatible et une session ouverte. Maintenez la touche Maj enfoncée et faites glisser une note sur l’œil. Vérifiez l’aperçu, puis confirmez l’envoi. Pour un extrait, choisissez **Envoyer la sélection à Codex**. Retrouvez les réponses dans **Tâches et résultats Codex**.
- **Grok Bot** nécessite le stockage sécurisé des secrets d’Obsidian 1.11.4 ou version ultérieure. Ouvrez **Connecter Grok Bot**, copiez les consignes dans une routine webhook dédiée du client officiel, puis associez l’URL et le jeton Bearer à un avatar. L’ordinateur connecté doit autoriser les retours locaux. Le code HTTP 200 confirme uniquement la livraison. La progression et le résultat s’affichent lorsque le bot les transmet.
- **Vérifier les notes** permet de repérer les notes isolées et les fichiers de même nom. Examinez les liens proposés avant de les ajouter.

### Confidentialité

Par défaut, le service local d’événements écoute sur `127.0.0.1:18923`. Le module peut consulter les journaux de session locaux accessibles et enregistrer les tâches et les réponses sur votre ordinateur. Quand vous confirmez une tâche d’IA, le contenu de l’aperçu est envoyé au fournisseur choisi. Cet envoi peut consommer votre quota. Ne partagez que les données que vous êtes autorisé à transmettre.

## Licence

© 2026 orchidboy92jerry · BigBBoy. Tous droits réservés. L’utilisation dans Obsidian est gratuite à des fins strictement personnelles et non commerciales. L’usage commercial, la redistribution et les œuvres dérivées nécessitent une autorisation écrite préalable. Le code est public et reste soumis à la [licence](./LICENSE) de l’auteur, sans licence open source.
