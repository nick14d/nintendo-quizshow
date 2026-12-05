"""Bilder für die Kategorien zelda, switchtop20 und consoles laden.

zelda:       Spiellogo von Zelda Wiki (zeldawiki.wiki, Dateisuche "<Titel> logo"), sonst Wikipedia-Titelbild.
switchtop20: Titelbild (Cover) des Wikipedia-Artikels.
consoles:    Titelbild (Foto) des Wikipedia-Artikels.

Alle Bild-URLs kommen aus der MediaWiki-API (prop=pageimages / imageinfo), nichts wird geraten.
Ausgabe: public/assets/<kategorie>/<id>.png (max. 480 px, transparent bleibt erhalten)
Quellen: werden in docs/asset-sources.json ergänzt.
Aufruf:  python scripts/fetch_new_assets.py [kategorie ...]
"""
import io, json, os, sys, time, urllib.parse, urllib.request

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "assets")
SOURCES = os.path.join(ROOT, "docs", "asset-sources.json")
UA = {"User-Agent": "letztes-herz-quiz-asset-fetch/1.0 (private fan quiz)"}
WP = "https://en.wikipedia.org/w/api.php"
ZW = "https://zeldawiki.wiki/w/api.php"
MAX_SIDE = 480

# id -> Wikipedia-Artikel (Zelda Wiki nutzt denselben Titel für die Logo-Suche)
ZELDA = {
    "loz": "The Legend of Zelda (video game)",
    "adventure-of-link": "Zelda II: The Adventure of Link",
    "a-link-to-the-past": "The Legend of Zelda: A Link to the Past",
    "links-awakening": "The Legend of Zelda: Link's Awakening",
    "links-awakening-dx": "The Legend of Zelda: Link's Awakening",
    "links-awakening-2019": "The Legend of Zelda: Link's Awakening (2019 video game)",
    "ocarina-of-time": "The Legend of Zelda: Ocarina of Time",
    "master-quest": "The Legend of Zelda: Ocarina of Time Master Quest",
    "ocarina-of-time-3d": "The Legend of Zelda: Ocarina of Time 3D",
    "majoras-mask": "The Legend of Zelda: Majora's Mask",
    "majoras-mask-3d": "The Legend of Zelda: Majora's Mask 3D",
    "oracle-of-seasons": "The Legend of Zelda: Oracle of Seasons and Oracle of Ages",
    "oracle-of-ages": "The Legend of Zelda: Oracle of Seasons and Oracle of Ages",
    "four-swords": "The Legend of Zelda: Four Swords",
    "four-swords-anniversary": "The Legend of Zelda: Four Swords",
    "wind-waker": "The Legend of Zelda: The Wind Waker",
    "wind-waker-hd": "The Legend of Zelda: The Wind Waker HD",
    "four-swords-adventures": "The Legend of Zelda: Four Swords Adventures",
    "minish-cap": "The Legend of Zelda: The Minish Cap",
    "twilight-princess": "The Legend of Zelda: Twilight Princess",
    "twilight-princess-hd": "The Legend of Zelda: Twilight Princess HD",
    "phantom-hourglass": "The Legend of Zelda: Phantom Hourglass",
    "spirit-tracks": "The Legend of Zelda: Spirit Tracks",
    "skyward-sword": "The Legend of Zelda: Skyward Sword",
    "skyward-sword-hd": "The Legend of Zelda: Skyward Sword HD",
    "a-link-between-worlds": "The Legend of Zelda: A Link Between Worlds",
    "tri-force-heroes": "The Legend of Zelda: Tri Force Heroes",
    "breath-of-the-wild": "The Legend of Zelda: Breath of the Wild",
    "botw-switch-2": "The Legend of Zelda: Breath of the Wild",
    "tears-of-the-kingdom": "The Legend of Zelda: Tears of the Kingdom",
    "totk-switch-2": "The Legend of Zelda: Tears of the Kingdom",
    "echoes-of-wisdom": "The Legend of Zelda: Echoes of Wisdom",
    "hyrule-warriors": "Hyrule Warriors",
    "hyrule-warriors-legends": "Hyrule Warriors",
    "hyrule-warriors-de": "Hyrule Warriors",
    "age-of-calamity": "Hyrule Warriors: Age of Calamity",
    "age-of-imprisonment": "Hyrule Warriors: Age of Imprisonment",
    "cadence-of-hyrule": "Cadence of Hyrule",
    "links-crossbow-training": "Link's Crossbow Training",
    "faces-of-evil": "Link: The Faces of Evil",
    "wand-of-gamelon": "Zelda: The Wand of Gamelon",
    "zeldas-adventure": "Zelda's Adventure",
    "bs-zelda": "BS The Legend of Zelda",
    "ancient-stone-tablets": "BS Zelda no Densetsu Inishie no Sekiban",
}
# Logo-Suchbegriff auf Zelda Wiki, falls abweichend vom Spieltitel
ZELDA_LOGO_QUERY = {
    "loz": "The Legend of Zelda logo",
    "oracle-of-seasons": "Oracle of Seasons logo",
    "oracle-of-ages": "Oracle of Ages logo",
    "ancient-stone-tablets": "Ancient Stone Tablets logo",
    "links-awakening": "Link's Awakening logo",
    "links-awakening-dx": "Link's Awakening DX logo",
    "links-awakening-2019": "Link's Awakening Nintendo Switch logo",
    "master-quest": "Master Quest logo",
    "ocarina-of-time-3d": "Ocarina of Time 3D logo",
    "majoras-mask-3d": "Majora's Mask 3D logo",
    "four-swords-anniversary": "Four Swords Anniversary Edition logo",
    "wind-waker-hd": "The Wind Waker HD logo",
    "twilight-princess-hd": "Twilight Princess HD logo",
    "skyward-sword-hd": "Skyward Sword HD logo",
    "botw-switch-2": "Breath of the Wild Nintendo Switch 2 Edition logo",
    "totk-switch-2": "Tears of the Kingdom Nintendo Switch 2 Edition logo",
    "hyrule-warriors-legends": "Hyrule Warriors Legends logo",
    "hyrule-warriors-de": "Hyrule Warriors Definitive Edition logo",
}

SWITCHTOP20 = {
    "mario-kart-8-deluxe": "Mario Kart 8 Deluxe",
    "animal-crossing-new-horizons": "Animal Crossing: New Horizons",
    "smash-ultimate": "Super Smash Bros. Ultimate",
    "breath-of-the-wild": "The Legend of Zelda: Breath of the Wild",
    "super-mario-odyssey": "Super Mario Odyssey",
    "pokemon-scarlet-violet": "Pokémon Scarlet and Violet",
    "pokemon-sword-shield": "Pokémon Sword and Shield",
    "tears-of-the-kingdom": "The Legend of Zelda: Tears of the Kingdom",
    "super-mario-party": "Super Mario Party",
    "nsmbu-deluxe": "New Super Mario Bros. U",
    "switch-sports": "Nintendo Switch Sports",
    "super-mario-bros-wonder": "Super Mario Bros. Wonder",
    "ring-fit-adventure": "Ring Fit Adventure",
    "pokemon-lets-go": "Pokémon: Let's Go, Pikachu! and Let's Go, Eevee!",
    "pokemon-bdsp": "Pokémon Brilliant Diamond and Shining Pearl",
    "pokemon-legends-arceus": "Pokémon Legends: Arceus",
    "luigis-mansion-3": "Luigi's Mansion 3",
    "mario-party-superstars": "Mario Party Superstars",
    "splatoon-2": "Splatoon 2",
    "super-mario-3d-world": "Super Mario 3D World",
}

CONSOLES = {
    "color-tv-game": "Color TV-Game",
    "game-and-watch": "Game & Watch",
    "nes": "Nintendo Entertainment System",
    "game-boy": "Game Boy",
    "snes": "Super Nintendo Entertainment System",
    "virtual-boy": "Virtual Boy",
    "nintendo-64": "Nintendo 64",
    "game-boy-color": "Game Boy Color",
    "pokemon-mini": "Pokémon Mini",
    "game-boy-advance": "Game Boy Advance",
    "gamecube": "GameCube",
    "nintendo-ds": "Nintendo DS",
    "wii": "Wii",
    "nintendo-3ds": "Nintendo 3DS",
    "wii-u": "Wii U",
    "nes-classic": "NES Classic Edition",
    "switch": "Nintendo Switch",
    "snes-classic": "Super NES Classic Edition",
    "switch-2": "Nintendo Switch 2",
}


def api(base, **params):
    params.update(format="json", formatversion="2")
    url = base + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def wp_pageimage(title):
    d = api(WP, action="query", prop="pageimages", piprop="original|name", titles=title, redirects=1)
    for p in d.get("query", {}).get("pages", []):
        if "original" in p:
            return p["original"]["source"], "https://en.wikipedia.org/wiki/File:" + p.get("pageimage", "").replace(" ", "_"), "Wikipedia"
    return None


def zw_logo(query):
    """Sucht auf Zelda Wiki im Datei-Namensraum nach einem Logo (PNG/SVG)."""
    try:
        d = api(ZW, action="query", list="search", srnamespace="6", srsearch=query, srlimit="10")
    except Exception as e:
        print("   Zelda Wiki nicht erreichbar:", e)
        return None
    for hit in d.get("query", {}).get("search", []):
        t = hit["title"]
        low = t.lower()
        if "logo" not in low or not (low.endswith(".png") or low.endswith(".svg")):
            continue
        info = api(ZW, action="query", prop="imageinfo", iiprop="url", iiurlwidth=str(MAX_SIDE), titles=t)
        for p in info.get("query", {}).get("pages", []):
            ii = (p.get("imageinfo") or [{}])[0]
            src = ii.get("thumburl") or ii.get("url")
            if src:
                return src, "https://zeldawiki.wiki/wiki/" + urllib.parse.quote(t.replace(" ", "_")), "Zelda Wiki"
    return None


def save(url, path):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    img = Image.open(io.BytesIO(data))
    img = img.convert("RGBA")
    img.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, "PNG", optimize=True)


def run(cat, mapping, logo=False):
    sources = json.load(open(SOURCES, encoding="utf-8")) if os.path.exists(SOURCES) else {}
    missing = []
    for fid, title in mapping.items():
        path = os.path.join(OUT, cat, fid + ".png")
        found = None
        try:
            if logo:
                found = zw_logo(ZELDA_LOGO_QUERY.get(fid, title.replace("The Legend of Zelda: ", "") + " logo"))
            if not found:
                found = wp_pageimage(title)
        except Exception as e:
            print(f"!! {cat}/{fid}: {e}")
        if not found:
            print(f"-- {cat}/{fid}: kein Bild gefunden ({title})")
            missing.append(fid)
            continue
        src, page, wiki = found
        try:
            save(src, path)
            sources[f"{cat}/{fid}"] = {"file": page, "image": src, "wiki": wiki}
            print(f"ok {cat}/{fid} <- {wiki}")
        except Exception as e:
            print(f"!! {cat}/{fid}: Download/Konvertierung fehlgeschlagen: {e}")
            missing.append(fid)
        time.sleep(0.4)
    json.dump(dict(sorted(sources.items())), open(SOURCES, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    return missing


if __name__ == "__main__":
    cats = sys.argv[1:] or ["zelda", "switchtop20", "consoles"]
    todo = {"zelda": (ZELDA, True), "switchtop20": (SWITCHTOP20, False), "consoles": (CONSOLES, False)}
    allmissing = {}
    for c in cats:
        m, logo = todo[c]
        allmissing[c] = run(c, m, logo)
    print("\nFehlend:", json.dumps(allmissing, ensure_ascii=False))
