from pathlib import Path

from PIL import Image, ImageDraw

out = Path(r"e:\wifi-ad\apps\portal\public\icons")
out.mkdir(parents=True, exist_ok=True)
app_dir = Path(r"e:\wifi-ad\apps\portal\src\app")
public = Path(r"e:\wifi-ad\apps\portal\public")


def make_icon(size: int, path: Path) -> None:
    img = Image.new("RGBA", (size, size), (11, 31, 51, 255))
    draw = ImageDraw.Draw(img)
    m = size // 2
    r = max(2, int(size * 0.28))
    diamond = [(m, m - r), (m + r, m), (m, m + r), (m - r, m)]
    draw.polygon(diamond, fill=(212, 175, 55, 255))
    r2 = max(1, int(r * 0.45))
    inner = [(m, m - r2), (m + r2, m), (m, m + r2), (m - r2, m)]
    draw.polygon(inner, fill=(11, 31, 51, 255))
    img.save(path, "PNG")
    print(path, path.stat().st_size)


make_icon(192, out / "icon-192.png")
make_icon(512, out / "icon-512.png")
make_icon(32, out / "favicon-32.png")
make_icon(180, out / "apple-touch-icon.png")
make_icon(32, app_dir / "icon.png")

ico_images = []
for size in (16, 32, 48):
    img = Image.new("RGBA", (size, size), (11, 31, 51, 255))
    draw = ImageDraw.Draw(img)
    m = size // 2
    r = max(2, size // 3)
    diamond = [(m, m - r), (m + r, m), (m, m + r), (m - r, m)]
    draw.polygon(diamond, fill=(212, 175, 55, 255))
    ico_images.append(img)

ico_images[0].save(
    public / "favicon.ico",
    format="ICO",
    sizes=[(16, 16), (32, 32), (48, 48)],
    append_images=ico_images[1:],
)
print("favicon.ico ok", (public / "favicon.ico").stat().st_size)
