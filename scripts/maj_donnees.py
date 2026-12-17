import json
import urllib.request
from datetime import UTC, date, datetime
from pathlib import Path

GRIST = "https://tsosi.getgrist.com/api/docs/4WYdUs4vNqzY/tables/Institutions/records"
ROR = "https://api.ror.org/v2/organizations/"
SITE = Path(__file__).resolve().parent.parent / "site"
BASES = ["WoS", "Scopus"]
LICENSE = "https://creativecommons.org/publicdomain/zero/1.0/"


def get(url):
    with urllib.request.urlopen(url, timeout=60) as resp:
        return json.load(resp)


def coordinates(u):
    if u.get("lat") is not None and u.get("lon") is not None:
        return float(u["lat"]), float(u["lon"])
    if u.get("ror"):
        try:
            geo = get(ROR + u["ror"].rstrip("/").rsplit("/", 1)[-1])["locations"][0]["geonames_details"]
            return geo["lat"], geo["lng"]
        except (OSError, LookupError, ValueError) as e:
            print(f"ROR illisible pour {u.get('name')} : {e}")
    return None


def problems(u, coords):
    if not (u.get("name") and u.get("country")):
        yield "name ou country manquant"
    if u.get("database") not in BASES:
        yield f"base « {u.get('database')} » inconnue"
    if u.get("source_url") and not u["source_url"].startswith(("http://", "https://")):
        yield "URL de source invalide"
    if not coords:
        yield "pas de coordonnées : renseigner ror, ou lat et lon"


def main():
    rows = []
    for record in get(GRIST)["records"]:
        u = record["fields"]
        coords = coordinates(u)
        issues = list(problems(u, coords))
        if issues:
            print(f"ignorée : {u.get('name')} ({', '.join(issues)})")
            continue
        rows.append({
            "nom": u["name"], "pays": u["country"], "base": u["database"],
            "fin_acces": datetime.fromtimestamp(u["access_end_date"], UTC).date().isoformat() if u["access_end_date"] else "",
            "source_url": u.get("source_url") or "",
            "remplacement": (u.get("replacement") or ["L"])[1:],
            "ror": u.get("ror") or "", "lat": coords[0], "lon": coords[1],
        })
    if not rows:
        raise SystemExit("Aucun établissement publiable dans Grist")

    target = SITE / "etablissements.json"
    content = {"license": LICENSE, "etablissements": rows}
    if target.exists() and json.loads(target.read_text(encoding="utf-8")).items() >= content.items():
        print(f"{len(rows)} départs, aucun changement")
        return
    payload = {"updated": date.today().isoformat(), **content}
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(rows)} départs écrits dans {target}")


if __name__ == "__main__":
    main()
