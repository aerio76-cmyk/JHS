-- 修正目標分數：國文、英文、自然、社會存不進去
-- 原因：2026-12-23_goals_notes.sql 的檢查規則把科目代碼寫錯，和 subjects 表的代碼不一致。
-- 執行方式：先下載一份完整備份，再到 Supabase Dashboard → SQL Editor 貼上整份執行。執行前先確認畫面左上角的專案名稱。
-- 只更換 students.goals 的檢查規則，不修改任何成績、排名、備註或學生資料。可重複執行；任何一步失敗都會全部還原。
--
-- 科目代碼直接讀 subjects 表，不寫死在這裡。想先看代碼，可以單獨執行這一句（只讀取，不修改）：
--   select code, display_name from public.subjects order by sort_order;

begin;

do $goals_codes$
declare
  codes text[];
begin
  if to_regclass('public.subjects') is null or not exists (
    select 1 from information_schema.columns where table_schema = 'public' and table_name = 'students' and column_name = 'goals'
  ) then
    raise exception '中止：找不到科目清單或目標分數欄位。請先執行 schema.sql 與 supabase/patches/2026-12-23_goals_notes.sql。';
  end if;

  select array_agg(code order by sort_order, code) into codes from public.subjects;
  if codes is null then
    raise exception '中止：科目清單是空的。請先執行 supabase/seed_data.sql。';
  end if;
  -- 代碼格式要和備份還原的檢查一致（js/backupLogic.js）；average 保留給平均
  if exists (select 1 from unnest(codes) c where c !~ '^[a-z]{1,20}$' or c = 'average') then
    raise exception '中止：科目代碼的格式和預期不同：%', array_to_string(codes, ', ');
  end if;

  alter table public.students drop constraint if exists students_goals_check;
  -- 必須是物件；鍵只能是 average 與現有科目代碼；值只能是 0–100 的數字
  execute format($check$
    alter table public.students add constraint students_goals_check check (
      case when jsonb_typeof(goals) = 'object' then
        goals - %L::text[] = '{}'::jsonb
        and not jsonb_path_exists(goals, 'strict $.* ? (@.type() != "number")')
        and not jsonb_path_exists(goals, 'strict $.* ? (@ < 0 || @ > 100)')
      else false end
    )$check$, array_prepend('average', codes));
end $goals_codes$;

commit;

-- ---------- 驗證：每一科的 can_set_goal 都應為 true ----------
select s.code, s.display_name,
  pg_get_constraintdef(c.oid) ~ ('[{,]' || s.code || '[,}]') as can_set_goal
from public.subjects s
cross join pg_constraint c
where c.conrelid = 'public.students'::regclass and c.conname = 'students_goals_check'
order by s.sort_order;
