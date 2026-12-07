# Relais multijoueur (Cloudflare Worker)

Petit relais qui fait passer des messages **chiffrés de bout en bout** entre les deux joueurs d'un salon
(chiffrement AES-GCM dans les navigateurs, clé dans le `#` du lien d'invitation). Il ne voit ni les coups ni le chat,
ne garde aucun journal et ne stocke rien. Il ne sert qu'à ce que chaque joueur ne voie jamais l'IP de l'autre.

- `worker.js` : le relais (un Durable Object par salon, 2 personnes max, 8 Ko / message, 20 messages / s).
- `wrangler.toml` : configuration. `ALLOWED_ORIGINS` = site autorisé à ouvrir un salon (les autres reçoivent 403).
- Une fois déployé, mettre son adresse dans `data/relay.json` (`{ "url": "wss://chess-relay.<ton-sous-domaine>.workers.dev" }`).

## Déploiement depuis le tableau de bord Cloudflare (sans rien installer)
1. Workers & Pages → Create → **Import a repository** (autoriser l'application GitHub de Cloudflare sur le dépôt).
2. Choisir le dépôt, branche `main`. Nom du projet : `chess-relay` (le même que `name` dans `wrangler.toml`).
3. **Root directory** : `relay`. Build command : vide. Deploy command : `npx wrangler deploy`.
4. Déployer. L'adresse `https://chess-relay.<sous-domaine>.workers.dev` apparaît ; la donner pour `data/relay.json` (en `wss://`).
5. Si le site n'est pas sur `https://chaotic110698.github.io`, changer `ALLOWED_ORIGINS` dans `wrangler.toml`.

## Test local
`npx wrangler dev --config relay/wrangler.toml --port 8787 --var ALLOWED_ORIGINS:http://localhost:8123`
puis `MP_RELAY=ws://localhost:8787 node tools/smoke-test.cjs <url du site>` (le test multijoueur à deux navigateurs).
