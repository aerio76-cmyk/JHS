// entryLogic.js 邊界測試：只確保邊界情況「不會炸」並鎖住規格行為，不重新定義商業邏輯。
// 疑似問題以 test.todo 標記，不在此修正。
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/entryLogic.js');
const {
  THEME_SWATCHES,
  isAllowedThemeColor, validateStudentName, parseScoreInput, buildScoreChanges,
  validateRanking, validateEmail,
} = L;


// ---------- 色票 ----------

test('THEME_SWATCHES：6 色、hex 格式正確且不重複', () => {
  assert.equal(THEME_SWATCHES.length, 6);
  for (const s of THEME_SWATCHES) assert.match(s.hex, /^#[0-9A-F]{6}$/i);
  assert.equal(new Set(THEME_SWATCHES.map((s) => s.hex.toLowerCase())).size, 6);
});

test('isAllowedThemeColor：色票內 6 色大小寫皆接受', () => {
  for (const s of THEME_SWATCHES) {
    assert.equal(isAllowedThemeColor(s.hex), true);
    assert.equal(isAllowedThemeColor(s.hex.toLowerCase()), true);
    assert.equal(isAllowedThemeColor(s.hex.toUpperCase()), true);
  }
});

test('isAllowedThemeColor：色票外、格式變形、怪值一律 false 且不丟例外', () => {
  const bad = ['#000000', '#FFFFFF', 'F28B6D', '#F28B6', '#F28B6D ', ' #F28B6D', '#F28B6D00', 'red',
    '', null, undefined, 0, NaN, {}, [], 'javascript:alert(1)', '<script>alert(1)</script>', '#Ｆ28B6D'];
  for (const v of bad) assert.equal(isAllowedThemeColor(v), false, `應拒絕 ${String(v)}`);
});

test('isAllowedThemeColor：陣列 ["#F28B6D"] 經 String() 會被接受（鎖住現行行為）', () => {
  // String(['#F28B6D']) === '#F28B6D'；呼叫端只會傳字串，記錄即可
  assert.equal(isAllowedThemeColor(['#F28B6D']), true);
});

// ---------- validateStudentName ----------

test('validateStudentName：一般英文名與允許符號', () => {
  for (const n of ['Amy', 'A', "O'Brien", 'Mary-Jane', 'Jr. Smith', 'Ann Lee', 'a']) {
    const r = validateStudentName(n);
    assert.equal(r.ok, true, n);
    assert.equal(r.value, n);
  }
});

test('validateStudentName：前後空白會 trim，trim 後回傳', () => {
  assert.deepEqual(validateStudentName('   Amy  '), { ok: true, value: 'Amy' });
  assert.deepEqual(validateStudentName('\t\nAmy\r\n'), { ok: true, value: 'Amy' });
});

test('validateStudentName：空值、只有空白（含全形空白）都拒絕', () => {
  for (const v of ['', '   ', '\t\n', '　　', null, undefined]) {
    const r = validateStudentName(v);
    assert.equal(r.ok, false, JSON.stringify(v));
    assert.equal(typeof r.error, 'string');
  }
});

test('validateStudentName：長度邊界 20 接受、21 拒絕；trim 前超長但 trim 後 ≤ 20 接受', () => {
  assert.equal(validateStudentName('A'.repeat(20)).ok, true);
  assert.equal(validateStudentName('A'.repeat(21)).ok, false);
  assert.equal(validateStudentName(' '.repeat(100) + 'A'.repeat(20) + ' '.repeat(100)).ok, true);
});

test('validateStudentName：超大輸入（100 萬字）快速回錯誤不炸', () => {
  const t0 = Date.now();
  const r = validateStudentName('A'.repeat(1_000_000));
  assert.equal(r.ok, false);
  assert.ok(Date.now() - t0 < 1000);
});

test('validateStudentName：非字母開頭拒絕', () => {
  for (const n of ['1Amy', '-Amy', '.Amy', "'Amy", '_Amy']) assert.equal(validateStudentName(n).ok, false, n);
});

test('validateStudentName：Unicode / 全形字母 / 帶重音字母 / emoji 拒絕', () => {
  for (const n of ['小明', 'Ａｍｙ', 'Amｙ', 'José', 'Zoë', 'Amy😀', 'Аmy' /* 西里爾 А */, 'Amy​']) {
    assert.equal(validateStudentName(n).ok, false, n);
  }
});

test('validateStudentName：XSS / 特殊字元拒絕', () => {
  for (const n of ['<script>', 'a<b', 'Amy<script>alert(1)</script>', 'javascript:alert(1)', 'Amy"', 'Amy&Bob', 'Amy;', 'Amy/', 'Amy\\', 'Amy\nBob', 'Amy\tBob']) {
    assert.equal(validateStudentName(n).ok, false, JSON.stringify(n));
  }
});

test('validateStudentName：數字與物件輸入不丟例外', () => {
  assert.equal(validateStudentName(123).ok, false);
  assert.equal(validateStudentName({}).ok, false); // "[object Object]" 含 [ ]
  assert.doesNotThrow(() => validateStudentName(Symbol.iterator.description));
});

// ---------- parseScoreInput ----------

test('parseScoreInput：空白 / null / undefined → value null', () => {
  for (const v of ['', '   ', '\t', null, undefined]) assert.deepEqual(parseScoreInput(v), { ok: true, value: null }, JSON.stringify(v));
});

test('parseScoreInput：邊界 0、100、99.5、0.5 接受', () => {
  for (const [raw, v] of [['0', 0], ['100', 100], ['99.5', 99.5], ['0.5', 0.5], ['100.0', 100], ['85.0', 85]]) {
    assert.deepEqual(parseScoreInput(raw), { ok: true, value: v }, raw);
  }
});

test('parseScoreInput：數字型別輸入也可', () => {
  assert.deepEqual(parseScoreInput(85), { ok: true, value: 85 });
  assert.deepEqual(parseScoreInput(0), { ok: true, value: 0 });
});

test('parseScoreInput：前後空白 "  85  " → 85', () => {
  assert.deepEqual(parseScoreInput('  85  '), { ok: true, value: 85 });
});

test('parseScoreInput：非 0.5 單位拒絕（0.25、0.1、99.75、99.99）', () => {
  for (const raw of ['0.25', '0.1', '99.75', '99.99', '0.0001']) {
    const r = parseScoreInput(raw);
    assert.equal(r.ok, false, raw);
    assert.equal(typeof r.error, 'string');
  }
});

test('parseScoreInput：範圍外與非數字拒絕', () => {
  for (const raw of ['-1', '-0.5', '100.5', '101', '1000', 'abc', 'NaN', 'Infinity', '-Infinity', '85分', '８５', '85,5', '8 5', '<script>', 'javascript:alert(1)',
    NaN, Infinity, -Infinity, '1e400']) {
    assert.equal(parseScoreInput(raw).ok, false, String(raw));
  }
});

test('parseScoreInput：只接受一般十進位寫法，指數與進位制字串一律拒絕', () => {
  for (const raw of ['1e2', '1e3', '0x10', '0b1', '0o7', '+85', '.5', '85.']) {
    assert.equal(parseScoreInput(raw).ok, false, raw);
  }
});

test('parseScoreInput：超長字串不炸、回錯誤', () => {
  assert.equal(parseScoreInput('9'.repeat(100_000)).ok, false);
  assert.equal(parseScoreInput('x'.repeat(1_000_000)).ok, false);
});

test('parseScoreInput：極接近 0.5 倍數的浮點（如 99.50000000000001）拒絕', () => {
  assert.equal(parseScoreInput('99.50000000000001').ok, false);
});

// ---------- buildScoreChanges ----------

const SUBJECTS = [
  { code: 'chinese', display_name: '國文' },
  { code: 'english', display_name: '英文' },
  { code: 'math', display_name: '數學' },
  { code: 'science', display_name: '自然' },
];

test('buildScoreChanges：全部空、原本也沒分數 → 全空結果', () => {
  assert.deepEqual(buildScoreChanges({}, {}, SUBJECTS), { upserts: [], deletes: [], errors: [] });
});

test('buildScoreChanges：subjects 為空陣列 → 全空結果', () => {
  assert.deepEqual(buildScoreChanges({ chinese: 80 }, { chinese: '90' }, []), { upserts: [], deletes: [], errors: [] });
});

test('buildScoreChanges：新增、修改、刪除、不變混合', () => {
  const existing = { chinese: 80, english: 70, math: 60 };
  const inputs = { chinese: '80', english: '75', math: '', science: '90' };
  const r = buildScoreChanges(existing, inputs, SUBJECTS);
  assert.deepEqual(r.upserts, [{ subject: 'english', score: 75 }, { subject: 'science', score: 90 }]);
  assert.deepEqual(r.deletes, ['math']);
  assert.deepEqual(r.errors, []);
});

test('buildScoreChanges：值相同不算變更（"85" vs 85、"85.0"、"  85  "、資料庫存字串 "85.0"）', () => {
  for (const [before, input] of [[85, '85'], [85, '85.0'], [85, '  85  '], ['85', '85'], ['85.0', '85'], [85.5, '85.5'], [0, '0']]) {
    const r = buildScoreChanges({ math: before }, { math: input }, [{ code: 'math', display_name: '數學' }]);
    assert.deepEqual(r, { upserts: [], deletes: [], errors: [] }, `${JSON.stringify(before)} vs ${JSON.stringify(input)}`);
  }
});

test('buildScoreChanges：原本分數 0 改成空白 → 刪除（0 不可被當成沒分數）', () => {
  const r = buildScoreChanges({ math: 0 }, { math: '' }, [{ code: 'math', display_name: '數學' }]);
  assert.deepEqual(r.deletes, ['math']);
});

test('buildScoreChanges：原本沒有 → 填 0 要 upsert', () => {
  const r = buildScoreChanges({}, { math: '0' }, [{ code: 'math', display_name: '數學' }]);
  assert.deepEqual(r.upserts, [{ subject: 'math', score: 0 }]);
});

test('buildScoreChanges：existing 值為 null / undefined 視為沒分數', () => {
  const subj = [{ code: 'math', display_name: '數學' }];
  assert.deepEqual(buildScoreChanges({ math: null }, { math: '' }, subj).deletes, []);
  assert.deepEqual(buildScoreChanges({ math: undefined }, { math: '50' }, subj).upserts, [{ subject: 'math', score: 50 }]);
});

test('buildScoreChanges：某科錯誤列入 errors，其他科照常判斷', () => {
  const existing = { chinese: 80, english: 70, math: 60 };
  const inputs = { chinese: '101', english: '0.25', math: '', science: '95' };
  const r = buildScoreChanges(existing, inputs, SUBJECTS);
  assert.deepEqual(r.errors.map((e) => e.code), ['chinese', 'english']);
  assert.ok(r.errors[0].message.includes('國文'));
  assert.ok(r.errors[1].message.includes('英文'));
  assert.deepEqual(r.deletes, ['math']);
  assert.deepEqual(r.upserts, [{ subject: 'science', score: 95 }]);
});

test('buildScoreChanges：錯誤的科目不會被刪除（就算原本有分數）', () => {
  const r = buildScoreChanges({ math: 60 }, { math: 'abc' }, [{ code: 'math', display_name: '數學' }]);
  assert.deepEqual(r.deletes, []);
  assert.deepEqual(r.upserts, []);
  assert.equal(r.errors.length, 1);
});

test('buildScoreChanges：inputs 有 subjects 以外的鍵 → 忽略', () => {
  const r = buildScoreChanges({}, { hacker: '100', '__proto__': '50' }, SUBJECTS);
  assert.deepEqual(r, { upserts: [], deletes: [], errors: [] });
});

test('buildScoreChanges：大量科目（10,000 科）不炸且結果正確', () => {
  const subjects = Array.from({ length: 10_000 }, (_, i) => ({ code: `s${i}`, display_name: `科${i}` }));
  const inputs = Object.fromEntries(subjects.map((s, i) => [s.code, String(i % 101)]));
  const r = buildScoreChanges({}, inputs, subjects);
  assert.equal(r.upserts.length, 10_000);
  assert.equal(r.errors.length, 0);
});

test('buildScoreChanges：XSS 的 display_name 只原樣出現在錯誤訊息（純字串，不做處理）', () => {
  const r = buildScoreChanges({}, { x: 'bad' }, [{ code: 'x', display_name: '<img src=x onerror=alert(1)>' }]);
  assert.equal(r.errors.length, 1);
  assert.equal(typeof r.errors[0].message, 'string');
});

test('buildScoreChanges：existing 或 inputs 為 null/undefined 時不丟例外', () => {
  const subj = [{ code: 'chi', display_name: '國文' }];
  assert.deepEqual(buildScoreChanges(null, { chi: '80' }, subj), { upserts: [{ subject: 'chi', score: 80 }], deletes: [], errors: [] });
  assert.deepEqual(buildScoreChanges({ chi: 80 }, undefined, subj), { upserts: [], deletes: ['chi'], errors: [] });
});

// ---------- validateRanking ----------

test('validateRanking：合法組合', () => {
  assert.deepEqual(validateRanking('1', '1'), { ok: true, rank: 1, total: 1 });
  assert.deepEqual(validateRanking(' 5 ', ' 300 '), { ok: true, rank: 5, total: 300 });
  assert.deepEqual(validateRanking(300, 300), { ok: true, rank: 300, total: 300 });
});

test('validateRanking：名次 > 總人數拒絕', () => {
  assert.equal(validateRanking('301', '300').ok, false);
  assert.equal(validateRanking('2', '1').ok, false);
});

test('validateRanking：0、負數、小數、空白、非數字拒絕', () => {
  const bad = [['0', '10'], ['-1', '10'], ['1.5', '10'], ['', '10'], ['   ', '10'], ['abc', '10'], [null, '10'], [undefined, '10'],
    ['1', '0'], ['1', '-5'], ['1', '2.5'], ['1', ''], ['1', null], ['NaN', '10'], ['Infinity', 'Infinity'], ['1', 'Infinity'],
    ['１', '１０'], ['<script>', '10'], ['javascript:1', '10']];
  for (const [r, t] of bad) {
    const res = validateRanking(r, t);
    assert.equal(res.ok, false, `${JSON.stringify(r)}/${JSON.stringify(t)}`);
    assert.equal(typeof res.error, 'string');
  }
});

test('validateRanking：只接受十進位整數字串（1e2、1.0、0x10 都拒絕）', () => {
  for (const [r, t] of [['1e2', '1e2'], ['1.0', '10'], ['0x10', '0x20'], ['0b1', '10']]) {
    assert.equal(validateRanking(r, t).ok, false, `${r}/${t}`);
  }
});

test('validateRanking：極大數字不炸', () => {
  assert.doesNotThrow(() => validateRanking('9'.repeat(400), '9'.repeat(400)));
  assert.equal(validateRanking('9'.repeat(400), '9'.repeat(400)).ok, false); // Infinity 非整數
});


// ---------- validateEmail ----------

test('validateEmail：轉小寫並 trim', () => {
  assert.deepEqual(validateEmail('  Parent@Example.COM  '), { ok: true, value: 'parent@example.com' });
});

test('validateEmail：常見合法格式', () => {
  for (const e of ['a@b.c', 'first.last+tag@sub.example.co.uk', 'x_y-z@domain.tw']) assert.equal(validateEmail(e).ok, true, e);
});

test('validateEmail：空值、只有空白、缺 @ 或缺網域點拒絕', () => {
  for (const e of ['', '   ', null, undefined, 'abc', 'a@b', '@b.c', 'a@', 'a@.c', 'a@b.', 'a@@b.c', 'a@b@c.d']) {
    assert.equal(validateEmail(e).ok, false, JSON.stringify(e));
  }
});

test('validateEmail：中間含空白（半形、tab、換行、全形空白、NBSP）拒絕', () => {
  for (const e of ['a b@c.d', 'a@b c.d', 'a\t@b.c', 'a@b.c\nx', 'a　b@c.d', 'a b@c.d']) {
    assert.equal(validateEmail(e).ok, false, JSON.stringify(e));
  }
});

test('validateEmail：含 < > " \' 拒絕（XSS）', () => {
  for (const e of ['<script>@a.b', 'a@b.c<script>', 'a"b@c.d', "a'b@c.d", 'a>b@c.d', '"><img src=x onerror=alert(1)>@a.b']) {
    assert.equal(validateEmail(e).ok, false, e);
  }
});

test('validateEmail：長度 254 接受、255 拒絕', () => {
  const domain = '@example.com'; // 12
  const ok = 'a'.repeat(254 - domain.length) + domain;
  const bad = 'a'.repeat(255 - domain.length) + domain;
  assert.equal(ok.length, 254);
  assert.equal(validateEmail(ok).ok, true);
  assert.equal(validateEmail(bad).ok, false);
});

test('validateEmail：長度以 trim 後計算', () => {
  const domain = '@example.com';
  const e = '   ' + 'a'.repeat(254 - domain.length) + domain + '   ';
  assert.equal(validateEmail(e).ok, true);
});

test('validateEmail：超大輸入（100 萬字）不炸、不卡住', () => {
  const t0 = Date.now();
  assert.equal(validateEmail('a'.repeat(1_000_000) + '@b.c').ok, false);
  assert.equal(validateEmail('a@' + 'b.'.repeat(500_000)).ok, false);
  assert.ok(Date.now() - t0 < 2000);
});

test('validateEmail：Unicode / 全形網域現行接受（規格未禁止，鎖住行為）', () => {
  assert.equal(validateEmail('家長@例子.台灣').ok, true);
  assert.equal(validateEmail('ＡＢＣ@ｅｘ.ｃｏｍ').value, 'ａｂｃ@ｅｘ.ｃｏｍ');
});

test('validateEmail：javascript: 前綴現行接受（不含禁止字元；呼叫端須以純文字顯示）', () => {
  assert.equal(validateEmail('javascript:alert(1)@x.com').ok, true);
});


// ---------- OAuth 導回錯誤（2026-11-02） ----------
const { parseAuthRedirectError, authErrorMessage } = require('../js/entryLogic.js');

test('parseAuthRedirectError：query 與 hash 都讀得到，沒有錯誤回 null', () => {
  const q = '?error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed';
  assert.deepEqual(parseAuthRedirectError(q, ''), { error: 'access_denied', code: 'signup_disabled' });
  assert.deepEqual(parseAuthRedirectError('', q.replace('?', '#')), { error: 'access_denied', code: 'signup_disabled' });
  assert.equal(parseAuthRedirectError('', ''), null);
  assert.equal(parseAuthRedirectError('?code=abc', '#/scores'), null);
  assert.equal(parseAuthRedirectError(undefined, undefined), null);
});

test('authErrorMessage：註冊關閉、取消授權、其他錯誤各有固定中文訊息，沒有錯誤回空字串', () => {
  assert.match(authErrorMessage({ error: 'access_denied', code: 'signup_disabled' }), /沒有使用權限/);
  assert.match(authErrorMessage({ error: 'access_denied', code: '' }), /沒有完成/);
  assert.match(authErrorMessage({ error: 'server_error', code: 'x' }), /沒有成功/);
  assert.equal(authErrorMessage(null), '');
});

test('authErrorMessage：不會把網址裡的文字顯示在畫面上', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const info = parseAuthRedirectError(`?error=${encodeURIComponent(evil)}&error_description=${encodeURIComponent(evil)}`, '');
  assert.ok(!authErrorMessage(info).includes('img'));
});

// ---------- 目標分數、考後備註（2026-12-23） ----------
const { buildGoals, validateNote } = require('../js/entryLogic.js');
const GOAL_FIELDS = [{ code: 'average', display_name: '平均' }, { code: 'math', display_name: '數學' }];

test('buildGoals：空白不設目標、0 是有效目標、錯誤帶欄位名稱', () => {
  assert.deepEqual(buildGoals({ average: ' 85.5 ', math: '' }, GOAL_FIELDS), { goals: { average: 85.5 }, errors: [] });
  assert.deepEqual(buildGoals({ average: '0' }, GOAL_FIELDS).goals, { average: 0 });
  assert.deepEqual(buildGoals({}, GOAL_FIELDS), { goals: {}, errors: [] });
  const { errors } = buildGoals({ average: '101', math: 'x' }, GOAL_FIELDS);
  assert.deepEqual(errors.map((e) => e.code), ['average', 'math']);
  assert.match(errors[0].message, /^平均：/);
});

test('validateNote：去頭尾空白、換行統一、500 字上限、拒絕控制字元', () => {
  assert.deepEqual(validateNote('  a\r\nb\rc \n'), { ok: true, value: 'a\nb\nc' });
  assert.deepEqual(validateNote(null), { ok: true, value: '' });
  assert.equal(validateNote('字'.repeat(500)).ok, true);
  assert.equal(validateNote('字'.repeat(501)).ok, false);
  assert.equal(validateNote('a\u0000b').ok, false);
});
