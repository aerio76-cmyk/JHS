# 頁面導覽與返回（規劃書 v2.7 第十節）端對端測試（Edge）：本機 http 伺服器 + 假 Supabase，不連任何真實服務。
# 檢查：三個站每個畫面與狀態都有看得到的出口；管理員在家長管理與學習資料庫之間互通；段考回顧依來源返回；版面。
import sys, pathlib, json, subprocess, time, re
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parents[2]
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else pathlib.Path(__file__).parent / 'screenshots'
OUT.mkdir(parents=True, exist_ok=True)
FAKE = (pathlib.Path(__file__).parent / 'fakeSupabase.js').read_text(encoding='utf-8')
SUPABASE_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2/dist/umd/supabase.js'
PORT = 8767
B = f'http://127.0.0.1:{PORT}'
results = []
def ok(label, cond, note=''):
    results.append(('✓' if cond else '✗', label, note))

server = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'], cwd=str(ROOT), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2)

EXITS = """(target) => [...document.querySelectorAll('a[href]')].filter((a) => {
  const r = a.getBoundingClientRect(); if (!r.width || !r.height) return false;
  if (a.closest('[hidden]') || a.closest('.dock') || getComputedStyle(a).visibility === 'hidden') return false; // 快捷列另外檢查
  return new URL(a.href, location.href).pathname.endsWith(target);
}).map((a) => a.textContent.trim())"""

LAYOUT = """() => {
  const de = document.documentElement; const small = [];
  for (const el of document.querySelectorAll('header a, header button, main a, main button')) {
    const b = el.getBoundingClientRect(); if (!b.width || !b.height) continue;
    if (el.closest('.crumbs [aria-current]') || el.closest('.tabs')) continue;
    if (b.height < 44 || b.width < 44) small.push(`${el.tagName}「${(el.textContent||'').trim().slice(0,8)}」${Math.round(b.width)}x${Math.round(b.height)}`);
  }
  return { over: de.scrollWidth - de.clientWidth, small: small.slice(0, 5) };
}"""

with sync_playwright() as p:
    br = p.chromium.launch(channel='msedge')
    def new_page(url, w=1280, h=900, fixed_time=None):
        ctx = br.new_context(viewport={'width': w, 'height': h}, bypass_csp=True)
        pg = ctx.new_page()
        if fixed_time: pg.clock.set_fixed_time(fixed_time)  # 只固定 Date，計時器照常跑
        errs = []
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.route(SUPABASE_CDN, lambda r: r.fulfill(status=200, content_type='application/javascript', body=FAKE))
        def strip_sri(route):
            resp = route.fetch()
            route.fulfill(response=resp, body=re.sub(r'\s+integrity="[^"]+"', '', resp.text()))
        pg.route(re.compile(r'.*/(index|entry|materials)\.html.*'), strip_sri)
        pg.route('**/*.supabase.co/**', lambda r: r.abort())
        pg.goto(url)
        return ctx, pg, errs
    exits = lambda pg, target='index.html': pg.evaluate(EXITS, target)

    # ---------- index.html：段考回顧依來源返回 ----------
    ctx, pg, errs = new_page(f'{B}/index.html#/map')
    pg.wait_for_selector('a.cell', timeout=15000)
    ok('成長記錄本：內頁頁首「首頁」連到書房', pg.locator('.topbar__back').get_attribute('href') == '#/home' and pg.locator('.topbar__back').is_visible())
    ok('成長記錄本：底部快捷列 5 顆，學年地圖亮起', pg.locator('.dock a').count() == 5 and pg.locator('.dock a[data-route="map"]').get_attribute('aria-current') == 'page')
    pg.locator('a.cell').first.click()
    pg.wait_for_selector('[data-exam-back]')
    ok('從學年地圖進段考回顧：返回鈕「回學年地圖」，頁首標示學年地圖', pg.locator('[data-exam-back]').inner_text() == '回學年地圖' and pg.locator('.dock a[data-route="map"]').get_attribute('aria-current') == 'true')
    pg.click('[data-exam-back]'); pg.wait_for_selector('a.cell')
    ok('按返回回到學年地圖', pg.evaluate('location.hash') == '#/map')
    pg.evaluate("location.hash = '#/history'"); pg.wait_for_selector('#historyBody a[href^="#/exam/"]')
    pg.locator('#historyBody a[href^="#/exam/"]').last.click()
    pg.wait_for_selector('[data-exam-back]')
    ok('從歷史紀錄進段考回顧：返回鈕「回歷史紀錄」，頁首標示歷史紀錄', pg.locator('[data-exam-back]').inner_text() == '回歷史紀錄' and pg.locator('.dock a[data-route="history"]').get_attribute('aria-current') == 'true' and pg.locator('.dock a[data-route="map"]').get_attribute('aria-current') is None)
    nxt = pg.locator('.pager a', has_text='下一次')
    if nxt.count():
        nxt.click(); pg.wait_for_timeout(300)
    ok('在段考回顧按上一次／下一次，來源不變', pg.locator('[data-exam-back]').inner_text() == '回歷史紀錄')
    pg.reload(); pg.wait_for_selector('[data-exam-back]')
    ok('重新整理後仍記得來源（sessionStorage）', pg.locator('[data-exam-back]').inner_text() == '回歷史紀錄')
    ok('返回鈕在內容最上方（標題之前）', pg.evaluate("(() => { const b = document.querySelector('[data-exam-back]').getBoundingClientRect().top; const h = document.getElementById('examTitle').getBoundingClientRect().top; return b < h; })()"))
    exam_url = pg.url
    ok('成長記錄本：快捷列有學習資料庫、頁尾有家長登入', pg.locator('.dock a[href="materials.html"]').is_visible() and exits(pg, 'entry.html') == ['家長登入'])
    ok('index 沒有 JS 錯誤', not errs, ' | '.join(errs[:2]))
    ctx.close()
    ctx, pg, errs = new_page(exam_url)
    pg.wait_for_selector('[data-exam-back]')
    ok('直接開段考回顧連結（新分頁）：預設回學年地圖', pg.locator('[data-exam-back]').inner_text() == '回學年地圖')
    pg.evaluate("location.hash = '#/exam/9-9-9'"); pg.wait_for_timeout(300)
    ok('不存在的段考：仍有返回鈕', pg.locator('[data-exam-back]').is_visible())
    pg.set_viewport_size({'width': 360, 'height': 800}); pg.evaluate("location.hash = '#/map'"); pg.wait_for_selector('a.cell'); pg.locator('a.cell').first.click(); pg.wait_for_selector('[data-exam-back]')
    r = pg.evaluate(LAYOUT)
    ok('段考回顧 360px：沒有橫向捲動', r['over'] == 0, json.dumps(r, ensure_ascii=False))
    pg.screenshot(path=str(OUT / 'nav-exam_360.png'), clip={'x': 0, 'y': 0, 'width': 360, 'height': 420})
    ctx.close()
    # ---------- index.html：書房首頁（插畫手帳風第 2 批） ----------
    ctx, pg, errs = new_page(f'{B}/index.html', 360, 640)
    pg.wait_for_selector('[data-view="home"]:not([hidden]) #frameLink[href^="#/exam/"]', timeout=15000)
    ok('書房：首頁時隱藏內頁頁首與頁尾，快捷列首頁亮起', pg.locator('.site-header').is_hidden() and pg.locator('.site-footer').is_hidden() and pg.locator('.dock a[data-route="home"]').get_attribute('aria-current') == 'page')
    ok('書房：書櫃連到學習資料庫、鑰匙連到家長登入、筆記本連到成長圖表', pg.locator('.hot--shelf').get_attribute('href') == 'materials.html' and pg.locator('.hot--key').get_attribute('href') == 'entry.html' and pg.locator('.hot--notebook').get_attribute('href') == '#/growth')
    ok('書房：Enisa＝小女孩（揮手）、Milo＝小男孩', pg.locator('#nametagGirl').inner_text() == 'Enisa' and pg.locator('#nametagBoy').inner_text() == 'Milo' and pg.locator('.room-wrap').get_attribute('data-active') == 'girl' and pg.locator('#kidGirl').get_attribute('aria-pressed') == 'true')
    ok('書房：掛框有最新段考與總評、已記錄次數', pg.locator('.frame-content__avg').count() == 1 and '已記錄' in pg.locator('#roomProgress').inner_text())
    hit = pg.evaluate("""() => [...document.querySelectorAll('.hot')].filter((h) => !h.hidden).map((h) => {
      const b = h.getBoundingClientRect(); const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return { n: h.className, w: Math.round(b.width), h: Math.round(b.height), ok: top === h };
    })""")
    ok('書房 360×640：每個點擊區 ≥ 44 px，中心點點得到自己', all(x['w'] >= 44 and x['h'] >= 44 and x['ok'] for x in hit), json.dumps([x for x in hit if not (x['w'] >= 44 and x['h'] >= 44 and x['ok'])], ensure_ascii=False))
    dock_top = pg.evaluate("document.querySelector('.dock').getBoundingClientRect().top")
    low = pg.evaluate("Math.max(...[...document.querySelectorAll('.hot--girl, .hot--boy, .nametag')].map((e) => e.getBoundingClientRect().bottom))")
    ok('書房 360×640：人物與名牌都在快捷列上方、沒有橫向捲動', low <= dock_top and pg.evaluate(LAYOUT)['over'] == 0, f'{low} / {dock_top}')
    pg.screenshot(path=str(OUT / 'nav-room_360.png'))
    pg.click('#puppyBtn')
    ok('書房：點小狗出現小語，再點泡泡收起', pg.locator('#roomBubble').is_visible() and pg.locator('#puppyBtn').get_attribute('aria-expanded') == 'true')
    pg.click('#roomBubble')
    ok('（承上）泡泡已收起', pg.locator('#roomBubble').is_hidden())
    before = pg.evaluate('document.body.dataset.time'); pg.click('#lampBtn')
    ok('書房：拉吊燈切換日夜', pg.evaluate('document.body.dataset.time') != before)
    # 第 4 批：彩蛋（純前端、不記次數）
    ok('書房：書房與快捷列 touch-action 為 manipulation（連點不雙擊縮放）',
       pg.evaluate("[...document.querySelectorAll('.room-wrap, .dock')].map((e) => getComputedStyle(e).touchAction).join()") == 'manipulation,manipulation')
    sky_fx = lambda tm: '#roomSky .sky-meteor' if tm == 'night' else '#roomSky .sky-bird'
    t = pg.evaluate('document.body.dataset.time')
    pg.click('#windowBtn')
    n1 = pg.locator('#roomSky > *').count()
    ok('彩蛋：點窗戶 1 下就出現' + ('流星' if t == 'night' else '小鳥'), n1 >= 1 and pg.locator(sky_fx(t)).count() >= 1)
    for _ in range(3): pg.click('#windowBtn')
    ok('彩蛋：播放中連點窗戶不重複出現', pg.locator('#roomSky > *').count() == n1)
    pg.wait_for_function("document.querySelectorAll('#roomSky > *').length === 0", timeout=4000)
    pg.click('#lampBtn'); t2 = pg.evaluate('document.body.dataset.time')
    pg.click('#windowBtn')
    ok('彩蛋：切換日夜後換成' + ('流星' if t2 == 'night' else '小鳥'), pg.locator(sky_fx(t2)).count() >= 1)
    pg.wait_for_function("document.querySelectorAll('#roomSky > *').length === 0", timeout=4000)
    # 傍晚（只能從時間進入）也是小鳥
    pg.evaluate("document.body.dataset.time = 'evening'"); pg.click('#windowBtn')
    ok('彩蛋：傍晚點窗戶 1 下出現小鳥', pg.locator('#roomSky .sky-bird').count() == 2 and pg.locator('#roomSky .sky-meteor').count() == 0)
    pg.wait_for_function("document.querySelectorAll('#roomSky > *').length === 0", timeout=4000)
    # 流星：暫停動畫抽 3 個時間點，往左下移動，亮端（頭）在左下
    pg.evaluate("document.body.dataset.time = 'night'"); pg.click('#windowBtn')
    pts = pg.evaluate("""() => {
      const m = document.querySelector('#roomSky .sky-meteor'); const a = m.getAnimations()[0]; a.pause();
      return [100, 500, 900].map((t) => { a.currentTime = t; const r = m.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    }""")
    bg = pg.evaluate("getComputedStyle(document.querySelector('#roomSky .sky-meteor')).backgroundImage")
    head_left = bg.index('0.95') < bg.index(', rgba(255, 250, 220, 0)') if ', rgba(255, 250, 220, 0)' in bg else False
    ok('彩蛋：流星由右上往左下（x 遞減、y 遞增），亮端在前', pts[0][0] > pts[1][0] > pts[2][0] and pts[0][1] < pts[1][1] < pts[2][1] and head_left, f'{pts} {bg}')
    pg.evaluate("document.querySelector('#roomSky .sky-meteor').getAnimations()[0].finish()")
    pg.evaluate(f"document.body.dataset.time = '{t2}'")
    pg.wait_for_function("document.querySelectorAll('#roomSky > *').length === 0", timeout=4000)
    pg.emulate_media(reduced_motion='reduce'); pg.click('#windowBtn')
    ok('彩蛋：減少動態效果時窗外不播動畫', pg.evaluate("[...document.querySelectorAll('#roomSky > *')].every((e) => getComputedStyle(e).display === 'none')"))
    pg.emulate_media(reduced_motion='no-preference')
    pg.wait_for_function("document.querySelectorAll('#roomSky > *').length === 0", timeout=4000)
    pg.click('#plantBtn')
    ok('彩蛋：點盆栽，葉子抖動並掉一片葉子', pg.locator('#plantSway.is-shaking').count() == 1 and pg.locator('.room .leaf-fall').count() == 1)
    pg.wait_for_timeout(3400)
    ok('（承上）動畫元素播完就移除', pg.locator('#roomSky > *, .room .leaf-fall, #plantSway.is-shaking').count() == 0)
    q0 = pg.evaluate("document.getElementById('roomBubble').textContent")
    pg.click('#kidGirl'); pg.wait_for_timeout(600)
    ok('彩蛋：點目前選到的人物冒出愛心、換一句小語，不切換學生', pg.locator('.room .heart').count() >= 3 and pg.locator('#roomBubble').is_visible()
       and pg.evaluate("document.getElementById('roomBubble').textContent") != q0 and pg.locator('.room-wrap').get_attribute('data-active') == 'girl', q0)
    pg.wait_for_timeout(1800)
    b = pg.locator('#kidGirl').bounding_box()
    pg.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2); pg.mouse.down(); pg.wait_for_timeout(1050)
    n_hold = pg.locator('.room .heart').count()
    pg.mouse.up(); pg.wait_for_timeout(500)
    ok('彩蛋：長按人物冒出愛心，放開後不重複觸發', n_hold == 5 and pg.locator('.room .heart').count() == 5 and pg.evaluate('state.skipCheerClick') is False, f'{n_hold}')
    pg.click('#roomBubble')
    for _ in range(3): pg.click('#puppyBtn')
    ok('彩蛋：連點小狗 3 下伸懶腰，泡泡收起', pg.locator('#puppySprite').get_attribute('data-pose') == 'stretch' and 'puppy-stretch' in pg.locator('#puppySprite').get_attribute('src') and pg.locator('#roomBubble').is_hidden())
    pg.wait_for_timeout(1500)
    ok('（承上）接著打呵欠', pg.locator('#puppySprite').get_attribute('data-pose') == 'yawn')
    pg.wait_for_timeout(1400)
    ok('（承上）最後睡回去，圖片都載入成功', pg.locator('#puppySprite').get_attribute('data-pose') == 'sleep' and pg.evaluate("document.getElementById('puppySprite').naturalWidth") > 0)
    pg.click('#kidBoy'); pg.wait_for_timeout(200)
    ok('書房：點小男孩切換到 Milo，焦點留在小男孩', pg.locator('.room-wrap').get_attribute('data-active') == 'boy' and pg.evaluate("document.activeElement.id") == 'kidBoy')
    pg.click('#kidGirl'); pg.wait_for_timeout(200)
    pg.click('#frameLink'); pg.wait_for_selector('[data-exam-back]')
    ok('書房掛框 → 段考回顧：返回「回首頁」，快捷列首頁標示來源', pg.locator('[data-exam-back]').inner_text() == '回首頁' and pg.locator('.dock a[data-route="home"]').get_attribute('aria-current') == 'true')
    pg.click('[data-exam-back]'); pg.wait_for_selector('[data-view="home"]:not([hidden])')
    pg.click('.room-pill--journal'); pg.wait_for_selector('#tiles .tile')
    ok('打開手帳：原首頁卡片都在，頁首顯示學生膠囊', pg.locator('#verdictCard h2').count() == 1 and pg.locator('#milestoneCard h2').count() == 1 and pg.locator('#kidChipName').inner_text() == 'Enisa')
    pg.click('#kidChip'); pg.wait_for_timeout(200)
    ok('打開手帳：點膠囊換成 Milo，留在同一頁', pg.locator('#kidChipName').inner_text() == 'Milo' and pg.evaluate('location.hash') == '#/journal' and 'Milo' in pg.locator('#greetName').inner_text())
    pg.reload(); pg.wait_for_selector('#tiles .tile')
    ok('重新整理後記得上次選的學生', pg.locator('#kidChipName').inner_text() == 'Milo')
    r = pg.evaluate(LAYOUT)
    ok('打開手帳 360px：沒有橫向捲動、觸控目標 ≥ 44 px', r['over'] == 0 and not r['small'], json.dumps(r, ensure_ascii=False))
    ok('書房與手帳沒有 JS 錯誤', not errs, ' | '.join(errs[:2]))
    ctx.close()
    # 節日佈置：依月份自動顯示（固定日期測試）
    for when, season in [('2026-12-20T10:00:00', 'xmas'), ('2027-02-03T10:00:00', 'newyear'), ('2027-09-01T10:00:00', 'school'), ('2027-05-10T10:00:00', '')]:
        ctx, pg, errs = new_page(f'{B}/index.html', 360, 640, fixed_time=when)
        pg.wait_for_selector('#frameLink[href^="#/exam/"]', timeout=15000)
        shown = pg.evaluate("[...document.querySelectorAll('.decor')].filter((d) => getComputedStyle(d).display !== 'none').map((d) => d.className)")
        loaded = pg.wait_for_function(f"[...document.querySelectorAll('.decor--{season}')].every((d) => d.complete && d.naturalWidth > 0)", timeout=5000) if season else True
        ok(f'節日佈置 {when[:7]}：' + (season or '不佈置'), pg.locator('.room-wrap').get_attribute('data-season') == season and len(shown) == (1 if season else 0) and (not season or season in shown[0]) and bool(loaded), str(shown))
        if season == 'xmas': pg.screenshot(path=str(OUT / 'nav-room-xmas_360.png'))
        ctx.close()

    ctx, pg, errs = new_page(f'{B}/index.html?fake=indexfail')
    pg.wait_for_selector('#loadActions:not([hidden])')
    ok('成長記錄本（資料讀取失敗）：有重新整理，快捷列與頁尾出口仍在', pg.locator('#reloadBtn').is_visible() and pg.locator('.dock a[href="materials.html"]').is_visible() and exits(pg, 'entry.html') == ['家長登入'])
    ctx.close()
    ctx, pg, errs = new_page(f'{B}/index.html?fake=nostudents')
    pg.wait_for_function("document.getElementById('loadMsg').textContent.includes('還沒有學生')")
    ok('成長記錄本（還沒有學生資料）：頁尾出口仍在', exits(pg, 'entry.html') == ['家長登入'])
    ctx.close()

    # ---------- entry.html ----------
    ctx, pg, errs = new_page(f'{B}/entry.html')
    pg.wait_for_selector('#entryPanel:not([hidden])')
    ok('家長管理（登入後）：頁首有「回成長記錄本」', exits(pg) == ['回成長記錄本'], str(exits(pg)))
    ok('家長管理：頁首有「學習資料庫（孩子端預覽）」', '學習資料庫（孩子端預覽）' in exits(pg, 'materials.html'), str(exits(pg, 'materials.html')))
    ok('家長管理：品牌文字連到 #/scores', pg.locator('a.brand').get_attribute('href') == '#/scores')
    pg.evaluate("location.hash = '#/materials'"); pg.wait_for_selector('#matTree li')
    ok('學習資料頁標題旁有「孩子端預覽」（報讀器會念出學習資料庫）', any(x.endswith('孩子端預覽') and x.startswith('學習資料庫') for x in exits(pg, 'materials.html')))
    pg.locator('.site-links a', has_text='學習資料庫').click()
    pg.wait_for_selector('[data-view="home"]:not([hidden])', timeout=10000)
    ok('管理員：家長管理 → 學習資料庫一次點擊', pg.url.endswith('materials.html'))
    ok('學習資料庫（管理員）：頁首有「回家長管理」與「回成長記錄本」', '回家長管理' in exits(pg, 'entry.html') and '回成長記錄本' in exits(pg))
    pg.locator('#adminBackLink').click()
    pg.wait_for_selector('#matTree li', timeout=10000)
    ok('管理員：學習資料庫 → 家長管理（直接到學習資料頁）一次點擊', '#/materials' in pg.url)
    pg.set_viewport_size({'width': 1280, 'height': 700}); pg.wait_for_timeout(300)
    pg.evaluate('window.scrollTo(0, 2000)'); pg.wait_for_timeout(300)
    gap = pg.evaluate("document.querySelector('.admin-nav a').getBoundingClientRect().top - document.querySelector('.site-header').getBoundingClientRect().bottom")
    ok('家長管理 1280px：往下捲動後，左側選單第一項不被頁首蓋住', gap >= 0, f'間距 {gap}px')
    pg.evaluate('window.scrollTo(0, 0)')
    for w in (360, 820):
        pg.set_viewport_size({'width': w, 'height': 800}); pg.wait_for_timeout(300)
        r = pg.evaluate(LAYOUT)
        ok(f'家長管理 {w}px：沒有橫向捲動、觸控目標 ≥ 44 px', r['over'] == 0 and not r['small'], json.dumps(r, ensure_ascii=False))
        pg.screenshot(path=str(OUT / f'nav-entry_{w}.png'), clip={'x': 0, 'y': 0, 'width': w, 'height': 420})
    # 未儲存提醒：段考成績輸入到一半就點頁首連結
    pg.set_viewport_size({'width': 1280, 'height': 900})
    pg.evaluate("location.hash = '#/scores'"); pg.wait_for_selector('#subjectInputs input:not([disabled])', timeout=10000)
    pg.locator('#subjectInputs input').first.fill('88')
    seen = []
    pg.once('dialog', lambda d: (seen.append(d.message), d.dismiss()))
    pg.locator('.site-links a', has_text='回成長記錄本').click(); pg.wait_for_timeout(500)
    ok('有未儲存的成績時點頁首連結：先確認，按取消就留在原頁', bool(seen) and '尚未儲存' in seen[0] and pg.url.split('#')[0].endswith('entry.html'), str(seen))
    pg.once('dialog', lambda d: d.accept())
    pg.locator('.site-links a', has_text='回成長記錄本').click(); pg.wait_for_url('**/index.html', timeout=10000)
    ok('確認離開後才到成長記錄本', pg.url.endswith('index.html'))
    ok('entry 沒有 JS 錯誤', not errs, ' | '.join(errs[:2]))
    ctx.close()
    ctx, pg, errs = new_page(f'{B}/entry.html?fake=other')
    pg.wait_for_selector('#noAccessPanel:not([hidden])')
    ok('家長管理（無權限）：卡片裡有回成長記錄本、頁首站台列隱藏、品牌連到成長記錄本', sorted(exits(pg)) == sorted(['回成長記錄本', '成長記錄本・家長管理']) and pg.locator('#siteLinks').is_hidden(), str(exits(pg)))
    ctx.close()
    ctx, pg, errs = new_page(f'{B}/entry.html?fake=studentsfail')
    pg.wait_for_selector('#loadActions:not([hidden])')
    ok('家長管理（學生資料讀取失敗）：有重新整理與回成長記錄本', '回成長記錄本' in exits(pg) and pg.locator('#reloadBtn').is_visible(), str(exits(pg)))
    ctx.close()
    ctx, pg, errs = new_page(f'{B}/entry.html?fake=anon')
    pg.wait_for_selector('#loginGate:not([hidden])')
    ok('家長管理（登入前）：有「回成長記錄本」、頁首站台列隱藏', '回成長記錄本' in exits(pg) and pg.locator('#siteLinks').is_hidden(), str(exits(pg)))
    ctx.close()
    ctx, pg, errs = new_page(f'{B}/entry.html?fake=error')
    pg.wait_for_selector('#loadActions:not([hidden])')
    ok('家長管理（無法確認登入狀態）：有重新整理與「回成長記錄本」', '回成長記錄本' in exits(pg) and pg.locator('#reloadBtn').is_visible(), str(exits(pg)))
    ctx.close()

    # ---------- materials.html ----------
    ctx, pg, errs = new_page(f'{B}/materials.html?fake=anon')
    pg.wait_for_selector('[data-view="login"]:not([hidden])')
    ok('學習資料庫（登入前）：有「回成長記錄本」', '回成長記錄本' in exits(pg), str(exits(pg)))
    pg.fill('#loginEmail', 'viewer@example.test'); pg.fill('#loginPw', 'correct-horse-battery'); pg.click('#loginBtn')
    pg.wait_for_selector('[data-view="home"]:not([hidden])')
    ok('學習資料庫（觀看帳號）：頁首有「回成長記錄本」，沒有「回家長管理」', exits(pg) == ['回成長記錄本'] and pg.locator('#adminBackLink').is_hidden(), str(exits(pg)))
    ok('學習資料庫：品牌文字連到 #/home', pg.locator('a.brand').get_attribute('href') == '#/home')
    ok('學習資料庫：底部快捷列 5 顆，學習資料庫亮起', pg.locator('.dock a').count() == 5 and pg.locator('.dock a[aria-current="page"]').inner_text() == '學習資料庫')
    pg.locator('.cat-tile', has_text='自然').click(); pg.wait_for_selector('[data-view="folder"]:not([hidden])')
    ok('資料夾：頁首「回成長記錄本」與「上一層」都在', exits(pg) == ['回成長記錄本'] and pg.locator('#upLink').is_visible())
    pg.evaluate("location.hash = '#/home'"); pg.locator('.cat-tile', has_text='國文').click(); pg.wait_for_selector('#folderEmpty:not([hidden])')
    ok('空資料夾：有回成長記錄本與上一層', exits(pg) == ['回成長記錄本'] and pg.locator('#upLink').is_visible())
    pg.evaluate("location.hash = '#/search/' + encodeURIComponent('理化')"); pg.wait_for_selector('[data-view="search"]:not([hidden])')
    ok('搜尋結果：「學習資料庫首頁」在搜尋框上方', pg.evaluate("(() => { const v = document.querySelector('[data-view=search]'); return v.querySelector('.folder-nav').getBoundingClientRect().top < v.querySelector('.search').getBoundingClientRect().top; })()"))
    for w in (360, 820):
        pg.set_viewport_size({'width': w, 'height': 800}); pg.evaluate("location.hash = '#/home'"); pg.wait_for_timeout(400)
        r = pg.evaluate(LAYOUT)
        ok(f'學習資料庫 {w}px：沒有橫向捲動、觸控目標 ≥ 44 px', r['over'] == 0 and not r['small'], json.dumps(r, ensure_ascii=False))
        pg.screenshot(path=str(OUT / f'nav-materials_{w}.png'), clip={'x': 0, 'y': 0, 'width': w, 'height': 420})
    pg.click('#logoutBtn'); pg.wait_for_selector('[data-view="login"]:not([hidden])')
    ok('登出後頁首站台列隱藏', pg.locator('#siteLinks').is_hidden())
    pg.evaluate('window.__fail.rpcViewer = 1')
    pg.fill('#loginEmail', 'viewer@example.test'); pg.fill('#loginPw', 'correct-horse-battery'); pg.click('#loginBtn')
    pg.wait_for_selector('#retryBox:not([hidden])')
    ok('學習資料庫（無法確認）：有重新整理與「回成長記錄本」', '回成長記錄本' in exits(pg) and pg.locator('#retryBtn').is_visible(), str(exits(pg)))
    ok('materials 沒有 JS 錯誤', not errs, ' | '.join(errs[:2]))
    pg.click('#retryBtn'); pg.wait_for_selector('[data-view="home"]:not([hidden])')
    pg.click('#logoutBtn'); pg.wait_for_selector('[data-view="login"]:not([hidden])')
    pg.fill('#loginEmail', 'other@example.test'); pg.fill('#loginPw', 'correct-horse-battery'); pg.click('#loginBtn')
    pg.wait_for_selector('[data-view="noaccess"]:not([hidden])')
    ok('學習資料庫（無權限）：卡片裡有回成長記錄本，頁首站台列不重複', exits(pg).count('回成長記錄本') == 1 and pg.locator('#siteLinks').is_hidden(), str(exits(pg)))
    pg.click('#noAccessLogout'); pg.wait_for_selector('[data-view="login"]:not([hidden])')
    pg.evaluate('window.__fail.selectMaterials = 1')
    pg.fill('#loginEmail', 'viewer@example.test'); pg.fill('#loginPw', 'correct-horse-battery'); pg.click('#loginBtn')
    pg.wait_for_selector('#retryBox:not([hidden])')
    ok('學習資料庫（學習資料讀取失敗）：有重新整理與回成長記錄本、頁首站台列不重複', exits(pg).count('回成長記錄本') == 1 and pg.locator('#siteLinks').is_hidden(), str(exits(pg)))
    ctx.close()
    ctx, pg, errs = new_page(f'{B}/materials.html')  # 預設是管理員 session
    pg.wait_for_selector('[data-view="home"]:not([hidden])')
    ok('學習資料庫（管理員）：警示框只留登出鈕，回家長管理在頁首', pg.locator('#adminNotice a').count() == 0 and pg.locator('#adminLogout').is_visible() and exits(pg, 'entry.html') == ['回家長管理'], str(exits(pg)))
    pg.set_viewport_size({'width': 360, 'height': 800}); pg.wait_for_timeout(300)
    r = pg.evaluate(LAYOUT)
    ok('學習資料庫（管理員）360px：沒有橫向捲動、觸控目標 ≥ 44 px', r['over'] == 0 and not r['small'], json.dumps(r, ensure_ascii=False))
    pg.screenshot(path=str(OUT / 'nav-materials-admin_360.png'), clip={'x': 0, 'y': 0, 'width': 360, 'height': 520})
    ctx.close()
    br.close()

server.terminate()
for s_, l, n in results:
    print(f'{s_} {l}' + (f'（{n}）' if n else ''))
print(f"\n通過 {sum(1 for r in results if r[0] == '✓')}／{len(results)}")
