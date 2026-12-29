#!/usr/bin/env python3
"""
Generate a SatuMomen-style tilted multi-screen mobile showcase collage thumbnail
(assets/showcase-thumb.jpg) by rendering the actual template HTML/CSS in headless Chrome
and composing 6 crisp mobile screens with Pillow.

Usage:
  python3 automation/generate-showcase-thumb.py modern-vinyl-playlist
  python3 automation/generate-showcase-thumb.py --base-url http://127.0.0.1:8787 slug1 slug2
"""

import argparse
import io
import json
import math
import os
import re
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
TEMPLATES_DIR = REPO_ROOT / "frontend" / "templates"


def hex_to_rgb(hex_color: str, fallback=(30, 26, 22)):
    s = str(hex_color or "").strip().lstrip("#")
    if len(s) == 3:
        s = "".join(c * 2 for c in s)
    if len(s) == 6 and re.fullmatch(r"[0-9a-fA-F]{6}", s):
        return tuple(int(s[i : i + 2], 16) for i in (0, 2, 4))
    return fallback


def blend(c1, c2, t):
    return tuple(int(round(a + (b - a) * t)) for a, b in zip(c1, c2))


def read_theme_colors(slug: str):
    tpl_dir = TEMPLATES_DIR / slug
    primary = "#1c1d22"
    accent = "#e0b872"
    manifest = tpl_dir / "template.json"
    if manifest.exists():
        try:
            data = json.loads(manifest.read_text("utf-8"))
            primary = data.get("primary_color") or data.get("primaryColor") or primary
            accent = data.get("accent_color") or data.get("accentColor") or accent
        except Exception:
            pass
    idx = tpl_dir / "index.html"
    if idx.exists():
        html = idx.read_text("utf-8", errors="ignore")
        m = re.search(r'<meta[^>]+name=["\']theme-color["\'][^>]+content=["\'](#[0-9a-fA-F]{3,6})["\']', html)
        if m and primary == "#1c1d22":
            primary = m.group(1)
    return hex_to_rgb(primary), hex_to_rgb(accent)


def make_backdrop(w: int, h: int, primary_rgb, accent_rgb) -> Image.Image:
    # Build a rich, slightly brighter soft themed backdrop so dark or light phone cards both pop with depth
    lum = (0.299 * primary_rgb[0] + 0.587 * primary_rgb[1] + 0.114 * primary_rgb[2]) / 255.0
    if lum < 0.35:
        # Dark theme: lift slightly with warm accent tint so dark phone cards separate cleanly via shadow + rim
        base_top = blend(primary_rgb, accent_rgb, 0.28)
        base_bot = blend(primary_rgb, (255, 255, 255), 0.14)
        glow_col = blend(accent_rgb, (255, 255, 255), 0.2)
    else:
        # Light theme: soft pastel wash using primary + subtle accent tint
        base_top = blend(primary_rgb, accent_rgb, 0.20)
        base_bot = blend(primary_rgb, (240, 234, 224), 0.25)
        glow_col = accent_rgb

    img = Image.new("RGB", (w, h), base_top)
    px = img.load()
    cx, cy = w * 0.52, h * 0.44
    max_d = math.hypot(w * 0.72, h * 0.72)
    for y in range(h):
        ty = y / max(1, h - 1)
        row_base = blend(base_top, base_bot, ty)
        for x in range(w):
            d = math.hypot(x - cx, y - cy) / max_d
            glow = max(0.0, 1.0 - d) ** 1.8 * 0.26
            px[x, y] = blend(row_base, glow_col, glow)
    return img.convert("RGBA")


def round_card(screen_img: Image.Image, target_w: int, target_h: int, radius: int = 28, border_rgba=(255, 255, 255, 72)) -> Image.Image:
    card = screen_img.convert("RGBA").resize((target_w, target_h), Image.LANCZOS)
    mask = Image.new("L", (target_w, target_h), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, target_w - 1, target_h - 1), radius=radius, fill=255)

    out = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    out.paste(card, (0, 0), mask)

    # Crisp subtle bezel hairline
    border_layer = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    bdraw = ImageDraw.Draw(border_layer)
    bdraw.rounded_rectangle((1, 1, target_w - 2, target_h - 2), radius=radius, outline=border_rgba, width=2)
    out = Image.alpha_composite(out, border_layer)
    return out


def paste_with_shadow(canvas: Image.Image, card: Image.Image, x: int, y: int, shadow_offset=(0, 14), blur=18, alpha=115):
    cw, ch = card.size
    pad = blur * 2 + max(abs(shadow_offset[0]), abs(shadow_offset[1])) + 4
    sh = Image.new("RGBA", (cw + pad * 2, ch + pad * 2), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(sh)
    sdraw.rounded_rectangle(
        (pad + shadow_offset[0], pad + shadow_offset[1], pad + shadow_offset[0] + cw - 1, pad + shadow_offset[1] + ch - 1),
        radius=28,
        fill=(8, 6, 4, alpha),
    )
    sh = sh.filter(ImageFilter.GaussianBlur(blur))
    canvas.alpha_composite(sh, (x - pad, y - pad))
    canvas.alpha_composite(card, (x, y))


def capture_screens(browser, base_url: str, slug: str):
    url = f"{base_url.rstrip('/')}/templates/{slug}/index.html"
    page = browser.new_page(viewport={"width": 390, "height": 680}, device_scale_factor=2)
    # Block slow external CDNs only if unreachable; let local assets load instantaneously
    page.route("https://**", lambda r: r.abort())
    page.goto(url, wait_until="domcontentloaded", timeout=15000)
    page.wait_for_timeout(650)

    screens = []
    # Screen 0: Opening cover (hero gate)
    screens.append(Image.open(io.BytesIO(page.screenshot(type="png"))))

    # Open the invitation so we can capture the real inner sections!
    opened = page.evaluate("""() => {
      const btn = document.querySelector('#open-invitation, [data-open-invitation], .btn-open-invitation, button[class*="open"]');
      if (btn) { btn.click(); return true; }
      return false;
    }""")
    page.wait_for_timeout(750 if opened else 250)

    # Ensure scroll-reveal animations & locked overflow are fully visible for clean screenshots
    page.add_style_tag(content="""
      * { animation-play-state: paused !important; transition: none !important; }
      [class*="reveal"], section, article, .fade-in, .aos-init {
        opacity: 1 !important;
        transform: none !important;
        visibility: visible !important;
      }
      ::-webkit-scrollbar { display: none !important; }
    """)
    page.evaluate("""() => {
      document.body.style.overflow = 'auto';
      document.documentElement.style.overflow = 'auto';
      document.querySelectorAll('[id*="cover"], [class*="-cover"]').forEach((el) => {
        const st = getComputedStyle(el);
        if (st.position === 'fixed' && parseFloat(st.zIndex || '0') >= 10) {
          el.style.display = 'none';
        }
      });
    }""")
    page.wait_for_timeout(200)

    # Capture 5 distinct sections down the page
    scroll_height = page.evaluate("() => Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)")
    vh = 680
    max_scroll = max(0, scroll_height - vh)
    ratios = [0.0, 0.24, 0.48, 0.72, 0.94]
    for r in ratios:
        y = int(round(max_scroll * r))
        page.evaluate("(yy) => window.scrollTo(0, yy)", y)
        page.wait_for_timeout(160)
        screens.append(Image.open(io.BytesIO(page.screenshot(type="png"))))

    page.close()
    return screens


def compose_collage(screens, primary_rgb, accent_rgb, out_w=840, out_h=630) -> Image.Image:
    # Oversample at 2x for ultra-smooth rotated edges, then Lanczos downsample
    W, H = out_w * 2, out_h * 2
    backdrop = make_backdrop(W, H, primary_rgb, accent_rgb)

    # Create a larger work canvas for the tilted 3-column mobile screen grid
    work_w, work_h = int(W * 1.65), int(H * 1.95)
    grid = Image.new("RGBA", (work_w, work_h), (0, 0, 0, 0))

    # Card dimensions (preserving 390:680 mobile aspect ratio)
    card_w = 430
    card_h = int(round(card_w * (680 / 390)))  # 750px
    gap_x = 46
    gap_y = 46

    lum = (0.299 * primary_rgb[0] + 0.587 * primary_rgb[1] + 0.114 * primary_rgb[2]) / 255.0
    rim = (*blend(accent_rgb, (255, 255, 255), 0.35), 110) if lum < 0.4 else (255, 255, 255, 190)

    cards = [round_card(s, card_w, card_h, radius=30, border_rgba=rim) for s in screens]
    # 6 screens -> 3 columns x 3 rows (wrapping cleanly so no empty corner ever shows after rotation!)
    # Center column spotlight: [Screen 1 (Hero), Screen 0 (Cover - dead center!), Screen 2 (Couple)]
    col_layout = [
        [cards[2], cards[4], cards[1]],  # Left col: Couple, Gallery/Story, Hero
        [cards[1], cards[0], cards[3]],  # Center hero col: Hero above, COVER dead-center, Schedule below
        [cards[3], cards[5], cards[2]],  # Right col: Schedule, RSVP, Couple
    ]
    # Stagger columns vertically for that iconic editorial SatuMomen cascade
    col_y_offsets = [-240, -90, -310]

    total_grid_w = 3 * card_w + 2 * gap_x
    start_x = (work_w - total_grid_w) // 2
    # Center the middle card of center column vertically on work canvas
    base_y = (work_h - (3 * card_h + 2 * gap_y)) // 2

    for ci, col_cards in enumerate(col_layout):
        cx = start_x + ci * (card_w + gap_x)
        cy_start = base_y + col_y_offsets[ci]
        for ri, card in enumerate(col_cards):
            cy = cy_start + ri * (card_h + gap_y)
            paste_with_shadow(grid, card, cx, cy, shadow_offset=(8, 18), blur=22, alpha=120)

    # Rotate smoothly by +13 degrees (matching SatuMomen diagonal cascade!)
    rotated = grid.rotate(13, resample=Image.BICUBIC, expand=False)
    crop_x = (work_w - W) // 2
    crop_y = (work_h - H) // 2
    cropped = rotated.crop((crop_x, crop_y, crop_x + W, crop_y + H))

    combined = Image.alpha_composite(backdrop, cropped).convert("RGB")
    return combined.resize((out_w, out_h), Image.LANCZOS)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("slugs", nargs="+", help="Template slug(s) to render")
    parser.add_argument("--base-url", default="http://127.0.0.1:8787")
    parser.add_argument("--width", type=int, default=840)
    parser.add_argument("--height", type=int, default=630)
    args = parser.parse_args()

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/google-chrome",
            headless=True,
            args=["--no-sandbox", "--disable-gpu"],
        )
        for slug in args.slugs:
            tpl_dir = TEMPLATES_DIR / slug
            if not (tpl_dir / "index.html").exists():
                print(f"[skip] {slug}: index.html not found", file=sys.stderr)
                continue
            primary_rgb, accent_rgb = read_theme_colors(slug)
            screens = capture_screens(browser, args.base_url, slug)
            collage = compose_collage(screens, primary_rgb, accent_rgb, args.width, args.height)
            assets_dir = tpl_dir / "assets"
            assets_dir.mkdir(parents=True, exist_ok=True)
            out_path = assets_dir / "showcase-thumb.jpg"
            collage.save(out_path, format="JPEG", quality=88, optimize=True, progressive=True)
            kb = out_path.stat().st_size / 1024
            print(f"[ok] {slug} -> {out_path} ({args.width}x{args.height}, {kb:.1f} KB)")
        browser.close()


if __name__ == "__main__":
    main()
