"""模擬頁截圖＋點擊區檢查。輸出到 mockup/screenshots/。

  ~/.claude/mcp-envs/playwright/Scripts/python.exe mockup/tools/shoot.py [名稱篩選]
"""
import functools
import http.server
import json
import pathlib
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "mockup" / "screenshots"
OUT.mkdir(parents=True, exist_ok=True)

# (檔名, 頁面, 視窗寬, 視窗高, 是否整頁)
# 主要情境：iPhone 加到主畫面（全螢幕）→ 390×844 加 ?notch 模擬狀態列與底部橫條；360×640 為一般瀏覽器最窄寬度
SIZES = [(360, 640, ""), (390, 844, "notch")]
SHOTS = []
for w, h, n in SIZES:
    tag = f"{w}" + ("-iphone" if n else "")
    amp = "&notch" if n else ""
    qm = "?notch" if n else ""
    SHOTS += [
        (f"01-home-enisa-day-{tag}", f"home.html{qm}", w, h, False),
        (f"02-home-milo-day-{tag}", f"home.html?kid=milo&bubble{amp}", w, h, False),
        (f"03-home-enisa-night-{tag}", f"home.html?time=night{amp}", w, h, False),
        (f"04-home-milo-night-{tag}", f"home.html?kid=milo&time=night{amp}", w, h, False),
        (f"05-journal-{tag}", f"journal.html{qm}", w, h, True),
        (f"06-growth-{tag}", f"growth.html{qm}", w, h, True),
        (f"07-library-{tag}", f"library.html{qm}", w, h, True),
        (f"08-scores-{tag}", f"scores.html{qm}", w, h, True),
    ]
SHOTS += [
    ("09-home-urlbar-360x560", "home.html", 360, 560, False),        # 一般瀏覽器網址列佔掉高度
    ("10-home-hotspots-360x640", "home.html?debug", 360, 640, False),
    ("11-home-hotspots-360x560", "home.html?debug", 360, 560, False),
    ("12-home-evening-390-iphone", "home.html?time=evening&notch", 390, 844, False),
    ("13-home-iphone-se-375x667", "home.html", 375, 667, False),      # SE 主畫面（無瀏海，狀態列 20 px 不另模擬）
    ("14-home-iphone-393x852", "home.html?notch", 393, 852, False),
    ("15-home-iphone-promax-430x932", "home.html?notch", 430, 932, False),
    ("16-home-hotspots-390-iphone", "home.html?debug&notch", 390, 844, False),
]

HOT_JS = """
() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return {x: b.left, y: b.top, w: b.width, h: b.height}; };
  const hots = [...document.querySelectorAll('.hot')].map((el) => ({name: el.className.replace('hot hot--', ''), ...r(el)}));
  const dock = r(document.querySelector('.dock'));
  const sprites = [...document.querySelectorAll('.sprite, .nametag')].filter((el) => getComputedStyle(el).opacity !== '0')
    .map((el) => ({name: el.className, ...r(el)}));
  // 實際點擊判定：每個點擊區中心點與鑰匙四角內側，看最上層是誰
  const hit = (x, y) => (document.elementFromPoint(x, y)?.className || '').replace('hot hot--', '');
  const centers = hots.map((h) => [h.name, hit(h.x + h.w / 2, h.y + h.h / 2)]).filter(([a, b]) => a !== b);
  const k = hots.find((h) => h.name === 'key');
  const keyCorners = [[k.x + 8, k.y + 8], [k.x + k.w - 8, k.y + 8], [k.x + 8, k.y + k.h - 8], [k.x + k.w - 8, k.y + k.h - 8]].map(([x, y]) => hit(x, y));
  const shelfBelowKey = hit(k.x + 4, k.y + k.h + 6);
  return {hots, dock, sprites, vh: innerHeight, centers, keyCorners, shelfBelowKey};
}
"""


def overlap(a, b):
    return a["x"] < b["x"] + b["w"] and b["x"] < a["x"] + a["w"] and a["y"] < b["y"] + b["h"] and b["y"] < a["y"] + a["h"]


def main():
    flt = sys.argv[1] if len(sys.argv) > 1 else ""
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=str(ROOT))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_port}/mockup/"
    report = {}
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge")
        for name, page, w, h, full in SHOTS:
            if flt not in name:
                continue
            ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, is_mobile=True, has_touch=True)
            pg = ctx.new_page()
            errors = []
            pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            pg.goto(base + page, wait_until="networkidle")
            pg.wait_for_timeout(300)
            if full:  # 整頁：把視窗拉到內容高度，固定的快捷列才會在最底部
                pg.set_viewport_size({"width": w, "height": pg.evaluate("document.documentElement.scrollHeight")})
                pg.wait_for_timeout(200)
            pg.screenshot(path=str(OUT / f"{name}.png"))
            if page.startswith("home"):
                d = pg.evaluate(HOT_JS)
                small = [f"{x['name']} {x['w']:.0f}x{x['h']:.0f}" for x in d["hots"] if x["w"] < 44 or x["h"] < 44]
                pairs = [f"{a['name']}/{c['name']}" for i, a in enumerate(d["hots"]) for c in d["hots"][i + 1:] if overlap(a, c)]
                under_dock = [f"{x['name']} {x['y'] + x['h']:.0f}>{d['dock']['y']:.0f}" for x in d["hots"] + d["sprites"]
                              if x["y"] + x["h"] > d["dock"]["y"]]
                report[name] = {"small(<44)": small, "overlap": pairs, "under_dock": under_dock,
                                "center_hit_mismatch": d["centers"], "key_corners": d["keyCorners"], "shelf_below_key": d["shelfBelowKey"],
                                "sizes": {x["name"]: f"{x['w']:.0f}x{x['h']:.0f}" for x in d["hots"]}}
            if errors:
                report.setdefault(name, {})["console_errors"] = errors
            ctx.close()
            print("✓", name)
        b.close()
    srv.shutdown()
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
