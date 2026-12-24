#!/usr/bin/env python3
"""Writes public/bay.jpg, the wide Bay Area relief the intro zooms in from,
and its position in the page's SVG coordinates (the "bay" key of src/map.json).

Run scripts/build_map.py first: this reads the framing it wrote.
Needs numpy, scipy and Pillow.
"""
import json, math, os, urllib.request
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, binary_erosion

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CACHE = os.path.join(ROOT, ".cache", "tiles")
TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"

ZOOM = 11
CENTER = (37.78, -122.22)   # middle of the Bay
SIZE = (11000, 7000)        # SVG units covered, enough for wide and tall screens
SEA_LEVEL = 0.5
DELTA_LON = -121.86         # east of here everything is drawn as land
PLACES = {
    "San Francisco": (37.7749, -122.4194),
    "Oakland": (37.8044, -122.2712),
    "Berkeley": (37.8715, -122.2730),
    "Richmond": (37.9358, -122.3477),
    "San Leandro": (37.7249, -122.1561),
    "Hayward": (37.6688, -122.0808),
    "Fremont": (37.5485, -121.9886),
    "San Jose": (37.3382, -121.8863),
    "Palo Alto": (37.4419, -122.1430),
    "San Mateo": (37.5630, -122.3255),
    "Half Moon Bay": (37.4636, -122.4286),
    "Marin": (38.0600, -122.6200),
    "Point Reyes": (38.0000, -122.9800),
    "Vallejo": (38.1041, -122.2566),
    "Napa": (38.2975, -122.2869),
    "Walnut Creek": (37.9101, -122.0652),
    "Mt Diablo": (37.8816, -121.9142),
    "Livermore": (37.6819, -121.7680),
}


def tile(x, y):
    path = os.path.join(CACHE, f"{ZOOM}_{x}_{y}.png")
    if not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        urllib.request.urlretrieve(TILES.format(z=ZOOM, x=x, y=y), path)
    a = np.asarray(Image.open(path).convert("RGB")).astype(np.float64)
    return a[:, :, 0] * 256 + a[:, :, 1] + a[:, :, 2] / 256 - 32768


def main():
    path = os.path.join(ROOT, "src", "map.json")
    with open(path) as f:
        m = json.load(f)
    geo = m["geo"]
    down = geo["world"] / (2 ** ZOOM * 256)   # the page's world pixels per pixel at this zoom
    unit = geo["scale"] / down                # pixels at this zoom per SVG unit

    def svg_xy(lat, lon):
        x = (lon + 180) / 360 * geo["world"]
        y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * geo["world"]
        return (x - geo["x0"]) / geo["scale"], (y - geo["y0"]) / geo["scale"]

    cx, cy = svg_xy(*CENTER)
    sx, sy = cx - SIZE[0] / 2, cy - SIZE[1] / 2                       # SVG position of the image
    x0, y0 = (geo["x0"] + sx * geo["scale"]) / down, (geo["y0"] + sy * geo["scale"]) / down
    x1, y1 = x0 + SIZE[0] * unit, y0 + SIZE[1] * unit
    tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    big = np.vstack([np.hstack([tile(x, y) for x in range(tx0, tx1 + 1)]) for y in range(ty0, ty1 + 1)])
    dem = big[int(y0 - ty0 * 256):int(y1 - ty0 * 256), int(x0 - tx0 * 256):int(x1 - tx0 * 256)]

    # Same look as build_map.py, with the relief exaggerated to read from this far out.
    smooth = gaussian_filter(dem, 1.2)
    top = 785.0
    metres_per_px = 40075016 * math.cos(math.radians(CENTER[0])) / (2 ** ZOOM * 256)
    gy, gx = np.gradient(gaussian_filter(dem, 0.8))
    gx, gy = gx / metres_per_px, gy / metres_per_px
    azimuth, altitude = math.radians(315), math.radians(40)
    slope = np.arctan(np.hypot(gx, gy) * 3.2)
    aspect = np.arctan2(-gx, gy)
    shade = np.clip(math.sin(altitude) * np.cos(slope) + math.cos(altitude) * np.sin(slope) * np.cos(azimuth - aspect), 0, 1)

    land = smooth > SEA_LEVEL
    # The Delta's farmed islands sit below sea level; without this they read as open water.
    delta_x = int((svg_xy(CENTER[0], DELTA_LON)[0] - sx) * unit)
    land[:, delta_x:] = True
    elev_norm = np.clip(smooth / top, 0, 1)
    s = shade ** 1.35
    r = 112 + s * 106 + elev_norm * 18 - (1 - s) * 34
    g = 128 + s * 98 + elev_norm * 8 - (1 - s) * 28
    b = 102 + s * 84 - elev_norm * 8 - (1 - s) * 24
    rgb = np.stack([r, g, b], -1)
    rgb[~land] = (176, 199, 211)
    near_shore = (~land) & (~binary_erosion(~land, iterations=3))
    rgb[near_shore] = rgb[near_shore] * 0.65 + np.array([148, 179, 196]) * 0.35
    shore = land & ~binary_erosion(land, iterations=1)
    rgb[shore] = rgb[shore] * 0.25 + np.array([48, 86, 110]) * 0.75

    out = os.path.join(ROOT, "public", "bay.jpg")
    image = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    image.thumbnail((2600, 2600), Image.LANCZOS)
    image.save(out, quality=66, optimize=True, progressive=True)

    m["bay"] = {
        "image": {"x": round(sx, 1), "y": round(sy, 1), "w": SIZE[0], "h": SIZE[1]},
        "places": {name: [round(v, 1) for v in svg_xy(*ll)] for name, ll in PLACES.items()},
    }
    with open(path, "w") as f:
        json.dump(m, f, indent=1)
        f.write("\n")
    print("bay.jpg", image.size, os.path.getsize(out) // 1024, "KB")


if __name__ == "__main__":
    main()
