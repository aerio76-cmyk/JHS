-- 關閉成績的公開讀取：通過全站通用密碼（觀看帳號）或家長登入後才讀得到
-- 執行方式：使用者在 Supabase Dashboard → SQL Editor 貼上整份執行。執行前先確認畫面左上角的專案名稱。
-- ⚠ 順序：先讓「輸入密碼」的網站上線、孩子的裝置都能用密碼進入之後，才執行本檔。
--   提早執行的話，舊版網頁會顯示「資料讀取失敗」（資料不會遺失）。
-- 前提：已執行 2026-10-19_security_hardening.sql、2026-11-07_materials.sql（下面會檢查，沒有就中止）。
-- 只改「誰能讀」，不修改也不刪除任何成績、排名或學生資料。可重複執行；整份是一個 transaction。
--
-- 內容
--   students（含目標分數）、exam_scores、exam_rankings：匿名完全讀不到；觀看帳號與管理員可讀；寫入政策不變。
--   subjects、motivational_quotes：維持公開（只有科目名稱與鼓勵小語；保活排程靠 subjects）。
--   學習資料庫、考後備註：原本就要登入才讀得到，不變。

begin;

do $site_password_guard$
begin
  if to_regprocedure('public.is_viewer()') is null
     or pg_get_functiondef('public.is_admin()'::regprocedure) not like '%public.viewers%' then
    raise exception '中止：找不到觀看帳號的權限函式。請先執行 supabase/patches/2026-11-07_materials.sql，再執行本檔。';
  end if;
  -- 沒有觀看帳號就關閉公開讀取的話，孩子會全部看不到
  if not exists (select 1 from public.viewers) then
    raise exception '中止：觀看名單是空的，執行後孩子會看不到成績。請先建立觀看帳號並加入名單。';
  end if;
end $site_password_guard$;

-- 匿名：連資料表的權限都收回（查詢會得到明確的權限錯誤，不是空白資料）
revoke all on public.students, public.exam_scores, public.exam_rankings from anon;

drop policy if exists "public read students" on public.students;
drop policy if exists "viewer or admin read students" on public.students;
create policy "viewer or admin read students" on public.students for select to authenticated
  using ((select public.is_viewer()) or (select public.is_admin()));

drop policy if exists "public read exam_scores" on public.exam_scores;
drop policy if exists "viewer or admin read exam_scores" on public.exam_scores;
create policy "viewer or admin read exam_scores" on public.exam_scores for select to authenticated
  using ((select public.is_viewer()) or (select public.is_admin()));

drop policy if exists "public read exam_rankings" on public.exam_rankings;
drop policy if exists "viewer or admin read exam_rankings" on public.exam_rankings;
create policy "viewer or admin read exam_rankings" on public.exam_rankings for select to authenticated
  using ((select public.is_viewer()) or (select public.is_admin()));

commit;

-- ---------- 驗證：三個 anon_ 欄位應為 false、read_policies 應為 3、public_policies 應為 0、subjects_public 應為 true ----------
select
  has_table_privilege('anon', 'public.students', 'select') as anon_students,
  has_table_privilege('anon', 'public.exam_scores', 'select') as anon_scores,
  has_table_privilege('anon', 'public.exam_rankings', 'select') as anon_rankings,
  (select count(*) from pg_policies where schemaname = 'public' and policyname like 'viewer or admin read %'
     and tablename in ('students', 'exam_scores', 'exam_rankings')) as read_policies,
  (select count(*) from pg_policies where schemaname = 'public' and cmd in ('SELECT', 'ALL') and qual = 'true'
     and tablename in ('students', 'exam_scores', 'exam_rankings')) as public_policies,
  has_table_privilege('anon', 'public.subjects', 'select') as subjects_public;

-- 要恢復公開讀取時（平常不用執行），把下面幾行前面的 -- 拿掉再執行：
-- grant select on public.students, public.exam_scores, public.exam_rankings to anon;
-- create policy "public read students" on public.students for select using (true);
-- create policy "public read exam_scores" on public.exam_scores for select using (true);
-- create policy "public read exam_rankings" on public.exam_rankings for select using (true);
