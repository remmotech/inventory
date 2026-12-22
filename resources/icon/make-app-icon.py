"""
The Android app icon: the Remmo logo (resources/icon/remmo-logo.png, coral on transparent)
on white. Only the launcher icons; the website icons, start-up screen and in-app logo come
from make-icons.py. Run from the project root:

    python3 resources/icon/make-app-icon.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
RES = ROOT / 'android/app/src/main/res'
LOGO = Image.open(Path(__file__).parent / 'remmo-logo.png').convert('RGBA')
WHITE = (255, 255, 255, 255)
SS = 4  # draw big, then shrink: smooth edges


def mark(size: int, scale: float) -> Image.Image:
    """The logo centred on a transparent square, `scale` of its width."""
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    w = round(size * scale)
    logo = LOGO.resize((w, w), Image.LANCZOS)
    canvas.alpha_composite(logo, ((size - w) // 2, (size - w) // 2))
    return canvas


def plate(size: int, shape: str) -> Image.Image:
    big = size * SS
    img = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if shape == 'circle':
        d.ellipse((0, 0, big - 1, big - 1), fill=WHITE)
    else:
        d.rounded_rectangle((0, 0, big - 1, big - 1), radius=round(big * 0.22), fill=WHITE)
    return img.resize((size, size), Image.LANCZOS)


DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

for name, f in DENSITIES.items():
    d = RES / f'mipmap-{name}'
    d.mkdir(parents=True, exist_ok=True)
    size = round(48 * f)

    square = plate(size, 'rounded')
    square.alpha_composite(mark(size, 0.84))
    square.save(d / 'ic_launcher.png')

    round_ = plate(size, 'circle')
    round_.alpha_composite(mark(size, 0.84))
    round_.save(d / 'ic_launcher_round.png')

    # Adaptive icon foreground: 108dp canvas; the logo fills the 66dp safe zone.
    mark(round(108 * f), 0.62).save(d / 'ic_launcher_foreground.png')

(RES / 'values/ic_launcher_background.xml').write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFFFFF</color>\n</resources>\n')

print('app icon written')
