# Linoroots

Application web **local-first** pour créer et explorer des arbres généalogiques. Elle s'inspire de MyHeritage pour l'ergonomie et reprend le meilleur des autres outils (Gramps, Geneanet, Ancestry, webtrees…).

Les données restent **dans le navigateur** (IndexedDB) : pas de compte, pas de serveur, et ça fonctionne hors ligne. L'échange avec les autres logiciels passe par le **GEDCOM**, la sauvegarde complète (photos comprises) par un fichier JSON.

![Vue arbre sur l'arbre de démonstration](docs/screenshots/arbre.jpg)

<p align="center"><img src="docs/screenshots/profil.png" alt="Fiche d'une personne : chronologie, parents, conjoints et enfants" width="700"></p>

<p align="center"><em>Arbre de démonstration fictif (famille Lemoine) : vue arbre et fiche d'une personne.</em></p>

## Démarrer

**Le plus simple (Windows)** : double-cliquer sur `Linoroots.cmd`. Il installe et compile si besoin, puis ouvre l’application sur http://localhost:5173. Depuis le navigateur (Chrome ou Edge), l’icône « Installer » de la barre d’adresse en fait une application avec sa propre fenêtre, utilisable hors ligne.

Les données sont liées à l’adresse : garder `http://localhost:5173` pour retrouver son arbre.

```bash
npm install
npm start          # sert dist/ + relais des recherches (après npm run build)
npm run app        # compile puis lance
npm run dev        # développement, http://localhost:5173
npm test           # tests unitaires (Vitest)
npm run build      # version statique dans dist/
```

Pour essayer sans rien saisir : bouton « Arbre de démonstration » sur l'accueil, ou l'URL `#/demo`. C'est une famille fictive sur 5 générations, avec un doublon et une incohérence volontaires.

## Fonctionnalités (v0.1)

| Domaine | Ce qui existe | Inspiré de |
|---|---|---|
| **Vue arbre** | Vue « sablier » centrée sur une personne : ascendants (0 à 8 générations), descendants avec conjoints, frères et sœurs. Cartes colorées par sexe avec photo, cases « + Ajouter le père / la mère », zoom molette ou pincement, déplacement, recentrage par double-clic | MyHeritage (Family View) |
| **Ajout rapide** | Panneau latéral : ajout de père, mère, conjoint, enfant (en choisissant l'union), frère ou sœur. Nom de famille et sexe pré-remplis. Possibilité de relier une personne **déjà présente** pour éviter les doublons | MyHeritage, Geneanet |
| **Fiche personne** | Chronologie qui mêle les événements propres et familiaux (naissance des enfants, décès des parents…) avec l'âge, famille proche, unions (mariés, union libre), photos, sources, notes | MyHeritage (Timeline) |
| **Dates généalogiques** | Saisie libre (« vers 1850 », « 12/03/1890 », « entre 1850 et 1860 », « avant 1900 »…), stockage au format GEDCOM, aperçu de l'interprétation pendant la frappe | Gramps |
| **Sources** | Sources, dépôts, citations par personne, union ou événement, avec page et fiabilité (QUAY) | Gramps, Ancestry |
| **Photos** | Galerie, glisser-déposer, miniatures, photo de profil, **identification des personnes par zone** sur la photo, PDF | MyHeritage |
| **Cohérence** | Une vingtaine de contrôles : parent né après l'enfant, mère trop âgée, mariage après le décès, naissances trop rapprochées, boucles d'ascendance… | MyHeritage (Consistency Checker) |
| **Doublons** | Détection (Jaro-Winkler + dates, lieux, parents, conjoints) et **fusion** sans perte | MyHeritage, Geneanet |
| **Parenté** | Calculateur en français : germain, issu de germain, à la mode de Bretagne, demi-liens, alliances (beau-père, gendre…), degré civil, chemin affiché | Geneanet, Hérédis |
| **Carte** | Lieux sur OpenStreetMap, taille des points selon le nombre d'événements, géocodage automatique (Nominatim) sur demande explicite | MyHeritage, Gramps |
| **Statistiques** | Chiffres clés, naissances par décennie, noms, prénoms et lieux les plus fréquents, doyen | Hérédis |
| **Photos du GEDCOM** | Téléchargement des photos liées (exports MyHeritage) avec visages identifiés (`_POSITION`) et photo de profil (`_PRIM`) ; copie optionnelle dans un dossier de l'ordinateur (ex. `C:\Users\<moi>\linoroots\<arbre>\photos`, Chrome/Edge) | MyHeritage |
| **Réimport sans doublon** | Un GEDCOM du même projet met à jour l'arbre : personnes reconnues par `_UID`, unions par identifiant ou couple, événements par type ; ajouts locaux conservés, photos non retéléchargées | — |
| **Améliorer une photo** | Page dédiée : corrections locales (niveaux auto, luminosité, contraste, saturation, netteté, bruit, noir et blanc ou sépia, rotation, miroir, recadrage) sans rien envoyer, plus une restauration des visages par IA à la demande via le service gratuit CodeFormer (Hugging Face), après consentement. Comparaison avant/après ; le résultat est une version liée qui garde les personnes identifiées | MyHeritage (Photo Enhancer) |
| **Recherches externes** | Onglet « Recherches » de chaque fiche : résultats intégrés du fichier des décès INSEE (matchID) et de WikiTree, avec indice de correspondance, « Citer comme source » et « Compléter la fiche » (seulement les infos manquantes) ; liens pré-remplis vers Geneanet, FamilySearch, MyHeritage, Ancestry, Filae, Geni… Les résultats intégrés passent par le relais du serveur local (`npm run dev` / `npm run preview`), limité à ces deux services | MyHeritage (Record Matches) |
| **Sosa / ahnentafel** | Numéro Sosa sur chaque ancêtre, complétude par génération, implexes, liste ahnentafel | Hérédis, Geneanet |
| **Pistes de recherche** | Fiches à compléter, ancêtres directs d’abord (parents inconnus, dates, sources…), avec raccourci vers la recherche | MyHeritage |
| **Lieux** | Détection et fusion des lieux en double, renommage, suppression des lieux inutilisés | Gramps |
| **Vues** | Famille (sablier), éventail d’ascendance, descendance complète ; double-clic = centrer | MyHeritage, Geneanet |
| **Impression** | Arbre sur une page A4 (portrait/paysage) et livre de famille (ordre Sosa ou alphabétique), en PDF via le navigateur | Hérédis |
| **Calendrier et histoire** | Anniversaires (30 prochains jours, par mois) ; repères historiques dans la chronologie | MyHeritage |
| **Fiabilité** | Annulation des modifications (Ctrl+Z), sauvegarde automatique quotidienne dans le dossier choisi, application installable hors ligne | — |
| **Photos** | Détection des visages dans le navigateur (MediaPipe, rien n’est envoyé), colorisation en ligne gratuite | MyHeritage (In Color) |
| **Échanges** | Import Gramps (.gramps), import/export GEDCOM 7, interface français / anglais | Gramps |
| **Thème sombre** | Système / clair / sombre, bouton en haut à droite | — |
| **Import / export** | GEDCOM 5.5.1 (UTF-8, UTF-16, Windows-1252, CONC/CONT, coordonnées, nom d'épouse `_MARNM`, dépôts), export avec **masquage des vivants** | standard |
| **Sauvegarde** | Fichier JSON complet, médias compris, restaurable dans un nouvel arbre ; demande de stockage persistant | — |
| **i18n** | Toute l'interface passe par i18next (`src/i18n/fr.ts`) ; ajouter une langue revient à traduire ce fichier | — |

## Architecture

```
src/
  db/          Schéma Dexie (IndexedDB), types du modèle, opérations (repo.ts)
  lib/
    dates.ts       Dates généalogiques : analyse, normalisation GEDCOM, affichage
    graph.ts       TreeIndex : index en mémoire (parents, conjoints, fratries…)
    layout.ts      Disposition de l'arbre (étendues gauche/droite, sans chevauchement)
    gedcom/        Parseur, import, export (fonctions pures)
    analysis/      Cohérence, doublons, fusion, parenté, statistiques
    io.ts          Import/export de fichiers, sauvegarde JSON
    demo.ts        Arbre de démonstration (GEDCOM fictif)
  components/  UI (formulaires, canevas d'arbre, médias, citations)
  pages/       Accueil, arbre, personnes, fiche, photos, sources, carte, outils, paramètres
  i18n/        Traductions
```

**Modèle de données** : proche de GEDCOM et de Gramps. On a des `Person`, des `Family` (deux partenaires facultatifs et des enfants ordonnés) et des `LifeEvent` rattachés à une personne ou une union. Les types d'événements sont les étiquettes GEDCOM, ce qui permet un aller-retour sans perte. S'y ajoutent `Place` (avec coordonnées), `Source` + `Citation`, ainsi que `Media` + `MediaTag` (zone sur la photo).

**Stack** : React 19, TypeScript, Vite, Tailwind CSS 4, Dexie (IndexedDB), react-router (routeur par hash, donc hébergeable n'importe où, même en statique), Leaflet, i18next, Vitest.

## Feuille de route

- **PWA installable** (service worker, icône, mode hors ligne complet) et emballage desktop **Tauri** (fichier SQLite)
- **Synchronisation et collaboration** optionnelles (backend + CRDT), partage d'un arbre en lecture
- Autres vues : éventail, arbre de descendance complet, impression et export PDF / affiche
- Recherche de correspondances dans des bases externes (FamilySearch API, Geneanet), comme les « Record Matches »
- Retouche photo (recadrage, colorisation), reconnaissance de visages locale
- GEDCOM 7, import ANSEL complet, rapports (ahnentafel, livre de famille)
- Traduction anglaise

## Licence

MIT, voir [LICENSE](LICENSE).
