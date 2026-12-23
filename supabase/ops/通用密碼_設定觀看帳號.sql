-- 全站通用密碼的準備：把觀看帳號的 email 改成網站使用的代號（js/config.js 的 VIEWER_EMAIL）
-- 執行方式：在 Supabase Dashboard → SQL Editor 貼上整份執行。「輸入密碼」的網站上線前執行。
-- 密碼不變：原本學習資料庫的密碼就是新的通用密碼。想換密碼，用「常用維護指令.sql」的 A6。
-- 已經登入的平板不受影響。可重複執行；觀看名單不是剛好一個帳號時會中止，不做任何修改。

begin;

do $viewer_email$
declare
  new_email constant text := 'family@jhs.invalid';
  uid uuid;
begin
  if (select count(*) from public.viewers) <> 1 then
    raise exception '中止：觀看名單應該剛好有一個帳號，目前有 % 個。請先用「常用維護指令.sql」A1、A2 查看。', (select count(*) from public.viewers);
  end if;
  select user_id into uid from public.viewers;
  if exists (select 1 from auth.users where email = new_email and id <> uid) then
    raise exception '中止：已經有另一個帳號使用這個代號。';
  end if;
  update auth.users
  set email = new_email, email_change = '', email_change_token_new = '', email_change_token_current = '',
      email_change_confirm_status = 0, email_confirmed_at = coalesce(email_confirmed_at, now())
  where id = uid;
  update auth.identities
  set identity_data = jsonb_set(identity_data, '{email}', to_jsonb(new_email))
  where provider = 'email' and user_id = uid;
end $viewer_email$;

commit;

-- 驗證：should_be_1 應為 1
select count(*) as should_be_1
from public.viewers v join auth.users u on u.id = v.user_id
where u.email = 'family@jhs.invalid';
