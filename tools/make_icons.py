from PIL import Image, ImageDraw, ImageFont
for s in (192, 512):
    im = Image.new("RGB", (s, s), "#0b0f14")
    d = ImageDraw.Draw(im)
    c = s / 2
    R = s * 0.40
    for f, col, w in ((1.0, "#4a5a6c", 0.018), (0.66, "#2f3b49", 0.012), (0.33, "#2f3b49", 0.012)):
        r = R * f
        d.ellipse([c - r, c - r, c + r, c + r], outline=col, width=max(2, int(s * w)))
    d.line([c - R, c, c + R, c], fill="#2a3542", width=max(2, int(s * 0.01)))
    d.line([c, c - R, c, c + R], fill="#2a3542", width=max(2, int(s * 0.01)))
    px, py, pr = c + R * 0.38, c - R * 0.42, s * 0.075
    d.ellipse([px - pr, py - pr, px + pr, py + pr], fill="#ff4d4d", outline="#ffffff", width=max(2, int(s * 0.012)))
    fnt = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", int(s * 0.26))
    d.text((c - R * 0.55, c + R * 0.05), "G", font=fnt, fill="#ffb020", anchor="mm")
    im.save(f"icon-{s}.png")
