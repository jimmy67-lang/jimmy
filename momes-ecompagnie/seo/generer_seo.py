"""Prépare le référencement naturel (SEO) du nouveau site Shopify de Mômes ECO'mpagnie.

Entrées  : catalogue/catalogue.json (ancien site PrestaShop) et shopify/produits_shopify.csv
Sorties  : seo/produits_shopify_seo.csv   import produits enrichi (handles, titres, descriptions, alt, stock)
           seo/redirections_shopify.csv   redirections 301 ancien site -> Shopify (Contenu > Redirections > Importer)
           seo/a_completer.csv            fiches au texte trop court à enrichir à la main
           seo/rapport_seo.json           chiffres avant / après

Usage : python3 generer_seo.py <dossier momes-ecompagnie>
"""
import collections
import csv
import html
import json
import re
import sys
import unicodedata
from pathlib import Path
from urllib.parse import quote, urlparse

BASE = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
OUT = BASE / "seo"
OUT.mkdir(exist_ok=True)

TITRE_MAX = 60      # Google coupe vers 580 px, soit ~60 caractères
DESC_MIN, DESC_MAX = 110, 158
HANDLE_MAX = 70

UNIVERS = {
    "Éveil bébé": "eveil-bebe", "Jouer et imaginer": "jouer-et-imaginer",
    "Petits mondes": "petits-mondes", "Jeux de société": "jeux-de-societe",
    "Créer": "creer", "Apprendre": "apprendre", "Table de saison": "table-de-saison",
    "Livres": "livres", "Éco-famille": "eco-famille",
}
AGES = {  # id catégorie PrestaShop -> (étiquette Shopify, handle collection, libellé)
    31: ("Âge 0-1 an", "age-0-1-an", "dès la naissance"),
    32: ("Âge 1 an et +", "age-1-an-plus", "dès 1 an"),
    33: ("Âge 2 ans et +", "age-2-ans-plus", "dès 2 ans"),
    34: ("Âge 3 ans et +", "age-3-ans-plus", "dès 3 ans"),
    35: ("Âge 4 ans et +", "age-4-ans-plus", "dès 4 ans"),
    36: ("Âge 6 ans et +", "age-6-ans-plus", "dès 6 ans"),
    37: ("Âge 8 ans et +", "age-8-ans-plus", "dès 8 ans"),
    38: ("Âge 10 ans et +", "age-10-ans-plus", "dès 10 ans"),
}
AGE_PAR_TAG = {v[0]: v[2] for v in AGES.values()}
ORDRE_AGES = [v[0] for v in AGES.values()]
PAGES = {
    "/content/4-a-propos": "/pages/notre-demarche",
    "/content/6-contact": "/pages/contact",
    "/nous-contacter": "/pages/contact",
    "/content/1-livraison": "/policies/shipping-policy",
    "/content/2-mentions-legales": "/policies/legal-notice",
    "/content/3-conditions-generales-de-vente-cgv": "/policies/terms-of-service",
    "/content/12-rgpd": "/policies/privacy-policy",
    "/content/5-paiement-securise": "/policies/terms-of-service",
    "/mon-compte": "/account", "/connexion": "/account/login", "/identite": "/account",
    "/adresses": "/account/addresses", "/historique-commandes": "/account", "/avoirs": "/account",
    "/panier": "/cart", "/commande": "/cart",
    "/marques": "/collections/vendors", "/nouveaux-produits": "/collections/all?sort_by=created-descending",
    "/meilleures-ventes": "/collections/all?sort_by=best-selling", "/promotions": "/collections/all",
    "/reduction": "/collections/all", "/plan-du-site": "/", "/recherche": "/search",
}
# Rubriques dont l'univers majoritaire tombe mal : choix à la main
FORCES = {
    80: "jouer-et-imaginer", 85: "petits-mondes", 86: "petits-mondes", 102: "jouer-et-imaginer",
    93: "apprendre", 158: "apprendre", 118: "creer", 119: "table-de-saison", 126: "livres",
    131: "livres", 125: "eco-famille", 60: "eco-famille", 75: "jouer-et-imaginer",
}
MARQUES_CAT = {22, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 160, 162, 163}
CATEGORIES_GLOBALES = {2: "/", 29: "/collections/all", 159: "/collections/vendors", 30: "/collections/table-de-saison"}


def slugify(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def propre(s):
    s = html.unescape(s or "")
    s = re.sub(r"<[^>]+>", " ", s)
    s = s.replace("\u00a0", " ")
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"\s+([,.])", r"\1", s)
    s = re.sub(r",(?=\S)", ", ", s)
    s = re.sub(r"(?<!\.)\.\.(?!\.)", ".", s)
    s = re.sub(r"(?<=[a-zéèà])\.(?=[A-ZÉÈ][a-zéè])", ". ", s)
    s = re.sub(r"(?<=[a-zéèà])\. ?dès ", ". Dès ", s)
    return s


def couper(s, n, sep=" "):
    """Coupe à n caractères sur une fin de mot, sans laisser de ponctuation pendante."""
    if len(s) <= n:
        return s
    s = s[:n + 1]
    s = s[: s.rfind(sep)] if sep in s else s[:n]
    return s.rstrip(" ,;:–-(")


def resumer(s, n):
    """Raccourcit à n caractères en coupant de préférence sur une virgule ou une fin de phrase."""
    if len(s) <= n:
        return s
    morceau = couper(s, n - 1)
    coupe = max(morceau.rfind(p) for p in (". ", ", ", " : ", "; ", " ! ", " ? "))
    if coupe > n * 0.55:
        return morceau[:coupe].rstrip(" :,;") + "."
    return morceau + "…"


def phrases(texte):
    return [p.strip() for p in re.split(r"(?<=[.!?])\s+", texte) if p.strip()]


def chemin(url):
    return urlparse(url).path


# ---------------------------------------------------------------- données
cat = json.loads((BASE / "catalogue/catalogue.json").read_text(encoding="utf-8"))
produits = {p["id_product"]: p for p in cat["produits"]}
with open(BASE / "shopify/produits_shopify.csv", encoding="utf-8", newline="") as f:
    lecteur = csv.DictReader(f)
    colonnes = list(lecteur.fieldnames)
    lignes = list(lecteur)

# Regroupe les lignes CSV par produit (id = suffixe du handle d'origine)
par_handle = collections.OrderedDict()
for l in lignes:
    par_handle.setdefault(l["Handle"], []).append(l)
id_de = {h: int(h.rsplit("-", 1)[1]) for h in par_handle}
assert len(id_de) == len(produits) and set(id_de.values()) == set(produits), "catalogue et CSV ne correspondent pas"

# ---------------------------------------------------------------- handles
# On reprend le « slug » de l'ancienne URL : il est riche en mots-clés et déjà connu de Google.
nouveaux, pris = {}, set()
for h, pid in id_de.items():
    m = re.search(r"/\d+(?:-\d+)?-([^/]+)\.html$", produits[pid]["url"])
    slug = m.group(1) if m else h
    slug = re.sub(r"-\d{8,14}$", "", slug)          # retire l'EAN collé à la fin
    slug = slugify(slug) or h
    slug = couper(slug, HANDLE_MAX, "-")
    if slug in pris:
        slug = f"{couper(slug, HANDLE_MAX - 6, '-')}-{pid}"
    pris.add(slug)
    nouveaux[h] = slug

# ---------------------------------------------------------------- titres et descriptions
def tags_de(l):
    return [t.strip() for t in l["Tags"].split(",") if t.strip()]


def age_min(tags):
    for t in ORDRE_AGES:
        if t in tags:
            return AGE_PAR_TAG[t]
    return ""


def nom_propre(p):
    n = propre(p["nom"])
    n = re.sub(r"^copy of\s+", "", n, flags=re.I).strip(" –-")
    return n


def titre_seo(p):
    nom, marque = nom_propre(p), propre(p["marque"])
    if marque and slugify(marque) not in slugify(nom) and len(nom) + 3 + len(marque) <= TITRE_MAX:
        return f"{nom} – {marque}"
    return couper(nom, TITRE_MAX)


def desc_seo(p, tags, univers):
    nom, marque = nom_propre(p), propre(p["marque"])
    source = propre(p["description_courte"]) or propre(p["description"])
    corps = ""
    for ph in phrases(source):
        essai = (corps + " " + ph).strip()
        if len(essai) > DESC_MAX - 20:
            break
        corps = essai
    if not corps and source:
        corps = resumer(source, DESC_MAX - 25)
    # Commence par le nom du produit si la description ne le cite pas (évite les doublons)
    mots = [m for m in slugify(nom).split("-") if len(m) > 3][:3]
    if not mots or not all(m in slugify(corps) for m in mots[:2]):
        corps = f"{nom} : {corps[0].lower() + corps[1:] if corps else ''}".rstrip(" :")
    if not corps.endswith((".", "!", "?", "…")):
        corps += "."
    age = age_min(tags)
    ajouts = []
    if age and age.split()[-1] not in corps:
        ajouts.append(f"{age[0].upper() + age[1:]}.")
    if marque and slugify(marque) not in slugify(corps):
        ajouts.append(f"Marque {marque}.")
    ajouts.append("Boutique éthique à Strasbourg.")
    for a in ajouts:
        if len(corps) + 1 + len(a) <= DESC_MAX:
            corps += " " + a
    corps = resumer(corps, DESC_MAX)
    return corps


titres = {h: titre_seo(produits[id_de[h]]) for h in par_handle}
# Titres en double : on ajoute la référence ou l'identifiant
compte = collections.Counter(titres.values())
for h, t in titres.items():
    if compte[t] > 1:
        p = produits[id_de[h]]
        suffixe = f" ({propre(p['reference'])})" if p["reference"] and len(propre(p["reference"])) < 20 else f" (n°{id_de[h]})"
        titres[h] = couper(t, TITRE_MAX - len(suffixe)) + suffixe
compte = collections.Counter(titres.values())
for h, t in titres.items():
    if compte[t] > 1:
        suffixe = f" n°{id_de[h]}"
        titres[h] = couper(t, TITRE_MAX - len(suffixe)) + suffixe

descs = {}
for h, ls in par_handle.items():
    descs[h] = desc_seo(produits[id_de[h]], tags_de(ls[0]), ls[0]["Type"])
compte = collections.Counter(descs.values())
for h, d in descs.items():
    if compte[d] > 1:
        nom = nom_propre(produits[id_de[h]])
        d2 = f"{nom}. {d}" if not d.startswith(nom) else d
        if d2 == d or len(d2) > DESC_MAX:
            d2 = resumer(f"{nom}. {d}", DESC_MAX)
        descs[h] = d2
compte = collections.Counter(descs.values())
for h, d in descs.items():
    if compte[d] > 1:
        suffixe = f" Réf. {id_de[h]}."
        descs[h] = couper(d, DESC_MAX - len(suffixe)) + suffixe


# ---------------------------------------------------------------- enrichissement des fiches trop courtes
# Uniquement à partir des informations déjà connues (description, caractéristiques, univers, âge, marque) :
# aucune caractéristique n'est inventée.
PHRASES_UNIVERS = {
    "Éveil bébé": [
        "Un jouet d'éveil simple et naturel, choisi pour accompagner les premières découvertes de bébé : toucher, écouter, saisir, faire rouler.",
        "Sélectionné pour l'éveil des tout-petits, il se prend en main facilement et éveille les sens en douceur, sans plastique superflu.",
    ],
    "Jouer et imaginer": [
        "Un jouet durable, sans piles ni écran, qui laisse toute la place au jeu libre et à l'imagination, seul ou à plusieurs.",
        "Un classique du jeu libre : solide, beau et fait pour durer, il se transmet d'un enfant à l'autre.",
    ],
    "Petits mondes": [
        "À associer aux autres figurines, maisons et décors de nos petits mondes pour inventer des histoires sans fin.",
        "Une pièce de plus pour construire son petit monde : ferme, forêt, château ou maison de poupée, l'enfant invente ses propres scènes.",
    ],
    "Table de saison": [
        "Idéal pour composer une table de saison dans l'esprit Steiner-Waldorf, au fil des fêtes et des saisons, ou pour jouer et raconter des histoires.",
        "Un élément apprécié des tables de saison Steiner-Waldorf : on le met en scène avec des trésors de la nature, des tissus et des bougies.",
    ],
    "Créer": [
        "Du matériel créatif naturel pour fabriquer de ses mains, à la maison ou à l'école, dans l'esprit des ateliers Steiner-Waldorf.",
        "Une fourniture de qualité pour les loisirs créatifs : couture de poupées, feutrage, bricolage ou décoration de la table de saison.",
    ],
    "Apprendre": [
        "Un jeu pour apprendre en manipulant : observer, comparer, expérimenter, dans l'esprit des pédagogies actives comme Montessori.",
        "Un objet qui éveille la curiosité et invite l'enfant à comprendre le monde par l'expérience.",
    ],
    "Livres": [
        "Un livre choisi pour la qualité de son texte et de ses illustrations, à lire ensemble ou seul selon l'âge.",
    ],
    "Éco-famille": [
        "Un produit durable et naturel pour le quotidien de la famille.",
    ],
}
CARS_PROSE = ("Composition", "Contenu", "Dimensions", "Origine", "Entretien")


def phrase_car(p):
    """Résume en une phrase les caractéristiques connues (matière, origine)."""
    c = {k: propre(v) for k, v in p["caracteristiques"].items()}
    morceaux = []
    if c.get("Composition"):
        compo = re.sub(r"[.\s]*conforme.*$", "", c["Composition"], flags=re.I).rstrip(" .,")
        morceaux.append(f"Matières : {compo[0].lower() + compo[1:]}")
    if c.get("Origine"):
        morceaux.append(f"fabrication : {c['Origine']}")
    if re.search(r"EN ?71", c.get("Composition", "")):
        morceaux.append("conforme à la norme jouet européenne EN71")
    if not morceaux:
        return ""
    texte = " ; ".join(morceaux) + "."
    return texte[0].upper() + texte[1:]


def corps_enrichi(p, univers, tags, marque):
    lead = propre(p["description_courte"]) or nom_propre(p)
    lead = lead[0].upper() + lead[1:]
    if not lead.endswith((".", "!", "?", "…")):
        lead = lead.rstrip(" .") + "."
    suite = propre(p["description"])
    variantes = PHRASES_UNIVERS.get(univers, [])
    para = [lead + (" " + suite if suite and suite not in lead else "")]
    deux = []
    if variantes:
        deux.append(variantes[p["id_product"] % len(variantes)])
    age = age_min(tags)
    if age:
        deux.append(f"Conseillé {age}." if age != "dès la naissance" else "Convient dès la naissance.")
    car = phrase_car(p)
    if car:
        deux.append(car)
    if marque:
        deux.append(f"Une référence {marque}, disponible en ligne et dans notre boutique du 10 rue Lothaire à Strasbourg.")
    else:
        deux.append("Disponible en ligne et dans notre boutique du 10 rue Lothaire à Strasbourg.")
    return "<p>" + html.escape(para[0], quote=False) + "</p><p>" + html.escape(" ".join(deux), quote=False) + "</p>"


# Fiches dont la description d'origine est fausse (copiée d'un autre produit)
CORRECTIONS = {
    1730: "Joseph, santon de Noël en bois peint à la main, pour la crèche.",
}
for pid, texte in CORRECTIONS.items():
    if pid in produits:
        produits[pid]["description_courte"] = texte
        produits[pid]["description_courte_html"] = f"<p>{texte}</p>"

# ---------------------------------------------------------------- CSV produits enrichi
extra = ["Variant Inventory Tracker", "Variant Inventory Qty"]
colonnes_out = colonnes[:colonnes.index("Variant Inventory Policy")] + extra + colonnes[colonnes.index("Variant Inventory Policy"):]
sortie, a_completer = [], []
nb_rupture_publies = 0
nb_enrichies = 0
for h, ls in par_handle.items():
    p = produits[id_de[h]]
    nom, marque = nom_propre(p), propre(p["marque"])
    rupture = "Rupture de stock" in tags_de(ls[0])
    texte = propre(p["description_courte"]) + " " + propre(p["description"])
    trop_court = len(texte.strip()) < 250
    n_img = 0
    for i, l in enumerate(ls):
        l = dict(l)
        l["Handle"] = nouveaux[h]
        if i == 0:
            l["Title"] = nom
            if trop_court and l["Type"] != "Divers":
                ul = re.search(r"<ul>.*</ul>", l["Body (HTML)"], flags=re.S)
                l["Body (HTML)"] = corps_enrichi(p, l["Type"], tags_de(l), marque) + (ul.group(0) if ul else "")
                nb_enrichies += 1
            l["SEO Title"] = titres[h]
            l["SEO Description"] = descs[h]
            # Produit épuisé : reste en ligne (page conservée dans Google) mais n'est pas achetable
            if rupture and l["Status"] == "draft":
                l["Status"] = "active"
                nb_rupture_publies += 1
        if l["Image Src"]:
            n_img += 1
            base_alt = f"{nom} – {marque}" if marque and slugify(marque) not in slugify(nom) else nom
            opt = l.get("Option1 Value", "")
            if opt and opt != "Default Title":
                base_alt += f", {opt}"
            base_alt = couper(base_alt, 110)
            l["Image Alt Text"] = base_alt if n_img == 1 else f"{base_alt} – photo {n_img}"
        if l.get("Variant Price"):  # ligne de variante
            l["Variant Inventory Tracker"] = "shopify" if rupture else ""
            l["Variant Inventory Qty"] = "0" if rupture else ""
            l["Variant Inventory Policy"] = "deny"
        sortie.append(l)
    if trop_court:
        a_completer.append({"handle": nouveaux[h], "nom": nom, "marque": marque,
                            "univers": ls[0]["Type"], "caracteres_de_texte": len(texte.strip()),
                            "texte_enrichi": "oui" if ls[0]["Type"] != "Divers" else "non (produit technique)",
                            "ancienne_url": p["url"]})

with open(OUT / "produits_shopify_seo.csv", "w", encoding="utf-8", newline="") as f:
    w = csv.DictWriter(f, fieldnames=colonnes_out)
    w.writeheader()
    w.writerows(sortie)

with open(OUT / "a_completer.csv", "w", encoding="utf-8-sig", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(a_completer[0]), delimiter=";")
    w.writeheader()
    w.writerows(sorted(a_completer, key=lambda r: r["caracteres_de_texte"]))

# ---------------------------------------------------------------- redirections 301
redir = collections.OrderedDict()


def ajoute(de, vers):
    de = de.rstrip("/") or "/"
    if de != "/" and de != vers and de not in redir:
        redir[de] = vers


# Produits : ancienne URL + variantes « /id-slug.html » sous toutes les catégories connues
for h, pid in id_de.items():
    p = produits[pid]
    vers = f"/products/{nouveaux[h]}"
    ancien = chemin(p["url"])
    ajoute(ancien, vers)
    # PrestaShop sert aussi la fiche sous /accueil/ (liens de la page d'accueil)
    ajoute("/accueil/" + ancien.rsplit("/", 1)[1], vers)

# Catégories : âge -> collection d'âge, marque -> page marque, sinon l'univers majoritaire
type_de_pid = {id_de[h]: ls[0]["Type"] for h, ls in par_handle.items()}
noms_marques = {}
for c in cat["categories"]:
    vers = None
    if c["id"] in CATEGORIES_GLOBALES:
        vers = CATEGORIES_GLOBALES[c["id"]]
    elif c["id"] in FORCES:
        vers = f"/collections/{FORCES[c['id']]}"
    elif c["id"] in AGES:
        vers = f"/collections/{AGES[c['id']][1]}"
    else:
        types = collections.Counter(type_de_pid[i] for i in c["produits"] if i in type_de_pid and type_de_pid[i] in UNIVERS)
        if c["id"] in MARQUES_CAT:  # rubriques « Par marque »
            marques = collections.Counter(produits[i]["marque"] for i in c["produits"] if i in produits)
            if marques:
                m = marques.most_common(1)[0][0]
                vers = f"/collections/vendors?q={quote(m)}"
        if not vers and types:
            vers = f"/collections/{UNIVERS[types.most_common(1)[0][0]]}"
        if not vers:
            vers = "/collections/all"
    ajoute(chemin(c["url"]), vers)

# Pages marques PrestaShop (/brand/ID-slug)
for p in produits.values():
    if p["marque_url"]:
        ajoute(chemin(p["marque_url"]), f"/collections/vendors?q={quote(propre(p['marque']))}")

# Pages fixes
for de, vers in PAGES.items():
    ajoute(de, vers)

# Anciens produits retirés (erreur 404 aujourd'hui) : vers l'univers Éco-famille (couches, hygiène)
for u in cat["produits_retires_du_site"]:
    ajoute(chemin(u), "/collections/eco-famille")

with open(OUT / "redirections_shopify.csv", "w", encoding="utf-8", newline="") as f:
    w = csv.writer(f)
    w.writerow(["Redirect from", "Redirect to"])
    w.writerows(redir.items())

# ---------------------------------------------------------------- rapport
def stats_avant():
    P = cat["produits"]
    t = [propre(p["meta_title"]) for p in P]
    d = [propre(p["meta_description"]) for p in P]
    return {
        "titres_trop_longs": sum(len(x) > TITRE_MAX for x in t),
        "titres_en_double": sum(v for v in collections.Counter(t).values() if v > 1),
        "descriptions_trop_longues": sum(len(x) > DESC_MAX for x in d),
        "descriptions_trop_courtes": sum(len(x) < 70 for x in d),
        "descriptions_en_double": sum(v for v in collections.Counter(d).values() if v > 1),
    }


def stats_apres():
    t, d = list(titres.values()), list(descs.values())
    return {
        "titres_trop_longs": sum(len(x) > TITRE_MAX for x in t),
        "titres_en_double": sum(v for v in collections.Counter(t).values() if v > 1),
        "descriptions_trop_longues": sum(len(x) > DESC_MAX for x in d),
        "descriptions_trop_courtes": sum(len(x) < 70 for x in d),
        "descriptions_en_double": sum(v for v in collections.Counter(d).values() if v > 1),
    }


rapport = {
    "produits": len(par_handle),
    "lignes_csv": len(sortie),
    "avant": stats_avant(),
    "apres": stats_apres(),
    "produits_epuises_gardes_en_ligne": nb_rupture_publies,
    "redirections": len(redir),
    "fiches_a_completer": len(a_completer),
    "fiches_enrichies": nb_enrichies,
    "images_avec_alt": sum(1 for l in sortie if l["Image Src"] and l["Image Alt Text"]),
}
(OUT / "rapport_seo.json").write_text(json.dumps(rapport, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(rapport, ensure_ascii=False, indent=2))
