#!/usr/bin/env python3
"""Centre every piece image on its canvas, so a piece sits in the middle of its square.

Piece art usually stands on a baseline near the bottom of the image (a pawn's visible
centre is ~66% down), which makes pieces look low on the board. This moves each image's
visible pixels (alpha > 24) so their bounding box is centred both ways, keeping the canvas
size. Run it on a folder of imagesets after adding or redrawing a piece set:

    python3 scripts/center-pieces.py App/Resources/Assets.xcassets/Pieces
"""
import sys
from pathlib import Path

from PIL import Image


def centre(path: Path) -> tuple[int, int]:
    im = Image.open(path).convert("RGBA")
    w, h = im.size
    box = im.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox()
    if box is None:
        return 0, 0
    dx = round(w / 2 - (box[0] + box[2]) / 2)
    dy = round(h / 2 - (box[1] + box[3]) / 2)
    if dx == 0 and dy == 0:
        return 0, 0
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.paste(im, (dx, dy))
    out.save(path, optimize=True)
    return dx, dy


def main() -> None:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "App/Resources/Assets.xcassets/Pieces")
    for png in sorted(root.rglob("*.png")):
        dx, dy = centre(png)
        print(f"{png.relative_to(root)}: moved {dx:+d}, {dy:+d}")


if __name__ == "__main__":
    main()
