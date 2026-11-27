import { defineConfig } from 'vite';

// Giriş ekranı eski Android WebView sürümlerinde de çalışmalı ki güncelleme uyarısı gösterilebilsin
// (minSdk 24 / Android 7). Varsayılan hedef (Chrome 107+) eski cihazda sözdizimi hatasıyla boş ekran bırakır.
export default defineConfig({
  build: { target: 'es2017' },
});
