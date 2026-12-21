# Référencement naturel (SEO) — nouveau site Shopify

- `produits_shopify_seo.csv` : import produits à utiliser à la place de `shopify/produits_shopify.csv` (handles repris des anciennes URL, titres et descriptions SEO uniques, textes alternatifs, épuisés en ligne à stock 0).
- `redirections_shopify.csv` : 1 389 redirections 301, à importer après les produits (Contenu > Menus > Redirections d'URL > Importer).
- `collections_seo.json` : titres, descriptions et textes des collections, pages et accueil.
- `a_completer.csv` : 174 fiches au texte trop court ; 170 enrichies automatiquement à partir des infos existantes (les 4 produits techniques « Divers » non), à personnaliser en priorité pour les meilleures ventes.
- `generer_seo.py` puis `tester_seo.py <dossier momes-ecompagnie>` : régénère et vérifie (25 tests).
