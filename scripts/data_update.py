import json
import re
import time
import urllib.error
import urllib.request
from datetime import UTC, date, datetime
from pathlib import Path

GRIST = "https://tsosi.getgrist.com/api/docs/4WYdUs4vNqzY/tables/Institutions/records"
ROR = "https://api.ror.org/v2/organizations/"
TSOSI = "https://tsosi.org/api/entities/"
SITE = Path(__file__).resolve().parent.parent / "site"
DATABASES = ["WoS", "Scopus"]
# Trailing alias in a name, e.g. "Dutch Research Council (NWO)": the name field only keeps the full name
ALIAS = re.compile(r"\s*\([A-Z0-9][A-Z0-9&.\-]{1,11}\)\s*$")
DEPARTURE_FIELDS = ["database", "access_end_date", "source_url", "replacement"]
LICENSE = "https://creativecommons.org/publicdomain/zero/1.0/"
DATE_MODIFIED = re.compile(r'("dateModified":\s*)"\d{4}-\d{2}-\d{2}"')


def full_name(name):
    return ALIAS.sub("", name).strip() or name


def is_included(u):
    """Only the rows marked "included" in Grist are published (a Toggle column, or a Text one holding "true")."""
    value = u.get("included")
    return value is True or (isinstance(value, str) and value.strip().lower() == "true")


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
            print(f"ROR unreadable for {u.get('name')}: {e}")
    return None


def tsosi_get(url, attempts=5):
    """get() that waits and retries when TSOSI rate-limits (429) or is overloaded (503)."""
    for attempt in range(attempts):
        try:
            return get(url)
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503) or attempt == attempts - 1:
                raise
            wait = e.headers.get("Retry-After", "")
            time.sleep(min(int(wait) if wait.isdigit() else 2 ** (attempt + 1), 60))


def tsosi_entity(ror):
    """TSOSI entity of an institution (link and logo), None if TSOSI does not know it.

    Raises OSError if the API is unreachable, so that an outage is not mistaken for an absence."""
    ident = ror.rstrip("/").rsplit("/", 1)[-1]
    try:
        data = tsosi_get(f"{TSOSI}{ident}?format=json")  # redirects to /api/entities/T...
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise
    ids = {i.get("registry"): i.get("value") for i in data.get("identifiers", [])}
    if not ids.get("tsosi"):
        return None
    return {"tsosi": f"https://tsosi.org/entities/{ids['tsosi']}", "logo": data.get("logo") or None}


def problems(u, coords):
    if not (u.get("name") and u.get("country")):
        yield "name or country missing"
    if u.get("database") not in DATABASES:
        yield f"unknown database \"{u.get('database')}\""
    if u.get("source_url") and not u["source_url"].startswith(("http://", "https://")):
        yield "invalid source URL"
    if not coords:
        yield "no coordinates: provide a ror, or lat and lon"


def group_by_institution(rows):
    """One item per institution (unique ROR), with its departures (one per database) in a list."""
    institutions = {}
    for row in rows:
        departure = {k: row.pop(k) for k in DEPARTURE_FIELDS}
        institution = institutions.setdefault(row["ror"] or row["name"], {**row, "departures": []})
        if any(d["database"] == departure["database"] for d in institution["departures"]):
            print(f"ignored duplicate: {row['name']} / {departure['database']}")
            continue
        institution["departures"].append(departure)
    for institution in institutions.values():
        institution["departures"].sort(key=lambda d: d["access_end_date"] or "9999")
    return list(institutions.values())


def main():
    target = SITE / "institutions.json"
    previous = {}  # tsosi and logo already known by ROR, reused if the TSOSI API is down
    if target.exists():
        for r in json.loads(target.read_text(encoding="utf-8"))["institutions"]:
            if r.get("ror") and r.get("tsosi"):
                previous[r["ror"]] = {"tsosi": r["tsosi"], "logo": r.get("logo")}
    entities = {}  # one request per institution, even if it has several departures

    rows = []
    for record in get(GRIST)["records"]:
        u = record["fields"]
        if not is_included(u):
            print(f"not included: {u.get('name')}")
            continue
        coords = coordinates(u)
        issues = list(problems(u, coords))
        if issues:
            print(f"ignored: {u.get('name')} ({', '.join(issues)})")
            continue
        rows.append({
            "name": full_name(u["name"]), "country": u["country"], "database": u["database"],
            "access_end_date": datetime.fromtimestamp(u["access_end_date"], UTC).date().isoformat() if u["access_end_date"] else "",
            "source_url": u.get("source_url") or "",
            "replacement": (u.get("replacement") or ["L"])[1:],
            "ror": u.get("ror") or "", "lat": coords[0], "lon": coords[1],
            "logo": None,
        })
        ror = rows[-1]["ror"]
        if ror:
            if ror not in entities:
                time.sleep(0.5)  # go easy on the TSOSI API
                try:
                    entities[ror] = tsosi_entity(ror)
                except (OSError, ValueError) as e:
                    print(f"TSOSI unreachable for {u['name']}: {e}")
                    entities[ror] = previous.get(ror)
            if entities[ror]:
                rows[-1].update(entities[ror])
    if not rows:
        raise SystemExit("No publishable institution in Grist")

    institutions = group_by_institution(rows)
    content = {"license": LICENSE, "institutions": institutions}
    if target.exists() and json.loads(target.read_text(encoding="utf-8")).items() >= content.items():
        print(f"{len(institutions)} institutions, {len(rows)} departures, no change")
        return
    today = date.today().isoformat()
    payload = {"updated": today, **content}
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(institutions)} institutions, {len(rows)} departures written to {target}")
    update_date_modified(today)


def update_date_modified(day):
    """Puts the date of the data change in the JSON-LD of the page ("dateModified" of the Dataset)."""
    page = SITE / "index.html"
    html = page.read_text(encoding="utf-8")
    new, count = DATE_MODIFIED.subn(rf'\g<1>"{day}"', html)
    if count != 1:
        print(f'"dateModified" found {count} times in {page.name} instead of once: not updated')
        return
    page.write_text(new, encoding="utf-8", newline="")


if __name__ == "__main__":
    main()
