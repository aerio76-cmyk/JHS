# 成長記錄本（JHS）

國中學業成長記錄網頁工具：段考成績紀錄 + 成長分析，一律「跟自己比」。
純前端（無框架）+ GitHub Pages + Chart.js + Supabase（資料庫／Auth／Storage）。
規格見 `國中學業成長記錄網頁工具_規劃書_v2.8.md`（舊版規劃書在 `docs/archive/`）。

## 初次設定步驟

### 1. 建立資料庫

到 Supabase 專案的 SQL Editor，依序貼上執行：

1. `supabase/schema.sql`（建表 + RLS 政策 + 頭像用的 `avatars` Storage bucket）
2. `supabase/seed_data.sql`（5 科科目清單 + 32 筆勵志小語）

**`schema.sql` 只能用在全新專案**；既有專案只執行 `supabase/patches/` 內的檔案。`schema.sql` 開頭有保護：資料庫裡已經有 JHS 的資料表時會自動中止、什麼都不改。要重建既有資料庫，見下方「資料庫重建」。

### 2. 手動塞入第一筆白名單資料（不要寫進版控）

`admins` 表的 RLS 只有 super_admin 能新增資料，所以第一筆一定要手動塞，之後才能在網站上用
「白名單管理」介面新增其他人。到 SQL Editor 執行（把 email 換成你的）：

```sql
insert into admins (email, role) values ('你的Email', 'super_admin');
```

同樣道理，兩個學生的資料也建議手動塞。`name` 是前台顯示的英文名（不要填真實姓名），
`theme_color` 是 `#RRGGBB` 主題色，`avatar_preset` 是內建頭像代號：

```sql
insert into students (name, theme_color, avatar_preset, enrolled_year) values
  ('Enisa', '#F28B6D', 'cat', 你的入學年度),
  ('Milo', '#3FA796', 'bear', 你的入學年度);
```

這兩段指令都**不要**存成檔案進 git，執行完就可以關掉分頁忘記它。

### 3. 填入 Supabase 連線資訊

打開 `js/config.js`，把 `SUPABASE_URL` 跟 `SUPABASE_ANON_KEY` 換成你 Supabase 專案
Settings → API 頁面看到的值。這組 anon key 設計上就是公開的，可以放心 commit 進 git，
安全性由 RLS 把關。

### 4. 設定 Google OAuth 登入

Supabase Dashboard → Authentication → Providers → Google，照官方引導設定 Google Cloud
OAuth Client ID/Secret。**Redirect URL** 記得設定成你的 GitHub Pages 網址（例如
`https://aerio76-cmyk.github.io/JHS/entry.html`），不然登入後會跳轉失敗。

建議設定：**平時關閉「Allow new users to sign up」**，只讓既有帳號登入。這時家長的 Google 帳號必須
已經存在於 Authentication → Users，且 email 跟 `admins` 白名單一致，否則第一次登入會被拒絕。

新增家長時：
1. 在家長端「白名單」加入對方 email。
2. Google Cloud → OAuth「目標對象」→ 測試使用者加入對方（測試狀態最多 100 位）。
3. Supabase 暫時開啟註冊 → 請對方用 Google 登入一次 → 確認 Users 出現對方 → 立刻關閉。

### 5. 開通 GitHub Pages

Repo Settings → Pages → Source 選 `main` 分支 / root，存檔後等幾分鐘即可透過
`https://aerio76-cmyk.github.io/JHS/` 瀏覽。

## 資料庫重建

v2.0 改版時（2026-10-19）資料庫是空的，所以直接刪除重建，沒有走遷移。之後若要重建：
必須先清空舊的 JHS 資料表（`schema.sql` 偵測到既有資料表會中止），再依序執行 `schema.sql`、`seed_data.sql`、
上面第 2 步的白名單／學生 insert，最後執行 `supabase/patches/` 內的檔案。
清空與重建的合併版放在本機的 `supabase/*.local.sql`（含 email，已被 `.gitignore` 排除）。
本機 rebuild 檔**不含** `supabase/patches/`，跑完 rebuild 後要另外執行 patches。
**重建會刪除所有成績，執行前請先下載完整備份。**

在 SQL Editor 執行任何檔案被中止後，如果接下來的查詢出現 `current transaction is aborted`，先單獨執行一次 `rollback;` 再繼續。

## 備份與還原

Supabase 免費方案沒有自動備份，請用家長端「資料備份」自己下載：

- **什麼時候**：每次輸入完一批成績後下載一次，至少每學期一次。
- **下載什麼**：「完整備份（JSON）」用來還原；「成績（CSV）」「校排名（CSV）」可以用 Excel 直接開啟（已含 BOM，中文不會亂碼）。
- **存在哪裡**：除了這台電腦，再存一份到雲端硬碟或隨身碟。檔案內有學生英文名與成績，請當成私人資料保管。
- **不在備份裡的**：頭像照片與頭像網址（還原到原本的資料庫時頭像維持原狀；還原到新資料庫時顯示預設頭像）、白名單、勵志小語（在 `seed_data.sql`）。
- 下載時請不要同時在其他裝置輸入成績，避免備份抓到一半的資料。

還原步驟：

1. 家長端「資料備份」→「選擇備份檔並產生 SQL」，選 JSON 備份檔，下載產生的 `.sql`。網站不會直接改資料庫。
2. 到 Supabase Dashboard → SQL Editor 貼上整份內容後執行。整份是一個 transaction，失敗會全部還原。
3. 最後的查詢會列出學生、成績、排名筆數，應該跟備份一致。

還原會**新增或覆蓋**同一位學生（以學生 id 比對）、同一次段考的資料，**不會刪除**備份裡沒有的資料。
如果資料庫裡已有**同名但 id 不同**的學生（例如重建資料庫時重新建立了學生），還原會自動中止並說明原因，
請先刪除那位學生（他的成績會一起刪除）或改在空的資料庫還原。

只用自己從家長端下載的備份檔，不要用別人傳來的檔案；網站產生 SQL 前會檢查檔案內容，不合格就拒絕。
建議先在測試用的 Supabase 專案試跑，再用在正式資料庫。

**試跑前請先確認目前開啟的是測試專案**：測試專案的名稱不要跟正式專案相同。後台左上角的 `main PRODUCTION`
標籤是每個專案預設分支的名稱，每個專案都會顯示，**不能用來分辨正式或測試**；請看專案名稱。

## 安全強化 patch

`supabase/patches/2026-10-19_security_hardening.sql`（2026-10-19 安全稽核後新增），在 `schema.sql` 之後執行：

- 白名單判斷改用 **Google 登入身分的 email**（`auth.identities`），使用者自己改不了，不再信任可被修改的帳號 email。
- `admins` 只能新增／刪除一般管理員；`students.name` 限英文名；`avatar_url` 限本專案 avatars bucket。
- 檔內寫死本專案的 project ref（頭像網址檢查用），換專案時要一併修改。
- **執行前提**：每個 super_admin 都要先用 Google 登入過一次；否則 patch 會自動中止（避免把自己鎖在門外）。
- 新專案的順序：`schema.sql` → `seed_data.sql` → 用 Google 登入一次 → 手動 insert 白名單 → 這份 patch。

Authentication 設定建議：**Confirm email、Secure email change 保持開啟**；Redirect URLs 只放精確網址（不要用 `*`）。

## 目標分數與考後備註

`supabase/patches/2026-12-23_goals_notes.sql`（在學習資料庫 patch 之後執行，可重複執行）：

- `students.goals`：平均與各科的目標分數，跟成績一樣公開讀取。家長端「學生資料」設定。
- `exam_notes`：每次段考一則備註（最多 500 字）。只有管理員能寫；管理員與觀看帳號能讀，匿名讀不到。
- 兩項都在「資料備份」裡。執行前網站其他功能照常。

`supabase/patches/2026-12-25_goals_subject_codes.sql`：目標分數的檢查規則改用 `subjects` 表裡的科目代碼（12/23 上線的版本寫錯，國文、英文、自然、社會存不進去）。可重複執行；日後若更改科目代碼，要再執行一次。

列印版成長報告（`index.html#/report`）不需要資料庫變更。

## 全站通用密碼

首頁與學習資料庫共用一層密碼（`js/gate.js`）。畫面只輸入密碼，背後用共用的「觀看帳號」登入，由資料庫的讀取權限把關。`js/config.js` 的 `VIEWER_EMAIL` 只是代號，密碼不寫在任何檔案裡。

第一次啟用的順序：

1. SQL Editor 執行 `supabase/ops/通用密碼_設定觀看帳號.sql`（密碼不變，沿用原本學習資料庫的密碼）。
2. 新版網站上線，每台裝置輸入一次密碼，確認看得到成績。
3. SQL Editor 執行 `supabase/patches/2026-12-23_site_password.sql`，關閉成績的公開讀取。

換密碼用 `supabase/ops/常用維護指令.sql` 的 A6；裝置遺失用 A4 立即撤銷。科目名稱與鼓勵小語維持公開，保活排程靠它運作。

## 學習資料庫

家長把對學習有幫助的圖片依科目整理成資料夾，孩子用共用的「觀看帳號」在平板上瀏覽（規劃書第九節）。

- **資料庫**：`supabase/patches/2026-11-07_materials.sql`（在安全強化 patch 之後執行，可重複執行）。建立觀看名單 `viewers`、資料夾、圖片、私有 bucket `materials` 與所有權限；六大分類由種子建立。
  - ⚠ 這份 patch 會重新定義 `is_admin()` 等函式（觀看帳號一律不是管理員）。**之後若重跑安全強化 patch，必須接著再跑一次這份。**
- **家長端**：`entry.html` →「學習資料」：資料夾、批次上傳（自動壓縮、縮圖、移除拍攝資訊）、改標題、移動、換圖、標為已學會、刪除、清理多餘檔案。
- **孩子端**：`materials.html`（首頁頁尾的「學習資料庫」）：用觀看帳號登入，瀏覽、搜尋、放大檢視。圖片一律登入後才能下載，不產生可外流的網址；已學會的圖片不顯示。
- **學習資料不在「資料備份」裡**，刪除後無法救回。

**建議設定（Supabase Authentication）**：啟用 Email 登入但**不開放註冊**；Manual linking 保持關閉；Secure email change 開啟；最低密碼長度設長一點（例如 12 字以上）。

**新增觀看帳號**：
1. Authentication → Users → Add user：email 用一個沒有人能拿去註冊 Google 的地址（例如不存在的網域，或家長自己信箱的別名），不能和任何管理員相同；勾選自動確認。密碼自己保管，不要寫進任何檔案。
2. SQL Editor 執行（換成那個帳號的 email）：
   ```sql
   insert into public.viewers (user_id, label)
   select id, '平板' from auth.users where email = '觀看帳號的 email';
   ```
   出現「有 Email 以外的登入身分」或「不能和管理員相同」時，換一個 email 重建。

**常用維護指令**：`supabase/ops/常用維護指令.sql` 整理了查看觀看帳號狀態、加入／移出觀看名單、直接改 email、重設密碼、檢查管理員與權限等 SQL，每段都有用途說明；需要時只複製那一段到 SQL Editor 執行。

**改觀看帳號的 email 或密碼**：在後台直接修改那個帳號即可，觀看名單用帳號 ID 記錄，不用改。**如果是刪掉帳號再重建**，名單裡那一列會跟著刪除，重建後要再執行一次上面的 insert。email 改成收不到信的地址時，後台可能要求確認信而遲遲不生效，請改用 SQL 直接設定（可以請 Claude Code 提供）。

**平板遺失或密碼外流**：`delete from public.viewers where user_id = (select id from auth.users where email = '觀看帳號的 email');`，再到後台刪除或重設該帳號。因為不使用簽名網址，撤銷立即生效。

**孩子端突然什麼都看不到**：可能是觀看帳號被連上了其他登入身分（這時觀看權限會自動失效），到後台檢查該帳號的 Identities。

## Supabase 防暫停

免費方案連續 7 天沒有活動會被暫停。`.github/workflows/supabase-keepalive.yml` 每 3 天讀一次資料庫
（只在 `main` 分支執行）；失敗時 GitHub 會寄信通知，到 Supabase Dashboard 按 Restore 即可。

## 專案結構

```
JHS/                    # 省略規劃書、交接檔等協作文件
├── index.html          # 公開成長儀表板
├── entry.html          # 家長輸入頁（需登入）
├── materials.html      # 學習資料庫（孩子端，觀看帳號登入）
├── css/style.css         # v2.0 設計 token + 版面（前台與家長端共用）
├── js/
│   ├── config.js        # Supabase 連線設定
│   ├── supabaseClient.js
│   ├── stats.js          # 判定邏輯（進步中/穩定發揮/醞釀成長期/個人巔峰）
│   ├── milestones.js     # 里程碑、學年地圖分級、排名變化等純函式
│   ├── dashboard.js      # index.html 用
│   ├── auth.js           # entry.html 共用登入邏輯
│   ├── entryLogic.js     # 家長端純函式：表單驗證、頭像檔案驗證與裁切
│   ├── backupLogic.js    # 資料備份純函式：分頁讀取、CSV、JSON、還原 SQL
│   ├── imageLogic.js     # 圖片處理（頭像與學習資料共用）：檔頭解析、縮放、重新編碼
│   ├── materialsLogic.js # 學習資料純函式：資料夾樹、上傳補償、搜尋、登入訊息
│   ├── materialsAdmin.js # entry.html「學習資料」
│   ├── materialsView.js  # materials.html 用
│   └── entry.js          # entry.html 用
├── assets/icon.svg       # 網站圖示（另有 icon-32.png、apple-touch-icon.png）
├── assets/materials-icons/ # 學習資料庫六大分類圖示（手繪，風格 B）
├── tests/                # node --test 單元測試；tests/e2e/ 是 Edge 端對端測試（見其 README）
├── handoff/archive/      # 已封存的協作交接檔
├── docs/archive/         # 舊版規劃書（v1.0、v2.0、v2.1）
└── supabase/
    ├── schema.sql        # 全新安裝用
    ├── seed_data.sql
    └── patches/          # 既有資料庫的變更（依日期執行）
```

## 開發規則（只適用本專案）

規格以根目錄最新版規劃書為準；交接檔的位置與封存方式見規劃書第七節。

- **比較與文案**：一律「跟自己比」，不用「退步」「差」等負面詞；`js/stats.js` 的判定門檻不改。
- **公開內容**：公開頁只顯示英文名與成績，不得出現真實姓名、學校、班級。文件不寫登入設定現況、弱點細節、帳號或 email，安全相關只寫「建議設定」。
- **架構**：不新增後端，不引入打包工具或框架；新增資料表或 Storage bucket 前先取得使用者同意。
- **正式資料庫**：變更一律由使用者在 Supabase SQL Editor 手動執行。Claude Code 只能用 `.env.test`（不進版控）的連線做唯讀查詢，或在單一 transaction 內試跑並一定 rollback；不使用 Personal Access Token 或 service_role key。
- **排程**：`.github/workflows/supabase-keepalive.yml` 必須留在 `main`（排程只在預設分支執行）。
- **版控**：未經使用者明確同意，不 commit、不 push。

## 設計模擬圖

Phase 0 的靜態模擬圖（假資料）不放在上線的網站裡，保存在 git tag `phase0-mockups`（學習資料庫的在 `phase0-materials-mockups`）：

```
git checkout phase0-mockups -- mockups/   # 取回到工作目錄（看完可刪除，不要 commit）
```

## 測試

計算與驗證邏輯（`js/stats.js`、`js/milestones.js`、`js/entryLogic.js`、`js/backupLogic.js`、`js/imageLogic.js`、`js/materialsLogic.js`）是純函式，用 Node 內建測試執行：

```
npm install   # 只有資料庫權限測試需要（開發用 PGlite）；沒裝時那組測試會自動跳過
npm test
```

- `tests/materialsDb.test.js`：在 PGlite 上套用 `schema.sql` 與 patches，測匿名、觀看帳號、管理員等角色的讀寫權限。
- `tests/goalsNotesDb.test.js`：目標分數與考後備註的權限、約束，以及備份還原來回測試。
- `tests/sourceHygiene.test.js`：原始碼不得含看不見的字元（複製貼上到 SQL Editor 時會被改掉）。
- 端對端測試（Edge、假 Supabase）見 `tests/e2e/README.md`。

（等同 `node --test "tests/**/*.test.js"`；Node 24 不接受只給資料夾 `tests/`。）

## 搜尋引擎

`index.html`、`entry.html`、`materials.html` 都有 `<meta name="robots" content="noindex, nofollow">`，請搜尋引擎不要收錄。

- 這**不是存取控制**：知道網址的人仍然看得到前台，資料的保護靠 RLS。
- 已經被收錄的頁面要過一段時間才會從搜尋結果消失。
- GitHub Pages 的專案站（`/JHS/`）無法放網域根目錄的 `robots.txt`，所以不另外建立。

## 權限模型

- 前台（`index.html`）完全公開瀏覽，不需要登入；只顯示英文名與成績、校排名（2026-12-08 起以書房插畫人物代表孩子，不再顯示頭像）。
- 寫入成績/排名/學生資料/頭像需登入 Google 帳號，且該 email 要在 `admins` 白名單內
  （資料表由 RLS、頭像由 Storage 政策把關）。
- 白名單管理（新增/移除其他人）只有 `role = 'super_admin'` 的帳號看得到，且無法刪除
  super_admin 自己那筆。
