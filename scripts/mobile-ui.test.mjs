import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8').replace(/^import .*?;\s*$/gm,'');
function boot(userAgent, setup) {
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
    url: 'https://muhasebem.net.tr/', runScripts: 'outside-only'
  });
  if (userAgent) Object.defineProperty(dom.window.navigator, 'userAgent', { value: userAgent });
  dom.window.Capacitor = { isNativePlatform: () => false, getPlatform: () => 'web' };
  dom.window.PushNotifications = {};
  if (setup) setup(dom.window);
  dom.window.eval(source);
  return dom.window;
}
const $ = (w, s) => w.document.querySelector(s);
const submit = (w) => $(w, '#login-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
test('iOS keeps account login and a non-interactive site label without registration links', () => {
  const w = boot(null, (win) => {
    win.Capacitor.getPlatform = () => 'ios';
    nativeBridge(win);
  });
  for (const mode of ['#mode-business', '#mode-boss', '#go-office']) {
    $(w, mode).click();
    assert.equal($(w, '#signup'), null);
    assert.ok($(w, '#forgot').href.endsWith('/giris'));
    assert.equal($(w, '#submit').disabled, false);
  }
  for (const view of ['#view-login', '#view-welcome']) {
    const footer = $(w, `${view} .site-link`);
    assert.equal(footer.tagName, 'SPAN');
    assert.equal(footer.textContent, 'muhasebem.net.tr');
    footer.click();
  }
  assert.ok(!w.calls.some(([action]) => action === 'site'));
  w.close();
});
test('iOS WebView removes hosted registration links and leaves password recovery available', async () => {
  const swift = readFileSync(new URL('../ios/App/App/MainViewController.swift', import.meta.url), 'utf8');
  const [, bridge] = swift.match(/private static let bridgeScript = """\n([\s\S]*?)\n\s*"""/);
  const { window: w } = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://muhasebem.net.tr/app/giris', runScripts: 'outside-only'
  });
  const actions = [];
  w.webkit = { messageHandlers: { muhasebem: { postMessage: (data) => actions.push(data.action) } } };
  w.eval(bridge);
  w.document.body.innerHTML = '<a href="/kayit">İşletme</a><a href="/app/mali-musavir/kayit?source=login">Büro</a><button>Parolamı unuttum</button>';
  await Promise.resolve();
  assert.equal(w.document.querySelectorAll('a').length, 0);
  assert.equal(w.document.querySelector('button').textContent, 'Parolamı unuttum');
  w.history.pushState({}, '', '/app/mali-musavir/kayit');
  await new Promise((resolve) => w.setTimeout(resolve, 0));
  assert.ok(actions.includes('registrationPage'));
  w.close();
});
function nativeBridge(w, statusDetail) {
  w.calls = [];
  w.MuhasebemLogin = { login: (...a) => w.calls.push(['login', ...a]), enrollNextLogin: (m) => w.calls.push(['enroll', m]), openSite: () => w.calls.push(['site']) };
  w.MuhasebemBiometric = {
    status: (m) => { w.calls.push(['status', m]); if (statusDetail) w.dispatchEvent(new w.CustomEvent('muhasebem:biometric-status', { detail: statusDetail(m) })); },
    fill: (m) => w.calls.push(['fill', m]), remove: () => {}
  };
}

test('business login renders İşletme / Yapay Zeka Patron Raporu tabs, labels and site link', () => {
  const w = boot();
  assert.match($(w, '#login-title').textContent, /İşletme Girişi/);
  const tabs = [...w.document.querySelectorAll('.mode-switch button')].map((b) => b.innerHTML.replace(/<br>/g, ' ').replace(/\s+/g, ' ').trim());
  assert.deepEqual(tabs, ['İşletme', 'Yapay Zeka Patron Raporu']);
  assert.equal($(w, '#mode-business').getAttribute('aria-pressed'), 'true');
  assert.equal($(w, '#mode-boss').getAttribute('aria-pressed'), 'false');
  assert.equal($(w, 'label[for=email]').textContent, 'E-posta');
  assert.equal($(w, 'label[for=password]').textContent, 'Şifre');
  assert.equal($(w, '#password').type, 'password');
  assert.equal($(w, '#view-welcome').hidden, true);
  assert.equal($(w, '#office-link').hidden, false);
  assert.match($(w, '#office-link').textContent, /Mali müşavir misiniz\?/);
  const links = [...w.document.querySelectorAll('#view-login .site-link')];
  assert.equal(links.length, 1);
  assert.equal(links[0].href, 'https://muhasebem.net.tr/');
  assert.equal(links[0].textContent, 'muhasebem.net.tr');
  w.close();
});
test('boss tab changes submit label and sends boss mode to native login', () => {
  const w = boot(null, (win) => nativeBridge(win));
  $(w, '#mode-boss').click();
  assert.equal($(w, '#mode-boss').getAttribute('aria-pressed'), 'true');
  assert.equal($(w, '#submit').textContent, 'Yapay Zeka Patron Raporuna giriş yap');
  assert.equal($(w, '#signup').href, 'https://muhasebem.net.tr/kayit');
  $(w, '#email').value = 'patron@firma.com';
  $(w, '#password').value = 'temporary-test-value';
  submit(w);
  assert.deepEqual(w.calls.at(-1), ['login', 'patron@firma.com', 'temporary-test-value', 'boss']);
  w.close();
});
test('accountant login is a separate screen without tabs; return to business works', () => {
  const w = boot();
  $(w, '#go-office').click();
  assert.equal($(w, '#mode-switch').hidden, true);
  assert.equal($(w, '#login-title').className, 'office-title');
  assert.match($(w, '#login-title').textContent, /Mali Müşavir Girişi/);
  assert.match($(w, '#submit').textContent, /Mali müşavir/);
  assert.equal($(w, '#signup').href, 'https://muhasebem.net.tr/app/mali-musavir/kayit');
  assert.equal($(w, '#forgot').href, 'https://muhasebem.net.tr/app/mali-musavir/giris');
  assert.equal($(w, '#office-link').hidden, true);
  assert.equal($(w, '#business-link').hidden, false);
  $(w, '#go-business').click();
  assert.equal($(w, '#mode-switch').hidden, false);
  assert.match($(w, '#login-title').textContent, /İşletme Girişi/);
  assert.equal($(w, '#signup').href, 'https://muhasebem.net.tr/kayit');
  w.close();
});
test('password visibility toggle works', () => {
  const w = boot();
  const p = $(w, '#password');
  $(w, '#toggle-password').click();
  assert.equal(p.type, 'text');
  $(w, '#toggle-password').click();
  assert.equal(p.type, 'password');
  w.close();
});
test('remember-me stores email but not password; business mode sent to native login', () => {
  const w = boot(null, (win) => nativeBridge(win));
  $(w, '#email').value = 'tester@example.com';
  $(w, '#password').value = 'temporary-test-value';
  $(w, '#remember').checked = true;
  submit(w);
  assert.deepEqual(w.calls.at(-1), ['login', 'tester@example.com', 'temporary-test-value', 'business']);
  assert.equal($(w, '#password').value, '');
  assert.equal(w.localStorage.getItem('muhasebem.remember.business.email'), 'tester@example.com');
  assert.doesNotMatch(JSON.stringify(w.localStorage), /temporary-test-value/);
  w.close();
});
test('accountant login calls secure handler with office mode', () => {
  const w = boot(null, (win) => nativeBridge(win));
  $(w, '#go-office').click();
  $(w, '#email').value = 'mm@example.com';
  $(w, '#password').value = 'temporary-test-value';
  submit(w);
  assert.deepEqual(w.calls.at(-1), ['login', 'mm@example.com', 'temporary-test-value', 'office']);
  w.close();
});
test('switching mode clears password and isolates remembered emails', () => {
  const w = boot(null, (win) => {
    win.localStorage.setItem('muhasebem.remember.business.email', 'firma@example.com');
    win.localStorage.setItem('muhasebem.remember.office.email', 'buro@example.com');
  });
  assert.equal($(w, '#email').value, 'firma@example.com');
  $(w, '#password').value = 'temporary-test-value';
  $(w, '#go-office').click();
  assert.equal($(w, '#password').value, '');
  assert.equal($(w, '#email').value, 'buro@example.com');
  $(w, '#go-business').click();
  assert.equal($(w, '#email').value, 'firma@example.com');
  w.close();
});
test('unchecking remember me removes stored email', () => {
  const w = boot(null, (win) => { nativeBridge(win); win.localStorage.setItem('muhasebem.remember.business.email', 'x@example.com'); });
  $(w, '#remember').checked = false;
  $(w, '#password').value = 'temporary-test-value';
  submit(w);
  assert.equal(w.localStorage.getItem('muhasebem.remember.business.email'), null);
  w.close();
});
test('empty fields are not submitted', () => {
  const w = boot(null, (win) => nativeBridge(win));
  submit(w);
  assert.equal(w.calls.filter((c) => c[0] === 'login').length, 0);
  assert.match($(w, '#note').textContent, /E-posta ve şifrenizi girin/);
  w.close();
});
test('enabling biometric stores account email (never password) and requests enrollment', () => {
  const w = boot(null, (win) => nativeBridge(win, (m) => `available:empty:${m}`));
  $(w, '#email').value = 'tester@example.com';
  $(w, '#password').value = 'temporary-test-value';
  $(w, '#enable-biometric').checked = true;
  submit(w);
  assert.deepEqual(JSON.parse(w.localStorage.getItem('muhasebem.biometric.account')), { mode: 'business', email: 'tester@example.com' });
  assert.ok(w.calls.some((c) => c[0] === 'enroll' && c[1] === 'business'));
  assert.doesNotMatch(JSON.stringify(w.localStorage), /temporary-test-value/);
  w.close();
});
test('saved biometric account opens welcome screen and logs in after fingerprint', () => {
  const w = boot(null, (win) => {
    win.localStorage.setItem('muhasebem.biometric.account', JSON.stringify({ mode: 'office', email: 'ayse.yilmaz@buro.com' }));
    nativeBridge(win, (m) => `available:saved:${m}`);
  });
  assert.equal($(w, '#view-welcome').hidden, false);
  assert.equal($(w, '#view-login').hidden, true);
  assert.equal($(w, '#welcome-email').textContent, 'ayse.yilmaz@buro.com');
  assert.equal($(w, '#welcome-avatar').textContent, 'AY');
  assert.match($(w, '#welcome-mode').textContent, /Mali müşavir/);
  assert.equal($(w, '#view-welcome .site-link').href, 'https://muhasebem.net.tr/');
  $(w, '#welcome-bio').click();
  assert.deepEqual(w.calls.at(-1), ['fill', 'office']);
  w.dispatchEvent(new w.CustomEvent('muhasebem:biometric-filled', { detail: { email: 'ayse.yilmaz@buro.com', password: 'temporary-test-value' } }));
  assert.deepEqual(w.calls.at(-1), ['login', 'ayse.yilmaz@buro.com', 'temporary-test-value', 'office']);
  w.close();
});
test('saved boss biometric account welcomes with Patron label and logs in as boss', () => {
  const w = boot(null, (win) => {
    win.localStorage.setItem('muhasebem.biometric.account', JSON.stringify({ mode: 'boss', email: 'patron@firma.com' }));
    nativeBridge(win, (m) => `available:saved:${m}`);
  });
  assert.equal($(w, '#view-welcome').hidden, false);
  assert.match($(w, '#welcome-mode').textContent, /Yapay Zeka Patron Raporu/);
  $(w, '#welcome-bio').click();
  assert.deepEqual(w.calls.at(-1), ['fill', 'boss']);
  w.dispatchEvent(new w.CustomEvent('muhasebem:biometric-filled', { detail: { email: 'patron@firma.com', password: 'temporary-test-value' } }));
  assert.deepEqual(w.calls.at(-1), ['login', 'patron@firma.com', 'temporary-test-value', 'boss']);
  w.close();
});
test('welcome: password login keeps email, other account clears it, welcome does not reappear', () => {
  const setup = (win) => {
    win.localStorage.setItem('muhasebem.biometric.account', JSON.stringify({ mode: 'business', email: 'a@firma.com' }));
    nativeBridge(win, (m) => `available:saved:${m}`);
  };
  let w = boot(null, setup);
  $(w, '#welcome-password').click();
  assert.equal($(w, '#view-login').hidden, false);
  assert.equal($(w, '#email').value, 'a@firma.com');
  $(w, '#mode-boss').click(); $(w, '#mode-business').click();
  assert.equal($(w, '#view-welcome').hidden, true);
  w.close();
  w = boot(null, setup);
  $(w, '#welcome-other').click();
  assert.equal($(w, '#view-login').hidden, false);
  assert.equal($(w, '#email').value, '');
  w.close();
});
test('welcome is not shown when biometric is unavailable or not saved', () => {
  const w = boot(null, (win) => {
    win.localStorage.setItem('muhasebem.biometric.account', JSON.stringify({ mode: 'business', email: 'a@firma.com' }));
    nativeBridge(win, (m) => `available:empty:${m}`);
  });
  assert.equal($(w, '#view-welcome').hidden, true);
  assert.equal($(w, '#view-login').hidden, false);
  w.close();
});
test('site link opens through native bridge (external browser) when available', () => {
  const w = boot(null, (win) => nativeBridge(win));
  const ev = new w.MouseEvent('click', { bubbles: true, cancelable: true });
  $(w, '#view-login .site-link').dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, true);
  assert.deepEqual(w.calls.at(-1), ['site']);
  w.close();
});
test('login form has accessible fields and submit control', () => {
  const w = boot();
  assert.equal($(w, '#email').getAttribute('autocomplete'), 'username');
  assert.equal($(w, '#password').getAttribute('autocomplete'), 'current-password');
  assert.equal($(w, '#submit').getAttribute('type'), 'submit');
  assert.ok($(w, '#toggle-password').getAttribute('aria-label'));
  assert.ok($(w, '#welcome-bio').getAttribute('aria-label'));
  w.close();
});
test('password reset and signup links use HTTPS site', () => {
  const w = boot();
  assert.match($(w, '#forgot').href, /^https:\/\/muhasebem\.net\.tr\//);
  assert.match($(w, '#signup').href, /^https:\/\/muhasebem\.net\.tr\//);
  w.close();
});

const OLD_ANDROID = 'Mozilla/5.0 (Linux; Android 9; sdk_gphone) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/66.0.3359.158 Mobile Safari/537.36';
const NEW_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.58 Mobile Safari/537.36';
const OLD_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
test('outdated Android WebView shows update warning and blocks login', () => {
  const w = boot(OLD_ANDROID);
  const warn = $(w, '#engine-warning');
  assert.ok(warn);
  assert.match(warn.textContent, /Android System WebView/);
  assert.match(warn.textContent, /66/);
  assert.match(warn.querySelector('a').href, /^https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.google\.android\.webview$/);
  assert.equal($(w, '.submit').disabled, true);
  w.close();
});
test('current Android WebView shows no warning', () => {
  const w = boot(NEW_ANDROID);
  assert.equal($(w, '#engine-warning'), null);
  assert.equal($(w, '.submit').disabled, false);
  w.close();
});
test('outdated iOS shows update warning', () => {
  const w = boot(OLD_IOS);
  assert.match($(w, '#engine-warning').textContent, /iOS 16/);
  w.close();
});
