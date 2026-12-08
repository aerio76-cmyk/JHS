"""把 images/ 的插畫原檔裁切、去透明邊、縮圖並轉成 webp，輸出到 assets/journal/。

用 Edge 的 canvas 處理（不需要 Pillow）。執行：
  ~/.claude/mcp-envs/playwright/Scripts/python.exe mockup/tools/prep_assets.py
"""
import base64
import json
import pathlib
import subprocess

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / "images"
OUT = ROOT / "assets" / "journal"
OUT.mkdir(parents=True, exist_ok=True)

G = "Gemini_Generated_Image_"
ROOM_W = 756  # 房間圖寬（座標基準）


def grid(w, h, cols, rows):
    cw, ch = w / cols, h / rows
    return [(round(c * cw), round(r * ch), round(cw), round(ch)) for r in range(rows) for c in range(cols)]


# (原檔, 格子, 輸出名稱清單, 輸出寬度 px)
SHEETS = [
    (G + "914x4o914x4o914x.png", grid(1024, 1024, 2, 2), ["puppy-sleep", "puppy-sit", "puppy-stretch", "puppy-yawn"], None),
    (G + "hmot9nhmot9nhmot.png", grid(1344, 756, 5, 1), ["stamp-insufficient", "stamp-progress", "stamp-stable", "stamp-fluctuation", "stamp-peak"], 200),
    (G + "nhkq4ynhkq4ynhkq.png", grid(1152, 864, 4, 2), ["ms-first", "ms-subject-high", "ms-avg-high", "ms-streak", "ms-stable3", "ms-rank-up", "ms-semester", "ms-year"], 160),
    (G + "e8d4sie8d4sie8d4.png", grid(1248, 832, 3, 2), ["subj-chinese", "subj-english", "subj-math", "subj-science", "subj-social", "subj-other"], 128),
]
SINGLES = [(f"head-{n}.png", f"head-{n}", 720) for n in
           ["growth", "map", "history", "exam", "library", "scores", "ranks", "students", "materials", "backup", "admins"]]
SINGLES += [(f"state-{n}.png", f"state-{n}", 320) for n in ["empty", "error", "loading", "locked", "shelf"]]
SINGLES += [(G + "7pmxfr7pmxfr7pmx.png", "login-key", 480)]

# 人物：兩姿勢同一縮放比例；以揮手姿勢裁邊後的寬度 = 房間寬 27% 為準，輸出 1.2 倍房間像素
PEOPLE = [
    (G + "ycpr99ycpr99ycpr.png", ["girl-wave", "girl-read"]),
    (G + "s7eaons7eaons7ea.png", ["boy-wave", "boy-read"]),
]
PERSON_W = 0.27
PUPPY_W = 0.20  # 睡姿裁邊後寬度 = 房間寬 20%
EXPORT_SCALE = 1.2

JS = """
async ({src, cells, alphaMin}) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  const out = [];
  for (let [x, y, w, h] of cells) {
    if (!w) { w = img.naturalWidth; h = img.naturalHeight; }
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.drawImage(img, x, y, w, h, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if (d[(j * w + i) * 4 + 3] > alphaMin) {
        if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j;
      }
    }
    out.push({x: x + x0, y: y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1});
  }
  return out;
}
"""

EXPORT = """
async ({src, box, outW}) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  const s = outW / box.w;
  const c = document.createElement('canvas');
  c.width = Math.round(box.w * s); c.height = Math.round(box.h * s);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/webp', 0.82);
  return {url, w: c.width, h: c.height};
}
"""


def data_url(path):
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode()


def main():
    meta = {}
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge")
        pg = b.new_page()
        pg.set_content("<html><body></body></html>")

        def boxes(fname, cells):
            return pg.evaluate(JS, {"src": data_url(SRC / fname), "cells": cells, "alphaMin": 40})

        def export(fname, box, out_w, name):
            r = pg.evaluate(EXPORT, {"src": data_url(SRC / fname), "box": box, "outW": out_w})
            (OUT / f"{name}.webp").write_bytes(base64.b64decode(r["url"].split(",", 1)[1]))
            meta[name] = {"w": r["w"], "h": r["h"], "srcW": box["w"], "srcH": box["h"]}
            print(f"{name}.webp {r['w']}x{r['h']}")

        for fname, names in PEOPLE:
            bx = boxes(fname, grid(1248, 832, 2, 1))
            room_per_src = PERSON_W * ROOM_W / bx[0]["w"]
            for box, name in zip(bx, names):
                export(fname, box, round(box["w"] * room_per_src * EXPORT_SCALE), name)
                meta[name]["roomW"] = box["w"] * room_per_src / ROOM_W  # 佔房間寬比例

        for fname, cells, names, out_w in SHEETS:
            bx = boxes(fname, cells)
            if names[0] == "puppy-sleep":
                room_per_src = PUPPY_W * ROOM_W / bx[0]["w"]
            for box, name in zip(bx, names):
                w = out_w or round(box["w"] * room_per_src * EXPORT_SCALE)
                export(fname, box, w, name)
                if out_w is None:
                    meta[name]["roomW"] = box["w"] * room_per_src / ROOM_W

        for fname, name, out_w in SINGLES:
            box = boxes(fname, [(0, 0, 0, 0)])[0]
            export(fname, box, out_w, name)
        b.close()

    for n in ["day", "evening", "night"]:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(SRC / f"room-{n}-floor.jpg"),
                        "-c:v", "libwebp", "-q:v", "85", "-compression_level", "6", "-pix_fmt", "yuv420p", str(OUT / f"room-{n}.webp")], check=True)
        print(f"room-{n}.webp")

    (OUT / "meta.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
