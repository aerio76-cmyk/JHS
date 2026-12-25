// 目標分數與考後備註 patch（supabase/patches/2026-12-23_goals_notes.sql）的權限與約束測試（PGlite）。
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPGlite, makeDb, run, readSql } = require('./helpers/supabaseStub.js');
const { buildBackup, parseBackup, buildRestoreSql, BACKUP_ALL_COLUMNS } = require('../js/backupLogic.js');

const PATCH = 'supabase/patches/2026-12-23_goals_notes.sql';
const CODES_PATCH = 'supabase/patches/2026-12-25_goals_subject_codes.sql';
const SEED = 'supabase/seed_data.sql';
// 2026-12-23 當時上線的錯誤規則
const OLD_CHECK = `alter table public.students drop constraint students_goals_check;
  alter table public.students add constraint students_goals_check check (goals - array['average', 'chinese', 'english', 'math', 'science', 'social'] = '{}'::jsonb)`;
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ADMIN = { id: U(1), email: 'parent@example.com' };
const VIEWER = { id: U(3), email: 'viewer@example.test' };
const STRANGER = { id: U(4), email: 'stranger@example.test' };
const KID = U(9);

async function seed(db) {
  for (const u of [ADMIN, VIEWER, STRANGER]) await db.query('insert into auth.users (id, email) values ($1, $2)', [u.id, u.email]);
  await db.query(`insert into auth.identities (user_id, provider, identity_data) values ($1, 'google', $2)`, [ADMIN.id, { email: ADMIN.email }]);
  for (const u of [VIEWER, STRANGER]) await db.query(`insert into auth.identities (user_id, provider, identity_data) values ($1, 'email', $2)`, [u.id, { email: u.email }]);
  await db.query(`insert into public.admins (email, role) values ($1, 'admin')`, [ADMIN.email]);
  await db.query('insert into public.viewers (user_id) values ($1)', [VIEWER.id]);
  await db.query(`insert into public.students (id, name, enrolled_year) values ($1, 'Testkid', 2025)`, [KID]);
}
const INSERT = 'insert into public.exam_notes (student_id, grade, semester, exam_type, content) values ($1, 1, 1, $2, $3) returning id';

test('目標分數與考後備註 patch', async (t) => {
  if (!(await loadPGlite())) return t.skip('沒有安裝 @electric-sql/pglite');

  await t.test('沒有先套學習資料庫 patch 就中止，不留下任何東西', async () => {
    const db = await makeDb({ materials: false });
    await assert.rejects(db.exec(readSql(PATCH)), /2026-11-07_materials\.sql/);
    await db.exec('rollback');
    assert.equal((await db.query(`select to_regclass('public.exam_notes') t`)).rows[0].t, null);
    await db.close();
  });

  const db = await makeDb();
  await seed(db);
  await db.exec(readSql(PATCH));
  await db.exec(readSql(PATCH)); // 可重複執行

  await t.test('既有學生的目標預設是空物件', async () => {
    assert.deepEqual((await db.query('select goals from public.students')).rows, [{ goals: {} }]);
  });

  await t.test('goals 約束：只收 0–100 的數字與固定的鍵', async () => {
    const set = (json) => run(db, ADMIN, 'update public.students set goals = $1::text::jsonb where id = $2 returning id', [json, KID]);
    for (const good of ['{}', '{"average":85}', '{"average":0,"math":100,"soc":77.5}']) assert.equal((await set(good)).ok, true, good);
    for (const bad of ['{"average":101}', '{"math":-1}', '{"math":"80"}', '{"math":null}', '{"math":[80]}', '{"math":{"a":1}}', '{"other":80}', '[]', '[80]', '80', 'null']) {
      const r = await set(bad);
      assert.equal(r.ok, false, bad);
      assert.match(String(r.error?.message ?? r.error), /students_goals_check/, bad);
    }
  });

  await t.test('goals：匿名可讀；匿名、觀看帳號、陌生帳號都不能改', async () => {
    assert.equal((await run(db, null, 'select goals from public.students')).rows.length, 1);
    for (const who of [null, VIEWER, STRANGER]) {
      const r = await run(db, who, `update public.students set goals = '{"average":1}' where id = $1 returning id`, [KID]);
      assert.ok(!r.ok || r.rows.length === 0);
    }
  });

  await t.test('exam_notes：只有管理員能寫；觀看帳號能讀；陌生帳號讀到 0 筆；匿名被拒', async () => {
    assert.equal((await run(db, ADMIN, INSERT, [KID, 1, '作文時間不夠'], { keep: true })).ok, true);
    assert.equal((await run(db, ADMIN, 'select * from public.exam_notes')).rows.length, 1);
    assert.equal((await run(db, VIEWER, 'select * from public.exam_notes')).rows.length, 1);
    assert.equal((await run(db, STRANGER, 'select * from public.exam_notes')).rows.length, 0);
    assert.equal((await run(db, null, 'select * from public.exam_notes')).ok, false);
    for (const who of [null, VIEWER, STRANGER]) {
      assert.equal((await run(db, who, INSERT, [KID, 2, 'x'])).ok, false);
      for (const sql of [`update public.exam_notes set content = 'x' returning id`, 'delete from public.exam_notes returning id']) {
        const r = await run(db, who, sql);
        assert.ok(!r.ok || r.rows.length === 0, sql);
      }
    }
  });

  await t.test('exam_notes 約束：空白、超過 500 字、同一次重複都不收', async () => {
    for (const bad of ['', ' \n ', '字'.repeat(501)]) assert.equal((await run(db, ADMIN, INSERT, [KID, 2, bad])).ok, false);
    assert.equal((await run(db, ADMIN, INSERT, [KID, 2, '字'.repeat(500)])).ok, true);
    assert.equal((await run(db, ADMIN, INSERT, [KID, 1, '重複'])).ok, false);
  });

  await t.test('正式的科目清單：平均與每一科都能設定目標', async () => {
    const fresh = await makeDb();
    await fresh.exec(readSql(SEED));
    await seed(fresh);
    await fresh.exec(readSql(PATCH));
    const codes = (await fresh.query('select code from public.subjects')).rows.map((r) => r.code);
    assert.equal(codes.length, 5);
    const canSet = async (code) => (await run(fresh, ADMIN, 'update public.students set goals = $1::text::jsonb returning id', [JSON.stringify({ [code]: 85 })])).ok;
    for (const code of ['average', ...codes]) assert.equal(await canSet(code), true, code);

    await fresh.exec(OLD_CHECK);
    assert.equal(await canSet('chi'), false, '先重現上線時的問題');
    await fresh.query(`update public.students set goals = '{"average":85.5,"math":80}'`);
    for (let i = 0; i < 2; i++) { // 可重複執行
      const result = (await fresh.exec(readSql(CODES_PATCH))).at(-1).rows;
      assert.deepEqual(result.map((r) => [r.code, r.can_set_goal]), codes.map((c) => [c, true]));
    }
    for (const code of ['average', ...codes]) assert.equal(await canSet(code), true, code);
    for (const bad of ['{"chinese":80}', '{"chi":101}', '{"chi":-1}', '{"chi":"80"}', '{"chi":null}', '[]', 'null']) {
      assert.equal((await run(fresh, ADMIN, 'update public.students set goals = $1::text::jsonb returning id', [bad])).ok, false, bad);
    }
    assert.deepEqual((await fresh.query('select goals from public.students')).rows, [{ goals: { average: 85.5, math: 80 } }], '既有目標不變');
    await fresh.close();
  });

  await t.test('科目代碼 patch：代碼不是預期的那套也適用；條件不符就中止，舊規則保留', async () => {
    const fresh = await makeDb();
    await assert.rejects(fresh.exec(readSql(CODES_PATCH)), /2026-12-23_goals_notes\.sql/);
    await fresh.exec('rollback');
    await fresh.exec(readSql(PATCH));
    const def = async () => (await fresh.query(`select pg_get_constraintdef(oid) d from pg_constraint where conname = 'students_goals_check'`)).rows[0].d;
    const before = await def();
    await assert.rejects(fresh.exec(readSql(CODES_PATCH)), /seed_data\.sql/);
    await fresh.exec('rollback');
    await fresh.exec(`insert into public.subjects (code, display_name, sort_order) values ('a''b', '怪代碼', 1)`);
    await assert.rejects(fresh.exec(readSql(CODES_PATCH)), /格式和預期不同/);
    await fresh.exec('rollback');
    assert.equal(await def(), before);
    await fresh.exec(`delete from public.subjects; insert into public.subjects (code, display_name, sort_order) values ('mandarin', '國文', 1)`);
    assert.deepEqual((await fresh.exec(readSql(CODES_PATCH))).at(-1).rows, [{ code: 'mandarin', display_name: '國文', can_set_goal: true }]);
    await fresh.close();
  });

  const dump = async (d) => Object.fromEntries(await Promise.all(Object.keys(BACKUP_ALL_COLUMNS).map(async (table) => [table,
    JSON.parse(JSON.stringify((await d.query(`select ${BACKUP_ALL_COLUMNS[table].join(', ')} from public.${table}`)).rows))])));

  await t.test('備份 → 還原：目標與備註（含換行、引號、$）原樣回來', async () => {
    const text = "粗心 3 題\n'引號' 與 $500、$$;drop table x;--";
    await db.query(`update public.students set goals = '{"average":85.5,"math":80}'`);
    await db.query('update public.exam_notes set content = $1', [text]);
    const sql = buildRestoreSql(parseBackup(JSON.stringify(buildBackup(await dump(db), Date.now()))));
    const fresh = await makeDb();
    await fresh.exec(readSql(PATCH));
    await fresh.exec(sql);
    await fresh.exec(sql); // 重複還原
    assert.deepEqual((await fresh.query('select goals from public.students')).rows, [{ goals: { average: 85.5, math: 80 } }]);
    assert.deepEqual((await fresh.query('select content from public.exam_notes')).rows, [{ content: text }]);
    await fresh.close();
  });

  await t.test('舊備份檔（沒有目標與備註）還原時，不會洗掉現有的目標與備註', async () => {
    const old = buildBackup(await dump(db), Date.now());
    delete old.tables.exam_notes;
    old.tables.students.forEach((s) => delete s.goals);
    await db.exec(buildRestoreSql(parseBackup(JSON.stringify(old))));
    assert.deepEqual((await db.query('select goals from public.students')).rows, [{ goals: { average: 85.5, math: 80 } }]);
    assert.equal((await db.query('select 1 from public.exam_notes')).rows.length, 1);
  });

  await t.test('舊備份檔可以還原到還沒套本 patch 的資料庫', async () => {
    const old = buildBackup(await dump(db), Date.now());
    delete old.tables.exam_notes;
    old.tables.students.forEach((s) => delete s.goals);
    const before = await makeDb();
    await before.exec(buildRestoreSql(parseBackup(JSON.stringify(old))));
    assert.equal((await before.query('select 1 from public.students')).rows.length, 1);
    await before.close();
  });

  await db.close();
});
