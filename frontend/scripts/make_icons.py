"""One-off: generates the PWA icons into frontend/public/. Re-run if the design changes;
the output PNGs are what's actually used, this script isn't part of the build."""
from pathlib import Path
from PIL import Image, ImageDraw

BG = (11, 17, 32)       # --bg
BOX = (52, 211, 153)    # --accent
TAPE = (6, 24, 19)       # dark tape, reads on the accent box

OUT = Path(__file__).resolve().parent.parent / "public"


def draw_icon(size: int) -> Image.Image:
    img = Image.new("RGB", (size, size), BG)
    d = ImageDraw.Draw(img)

    m = size * 0.22  # margin: keeps the box inside a maskable-safe center area
    box = (m, m, size - m, size - m)
    r = size * 0.08
    d.rounded_rectangle(box, radius=r, fill=BOX)

    tape_w = size * 0.1
    cx = size / 2
    d.rectangle((cx - tape_w / 2, m, cx + tape_w / 2, size - m), fill=TAPE)

    top_y = m + (size - 2 * m) * 0.28
    d.rectangle((m, top_y - tape_w / 2, size - m, top_y + tape_w / 2), fill=TAPE)

    return img


def main():
    OUT.mkdir(exist_ok=True)
    draw_icon(512).save(OUT / "icon-512.png")
    draw_icon(192).save(OUT / "icon-192.png")
    draw_icon(180).save(OUT / "apple-touch-icon.png")
    print("wrote icon-512.png, icon-192.png, apple-touch-icon.png")


if __name__ == "__main__":
    main()
