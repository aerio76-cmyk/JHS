// entry.html 主要邏輯：登入狀態切換、段考成績（輸入／編輯）、校排名、學生資料、白名單（僅 super_admin）。
// 驗證與計算在 entryLogic.js；這裡只負責 DOM 與 Supabase。
// 安全：資料庫字串（學生名、科目名、email、錯誤訊息）一律用 textContent 輸出，不用 innerHTML。
// 權限真正的把關在 RLS 與 Storage 政策；前端隱藏按鈕只是介面。

const ADMIN_VIEWS = { scores: '段考成績', ranks: '校排名', notes: '考後備註', students: '學生資料', materials: '學習資料', backup: '資料備份', admins: '白名單' };
const STORAGE_LAST_BACKUP = 'jhs.lastBackupAt';
const FALLBACK_ACCENT = '#F28B6D';

const entry = {
  status: null, // { email, role }
  students: [],
  subjects: [],
  existingScores: {}, // 目前選到那次段考、已在資料庫的分數 { subjectCode: score }
  existingDate: null,
  loadedScoreExam: null, // 最後一次「成功載入」的段考；跟畫面選擇不一致時不准存
  loadedRankExam: null,
  existingRank: null, // 目前選到那次段考、已在資料庫的排名 { rank, total_students }
  loadedNoteExam: null,
  existingNote: '',
  loadToken: { score: 0, rank: 0, note: 0 }, // 只套用最新一次讀取的結果（避免慢回應蓋掉新選擇）
};

/* ================= 小工具 ================= */
const h = (tag, attrs = {}, ...children) => {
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

// 每個訊息區一組常駐 live region：錯誤用 alert、成功用 status。
// 先清空、下一個 frame 再寫入，同一句話連續出現也會被報讀。
function messageArea(container, id) {
  const err = h('p', { class: 'msg msg--error', role: 'alert', id: `${id}-error` });
  const ok = h('p', { class: 'msg msg--ok', role: 'status', id: `${id}-ok` });
  container.replaceChildren(err, ok);
  const say = (target, other, text) => {
    other.textContent = '';
    target.textContent = '';
    requestAnimationFrame(() => { target.textContent = text; });
  };
  return {
    errorId: err.id,
    error(text) { say(err, ok, text); },
    ok(text) { say(ok, err, text); },
    clear() { err.textContent = ''; ok.textContent = ''; },
  };
}

// 被 RLS 擋下的 UPDATE／DELETE 不會報錯，只會影響 0 筆；用這個錯誤代表「實際沒寫進去」
const NO_ROWS = { code: 'NO_ROWS', message: 'no rows affected' };

// 資料庫還沒執行目標分數與考後備註的 patch（欄位或表不存在）
const isMissingSchema = (error) => ['42703', '42P01', 'PGRST204', 'PGRST205'].includes(error?.code);
const NEEDS_PATCH = '資料庫還沒啟用這項功能，請先在 Supabase SQL Editor 執行 2026-12-23_goals_notes.sql。';

// Supabase 錯誤轉成給家長看的句子；權限不足時講清楚原因
function describeError(error, action) {
  const raw = `${error?.message ?? ''} ${error?.code ?? ''}`;
  if (/row-level security|permission denied|42501|Unauthorized|403|NO_ROWS|PGRST116/i.test(raw)) {
    return `${action}失敗：這個帳號沒有寫入權限，請確認已加入白名單。`;
  }
  if (/JWT|session/i.test(raw)) return `${action}失敗：登入已過期，請重新整理頁面再登入一次。`;
  return `${action}失敗：${error?.message || '未知錯誤'}`;
}

function setBusy(button, busy, busyText) {
  if (busy) {
    button.dataset.label = button.textContent;
    button.textContent = busyText;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.label ?? button.textContent;
    button.disabled = false;
  }
}

function markInvalid(input, msgArea, text) {
  input.setAttribute('aria-invalid', 'true');
  msgArea.error(text);
  input.focus();
}

const sameExam = (a, b) => !!a && !!b && a.student_id === b.student_id && a.grade === b.grade && a.semester === b.semester && a.exam_type === b.exam_type;

/* ================= 段考選擇器（成績、排名共用） ================= */
function buildExamPicker(container, prefix, onChange) {
  const field = (id, label, options) => {
    const select = h('select', { class: 'input', id });
    for (const [value, text] of options) select.append(h('option', { value: String(value), text }));
    select.addEventListener('change', onChange);
    return h('div', { class: 'field' }, h('label', { for: id, text: label }), select);
  };
  container.replaceChildren(
    field(`${prefix}Student`, '學生', entry.students.map((s) => [s.id, s.name])),
    field(`${prefix}Grade`, '年級', [[1, '國一'], [2, '國二'], [3, '國三']]),
    field(`${prefix}Semester`, '學期', [[1, '上學期'], [2, '下學期']]),
    field(`${prefix}ExamType`, '段考', [[1, '第一次'], [2, '第二次'], [3, '第三次']]),
  );
}

function pickedExam(prefix) {
  const v = (id) => document.getElementById(`${prefix}${id}`).value;
  return { student_id: v('Student'), grade: Number(v('Grade')), semester: Number(v('Semester')), exam_type: Number(v('ExamType')) };
}

const examMatch = (q, ex) => q.eq('student_id', ex.student_id).eq('grade', ex.grade).eq('semester', ex.semester).eq('exam_type', ex.exam_type);
const examLabel = (ex) => `${entry.students.find((s) => s.id === ex.student_id)?.name ?? ''} ${slotLongLabel(ex)}`;

/* ================= 段考成績 ================= */
function buildSubjectInputs(msg) {
  const wrap = document.getElementById('subjectInputs');
  wrap.replaceChildren();
  for (const s of entry.subjects) {
    const id = `score-${s.code}`;
    wrap.append(h('div', { class: 'field' },
      h('label', { for: id, text: s.display_name }),
      h('input', { class: 'input', type: 'number', inputmode: 'decimal', min: '0', max: '100', step: '0.5', id, 'data-subject': s.code, 'aria-describedby': msg.errorId })));
  }
}

// 選好學生與段考後，把資料庫裡的分數帶進表單，才能「編輯」。
// 讀取期間與讀取失敗時，欄位一律清空並鎖住，避免把上一次的分數存進這一次。
async function loadExistingScores(msg) {
  siteNav.markClean(); // 換一次段考會重新帶入既有分數，之前的輸入不算未儲存
  const ex = pickedExam('score');
  const token = ++entry.loadToken.score;
  const fields = document.getElementById('scoreFields');
  const status = document.getElementById('scoreStatus');
  entry.loadedScoreExam = null;
  fields.disabled = true;
  for (const input of document.querySelectorAll('#subjectInputs input')) {
    input.value = '';
    input.removeAttribute('aria-invalid');
  }
  document.getElementById('scoreExamDate').value = '';
  status.textContent = '讀取這次的紀錄中…';
  msg?.clear();

  const { data, error } = await examMatch(sbClient.from('exam_scores').select('subject, score, exam_date'), ex);
  if (token !== entry.loadToken.score) return; // 已經換成別次段考
  if (error) {
    console.error(error);
    status.textContent = `${describeError(error, '讀取')} 請重新選一次段考，或重新整理頁面。`;
    return; // 保持鎖住
  }
  entry.existingScores = Object.fromEntries(data.map((r) => [r.subject, Number(r.score)]));
  entry.existingDate = data.find((r) => r.exam_date)?.exam_date ?? null;
  for (const input of document.querySelectorAll('#subjectInputs input')) {
    const v = entry.existingScores[input.dataset.subject];
    input.value = v == null ? '' : String(v);
  }
  document.getElementById('scoreExamDate').value = entry.existingDate ?? '';
  status.textContent = data.length
    ? `${examLabel(ex)}：已有 ${data.length} 科紀錄，修改後按「儲存成績」。`
    : `${examLabel(ex)}：還沒有紀錄。`;
  entry.loadedScoreExam = ex;
  fields.disabled = false;
}

async function handleScoreSubmit(e, msg) {
  e.preventDefault();
  const form = e.target;
  const button = form.querySelector('[type="submit"]');
  const ex = pickedExam('score');
  if (!sameExam(entry.loadedScoreExam, ex)) {
    msg.error('這次段考的紀錄還沒讀取完成，請稍候再儲存。');
    return;
  }

  const inputs = {};
  let badInput = null;
  for (const input of document.querySelectorAll('#subjectInputs input')) {
    input.removeAttribute('aria-invalid');
    // type=number 打到無法解析的內容時 value 會是空字串；不能當成「清空」，否則會誤刪
    if (input.validity.badInput) badInput ??= input;
    inputs[input.dataset.subject] = input.value;
  }
  if (badInput) {
    markInvalid(badInput, msg, `${entry.subjects.find((s) => s.code === badInput.dataset.subject)?.display_name ?? ''}：這格不是有效的數字，請重新輸入。`);
    return;
  }
  const { upserts, deletes, errors } = buildScoreChanges(entry.existingScores, inputs, entry.subjects);
  if (errors.length) {
    for (const err of errors) document.getElementById(`score-${err.code}`).setAttribute('aria-invalid', 'true');
    msg.error(errors.map((x) => x.message).join(' '));
    document.getElementById(`score-${errors[0].code}`).focus();
    return;
  }
  const examDate = document.getElementById('scoreExamDate').value || null;
  const hasExisting = Object.keys(entry.existingScores).length > 0;
  const dateChanged = hasExisting && examDate !== entry.existingDate;
  if (!upserts.length && !deletes.length) {
    if (!hasExisting) return msg.error('請至少輸入一科分數。');
    if (!dateChanged) { siteNav.markClean(); return msg.ok('沒有任何變更。'); }
  }
  if (deletes.length) {
    const names = deletes.map((code) => entry.subjects.find((s) => s.code === code)?.display_name ?? code).join('、');
    if (!confirm(`要刪除 ${examLabel(ex)} 的 ${names} 分數嗎？（欄位清空＝刪除，刪除後無法復原）`)) return;
  }

  form.inert = true; // 儲存期間不能改段考或分數
  setBusy(button, true, '儲存中…');
  try {
    if (upserts.length) {
      const now = new Date().toISOString();
      const rows = upserts.map((u) => ({ ...ex, ...u, exam_date: examDate, updated_at: now }));
      const { error } = await sbClient.from('exam_scores').upsert(rows, { onConflict: 'student_id,grade,semester,exam_type,subject' });
      if (error) throw error;
    }
    if (deletes.length) {
      const { data, error } = await examMatch(sbClient.from('exam_scores').delete(), ex).in('subject', deletes).select('subject');
      if (error) throw error;
      if (data.length !== deletes.length) throw NO_ROWS;
    }
    // 考試日期是整次段考共用：有改就套到這次所有科目
    if (dateChanged) {
      const { data, error } = await examMatch(sbClient.from('exam_scores').update({ exam_date: examDate }), ex).select('subject');
      if (error) throw error;
      if (!data.length) throw NO_ROWS;
    }
    const parts = [];
    if (upserts.length) parts.push(`儲存 ${upserts.length} 科`);
    if (deletes.length) parts.push(`刪除 ${deletes.length} 科`);
    if (!parts.length) parts.push('更新考試日期');
    await loadExistingScores();
    siteNav.markClean();
    msg.ok(`已${parts.join('、')}：${examLabel(ex)}。`);
  } catch (error) {
    console.error(error);
    // 三個請求不是原子操作：失敗時重新讀取，讓畫面跟資料庫一致
    await loadExistingScores();
    msg.error(`${describeError(error, '儲存')} 部分變更可能已寫入，畫面已重新讀取資料庫目前的內容。`);
  } finally {
    form.inert = false;
    setBusy(button, false);
  }
}

/* ================= 校排名 ================= */
async function loadExistingRank(msg) {
  siteNav.markClean();
  const ex = pickedExam('rank');
  const token = ++entry.loadToken.rank;
  const fields = document.getElementById('rankFields');
  const status = document.getElementById('rankStatus');
  entry.loadedRankExam = null;
  entry.existingRank = null;
  document.getElementById('rankDeleteBtn').hidden = true;
  fields.disabled = true;
  document.getElementById('rankValue').value = '';
  document.getElementById('rankTotal').value = '';
  status.textContent = '讀取這次的排名中…';
  msg?.clear();

  const { data, error } = await examMatch(sbClient.from('exam_rankings').select('rank, total_students'), ex).maybeSingle();
  if (token !== entry.loadToken.rank) return;
  if (error) {
    console.error(error);
    status.textContent = `${describeError(error, '讀取')} 請重新選一次段考，或重新整理頁面。`;
    return;
  }
  document.getElementById('rankValue').value = data ? String(data.rank) : '';
  document.getElementById('rankTotal').value = data ? String(data.total_students) : '';
  status.textContent = data ? `${examLabel(ex)}：目前是第 ${data.rank} 名／共 ${data.total_students} 人。` : `${examLabel(ex)}：還沒有排名紀錄。`;
  entry.loadedRankExam = ex;
  entry.existingRank = data;
  document.getElementById('rankDeleteBtn').hidden = !data;
  fields.disabled = false;
}

async function handleRankSubmit(e, msg) {
  e.preventDefault();
  const form = e.target;
  const button = form.querySelector('[type="submit"]');
  const ex = pickedExam('rank');
  if (!sameExam(entry.loadedRankExam, ex)) {
    msg.error('這次段考的排名還沒讀取完成，請稍候再儲存。');
    return;
  }
  const rankInput = document.getElementById('rankValue');
  const totalInput = document.getElementById('rankTotal');
  rankInput.removeAttribute('aria-invalid');
  totalInput.removeAttribute('aria-invalid');
  const check = validateRanking(rankInput.validity.badInput ? 'x' : rankInput.value, totalInput.validity.badInput ? 'x' : totalInput.value);
  if (!check.ok) {
    markInvalid(/總人數/.test(check.error) ? totalInput : rankInput, msg, check.error);
    return;
  }
  form.inert = true;
  setBusy(button, true, '儲存中…');
  try {
    const { error } = await sbClient.from('exam_rankings').upsert(
      { ...ex, rank: check.rank, total_students: check.total, updated_at: new Date().toISOString() },
      { onConflict: 'student_id,grade,semester,exam_type' });
    if (error) throw error;
    await loadExistingRank();
    siteNav.markClean();
    msg.ok(`已儲存：${examLabel(ex)} 第 ${check.rank} 名／共 ${check.total} 人。`);
  } catch (error) {
    console.error(error);
    msg.error(describeError(error, '儲存'));
  } finally {
    form.inert = false;
    setBusy(button, false);
  }
}

// 刪除的對象與確認文字都以「已載入的排名」為準，不看輸入框裡還沒儲存的數字
async function handleRankDelete(msg) {
  const form = document.getElementById('rankForm');
  const button = document.getElementById('rankDeleteBtn');
  const ex = entry.loadedRankExam;
  const before = entry.existingRank;
  if (!before || !sameExam(ex, pickedExam('rank'))) return msg.error('這次段考的排名還沒讀取完成，請稍候再刪除。');
  const what = `${examLabel(ex)}的第 ${before.rank} 名／共 ${before.total_students} 人`;
  if (!confirm(`要刪除 ${what} 嗎？（刪除後無法復原）`)) return;

  form.inert = true;
  setBusy(button, true, '刪除中…');
  try {
    // 連同名次一起比對：別的裝置改過數字時不會刪到沒確認過的內容
    const { data, error } = await examMatch(sbClient.from('exam_rankings').delete(), ex)
      .eq('rank', before.rank).eq('total_students', before.total_students).select('rank');
    if (error) throw error;
    await loadExistingRank();
    if (data.length) {
      msg.ok(`已刪除：${what}。如果按錯了，可以照這個數字重新輸入。`);
    } else if (!entry.loadedRankExam) {
      msg.error('沒有刪除成功，也無法確認目前的排名，請重新整理頁面。');
    } else if (!entry.existingRank) {
      msg.ok(`${examLabel(ex)}已經沒有排名，可能已在其他裝置刪除。`);
    } else if (entry.existingRank.rank !== before.rank || entry.existingRank.total_students !== before.total_students) {
      msg.error('這次排名剛剛在其他裝置改過，所以沒有刪除。畫面已更新，請確認後再試一次。');
    } else {
      msg.error(describeError(NO_ROWS, '刪除'));
    }
    if (button.hidden) document.getElementById('ranksTitle').focus({ preventScroll: true }); // 按鈕消失後，焦點不要遺失
  } catch (error) {
    // 失敗時保留畫面上的內容
    console.error(error);
    msg.error(describeError(error, '刪除'));
  } finally {
    form.inert = false;
    setBusy(button, false);
  }
}

/* ================= 考後備註 ================= */
async function loadExistingNote(msg) {
  siteNav.markClean();
  const ex = pickedExam('note');
  const token = ++entry.loadToken.note;
  const fields = document.getElementById('noteFields');
  const status = document.getElementById('noteStatus');
  const input = document.getElementById('noteContent');
  entry.loadedNoteExam = null;
  fields.disabled = true;
  input.value = '';
  input.removeAttribute('aria-invalid');
  status.textContent = '讀取這次的備註中…';
  msg?.clear();

  const { data, error } = await examMatch(sbClient.from('exam_notes').select('content'), ex).maybeSingle();
  if (token !== entry.loadToken.note) return;
  if (error) {
    if (!isMissingSchema(error)) console.error(error);
    status.textContent = isMissingSchema(error) ? NEEDS_PATCH : `${describeError(error, '讀取')} 請重新選一次段考，或重新整理頁面。`;
    return;
  }
  entry.existingNote = data?.content ?? '';
  input.value = entry.existingNote;
  status.textContent = data ? `${examLabel(ex)}：已有備註，修改後按「儲存備註」。` : `${examLabel(ex)}：還沒有備註。`;
  entry.loadedNoteExam = ex;
  fields.disabled = false;
}

async function handleNoteSubmit(e, msg) {
  e.preventDefault();
  const form = e.target;
  const button = form.querySelector('[type="submit"]');
  const input = document.getElementById('noteContent');
  const ex = pickedExam('note');
  if (!sameExam(entry.loadedNoteExam, ex)) return msg.error('這次段考的備註還沒讀取完成，請稍候再儲存。');
  input.removeAttribute('aria-invalid');
  const check = validateNote(input.value);
  if (!check.ok) return markInvalid(input, msg, check.error);
  if (check.value === entry.existingNote) {
    siteNav.markClean();
    return check.value ? msg.ok('沒有任何變更。') : msg.error('請先寫下備註再儲存。');
  }
  if (!check.value && !confirm(`要刪除 ${examLabel(ex)} 的備註嗎？（刪除後無法復原）`)) return;

  form.inert = true;
  setBusy(button, true, '儲存中…');
  try {
    if (check.value) {
      const { error } = await sbClient.from('exam_notes').upsert(
        { ...ex, content: check.value, updated_at: new Date().toISOString() }, { onConflict: 'student_id,grade,semester,exam_type' });
      if (error) throw error;
    } else {
      const { data, error } = await examMatch(sbClient.from('exam_notes').delete(), ex).select('id');
      if (error) throw error;
      if (!data.length) throw NO_ROWS;
    }
    await loadExistingNote();
    msg.ok(`${check.value ? '已儲存' : '已刪除'}：${examLabel(ex)} 的備註。`);
  } catch (error) {
    // 失敗時保留輸入的文字，不重新讀取，避免打好的內容不見
    console.error(error);
    msg.error(describeError(error, '儲存'));
  } finally {
    form.inert = false;
    setBusy(button, false);
  }
}

/* ================= 學生資料 ================= */
// 插畫手帳風改版後前台不再顯示頭像，這裡只編輯英文名與主題色。
// 資料庫的 avatar_preset / avatar_url 欄位與 Storage 的 avatars bucket 保留不動（不刪任何既有資料）。

// 改名後同步更新段考選擇器裡的學生名稱
function renameStudentOptions(student) {
  for (const id of ['scoreStudent', 'rankStudent', 'noteStudent']) {
    const opt = document.querySelector(`#${id} option[value="${CSS.escape(student.id)}"]`);
    if (opt) opt.textContent = student.name;
  }
}

function studentCard(student) {
  // colorTouched：只有家長真的點了色票才寫回主題色（避免把資料庫裡的色票外顏色洗成 null）
  const st = {
    color: isAllowedThemeColor(student.theme_color) ? student.theme_color.toUpperCase() : null,
    colorTouched: false,
  };
  const card = h('section', { class: 'card student-card', 'aria-labelledby': `t-${student.id}` });
  const title = h('h2', { id: `t-${student.id}`, text: student.name });
  card.append(h('div', { class: 'student-card__head' }, title));
  const refresh = () => card.style.setProperty('--card-accent', safeThemeColor(st.color ?? student.theme_color, FALLBACK_ACCENT));

  // 英文名
  const nameMsgBox = h('div', {});
  const nameMsg = messageArea(nameMsgBox, `n-msg-${student.id}`);
  const nameInput = h('input', { class: 'input', id: `n-${student.id}`, maxlength: '20', autocomplete: 'off', 'aria-describedby': `nh-${student.id} ${nameMsg.errorId}` });
  nameInput.value = student.name;
  nameInput.addEventListener('input', () => {
    nameInput.removeAttribute('aria-invalid');
    nameMsg.clear();
  });
  card.append(h('div', { class: 'field' },
    h('label', { for: `n-${student.id}`, text: '英文名' }), nameInput,
    h('p', { class: 'hint', id: `nh-${student.id}`, text: '前台顯示用，可用英文字母、空白與 . \' -' }), nameMsgBox));

  // 主題色（只有色票，不開放任意色）
  const swatches = h('div', { class: 'swatches' });
  for (const c of THEME_SWATCHES) {
    const input = h('input', { type: 'radio', name: `c-${student.id}`, value: c.hex, 'aria-label': c.name });
    input.checked = st.color === c.hex;
    input.addEventListener('change', () => { st.color = c.hex; st.colorTouched = true; refresh(); });
    const dot = h('span');
    dot.style.setProperty('--sw', c.hex);
    swatches.append(h('label', { class: 'swatch', title: c.name }, input, dot));
  }
  card.append(h('fieldset', { class: 'field' }, h('legend', { text: '主題色' }), swatches,
    h('p', { class: 'hint', text: '用在前台書房的名牌與圖表顏色。' })));

  // 目標分數：前台圖表畫成虛線；空白＝不設目標。欄位還沒建立時只顯示說明
  const goalFields = [{ code: 'average', display_name: '平均' }, ...entry.subjects];
  const goalInputs = {};
  let goalsTouched = false;
  const goalMsgBox = h('div', {});
  const goalMsg = messageArea(goalMsgBox, `g-msg-${student.id}`);
  const goalRow = h('div', { class: 'form-row goal-inputs' });
  if ('goals' in student) {
    const current = cleanGoals(student.goals, entry.subjects);
    for (const f of goalFields) {
      const id = `g-${student.id}-${f.code}`;
      const input = h('input', { class: 'input', type: 'number', inputmode: 'decimal', min: '0', max: '100', step: '0.5', id, 'aria-describedby': goalMsg.errorId });
      input.value = current[f.code] == null ? '' : String(current[f.code]);
      input.addEventListener('input', () => { goalsTouched = true; input.removeAttribute('aria-invalid'); goalMsg.clear(); });
      goalInputs[f.code] = input;
      goalRow.append(h('div', { class: 'field' }, h('label', { for: id, text: f.display_name }), input));
    }
    card.append(h('fieldset', { class: 'field' }, h('legend', { text: '目標分數（選填）' }), goalRow,
      h('p', { class: 'hint', text: '會在成長圖表畫一條虛線，跟成績一樣公開顯示；空白就不畫。' }), goalMsgBox));
  } else {
    card.append(h('div', { class: 'field' }, h('p', { class: 'hint', text: `目標分數：${NEEDS_PATCH}` })));
  }

  // 儲存（只送英文名、主題色與目標分數，不碰頭像欄位）
  const saveBtn = h('button', { type: 'button', class: 'btn btn--primary', text: `儲存 ${student.name} 的設定` });
  const saveMsgBox = h('div', {});
  const saveMsg = messageArea(saveMsgBox, `save-msg-${student.id}`);
  saveBtn.addEventListener('click', async () => {
    const name = validateStudentName(nameInput.value);
    if (!name.ok) return markInvalid(nameInput, nameMsg, name.error);
    if (st.colorTouched && !isAllowedThemeColor(st.color)) return saveMsg.error('請從色票選一個主題色。');
    // badInput：瀏覽器收到無法解析的文字時 value 是空字串，不能當成「不設目標」
    const { goals, errors } = buildGoals(Object.fromEntries(Object.entries(goalInputs).map(([k, i]) => [k, i.validity.badInput ? 'x' : i.value])), goalFields);
    if (goalsTouched && errors.length) {
      for (const err of errors) goalInputs[err.code].setAttribute('aria-invalid', 'true');
      goalMsg.error(errors.map((x) => x.message).join(' '));
      goalInputs[errors[0].code].focus();
      return;
    }

    card.inert = true;
    setBusy(saveBtn, true, '儲存中…');
    try {
      const update = { name: name.value };
      if (st.colorTouched) update.theme_color = st.color;
      if (goalsTouched) update.goals = goals;
      const { data: saved, error } = await sbClient.from('students').update(update).eq('id', student.id).select().single();
      if (error) throw error;
      Object.assign(student, saved);
      st.colorTouched = false;
      goalsTouched = false;
      title.textContent = student.name;
      saveBtn.dataset.label = `儲存 ${student.name} 的設定`;
      renameStudentOptions(student);
      refresh();
      siteNav.markClean();
      saveMsg.ok(`已儲存 ${student.name} 的設定，前台重新整理就會看到。`);
    } catch (error) {
      console.error(error);
      saveMsg.error(describeError(error, '儲存'));
    } finally {
      card.inert = false;
      setBusy(saveBtn, false);
    }
  });
  card.append(h('div', { class: 'actions' }, saveBtn), saveMsgBox);

  refresh();
  return card;
}

function renderStudents() {
  const wrap = document.getElementById('studentCards');
  wrap.replaceChildren(...entry.students.map(studentCard));
}

/* ================= 資料備份 ================= */
// 「上次在這台裝置下載備份」只是提示：存在 localStorage，讀寫失敗（無痕、被封鎖）就不顯示
function showLastBackup() {
  let text = '';
  try {
    const t = Number(localStorage.getItem(STORAGE_LAST_BACKUP));
    if (t > 0) text = `上次在這台裝置下載完整備份：${new Date(t).toLocaleString('zh-TW', { hour12: false })}`;
  } catch {
    /* 讀不到就不顯示 */
  }
  document.getElementById('lastBackup').textContent = text;
}

function rememberBackup(time) {
  try {
    localStorage.setItem(STORAGE_LAST_BACKUP, String(time));
  } catch {
    /* 存不了只是少了提示 */
  }
  showLastBackup();
}

// 以 Blob 產生檔案並觸發下載；稍後釋放 object URL
function downloadText(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000); // 給較慢的瀏覽器足夠時間開始下載
}

// 每張表一律分頁讀完（不依賴單次 1000 列上限）。students 用 *：目標分數欄位還沒建立時也讀得到，
// buildBackup 只會挑白名單欄位寫進檔案；考後備註的表還沒建立時整個略過
async function readBackupTables() {
  const readTable = (table) => fetchAllRows((from, to) => {
    let q = sbClient.from(table).select(table === 'students' ? '*' : BACKUP_ALL_COLUMNS[table].join(', '));
    for (const col of BACKUP_ORDER[table]) q = q.order(col);
    return q.range(from, to);
  });
  const notesOrSkip = readTable('exam_notes').catch((error) => { if (isMissingSchema(error)) return undefined; throw error; });
  const [students, exam_scores, exam_rankings, exam_notes] = await Promise.all([readTable('students'), readTable('exam_scores'), readTable('exam_rankings'), notesOrSkip]);
  return { students, exam_scores, exam_rankings, exam_notes };
}

async function handleExport(kind, msg) {
  const buttons = document.querySelectorAll('#backupButtons button');
  buttons.forEach((b) => (b.disabled = true)); // 匯出期間鎖住，避免重複點擊
  try {
    const tables = await readBackupTables();
    const now = Date.now();
    let file;
    if (kind === 'json') {
      file = { text: JSON.stringify(buildBackup(tables, now), null, 2), name: backupFilename('backup', 'json', now), type: 'application/json' };
    } else if (kind === 'scores') {
      file = { text: scoresCsv(tables.exam_scores, tables.students, entry.subjects), name: backupFilename('scores', 'csv', now), type: 'text/csv;charset=utf-8' };
    } else {
      file = { text: rankingsCsv(tables.exam_rankings, tables.students), name: backupFilename('rankings', 'csv', now), type: 'text/csv;charset=utf-8' };
    }
    downloadText(file.text, file.name, file.type);
    if (kind === 'json') rememberBackup(now); // 只有完整備份能用來還原，CSV 不算
    msg.ok(`已下載 ${file.name}（學生 ${tables.students.length}、成績 ${tables.exam_scores.length}、排名 ${tables.exam_rankings.length}、備註 ${tables.exam_notes?.length ?? 0} 筆）。`);
  } catch (error) {
    console.error(error);
    msg.error(describeError(error, '下載備份'));
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

async function handleRestoreFile(file, msg) {
  if (!file) return;
  if (file.size > 20 * 1024 * 1024) return msg.error(`「${file.name}」太大了，不像是成長記錄本的備份檔。`);
  const button = document.getElementById('restorePickBtn');
  setBusy(button, true, '產生中…');
  try {
    const backup = parseBackup(await file.text());
    const sql = buildRestoreSql(backup);
    const name = backupFilename('restore', 'sql', Date.now());
    downloadText(sql, name, 'application/sql');
    const t = backup.tables;
    msg.ok(`已產生 ${name}（學生 ${t.students.length}、成績 ${t.exam_scores.length}、排名 ${t.exam_rankings.length}、備註 ${t.exam_notes?.length ?? 0} 筆）。請到 Supabase SQL Editor 執行。`);
  } catch (error) {
    // 我們自己丟出的 BackupError 是給家長看的中文；其他非預期錯誤只顯示通用訊息，細節留在 console
    if (error instanceof BackupError) msg.error(error.message);
    else {
      console.error(error);
      msg.error('這個檔案無法產生還原 SQL，請確認選的是成長記錄本下載的「完整備份（JSON）」。');
    }
  } finally {
    setBusy(button, false);
  }
}

/* ================= 白名單（super_admin） ================= */
async function renderAdminList(msg) {
  const list = document.getElementById('adminList');
  const { data, error } = await sbClient.from('admins').select('email, role').order('created_at');
  if (error) {
    list.replaceChildren(h('li', { class: 'hint', text: describeError(error, '讀取白名單') }));
    return;
  }
  list.replaceChildren();
  for (const a of data) {
    const isSuper = a.role === 'super_admin';
    const li = h('li', { class: 'admin-list__item' },
      h('span', { class: 'admin-list__email', text: a.email }),
      h('span', { class: 'tag', text: isSuper ? '主管理帳號' : '管理員' }));
    if (!isSuper) {
      const btn = h('button', { type: 'button', class: 'btn', text: '移除' });
      btn.setAttribute('aria-label', `移除 ${a.email}`);
      btn.addEventListener('click', async () => {
        if (!confirm(`確定要移除 ${a.email} 的編輯權限嗎？`)) return;
        setBusy(btn, true, '移除中…');
        try {
          const { data: removed, error: delError } = await sbClient.from('admins').delete().eq('email', a.email).select('email');
          if (delError) throw delError;
          if (!removed.length) throw NO_ROWS;
          msg.ok(`已移除 ${a.email}。`);
          await renderAdminList(msg);
        } catch (err) {
          console.error(err);
          msg.error(describeError(err, '移除'));
          setBusy(btn, false);
        }
      });
      li.append(btn);
    }
    list.append(li);
  }
}

async function handleAddAdmin(e, msg) {
  e.preventDefault();
  const input = document.getElementById('newAdminEmail');
  const button = e.target.querySelector('[type="submit"]');
  input.removeAttribute('aria-invalid');
  const check = validateEmail(input.value);
  if (!check.ok) return markInvalid(input, msg, check.error);
  setBusy(button, true, '加入中…');
  try {
    const { error } = await sbClient.from('admins').insert({ email: check.value, role: 'admin' });
    if (error) {
      msg.error(/duplicate|23505/i.test(`${error.message} ${error.code}`) ? '這個 Email 已經在白名單裡了。' : describeError(error, '新增'));
      return;
    }
    input.value = '';
    siteNav.markClean();
    msg.ok(`已加入 ${check.value}。`);
    await renderAdminList(msg);
  } finally {
    setBusy(button, false);
  }
}

/* ================= 路由與初始化 ================= */
function renderRoute() {
  const views = entry.status?.role === 'super_admin' ? ADMIN_VIEWS : { scores: 1, ranks: 1, notes: 1, students: 1, materials: 1, backup: 1 };
  const { name, arg } = parseRoute(location.hash, views);
  const current = name === 'home' ? 'scores' : name;
  document.querySelectorAll('#entryPanel .view').forEach((v) => (v.hidden = v.dataset.view !== current));
  document.querySelectorAll('.admin-nav a').forEach((a) => {
    if (a.dataset.route === current) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  document.title = `${ADMIN_VIEWS[current]}・家長管理`;
  if (current === 'materials') showMaterials(arg);
  return current;
}

function showPanel(name) {
  for (const id of ['loginGate', 'noAccessPanel', 'entryPanel']) document.getElementById(id).hidden = id !== name;
  // 登入後的管理畫面：頁首顯示回成長記錄本、學習資料庫（登入與無權限畫面本身已有返回鈕）
  document.getElementById('siteLinks').hidden = name !== 'entryPanel';
  // 登入前與無權限時沒有管理頁可回，品牌連到成長記錄本
  document.querySelector('a.brand').setAttribute('href', name === 'entryPanel' ? '#/scores' : 'index.html');
}

// 載入失敗時：顯示重新整理與回成長記錄本，不要只留一行文字
function showLoadError(loadMsg, text) {
  loadMsg.className = 'load-msg load-msg--error';
  loadMsg.textContent = text;
  document.getElementById('loadActions').hidden = false;
  document.querySelector('a.brand').setAttribute('href', 'index.html');
}

async function init() {
  const loadMsg = document.getElementById('loadMsg');
  const loginError = document.getElementById('loginError');
  const loginBtn = document.getElementById('googleLoginBtn');
  document.getElementById('reloadBtn').addEventListener('click', () => location.reload());
  loginBtn.addEventListener('click', async () => {
    loginError.textContent = '';
    setBusy(loginBtn, true, '前往 Google…');
    try {
      const { error } = await loginWithGoogle();
      if (error) throw error;
    } catch (error) {
      console.error(error);
      loginError.textContent = '無法開始 Google 登入，請確認網路後再試一次。';
      setBusy(loginBtn, false);
    }
  });

  // 從 Google 按返回時，瀏覽器可能直接還原快取頁面，按鈕要解鎖才不會卡住
  window.addEventListener('pageshow', (e) => { if (e.persisted) setBusy(loginBtn, false); });

  // 上一次登入失敗時 Supabase 會帶錯誤導回來：顯示說明，並清掉網址上的參數（重新整理不會再出現）
  const authError = parseAuthRedirectError(location.search, location.hash);
  document.getElementById('logoutBtn').addEventListener('click', logout);
  document.getElementById('logoutBtnNoAccess').addEventListener('click', logout);

  let status;
  try {
    status = await getCurrentAdminStatus();
  } catch (error) {
    console.error(error);
    showLoadError(loadMsg, '無法確認登入狀態，請稍後重新整理頁面。');
    return;
  }
  loadMsg.textContent = '';
  entry.status = status;

  if (authError) {
    history.replaceState(null, '', location.pathname);
    if (!status) loginError.textContent = authErrorMessage(authError);
  }
  if (!status) return showPanel('loginGate');
  document.getElementById('who').hidden = false;
  document.getElementById('loggedInEmail').textContent = status.email;
  if (status.role === 'none') return showPanel('noAccessPanel');

  const [studentsRes, subjectsRes] = await Promise.all([
    sbClient.from('students').select('*').order('enrolled_year'),
    sbClient.from('subjects').select('code, display_name, sort_order').order('sort_order'),
  ]);
  if (studentsRes.error || subjectsRes.error) {
    console.error(studentsRes.error || subjectsRes.error);
    showLoadError(loadMsg, '學生或科目資料讀取失敗，請稍後重新整理頁面。');
    return;
  }
  entry.students = studentsRes.data;
  entry.subjects = subjectsRes.data;
  showPanel('entryPanel');

  const scoreMsg = messageArea(document.querySelector('[data-msg="score"]'), 'score-msg');
  const rankMsg = messageArea(document.querySelector('[data-msg="rank"]'), 'rank-msg');
  const noteMsg = messageArea(document.querySelector('[data-msg="note"]'), 'note-msg');
  document.getElementById('noteContent').setAttribute('aria-describedby', `noteHint ${noteMsg.errorId}`);
  const adminMsg = messageArea(document.querySelector('[data-msg="admin"]'), 'admin-msg');
  for (const id of ['rankValue', 'rankTotal']) document.getElementById(id).setAttribute('aria-describedby', rankMsg.errorId);
  document.getElementById('newAdminEmail').setAttribute('aria-describedby', `adminEmailHint ${adminMsg.errorId}`);

  buildExamPicker(document.querySelector('[data-picker="score"]'), 'score', () => loadExistingScores(scoreMsg));
  buildExamPicker(document.querySelector('[data-picker="rank"]'), 'rank', () => loadExistingRank(rankMsg));
  buildExamPicker(document.querySelector('[data-picker="note"]'), 'note', () => loadExistingNote(noteMsg));
  buildSubjectInputs(scoreMsg);
  document.getElementById('scoreForm').addEventListener('submit', (e) => handleScoreSubmit(e, scoreMsg));
  document.getElementById('rankForm').addEventListener('submit', (e) => handleRankSubmit(e, rankMsg));
  document.getElementById('rankDeleteBtn').addEventListener('click', () => handleRankDelete(rankMsg));
  document.getElementById('noteForm').addEventListener('submit', (e) => handleNoteSubmit(e, noteMsg));
  renderStudents();

  const backupMsg = messageArea(document.querySelector('[data-msg="backup"]'), 'backup-msg');
  const restoreMsg = messageArea(document.querySelector('[data-msg="restore"]'), 'restore-msg');
  document.querySelectorAll('#backupButtons button').forEach((b) => b.addEventListener('click', () => handleExport(b.dataset.export, backupMsg)));
  const restoreFile = document.getElementById('restoreFile');
  document.getElementById('restorePickBtn').addEventListener('click', () => restoreFile.click());
  restoreFile.addEventListener('change', () => {
    const f = restoreFile.files[0];
    restoreFile.value = '';
    handleRestoreFile(f, restoreMsg);
  });
  showLastBackup();
  initMaterials();
  // 表單有輸入就標記「未儲存」；儲存成功或重新帶入那次段考時清除（離開本頁前會提醒）
  for (const id of ['scoreForm', 'rankForm', 'noteForm', 'addAdminForm', 'studentCards']) {
    document.getElementById(id).addEventListener('input', () => siteNav.markDirty());
  }

  if (status.role === 'super_admin') {
    document.querySelector('.admin-nav a[data-route="admins"]').hidden = false;
    document.getElementById('addAdminForm').addEventListener('submit', (e) => handleAddAdmin(e, adminMsg));
    renderAdminList(adminMsg);
  }

  let lastView = null;
  window.addEventListener('hashchange', () => {
    const current = renderRoute();
    // 同一頁裡切換（例如學習資料換資料夾）不把焦點拉回標題
    if (current !== lastView) document.querySelector(`#entryPanel .view[data-view="${current}"] h1`)?.focus({ preventScroll: true });
    lastView = current;
  });
  document.querySelectorAll('#entryPanel .view h1').forEach((h1) => h1.setAttribute('tabindex', '-1'));
  lastView = renderRoute();
  loadExistingScores(scoreMsg);
  loadExistingRank(rankMsg);
  loadExistingNote(noteMsg);
}

document.addEventListener('DOMContentLoaded', () => {
  // 不允許被別的網站用框架嵌入（防點擊劫持；GitHub Pages 不能送 X-Frame-Options，meta CSP 的 frame-ancestors 無效）
  if (window.top !== window.self) {
    document.body.replaceChildren();
    return;
  }
  init();
});
