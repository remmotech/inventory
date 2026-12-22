"""
Remmo Inventory icon: an outlined "R" in Remmo's coral, in the style of the Remmo logo.
Generates the website icons, start-up screen, notification icon and in-app logo (the
Android launcher icon comes from make-app-icon.py; skip its launcher part if you re-run this). Run from the project root:

    pip install cairosvg shapely pillow
    python3 resources/icon/make-icons.py
"""
import io
import math
from pathlib import Path

import cairosvg
from PIL import Image
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

CORAL = '#F07569'
WHITE = '#FFFFFF'
ROOT = Path(__file__).resolve().parents[2]
RES = ROOT / 'android/app/src/main/res'


def r_outline(half=75, line=40):
    """The R: outline of a thick, round-ended R (1024 x 1024 drawing, centred)."""
    cx, cy, r = 548, 391, 129
    arc = [(cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a))) for a in range(-90, 91, 3)]
    lines = [
        LineString([(384, 262), (384, 762)]),
        LineString([(384, 262), (548, 262)] + arc + [(384, 520)]),
        LineString([(512, 520), (652, 762)]),
    ]
    body = unary_union([l.buffer(half, quad_segs=32) for l in lines])
    shape = body.difference(body.buffer(-line, quad_segs=32))
    # Centre it in the 1024 square.
    minx, miny, maxx, maxy = shape.bounds
    dx, dy = 512 - (minx + maxx) / 2, 512 - (miny + maxy) / 2
    from shapely.affinity import translate
    return translate(shape, dx, dy)


def path_d(geom, scale=1.0, offset=0.0):
    polys = [geom] if isinstance(geom, Polygon) else list(geom.geoms)
    out = []
    for p in polys:
        for ring in [p.exterior, *p.interiors]:
            out.append('M' + ' L'.join(f'{x * scale + offset:.2f} {y * scale + offset:.2f}' for x, y in ring.coords) + 'Z')
    return ' '.join(out)


R = r_outline()


def svg(size=1024, bg=CORAL, shape='square', mark_scale=1.0, mark=WHITE):
    """shape: square (full bleed), rounded, circle, or none (transparent)."""
    s = size / 1024
    bgs = {
        'square': f'<rect width="{size}" height="{size}" fill="{bg}"/>',
        'rounded': f'<rect width="{size}" height="{size}" rx="{230 * s}" fill="{bg}"/>',
        'circle': f'<circle cx="{size / 2}" cy="{size / 2}" r="{size / 2}" fill="{bg}"/>',
        'none': '',
    }[shape]
    k = s * mark_scale
    off = size / 2 - 512 * k
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}">'
            f'{bgs}<path d="{path_d(R, k, off)}" fill="{mark}" fill-rule="evenodd"/></svg>')


def png(svg_text, path, size):
    path.parent.mkdir(parents=True, exist_ok=True)
    cairosvg.svg2png(bytestring=svg_text.encode(), write_to=str(path), output_width=size, output_height=size)


# ---- Android launcher icons ---------------------------------------------------------------
DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for name, f in DENSITIES.items():
    d = RES / f'mipmap-{name}'
    png(svg(shape='rounded', mark_scale=0.78), d / 'ic_launcher.png', round(48 * f))
    png(svg(shape='circle', mark_scale=0.72), d / 'ic_launcher_round.png', round(48 * f))
    # Adaptive icon foreground: 108dp canvas, mark inside the 66dp safe zone.
    png(svg(shape='none', mark_scale=0.56), d / 'ic_launcher_foreground.png', round(108 * f))

(RES / 'values/ic_launcher_background.xml').write_text(
    f'<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">{CORAL}</color>\n</resources>\n')

adaptive = ('<?xml version="1.0" encoding="utf-8"?>\n'
            '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
            '    <background android:drawable="@color/ic_launcher_background"/>\n'
            '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
            '    <!-- Android 13+ themed icons -->\n'
            '    <monochrome android:drawable="@mipmap/ic_launcher_foreground"/>\n'
            '</adaptive-icon>\n')
for n in ('ic_launcher', 'ic_launcher_round'):
    (RES / f'mipmap-anydpi-v26/{n}.xml').write_text(adaptive)

# ---- Notification icon (white R, Android tints it) -----------------------------------------
(RES / 'drawable/ic_stat_notify.xml').write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<!-- Notification icon: the outlined R (single colour; Android tints it). -->\n'
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
    '    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">\n'
    f'    <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd" android:pathData="{path_d(R, 24 / 1024 * 1.25, 12 - 512 * 24 / 1024 * 1.25)}"/>\n'
    '</vector>\n')

# ---- Start-up screen (coral with the R) ----------------------------------------------------
for f in sorted(RES.glob('drawable*/splash.png')):
    w, h = Image.open(f).size
    m = min(w, h) * 0.32
    mark = Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg(shape='none', mark_scale=1).encode(),
                                                   output_width=int(m), output_height=int(m))))
    img = Image.new('RGB', (w, h), CORAL)
    img.paste(mark, ((w - mark.width) // 2, (h - mark.height) // 2), mark)
    img.save(f)

# ---- Website ---------------------------------------------------------------------------------
pub = ROOT / 'public'
(pub / 'favicon.svg').write_text(svg(shape='rounded', mark_scale=0.8))
png(svg(shape='square', mark_scale=0.72), pub / 'apple-touch-icon.png', 180)
ico = Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg(shape='rounded', mark_scale=0.8).encode(), output_width=256, output_height=256)))
ico.save(pub / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
png(svg(shape='rounded', mark_scale=0.8), pub / 'icon-512.png', 512)
(Path(__file__).parent / 'remmo-inventory-icon.svg').write_text(svg(shape='rounded', mark_scale=0.8))

# ---- In-app logo (React) ---------------------------------------------------------------------
(ROOT / 'resources/js/components/app-logo-icon.tsx').write_text(
    "import type { SVGAttributes } from 'react';\n\n"
    "/** The Remmo Inventory mark: the outlined R (draws in currentColor). Made by resources/icon/make-icons.py. */\n"
    "export default function AppLogoIcon(props: SVGAttributes<SVGElement>) {\n"
    "    return (\n"
    "        <svg {...props} viewBox=\"0 0 1024 1024\" xmlns=\"http://www.w3.org/2000/svg\">\n"
    f"            <path fillRule=\"evenodd\" d=\"{path_d(R, 1.18, 512 - 512 * 1.18)}\" />\n"
    "        </svg>\n"
    "    );\n"
    "}\n")

print('icons written')
