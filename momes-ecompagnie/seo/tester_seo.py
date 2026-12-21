"""Tests automatiques des fichiers SEO avant import dans Shopify.

Usage : python3 tester_seo.py <dossier momes-ecompagnie>
Code de sortie 0 si tout passe, 1 sinon.
"""
import collections
import csv
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

BASE = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
COLLECTIONS = {
    "all", "vendors", "eveil-bebe", "jouer-et-imaginer", "petits-mondes", "jeux-de-societe", "creer",
    "apprendre", "table-de-saison", "livres", "eco-famille", "age-0-1-an", "age-1-an-plus",
    "age-2-ans-plus", "age-3-ans-plus", "age-4-ans-plus", "age-6-ans-plus", "age-8-ans-plus", "age-10-ans-plus",
}
PAGES = {"notre-demarche", "boutique-strasbourg", "contact"}

echecs, total = [], 0


def test(nom, ok, detail=""):
    global total
    total += 1
    print(("OK    " if ok else "ÉCHEC ") + nom + (f" — {detail}" if detail and not ok else ""))
    if not ok:
        echecs.append(nom)


def lire(p):
    with open(p, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


orig = lire(BASE / "shopify/produits_shopify.csv")
seo = lire(BASE / "seo/produits_shopify_seo.csv")
cat = json.loads((BASE / "catalogue/catalogue.json").read_text(encoding="utf-8"))
prods = [r for r in seo if r["Title"]]
handles = [r["Handle"] for r in prods]

# ---------- import produits
test("même nombre de lignes que l'import d'origine", len(seo) == len(orig), f"{len(seo)} contre {len(orig)}")
test("1 012 produits", len(prods) == cat["nb_produits"], str(len(prods)))
test("handles uniques", len(set(handles)) == len(handles))
test("handles valides (a-z, 0-9, tirets, ≤ 70)", all(re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", h) and len(h) <= 70 for h in handles),
     str([h for h in handles if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", h)][:5]))
test("chaque ligne d'image/variante suit un produit", all(r["Handle"] in set(handles) for r in seo))
test("Type et Tags inchangés (collections automatiques)",
     all(a["Type"] == b["Type"] and a["Tags"] == b["Tags"] for a, b in zip(orig, seo)))
test("images inchangées", [r["Image Src"] for r in orig] == [r["Image Src"] for r in seo])
test("prix inchangés", [r["Variant Price"] for r in orig] == [r["Variant Price"] for r in seo])
t = [r["SEO Title"] for r in prods]
d = [r["SEO Description"] for r in prods]
test("titre SEO présent et ≤ 60 caractères", all(0 < len(x) <= 60 for x in t), str([x for x in t if not 0 < len(x) <= 60][:3]))
test("titres SEO uniques", len(set(t)) == len(t), str([k for k, v in collections.Counter(t).items() if v > 1][:3]))
test("description SEO entre 70 et 160 caractères", all(70 <= len(x) <= 160 for x in d),
     str([(len(x), x) for x in d if not 70 <= len(x) <= 160][:3]))
test("descriptions SEO uniques", len(set(d)) == len(d), str([k for k, v in collections.Counter(d).items() if v > 1][:3]))
test("pas de HTML ni d'entité dans titres et descriptions", not any(re.search(r"[<>]|&\w+;", x) for x in t + d))
test("toutes les images ont un texte alternatif ≤ 125", all(r["Image Alt Text"] and len(r["Image Alt Text"]) <= 125 for r in seo if r["Image Src"]))
test("statuts valides", all(r["Status"] in ("active", "draft", "archived") for r in prods))
rupt = [r for r in seo if r["Variant Price"] and r["Variant Inventory Tracker"] == "shopify"]
test("produits épuisés suivis en stock à 0 et non commandables",
     all(r["Variant Inventory Qty"] == "0" and r["Variant Inventory Policy"] == "deny" for r in rupt) and len(rupt) >= 303, str(len(rupt)))

a_comp = list(csv.DictReader(open(BASE / "seo/a_completer.csv", encoding="utf-8-sig"), delimiter=";"))
par_h = {r["Handle"]: r for r in prods}
courts = [a["handle"] for a in a_comp if a["texte_enrichi"] == "oui"
          and len(re.sub(r"<[^>]+>", " ", re.sub(r"<ul>.*</ul>", "", par_h[a["handle"]]["Body (HTML)"], flags=re.S)).strip()) < 250]
test("fiches enrichies : au moins 250 caractères de texte", not courts and len(a_comp) >= 170, str(courts[:5]))

# ---------- redirections
red = lire(BASE / "seo/redirections_shopify.csv")
de = [r["Redirect from"] for r in red]
test("redirections : en-têtes Shopify", list(red[0].keys()) == ["Redirect from", "Redirect to"])
test("redirections : chemins relatifs commençant par /", all(x.startswith("/") and "://" not in x for x in de))
test("redirections : pas de doublon", len(set(de)) == len(de))
test("redirections : pas de chaîne ni de boucle", not (set(de) & {urlparse(r["Redirect to"]).path for r in red}))
test("redirections : ≤ 100 000 (limite Shopify)", len(red) <= 100000)
cibles_ko = []
for r in red:
    p = urlparse(r["Redirect to"]).path
    if p.startswith("/products/") and p[10:] not in set(handles):
        cibles_ko.append(r["Redirect to"])
    elif p.startswith("/collections/") and p[13:] not in COLLECTIONS:
        cibles_ko.append(r["Redirect to"])
    elif p.startswith("/pages/") and p[7:] not in PAGES:
        cibles_ko.append(r["Redirect to"])
test("redirections : toutes les cibles existent", not cibles_ko, str(cibles_ko[:5]))
anciennes = {urlparse(p["url"]).path for p in cat["produits"]} | {urlparse(c["url"]).path for c in cat["categories"]}
test("chaque ancienne fiche et catégorie a sa redirection", anciennes <= set(de), str(list(anciennes - set(de))[:5]))
prod_par_old = {urlparse(p["url"]).path: p for p in cat["produits"]}
cible = {r["Redirect from"]: r["Redirect to"] for r in red}
mauvais = [u for u, p in prod_par_old.items() if not cible[u].startswith("/products/")]
test("les fiches produits pointent vers une fiche produit (pas l'accueil)", not mauvais, str(mauvais[:3]))

print(f"\n{total - len(echecs)}/{total} tests réussis")
sys.exit(1 if echecs else 0)
