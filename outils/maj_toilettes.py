#!/usr/bin/env python3
"""Régénère toilettes.json (toilettes publiques de l'Eurométropole de Strasbourg).

Sources (données ouvertes) :
- Eurométropole de Strasbourg, data.strasbourg.eu : « toilette_publique » et « lieux_toilettes_publiques ».
  La Ville indique que ces sanitaires publics sont à accès gratuit.
- OpenStreetMap (© contributeurs OpenStreetMap, ODbL) via Overpass : amenity=toilets, avec fee=yes/no.

Usage : python3 outils/maj_toilettes.py [--local DOSSIER]   (écrit toilettes.json à la racine)
"""
import json, math, re, sys, urllib.parse, urllib.request

ODS = "https://data.strasbourg.eu/api/explore/v2.1/catalog/datasets/{}/exports/json"
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
BBOX = (48.48, 7.65, 48.66, 7.86)  # Eurométropole
JOURS = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"]


LOCAL = sys.argv[sys.argv.index("--local") + 1] if "--local" in sys.argv else None


def get(url, data=None, local=None):
    """Télécharge du JSON (3 essais). Avec --local DOSSIER, lit DOSSIER/<local>.json à la place."""
    if LOCAL and local:
        with open(f"{LOCAL}/{local}.json", encoding="utf-8") as f:
            return json.load(f)
    for essai in range(3):
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": "spots-maj-toilettes"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)
        except Exception:
            if essai == 2:
                raise
            __import__("time").sleep(3)


def dist(a, b):
    k = math.pi / 180
    x = (b["lng"] - a["lng"]) * k * math.cos((a["lat"] + b["lat"]) / 2 * k)
    y = (b["lat"] - a["lat"]) * k
    return 6371000 * math.hypot(x, y)


def horaires_lieu(periods):
    """Résume les horaires quand ils sont identiques tous les jours."""
    try:
        p = json.loads(periods or "[]")
    except ValueError:
        return None
    if not p:
        return None
    if p[0].get("alwaysOpen"):
        return "24h/24"
    sch = p[0].get("schedules") or []
    plages = {(s.get("startHour"), s.get("endHour")) for s in sch}
    if len(sch) >= 7 and len(plages) == 1:
        a, b = plages.pop()
        return f"{a.replace(':00', 'h').replace(':', 'h')} – {b.replace(':00', 'h').replace(':', 'h')}"
    return None


def nom_fr(raw):
    m = re.search(r'"fr_FR":\s*"((?:[^"\\]|\\.)*)', raw or "")
    return json.loads(f'"{m.group(1)}"') if m else (raw or "Toilettes publiques")


def main():
    out = []
    # 1) Liste officielle (Eurométropole) : gratuites.
    for t in get(ODS.format("toilette_publique"), local="toilette_publique"):
        if t.get("etat") not in (None, "en fonction") or not t.get("geo_point_2d"):
            continue
        nom = (t.get("nom_tp") or "").strip()
        nom = re.sub(r"^TP\s+", "", nom)
        out.append({
            "nom": f"Toilettes publiques {nom}".strip() if not nom.lower().startswith(("parking", "toilettes")) else nom[:1].upper() + nom[1:],
            "lat": round(t["geo_point_2d"]["lat"], 6), "lng": round(t["geo_point_2d"]["lon"], 6),
            "payant": False, "pmr": {"oui": True, "non": False}.get((t.get("acces_pmr") or "").lower()),
            "horaires": t.get("horaire"), "type": t.get("type_tp"), "source": "ems",
        })
    # 2) Fiches « lieux » de la Ville (adresse, horaires) : complètent ou ajoutent.
    for l in get(ODS.format("lieux_toilettes_publiques"), local="lieux_toilettes_publiques"):
        g = l.get("point_geo")
        if not g:
            continue
        e = {"nom": nom_fr(l.get("name")), "lat": round(g["lat"], 6), "lng": round(g["lon"], 6), "payant": False,
             "pmr": True if l.get("accessforwheelchair") == 1 else None, "horaires": horaires_lieu(l.get("periods")),
             "adresse": (l.get("address") or "").replace(" France", "").strip() or None, "source": "ems"}
        proche = min(out, key=lambda o: dist(o, e), default=None)
        if proche and dist(proche, e) < 40:
            for k in ("adresse", "horaires", "pmr"):
                if proche.get(k) in (None, "") and e.get(k) is not None:
                    proche[k] = e[k]
        else:
            out.append(e)
    # 3) OpenStreetMap : toilettes ouvertes au public, payantes ou non.
    q = f'[out:json][timeout:90];nwr["amenity"="toilets"]({",".join(map(str, BBOX))});out center tags;'
    osm = None
    for url in OVERPASS:
        try:
            osm = get(url, urllib.parse.urlencode({"data": q}).encode(), local="osm")
            break
        except Exception as ex:  # serveur suivant
            print("Overpass indisponible :", url, ex, file=sys.stderr)
    for el in (osm or {}).get("elements", []):
        tg = el.get("tags", {})
        if tg.get("access") in ("private", "customers", "no", "permit", "permissive_customers"):
            continue
        lat, lng = el.get("lat") or el.get("center", {}).get("lat"), el.get("lon") or el.get("center", {}).get("lon")
        if lat is None:
            continue
        fee = tg.get("fee")
        e = {"nom": tg.get("name") or "Toilettes publiques", "lat": round(lat, 6), "lng": round(lng, 6),
             "payant": True if fee == "yes" else False if fee == "no" else None,
             "pmr": {"yes": True, "no": False, "limited": None}.get(tg.get("wheelchair")),
             "horaires": "24h/24" if tg.get("opening_hours") == "24/7" else tg.get("opening_hours"), "source": "osm"}
        proche = min(out, key=lambda o: dist(o, e), default=None)
        if proche and dist(proche, e) < 40:
            if proche["source"] == "osm":
                continue
            for k in ("horaires", "pmr"):
                if proche.get(k) is None and e.get(k) is not None:
                    proche[k] = e[k]
            continue
        out.append(e)
    for i, e in enumerate(sorted(out, key=lambda o: (o["lat"], o["lng"]))):
        e["id"] = f"wc{i + 1}"
    out.sort(key=lambda o: o["id"])
    with open("toilettes.json", "w", encoding="utf-8") as f:
        json.dump({"maj": __import__("datetime").date.today().isoformat(), "toilettes": out}, f, ensure_ascii=False, separators=(",", ":"))
    print(len(out), "toilettes :",
          sum(o["payant"] is False for o in out), "gratuites,", sum(o["payant"] is True for o in out), "payantes,",
          sum(o["payant"] is None for o in out), "prix inconnu")


if __name__ == "__main__":
    main()
