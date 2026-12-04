# Apprendre les échecs / Learn Chess

Site statique **bilingue (FR/EN)** pour apprendre les échecs de zéro jusqu'au niveau avancé (~2200 Elo) : leçons courtes, exercices vérifiés par ordinateur, lexique de plus de 150 termes avec infobulles automatiques, progression sauvegardée sur ton appareil, utilisable **hors ligne** (PWA). Pensé d'abord pour le téléphone.

*A static, bilingual (FR/EN) site to learn chess from scratch to advanced level — short lessons, machine-verified exercises, a 150+ term glossary with automatic tooltips, local progress, offline-ready (PWA), mobile first.*

## État d'avancement
- ✅ **Phase 1** : socle (i18n, plateau, hub, lexique, PWA, déploiement) + **niveau 1 « Les bases »** (17 leçons + quiz).
- ✅ **Phase 2** : **niveau 2 « Tactique »** (12 leçons + quiz), **puzzles Lichess** (34 thèmes, niveau adaptatif), **jouer contre Stockfish** (10 niveaux, annuler, analyse de la partie).
- 🔄 **Phase 3** (en cours) : ✅ niveau 3 (finales + ouvertures de base), ✅ niveau 4 (ouvertures sérieuses) + **mode Répertoire** (arbres, entraînement, répétition espacée) ; ✅ niveau 5 (stratégie) ; ⏳ niveau 6 (avancé).

## Publier sur GitHub Pages (une seule fois)
1. Fusionner la branche de travail dans `main` (via une Pull Request).
2. Sur GitHub : **Settings → Pages → Build and deployment → Source : « GitHub Actions »**.
3. Le workflow `.github/workflows/pages.yml` valide le contenu puis déploie à chaque push sur `main`. Le site est alors à `https://<utilisateur>.github.io/<depot>/`.

## Ajouter du contenu (sans toucher au moteur)
Tout le contenu est dans `data/` (JSON) et les textes d'interface dans `i18n/`. Les formats sont décrits dans `CLAUDE.md`. Après chaque modification :

```bash
node tools/validate.js
```

Le validateur échoue au moindre coup illégal, FEN invalide, doublon, traduction manquante ou texte en dur. Il régénère aussi `precache.json` (liste des fichiers du mode hors-ligne).

## Tester en local
```bash
python3 -m http.server 8000      # puis ouvrir http://localhost:8000/
# test E2E (Playwright installé) : émulation mobile, FR/EN, hors-ligne
node tools/smoke-test.cjs http://localhost:8000/
```
(Pour tester sous un sous-chemin comme sur GitHub Pages, servir le dossier **parent** du dépôt et ouvrir `/nom-du-depot/`.)

## Technique
HTML/CSS/JS en modules ES natifs, aucun build, aucune dépendance externe au runtime (tout est vendorisé dans `lib/`). Voir `CLAUDE.md` pour l'architecture.

## Licences
Projet sous **GPL-3.0-or-later** (`LICENSE`). Composants tiers : chessground (GPL-3.0+), chess.js (BSD-2-Clause), Stockfish.js (GPL-3.0), pièces *cburnett* de Colin M. L. Burnett (GPL-2.0+), puzzles Lichess (CC0). Détails dans la page **Crédits et licences** du site et dans `licenses/`.

## Régénérer les puzzles (outil, facultatif)

```bash
curl -O https://database.lichess.org/lichess_db_puzzle.csv.zst
pip install zstandard
python3 tools/build-puzzles.py lichess_db_puzzle.csv.zst   # écrit data/puzzles/
node tools/validate.js
```
