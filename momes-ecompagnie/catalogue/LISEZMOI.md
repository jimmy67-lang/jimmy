# Catalogue complet de momes-ecompagnie.com

Récupéré le 21/12/2026 depuis le site en ligne (PrestaShop), pour préparer la refonte.

- `produits.csv` : 1 012 produits, une ligne par produit (s'ouvre dans Excel, séparateur `;`).
- `categories.csv` : 110 catégories du menu, avec leur texte de présentation et le nombre de produits.
- `catalogue.json` : tout, y compris les descriptions en HTML d'origine, les variantes et la liste des produits de chaque catégorie.

Les photos sont dans `../images/` : `photos/<id_produit>/` (2 112 photos 800x800, dans l'ordre du site, la 01 est la photo principale) et `categories/` (50 images de catégories). La colonne `photos_locales` du CSV donne leurs chemins.
Le plan du site (sitemap) contient encore 87 liens d'anciens produits Zébulange qui renvoient une erreur 404 ; ils sont listés dans `catalogue.json` (`produits_retires_du_site`).
