-- 目標分數與考後備註（規劃書第六節 Backlog）
-- 執行方式：使用者先下載一份完整備份，再到 Supabase Dashboard → SQL Editor 貼上整份執行。執行前先確認畫面左上角的專案名稱。
-- 前提：已執行 schema.sql、2026-10-19_security_hardening.sql、2026-11-07_materials.sql（下面會檢查，沒有就中止）。
-- 只新增，不修改也不刪除任何既有成績、排名或學生資料。可重複執行；整份是一個 transaction，任何一步失敗都會全部還原。
--
-- 內容
--   1. students.goals：目標分數，例如 {"average": 85, "math": 80}。跟成績一樣公開讀取；只有管理員能改（沿用 students 既有政策）。
--   2. exam_notes：考後備註，一位學生一次段考一則。
--      讀取：管理員與觀看帳號（學習資料庫的共用帳號）；匿名讀不到。寫入：只有管理員。

begin;

-- ---------- 0. 前置檢查 ----------
do $goals_notes_guard$
begin
  if to_regclass('public.students') is null or to_regprocedure('public.is_admin()') is null then
    raise exception '中止：找不到 JHS 的資料表或權限函式。請先執行 schema.sql。';
  end if;
  if to_regprocedure('public.is_viewer()') is null
     or pg_get_functiondef('public.is_admin()'::regprocedure) not like '%public.viewers%' then
    raise exception '中止：找不到觀看帳號的權限函式。請先執行 supabase/patches/2026-11-07_materials.sql，再執行本檔。';
  end if;
end $goals_notes_guard$;

-- ---------- 1. 目標分數 ----------
alter table public.students add column if not exists goals jsonb not null default '{}'::jsonb;
alter table public.students drop constraint if exists students_goals_check;
-- 必須是物件；鍵只能是 average 與五科代碼（同 seed_data.sql；2026-12-25 更正）；值只能是 0–100 的數字
alter table public.students add constraint students_goals_check check (
  case when jsonb_typeof(goals) = 'object' then
    goals - array['average', 'chi', 'eng', 'math', 'sci', 'soc'] = '{}'::jsonb
    and not jsonb_path_exists(goals, 'strict $.* ? (@.type() != "number")')
    and not jsonb_path_exists(goals, 'strict $.* ? (@ < 0 || @ > 100)')
  else false end
);

-- ---------- 2. 考後備註 ----------
create table if not exists public.exam_notes (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.students (id) on delete cascade,
  grade int2 not null check (grade in (1, 2, 3)),
  semester int2 not null check (semester in (1, 2)),
  exam_type int2 not null check (exam_type in (1, 2, 3)),
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, grade, semester, exam_type)
);
alter table public.exam_notes drop constraint if exists exam_notes_content_check;
alter table public.exam_notes add constraint exam_notes_content_check
  check (char_length(content) between 1 and 500 and content ~ '\S');

alter table public.exam_notes enable row level security;
revoke all on public.exam_notes from anon, authenticated;
grant select, insert, update, delete on public.exam_notes to authenticated;

drop policy if exists "admin and viewer read exam_notes" on public.exam_notes;
drop policy if exists "admin insert exam_notes" on public.exam_notes;
drop policy if exists "admin update exam_notes" on public.exam_notes;
drop policy if exists "admin delete exam_notes" on public.exam_notes;
create policy "admin and viewer read exam_notes" on public.exam_notes for select to authenticated
  using ((select public.is_admin()) or (select public.is_viewer()));
create policy "admin insert exam_notes" on public.exam_notes for insert to authenticated
  with check ((select public.is_admin()));
create policy "admin update exam_notes" on public.exam_notes for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin delete exam_notes" on public.exam_notes for delete to authenticated
  using ((select public.is_admin()));

commit;

-- 讓網站的 API 立刻認得新欄位與新表
notify pgrst, 'reload schema';

-- ---------- 驗證：goals_column 應為 1、notes_policies 應為 4、notes_rls 應為 true、anon_can_read 應為 false ----------
select
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'students' and column_name = 'goals') as goals_column,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'exam_notes') as notes_policies,
  (select relrowsecurity from pg_class where oid = 'public.exam_notes'::regclass) as notes_rls,
  has_table_privilege('anon', 'public.exam_notes', 'select') as anon_can_read;
