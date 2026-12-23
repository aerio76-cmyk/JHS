// 填入你 Supabase 專案的 URL 與 anon public key（Project Settings -> API）。
// 這組 anon key 設計上就是可以公開的，安全性由 schema.sql 裡的 RLS 政策把關，
// 不需要因為它出現在這裡而擔心，也不需要另外用 .gitignore 排除這個檔案。
window.APP_CONFIG = {
  SUPABASE_URL: 'https://cfalawxigobkpqjtcpzq.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNmYWxhd3hpZ29ia3BxanRjcHpxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzMjY0NDYsImV4cCI6MjEwMzkwMjQ0Nn0.AKkXkUgHg8uYVD5bvcXm4Rq9noH0NfPdneto8w3IPiY',
  // 全站通用密碼背後的共用觀看帳號：只是代號（.invalid 是永遠無法註冊的保留網域），不是任何人的信箱。
  // 密碼不寫在這裡，也不要寫進 repo 任何地方。
  VIEWER_EMAIL: 'family@jhs.invalid',
};
