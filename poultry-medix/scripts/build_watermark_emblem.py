"""Builds the document-watermark emblem: the PoultryMedix bird as a dark-green monochrome silhouette.

At ~8% opacity the original emblem's pale greens, oranges and blues vanish, while the dark wordmark
stays readable. This turns every coloured pixel into the wordmark's dark green (#274c35) and keeps the
white details (the ring around the cross, the leaf vein, the eye) transparent, so the bird reads as a
stencil exactly as strong as the "PoultryMedix" wordmark next to it.

Output is a palette PNG whose 256 palette entries all share that one colour (only the alpha differs),
so it is monochrome by construction (tests/docWatermark.test.js reads the PLTE chunk to check it).

Input:  public/images/logo-emblem-512.png
Output: public/images/logo-emblem-watermark.png  (copy it to the Android app's assets as well)

Run: python scripts/build_watermark_emblem.py
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "public" / "images" / "logo-emblem-512.png"
OUT = ROOT / "public" / "images" / "logo-emblem-watermark.png"
TINT = (0x27, 0x4C, 0x35)  # same dark green as the wordmark's "Poultry" (src/lib/docWatermark.js)


def silhouette_alpha(r, g, b, a):
    """Opaque for coloured pixels, transparent for white / background (sRGB luminance curve)."""
    lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    first = 1.6 * (a / 255) - 1.5 * lum
    first = min(1.0, max(0.0, first))
    out = min(1.0, max(0.0, 3 * first - 0.3))
    return round(out * 255)


def main():
    src = Image.open(SRC).convert("RGBA")
    raw = src.tobytes()
    alpha = [silhouette_alpha(*raw[i:i + 4]) for i in range(0, len(raw), 4)]
    out = Image.new("P", src.size)
    out.putpalette(list(TINT) * 256)
    out.putdata(alpha)  # palette index == alpha value
    out.save(OUT, optimize=True, transparency=bytes(range(256)))
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
