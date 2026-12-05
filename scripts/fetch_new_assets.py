"""Bilder für die Kategorien zelda, switchtop20 und consoles laden.

zelda:       Spiellogo von Zelda Wiki (zeldawiki.wiki, feste Dateinamen in ZELDA_LOGO_FILE), sonst Wikipedia-Titelbild.
switchtop20: Titelbild (Cover) des Wikipedia-Artikels.
consoles:    Titelbild (Foto) des Wikipedia-Artikels.

Alle Bild-URLs kommen aus der MediaWiki-API (prop=pageimages / imageinfo), nichts wird geraten.
Ausgabe: public/assets/<kategorie>/<id>.png (max. 480 px, transparent bleibt erhalten)
Quellen: werden in docs/asset-sources.json ergänzt.
Aufruf:  python scripts/fetch_new_assets.py [--force] [--only=<id> ...] [kategorie ...]
         (ohne --force werden vorhandene Bilder übersprungen)
"""
import io, json, os, sys, time, urllib.error, urllib.parse, urllib.request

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
    "ocarina-of-time-switch-2": "The Legend of Zelda: Ocarina of Time",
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
    "tears-of-the-kingdom": "The Legend of Zelda: Tears of the Kingdom",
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
# Exakte Logo-Dateien auf Zelda Wiki (Namensschema "<Kürzel> English Logo.png",
# per prop=images der jeweiligen Spielseite nachgeschlagen).
ZELDA_LOGO_FILE = {
    "loz": "TLoZ English Logo.png",
    "adventure-of-link": "TAoL English Logo.png",
    "a-link-to-the-past": "ALttP English Logo.png",
    "links-awakening": "LA English Logo.png",
    "ocarina-of-time": "OoT English Logo.png",
    "majoras-mask": "MM English Logo.png",
    "oracle-of-seasons": "OoS English Logo.png",
    "oracle-of-ages": "OoA English Logo.png",
    "four-swords": "FS English Logo.png",
    "wind-waker": "TWW English Logo.png",
    "four-swords-adventures": "FSA English Logo.png",
    "minish-cap": "TMC English Logo.png",
    "twilight-princess": "TP English Logo.png",
    "phantom-hourglass": "PH English Logo.png",
    "spirit-tracks": "ST English Logo.png",
    "skyward-sword": "SS English Logo.png",
    "a-link-between-worlds": "ALBW English Logo.png",
    "tri-force-heroes": "TFH English Logo.png",
    "breath-of-the-wild": "BotW English Logo.png",
    "tears-of-the-kingdom": "TotK English Logo.png",
    "echoes-of-wisdom": "EoW English Logo.png",
    "hyrule-warriors": "HW English Logo.png",
    "age-of-calamity": "AoC English Logo.png",
    "age-of-imprisonment": "AoI English Logo.png",
    "cadence-of-hyrule": "CoH English Logo.png",
    "links-crossbow-training": "LCT English Logo.png",
    "faces-of-evil": "TFoE English Logo.png",
    "wand-of-gamelon": "TWoG English Logo.png",
    "zeldas-adventure": "ZA English Logo.png",
    # Remakes / Neuauflagen: jeweils das Logo dieser Fassung
    "links-awakening-dx": "LADX English Logo.png",
    "links-awakening-2019": "LANS English Logo 2.png",
    "master-quest": "OoT Master Quest English Logo.png",
    "ocarina-of-time-3d": "OoT3D English Logo.png",
    "ocarina-of-time-switch-2": "OoTNS2 English Logo.png",
    "majoras-mask-3d": "MM3D English Logo.png",
    "four-swords-anniversary": "FSAE English Logo.png",
    "wind-waker-hd": "TWWHD English Logo.png",
    "twilight-princess-hd": "TPHD English Logo.png",
    "skyward-sword-hd": "SSHD English Logo.png",
    "hyrule-warriors-legends": "HWL English Logo.png",
    "hyrule-warriors-de": "HWDE English Logo.png",
    # Kein Logo auf Zelda Wiki vorhanden -> Titelbildschirm (zeigt den Schriftzug)
    "bs-zelda": "BSTLoZ Title Screen.jpg",
    "ancient-stone-tablets": "AST Japanese Logo.png",
}

WIKIS = {
    "Zelda Wiki": (ZW, "https://zeldawiki.wiki/wiki/"),
    "Wikipedia": (WP, "https://en.wikipedia.org/wiki/"),
    "Super Mario Wiki": ("https://www.mariowiki.com/api.php", "https://www.mariowiki.com/"),
}

# Feste Dateien, wo das Wikipedia-Titelbild nicht passt
# (Wii-U-Cover statt Switch-Fassung, Logo statt Konsolenfoto, kein Titelbild).
OVERRIDE = {
    "switchtop20/mario-kart-8-deluxe": ("Super Mario Wiki", "MK8 Deluxe - Box art.jpg"),
    "switchtop20/nsmbu-deluxe": ("Super Mario Wiki", "NSMBU Deluxe Boxart.jpg"),
    "switchtop20/super-mario-3d-world": ("Super Mario Wiki", "SM3DWBF Box NA Final.png"),
    "consoles/color-tv-game": ("Wikipedia", "Nintendo Color TV game 6 (Cut out).jpg"),
    "consoles/game-and-watch": ("Wikipedia", "Game-and-watch-ball.png"),
    "consoles/nes-classic": ("Wikipedia", "NCM Konsole mit Controller.jpg"),  # Titelbild zeigt Famicom Mini
    "consoles/switch": ("Wikipedia", "Nintendo-Switch-wJoyCons-BlRd-Standing-FL.jpg"),
    "consoles/switch-2": ("Wikipedia", "Nintendo Switch 2 20250605 HOF4954 RAW-Export.png"),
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
    return json.loads(fetch(url))


def fetch(url, tries=6):
    """GET mit Backoff bei HTTP 429/5xx (Wikimedia drosselt schnell)."""
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or i == tries - 1:
                raise
            wait = int(e.headers.get("Retry-After") or 0) or 5 * (2 ** i)
            print(f"   HTTP {e.code}, warte {wait}s ...")
            time.sleep(min(wait, 120))


def wp_pageimage(title):
    """Infobox-Bild des Wikipedia-Artikels. prop=pageimages liefert nur freie Bilder,
    Spielcover sind aber meist non-free -> Dateiname aus pageprops.page_image,
    URL dann über imageinfo."""
    d = api(WP, action="query", prop="pageprops", ppprop="page_image|page_image_free", titles=title, redirects=1)
    for p in d.get("query", {}).get("pages", []):
        props = p.get("pageprops", {})
        name = props.get("page_image") or props.get("page_image_free")
        if not name:
            continue
        t = "File:" + name.replace("_", " ")
        info = api(WP, action="query", prop="imageinfo", iiprop="url", iiurlwidth=str(MAX_SIDE), titles=t)
        for ip in info.get("query", {}).get("pages", []):
            ii = (ip.get("imageinfo") or [{}])[0]
            src = ii.get("thumburl") or ii.get("url")
            if src:
                return src, "https://en.wikipedia.org/wiki/" + urllib.parse.quote(t.replace(" ", "_")), "Wikipedia"
    return None


def wiki_file(wiki, filename):
    """Holt eine bekannte Datei aus einem Wiki (URL kommt aus imageinfo)."""
    base, pagebase = WIKIS[wiki]
    t = "File:" + filename
    try:
        info = api(base, action="query", prop="imageinfo", iiprop="url", iiurlwidth=str(MAX_SIDE), titles=t)
    except Exception as e:
        print(f"   {wiki} nicht erreichbar:", e)
        return None
    for p in info.get("query", {}).get("pages", []):
        ii = (p.get("imageinfo") or [{}])[0]
        src = ii.get("thumburl") or ii.get("url")
        if src:
            return src, pagebase + urllib.parse.quote(t.replace(" ", "_")), wiki
    print(f"   {t} nicht auf {wiki} gefunden")
    return None


def zw_logo(filename):
    return wiki_file("Zelda Wiki", filename)


def save(url, path):
    data = fetch(url)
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
        if ONLY and fid not in ONLY:
            continue
        if not FORCE and os.path.exists(path) and f"{cat}/{fid}" in sources:
            print(f"== {cat}/{fid} schon vorhanden")
            continue
        found = None
        try:
            if f"{cat}/{fid}" in OVERRIDE:
                found = wiki_file(*OVERRIDE[f"{cat}/{fid}"])
            elif logo and fid in ZELDA_LOGO_FILE:
                found = zw_logo(ZELDA_LOGO_FILE[fid])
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
        time.sleep(1.5)
    json.dump(dict(sorted(sources.items())), open(SOURCES, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    return missing


if __name__ == "__main__":
    FORCE = "--force" in sys.argv
    ONLY = {a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--only=")}  # z. B. --only=switch
    cats = [a for a in sys.argv[1:] if not a.startswith("--")] or ["zelda", "switchtop20", "consoles"]
    todo = {"zelda": (ZELDA, True), "switchtop20": (SWITCHTOP20, False), "consoles": (CONSOLES, False)}
    allmissing = {}
    for c in cats:
        m, logo = todo[c]
        allmissing[c] = run(c, m, logo)
    print("\nFehlend:", json.dumps(allmissing, ensure_ascii=False))
