# CLAUDE.md — conventions du projet

Site statique **bilingue FR/EN** pour apprendre les échecs de zéro à ~2200 Elo, hébergé sur **GitHub Pages**, mobile d'abord, PWA hors-ligne. L'utilisateur ne code pas : Claude écrit tout, explique brièvement ses choix et teste lui-même.

## Règles d'or
1. **100 % statique**, chemins **relatifs** uniquement (le site vit sous `/nom-du-depot/`). Aucun CDN : tout est dans `lib/`.
2. **JS en modules ES natifs**, pas de build. Node n'est utilisé que pour les outils (`tools/`).
3. **Aucun texte en dur** dans le code ou le HTML : interface dans `i18n/fr.json` + `i18n/en.json` (mêmes clés), contenu pédagogique dans `data/` avec champs `{ "fr": "...", "en": "..." }`.
4. **Notation** : lettres anglaises (K Q R B N) partout, dans les deux langues (c'est ce que produit chess.js). Les coups sont identiques FR/EN, seuls les textes changent.
5. **Qualité du contenu (règle stricte)** : toute position et toute ligne est validée par `node tools/validate.js` **avant chaque commit**. Pas d'invention pour les ouvertures : lignes théoriques connues seulement ; signaler ce dont on n'est pas sûr au lieu de l'inventer.
6. Licence **GPL-3.0-or-later** (`LICENSE`, page Crédits). Tout nouvel élément tiers : vérifier la licence, la copier dans `licenses/`, l'ajouter à `data/credits.json` + clés `credits.item.*` dans les deux i18n.
7. Accessibilité : contraste, cibles tactiles ≥ 44 px, navigation clavier (le plateau se pilote aux flèches + Entrée), `aria-live` pour les retours.

## Structure
```
index.html level.html lesson.html lexicon.html progress.html settings.html credits.html puzzles.html play.html repertoire.html games.html   pages (coquilles vides, tout est rendu par JS)
sw.js  manifest.webmanifest  precache.json (généré)   PWA / hors-ligne (sw.js reçoit un tampon BUILD par build-precache.js : sans lui le navigateur ne détecte jamais de mise à jour)
js/app.js          coquille commune (langue, thème, en-tête + menu latéral rétractable, SW)
js/i18n.js         t(clé), L({fr,en}), détection de langue
js/storage.js      progression localStorage + export/import JSON
js/board.js        plateau = chessground + chess.js (positionOf accepte fen OU moves)
js/exercise.js     moteur d'exercices : find, line, reach, tap, mc, puzzle
js/puzzle.js       PuzzlePlayer : puzzle Lichess (1er coup = adversaire, puis le joueur)
js/engine.js       Stockfish en Web Worker (UCI), 10 niveaux ; file d'attente des recherches
js/glossary.js     soulignement automatique des termes du lexique + infobulle
js/mp.js           multijoueur via relais chiffré : salon, parties, pendules, chat ; tout message reçu est authentifié (AES-GCM), anti-rejeu, validé (taille, type, coups re-vérifiés par chess.js). Singleton `room`.
relay/             Worker Cloudflare du relais (worker.js, wrangler.toml, README.md) — non précaché, non servi par le site
js/dom.js sound.js paths.js theme-init.js
js/pages/*.js      une page = un fichier
css/style.css      thème clair (indigo) / sombre (or sur ardoise) via variables CSS ; ≥1000 px : menu latéral permanent + mises en page 2 colonnes (.split = plateau à gauche, reste à droite)
data/levels.json   les 6 niveaux (titre, Elo, liste ordonnée des leçons, statut ready|soon)
data/levelN/<id>.json   leçons ; data/levelN/quiz.json = quiz de fin de niveau
data/puzzles/<theme>.json  puzzles Lichess (CC0) : {theme, puzzles:[[id,fen,"uci uci",rating]]} + index.json
data/openings/<id>.json  arbres de répertoire : {id, side, title, desc, vs?, tree:[{m,c?{fr,en},n?:[...]}]} + index.json
data/games/<id>.json    grandes parties : {id, white, black, year, result, title, blurb, intro, event, moves:[SAN], notes:[{ply,t{fr,en},kind?,arrows?,circles?}], ev:[cp par demi-coup, Stockfish], evalDepth, takeaways} + index.json (js/pages/games.js)
data/lexicon/*.json     lexique (index.json liste les fichiers)
data/credits.json
pieces/<jeu>/wK.svg…  jeux de pièces (9, licences GPL-compatibles dans licenses/) ; CSS généré dans css/style.css, choix via data-pieces sur <html>
i18n/fr.json en.json
lib/               chessground, chess.js, stockfish (vendorisés)   licenses/
tools/validate.js  porte de qualité (obligatoire avant commit)
tools/build-puzzles.py  génère data/puzzles/ depuis lichess_db_puzzle.csv.zst (voir en-tête du script)
tools/build-precache.js  génère precache.json (appelé par validate.js)
tools/smoke-test.cjs     test E2E Playwright (mobile, hors-ligne, FR/EN) — voir README
```

## Formats de données
**Leçon** : `{ id, level, title{fr,en}, sections:[{ heading?, text{fr,en}, board?:{ fen | moves, orientation?, arrows?, circles?, sandbox?, caption? } }], exercises:[...] }` — 3 à 10 exercices.
- `text` accepte `**gras**`, `*italique*`, listes `- `, paragraphes séparés par une ligne vide.
- `board.uci` = coups UCI joués depuis `fen` (utilisé pour les exemples tirés de puzzles) ; `board.moves` = liste de coups SAN depuis la position initiale (vérifiés) ; `board.sandbox:"d4"` = la pièce de cette case se déplace librement.
- `arrows: [["e2","e4","green"]]`, `circles: [["e4","red"]]` (couleurs : green, red, blue, yellow).

**Exercice** (commun) : `id` (unique), `type`, `tag` (clé de `tags.*` dans i18n, sert aux points faibles), `prompt`, `hint`, `explain` (tous `{fr,en}`).
- `find` : `fen`|`moves` + `solutions:["Nf3"]` **ou** `goal:"mate"` (tout mat accepté).
- `line` : `fen` + `line:["e4","e5","Nf3"]` (le joueur joue les coups pairs, l'app répond).
- `reach` : `fen` + `square` → marquer toutes les cases atteignables (la réponse est **calculée** par chess.js).
- `tap` : `targets:["e4"]`, `fen` (placement seul accepté), `orientation?`.
- `puzzle` : `theme` (clé de `themes.*` i18n), `fen` (position AVANT le 1er coup), `uci:["e2e4",...]` ; le 1er coup est joué par l'adversaire, le joueur trouve les suivants (un mat est toujours accepté). Prompt/indice/explication/tag viennent de l'i18n (`themes.<theme>.*`, tag `puzzle:<theme>`).
- `mc` : `options:[...]` (chaînes neutres ou `{fr,en}`), `answer` (index), `fen?`, `expect?:{status}` (vérifié par validate.js : checkmate|stalemate|check|none).

**Répertoire** (`data/openings/`) : arbre de coups SAN ; `side` = camp de l'utilisateur. Règle validée : **un seul coup** par nœud où c'est à l'utilisateur de jouer (les coups adverses peuvent se ramifier). Lignes théoriques connues uniquement. Entraînement = boîtes de Leitner (`storage.repRecord`, intervalles 0/1/3/7/14/30 jours).

**Lexique** : `{ id, fen|moves?, expect?, arrows?, circles?, see?:[ids], fr:{term,def,alt?,example?,noPlural?}, en:{…} }`. `alt` = variantes reconnues par les infobulles. Minimum 120 entrées.

## Workflow
1. Écrire/modifier du contenu ou du code.
2. `node tools/validate.js` → doit afficher `✓ OK`.
3. Tester : `python3 -m http.server` (depuis le dossier **parent** du dépôt, pour tester sous un sous-chemin), puis `node tools/smoke-test.cjs <url>`.
4. Commit clair (FR ou EN), branche de travail `claude/chess-learning-site-xmi107`. Pas de PR sans demande.
5. Fin de phase : résumé en français (fait / à vérifier par l'utilisateur) et **attendre son feu vert** avant la phase suivante.

## Le plan (6 niveaux, Elo indicatif)
1. Les bases (0–800) · 2. Tactique (800–1200) · 3. Finales et ouvertures de base (1200–1500) · 4. Ouvertures sérieuses avec comment les contrer, mode entraînement, répétition espacée (1500–1800) · 5. Stratégie (1800–2000) · 6. Avancé (2000–2200+).
Chaque leçon : explication courte + position interactive + 3 à 10 exercices vérifiés (indice + solution commentée). Quiz de fin de niveau → déverrouille le suivant (déverrouillage manuel possible).

## Phases
- **Phase 1 (faite)** : squelette, i18n, plateau, hub, lexique (≥120), infobulles, PWA, déploiement, niveau 1 complet.
- **Phase 2 (faite)** : niveau 2 (12 leçons + quiz), entraîneur de puzzles Lichess (34 thèmes, niveau adaptatif), jeu contre Stockfish (10 niveaux, annuler, analyse après partie), Stockfish précaché pour le hors-ligne.
- **Phase 3 (faite)** : niveau 3 fait (10 leçons : finales de base vérifiées avec Stockfish + 5 ouvertures, lignes théoriques connues seulement). niveau 4 fait (7 leçons + quiz + mode Répertoire : 15 arbres, explorateur, entraînement à répétition espacée). niveau 5 fait (9 leçons + quiz : structure de pions, avant-postes, colonnes, échanges, prophylaxie, attaque de roi, plan, conversion, finales ; les exercices `tap` sont calculés, les `mc` positionnels sont du savoir de manuel non vérifiable au moteur). niveau 6 fait (8 leçons + quiz : calcul, Lucena/Philidor, opposition, sacrifices positionnels, dynamique, finales de pièces légères, jeu pratique, partie de l'Opéra ; positions de finale vérifiées avec Stockfish). Phase 3 terminée.

- **Grandes parties (faite)** : 6 parties commentées point par point (Immortelle, Toujours Verte, Opéra, Partie du siècle, Kasparov–Topalov 1999, Fischer–Spassky 1972 partie 6), lecteur avec évaluation Stockfish ; coups vérifiés par validate.js (légalité), commentaires appuyés sur l'analyse Stockfish. Scores saisis de mémoire : à relire si doute.

- **Multijoueur (fait)** : page multiplayer.html. Les deux navigateurs passent par un petit relais Cloudflare Worker (dossier `relay/`, adresse dans `data/relay.json`) : aucune IP échangée entre joueurs, messages chiffrés de bout en bout (AES-GCM, clé dans le `#` du lien), relais aveugle. Un seul lien d'invitation `multiplayer.html#r=<salon>.<clé>`. Salon avec pseudo, l'hôte choisit cadence (sans limite, bullet/blitz/rapide/classique) et couleurs, l'invité doit se déclarer prêt ; chat, abandon, nulle. Les autres pages s'ouvrent PAR-DESSUS le salon (iframe `window.name='mp-embed'`, voir app.js) pour ne pas couper la connexion ; `window.__keepRoom`. Test E2E à deux navigateurs dans smoke-test.cjs (nécessite `MP_RELAY`, voir relay/README.md).

- **Ergonomie (faite)** : menu latéral rétractable (remplace la barre du bas), réglages par catégories (Général / Échiquier / Données / Niveaux) avec aperçu des skins, écran Jouer en 3 sections + bouton « Commencer à jouer » fixe en bas, coordonnées de l'échiquier lisibles, mise à jour automatique du service worker.
