// index.html 主要邏輯：讀資料 → hash route（#/home 書房、#/journal 打開手帳、#/growth、#/map、#/history、#/exam/g-s-e、#/report 列印版成長報告）→ 畫出各頁。
// 計算都在 stats.js / milestones.js；這裡只負責 DOM。
// 安全：學生名、小語等資料庫字串一律用 textContent 輸出，不用 innerHTML。

const DEFAULT_ACCENT = '#F28B6D';
const STORAGE_STUDENT = 'jhs.student';
const STORAGE_RECENT_QUOTES = 'jhs.recentQuotes';
const RECENT_QUOTE_LIMIT = 8;
const INSUFFICIENT_QUOTE = '每一次段考都是一頁新的紀錄，先把它們一筆一筆存起來。';
const EMPTY_QUOTE = '第一次段考結束後，這裡就會開始記錄你的成長。';
// 書房彩蛋（點目前選到的人物）在沒有對應小語時用的中性短句：不提成績
const CHEER_LINES = ['今天也辛苦了！', '慢慢來，一頁一頁寫就好。', '休息一下，喝口水吧。', '有你在，書房就很熱鬧。', '記得伸伸懶腰喔。'];
// 書房人物對應（不新增資料表或欄位；名字改掉時依入學順序補位，見 milestones.js characterFor）
const CHARACTER_BY_NAME = { Enisa: 'girl', Milo: 'boy' };
const STORAGE_TIME = 'jhs.roomTime'; // 拉吊燈手動切換的日夜，只在這個分頁記得

const state = {
  students: [],
  subjects: [],
  examScores: [],
  rankings: [],
  quotes: [],
  notes: null, // 考後備註：null＝沒登入或讀不到；陣列＝有讀取權限
  notesReady: false,
  printNotes: true,
  studentId: null,
  subject: null,
  charts: [],
  homeQuote: {}, // 每位學生在這次瀏覽中固定一句，換頁不重抽
  focusKey: null,
  skipCheerClick: false, // 長按人物已觸發愛心，放開後的那次點擊不再重複
};

/* ================= 小工具 ================= */
const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v; // 走 CSSOM，不受 CSP 的 inline style 限制
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
};

function storageGet(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

function storageSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 無痕模式或被封鎖時略過，只是少了「記住」的便利 */
  }
}

function emptyBlock(title, body) {
  const box = el('div', { class: 'empty' });
  box.append(el('img', { class: 'empty__art', src: 'assets/journal/state-empty.webp', alt: '', width: '320', height: '255' }),
    el('strong', { text: title }), el('span', { text: body }));
  return box;
}

// 上傳頭像只接受本專案 Supabase 的網址
// 學生對應的人物（girl／boy），第 3 位以後沒有人物
const characterOf = (st) => characterFor(st, state.students, CHARACTER_BY_NAME);
const faceSrc = (st) => {
  const c = characterOf(st);
  return c ? `assets/journal/${c}-wave.webp` : null;
};
function setFace(img, st) {
  const src = faceSrc(st);
  img.closest('.face').hidden = !src;
  if (src) img.src = src;
}

const subjectName = (code) => state.subjects.find((s) => s.code === code)?.display_name ?? code;

/* ================= 資料 ================= */
async function loadAll() {
  const q = (table, columns, order) => {
    let req = sbClient.from(table).select(columns);
    if (order) req = req.order(order);
    return req;
  };
  const [students, subjects, scores, rankings, quotes] = await Promise.all([
    q('students', '*', 'enrolled_year'), // 用 *：goals 欄位還沒建立的資料庫也不會讀取失敗
    q('subjects', 'code, display_name, sort_order', 'sort_order'),
    q('exam_scores', 'student_id, grade, semester, exam_type, subject, score'),
    q('exam_rankings', 'student_id, grade, semester, exam_type, rank, total_students'),
    q('motivational_quotes', 'id, category, content').eq('is_active', true),
  ]);
  const failed = [students, subjects, scores, rankings, quotes].find((r) => r.error);
  if (failed) throw failed.error;

  state.students = students.data;
  state.subjects = subjects.data;
  state.examScores = scores.data.map((r) => ({ ...r, score: Number(r.score) }));
  state.rankings = rankings.data;
  state.quotes = quotes.data;
}

// 考後備註跟成績一樣，通過密碼（或家長登入）才讀得到；沒登入就不發請求。
// 不擋第一次繪製：讀到後再重畫有用到的頁面
async function loadNotes() {
  try {
    const { data: { session } } = await sbClient.auth.getSession();
    if (session) {
      const { data, error } = await sbClient.from('exam_notes').select('student_id, grade, semester, exam_type, content');
      if (error) throw error;
      state.notes = data;
    }
  } catch (error) {
    console.warn('考後備註讀取略過', error); // 只是少了備註，其他頁面照常
  }
  state.notesReady = true;
  if (['exam', 'report'].includes(route().name)) render();
}

function student() {
  return state.students.find((s) => s.id === state.studentId);
}

function studentData() {
  const examScores = state.examScores.filter((r) => r.student_id === state.studentId);
  const rankings = state.rankings.filter((r) => r.student_id === state.studentId);
  const sittings = buildSittings(examScores);
  const notes = (state.notes ?? []).filter((n) => n.student_id === state.studentId).sort((a, b) => sittingOrder(a) - sittingOrder(b));
  const goals = cleanGoals(student().goals, state.subjects);
  return { examScores, rankings, sittings, notes, goals, milestones: computeMilestones(sittings, rankings, state.subjects) };
}

function homeQuoteFor(category) {
  if (category === 'insufficient_data') return INSUFFICIENT_QUOTE;
  const cacheKey = `${state.studentId}:${category}`;
  if (!state.homeQuote[cacheKey]) {
    const stored = storageGet(STORAGE_RECENT_QUOTES, []);
    const recent = Array.isArray(stored) ? stored : [];
    const quote = pickQuote(state.quotes, category, recent);
    state.homeQuote[cacheKey] = quote ? quote.content : CATEGORY_LABEL[category];
    if (quote) storageSet(STORAGE_RECENT_QUOTES, [quote.id, ...recent.filter((id) => id !== quote.id)].slice(0, RECENT_QUOTE_LIMIT));
  }
  return state.homeQuote[cacheKey];
}

/* ================= 學生切換：內頁膠囊、書房人物 ================= */
function selectStudent(id) {
  state.studentId = id;
  storageSet(STORAGE_STUDENT, id);
  render();
}

// 內頁右上角膠囊：點一下換下一位（兩位時就是互換），留在同一頁
function renderKidChip() {
  const chip = document.getElementById('kidChip');
  const s = student();
  const i = state.students.indexOf(s);
  const next = state.students[(i + 1) % state.students.length];
  chip.hidden = false;
  chip.disabled = next === s;
  setFace(document.getElementById('kidChipFace'), s);
  document.getElementById('kidChipName').textContent = s.name;
  chip.setAttribute('aria-label', next === s ? `目前是 ${s.name}` : `目前是 ${s.name}，點一下切換到 ${next.name}`);
  chip.onclick = next === s ? null : () => selectStudent(next.id);
}

/* ================= 首頁：書房 ================= */
function renderRoom(d) {
  const s = student();
  const { sittings, milestones } = d;
  const latest = sittings.at(-1);
  const verdict = classifyLatestSitting(sittings);
  const category = verdict ? verdict.category : 'insufficient_data';
  const room = document.querySelector('.room-wrap');

  // 兩個人物：各自綁定一位學生；目前選到的抬頭揮手，另一位看書
  const active = characterOf(s);
  room.dataset.active = active ?? '';
  for (const c of ['girl', 'boy']) {
    const st = state.students.find((x) => characterOf(x) === c);
    const btn = document.getElementById(c === 'girl' ? 'kidGirl' : 'kidBoy');
    const tag = document.getElementById(c === 'girl' ? 'nametagGirl' : 'nametagBoy');
    room.classList.toggle(`no-${c}`, !st);
    btn.hidden = !st;
    tag.hidden = !st;
    if (!st) continue;
    const color = safeThemeColor(st.theme_color, DEFAULT_ACCENT);
    tag.style.setProperty('--kid-color', color);
    tag.textContent = st.name;
    btn.setAttribute('aria-pressed', String(st.id === s.id));
    btn.setAttribute('aria-label', st.id === s.id ? `${st.name}（目前顯示）` : `切換到 ${st.name}`);
    btn.title = st.name;
    btn.onclick = st.id === s.id ? () => cheer(btn, color) : () => selectStudent(st.id);
  }

  // 掛框：最新一次段考
  const frame = document.getElementById('roomFrame');
  const frameLink = document.getElementById('frameLink');
  if (latest) {
    const row = el('span', { class: 'frame-content__row' },
      el('span', {}, el('span', { class: 'frame-content__avg', text: formatScore(latest.average) }), el('span', { class: 'frame-content__unit', text: ' 分' })),
      el('img', { class: 'frame-content__stamp', src: stampSrc(category), alt: '' }));
    frame.replaceChildren(
      el('span', { class: 'frame-content__exam', text: slotLongLabel(latest) }), row,
      el('span', { class: 'frame-content__verdict', text: CATEGORY_LABEL[category] }));
    frameLink.href = `#/exam/${sittingKey(latest)}`;
    frameLink.setAttribute('aria-label', `最新段考回顧：${slotLongLabel(latest)}，平均 ${formatScore(latest.average)} 分，${CATEGORY_LABEL[category]}`);
  } else {
    frame.replaceChildren(
      el('img', { class: 'frame-content__stamp', src: stampSrc('insufficient_data'), alt: '' }),
      el('span', { class: 'frame-content__verdict', text: '第一頁等你來寫' }));
    frameLink.href = '#/journal';
    frameLink.setAttribute('aria-label', '還沒有段考紀錄，打開手帳');
  }

  // 軟木板：最近 3 張里程碑貼紙
  const cork = document.getElementById('roomCork');
  cork.replaceChildren(...[...milestones].reverse().slice(0, 3).map((m) => el('img', { src: stickerSrc(m.id), alt: '' })));

  document.getElementById('roomProgress').replaceChildren('已記錄 ', el('b', { text: String(sittings.length) }), '／18 次');

  const bubble = document.getElementById('roomBubble');
  bubble.textContent = latest ? homeQuoteFor(category) : EMPTY_QUOTE;
}

function setBubble(open) {
  document.getElementById('roomBubble').hidden = !open;
  document.getElementById('puppyBtn').setAttribute('aria-expanded', String(open));
}

/* ================= 書房彩蛋（純前端、不記次數、不影響資料） ================= */
// 在一段時間內連點 n 下才回傳 true
function tapCounter(n, windowMs) {
  let times = [];
  return () => {
    const now = Date.now();
    times = [...times.filter((t) => now - t < windowMs), now];
    if (times.length < n) return false;
    times = [];
    return true;
  };
}

// 加一個只負責動畫的元素，時間到就移除（減少動態效果時 CSS 不播動畫，也一樣會移除）
function spawnFx(parent, cls, ms, setup) {
  const n = el('span', { class: cls, 'aria-hidden': 'true' });
  setup?.(n);
  parent.append(n);
  setTimeout(() => n.remove(), ms);
  return n;
}

// 目前選到的人物：周圍冒出愛心，換一句小語（點一下或長按都可以，鍵盤也能用）
function cheer(btn, color) {
  if (state.skipCheerClick) { state.skipCheerClick = false; return; }
  const room = btn.closest('.room');
  const r = btn.getBoundingClientRect();
  const box = room.getBoundingClientRect();
  const cx = ((r.left + r.width / 2 - box.left) / box.width) * 100;
  const cy = ((r.top - box.top) / box.height) * 100 - 1; // 從頭頂上方冒出，不蓋住臉
  [-26, -10, 4, 18, 30].forEach((dx, i) => setTimeout(() => spawnFx(room, 'heart', 1700, (n) => {
    n.style.setProperty('left', `${cx + dx / 6}%`);
    n.style.setProperty('top', `${cy + (i % 2) * 3}%`);
    n.style.setProperty('--dx', `${dx}px`);
    n.style.setProperty('--kid-color', color);
  }), i * 110));

  const { sittings } = studentData();
  const verdict = classifyLatestSitting(sittings);
  const bubble = document.getElementById('roomBubble');
  const current = bubble.textContent;
  const q = verdict ? pickQuote(state.quotes.filter((x) => x.content !== current), verdict.category) : null;
  const lines = CHEER_LINES.filter((x) => x !== current);
  bubble.textContent = q ? q.content : lines[Math.floor(Math.random() * lines.length)];
  setBubble(true);
}

function initRoomEggs() {
  const room = document.querySelector('.room');
  room.closest('.room-wrap').dataset.season = seasonDecor(new Date().getMonth() + 1) ?? '';

  // 點窗戶 1 下：白天、傍晚飛過小鳥，晚上劃過流星；效果還在播的時候再點不重複觸發
  const sky = document.getElementById('roomSky');
  document.getElementById('windowBtn').addEventListener('click', () => {
    if (sky.childElementCount) return;
    if (document.body.dataset.time === 'night') spawnFx(sky, 'sky-meteor', 1300);
    else { spawnFx(sky, 'sky-bird', 3200); spawnFx(sky, 'sky-bird sky-bird--2', 3200); }
  });

  // 點盆栽：葉子抖一抖，掉一片葉子
  const sway = document.getElementById('plantSway');
  let swayTimer = 0;
  document.getElementById('plantBtn').addEventListener('click', () => {
    sway.classList.remove('is-shaking');
    void sway.offsetWidth; // 重新播放動畫
    sway.classList.add('is-shaking');
    clearTimeout(swayTimer);
    swayTimer = setTimeout(() => sway.classList.remove('is-shaking'), 850);
    spawnFx(room, 'leaf-fall', 2500);
  });

  // 長按目前選到的人物（觸控螢幕）：不跳出系統選單，放開後的那次點擊不再重複觸發
  for (const btn of [document.getElementById('kidGirl'), document.getElementById('kidBoy')]) {
    let timer = 0;
    const cancel = () => clearTimeout(timer);
    btn.addEventListener('pointerdown', () => {
      if (btn.getAttribute('aria-pressed') !== 'true') return;
      state.skipCheerClick = false;
      timer = setTimeout(() => { btn.click(); state.skipCheerClick = true; }, 500);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, cancel);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // 連點小狗 3 下：伸懶腰、打呵欠，再睡回去；單點照舊說一句小語
  const pup = document.getElementById('puppySprite');
  const pupTaps = tapCounter(3, 1500);
  let pupBusy = false;
  let preloaded = false;
  const pose = (name) => {
    pup.dataset.pose = name;
    pup.src = `assets/journal/puppy-${name}.webp`;
  };
  document.getElementById('puppyBtn').addEventListener('click', () => {
    if (!preloaded) {
      preloaded = true;
      for (const n of ['stretch', 'yawn']) new Image().src = `assets/journal/puppy-${n}.webp`;
    }
    if (pupTaps() && !pupBusy) {
      pupBusy = true;
      setBubble(false);
      pose('stretch');
      setTimeout(() => pose('yawn'), 1300);
      setTimeout(() => { pose('sleep'); pupBusy = false; }, 2600);
      return;
    }
    setBubble(document.getElementById('roomBubble').hidden);
  });
}

function applyRoomTime() {
  let manual = null;
  try { manual = sessionStorage.getItem(STORAGE_TIME); } catch { /* 存不了就照時間 */ }
  document.body.dataset.time = ['day', 'evening', 'night'].includes(manual) ? manual : timeOfDay(new Date().getHours());
}

/* ================= 打開手帳（原首頁的卡片） ================= */
function renderJournal(d) {
  const s = student();
  const { sittings, rankings, milestones } = d;
  const latest = sittings.at(-1);
  const prev = sittings.at(-2);
  const verdict = classifyLatestSitting(sittings);
  const category = verdict ? verdict.category : 'insufficient_data';

  setFace(document.getElementById('greetAvatar'), s); // alt=""：旁邊就是「嗨，名字」
  document.getElementById('greetName').textContent = `嗨，${s.name}`;
  document.getElementById('greetQuote').textContent = latest ? homeQuoteFor(category) : EMPTY_QUOTE;

  // 數字磚
  const tiles = document.getElementById('tiles');
  tiles.replaceChildren();
  const tile = (label, value, note, extra) => {
    const t = el('div', { class: 'tile' }, el('p', { class: 'tile__label', text: label }));
    const v = el('p', { class: 'tile__value' });
    if (Array.isArray(value)) v.append(value[0], el('small', { text: value[1] }));
    else v.textContent = value;
    t.append(v);
    if (note) t.append(el('p', { class: 'tile__note', text: note }));
    if (extra) t.append(extra);
    tiles.append(t);
  };
  if (latest) {
    tile('最新一次平均', formatScore(latest.average), slotLongLabel(latest));
    const d1 = prev ? round1(round1(latest.average) - round1(prev.average)) : null;
    tile('與上次相比', d1 == null ? '—' : d1 > 0 ? `+${d1.toFixed(1)}` : d1.toFixed(1), diffText(latest.average, prev?.average));
    const top = topSubject(latest, state.subjects);
    tile('這次最高分', [subjectName(top.code), ` ${top.score}`],
      latest.subjectCount < state.subjects.length ? `這次登錄 ${latest.subjectCount} 科` : `${state.subjects.length} 科中最高`);
  } else {
    tile('最新一次平均', '—', '還沒有段考紀錄');
    tile('與上次相比', '—', '有兩次紀錄後出現');
    tile('這次最高分', '—', '等第一次段考');
  }
  const dots = el('div', { class: 'dots', 'aria-hidden': 'true' });
  const done = new Set(sittings.map(sittingKey));
  for (const slot of ALL_SLOTS) dots.append(el('i', { class: done.has(sittingKey(slot)) ? 'on' : '' }));
  tile('已完成段考', [String(sittings.length), ' / 18'], null, dots);

  // 學習總評
  const vc = document.getElementById('verdictCard');
  vc.replaceChildren(el('h2', { text: '學習總評' }));
  if (!latest) {
    vc.append(emptyBlock('還沒有段考紀錄', '家長登錄第一次段考成績後，這裡會出現總評。'));
  } else {
    const avg = formatScore(latest.average);
    const explain = {
      peak: `這次平均 ${avg} 分，高過自己之前 ${sittings.length - 1} 次的紀錄。`,
      progress: `這次平均 ${avg} 分，明顯高於自己過去的平均水準。`,
      stable: `這次平均 ${avg} 分，落在自己平常的範圍裡。`,
      fluctuation: `這次平均 ${avg} 分，可能遇到比較有挑戰的題目，下次再看看。`,
      insufficient_data: `已經記錄 ${sittings.length} 次段考，累積滿 4 次後會開始跟自己的歷史比較。`,
    }[category];
    vc.append(el('div', { class: 'verdict' },
      el('img', { class: 'verdict__stamp', src: stampSrc(category), alt: '' }),
      el('div', { class: 'verdict__head' },
        el('p', { class: 'verdict__title', text: CATEGORY_LABEL[category] }),
        el('span', { class: `tag tag--${category}`, text: slotLongLabel(latest) })),
      el('p', { text: explain })));
  }

  // 校排名
  const rc = document.getElementById('rankCard');
  rc.replaceChildren(el('h2', { text: '校排名' }));
  // 用最新一筆排名（可能比最新成績更新，例如排名先登、成績還沒登）
  const latestRank = [...rankings].sort((a, b) => sittingOrder(a) - sittingOrder(b)).at(-1);
  if (!latestRank) {
    rc.append(el('p', { class: 'hint', text: '還沒有排名紀錄。' }));
  } else {
    rc.append(
      el('div', { class: 'rank' },
        el('span', { class: 'rank__of', text: '第' }),
        el('span', { class: 'rank__n', text: String(latestRank.rank) }),
        el('span', { class: 'rank__of', text: `名／共 ${latestRank.total_students} 人` })),
      el('p', { class: 'rank__delta', text: rankDeltaText(rankChange(rankings, latestRank)) }),
      el('p', { class: 'hint', text: slotLongLabel(latestRank) }));
  }

  // 里程碑：最近 3 個 + 看全部
  const mc = document.getElementById('milestoneCard');
  mc.replaceChildren(el('h2', {}, '里程碑', el('small', { text: `已達成 ${milestones.length} 個` })));
  if (!milestones.length) {
    mc.append(el('p', { class: 'hint', text: '第一次段考記錄後，就會拿到第一個里程碑。' }));
  } else {
    const recent = [...milestones].reverse();
    mc.append(milestoneList(recent.slice(0, 3)));
    if (recent.length > 3) {
      const more = el('details', { class: 'more' }, el('summary', { text: `看全部 ${recent.length} 個` }));
      more.append(milestoneList(recent.slice(3)));
      mc.append(more);
    }
  }
}

function milestoneList(items) {
  const ul = el('ul', { class: 'milestones' });
  for (const m of items) {
    ul.append(el('li', { class: 'milestone' }, el('img', { class: 'milestone__sticker', src: stickerSrc(m.id), alt: '' }),
      el('div', {},
        el('p', { class: 'milestone__title', text: m.title }),
        el('p', { class: 'milestone__meta', text: `${slotLongLabel(m.at)}・${m.detail}` }))));
  }
  return ul;
}

/* ================= 圖表 ================= */
function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// canvas 不吃 color-mix()，先讓瀏覽器算出實際顏色
function resolvedColor(varName) {
  const probe = el('span', { style: `color: var(${varName}); display: none` });
  document.body.append(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c;
}

function withAlpha(rgb, alpha) {
  const m = rgb.match(/\d+(\.\d+)?/g);
  return m ? `rgba(${m[0]}, ${m[1]}, ${m[2]}, ${alpha})` : rgb;
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// 手繪風註解：在指定點畫一圈不規則圓 + 文字
const handNote = {
  id: 'handNote',
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts || opts.index == null || opts.index < 0) return;
    const pt = chart.getDatasetMeta(0).data[opts.index];
    if (!pt) return;
    const { ctx } = chart;
    ctx.save();
    ctx.strokeStyle = opts.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let a = 0; a <= Math.PI * 2.15; a += 0.2) {
      const r = 13 + Math.sin(a * 3) * 1.6;
      const x = pt.x + Math.cos(a) * r;
      const y = pt.y + Math.sin(a) * r * 0.85;
      if (a === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = opts.color;
    ctx.font = "15px Huninn, 'Noto Sans TC', sans-serif";
    ctx.textAlign = 'center';
    ctx.fillText(opts.label, pt.x, pt.y - 22);
    ctx.restore();
  },
};

function destroyCharts() {
  state.charts.forEach((c) => c.destroy());
  state.charts = [];
}

function axisX() {
  return { grid: { display: false }, ticks: { color: cssVar('--ink-soft'), font: { size: 12 }, autoSkip: false, maxRotation: 0 } };
}

// extra 的 plugins 與 base 合併（淺層展開會把預設 tooltip 整個蓋掉）
function baseOptions(extra = {}) {
  const base = {
    responsive: true,
    maintainAspectRatio: false,
    animation: reducedMotion() ? false : { duration: 400 },
    plugins: { legend: { display: false }, tooltip: { intersect: false, mode: 'index' } },
    scales: {
      x: axisX(),
      y: { grace: '10%', grid: { color: '#EFE9E1' }, ticks: { color: cssVar('--ink-soft'), precision: 0 }, border: { display: false } },
    },
  };
  return { ...base, ...extra, plugins: { ...base.plugins, ...extra.plugins } };
}

// X 軸：第一行是第幾次，學期名稱只標在該學期第一次，避免 18 個長標籤擠在一起
const SLOT_LABELS = ALL_SLOTS.map((s) => [String(s.exam_type), s.exam_type === 1 ? `${GRADE_LABEL[s.grade]}${s.semester === 1 ? '上' : '下'}` : '']);

function showEmptyChart(card, title, body) {
  card.querySelectorAll('.chart-scroll, .chart-box--radar, .scroll-hint').forEach((n) => (n.hidden = true));
  card.append(emptyBlock(title, body));
}

// 目標線：水平虛線，放在主線後面；沒設目標就不加
function goalDatasets(goal) {
  if (goal == null) return [];
  return [{ label: '目標', data: ALL_SLOTS.map(() => goal), borderColor: '#6B5B3E', borderWidth: 2, borderDash: [8, 6], pointRadius: 0, pointHoverRadius: 0, order: 1 }];
}

function goalLine(goal, latest) {
  if (goal == null) return null;
  return el('p', { class: 'goal-note' }, el('span', { class: 'goal-note__line', 'aria-hidden': 'true' }), goalText(goal, latest));
}

const latestScoreOf = (sittings, code) => sittings.filter((s) => s.scores[code] != null).at(-1)?.scores[code];

function resetCard(id) {
  const card = document.getElementById(id);
  card.querySelectorAll('.empty, .chart-data, .goal-note').forEach((n) => n.remove());
  card.querySelectorAll('.chart-scroll, .chart-box--radar, .scroll-hint').forEach((n) => (n.hidden = false));
  return card;
}

// 圖表下方可收合的數據表：canvas 對報讀器與鍵盤使用者沒有內容，數字在這裡都讀得到
function chartDataTable(caption, headers, rows) {
  const table = el('table', { class: 'score-table' }, el('caption', { class: 'visually-hidden', text: caption }));
  const hr = el('tr');
  for (const head of headers) hr.append(el('th', { scope: 'col', text: head }));
  const tb = el('tbody');
  for (const row of rows) {
    const tr = el('tr', {}, el('th', { scope: 'row', text: row[0] }));
    for (const cell of row.slice(1)) tr.append(el('td', { class: 'num', text: cell }));
    tb.append(tr);
  }
  table.append(el('thead', {}, hr), tb);
  return el('details', { class: 'more chart-data' }, el('summary', { text: '看數據表' }), el('div', { class: 'table-scroll' }, table));
}

function radarChart(canvas, latest, prev, accent) {
  const ink = cssVar('--ink-soft');
  const datasets = [{
    label: slotShortLabel(latest), data: state.subjects.map((s) => latest.scores[s.code] ?? null),
    borderColor: accent, backgroundColor: withAlpha(accent, 0.22), borderWidth: 2.5, pointRadius: 3, pointBackgroundColor: accent,
  }];
  if (prev) {
    datasets.push({
      label: slotShortLabel(prev), data: state.subjects.map((s) => prev.scores[s.code] ?? null),
      borderColor: '#8A8390', backgroundColor: 'transparent', borderDash: [5, 4], borderWidth: 2, pointRadius: 2, pointBackgroundColor: '#8A8390',
    });
  }
  canvas.setAttribute('aria-label', `科目雷達圖：${slotShortLabel(latest)} ${state.subjects.map((s) => `${s.display_name} ${latest.scores[s.code] ?? '未登錄'}`).join('、')}`);
  return new Chart(canvas, {
    type: 'radar',
    data: { labels: state.subjects.map((s) => s.display_name), datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: reducedMotion() ? false : { duration: 400 },
      plugins: { legend: { position: 'bottom', labels: { color: ink, boxWidth: 14, usePointStyle: true } } },
      scales: {
        r: {
          suggestedMin: 50, suggestedMax: 100,
          ticks: { stepSize: 10, color: ink, backdropColor: 'transparent', showLabelBackdrop: false },
          grid: { color: '#EAE3DA' }, angleLines: { color: '#EAE3DA' },
          pointLabels: { color: cssVar('--ink'), font: { size: 13 } },
        },
      },
    },
  });
}

function renderGrowth(d) {
  destroyCharts();
  const { sittings, rankings, goals } = d;
  const accent = resolvedColor('--accent');
  const accentInk = resolvedColor('--accent-ink');
  const byKey = new Map(sittings.map((s) => [sittingKey(s), s]));

  // 平均走勢
  const avgCard = resetCard('avgCard');
  if (!sittings.length) {
    showEmptyChart(avgCard, '還沒有段考紀錄', '第一次段考登錄後，這裡會出現走勢線。');
  } else {
    const series = ALL_SLOTS.map((s) => (byKey.has(sittingKey(s)) ? round1(byKey.get(sittingKey(s)).average) : null));
    const maxIdx = series.reduce((best, v, i) => (v != null && (best < 0 || v > series[best]) ? i : best), -1);
    const canvas = document.getElementById('avgChart');
    canvas.setAttribute('aria-label', `平均走勢：最新 ${formatScore(sittings.at(-1).average)} 分，最高 ${formatScore(series[maxIdx])} 分（${slotLongLabel(ALL_SLOTS[maxIdx])}）${goals.average == null ? '' : `，目標 ${goals.average} 分`}`);
    state.charts.push(new Chart(canvas, {
      type: 'line',
      data: { labels: SLOT_LABELS, datasets: [{ label: '平均', data: series, borderColor: accent, backgroundColor: accent, pointBackgroundColor: '#fff', pointBorderWidth: 2.5, pointRadius: 5, borderWidth: 3, tension: 0.35 }, ...goalDatasets(goals.average)] },
      options: baseOptions({
        plugins: { legend: { display: false }, handNote: sittings.length > 1 ? { index: maxIdx, color: accentInk, label: '最高' } : {} },
        layout: { padding: { top: 28 } },
      }),
      plugins: [handNote],
    }));
    avgCard.append(goalLine(goals.average, sittings.at(-1).average) ?? '', chartDataTable('各次段考平均', ['段考', '平均'], sittings.map((s) => [slotLongLabel(s), formatScore(s.average)])));
  }

  // 科目走勢
  if (!state.subject || !state.subjects.some((s) => s.code === state.subject)) state.subject = state.subjects[0]?.code;
  const chips = document.getElementById('subjectChips');
  chips.replaceChildren();
  for (const subj of state.subjects) {
    const b = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(subj.code === state.subject), 'data-focus-key': `subject-${subj.code}`, text: subj.display_name });
    b.addEventListener('click', () => {
      state.subject = subj.code;
      state.focusKey = `subject-${subj.code}`;
      render();
    });
    chips.append(b);
  }
  const subjCard = resetCard('subjectCard');
  if (!sittings.length) {
    showEmptyChart(subjCard, '還沒有科目分數', '有紀錄後可以切換各科查看。');
  } else {
    const series = ALL_SLOTS.map((s) => byKey.get(sittingKey(s))?.scores[state.subject] ?? null);
    const canvas = document.getElementById('subjectChart');
    const latestScore = sittings.at(-1).scores[state.subject];
    canvas.setAttribute('aria-label', `${subjectName(state.subject)}走勢：最新 ${latestScore ?? '未登錄'}${goals[state.subject] == null ? '' : `，目標 ${goals[state.subject]} 分`}`);
    state.charts.push(new Chart(canvas, {
      type: 'line',
      data: { labels: SLOT_LABELS, datasets: [{ label: subjectName(state.subject), data: series, borderColor: accentInk, pointBackgroundColor: '#fff', pointBorderWidth: 2.5, pointRadius: 5, borderWidth: 2.5, tension: 0.35 }, ...goalDatasets(goals[state.subject])] },
      options: baseOptions(),
    }));
    subjCard.append(goalLine(goals[state.subject], latestScoreOf(sittings, state.subject)) ?? '', chartDataTable(`${subjectName(state.subject)}各次分數`, ['段考', subjectName(state.subject)],
      sittings.map((s) => [slotLongLabel(s), s.scores[state.subject] == null ? '未登錄' : String(s.scores[state.subject])])));
  }

  // 校排名（反向 Y 軸：越上面名次越前）
  const rankCard = resetCard('rankTrendCard');
  const rankByKey = new Map(rankings.map((r) => [sittingKey(r), r]));
  if (rankings.length < 2) {
    showEmptyChart(rankCard, rankings.length ? '目前只有一筆排名' : '還沒有排名紀錄', '累積兩次以上的排名，就能看到走勢。');
  } else {
    const series = ALL_SLOTS.map((s) => rankByKey.get(sittingKey(s))?.rank ?? null);
    const latestRank = [...rankings].sort((a, b) => sittingOrder(a) - sittingOrder(b)).at(-1);
    const canvas = document.getElementById('rankChart');
    canvas.setAttribute('aria-label', `校排名走勢：最新第 ${latestRank.rank} 名／共 ${latestRank.total_students} 人`);
    state.charts.push(new Chart(canvas, {
      type: 'line',
      data: { labels: SLOT_LABELS, datasets: [{ data: series, borderColor: accent, pointBackgroundColor: accent, pointRadius: 4, borderWidth: 2.5, borderDash: [6, 5], tension: 0.3, spanGaps: true }] },
      options: baseOptions({
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (c) => { const r = rankByKey.get(sittingKey(ALL_SLOTS[c.dataIndex])); return r ? `第 ${r.rank} 名／共 ${r.total_students} 人` : ''; } } },
        },
        scales: {
          x: axisX(),
          y: { reverse: true, grace: '8%', grid: { color: '#EFE9E1' }, ticks: { color: cssVar('--ink-soft'), precision: 0, callback: (v) => `第 ${v} 名` }, border: { display: false } },
        },
      }),
    }));
    rankCard.append(chartDataTable('各次校排名', ['段考', '名次', '全校人數'],
      [...rankings].sort((a, b) => sittingOrder(a) - sittingOrder(b)).map((r) => [slotLongLabel(r), `第 ${r.rank} 名`, `${r.total_students} 人`])));
  }

  // 雷達：本次 vs 上次
  const radarCard = resetCard('radarCard');
  const latest = sittings.at(-1);
  const prev = sittings.at(-2);
  document.getElementById('radarCaption').textContent = latest ? `${slotShortLabel(latest)} vs ${prev ? slotShortLabel(prev) : '—'}` : '';
  if (!latest) showEmptyChart(radarCard, '還沒有段考紀錄', '有紀錄後會用雷達圖比較各科。');
  else {
    state.charts.push(radarChart(document.getElementById('radarChart'), latest, prev, accent));
    radarCard.append(chartDataTable('本次與上次各科分數', ['科目', '本次', '上次'],
      state.subjects.map((subj) => [subj.display_name, latest.scores[subj.code] == null ? '未登錄' : String(latest.scores[subj.code]),
        !prev ? '—' : prev.scores[subj.code] == null ? '未登錄' : String(prev.scores[subj.code])])));
  }

  // 學期比較
  const tc = document.getElementById('termCard');
  tc.replaceChildren(el('h2', { text: '學期比較' }));
  const terms = termAverages(sittings);
  if (!terms.length) {
    tc.append(el('p', { class: 'hint', text: '有段考紀錄後，這裡會列出每個學期的平均。' }));
  } else {
    const grid = el('div', { class: 'terms' });
    for (const t of terms) {
      grid.append(el('div', { class: 'term' },
        el('p', { class: 'term__label', text: `${GRADE_LABEL[t.grade]}${SEMESTER_LABEL[t.semester]}` }),
        el('p', { class: 'term__value' }, formatScore(t.average), el('small', { text: t.count < 3 ? `　${t.count}/3 次` : '' }))));
    }
    tc.append(grid);
  }
}

/* ================= 學年地圖 ================= */
function renderMap(d) {
  const { sittings } = d;
  const wrap = document.getElementById('yearMap');
  wrap.replaceChildren();
  const averages = sittings.map((s) => s.average);
  const byKey = new Map(sittings.map((s) => [sittingKey(s), s]));
  const best = sittings.length ? sittings.reduce((a, b) => (b.average > a.average ? b : a)) : null;
  const bestKey = sittings.length >= 3 ? sittingKey(best) : null;
  const nextSlot = ALL_SLOTS.find((s) => !byKey.has(sittingKey(s)));

  // 視覺上是格狀；每格自帶完整說明，表頭對報讀器隱藏（避免錯誤的 grid ARIA）
  const grid = el('div', { class: 'yearmap' });
  const hiddenHead = (cls, text) => el('span', { class: cls, text, 'aria-hidden': 'true' });
  grid.append(el('span', { class: 'yearmap__corner', 'aria-hidden': 'true' }), hiddenHead('yearmap__term', '上學期'), hiddenHead('yearmap__term', '下學期'));
  grid.append(el('span', { class: 'yearmap__corner', 'aria-hidden': 'true' }));
  for (let i = 0; i < 6; i++) grid.append(hiddenHead('yearmap__colhead', `第${['一', '二', '三'][i % 3]}次`));

  for (const g of [1, 2, 3]) {
    grid.append(hiddenHead('yearmap__rowhead', GRADE_LABEL[g]));
    for (const slot of ALL_SLOTS.filter((s) => s.grade === g)) {
      const s = byKey.get(sittingKey(slot));
      if (!s) {
        const isNext = nextSlot && sittingKey(nextSlot) === sittingKey(slot);
        grid.append(el('span', { class: `cell cell--empty${isNext ? ' cell--next' : ''}` },
          isNext ? el('span', { text: '下一次', style: 'display:block', 'aria-hidden': 'true' }) : null,
          el('span', { class: 'visually-hidden', text: `${slotLongLabel(slot)}：${isNext ? '下一次段考' : '還沒考'}` })));
        continue;
      }
      const isBest = sittingKey(s) === bestKey;
      grid.append(el('a', {
        class: `cell cell--l${heatLevel(s.average, averages)}${isBest ? ' cell--best' : ''}`,
        href: `#/exam/${sittingKey(s)}`,
        'aria-label': `${slotLongLabel(s)}，平均 ${formatScore(s.average)} 分${isBest ? '，目前最高' : ''}，開啟段考回顧`,
      }, el('b', { text: formatScore(s.average) }), el('span', { text: '平均' })));
    }
  }
  wrap.append(grid);

  const legend = el('div', { class: 'legend' });
  if (sittings.length < 3) {
    legend.append(el('span', { text: `目前 ${sittings.length} 筆紀錄；滿 3 筆後，格子會依「跟自己比的高低」顯示深淺。` }));
  } else {
    const scale = el('span', { class: 'legend__scale', 'aria-hidden': 'true' });
    for (const lv of [1, 2, 3, 4]) scale.append(el('i', { class: `cell--l${lv}` }));
    legend.append(el('span', {}, '自己的較低 ', scale, ' 自己的較高'));
    legend.append(el('span', {}, el('i', { class: 'legend__best' }), ' 目前最高'));
  }
  legend.append(el('span', {}, el('i', { class: 'legend__empty' }), ' 還沒考'));
  wrap.append(legend);
  if (!sittings.length) wrap.append(el('p', { class: 'hint', text: '還沒有任何段考紀錄，整張地圖等著被填滿。' }));

  const aside = document.getElementById('mapAside');
  aside.replaceChildren(el('h2', { text: '怎麼看這張地圖' }),
    el('p', { style: 'margin:0 0 12px', text: '每一格是一次段考。顏色越深，代表那次平均在自己的紀錄裡越高——只跟自己比，不跟別人比。' }));
  const facts = el('div', { class: 'terms' });
  const fact = (label, value) => facts.append(el('div', { class: 'term' }, el('p', { class: 'term__label', text: label }), el('p', { class: 'term__value', text: value })));
  fact('已走過', `${sittings.length} / 18`);
  if (best) fact('目前最高', formatScore(best.average));
  aside.append(facts);
  if (best) aside.append(el('p', { class: 'hint', text: `最高那次是${slotLongLabel(best)}。` }));
}

/* ================= 段考回顧 ================= */
function renderExam(d, key, back = examBackTarget(null)) {
  const body = document.getElementById('examBody');
  body.replaceChildren();
  // 返回鈕放在內容最上方（回到進入前的頁面，不用 history.back()）
  body.append(el('nav', { class: 'site-links site-links--inline', 'aria-label': '返回' },
    el('a', { class: 'btn btn--icon', href: back.href, 'data-exam-back': '' },
      el('img', { src: 'assets/materials-icons/back.svg', alt: '', width: '24', height: '24' }), el('span', { text: back.text }))));
  const { sittings, examScores, rankings, milestones } = d;
  const idx = sittings.findIndex((s) => sittingKey(s) === key);
  if (idx === -1) {
    const box = emptyBlock('這次段考還沒有紀錄', '換一次已經有分數的段考看看。');
    body.append(el('h1', { class: 'visually-hidden', id: 'examTitle', text: '段考回顧' }), el('div', { class: 'card' }, box));
    return;
  }
  const s = sittings[idx];
  const prev = sittings[idx - 1];
  const next = sittings[idx + 1];

  // 沒有上一次／下一次時輸出不可聚焦的 span，避免鍵盤按到 href="#" 被丟回首頁
  const pageLink = (target, text) => (target
    ? el('a', { class: 'btn', href: `#/exam/${sittingKey(target)}`, text })
    : el('span', { class: 'btn', 'aria-disabled': 'true' },
      el('span', { 'aria-hidden': 'true', text }), el('span', { class: 'visually-hidden', text: `${text}（沒有了）` })));
  body.append(el('div', { class: 'exam-head' },
    el('img', { class: 'page-head__art', src: 'assets/journal/head-exam.webp', alt: '', width: '480', height: '253', decoding: 'async' }),
    el('h1', { id: 'examTitle', text: slotLongLabel(s) }),
    el('div', { class: 'pager' }, pageLink(prev, '← 上一次'), pageLink(next, '下一次 →'))));

  const left = el('div', { class: 'stack' });
  const right = el('div', { class: 'stack' });
  body.append(el('div', { class: 'cols' }, left, right));

  const category = classifyScore(s.average, sittings.slice(0, idx).map((x) => x.average));
  const tilesBox = el('div', { class: 'tiles' });
  const t = (label, value, note) => tilesBox.append(el('div', { class: 'tile' },
    el('p', { class: 'tile__label', text: label }), el('p', { class: 'tile__value', text: value }), el('p', { class: 'tile__note', text: note })));
  t('本次平均', formatScore(s.average), diffText(s.average, prev?.average));
  t('判定', CATEGORY_LABEL[category], '跟自己過去比');
  tilesBox.lastChild.prepend(el('img', { class: 'tile__stamp', src: stampSrc(category), alt: '' }));
  const rank = rankings.find((r) => sittingKey(r) === key);
  t('校排名', rank ? `第 ${rank.rank} 名` : '—', rank ? `共 ${rank.total_students} 人・${rankDeltaText(rankChange(rankings, s))}` : '這次沒有排名');
  t('登錄科目', `${s.subjectCount} / ${state.subjects.length}`, s.subjectCount < state.subjects.length ? '有科目未登錄' : '各科齊全');
  left.append(tilesBox);

  const star = highlightSubject(s, prev, state.subjects);
  if (star) {
    left.append(el('div', { class: 'card highlight' },
      el('span', { class: 'highlight__mark', 'aria-hidden': 'true', text: '✦' }),
      el('div', {},
        el('p', { class: 'tile__label', text: '這次最亮眼' }),
        el('p', { class: 'verdict__title', text: `${subjectName(star.code)} ${star.score} 分` }),
        el('p', { class: 'hint', text: star.gain ? `比上次多 ${round1(star.gain)} 分` : '這次分數最高的科目' }))));
  }

  const table = el('table', { class: 'score-table' });
  table.append(el('thead', {}, el('tr', {}, el('th', { text: '科目' }), el('th', { text: '分數' }), el('th', { text: '和上次比' }), el('th', { text: '判定' }))));
  const tb = el('tbody');
  for (const subj of state.subjects) {
    const score = s.scores[subj.code];
    const cat = score == null ? null : classifySubjectAt(examScores, subj.code, s);
    const prevScore = prev?.scores[subj.code];
    let delta = '—';
    if (score == null) delta = '未登錄';
    else if (prevScore != null) delta = score > prevScore ? `+${round1(score - prevScore)}` : score === prevScore ? '持平' : `相差 ${round1(prevScore - score)}`;
    tb.append(el('tr', {},
      el('td', { text: subj.display_name }),
      el('td', { class: 'num', text: score == null ? '—' : String(score) }),
      el('td', { class: 'delta', text: delta }),
      el('td', {}, cat ? el('span', { class: `tag tag--${cat}`, text: CATEGORY_LABEL[cat] }) : el('span', { class: 'hint', text: '—' }))));
  }
  table.append(tb);
  left.append(el('div', { class: 'card' }, el('h2', { text: '各科分數' }), el('div', { class: 'table-scroll' }, table)));

  const canvas = el('canvas', { role: 'img', 'aria-label': '本次與上次各科分數雷達圖' });
  right.append(el('div', { class: 'card' },
    el('h2', {}, '科目雷達', el('small', { text: prev ? `本次 vs ${slotShortLabel(prev)}` : '第一次，沒有上次可比' })),
    el('div', { class: 'chart-box chart-box--radar' }, canvas)));
  state.charts.push(radarChart(canvas, s, prev, resolvedColor('--accent')));

  const quote = category === 'insufficient_data' ? null : quoteForSitting(state.quotes, category, s);
  right.append(el('div', { class: 'card' }, el('h2', { text: '給這次的一句話' }),
    el('p', { class: 'bubble', text: quote ? quote.content : INSUFFICIENT_QUOTE })));

  const note = d.notes.find((n) => sittingKey(n) === key);
  if (note) {
    right.append(el('div', { class: 'card' }, el('h2', { text: '考後備註' }), el('p', { class: 'exam-note', text: note.content })));
  } else if (state.notesReady && !state.notes) {
    right.append(el('div', { class: 'card' }, el('h2', { text: '考後備註' }),
      el('p', { class: 'hint' }, '備註要登入才看得到。', el('a', { href: 'materials.html', text: '用學習資料庫的帳號登入' }), '後，再回到這裡。')));
  }

  const gained = milestones.filter((m) => sittingKey(m.at) === key);
  const mc = el('div', { class: 'card' }, el('h2', {}, '這次的里程碑', el('small', { text: `${gained.length} 個` })));
  mc.append(gained.length ? milestoneList(gained) : el('p', { class: 'hint', text: '這次沒有新的里程碑，持續記錄就會累積。' }));
  right.append(mc);
}

/* ================= 歷史紀錄 ================= */
function renderHistory(d) {
  const body = document.getElementById('historyBody');
  body.replaceChildren();
  const { sittings } = d;
  if (!sittings.length) {
    body.append(emptyBlock('還沒有段考紀錄', '家長登錄成績後會依時間列在這裡。'));
    return;
  }
  const rows = [...sittings].reverse();
  const makeBody = (list) => {
    const tb = el('tbody');
    for (const s of list) {
      // 桌面顯示完整名稱、手機顯示短名稱（CSS 切換）；報讀器一律念完整名稱
      const link = el('a', { href: `#/exam/${sittingKey(s)}`, 'aria-label': slotLongLabel(s) },
        el('span', { class: 'label-long', text: slotLongLabel(s) }), el('span', { class: 'label-short', text: slotShortLabel(s) }));
      const tr = el('tr', {}, el('td', {}, link));
      for (const subj of state.subjects) tr.append(el('td', { class: 'num', text: s.scores[subj.code] == null ? '—' : String(s.scores[subj.code]) }));
      tr.append(el('td', { class: 'num', text: formatScore(s.average) }));
      tb.append(tr);
    }
    return tb;
  };
  const head = el('tr', {}, el('th', { text: '段考' }));
  for (const subj of state.subjects) head.append(el('th', { text: subj.display_name }));
  head.append(el('th', { text: '平均' }));
  const older = makeBody(rows.slice(3));
  older.hidden = true;
  body.append(el('div', { class: 'table-scroll' }, el('table', { class: 'score-table history-table' }, el('thead', {}, head), makeBody(rows.slice(0, 3)), older)));
  if (rows.length > 3) {
    const btn = el('button', { class: 'btn', type: 'button', style: 'margin-top:12px', text: `顯示更早的 ${rows.length - 3} 次` });
    btn.addEventListener('click', () => {
      older.hidden = false;
      btn.remove();
      older.querySelector('a')?.focus(); // 焦點移到第一筆新顯示的紀錄
    });
    body.append(btn);
  }
}

/* ================= 列印版成長報告（#/report） ================= */
// 圖表先畫在畫面外的 canvas 再轉成圖片：列印時不會因為版面寬度改變而變形或變空白
function chartImage(config, width, height, alt) {
  const canvas = el('canvas', { width: String(width), height: String(height) });
  const chart = new Chart(canvas, { ...config, options: { ...config.options, responsive: false, animation: false, devicePixelRatio: 2 } });
  const src = canvas.toDataURL('image/png');
  chart.destroy();
  return el('img', { class: 'report__chart', src, alt, width: String(width), height: String(height) });
}

function reportLine(series, color, goal, { width, height, rank = false, compact = false }, alt) {
  const base = baseOptions();
  base.scales.y.ticks.maxTicksLimit = compact ? 5 : 7;
  base.scales.y.grace = '12%';
  if (rank) Object.assign(base.scales.y, { reverse: true });
  // 小圖只標年級學期，不標第幾次
  const labels = compact ? SLOT_LABELS.map((l) => l[1]) : SLOT_LABELS;
  return chartImage({
    type: 'line',
    data: { labels, datasets: [{ data: series, borderColor: color, backgroundColor: color, pointBackgroundColor: '#fff', pointBorderWidth: 2, pointRadius: compact ? 3 : 4, borderWidth: 2.5, tension: 0.3, spanGaps: rank }, ...goalDatasets(goal)] },
    options: base,
  }, width, height, alt);
}

function renderReport(d) {
  const body = document.getElementById('reportBody');
  const { sittings, rankings, milestones, goals, notes } = d;
  const s = student();
  document.getElementById('printBtn').disabled = !sittings.length;
  document.getElementById('reportNotesToggle').hidden = !notes.length;
  if (!sittings.length) {
    body.replaceChildren(emptyBlock('還沒有段考紀錄', '第一次段考登錄後，就能列印成長報告。'));
    return;
  }
  const latest = sittings.at(-1);
  const prev = sittings.at(-2);
  const best = sittings.reduce((a, b) => (b.average > a.average ? b : a));
  const byKey = new Map(sittings.map((x) => [sittingKey(x), x]));
  const rankByKey = new Map(rankings.map((r) => [sittingKey(r), r]));
  const accentInk = resolvedColor('--accent-ink');
  const today = new Date();
  const section = (title, ...nodes) => el('section', { class: 'report__section' }, el('h3', { text: title }), ...nodes);

  const facts = el('dl', { class: 'report__facts' });
  const fact = (label, value, note) => facts.append(el('div', {}, el('dt', { text: label }), el('dd', { text: value }), el('dd', { class: 'report__small', text: note })));
  fact('最新平均', formatScore(latest.average), diffText(latest.average, prev?.average));
  fact('目前最高平均', formatScore(best.average), slotShortLabel(best));
  fact('已記錄', `${sittings.length} / 18 次`, `${slotShortLabel(sittings[0])} 起`);
  fact('平均目標', goals.average == null ? '—' : String(goals.average), goals.average == null ? '還沒設定' : round1(goals.average - round1(latest.average)) > 0 ? `再 ${round1(goals.average - round1(latest.average)).toFixed(1)} 分` : '已經達到');

  const avgImg = reportLine(ALL_SLOTS.map((x) => (byKey.has(sittingKey(x)) ? round1(byKey.get(sittingKey(x)).average) : null)),
    accentInk, goals.average, { width: 700, height: 185 }, `平均走勢圖，最新 ${formatScore(latest.average)} 分`);

  const minis = el('div', { class: 'report__minis' });
  const mini = (title, note, img) => minis.append(el('figure', {}, el('figcaption', {}, el('b', { text: title }), ` ${note}`), img));
  for (const subj of state.subjects) {
    const last = latestScoreOf(sittings, subj.code);
    if (last == null) continue;
    const goal = goals[subj.code];
    mini(subj.display_name, `最近 ${last}${goal == null ? '' : `・目標 ${goal}`}`,
      reportLine(ALL_SLOTS.map((x) => byKey.get(sittingKey(x))?.scores[subj.code] ?? null), accentInk, goal, { width: 340, height: 130, compact: true }, `${subj.display_name}走勢圖，最近 ${last} 分`));
  }
  const lastRank = [...rankings].sort((a, b) => sittingOrder(a) - sittingOrder(b)).at(-1);
  if (rankings.length >= 2) {
    mini('校排名', `最近第 ${lastRank.rank} 名（越上面越前面）`,
      reportLine(ALL_SLOTS.map((x) => rankByKey.get(sittingKey(x))?.rank ?? null), accentInk, null, { width: 340, height: 130, compact: true, rank: true }, `校排名走勢圖，最近第 ${lastRank.rank} 名`));
  }

  const head = el('tr', {}, el('th', { scope: 'col', text: '段考' }));
  for (const subj of state.subjects) head.append(el('th', { scope: 'col', text: subj.display_name }));
  head.append(el('th', { scope: 'col', text: '平均' }), el('th', { scope: 'col', text: '校排名' }));
  const tb = el('tbody');
  for (const x of sittings) {
    const tr = el('tr', {}, el('th', { scope: 'row', text: slotShortLabel(x) }));
    for (const subj of state.subjects) tr.append(el('td', { class: 'num', text: x.scores[subj.code] == null ? '—' : String(x.scores[subj.code]) }));
    const r = rankByKey.get(sittingKey(x));
    tr.append(el('td', { class: 'num', text: formatScore(x.average) }), el('td', { class: 'num', text: r ? `${r.rank}/${r.total_students}` : '—' }));
    tb.append(tr);
  }
  const table = el('div', { class: 'table-scroll' }, el('table', { class: 'score-table history-table' }, el('thead', {}, head), tb));

  const terms = el('p', { class: 'report__terms', text: termAverages(sittings).map((t) => `${GRADE_LABEL[t.grade]}${t.semester === 1 ? '上' : '下'} ${formatScore(t.average)}${t.count < 3 ? `（${t.count} 次）` : ''}`).join('　') });

  const recent = [...milestones].reverse().slice(0, 8);
  const ms = el('ul', { class: 'report__list' });
  for (const m of recent) ms.append(el('li', {}, el('b', { text: m.title }), `　${slotShortLabel(m.at)}・${m.detail}`));

  body.replaceChildren(
    el('div', { class: 'report__head' }, el('h2', { text: `${s.name} 的成長報告` }),
      el('p', { class: 'report__small', text: `${slotShortLabel(sittings[0])} 到 ${slotShortLabel(latest)}・製作日期 ${today.getFullYear()}/${today.getMonth() + 1}/${today.getDate()}・只跟自己比` })),
    facts,
    section('平均走勢', el('div', { class: 'table-scroll' }, avgImg)),
    section('各科走勢', minis),
    section('各次成績', table),
    section('學期平均', terms),
    ...(recent.length ? [section(milestones.length > recent.length ? `里程碑（最近 ${recent.length} 個，共 ${milestones.length} 個）` : '里程碑', ms)] : []));
  if (goals.average != null || state.subjects.some((x) => goals[x.code] != null)) {
    body.querySelector('.report__section').append(el('p', { class: 'goal-note' }, el('span', { class: 'goal-note__line', 'aria-hidden': 'true' }), '虛線是自己設定的目標'));
  }
  if (notes.length && state.printNotes) {
    const list = el('ul', { class: 'report__list' });
    for (const n of notes) list.append(el('li', {}, el('b', { text: slotShortLabel(n) }), el('p', { class: 'exam-note', text: n.content })));
    body.append(section('考後備註', list));
  }
}

/* ================= 路由 ================= */
const VIEW_TITLE = { home: '首頁', journal: '打開手帳', growth: '成長圖表', map: '學年地圖', history: '歷史紀錄', exam: '段考回顧', report: '成長報告' };

function route() {
  return parseRoute(location.hash, VIEW_TITLE);
}

// 記住「最後一個非段考頁」，段考回顧的返回鈕與頁首目前位置都依它決定。
// 存在 sessionStorage：同一個分頁重新整理後仍記得；直接開連結或新分頁時沒有紀錄，預設學年地圖
const STORAGE_EXAM_FROM = 'jhs.examFrom';
function rememberExamFrom(name) {
  state.examFrom = name;
  try { sessionStorage.setItem(STORAGE_EXAM_FROM, name); } catch { /* 存不了只是重新整理後回到預設 */ }
}
function examFrom() {
  if (state.examFrom) return state.examFrom;
  try { return sessionStorage.getItem(STORAGE_EXAM_FROM); } catch { return null; }
}

function render() {
  const msg = document.getElementById('loadMsg');
  try {
    renderView();
    msg.className = 'load-msg';
    msg.textContent = '';
  } catch (error) {
    console.error(error);
    msg.className = 'load-msg load-msg--error';
    msg.textContent = '畫面載入失敗，請重新整理頁面。';
  } finally {
    state.focusKey = null;
  }
}

function renderView() {
  const s = student();
  document.documentElement.style.setProperty('--accent', safeThemeColor(s.theme_color, DEFAULT_ACCENT));
  renderKidChip();

  const r = route();
  document.body.classList.toggle('is-room', r.name === 'home');
  const viewEl = document.querySelector(`.view[data-view="${r.name}"]`);
  document.getElementById('topbarTitle').textContent = viewEl?.querySelector(':scope > .page-head') ? '' : VIEW_TITLE[r.name];
  if (r.name !== 'exam') rememberExamFrom(r.name);
  const back = examBackTarget(examFrom());
  document.querySelectorAll('.view').forEach((v) => (v.hidden = v.dataset.view !== r.name));
  document.querySelectorAll('.dock a[data-route]').forEach((a) => {
    if (a.dataset.route === r.name) a.setAttribute('aria-current', 'page');
    // 段考回顧時，快捷列標示「從哪一頁來」，與返回鈕一致
    else if (r.name === 'exam' && a.dataset.route === back.route) a.setAttribute('aria-current', 'true');
    else if (r.name === 'report' && a.dataset.route === 'growth') a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  });
  // 存成 PDF 時，瀏覽器會用頁面標題當預設檔名
  document.title = `${r.name === 'report' ? `${s.name} 成長報告` : VIEW_TITLE[r.name]}・成長記錄本`;

  destroyCharts();
  const d = studentData();
  if (r.name === 'home') renderRoom(d);
  if (r.name === 'journal') renderJournal(d);
  if (r.name === 'growth') renderGrowth(d);
  if (r.name === 'map') renderMap(d);
  if (r.name === 'history') renderHistory(d);
  if (r.name === 'exam') renderExam(d, r.arg, back);
  if (r.name === 'report') renderReport(d);

  // 不把資料字串拼進 CSS 選擇器（科目代碼含引號會讓 querySelector 丟錯）
  if (state.focusKey) [...document.querySelectorAll('[data-focus-key]')].find((n) => n.dataset.focusKey === state.focusKey)?.focus();
}

// 載入失敗時提供「重新整理」（快捷列在資料載入前沒有作用）
function showReload() {
  const box = document.getElementById('loadActions');
  if (!box) return;
  box.hidden = false;
  document.getElementById('reloadBtn').addEventListener('click', () => location.reload(), { once: true });
}

// 全站通用密碼：沒有通過就只顯示密碼畫面，不載入任何成績
function showGate(message = '') {
  document.getElementById('loadMsg').textContent = '';
  document.body.classList.add('is-locked');
  document.getElementById('gate').hidden = false;
  document.getElementById('loginError').textContent = message;
  document.getElementById('loginPw').focus();
}

function hideGate() {
  document.body.classList.remove('is-locked');
  document.getElementById('gate').hidden = true;
}

async function init() {
  const msg = document.getElementById('loadMsg');
  try {
    const { role } = await getSiteAccess();
    if (role === null || role === 'none') {
      showGate(role === 'none' ? '目前登入的帳號不能看成績，請輸入密碼。' : '');
      return;
    }
    hideGate();
    await loadAll();
  } catch (error) {
    console.error(error);
    msg.className = 'load-msg load-msg--error';
    msg.textContent = '資料讀取失敗，請稍後重新整理頁面。';
    showReload();
    return;
  }
  if (!state.students.length) {
    msg.textContent = '還沒有學生資料，請家長先在 Supabase 新增學生。';
    return;
  }
  msg.textContent = '';
  // 在其他分頁登出、或密碼被家長更換：重新載入，回到密碼畫面
  sbClient.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') location.reload(); });

  const saved = storageGet(STORAGE_STUDENT, null);
  state.studentId = state.students.some((s) => s.id === saved) ? saved : state.students[0].id;

  // 切換學生會重繪：把焦點還給剛按的按鈕（內頁膠囊、書房人物）
  document.addEventListener('click', (e) => {
    state.focusKey = e.target.closest?.('[data-focus-key]')?.dataset.focusKey ?? null;
  }, true);

  // 書房：日夜依時間；拉吊燈手動切換（這個分頁記得）；點小狗說一句小語
  applyRoomTime();
  document.getElementById('lampBtn').addEventListener('click', () => {
    const next = document.body.dataset.time === 'night' ? 'day' : 'night';
    try { sessionStorage.setItem(STORAGE_TIME, next); } catch { /* 只影響重新整理後 */ }
    document.body.dataset.time = next;
  });
  initRoomEggs();
  document.getElementById('roomBubble').addEventListener('click', () => setBubble(false));

  window.addEventListener('hashchange', () => {
    setBubble(false);
    render();
    window.scrollTo(0, 0);
    // 換頁後焦點移到該頁標題，讓報讀器知道內容換了
    const view = document.querySelector('.view:not([hidden])');
    const heading = view?.querySelector('h1');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
  });

  document.getElementById('printBtn').addEventListener('click', () => window.print());
  document.getElementById('printNotes').addEventListener('change', (e) => { state.printNotes = e.target.checked; render(); });

  render();
  loadNotes();
  document.fonts?.ready.then(() => { if (route().name === 'growth') render(); }); // 字型載入後重畫 canvas 上的手寫字
}

document.addEventListener('DOMContentLoaded', () => {
  // 有密碼畫面，不允許被別的網站用框架嵌入（meta CSP 不支援 frame-ancestors）
  if (window.top !== window.self) {
    document.body.replaceChildren();
    return;
  }
  setupPasswordForm(async () => {
    hideGate();
    document.getElementById('loadMsg').textContent = '載入中…';
    await init();
    const heading = document.querySelector('.view:not([hidden]) h1');
    if (heading) { // 焦點不要留在已隱藏的密碼表單上
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
  });
  init();
});
