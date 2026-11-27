import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const config = JSON.parse(read('../capacitor.config.json'));
const gradle = read('../android/app/build.gradle');
const vars = read('../android/variables.gradle');
const manifest = read('../android/app/src/main/AndroidManifest.xml');
const activity = read('../android/app/src/main/java/muhasebem/net/tr/MainActivity.java');
const source = read('../src/main.js');
test('Google Play application ID matches Android and Capacitor', () => {
  assert.equal(config.appId, 'muhasebem.net.tr');
  assert.match(gradle, /applicationId\s+"muhasebem\.net\.tr"/);
});
test('Android versions and SDK levels are valid', () => {
  assert.match(gradle, /versionCode\s+\d+/);
  assert.match(gradle, /versionName\s+"[^"]+"/);
  assert.match(vars, /minSdkVersion\s*=\s*24/);
  assert.match(vars, /targetSdkVersion\s*=\s*36/);
});
test('Android networking, notifications and exported launcher configured', () => {
  assert.match(manifest, /android\.permission\.INTERNET/);
  assert.match(manifest, /android\.permission\.POST_NOTIFICATIONS/);
  assert.match(manifest, /\.MuhasebemMessagingService/);
  assert.match(manifest, /android:exported="true"/);
  assert.match(manifest, /android\.intent\.category\.LAUNCHER/);
});
test('App uses HTTPS and navigation is scoped', () => {
  assert.equal(config.server.androidScheme, 'https');
  assert.deepEqual(config.server.allowNavigation, ['muhasebem.net.tr']);
  assert.match(source, /https:\/\/muhasebem\.net\.tr/);
});
test('Login offers business, boss and accountant modes without storing passwords', () => {
  assert.match(source, /İşletme Girişi/);
  assert.match(source, /Yapay Zeka Patron Raporu/);
  assert.match(source, /Mali Müşavir Girişi/);
  assert.match(source, /class="site-link" href="\$\{SITE_URL\}"/);
  assert.match(source, /autocomplete="current-password"/);
  assert.doesNotMatch(source, /localStorage\.setItem\([^\n]*password/i);
  assert.match(source, /window\.location\.assign/);
});
test('Native bridge knows all three login modes and the patron entry', () => {
  assert.match(activity, /"boss"\.equals\(mode\)/);
  assert.match(activity, /app\/giris\?tab=patron/);
  assert.match(activity, /app\/patron/);
  assert.match(activity, /openSite/);
  assert.match(activity, /firebaseConfigured\(\)/);
});
test('Built web assets exist', () => {
  assert.ok(existsSync(new URL('../dist/index.html', import.meta.url)));
});
