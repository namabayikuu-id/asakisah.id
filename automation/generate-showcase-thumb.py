#!/usr/bin/env python3
"""
Generate SatuMomen-style tilted multi-screen mobile showcase collage thumbnails
(assets/showcase-thumb.jpg) by rendering actual template HTML/CSS in headless Chrome
and composing 6 crisp mobile screens with Pillow.

Usage:
  python3 automation/generate-showcase-thumb.py modern-vinyl-playlist
  python3 automation/generate-showcase-thumb.py --all-basic --workers 4
  python3 automation/generate-showcase-thumb.py --all-basic --stale --workers 4
"""

import argparse
import concurrent.futures
import io
import json
import math
import os
import re
import sys
import time
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = REPO_ROOT / "frontend"
TEMPLATES_DIR = FRONTEND_DIR / "templates"
CATALOG_JSON = FRONTEND_DIR / "templates-catalog.json"

GAME_SLUGS = {
    "modern-pixel-quest",
    "modern-voxel-craft",
    "modern-citampi-story",
}


def is_game_template(slug: str, category: str = "") -> bool:
    c = str(category or "").strip().lower()
    if c in ("game 2d", "game 3d"):
        return True
    s = str(slug or "").strip().lower()
    return s.startswith("game-2d-") or s.startswith("game-3d-") or s in GAME_SLUGS


def discover_basic_slugs():
    slugs = []
    if CATALOG_JSON.exists():
        try:
            doc = json.loads(CATALOG_JSON.read_text("utf-8"))
            for item in doc.get("templates", []):
                slug = item.get("slug")
                if not slug or is_game_template(slug, item.get("category", "")):
                    continue
                if (TEMPLATES_DIR / slug / "index.html").exists():
                    slugs.append(slug)
            if slugs:
                return sorted(set(slugs))
        except Exception:
            pass
    for entry in sorted(TEMPLATES_DIR.iterdir()):
        if not entry.is_dir() or is_game_template(entry.name):
            continue
        if (entry / "index.html").exists():
            slugs.append(entry.name)
    return slugs


def is_stale(slug: str) -> bool:
    tpl_dir = TEMPLATES_DIR / slug
    out_path = tpl_dir / "assets" / "showcase-thumb.jpg"
    if not out_path.exists():
        return True
    thumb_mtime = out_path.stat().st_mtime
    for fname in ("index.html", "styles.css", "style.css", "main.css", "template.json"):
        p = tpl_dir / fname
        if p.exists() and p.stat().st_mtime > thumb_mtime + 1.0:
            return True
    assets_dir = tpl_dir / "assets"
    if assets_dir.exists():
        for f in assets_dir.iterdir():
            if not f.is_file() or f.name in ("showcase-thumb.jpg", "thumb.jpg"):
                continue
            if f.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp", ".svg"):
                if f.stat().st_mtime > thumb_mtime + 1.0:
                    return True
    return False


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
    accent = "#d4a24c"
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
    lum = (0.299 * primary_rgb[0] + 0.587 * primary_rgb[1] + 0.114 * primary_rgb[2]) / 255.0
    if lum < 0.35:
        base_top = blend(primary_rgb, accent_rgb, 0.28)
        base_bot = blend(primary_rgb, (255, 255, 255), 0.14)
        glow_col = blend(accent_rgb, (255, 255, 255), 0.2)
    else:
        base_top = blend(primary_rgb, accent_rgb, 0.22)
        base_bot = blend(primary_rgb, (238, 232, 222), 0.28)
        glow_col = accent_rgb

    # Render fast gradient at 1/4 res then smooth-upscale (identical visual, 16x faster!)
    sw, sh = max(64, w // 4), max(64, h // 4)
    small = Image.new("RGB", (sw, sh), base_top)
    px = small.load()
    cx, cy = sw * 0.52, sh * 0.44
    max_d = math.hypot(sw * 0.72, sh * 0.72)
    for y in range(sh):
        ty = y / max(1, sh - 1)
        row_base = blend(base_top, base_bot, ty)
        for x in range(sw):
            d = math.hypot(x - cx, y - cy) / max_d
            glow = max(0.0, 1.0 - d) ** 1.8 * 0.26
            px[x, y] = blend(row_base, glow_col, glow)
    return small.resize((w, h), Image.BICUBIC).convert("RGBA")


def round_card(screen_img: Image.Image, target_w: int, target_h: int, radius: int = 26, border_rgba=(255, 255, 255, 72)) -> Image.Image:
    card = screen_img.convert("RGBA").resize((target_w, target_h), Image.LANCZOS)
    mask = Image.new("L", (target_w, target_h), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, target_w - 1, target_h - 1), radius=radius, fill=255)

    out = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    out.paste(card, (0, 0), mask)

    border_layer = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    bdraw = ImageDraw.Draw(border_layer)
    bdraw.rounded_rectangle((1, 1, target_w - 2, target_h - 2), radius=radius, outline=border_rgba, width=2)
    return Image.alpha_composite(out, border_layer)


def paste_with_shadow(canvas: Image.Image, card: Image.Image, x: int, y: int, shadow_offset=(8, 16), blur=20, alpha=115):
    cw, ch = card.size
    pad = blur * 2 + max(abs(shadow_offset[0]), abs(shadow_offset[1])) + 4
    sh = Image.new("RGBA", (cw + pad * 2, ch + pad * 2), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(sh)
    sdraw.rounded_rectangle(
        (pad + shadow_offset[0], pad + shadow_offset[1], pad + shadow_offset[0] + cw - 1, pad + shadow_offset[1] + ch - 1),
        radius=26,
        fill=(8, 6, 4, alpha),
    )
    sh = sh.filter(ImageFilter.GaussianBlur(blur))
    canvas.alpha_composite(sh, (x - pad, y - pad))
    canvas.alpha_composite(card, (x, y))


def capture_screens(page, base_url: str, slug: str):
    url = f"{base_url.rstrip('/')}/templates/{slug}/index.html"
    page.goto(url, wait_until="domcontentloaded", timeout=20000)
    page.wait_for_timeout(450)
    page.add_style_tag(content="""
      .animate__animated {
        animation: none !important;
        opacity: 1 !important;
        transform: none !important;
        visibility: visible !important;
      }
    """)
    page.wait_for_timeout(80)

    screens = []
    # Screen 0: Opening cover (hero gate)
    screens.append(Image.open(io.BytesIO(page.screenshot(type="png"))))

    # Open the invitation cover cleanly
    opened = page.evaluate("""() => {
      const sel = '#open-invitation, [data-open-invitation], .btn-open-invitation, #openBtn, .open-invitation, .btn-open';
      let btn = document.querySelector(sel);
      if (!btn) {
        const candidates = Array.from(document.querySelectorAll('button, a'));
        btn = candidates.find((el) => /buka undangan|open invitation|play invitation|masuk undangan/i.test(el.textContent || ''));
      }
      if (btn) { btn.click(); return true; }
      return false;
    }""")
    page.wait_for_timeout(550 if opened else 200)

    # Reveal all animated sections and clear any lingering full-screen cover gates
    page.add_style_tag(content="""
      * { animation-play-state: paused !important; transition: none !important; }
      .animate__animated, [class*="reveal"], section, article, .fade-in, .aos-init, [data-aos], .elementor-invisible {
        animation: none !important;
        opacity: 1 !important;
        transform: none !important;
        visibility: visible !important;
      }
      ::-webkit-scrollbar { display: none !important; }
    """)
    page.evaluate("""() => {
      document.body.style.overflow = 'auto';
      document.documentElement.style.overflow = 'auto';
      document.body.classList.remove('locked', 'no-scroll', 'overflow-hidden');
      const vh = window.innerHeight || 680;
      document.querySelectorAll('div, section').forEach((el) => {
        const st = getComputedStyle(el);
        const cls = String(el.className || '') + ' ' + String(el.id || '');
        if (st.position === 'fixed' && parseFloat(st.zIndex || '0') >= 10) {
          const r = el.getBoundingClientRect();
          if ((r.height >= vh * 0.72 && r.width >= 300) || /cover|gate|splash|modal-open/i.test(cls)) {
            if (!/nav|menu|bottom|float/i.test(cls)) {
              el.style.display = 'none';
            }
          }
        }
      });
    }""")
    page.wait_for_timeout(150)

    scroll_height = page.evaluate("() => Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)")
    vh = 680
    max_scroll = max(0, scroll_height - vh)

    if max_scroll >= 280:
        ratios = [0.0, 0.24, 0.48, 0.72, 0.94]
        for r in ratios:
            y = int(round(max_scroll * r))
            page.evaluate("(yy) => window.scrollTo(0, yy)", y)
            page.wait_for_timeout(120)
            screens.append(Image.open(io.BytesIO(page.screenshot(type="png"))))
    else:
        # Slide/tab-based template fallback: try clicking nav tabs/dots if present
        tab_count = page.evaluate("""() => {
          const items = Array.from(document.querySelectorAll('nav a, nav button, .bottom-nav a, .bottom-nav button, .nav-item, .tab-btn'));
          return items.length;
        }""")
        if tab_count >= 3:
            for idx in range(5):
                page.evaluate("""(i) => {
                  const items = Array.from(document.querySelectorAll('nav a, nav button, .bottom-nav a, .bottom-nav button, .nav-item, .tab-btn'));
                  if (items.length) items[i % items.length].click();
                }""", idx)
                page.wait_for_timeout(160)
                screens.append(Image.open(io.BytesIO(page.screenshot(type="png"))))
        else:
            for _ in range(5):
                screens.append(screens[0].copy())

    return screens


def compose_collage(screens, primary_rgb, accent_rgb, out_w=760, out_h=570) -> Image.Image:
    W, H = out_w * 2, out_h * 2
    backdrop = make_backdrop(W, H, primary_rgb, accent_rgb)

    work_w, work_h = int(W * 1.65), int(H * 1.95)
    grid = Image.new("RGBA", (work_w, work_h), (0, 0, 0, 0))

    card_w = int(round(390 * (out_w / 760)))
    card_h = int(round(card_w * (680 / 390)))
    gap_x = 42
    gap_y = 42

    lum = (0.299 * primary_rgb[0] + 0.587 * primary_rgb[1] + 0.114 * primary_rgb[2]) / 255.0
    rim = (*blend(accent_rgb, (255, 255, 255), 0.35), 110) if lum < 0.4 else (255, 255, 255, 190)

    cards = [round_card(s, card_w, card_h, radius=26, border_rgba=rim) for s in screens]
    col_layout = [
        [cards[2], cards[4], cards[1]],
        [cards[1], cards[0], cards[3]],
        [cards[3], cards[5], cards[2]],
    ]
    col_y_offsets = [-220, -82, -285]

    total_grid_w = 3 * card_w + 2 * gap_x
    start_x = (work_w - total_grid_w) // 2
    base_y = (work_h - (3 * card_h + 2 * gap_y)) // 2

    for ci, col_cards in enumerate(col_layout):
        cx = start_x + ci * (card_w + gap_x)
        cy_start = base_y + col_y_offsets[ci]
        for ri, card in enumerate(col_cards):
            cy = cy_start + ri * (card_h + gap_y)
            paste_with_shadow(grid, card, cx, cy, shadow_offset=(7, 16), blur=20, alpha=118)

    rotated = grid.rotate(13, resample=Image.BICUBIC, expand=False)
    crop_x = (work_w - W) // 2
    crop_y = (work_h - H) // 2
    cropped = rotated.crop((crop_x, crop_y, crop_x + W, crop_y + H))

    combined = Image.alpha_composite(backdrop, cropped).convert("RGB")
    return combined.resize((out_w, out_h), Image.LANCZOS)


def process_chunk(args_tuple):
    slugs, base_url, out_w, out_h, quality = args_tuple
    ok = []
    failed = []
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/google-chrome",
            headless=True,
            args=["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
        )
        context = browser.new_context(viewport={"width": 390, "height": 680}, device_scale_factor=2)
        context.route("https://**", lambda r: r.abort())
        context.route("http://fonts.**", lambda r: r.abort())
        page = context.new_page()
        for slug in slugs:
            try:
                tpl_dir = TEMPLATES_DIR / slug
                primary_rgb, accent_rgb = read_theme_colors(slug)
                screens = capture_screens(page, base_url, slug)
                collage = compose_collage(screens, primary_rgb, accent_rgb, out_w, out_h)
                assets_dir = tpl_dir / "assets"
                assets_dir.mkdir(parents=True, exist_ok=True)
                out_path = assets_dir / "showcase-thumb.jpg"
                collage.save(out_path, format="JPEG", quality=quality, optimize=True, progressive=True)
                kb = out_path.stat().st_size / 1024
                ok.append((slug, kb))
            except Exception as exc:
                failed.append((slug, str(exc)))
                try:
                    page.close()
                except Exception:
                    pass
                page = context.new_page()
        browser.close()
    return ok, failed


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("slugs", nargs="*", help="Template slug(s) to render")
    parser.add_argument("--all-basic", action="store_true", help="Render all non-game basic templates")
    parser.add_argument("--stale", action="store_true", help="Only render templates missing showcase-thumb.jpg or modified after it")
    parser.add_argument("--workers", type=int, default=4, help="Parallel Chrome worker processes")
    parser.add_argument("--base-url", default="http://127.0.0.1:8787")
    parser.add_argument("--width", type=int, default=760)
    parser.add_argument("--height", type=int, default=570)
    parser.add_argument("--quality", type=int, default=84)
    args = parser.parse_args()

    targets = discover_basic_slugs() if args.all_basic else list(args.slugs)
    if not targets:
        parser.error("Provide at least one slug or --all-basic")

    if args.stale:
        before = len(targets)
        targets = [s for s in targets if is_stale(s)]
        print(f"[stale] {len(targets)} of {before} templates need rendering")
        if not targets:
            print("[done] All showcase thumbnails are up to date.")
            return

    t0 = time.time()
    workers = max(1, min(args.workers, len(targets)))
    chunks = [targets[i::workers] for i in range(workers)]
    print(f"[start] Rendering {len(targets)} template(s) using {workers} worker(s)...")

    all_ok = []
    all_failed = []
    if workers == 1:
        ok, failed = process_chunk((chunks[0], args.base_url, args.width, args.height, args.quality))
        all_ok.extend(ok)
        all_failed.extend(failed)
    else:
        with concurrent.futures.ProcessPoolExecutor(max_workers=workers) as ex:
            futs = [
                ex.submit(process_chunk, (ch, args.base_url, args.width, args.height, args.quality))
                for ch in chunks
                if ch
            ]
            for fut in concurrent.futures.as_completed(futs):
                ok, failed = fut.result()
                all_ok.extend(ok)
                all_failed.extend(failed)
                print(f"[progress] {len(all_ok)}/{len(targets)} ok, {len(all_failed)} failed ({time.time() - t0:.1f}s)", flush=True)

    total_kb = sum(kb for _, kb in all_ok)
    avg_kb = total_kb / max(1, len(all_ok))
    print(f"[done] Rendered {len(all_ok)}/{len(targets)} templates in {time.time() - t0:.1f}s (total {total_kb/1024:.2f} MB, avg {avg_kb:.1f} KB)")
    if all_failed:
        print("[failed]:", file=sys.stderr)
        for slug, err in all_failed:
            print(f"  - {slug}: {err}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
