"""Download quiz images from Super Mario Wiki / SmashWiki via the MediaWiki API.

Every image URL comes from prop=imageinfo; nothing is guessed.
Output: ../assets/<category>/<id>.png and ../assets/sources.json
"""
import io, json, os, sys, time, urllib.parse, urllib.request

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")
UA = {"User-Agent": "quizshow-asset-fetch/1.0"}
WIKIS = {
    "mw": ("https://www.mariowiki.com/api.php", "Super Mario Wiki"),
    "sw": ("https://www.ssbwiki.com/api.php", "SmashWiki"),
}
MAX_SIDE = 320

# id -> list of candidate file names (first existing PNG wins)
MK8DX = {
    "mario": "Mario", "luigi": "Luigi", "peach": "Peach", "daisy": "Daisy", "rosalina": "Rosalina",
    "tanooki-mario": "Tanooki Mario", "cat-peach": "Cat Peach", "yoshi": "Yoshi", "toad": "Toad",
    "koopa-troopa": "Koopa Troopa", "shy-guy": "Shy Guy", "lakitu": "Lakitu", "toadette": "Toadette",
    "king-boo": "King Boo", "baby-mario": "Baby Mario", "baby-luigi": "Baby Luigi", "baby-peach": "Baby Peach",
    "baby-daisy": "Baby Daisy", "baby-rosalina": "Baby Rosalina", "metal-mario": "Metal Mario",
    "pink-gold-peach": "Pink Gold Peach", "wario": "Wario", "waluigi": "Waluigi", "donkey-kong": "DK",
    "bowser": "Bowser", "dry-bones": "Dry Bones", "dry-bowser": "Dry Bowser", "lemmy": "Lemmy",
    "larry": "Larry", "wendy": "Wendy", "ludwig": "Ludwig", "iggy": "Iggy", "roy": "Roy", "morton": "Morton",
    "inkling-girl": "Female Inkling", "inkling-boy": "Male Inkling", "link": "Link",
    "villager-male": "Male Villager", "villager-female": "Female Villager", "isabelle": "Isabelle",
    "petey-piranha": "Petey Piranha", "wiggler": "Wiggler", "kamek": "Kamek", "diddy-kong": "Diddy Kong",
    "funky-kong": "Funky Kong", "pauline": "Pauline", "peachette": "Peachette",
}
MK8DX_FILES = {k: [f"MK8DX {v} Icon.png"] for k, v in MK8DX.items()}
# not in the MK8DX_*_Icon set: icons used in the MK8DX roster table of the article
MK8DX_FILES["bowser-jr"] = ["MK8 Bowser Jr Icon.png"]
MK8DX_FILES["mii"] = ["Mii MK8.png"]
MK8DX_FILES["birdo"] = ["MK8D Birdo Icon.png"]

# from the driver gallery on the "Mario Kart World" article
MKWORLD_FILES = {k: [v] for k, v in {
    "mario": "MarioMKworld.png", "luigi": "LuigiMKworld.png", "peach": "PeachMKworld.png",
    "daisy": "DaisyMKworld.png", "rosalina": "RosalinaMKworld.png", "pauline": "PaulineMKworld.png",
    "yoshi": "YoshiMKworld.png", "birdo": "Birdomkworld.png", "toad": "ToadMKworld.png",
    "toadette": "Toadettemkworld.png", "koopa-troopa": "KoopaMKworld.png", "shy-guy": "Shyguymkworld.png",
    "lakitu": "Lakitumkworld.png", "wario": "WarioMKworld.png", "waluigi": "WaluigiMKworld.png",
    "donkey-kong": "Dkmkworld.png", "bowser": "BowserMKworld.png", "bowser-jr": "Bowserjrmkworld.png",
    "king-boo": "Kingboomkworld.png", "baby-mario": "Babymariomkworld.png",
    "baby-luigi": "Babyluigimkworld.png", "baby-peach": "Babypeachmkworld.png",
    "baby-daisy": "Babydaisymkworld.png", "baby-rosalina": "Babyrosalinamkworld.png",
    "goomba": "MKworld Goomba.png", "wiggler": "MKWorld Wiggler.png", "dry-bones": "MK NS2 Dry Bones.png",
    "hammer-bro": "Hammerbromkworld.png", "nabbit": "Nabbitmkworld.png",
    "piranha-plant": "MKWorld Piranha Plant Racer.png", "sidestepper": "Mario Kart World Sidestepper.png",
    "monty-mole": "Montymolemkworld.png", "stingby": "Stingby MKWorld Select.png",
    "penguin": "PenguinSelect.png", "cheep-cheep": "Mario Kart World Cheep Cheep.png",
    "cow": "Cow MKWorld Select.png", "para-biddybud": "Bbmkworld.png", "pokey": "Pokey MKWorld Select.png",
    "snowman": "SnowmanSelect.png", "cataquack": "Cataquackmkworld.png",
    "chargin-chuck": "Chargin' Chuck MKWorld Select.png", "coin-coffer": "Coin Coffer MKWorld Select.png",
    "conkdor": "MKWorld Conkdor icon.png", "dolphin": "Dolphin MKWorld Select.png",
    "fish-bone": "MKWorld Fishbone Select.png", "peepa": "Peepa MKWorld Select.png",
    "pianta": "Mario Kart World Pianta.png", "rocky-wrench": "Mario Kart World Rocky Wrench.png",
    "spike": "Spikemkworld.png", "swoop": "Swoop MKWorld Select.png",
}.items()}

SMASH = {
    "mario": "Mario", "donkey-kong": "Donkey Kong", "link": "Link", "samus": "Samus", "dark-samus": "Dark Samus",
    "yoshi": "Yoshi", "kirby": "Kirby", "fox": "Fox", "pikachu": "Pikachu", "luigi": "Luigi", "ness": "Ness",
    "captain-falcon": "Captain Falcon", "jigglypuff": "Jigglypuff", "peach": "Peach", "daisy": "Daisy",
    "bowser": "Bowser", "ice-climbers": "Ice Climbers", "sheik": "Sheik", "zelda": "Zelda",
    "dr-mario": "Dr. Mario", "pichu": "Pichu", "falco": "Falco", "marth": "Marth", "lucina": "Lucina",
    "young-link": "Young Link", "ganondorf": "Ganondorf", "mewtwo": "Mewtwo", "roy": "Roy", "chrom": "Chrom",
    "mr-game-and-watch": "Mr. Game & Watch", "meta-knight": "Meta Knight", "pit": "Pit", "dark-pit": "Dark Pit",
    "zero-suit-samus": "Zero Suit Samus", "wario": "Wario", "snake": "Snake", "ike": "Ike",
    "pokemon-trainer": "Pokémon Trainer", "diddy-kong": "Diddy Kong", "lucas": "Lucas", "sonic": "Sonic",
    "king-dedede": "King Dedede", "olimar": "Olimar", "lucario": "Lucario", "rob": "R.O.B.",
    "toon-link": "Toon Link", "wolf": "Wolf", "villager": "Villager", "mega-man": "Mega Man",
    "wii-fit-trainer": "Wii Fit Trainer", "rosalina-and-luma": "Rosalina & Luma", "little-mac": "Little Mac",
    "greninja": "Greninja", "mii-brawler": "Mii Brawler", "mii-swordfighter": "Mii Swordfighter",
    "mii-gunner": "Mii Gunner", "palutena": "Palutena", "pac-man": "Pac-Man", "robin": "Robin",
    "shulk": "Shulk", "bowser-jr": "Bowser Jr.", "duck-hunt": "Duck Hunt", "ryu": "Ryu", "ken": "Ken",
    "cloud": "Cloud", "corrin": "Corrin", "bayonetta": "Bayonetta", "inkling": "Inkling", "ridley": "Ridley",
    "simon": "Simon", "richter": "Richter", "king-k-rool": "King K. Rool", "isabelle": "Isabelle",
    "incineroar": "Incineroar", "piranha-plant": "Piranha Plant", "joker": "Joker", "hero": "Hero",
    "banjo-and-kazooie": "Banjo & Kazooie", "terry": "Terry", "byleth": "Byleth", "min-min": "Min Min",
    "steve": "Steve", "sephiroth": "Sephiroth", "pyra-mythra": "Pyra and Mythra", "kazuya": "Kazuya",
    "sora": "Sora",
}
SMASH_FILES = {k: [f"{v} SSBU.png"] for k, v in SMASH.items()}
SMASH_FILES["pyra-mythra"] = ["Pyra and Mythra SSBU.png", "Pyra & Mythra SSBU.png", "Pyra Mythra SSBU.png"]

POWERUP_FILES = {k: [v] if isinstance(v, str) else v for k, v in {
    "super-mushroom": "NSMBW Super Mushroom Artwork.png",
    "1-up-mushroom": "PN 2024 1-Up Mushroom Artwork.png",
    "fire-flower": "NSMBU Fire Flower Artwork.png",
    "super-star": "NSMBU Super Star Artwork.png",
    "super-leaf": "Super Leaf Artwork - Super Mario 3D World.png",
    "tanooki-suit": "Tanooki Mario SMB3 art.png",
    "frog-suit": [],  # no transparent artwork found
    "hammer-suit": [],  # no transparent artwork found
    "p-wing": "SM3DL P-Wing.png",
    "goombas-shoe": "Goomba's Shoe artwork.png",
    "cape-feather": "MK8 Deluxe Art - Cape Feather.png",
    "p-balloon": [],  # only 16px sprites / jpg on the wiki
    "mini-mushroom": "NSMBU Mini Mushroom Artwork.png",
    "mega-mushroom": "Mega Mushroom - MTUS.png",
    "blue-shell-nsmb": "ShellNSMB.png",
    "poison-mushroom": "SMP Poison Mushroom.png",
    "propeller-mushroom": "NSMBW Propeller Mushroom Artwork.png",
    "ice-flower": "New Super Mario Bros. U Deluxe Ice Flower.png",
    "penguin-suit": "Penguinsuit.png",
    "super-acorn": "New Super Mario Bros. U Deluxe Super Acorn.png",
    "p-acorn": "New Super Mario Bros. U Deluxe P-Acorn.png",
    "gold-flower": "GoldFlower.png",
    "super-bell": "Super Bell Artwork - Super Mario 3D World.png",
    "lucky-bell": "Lucky Bell.png",
    "double-cherry": "Double Cherry Artwork - Super Mario 3D World.png",
    "boomerang-flower": "SM3DW Boomerang Flower Artwork.png",
    "super-crown": "SuperCrownNSMBUDeluxe.png",
    "bee-mushroom": "SMG+SMG2BeeMushroom.png",
    "boo-mushroom": "SMG+SMG2BooMushroom.png",
    "spring-mushroom": "SMG+SMG2SpringMushroom.png",
    "rock-mushroom": "SMG+SMG2RockMushroom.png",
    "cloud-flower": "SMG+SMG2CloudFlower.png",
    "rainbow-star": "SMG+SMG2RainbowStar.png",
    "red-star": "SMG Asset Model Red Star.png",
    "life-mushroom": "SMG+SMG2LifeMushroom.png",
    "spin-drill": "SpinDrill.png",
    "wing-cap": "WingCap SM64.png",
    "metal-cap": "SMO Metal Mario Cap.png",
    "vanish-cap": "SM64 Vanish Cap.png",
    "superball-flower": "SML Superball Flower Artwork.png",
    "carrot": [],  # only non-transparent scans / 16px sprite on the wiki
    "elephant-fruit": "SMBW Elephant Fruit.png",
    "bubble-flower": "SMBW Bubble Flower.png",
    "drill-mushroom": "SMBW Drill Mushroom.png",
    "wonder-flower": "SMBW Wonder Flower.png",
    "power-star": "Captain toad powerstar.png",
    "power-moon": "SMO Power Moon Yellow.png",
    "coin": "NSMBU Coin Artwork.png",
    "p-switch": "P-Switch NSMB2.png",
    "pow-block": "NSMBW POW Block Artwork.png",
    # Mario Kart items: MK8 / MK8 Deluxe item icons
    "green-shell": "GreenShellMK8.png",
    "red-shell": "RedShellMK8.png",
    "spiny-shell": "SpinyShellMK8.png",
    "banana": "BananaMK8.png",
    "bob-omb": "Bob-ombMK8.png",
    "bullet-bill": "BulletBillMK8.png",
    "lightning": "LightningBoltMK8.png",
    "blooper": "BlooperMK8.png",
    "super-horn": "SuperHornMK8.png",
    "golden-mushroom": "GoldenMushroomMK8.png",
}.items()}

CATEGORIES = [
    ("mk8dx", "mw", MK8DX_FILES),
    ("mkworld", "mw", MKWORLD_FILES),
    ("smash", "sw", SMASH_FILES),
    ("powerups", "mw", POWERUP_FILES),
]


def get(url, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
                return r.read()
        except Exception as e:  # network hiccup: back off and retry
            if i == tries - 1:
                raise
            time.sleep(2 * (i + 1))


def imageinfo(wiki, files):
    """Return {requested name: info dict or None}."""
    api = WIKIS[wiki][0]
    out = {}
    for i in range(0, len(files), 40):
        chunk = files[i:i + 40]
        q = dict(action="query", titles="|".join("File:" + f for f in chunk), prop="imageinfo",
                 iiprop="url|mime|size", redirects=1, format="json")
        r = json.loads(get(api + "?" + urllib.parse.urlencode(q)))["query"]
        norm = {n["from"]: n["to"] for n in r.get("normalized", [])}
        redir = {n["from"]: n["to"] for n in r.get("redirects", [])}
        pages = {p["title"]: p for p in r["pages"].values()}
        for f in chunk:
            t = "File:" + f
            t = norm.get(t, t)
            t = redir.get(t, t)
            p = pages.get(t)
            out[f] = p["imageinfo"][0] if p and "imageinfo" in p else None
        time.sleep(0.3)
    return out


def process(data):
    im = Image.open(io.BytesIO(data))
    im.load()
    im = im.convert("RGBA")
    bbox = im.getchannel("A").getbbox()
    if bbox:
        im = im.crop(bbox)
    w, h = im.size
    if max(w, h) > MAX_SIDE:
        s = MAX_SIDE / max(w, h)
        im = im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)
    has_alpha = im.getchannel("A").getextrema()[0] < 255
    return im, has_alpha


def main():
    only = set(sys.argv[1:])
    src_path = os.path.join(ASSETS, "sources.json")
    sources = json.load(open(src_path, encoding="utf8")) if os.path.exists(src_path) else {}
    missing = set(sources.pop("missing", []))
    notes = []
    for cat, wiki, table in CATEGORIES:
        if only and cat not in only:
            continue
        os.makedirs(os.path.join(ASSETS, cat), exist_ok=True)
        allnames = sorted({f for c in table.values() for f in c})
        info = imageinfo(wiki, allnames)
        for id_, cands in table.items():
            key = f"{cat}/{id_}"
            hit = next(((f, info[f]) for f in cands if info.get(f) and info[f].get("mime") == "image/png"), None)
            if not hit:
                missing.add(key); sources.pop(key, None)
                print("MISSING", key, cands)
                continue
            fname, ii = hit
            data = get(ii["url"])
            time.sleep(0.3)
            im, has_alpha = process(data)
            if not has_alpha:
                notes.append(f"{key}: kein transparenter Hintergrund ({fname})")
            im.save(os.path.join(ASSETS, cat, id_ + ".png"), optimize=True)
            sources[key] = {"file": ii["descriptionurl"], "image": ii["url"], "wiki": WIKIS[wiki][1]}
            missing.discard(key)
            print("ok", key, fname, im.size)
    out = dict(sorted(sources.items()))
    out["missing"] = sorted(missing)
    json.dump(out, open(src_path, "w", encoding="utf8"), ensure_ascii=False, indent=2)
    for n in notes:
        print("NOTE", n)


if __name__ == "__main__":
    main()
