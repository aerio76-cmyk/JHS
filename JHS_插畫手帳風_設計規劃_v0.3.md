# JHS 插畫手帳風：設計規劃與插畫提示詞 v0.3

> 2026-12-08｜取代 v0.2；方向已確認，人物切換待插畫完成後再討論，之後併入規劃書
> **範圍：全站**（成長記錄本、學習資料庫、家長端的每一個畫面與狀態），不只首頁
> 參考：`ptc-travel.pages.dev` 首頁截圖（使用者提供）與公開樣式表

## 0. 設計方向

做成旅遊站的「**同一個家、另一個房間**」：首頁是直式水彩書房，房間裡的物品就是功能入口；其他所有頁面是同一本「翻開的手帳」。手帳元件主要用 CSS 做，插畫負責點綴，圖表與表單維持清楚好讀。

| 元素 | 做法 |
|---|---|
| 畫風 | 淡水彩繪本風、細棕色線條、淺木色與米白牆、低彩度點綴、大量留白 |
| 場景 | 直式 768×1376，最寬 430 px 置中，兩側米色底 |
| 構圖 | 沿用旅遊站：左書櫃、中上掛框、右側落地窗、中段書桌、下方圓地毯與小狗、最底留給快捷列 |
| 區隔 | 旅遊站窗外是海；JHS 窗外改為**樹與綠色山丘** |
| 即時內容 | 掛框內容、右上角膠囊標籤用網頁疊上去，**文字不畫進圖裡** |
| 字型 | Huninn（JHS 已在用） |

不變的原則：不做遊戲化（沒有分數、收集、解鎖、等級）、不做手足比較、只跟自己比、不因成績不理想出現負面畫面。

## 1. 功能列

### 1.1 房間物件（首頁入口）
| 位置 | 物件 | 功能 | 疊在上面的即時內容 |
|---|---|---|---|
| 地毯兩側 | 小女孩、小男孩 | 切換學生（初步構想，見 1.1A） | 英文名牌、主題色 |
| 右上角 | 膠囊標籤（同「D-19 出發」） | 進度提示 | 「已記錄 2／18 次」 |
| 上左 | 吊燈 | 切換日／夜 | 暖光暈 |
| 左側 | 書櫃 | 學習資料庫 | 有新資料時貼「NEW」紙籤 |
| 中上大掛框 | 成績海報 | 最新段考回顧 | 段考名稱、平均、總評印章 |
| 掛框下方 | 小軟木板 | 里程碑 | 最近 3 張貼紙 |
| 右側 | 落地窗 | 氣氛（不是功能） | CSS 雲、鳥、星星 |
| 書桌 | 攤開的筆記本 | 成長圖表 | 無 |
| 書桌下 | 檔案盒 | 歷史紀錄 | 無 |
| 地毯上 | 小狗 | 點一下說今日小語 | 對話泡泡 |
| 窗邊 | 盆栽（讓出地毯兩側給人物） | 彩蛋 | 無 |
| 書櫃側邊 | 掛鑰匙 | 家長登入 | 無 |

學年地圖只放在快捷列，房間不再多掛一張圖，保持留白。

### 1.1A 人物切換（初步構想，等插畫出來再定）
| 項目 | 構想 |
|---|---|
| 位置 | 小狗左右各一位，坐在地毯上 |
| 圖層 | 背景不畫人；每人是獨立透明圖，每人兩個姿勢 |
| 目前選到的 | 抬頭看向畫面，腳下柔光，名牌用主題色 |
| 另一位 | 低頭看書，稍微淡一點 |
| 切換 | 點另一位，兩人換姿勢，掛框與軟木板內容淡入更新 |
| 內頁 | 右上角小膠囊：人物頭部裁切圖＋英文名 |

**原有頭像功能刪除**：4 款預設動物頭像與照片上傳都拿掉。家長端「學生與頭像」改為「學生資料」，只留英文名與主題色。資料庫不用改（原頭像欄位閒置）。新人物上線時才移除，在那之前現有網站照舊。

### 1.2 底部快捷列（5 顆，成長記錄本與學習資料庫固定顯示）
樣式照旅遊站：米白膠囊、細線圖示、目前頁面加黃色底線。
| 順序 | 功能 | 圖示 |
|---|---|---|
| 1 | 首頁 | 房子 |
| 2 | 成長圖表 | 上升折線 |
| 3 | 學年地圖 | 摺頁地圖 |
| 4 | 歷史紀錄 | 清單紙張 |
| 5 | 學習資料庫 | 立著的書 |

圖示是向量線條，由 Claude Code 寫 SVG，**不需要生圖**。家長登入不佔快捷列。

### 1.3 原本首頁的卡片
數字磚、學習總評、校排名、里程碑清單放進「打開手帳」頁（房間下方一個書籤按鈕開啟），內容不刪。

### 1.4 各站導覽
| 站 | 導覽方式 |
|---|---|
| 成長記錄本 | 底部膠囊快捷列（取代現在頁首的四個分頁） |
| 學習資料庫 | 同一條快捷列，第 5 顆亮起；保留「上一層」「回首頁」 |
| 家長端 | 手帳側邊索引標籤（6 項放不進膠囊列）；手機改為上方一排標籤 |

規劃書第十節的返回規則全部保留。

## 1A. 全站手帳版型

### 共用元件（先做，全站一次換皮，不需要等插畫）
| 元件 | 手帳樣式 |
|---|---|
| 頁面底 | 米色橫線紙（同旅遊站登入頁） |
| 頁面容器 | 磚紅書皮＋裝訂孔＋米白內頁；手機縮成左側一排孔，不佔寬度 |
| 卡片 | 貼在頁面上的紙片，角落紙膠帶 |
| 區塊標題 | Huninn＋手繪底線（現有） |
| 主要按鈕 | 墨藍實心圓角（同旅遊站） |
| 次要／危險按鈕 | 米白描邊／磚紅描邊 |
| 輸入欄、下拉 | 米白底細框；錯誤時紅筆圈起並附文字 |
| 表格 | 帳本橫線與虛線分隔 |
| 標籤、篩選 | 便利貼色塊 |
| 對話框 | 夾著迴紋針的便條紙 |
| 提示與警示 | 便利貼 |
| 圖表 | 方格紙底、手繪感圖框；數字與線條不做抖動 |
| 學生主題色 | 用在紙膠帶、底線、圖表線；書皮固定磚紅 |

配色：紙 `#F7EFE0`、內頁 `#FFFAF0`、書皮 `#C4533A`、墨藍 `#263343`、膠帶黃 `#E9B85A`。

### 逐頁版型
**成長記錄本**
| 畫面 | 版型 | 插圖 |
|---|---|---|
| 首頁 | 水彩書房 | 房間背景、小狗、兩位人物 |
| 打開手帳 | 剪貼頁：數字便利貼、總評印章、貼紙 | 印章、里程碑貼紙 |
| 成長圖表 | 方格紙實驗筆記 | 頁首插圖 |
| 學年地圖 | 三年三段的小路，18 個郵戳格 | 頁首插圖 |
| 歷史紀錄 | 帳本頁 | 頁首插圖 |
| 段考回顧 | 日記頁：貼上的考卷＋印章＋上一次／下一次翻頁角 | 頁首插圖、印章 |

**學習資料庫**
| 畫面 | 版型 | 插圖 |
|---|---|---|
| 登入、無權限 | 手帳封面（同旅遊站登入頁） | 上鎖抽屜 |
| 首頁 | 搜尋便條＋六科書背卡＋最近新增拍立得 | 頁首插圖、六科圖示 |
| 資料夾、搜尋 | 剪貼簿，縮圖用相角固定 | 空書架 |
| 放大檢視 | 維持深色乾淨畫面，不加裝飾 | 無 |
| 家長帳號警示 | 便利貼 | 無 |

**家長端**
| 畫面 | 版型 | 插圖 |
|---|---|---|
| 登入、無權限 | 手帳封面 | 掛鑰匙 |
| 段考成績、校排名 | 登記表內頁 | 頁首小插圖 |
| 學生資料 | 名牌頁 | 頁首小插圖 |
| 學習資料管理 | 資料夾索引＋剪貼區 | 頁首小插圖 |
| 資料備份、白名單 | 一般內頁 | 頁首小插圖 |

家長端要輸入資料：插圖只放頁首，表單區不放裝飾與動畫。

## 2. 狀態顯示效果
| 狀態 | 觸發 | 畫面效果 |
|---|---|---|
| 清晨／白天 | 06–17 點 | 白天背景，窗外飄雲 |
| 傍晚 | 17–19 點 | 暖橘背景 |
| 夜晚 | 19–06 點 | 夜景背景，燈光呼吸、星星閃爍 |
| 載入中 | 讀資料 | 鉛筆在紙上畫線 |
| 沒有成績 | 0 筆 | 空白筆記本＋「第一頁等你來寫」 |
| 記錄累積中 | 少於 4 次段考 | 小盆栽發芽印章 |
| 進步 | progress | 紙飛機往上飛印章 |
| 穩定 | stable | 平穩的小船印章 |
| 起伏 | fluctuation | 風中仍飛著的風箏印章（中性，不用烏雲或下雨） |
| 新高 | peak | 山頂小旗印章，進頁面撒一次紙花 |
| 有新成績 | 比本機上次看過的新 | 成績掛框夾上紅色迴紋針，微微晃動 |
| 里程碑 | 8 種 | 對應貼紙，新的那張有「貼上去」動畫 |
| 無法連線／載入失敗 | 錯誤 | 打結的毛線＋重新整理＋回首頁 |
| 需要登入／無權限 | 資料庫 | 上鎖的抽屜＋鑰匙 |
| 資料夾沒有圖 | 空 | 空書架 |
| 儲存成功 | 家長端 | 「已記下」印章蓋一下 |

## 3. 隱藏趣味互動
全部是純前端、不記次數、不影響資料。
| 動作 | 效果 |
|---|---|
| 點窗戶 3 下 | 白天飛過小鳥，晚上劃過流星 |
| 拉吊燈拉繩 | 開關燈，整間房切換日夜 |
| 長按目前選到的人物 | 周圍冒出手繪愛心，換一句小語 |
| 點桌燈 | 桌面亮起暖光 |
| 點盆栽 | 葉子抖一抖，掉一片葉子 |
| 連點小狗 | 伸懶腰、打呵欠 |
| 節日月份自動佈置 | 12 月小聖誕樹、1–2 月春聯紅包、9 月開學小旗 |

**小狗只是房間的一部分**：v2.0 取消過角色，所以牠不成長、不跟成績連動。

## 4. 插畫提示詞

### 使用順序
1. 先生 4.2 的白天房間，**附上旅遊站首頁截圖當風格參考**。
2. 滿意後，傍晚與夜晚用「編輯同一張圖」產生，物件位置才不會跑掉。
3. 其他素材都附上定稿的白天房間當參考。
4. 每段提示詞前面都先貼 4.1。

### 4.1 共用風格段（每次都貼）
```
Style: soft storybook watercolor illustration matching the attached reference, warm and airy, thin warm-brown outlines (never black), gentle watercolor washes with subtle paper texture, pale light wood, cream walls, muted accents of sage green, coral, dusty teal and butter yellow, soft natural daylight, generous empty space. No text, no letters, no numbers, no logos, no watermark.
```

### 4.2 房間背景（白天）`room-day`｜直式 768×1376
```
Use the attached screenshot only as a reference for art style, composition and camera angle. Do not draw any app interface, buttons, badges or navigation bar.
A bright study room in the same house, vertical composition, same viewpoint as the reference.
- Top edge: a wooden ceiling beam; a pendant lamp with a pull cord at upper left, switched off.
- Left side: a tall wooden bookshelf with pastel books without titles and a few small objects; a small key hanging on a hook on the side of the bookshelf.
- Upper center: a large wooden picture frame, completely blank off-white inside, front-facing.
- Just below the frame: a small empty cork board.
- Right side: a floor-to-ceiling window looking out onto green trees and gentle rolling hills under a clear blue sky, no clouds, no birds.
- Middle right: a small wooden desk with an open notebook with blank pages, a pencil and an adjustable desk lamp; a document file box on the floor under the desk.
- By the window: a leafy potted plant in a white pot.
- Lower center: a round woven jute rug, empty, no animals.
- Bottom 20%: plain pale wooden floor only.
No people. Leave clear space on the left and right sides of the rug.
Keep the frame, cork board, bookshelf, notebook and file box clearly separated from each other so each can be tapped on its own.
```

### 4.3 傍晚／夜晚（用編輯功能，附白天圖）
`room-evening`
```
Edit this image: change only the lighting to a warm golden evening, sky outside soft orange and pink. Keep every object, position, size and outline exactly the same.
```
`room-night`
```
Edit this image: change only the lighting to a quiet night, sky outside deep blue with no stars and no moon, room in soft blue shadow, pendant lamp and desk lamp switched on with warm light. Keep every object, position, size and outline exactly the same. The blank frame stays readable.
```

### 4.4 小狗｜透明背景
**建議直接沿用旅遊專案現有的小狗圖檔**，不用重生；放置位置也可沿用（左 26.7%、上 52%、寬 34.6%、高 16.4%）。
只有缺姿勢時才用下面這段，並附上現有小狗圖：
```
Character sheet of the exact same puppy as in the reference image, same scale and colors in all poses, 4 poses in a 2x2 grid with generous spacing, transparent background:
1) curled up sleeping, 2) sitting and looking at the viewer, 3) stretching with front paws forward, 4) yawning.
```

### 4.4A 小女孩與小男孩｜每人一張 1536×1024，透明背景
附上定稿的白天房間當參考。**不要附孩子的真實照片**。先生小女孩，滿意後附上她那張再生小男孩，兩人比例才一致。
```
Character sheet of a cheerful junior high school age girl, storybook style, comfortable home clothes in coral and cream. The same character at the same scale in 2 poses side by side with wide spacing, full body, sitting cross-legged on the floor, same camera angle as the room, transparent background, no furniture:
1) looking up at the viewer with a gentle smile, one hand waving,
2) looking down, quietly reading a book.
```
```
Character sheet of a cheerful junior high school age boy, matching the girl in the reference image in art style, proportions and scale, comfortable home clothes in dusty teal and cream. The same character in 2 poses side by side with wide spacing, full body, sitting cross-legged on the floor, same camera angle as the room, transparent background, no furniture:
1) looking up at the viewer with a gentle smile, one hand waving,
2) looking down, quietly reading a book.
```
髮型、服裝可依兩個孩子的特徵自行加進描述。夜晚版不用另生，用網頁調色。

### 4.5 總評印章 5 款｜透明背景
```
A set of 5 round rubber-stamp style stickers in a single row with wide spacing, transparent background, each with a slightly uneven stamped edge:
1) a seedling sprouting in a small pot,
2) a paper plane climbing upward,
3) a little boat on calm water,
4) a kite flying happily in a breeze,
5) a small flag on top of a hill with tiny confetti.
All five are equally cheerful, none looks sad or negative.
```

### 4.6 里程碑貼紙 8 款｜透明背景
順序：踏出第一步、科目新高、平均新高、連續進步、穩定三連、名次前進、學期完成、學年完成。
```
A sticker sheet of 8 die-cut stickers with white borders, 4 columns by 2 rows, wide spacing, transparent background:
1) two little footprints, 2) a smiling star, 3) a mountain with a flag on top, 4) a short staircase with a sprout on the highest step, 5) three neatly stacked pebbles, 6) a small running sneaker with motion lines, 7) a bookmark with a ribbon, 8) a thick bound journal tied with a ribbon.
```

### 4.7 狀態插圖 5 張｜1024×768，透明背景
```
A small spot illustration, centered, transparent background: {subject}
```
| 檔名 | {subject} |
|---|---|
| `state-loading` | a pencil drawing a wavy line on a sheet of paper |
| `state-empty` | an open blank notebook with a pencil resting on it |
| `state-error` | a tangled ball of yarn with a loose end |
| `state-locked` | a closed wooden drawer with a small padlock and a key beside it |
| `state-shelf` | an empty bookshelf with a tiny potted plant |

### 4.8 手帳小裝飾與節日佈置｜透明背景
```
A sheet of scrapbook decorations with wide spacing, transparent background: 4 washi tape strips in mustard, teal, terracotta and checkered patterns, 2 paper clips, 1 push pin, 3 hand-drawn doodle hearts, 2 paper confetti clusters, 1 paper plane.
```
```
A sheet of 3 small seasonal room decorations with wide spacing, transparent background: a tiny tabletop Christmas tree, a blank red Lunar New Year couplet pair with a red envelope, a small triangular school-start pennant garland. No writing on any item.
```

### 4.9 各頁頁首插圖｜1200×400，透明背景
```
A wide, low header vignette for a journal page, objects grouped on the right two thirds, left third empty, transparent background: {subject}
```
| 檔名 | 頁面 | {subject} |
|---|---|---|
| `head-growth` | 成長圖表 | a grid notebook, a ruler, colored pencils and a small growing plant |
| `head-map` | 學年地圖 | a winding path over small green hills with little signposts without writing |
| `head-history` | 歷史紀錄 | a stack of old notebooks tied with string and a pair of glasses |
| `head-exam` | 段考回顧 | a blank exam sheet clipped to a board, a pencil and an eraser |
| `head-library` | 資料庫首頁 | a low bookshelf with a reading cushion and a small lamp |
| `head-scores` | 段考成績 | a fountain pen resting on a blank ruled register |
| `head-ranks` | 校排名 | a few small pennant flags standing in a jar |
| `head-students` | 學生資料 | two blank name tags with ribbons and a few colored pencils |
| `head-materials` | 學習資料管理 | folders, scissors and washi tape on a table |
| `head-backup` | 資料備份 | a small wooden box holding neatly filed cards |
| `head-admins` | 白名單 | a key ring with a few keys and a blank name tag |

登入頁的掛鑰匙：`a single old brass key hanging on a small wooden hook`。

### 4.10 六科分類圖示｜透明背景
順序：國文、英文、數學、自然、社會、其他。
```
A set of 6 small subject icons in a 3x2 grid with wide spacing, simple shapes readable at 64 pixels, transparent background: 1) a calligraphy brush with an ink stone, 2) a closed dictionary with a speech bubble, 3) a set square and a compass, 4) a flask with a leaf, 5) a desk globe, 6) a drawstring pouch with small stationery.
```
已定案：取代 v2.5 的「線條＋錯位色塊」圖示。

## 5. 素材交付與實作注意
- 生圖工具做不出真透明時，改要純白背景再去背；成套的圖裁成單張。
- 轉成 webp，背景每張盡量 ≤ 250 KB，其他 ≤ 60 KB；放 `assets/journal/`。repo 是公開的，不要放含真實姓名或照片的參考圖。
- 圖片放在本站（現有 CSP 只允許本站圖片）；點擊區座標寫在 `style.css`，等房間定稿後再量。
- 點擊區 ≥ 44 px、有焦點外框與文字標籤；開啟「減少動態效果」時關閉動畫。
- 平板橫放時直式房間兩側會留白，上下可能需裁切，需實機看。
- 手帳內頁不受 430 px 限制：平板與電腦維持現有的雙欄寬版。
- 全站換版後，端對端測試需跟著更新，360／820／1280 px 都要檢查。

## 6. 分批
先在分支上做，全部看過再合併，避免正式站新舊風格混雜。
| 批次 | 內容 | 需要插畫 |
|---|---|---|
| 1 | 共用手帳元件，套到全站三個頁面檔 | 否 |
| 2 | 書房首頁、打開手帳、快捷列、索引標籤 | 房間、小狗、兩位人物 |
| 3 | 各頁插圖、印章、貼紙、狀態插圖、科目圖示 | 是 |
| 4 | 彩蛋、傍晚背景、節日佈置 | 是 |

## 7. 決定紀錄（2026-12-08）
**已定案**
1. 首頁以房間為主，數字卡片放進「打開手帳」。
2. 小狗沿用旅遊站同一隻。
3. 六科圖示換成水彩風。
4. 刪除原有自選頭像；改以背景中的小女孩、小男孩切換兩個孩子。

**插畫完成後再討論**
- 人物的位置、大小、姿勢與切換效果。
- 哪位學生對應哪個人物。
