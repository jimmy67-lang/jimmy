# 💧 Spots à pisse · Strasbourg

Carte privée des meilleurs spots de Strasbourg, pour Jimmy et ses potes.

- Carte OpenStreetMap centrée sur Strasbourg (Leaflet)
- Touche la carte pour ajouter un spot : nom, note de 1 à 5, commentaire
- Liste des spots triée par note, clic pour zoomer dessus
- Spots partagés entre potes en temps réel (Firebase Firestore)
- Connexion Google, réservée aux adresses listées dans `firestore.rules`
- Chacun peut supprimer ses propres spots
- **V2** : bouton « Me localiser », spot le plus proche et mieux noté à moins de 500 m, « Ajouter ici »
- **V2** : chaque pote peut noter et commenter un spot, la carte affiche la moyenne
- **V2** : types de spots (bar, nature, toilettes, ruelle, impasse, pleine rue, urgence, autre) et filtres par type et note minimum
- **V2** : installable sur téléphone (icône sur l'écran d'accueil, plein écran)

Tout est gratuit : site statique sur GitHub Pages, données sur le plan gratuit de Firebase.

## Mode démo

Tant que `firebase-config.js` est vide, ou si on ajoute `?demo` à l'adresse, l'app marche en mode démo : les spots restent
dans ton navigateur. Pratique pour tester : `python3 -m http.server` puis http://localhost:8000.

## Mise en route (une seule fois, ~10 min)

1. **Créer le projet Firebase** : https://console.firebase.google.com > « Créer un projet »
   (tu peux refuser Google Analytics).
2. **Activer la connexion Google** : Authentication > Commencer > Méthode de connexion > Google > Activer.
3. **Créer la base** : Firestore Database > Créer une base de données > région `eur3 (europe-west)` >
   démarrer en mode production.
4. **Coller les règles** : Firestore > onglet Règles > colle le contenu de `firestore.rules`,
   mets les adresses Gmail de tes potes dans la liste, puis « Publier ».
   Pour ajouter un pote plus tard, il suffit de modifier cette liste.
5. **Récupérer la config** : Paramètres du projet (⚙️) > Tes applications > icône Web `</>` >
   donne un nom > copie l'objet `firebaseConfig` dans `firebase-config.js`.
6. **Mettre en ligne** : sur GitHub, Settings > Pages > Source « Deploy from a branch » >
   branche `main`, dossier `/ (root)`. Le site sera sur https://jimmy67-lang.github.io/jimmy/
7. **Autoriser le domaine** : Firebase > Authentication > Paramètres > Domaines autorisés >
   ajoute `jimmy67-lang.github.io`.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | La page |
| `style.css` | Le style (marche sur téléphone) |
| `app.js` | La carte, l'ajout et la liste des spots |
| `firebase-config.js` | La config de ton projet Firebase |
| `firestore.rules` | Qui a le droit de lire et d'écrire (la liste des potes) |
