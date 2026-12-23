"""Builds the map behind the site from open elevation data.

Writes public/relief.jpg (shaded relief of Mount Tamalpais), public/elev.bin
(a coarse elevation grid for the cursor readout, one byte per cell) and
src/map.json (where the image sits and the positions of the labeled places).

Run it only when the map framing changes; the outputs are committed.

    pip install numpy pillow scipy
    python3 scripts/build_map.py

Elevation: Mapzen Terrain Tiles on AWS Open Data (terrarium encoding).
"""
import json, math, os, urllib.request
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, binary_erosion

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CACHE = os.path.join(ROOT, ".cache", "tiles")
TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"

W, H = 1000, 700            # the SVG box the page draws in
ZOOM = 13
PEAK = (37.9291, -122.5778)  # East Peak
PEAK_XY = (620, 290)        # where the peak sits in the SVG box
SPAN_LON = 0.22             # degrees of longitude across the box
PAD = 1.6                   # extra map around the box for zooming and panning
SEA_LEVEL = 0.5             # metres; at or below this is drawn as water
GRID_W = 400                # columns in the elevation grid sent to the browser
PLACES = {
    "Stinson Beach": (37.9005, -122.6444),
    "Muir Woods": (37.8970, -122.5811),
    "Mill Valley": (37.9060, -122.5450),
    "Bolinas": (37.9093, -122.6863),
}


def tile(x, y):
    path = os.path.join(CACHE, f"{ZOOM}_{x}_{y}.png")
    if not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        urllib.request.urlretrieve(TILES.format(z=ZOOM, x=x, y=y), path)
    a = np.asarray(Image.open(path).convert("RGB")).astype(np.float64)
    return a[:, :, 0] * 256 + a[:, :, 1] + a[:, :, 2] / 256 - 32768


def world_px(lat, lon):
    n = 2 ** ZOOM * 256
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def main():
    px, py = world_px(*PEAK)
    scale = SPAN_LON / 360 * 2 ** ZOOM * 256 / W          # tile pixels per SVG unit
    box_x, box_y = -W * (PAD - 1) / 2, -H * (PAD - 1) / 2  # SVG position of the image
    x0 = px - (PEAK_XY[0] - box_x) * scale
    y0 = py - (PEAK_XY[1] - box_y) * scale
    x1, y1 = x0 + W * PAD * scale, y0 + H * PAD * scale
    tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    big = np.vstack([np.hstack([tile(x, y) for x in range(tx0, tx1 + 1)]) for y in range(ty0, ty1 + 1)])
    dem = big[int(y0 - ty0 * 256):int(y1 - ty0 * 256), int(x0 - tx0 * 256):int(x1 - tx0 * 256)]

    smooth = gaussian_filter(dem, 1.5)
    top = float(smooth.max())
    metres_per_px = 40075016 * math.cos(math.radians(PEAK[0])) / (2 ** ZOOM * 256)
    gy, gx = np.gradient(gaussian_filter(dem, 0.9))
    gx, gy = gx / metres_per_px, gy / metres_per_px
    azimuth, altitude = math.radians(315), math.radians(40)
    slope = np.arctan(np.hypot(gx, gy) * 1.6)
    aspect = np.arctan2(-gx, gy)
    shade = np.clip(math.sin(altitude) * np.cos(slope) + math.cos(altitude) * np.sin(slope) * np.cos(azimuth - aspect), 0, 1)

    land = smooth > SEA_LEVEL
    elev_norm = np.clip(smooth / top, 0, 1)
    # Vintage USGS / National Park editorial palette: warm parchment-sage lows,
    # muted redwood/olive-pine slopes, sunlit warm sepia-green ridges.
    s = shade ** 1.35
    r = 112 + s * 106 + elev_norm * 18 - (1 - s) * 34
    g = 128 + s * 98 + elev_norm * 8 - (1 - s) * 28
    b = 102 + s * 84 - elev_norm * 8 - (1 - s) * 24
    rgb = np.stack([r, g, b], -1)

    # Subtle topographic contour lines from real elevation (60m minor, 300m index).
    minor_step = 60.0
    major_step = 300.0
    m_idx = np.floor(smooth / minor_step)
    minor_c = land & ((m_idx != np.roll(m_idx, 1, 0)) | (m_idx != np.roll(m_idx, 1, 1)))
    M_idx = np.floor(smooth / major_step)
    major_c = land & ((M_idx != np.roll(M_idx, 1, 0)) | (M_idx != np.roll(M_idx, 1, 1)))
    rgb[minor_c] = rgb[minor_c] * 0.78 + np.array([92, 66, 44]) * 0.22
    rgb[major_c] = rgb[major_c] * 0.58 + np.array([66, 46, 30]) * 0.42

    # Vintage coastal marine-chart blue for the Pacific & Bay.
    rgb[~land] = (176, 199, 211)
    # Soft coastal water halo just offshore, then crisp slate-blue ink shoreline.
    near_shore = (~land) & (~binary_erosion(~land, iterations=6))
    rgb[near_shore] = rgb[near_shore] * 0.65 + np.array([148, 179, 196]) * 0.35
    shore = land & ~binary_erosion(land, iterations=2)
    rgb[shore] = rgb[shore] * 0.25 + np.array([48, 86, 110]) * 0.75

    image = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    image.thumbnail((2400, 2400), Image.LANCZOS)
    image.save(os.path.join(ROOT, "public", "relief.jpg"), quality=80, optimize=True, progressive=True)

    grid_h = round(GRID_W * dem.shape[0] / dem.shape[1])
    grid = np.asarray(Image.fromarray(np.clip(dem, 0, None).astype(np.float32)).resize((GRID_W, grid_h), Image.BOX))
    grid_top = float(grid.max())

    def svg_xy(lat, lon):
        gx_, gy_ = world_px(lat, lon)
        return [round((gx_ - px) / scale + PEAK_XY[0], 1), round((gy_ - py) / scale + PEAK_XY[1], 1)]

    with open(os.path.join(ROOT, "public", "elev.bin"), "wb") as f:
        f.write(np.round(grid / grid_top * 255).astype(np.uint8).tobytes())

    out = {
        "box": [W, H],
        "image": {"x": round(box_x, 1), "y": round(box_y, 1), "w": round(dem.shape[1] / scale, 1), "h": round(dem.shape[0] / scale, 1)},
        "peak": list(PEAK_XY),
        "places": {name: svg_xy(*ll) for name, ll in PLACES.items()},
        # World-pixel position of SVG (0, 0), world pixels per SVG unit, world size in pixels.
        "geo": {"x0": px - PEAK_XY[0] * scale, "y0": py - PEAK_XY[1] * scale, "scale": scale, "world": 2 ** ZOOM * 256},
        "elev": {"w": GRID_W, "h": grid_h, "maxMetres": round(grid_top, 1)},
    }
    with open(os.path.join(ROOT, "src", "map.json"), "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    print("relief.jpg", image.size, os.path.getsize(os.path.join(ROOT, "public", "relief.jpg")) // 1024, "KB; highest point", round(top), "m")


if __name__ == "__main__":
    main()
