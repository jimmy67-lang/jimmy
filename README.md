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
- **V4** : ❤️ liker les spots (filtre « Aimés », points au classement)
- **V4** : ⚠️ signaler un spot (fermé, en travaux, grillé, sale, disparu) ; l'admin marque comme réglé
- **V4** : 🌙 mode nuit automatique de 17 h à 7 h en hiver et de 20 h à 7 h en été, ou clair/sombre au choix (menu de l'avatar)
- **Mobile** : barre d'onglets en bas (Carte, Spots, 🚨 Urgence, Classement, Moi), bouton ＋ flottant, toilettes regroupées en bulles, glisser vers le bas pour fermer une fiche, filtres dans un panneau, écran de démarrage sur iPhone, raccourcis Urgence et Ajouter (appui long sur l'icône, Android)
- **Toilettes publiques** : 🚻 les toilettes publiques de l'Eurométropole s'affichent automatiquement (pastille verte 0€ = gratuit, orange € = payant, gris ? = prix inconnu), avec horaires, accès ♿ et itinéraire. Le mode urgence 🚨 propose deux choix : Toilettes publiques (les plus proches, gratuites de préférence) ou Street pisse (vos spots). Données ouvertes de l'Eurométropole de Strasbourg et d'OpenStreetMap, dans `toilettes.json` ; pour les mettre à jour : `python3 outils/maj_toilettes.py`.
- **Activité** : onglet 🔔 avec le fil des potes (spots ajoutés, avis, likes, photos), réactions emoji 🔥😂💦👏🤢, pastille rouge sur l'onglet et petit résumé des nouveautés à l'ouverture. Le classement est dans le même onglet. Nécessite le bloc `reactions` des règles Firestore.
- **Grades** : 8 grades selon les points du classement, de 💧 Goutte d'eau (0 pt) à 👑 Empereur de la Pisse (700 pts). Ton grade et ta progression sont dans l'onglet Moi, celui de chaque pote est affiché au classement.
- **Installation guidée** : sur iPhone, une carte explique en 3 étapes comment ajouter l'app à l'écran d'accueil (avec une flèche vers la barre de Safari). Elle s'affiche une fois connecté, ou juste après avoir rejoint la bande avec un lien d'invitation. Sur Android, elle propose l'installation en un clic.
- **V3** : nouveau design pensé pour le téléphone (carte plein écran, panneau qui glisse, fiches de spot, viseur pour placer un spot)
- **V3** : photos des spots (compressées automatiquement, stockées gratuitement dans Firestore)
- **V3** : infos pratiques par spot (éclairé, discret, 24h/24, caméras)
- **V3** : mode urgence 🚨 qui trouve le meilleur spot proche et trace le chemin
- **V3** : spot du mois et classement des potes avec badges
- **V3** : invitations par lien (7 jours), gérées depuis l'app par l'admin, sans toucher aux règles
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
   mets ton adresse Gmail comme admin, puis « Publier ».
   Pour ajouter un pote : menu de ton avatar > « Mes potes » > crée un lien d'invitation et envoie-le.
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
