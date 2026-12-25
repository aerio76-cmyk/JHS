# 家長端「校排名刪除」與「目標分數」端對端測試：本機 http 伺服器 + 假 Supabase（攔截 CDN），不連任何真實服務。
import re, sys, pathlib, subprocess, time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = pathlib.Path(__file__).parent / 'screenshots'
OUT.mkdir(parents=True, exist_ok=True)
FAKE = (pathlib.Path(__file__).parent / 'fakeSupabase.js').read_text(encoding='utf-8')
CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2/dist/umd/supabase.js'
PORT = 8768
BASE = f'http://127.0.0.1:{PORT}/entry.html'
CHANNEL = sys.argv[1] if len(sys.argv) > 1 else 'msedge'  # 沒有 Edge 的環境用 chromium

results = []
def ok(label, cond, note=''):
    results.append(('✓' if cond else '✗', label, note))

server = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'], cwd=str(ROOT), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(**({} if CHANNEL == 'chromium' else {'channel': CHANNEL}))

        def new_page(route, w=390, h=844, csp=False):
            ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, bypass_csp=not csp)
            pg = ctx.new_page()
            errs = []
            pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.route(CDN, lambda r: r.fulfill(status=200, content_type='application/javascript', body=FAKE))
            def strip_sri(r):
                resp = r.fetch()
                r.fulfill(response=resp, body=re.sub(r'\s+integrity="[^"]+"', '', resp.text()))
            pg.route('**/entry.html*', strip_sri)
            pg.route('**/*.supabase.co/**', lambda r: r.abort())
            pg.goto(BASE + route)
            return ctx, pg, errs

        status = lambda pg: pg.locator('#rankStatus').inner_text()
        msg = lambda pg, kind: pg.locator(f'[data-msg="rank"] .msg--{kind}').inner_text()
        ranks = lambda pg: pg.evaluate("window.__fake.db.exam_rankings.map(r => [r.exam_type, r.rank])")
        dels = lambda pg: pg.evaluate("window.__fake.log.filter(x => x[0] === 'exam_rankings' && x[1] === 'delete').length")
        def answer(pg, accept):
            seen = []
            pg.once('dialog', lambda d: (seen.append(d.message), d.accept() if accept else d.dismiss()))
            pg.click('#rankDeleteBtn')
            pg.wait_for_timeout(250)
            return seen
        def pick(pg, exam):
            pg.select_option('#rankExamType', str(exam))
            pg.wait_for_function("!document.getElementById('rankFields').disabled")

        # ---------- 校排名刪除 ----------
        ctx, pg, errs = new_page('#/ranks')
        pg.wait_for_selector('#rankDeleteBtn:visible')
        # 再補第三次，才能測中間那一次
        pg.evaluate("window.__fake.db.exam_rankings.push({ ...window.__fake.db.exam_rankings[0], id: 3, exam_type: 3, rank: 20 })")
        scores = pg.evaluate('JSON.stringify(window.__fake.db.exam_scores)')
        pick(pg, 2)
        ok('已有排名：顯示刪除按鈕', pg.locator('#rankDeleteBtn').is_visible() and '第 30 名' in status(pg), status(pg))
        box = pg.locator('#rankDeleteBtn').bounding_box()
        ok('按鈕觸控高度 ≥ 44 px、沒有橫向捲動', box['height'] >= 44 and pg.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), str(box))
        pg.screenshot(path=str(OUT / 'rank-01-button.png'))

        pg.fill('#rankValue', '7')
        seen = answer(pg, False)
        ok('確認視窗寫出學生、段考與已儲存的名次（不是輸入框裡的數字）', len(seen) == 1 and all(x in seen[0] for x in ['Enisa', '國一上', '第二次', '第 30 名', '300 人']), str(seen))
        ok('按取消：沒有送出刪除，輸入內容保留', dels(pg) == 0 and pg.input_value('#rankValue') == '7')

        pg.evaluate('window.__fail.deleteRankNetwork = 1')
        answer(pg, True)
        ok('網路失敗：顯示錯誤、內容保留、按鈕可再按', '刪除失敗' in msg(pg, 'error') and pg.input_value('#rankValue') == '7' and pg.locator('#rankDeleteBtn').is_enabled() and pg.locator('#rankDeleteBtn').inner_text() == '刪除這次排名' and len(ranks(pg)) == 3, msg(pg, 'error'))
        pg.evaluate('window.__fail.deleteRankDenied = 1')
        answer(pg, True)
        ok('沒有權限（0 筆且資料還在）：說明權限問題', '沒有寫入權限' in msg(pg, 'error') and len(ranks(pg)) == 3, msg(pg, 'error'))

        pg.evaluate("window.__fake.db.exam_rankings.find(r => r.exam_type === 2).rank = 28")
        answer(pg, True)
        ok('其他裝置改過名次：不刪除，並更新畫面', len(ranks(pg)) == 3 and '其他裝置改過' in msg(pg, 'error') and pg.input_value('#rankValue') == '28', msg(pg, 'error'))

        n = dels(pg)
        pg.once('dialog', lambda d: d.accept())
        pg.evaluate("(() => { const b = document.getElementById('rankDeleteBtn'); b.click(); b.click(); b.click(); })()")
        pg.wait_for_timeout(300)
        ok('刪除中間那次：連按三下只送出一次，其他次保留', dels(pg) - n == 1 and ranks(pg) == [[1, 35], [3, 20]], f'{dels(pg) - n} {ranks(pg)}')
        ok('刪除後顯示原本的名次與人數、欄位清空、按鈕消失', '第 28 名／共 300 人' in msg(pg, 'ok') and pg.input_value('#rankValue') == '' and pg.locator('#rankDeleteBtn').is_hidden() and '還沒有排名紀錄' in status(pg), msg(pg, 'ok'))
        ok('按鈕消失後焦點回到標題', pg.evaluate("document.activeElement.id") == 'ranksTitle')
        ok('成績完全沒有變動', pg.evaluate('JSON.stringify(window.__fake.db.exam_scores)') == scores)
        pg.screenshot(path=str(OUT / 'rank-02-deleted.png'))

        pg.fill('#rankValue', '28'); pg.fill('#rankTotal', '300'); pg.click('#rankForm [type="submit"]')
        pg.wait_for_selector('#rankDeleteBtn:visible')
        ok('照著數字重新輸入可以存回，按鈕再出現', sorted(ranks(pg)) == [[1, 35], [2, 28], [3, 20]])

        pick(pg, 1); answer(pg, True)
        ok('刪除第一次', sorted(ranks(pg)) == [[2, 28], [3, 20]])
        pick(pg, 3); answer(pg, True)
        ok('刪除最後一次', ranks(pg) == [[2, 28]])
        pick(pg, 2)
        pg.evaluate("window.__fake.db.exam_rankings.length = 0")
        answer(pg, True)
        ok('其他裝置已先刪除：說明已經沒有排名，不誤報權限', '已經沒有排名' in msg(pg, 'ok') and msg(pg, 'error') == '' and pg.locator('#rankDeleteBtn').is_hidden(), msg(pg, 'ok'))
        pg.select_option('#rankStudent', index=1)
        pg.wait_for_function("!document.getElementById('rankFields').disabled")
        ok('沒有排名的學生：不顯示刪除按鈕', pg.locator('#rankDeleteBtn').is_hidden())
        ok('除了故意失敗的那次，沒有 JS 錯誤', len(errs) == 1, ' | '.join(errs[:3]))
        ctx.close()

        # ---------- 目標分數（科目代碼同 seed_data.sql） ----------
        ctx, pg, errs = new_page('#/students')
        card = pg.locator('#studentCards > *').first
        card.wait_for()
        goals = card.locator('.goal-inputs input')
        for i, v in enumerate([84, 85, 86, 87, 88, 89]):
            goals.nth(i).fill(str(v))
        card.locator('button', has_text='儲存').click()
        pg.wait_for_function("Object.keys(window.__fake.db.students[0].goals).length === 6")
        got = pg.evaluate('window.__fake.db.students[0].goals')
        ok('平均與五科目標以正式的科目代碼儲存', got == {'average': 84, 'chi': 85, 'eng': 86, 'math': 87, 'sci': 88, 'soc': 89}, str(got))
        ok('目標分數頁沒有 JS 錯誤', not errs, ' | '.join(errs[:3]))
        ctx.close()

        ctx, pg, errs = new_page('#/ranks', 1280, 900, csp=True)
        pg.wait_for_selector('#rankDeleteBtn:visible')
        answer(pg, True)
        ok('正式 CSP 下刪除沒有違規或錯誤', '已刪除' in msg(pg, 'ok') and not errs, ' | '.join(errs[:3]))
        ctx.close()
        b.close()
finally:
    server.terminate()

for s_, l, n in results:
    print(f'{s_} {l}' + (f'（{n}）' if n else ''))
passed = sum(r[0] == '✓' for r in results)
print(f'\n通過 {passed}／{len(results)}')
sys.exit(passed != len(results))
