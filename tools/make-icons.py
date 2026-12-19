#!/usr/bin/env python3
"""Draw Tekazu's original abstract app icons with Pillow."""

from pathlib import Path
from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "icons"
SIZES = (180, 192, 512, 1024)
BACKGROUND = "#5965D8"
TILES = ("#F4F1EA", "#F2C94C", "#2F80ED", "#27AE60")


def rounded_tile(size: int, color: str) -> Image.Image:
    tile = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(tile)
    inset = max(1, size // 24)
    draw.rounded_rectangle(
        (inset, inset, size - inset - 1, size - inset - 1),
        radius=size // 4,
        fill=color,
        outline=(37, 38, 56, 55),
        width=max(1, size // 36),
    )
    return tile


def make_icon(size: int) -> Image.Image:
    scale = 4
    canvas_size = size * scale
    image = Image.new("RGB", (canvas_size, canvas_size), BACKGROUND)
    draw = ImageDraw.Draw(image)
    margin = int(canvas_size * 0.075)
    draw.rounded_rectangle(
        (margin, margin, canvas_size - margin, canvas_size - margin),
        radius=int(canvas_size * 0.18),
        fill="#4D58C7",
    )

    grid_size = int(canvas_size * 0.66)
    gap = int(canvas_size * 0.035)
    tile_size = (grid_size - gap * 2) // 3
    origin = (canvas_size - (tile_size * 3 + gap * 2)) // 2
    colors = (
        TILES[0], TILES[0], TILES[1],
        TILES[2], TILES[1], TILES[1],
        TILES[2], TILES[2], TILES[3],
    )
    for index, color in enumerate(colors):
        row, column = divmod(index, 3)
        tile = rounded_tile(tile_size, color)
        x = origin + column * (tile_size + gap)
        y = origin + row * (tile_size + gap)
        if index == 5:
            tile = tile.rotate(-16, resample=Image.Resampling.BICUBIC, expand=True)
            x += int(tile_size * 0.08) - (tile.width - tile_size) // 2
            y -= int(tile_size * 0.08) + (tile.height - tile_size) // 2
        image.paste(tile, (x, y), tile)
    return image.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        path = OUT / f"icon-{size}.png"
        make_icon(size).save(path, optimize=True)
        print(path.relative_to(ROOT))


if __name__ == "__main__":
    main()
