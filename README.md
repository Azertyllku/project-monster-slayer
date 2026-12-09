# Manoir du Chasseur

Jeu d'action en vue du dessus, pixel art, TypeScript et Phaser 4.

## Jouer

- ZQSD ou les flèches : marcher (huit directions)
- Espace : attaquer
- E, ou 1 / 2 : changer entre l'épée et l'arbalète
- Éliminez les monstres pour ouvrir la porte de l'est

```bash
npm install
npm run dev
```

Le jeu s'ouvre sur le port 5173.

## Codespace

Le dépôt contient un devcontainer Node 22. À l'ouverture, `npm install` puis `npm run dev` lancent le jeu, et le port 5173 s'ouvre dans l'onglet Ports.

Si la page reste bloquée sur « Preparing your codespace / Uh oh » :

1. Va sur [github.com/codespaces](https://github.com/codespaces)
2. Supprime le codespace de ce dépôt
3. Rouvre-le depuis le bouton **Code → Codespaces** du dépôt

## Pages

Chaque push sur `main` publie le build sur la branche `gh-pages`.
Dans **Settings → Pages**, choisis **Deploy from a branch**, branche `gh-pages`, dossier `/ (root)`.
