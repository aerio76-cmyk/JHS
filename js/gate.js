// 全站通用密碼（index.html、materials.html 共用）：畫面只輸入一組密碼，背後用共用的觀看帳號登入 Supabase。
// 真正的把關在資料庫（RLS：is_viewer／is_admin），這裡只負責畫面；沒有登入時，直接呼叫 API 也讀不到成績與學習資料。
// 同一網域共用登入狀態：在任一頁輸入一次，另一頁就不用再輸入。

// 登入失敗的中文訊息：固定文字，不顯示伺服器原文
function viewerLoginMessage(error) {
  if (!error) return '';
  const raw = `${error.code ?? ''} ${error.status ?? ''} ${error.message ?? ''}`;
  if (/over_request_rate_limit|over_email_send_rate_limit|429|rate limit/i.test(raw)) return '嘗試次數太多，請過幾分鐘再試。';
  if (/invalid_credentials|invalid login|400|email_not_confirmed|user_banned|validation_failed/i.test(raw)) return '密碼不正確，請再試一次。';
  if (error.status === 0 || error.name === 'AuthRetryableFetchError' || /load failed/i.test(raw)) return '無法連線，請確認網路後再試一次。'; // iPad Safari 的網路錯誤
  if (/fetch|network|timeout|5\d\d/i.test(raw)) return '無法連線，請確認網路後再試一次。';
  return '登入沒有成功，請再試一次；如果一直失敗，請問家長。';
}

// 目前這台裝置能不能看：role 是 'viewer'（通用密碼）、'admin'（家長 Google 登入）、'none'（已登入但沒有權限）或 null（未登入）。
// 查詢失敗、又沒有另一個明確回答「是」時丟出錯誤，不誤判成沒有權限。
async function getSiteAccess() {
  const { data } = await sbClient.auth.getSession();
  if (!data.session) return { role: null, userId: null };
  const [v, a] = await Promise.all([sbClient.rpc('is_viewer'), sbClient.rpc('is_admin')]);
  const role = v.data === true ? 'viewer' : a.data === true ? 'admin' : 'none';
  if (role === 'none' && (v.error || a.error)) throw v.error || a.error;
  return { role, userId: data.session.user.id };
}

function resetPasswordForm() {
  const pw = document.getElementById('loginPw');
  pw.value = '';
  pw.type = 'password';
  pw.removeAttribute('aria-invalid');
  document.getElementById('pwToggle').setAttribute('aria-pressed', 'false');
}

// 綁定密碼表單（#loginForm、#loginPw、#pwToggle、#loginBtn、#loginError）；登入成功後呼叫 onSuccess
function setupPasswordForm(onSuccess) {
  const pw = document.getElementById('loginPw');
  const err = document.getElementById('loginError');
  const btn = document.getElementById('loginBtn');
  document.getElementById('pwToggle').addEventListener('click', (e) => {
    const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
    e.currentTarget.setAttribute('aria-pressed', String(on));
    pw.type = on ? 'text' : 'password';
  });
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (btn.disabled) return;
    err.textContent = '';
    pw.removeAttribute('aria-invalid');
    if (!pw.value) {
      err.textContent = '請輸入密碼。';
      pw.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = '確認中…';
    let error = null;
    try {
      ({ error } = await sbClient.auth.signInWithPassword({ email: window.APP_CONFIG.VIEWER_EMAIL, password: pw.value }));
    } catch (thrown) {
      error = thrown;
    } finally {
      btn.disabled = false;
      btn.textContent = '進入';
    }
    if (error) {
      err.textContent = viewerLoginMessage(error);
      pw.setAttribute('aria-invalid', 'true');
      pw.setAttribute('aria-describedby', 'loginError');
      pw.select();
      return;
    }
    resetPasswordForm();
    await onSuccess();
  });
}

if (typeof module !== 'undefined') module.exports = { viewerLoginMessage };
