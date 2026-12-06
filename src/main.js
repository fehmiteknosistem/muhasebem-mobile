import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import './style.css';
const base = 'https://muhasebem.net.tr';
const SITE_URL = `${base}/`;
const isIOS = Capacitor.getPlatform() === 'ios';
const MODES = {
 business: { tab: 'İşletme', title: 'İşletme Girişi', submit: 'İşletme hesabıyla giriş yap', signup: 'İşletme kaydı oluştur', signupUrl: `${base}/kayit`, forgotUrl: `${base}/app/giris`, label: 'İşletme hesabı' },
 boss: { tab: 'Yapay Zeka Patron Raporu', title: 'Yapay Zeka Patron Raporu Girişi', submit: 'Yapay Zeka Patron Raporuna giriş yap', signup: 'İşletme kaydı oluştur', signupUrl: `${base}/kayit`, forgotUrl: `${base}/app/giris`, label: 'Yapay Zeka Patron Raporu' },
 office: { tab: 'Mali Müşavir', title: 'Mali Müşavir Girişi', submit: 'Mali müşavir olarak giriş yap', signup: 'Büro kaydı oluştur', signupUrl: `${base}/app/mali-musavir/kayit`, forgotUrl: `${base}/app/mali-musavir/giris`, label: 'Mali müşavir hesabı' },
};
const icon = {
 mail: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
 lock: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
 eye: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
 finger: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 11v3a8 8 0 0 1-1.5 4.7"/><path d="M8.5 9.5a3.5 3.5 0 0 1 7 1.5v1.5a12 12 0 0 1-.8 4.3"/><path d="M5.5 14.5a12 12 0 0 0 .5-3.5 6 6 0 0 1 9.6-4.8"/><path d="M18.4 9a6 6 0 0 1 .6 2.6V13"/><path d="M3.5 9.5A9 9 0 0 1 17 4.2"/></svg>',
};
const siteFooter = isIOS
 ? '<span class="site-link">muhasebem.net.tr</span>'
 : `<a class="site-link" href="${SITE_URL}">muhasebem.net.tr</a>`;
const app = document.querySelector('#app');
app.innerHTML = `
<main class="screen">
 <section id="view-login" class="view">
  <header class="head">
   <img class="logo" src="/logo-mark.svg" alt="Muhasebem logosu">
   <h1>Muhasebem</h1>
   <p class="tagline">Bulut tabanlı ön muhasebe</p>
  </header>
  <div class="mode-switch" id="mode-switch" role="group" aria-label="Giriş türü">
   <button type="button" id="mode-business" data-mode="business" aria-pressed="true">İşletme</button>
   <button type="button" id="mode-boss" data-mode="boss" aria-pressed="false">Yapay Zeka<br>Patron Raporu</button>
  </div>
  <button type="button" id="office-back" class="text-link office-back" hidden>‹ İşletme / Patron girişine dön</button>
  <h2 id="login-title" class="sr-only">İşletme Girişi</h2>
  <form id="login-form" class="login-card" novalidate>
   <div class="field"><label for="email">E-posta</label>
    <div class="input-wrap">${icon.mail}<input id="email" type="email" autocomplete="username" placeholder="ornek@firma.com" required></div></div>
   <div class="field"><label for="password">Şifre</label>
    <div class="input-wrap">${icon.lock}<input id="password" type="password" autocomplete="current-password" placeholder="Şifreniz" required><button type="button" id="toggle-password" class="icon-btn" aria-label="Şifreyi göster">${icon.eye}</button></div></div>
   <div class="options"><label><input id="remember" type="checkbox"> Beni hatırla</label><a href="${MODES.business.forgotUrl}" id="forgot">Şifremi unuttum</a></div>
   <label class="biometric-opt"><input id="enable-biometric" type="checkbox"> Face ID ile hatırla</label>
   <button class="submit" type="submit" id="submit">İşletme hesabıyla giriş yap</button>
   <button class="biometric-fill" id="biometric-fill" type="button"><span class="bio-icon">${icon.finger}</span>Face ID ile giriş</button>
   <p class="note" id="note" role="status"></p>
  </form>
  ${isIOS ? '' : `<div class="signup-footer"><span>Hesabınız yok mu?</span><a id="signup" href="${MODES.business.signupUrl}">İşletme kaydı oluştur</a></div>`}
  <div class="signup-footer switch-footer" id="office-link"><span>Mali müşavir misiniz?</span><button type="button" id="go-office" class="text-link">Mali müşavir girişi</button></div>
  <div class="signup-footer switch-footer" id="business-link" hidden><span>İşletme misiniz?</span><button type="button" id="go-business" class="text-link">İşletme girişi</button></div>
  ${siteFooter}
 </section>
 <section id="view-welcome" class="view welcome" hidden>
  <img class="logo" src="/logo-mark.svg" alt="Muhasebem logosu">
  <div class="welcome-who">
   <div class="avatar" id="welcome-avatar" aria-hidden="true"></div>
   <h1>Tekrar hoş geldiniz</h1>
   <p id="welcome-email" class="welcome-email"></p>
   <p id="welcome-mode" class="welcome-mode"></p>
  </div>
  <button type="button" id="welcome-bio" class="welcome-bio" aria-label="Parmak izi veya yüz tanıma ile giriş yap">${icon.finger}</button>
  <p class="welcome-hint">Dokunarak giriş yapın</p>
  <p class="note" id="welcome-note" role="status"></p>
  <div class="welcome-actions">
   <button type="button" id="welcome-password" class="secondary">Şifreyle giriş yap</button>
   <button type="button" id="welcome-other" class="link-btn">Başka bir hesap kullan</button>
  </div>
  ${siteFooter}
 </section>
</main>`;

const $ = (s) => document.querySelector(s);
const email = $('#email');
const password = $('#password');
const remember = $('#remember');
const LAST_ACCOUNT_KEY = 'muhasebem.biometric.account';
let loginMode = 'business';
let welcomeAccount = null;
let welcomeHandled = false;
function rememberKey(mode) { return `muhasebem.remember.${mode || loginMode}.email`; }
function loadRemembered() {
 const stored = localStorage.getItem(rememberKey());
 email.value = stored || '';
 remember.checked = !!stored;
}
function readLastAccount() {
 try {
  const v = JSON.parse(localStorage.getItem(LAST_ACCOUNT_KEY) || 'null');
  return v && MODES[v.mode] && typeof v.email === 'string' ? v : null;
 } catch (_) { return null; }
}

function setMode(mode) {
 if (!MODES[mode]) return;
 loginMode = mode;
 const m = MODES[mode];
 document.querySelectorAll('.mode-switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
 // Web ile aynı: İşletme / Yapay Zeka Patron Raporu sekmeli; mali müşavir girişi ayrı, sekmesiz ekran.
 const office = mode === 'office';
 $('#mode-switch').hidden = office;
 $('#login-title').className = office ? 'office-title' : 'sr-only';
 $('#office-link').hidden = office;
 $('#business-link').hidden = !office;
 $('#office-back').hidden = !office;
 $('#login-title').textContent = m.title;
 $('#submit').textContent = m.submit;
 const signup = $('#signup');
 if (signup) {
  signup.textContent = m.signup;
  signup.href = m.signupUrl;
 }
 $('#forgot').href = m.forgotUrl;
 password.value = '';
 password.type = 'password';
 $('#note').textContent = '';
 loadRemembered();
 updateBiometricStatus();
}
document.querySelectorAll('.mode-switch button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
$('#go-office').addEventListener('click', () => setMode('office'));
$('#go-business').addEventListener('click', () => setMode('business'));
$('#office-back').addEventListener('click', () => setMode('business'));

function showView(name) {
 $('#view-login').hidden = name !== 'login';
 $('#view-welcome').hidden = name !== 'welcome';
}
function showWelcome(account) {
 welcomeAccount = account;
 const name = account.email.split('@')[0] || '';
 const parts = name.split(/[._-]+/).filter(Boolean);
 $('#welcome-avatar').textContent = ((parts[0] || '?')[0] + (parts[1] ? parts[1][0] : '')).toLocaleUpperCase('tr-TR');
 $('#welcome-email').textContent = account.email;
 $('#welcome-mode').textContent = MODES[account.mode].label;
 $('#welcome-note').textContent = '';
 showView('welcome');
}
function leaveWelcome(keepEmail) {
 welcomeHandled = true;
 const account = welcomeAccount;
 welcomeAccount = null;
 showView('login');
 if (account) {
  setMode(account.mode);
  email.value = keepEmail ? account.email : '';
 }
 (keepEmail ? password : email).focus();
}
$('#welcome-password').addEventListener('click', () => leaveWelcome(true));
$('#welcome-other').addEventListener('click', () => leaveWelcome(false));

function updateBiometricStatus() {
 $('#biometric-fill').disabled = true;
 $('#enable-biometric').checked = false;
 if (window.MuhasebemBiometric) window.MuhasebemBiometric.status(loginMode);
 else { $('.biometric-opt').hidden = true; $('#biometric-fill').hidden = true; }
}
window.addEventListener('muhasebem:biometric-status', (event) => {
 const [availability, saved, mode] = String(event.detail || '').split(':');
 const last = readLastAccount();
 if (!welcomeHandled && last && last.mode === mode && availability === 'available' && saved === 'saved' && $('#view-login').dataset.started !== '1') {
  welcomeHandled = true;
  showWelcome(last);
 }
 if (mode !== loginMode) return;
 $('.biometric-opt').hidden = availability !== 'available';
 $('#biometric-fill').hidden = availability !== 'available';
 $('#biometric-fill').disabled = availability !== 'available' || saved !== 'saved';
 // iOS: kayıt yoksa "Face ID ile hatırla" varsayılan açık; şifreyle girişten sonra çıkışta Face ID ile tekrar giriş sunulur.
 $('#enable-biometric').checked = availability === 'available' && saved !== 'saved';
});
window.addEventListener('muhasebem:biometric-filled', (event) => {
 const info = event.detail;
 if (!info || typeof info.email !== 'string' || typeof info.password !== 'string') return;
 if (welcomeAccount && window.MuhasebemLogin) {
  $('#welcome-note').textContent = 'Giriş yapılıyor…';
  window.MuhasebemLogin.login(info.email, info.password, welcomeAccount.mode);
  return;
 }
 email.value = info.email; password.value = info.password;
 $('#note').textContent = 'E-posta ve şifre dolduruldu. Giriş butonuna basabilirsiniz.';
});
window.addEventListener('muhasebem:biometric-error', (event) => {
 const target = welcomeAccount ? '#welcome-note' : '#note';
 $(target).textContent = String(event.detail || 'Doğrulama başarısız.');
});
window.addEventListener('muhasebem:biometric-saved', () => { updateBiometricStatus(); });
$('#biometric-fill').addEventListener('click', () => {
 if (window.MuhasebemBiometric) window.MuhasebemBiometric.fill(loginMode);
 else $('#note').textContent = 'Biyometrik giriş bu cihazda kullanılamıyor.';
});
$('#welcome-bio').addEventListener('click', () => {
 if (welcomeAccount && window.MuhasebemBiometric) window.MuhasebemBiometric.fill(welcomeAccount.mode);
 else $('#welcome-note').textContent = 'Biyometrik giriş bu cihazda kullanılamıyor.';
});
$('#toggle-password').addEventListener('click', () => {
 password.type = password.type === 'password' ? 'text' : 'password';
 $('#toggle-password').setAttribute('aria-label', password.type === 'password' ? 'Şifreyi göster' : 'Şifreyi gizle');
});

// Authentication is handled by the existing secure server login page.
// Never persist passwords or pass credentials in URL query parameters.
$('#login-form').addEventListener('submit', (event) => {
 event.preventDefault();
 const address = email.value.trim();
 const secret = password.value;
 if (!address || !secret) { $('#note').textContent = 'E-posta ve şifrenizi girin.'; return; }
 if (remember.checked) localStorage.setItem(rememberKey(), address);
 else localStorage.removeItem(rememberKey());
 password.value = '';
 if (window.MuhasebemLogin && typeof window.MuhasebemLogin.login === 'function') {
  if ($('#enable-biometric').checked) {
   localStorage.setItem(LAST_ACCOUNT_KEY, JSON.stringify({ mode: loginMode, email: address }));
   window.MuhasebemLogin.enrollNextLogin(loginMode);
  }
  window.MuhasebemLogin.login(address, secret, loginMode);
 } else {
  $('#note').textContent = 'Güvenli giriş sayfasına yönlendiriliyorsunuz.';
  window.location.assign(MODES[loginMode].forgotUrl);
 }
});
$('#forgot').addEventListener('click', () => {
 if (remember.checked) localStorage.setItem(rememberKey(), email.value.trim());
});
// muhasebem.net.tr bağlantısı uygulamanın içinde değil, telefonun tarayıcısında açılır.
document.querySelectorAll('a.site-link').forEach((a) => a.addEventListener('click', (event) => {
 if (window.MuhasebemLogin && typeof window.MuhasebemLogin.openSite === 'function') {
  event.preventDefault();
  window.MuhasebemLogin.openSite();
 }
}));

// İlk açılış: kayıtlı biyometrik hesap varsa "Tekrar hoş geldiniz" ekranı (status olayıyla açılır).
const last = readLastAccount();
if (last) loginMode = last.mode;
setMode(loginMode);
email.addEventListener('input', () => { $('#view-login').dataset.started = '1'; });

// Android FCM registration: never persist or print the device token.
// Delivery requires a configured Firebase project and authenticated server endpoint.
async function initializePushNotifications() {
 if (!Capacitor.isNativePlatform()) return;
 // Android: google-services.json (Firebase) yoksa bildirim kaydı denenmez.
 if (window.MuhasebemPush && typeof window.MuhasebemPush.isConfigured === 'function' && !window.MuhasebemPush.isConfigured()) return;
 try {
  await PushNotifications.addListener('registration', ({ value }) => {
   // A token is issued only after Firebase is configured; do not expose it in logs.
   window.dispatchEvent(new CustomEvent('muhasebem:push-token', { detail: { token: value } }));
  });
  await PushNotifications.addListener('registrationError', () => {
   $('#note').textContent = 'Bildirim kaydı şu anda kullanılamıyor.';
  });
  await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
   // Never navigate to arbitrary URLs from untrusted notification payloads.
   window.dispatchEvent(new CustomEvent('muhasebem:notification-opened', { detail: { id: notification?.id || null } }));
  });
  let permission = await PushNotifications.checkPermissions();
  if (permission.receive === 'prompt') permission = await PushNotifications.requestPermissions();
  if (permission.receive === 'granted') await PushNotifications.register();
 } catch (_) {
  $('#note').textContent = 'Bildirim servisi henüz yapılandırılmadı.';
 }
}
initializePushNotifications();

// Muhasebem web paneli en az Chrome 107 tabanlı WebView (iOS 16) gerektirir (Vite 7 varsayılan derleme hedefi).
// Eski sistem bileşeninde giriş sonrası panel açılmaz; kullanıcıyı önceden uyar ve güncelleme yolunu göster.
const MIN_ANDROID_WEBVIEW = 107;
const MIN_IOS = 16;
function outdatedEngine(ua) {
 const android = /Android/i.test(ua) && ua.match(/Chrome\/(\d+)/);
 if (android && Number(android[1]) < MIN_ANDROID_WEBVIEW) return { platform: 'android', version: Number(android[1]) };
 const ios = /(iPhone|iPad|iPod)/.test(ua) && ua.match(/OS (\d+)_/);
 if (ios && Number(ios[1]) < MIN_IOS) return { platform: 'ios', version: Number(ios[1]) };
 return null;
}
const outdated = outdatedEngine(navigator.userAgent || '');
if (outdated) {
 const box = document.createElement('div');
 box.id = 'engine-warning';
 box.className = 'engine-warning';
 box.setAttribute('role', 'alert');
 box.innerHTML = outdated.platform === 'android'
  ? `<strong>Sistem bileşeni güncel değil</strong><p>Cihazınızdaki <b>Android System WebView</b> sürümü (${outdated.version}) Muhasebem için eski. Lütfen Google Play'den <b>Android System WebView</b> ve <b>Google Chrome</b>'u güncelleyip uygulamayı yeniden açın.</p><a href="https://play.google.com/store/apps/details?id=com.google.android.webview">Google Play'de güncelle</a>`
  : `<strong>iOS sürümü eski</strong><p>Muhasebem en az iOS ${MIN_IOS} gerektirir (cihazınız iOS ${outdated.version}). Ayarlar → Genel → Yazılım Güncelleme bölümünden güncelleyin.</p>`;
 showView('login');
 const card = $('#login-form');
 card.insertBefore(box, card.firstChild);
 $('.submit').disabled = true;
 $('#biometric-fill').disabled = true;
 window.addEventListener('muhasebem:biometric-status', () => { showView('login'); $('#biometric-fill').disabled = true; });
}
