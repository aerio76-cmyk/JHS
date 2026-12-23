// 關閉公開讀取的 patch（supabase/patches/2026-12-23_site_password.sql）與觀看帳號代號設定的測試（PGlite）。
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPGlite, makeDb, run, readSql } = require('./helpers/supabaseStub.js');

const PATCH = 'supabase/patches/2026-12-23_site_password.sql';
const EMAIL_SQL = 'supabase/ops/通用密碼_設定觀看帳號.sql';
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ADMIN = { id: U(1), email: 'parent@example.com' };
const VIEWER = { id: U(3), email: 'viewer@example.test' };
const STRANGER = { id: U(4), email: 'stranger@example.test' };
const KID = U(9);
const LOCKED = ['students', 'exam_scores', 'exam_rankings'];

async function seed(db) {
  for (const u of [ADMIN, VIEWER, STRANGER]) await db.query('insert into auth.users (id, email) values ($1, $2)', [u.id, u.email]);
  await db.query(`insert into auth.identities (user_id, provider, identity_data) values ($1, 'google', $2)`, [ADMIN.id, { email: ADMIN.email }]);
  for (const u of [VIEWER, STRANGER]) await db.query(`insert into auth.identities (user_id, provider, identity_data) values ($1, 'email', $2)`, [u.id, { email: u.email }]);
  await db.query(`insert into public.admins (email, role) values ($1, 'admin')`, [ADMIN.email]);
  await db.query('insert into public.viewers (user_id) values ($1)', [VIEWER.id]);
  await db.query(`insert into public.subjects (code, display_name, sort_order) values ('math', '數學', 1) on conflict do nothing`);
  await db.query(`insert into public.students (id, name, enrolled_year) values ($1, 'Testkid', 2025)`, [KID]);
  await db.query(`insert into public.exam_scores (student_id, grade, semester, exam_type, subject, score) values ($1, 1, 1, 1, 'math', 80)`, [KID]);
  await db.query(`insert into public.exam_rankings (student_id, grade, semester, exam_type, rank, total_students) values ($1, 1, 1, 1, 10, 300)`, [KID]);
}

test('關閉公開讀取', async (t) => {
  if (!(await loadPGlite())) return t.skip('沒有安裝 @electric-sql/pglite');

  await t.test('觀看名單是空的就中止，公開讀取維持原狀', async () => {
    const db = await makeDb();
    await assert.rejects(db.exec(readSql(PATCH)), /觀看名單是空的/);
    await db.exec('rollback');
    assert.equal((await run(db, null, 'select * from public.students')).ok, true);
    await db.close();
  });

  const db = await makeDb();
  await seed(db);
  await t.test('套用前匿名讀得到（對照組）', async () => {
    for (const x of LOCKED) assert.equal((await run(db, null, `select * from public.${x}`)).rows.length, 1, x);
  });
  await db.exec(readSql(PATCH));
  await db.exec(readSql(PATCH)); // 可重複執行

  await t.test('匿名被拒；陌生帳號 0 筆；觀看帳號與管理員讀得到', async () => {
    for (const x of LOCKED) {
      const q = `select * from public.${x}`;
      assert.equal((await run(db, null, q)).ok, false, `匿名 ${x}`);
      assert.equal((await run(db, STRANGER, q)).rows.length, 0, `陌生帳號 ${x}`);
      assert.equal((await run(db, VIEWER, q)).rows.length, 1, `觀看帳號 ${x}`);
      assert.equal((await run(db, ADMIN, q)).rows.length, 1, `管理員 ${x}`);
    }
  });

  await t.test('觀看帳號不能寫；管理員仍可寫（含 upsert）', async () => {
    const upsert = `insert into public.exam_scores (student_id, grade, semester, exam_type, subject, score) values ('${KID}', 1, 1, 1, 'math', 90)
      on conflict (student_id, grade, semester, exam_type, subject) do update set score = excluded.score returning id`;
    assert.equal((await run(db, VIEWER, upsert)).ok, false);
    assert.equal((await run(db, VIEWER, 'update public.students set name = \'x\' returning id')).rows?.length ?? 0, 0);
    assert.equal((await run(db, ADMIN, upsert)).rows.length, 1);
  });

  await t.test('subjects 與小語維持公開（保活排程要用）', async () => {
    assert.ok((await run(db, null, 'select code from public.subjects limit 1')).rows.length === 1);
    assert.equal((await run(db, null, 'select id from public.motivational_quotes limit 1')).ok, true);
  });

  await t.test('撤銷觀看帳號後立刻讀不到', async () => {
    await db.query('delete from public.viewers');
    assert.equal((await run(db, VIEWER, 'select * from public.exam_scores')).rows.length, 0);
  });
  await db.close();
});

test('觀看帳號改成網站代號：和 js/config.js 一致，名單不是一個帳號就中止', async (t) => {
  if (!(await loadPGlite())) return t.skip('沒有安裝 @electric-sql/pglite');
  const siteEmail = /VIEWER_EMAIL: '([^']+)'/.exec(readSql('js/config.js'))[1];
  assert.match(siteEmail, /\.invalid$/, '只能用無法註冊的保留網域，不能放真實信箱');
  const db = await makeDb();
  await db.exec(`alter table auth.users add column email_change text, add column email_change_token_new text,
    add column email_change_token_current text, add column email_change_confirm_status int, add column email_confirmed_at timestamptz`);
  await seed(db);
  await db.exec(readSql(EMAIL_SQL));
  assert.equal((await db.query('select email from auth.users where id = $1', [VIEWER.id])).rows[0].email, siteEmail);
  assert.equal((await db.query('select email from auth.users where id = $1', [ADMIN.id])).rows[0].email, ADMIN.email, '不影響管理員');
  assert.equal((await run(db, VIEWER, 'select public.is_viewer() v')).rows[0].v, true);
  await db.query('insert into public.viewers (user_id) values ($1)', [STRANGER.id]);
  await assert.rejects(db.exec(readSql(EMAIL_SQL)), /剛好有一個帳號/);
  await db.exec('rollback');
  await db.close();
});
