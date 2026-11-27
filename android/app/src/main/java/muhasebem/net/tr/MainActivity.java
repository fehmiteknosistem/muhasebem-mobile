package muhasebem.net.tr;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.ProgressBar;
import android.view.Gravity;
import android.view.View;
import android.graphics.Color;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Locale;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.nio.charset.StandardCharsets;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;

/**
 * Muhasebem Android kabuğu. Yerel giriş ekranı (assets/public) + muhasebem.net.tr web uygulaması.
 * Köprüler: MuhasebemLogin (otomatik giriş, siteyi tarayıcıda aç), MuhasebemBiometric (Keystore korumalı kayıtlı giriş),
 * MuhasebemPdf (yalnızca PDF kaydetme), MuhasebemPush (FCM token, yalnızca güvenilir sayfada).
 * Giriş türleri: business (İşletme), boss (Yapay Zeka Patron Raporu → /app/patron), office (Mali müşavir).
 */
public class MainActivity extends BridgeActivity {
    private static final String BIO_ALIAS = "muhasebem.biometric.v1";
    private static final String REMOTE = "https://muhasebem.net.tr/";
    private String enrollmentEmail, enrollmentPassword, enrollmentMode;
    private boolean enrollmentRequested = false;

    private static boolean validMode(String mode) {
        return "business".equals(mode) || "boss".equals(mode) || "office".equals(mode);
    }
    private static String loginUrl(String mode) {
        if ("office".equals(mode)) return REMOTE + "app/mali-musavir/giris";
        if ("boss".equals(mode)) return REMOTE + "app/giris?tab=patron";
        return REMOTE + "app/giris";
    }
    private static boolean isRemoteLogin(String url) {
        return url != null && (url.startsWith(REMOTE + "app/giris") || url.startsWith(REMOTE + "app/mali-musavir/giris"));
    }
    private boolean biometricReady() {
        return BiometricManager.from(this).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
    }
    private boolean isLocalLogin() {
        if (bridge == null || bridge.getWebView() == null) return false;
        String url = bridge.getWebView().getUrl();
        return url != null && (url.startsWith("https://localhost/") || url.startsWith("http://localhost/"));
    }
    private SecretKey biometricKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(BIO_ALIAS)) return ((KeyStore.SecretKeyEntry) store.getEntry(BIO_ALIAS, null)).getSecretKey();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        KeyGenParameterSpec.Builder builder = new KeyGenParameterSpec.Builder(BIO_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setUserAuthenticationRequired(true);
        if (Build.VERSION.SDK_INT >= 30) builder.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
        else builder.setUserAuthenticationValidityDurationSeconds(-1);
        generator.init(builder.build());
        return generator.generateKey();
    }
    private void sendBiometric(String event, String data) {
        if (!isLocalLogin()) return;
        bridge.getWebView().evaluateJavascript("window.dispatchEvent(new CustomEvent(" +
            org.json.JSONObject.quote(event) + ",{detail:" + org.json.JSONObject.quote(data) + "}));", null);
    }
    private void biometricPrompt(String mode, boolean enrolling) {
        if (!isLocalLogin() && !enrolling) return;
        if (!biometricReady()) { sendBiometric("muhasebem:biometric-error", "Bu cihazda güvenli biyometrik doğrulama kullanılamıyor."); return; }
        try {
            android.content.SharedPreferences prefs = getSharedPreferences("muhasebem.biometric", MODE_PRIVATE);
            if (!enrolling && !prefs.contains(mode + ".payload")) {
                sendBiometric("muhasebem:biometric-error", "Bu giriş türü için önce biyometrik kaydı etkinleştirin."); return;
            }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            if (enrolling) cipher.init(Cipher.ENCRYPT_MODE, biometricKey());
            else cipher.init(Cipher.DECRYPT_MODE, biometricKey(),
                new GCMParameterSpec(128, Base64.decode(prefs.getString(mode + ".iv", ""), Base64.NO_WRAP)));
            BiometricPrompt prompt = new BiometricPrompt(this, ContextCompat.getMainExecutor(this),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        super.onAuthenticationSucceeded(result);
                        try {
                            Cipher unlocked = result.getCryptoObject().getCipher();
                            if (enrolling) {
                                if (!enrollmentRequested || !mode.equals(enrollmentMode)) return;
                                org.json.JSONObject payload = new org.json.JSONObject();
                                payload.put("email", enrollmentEmail); payload.put("password", enrollmentPassword);
                                byte[] bytes = unlocked.doFinal(payload.toString().getBytes(StandardCharsets.UTF_8));
                                prefs.edit().putString(mode + ".payload", Base64.encodeToString(bytes, Base64.NO_WRAP))
                                    .putString(mode + ".iv", Base64.encodeToString(unlocked.getIV(), Base64.NO_WRAP)).apply();
                                enrollmentRequested = false; enrollmentEmail = null; enrollmentPassword = null; enrollmentMode = null;
                                sendBiometric("muhasebem:biometric-saved", mode);
                            } else {
                                byte[] bytes = unlocked.doFinal(Base64.decode(prefs.getString(mode + ".payload", ""), Base64.NO_WRAP));
                                org.json.JSONObject payload = new org.json.JSONObject(new String(bytes, StandardCharsets.UTF_8));
                                if (isLocalLogin()) bridge.getWebView().evaluateJavascript(
                                    "window.dispatchEvent(new CustomEvent('muhasebem:biometric-filled',{detail:" +
                                    payload.toString() + "}));", null);
                            }
                        } catch (Exception e) { sendBiometric("muhasebem:biometric-error", "Biyometrik kayıt açılamadı. Normal giriş yapın."); }
                    }
                    @Override public void onAuthenticationError(int code, CharSequence message) {
                        super.onAuthenticationError(code, message);
                        if (enrolling) { enrollmentRequested = false; enrollmentEmail = null; enrollmentPassword = null; enrollmentMode = null; }
                        sendBiometric("muhasebem:biometric-error", "Biyometrik doğrulama tamamlanmadı.");
                    }
                });
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle("Muhasebem güvenli giriş")
                .setSubtitle(enrolling ? "Giriş bilgilerini bu cihaza güvenle kaydet" : "Kayıtlı giriş bilgilerini doldur")
                .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                .setNegativeButtonText("İptal").build();
            prompt.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
        } catch (Exception e) { sendBiometric("muhasebem:biometric-error", "Biyometrik doğrulama başlatılamadı."); }
    }
    private void completeSuccessfulLogin() {
        enteredAuthenticatedApp = true;
        if (enrollmentRequested && enrollmentEmail != null && enrollmentPassword != null && enrollmentMode != null) {
            biometricPrompt(enrollmentMode, true);
        }
        hideLoginCover();
    }
    private final class BiometricBridge {
        @JavascriptInterface public void status(String mode) {
            runOnUiThread(() -> {
                if (!isLocalLogin() || !validMode(mode)) return;
                boolean saved = getSharedPreferences("muhasebem.biometric", MODE_PRIVATE).contains(mode + ".payload");
                sendBiometric("muhasebem:biometric-status", (biometricReady() ? "available:" : "unavailable:") + (saved ? "saved" : "empty") + ":" + mode);
            });
        }
        @JavascriptInterface public void fill(String mode) {
            runOnUiThread(() -> { if (validMode(mode) && isLocalLogin()) biometricPrompt(mode, false); });
        }
        @JavascriptInterface public void remove(String mode) {
            runOnUiThread(() -> {
                if (!isLocalLogin() || !validMode(mode)) return;
                getSharedPreferences("muhasebem.biometric", MODE_PRIVATE).edit().remove(mode + ".payload").remove(mode + ".iv").apply();
                sendBiometric("muhasebem:biometric-saved", mode);
            });
        }
    }
    private String pendingEmail;
    private String pendingPassword;
    private boolean loginAttempted = false;
    private boolean enteredAuthenticatedApp = false;
    private View loginCover;
    private int loginWatchGeneration = 0;
    private int topSafeInset = 0;
    private int bottomSafeInset = 0;
    private boolean sessionProbe = false;
    private boolean sessionProbeDone = false;
    private static final String SESSION_PREF = "muhasebem.session";
    private void clearSessionPreference() {
        getSharedPreferences(SESSION_PREF, MODE_PRIVATE).edit().remove("lastMode").apply();
    }
    private void rememberSession(String url) {
        String mode = url.contains("/app/mali-musavir/") ? "office" : (url.contains("/app/patron") ? "boss" : "business");
        getSharedPreferences(SESSION_PREF, MODE_PRIVATE).edit().putString("lastMode", mode).apply();
    }
    private void probeSessionIfRemembered(WebView view) {
        if (sessionProbeDone) return;
        sessionProbeDone = true;
        String mode = getSharedPreferences(SESSION_PREF, MODE_PRIVATE).getString("lastMode", "");
        if (!validMode(mode)) return;
        sessionProbe = true;
        showLoginCover();
        view.loadUrl("office".equals(mode) ? REMOTE + "app/mali-musavir/dashboard" : ("boss".equals(mode) ? REMOTE + "app/patron" : REMOTE + "app/"));
        view.postDelayed(() -> {
            if (sessionProbe) { sessionProbe = false; hideLoginCover(); view.loadUrl(bridge.getLocalUrl()); }
        }, 7000);
    }
    private static final String MODAL_BOTTOM_HOOK =
      "(function(){var id='muhasebem-modal-safe';if(document.getElementById(id))return;" +
      "var s=document.createElement('style');s.id=id;s.textContent='" +
      "@media(max-width:1023px){" +
      ".mobile-bottom-nav{position:fixed!important;bottom:0!important;z-index:30!important;height:auto!important;min-height:0!important;max-height:92px!important;padding:7px 4px 9px!important;align-content:center!important;align-items:center!important;}" +
      ".mobile-bottom-nav .dock-item{min-height:62px!important;height:62px!important;padding:2px 0!important;}" +
      "body:has(.mobile-bottom-nav){padding-bottom:0!important;}" +
      ".app-modal{top:0!important;bottom:0!important;max-height:100%!important;z-index:90!important;}" +
      ".app-modal>div[role=dialog]{max-height:calc(100dvh - 12px)!important;display:flex!important;flex-direction:column!important;overflow:hidden!important;}" +
      ".app-modal-body{overflow-y:auto!important;flex:1 1 auto!important;min-height:0!important;}" +
      ".app-modal-footer{position:relative!important;bottom:auto!important;flex-shrink:0!important;padding-bottom:16px!important;}" +
      "}" +
      ".app-modal-footer{padding-bottom:calc(12px + env(safe-area-inset-bottom,0px))!important;}" +
      ".app-modal [class*=overflow-y-auto]{overscroll-behavior:contain;}" +
      "';document.head.appendChild(s);})();";
    private static final String OFFICE_BOTTOM_HOOK =
      "(function(){var id='muhasebem-office-bottom-safe';if(document.getElementById(id))return;" +
      "var s=document.createElement('style');s.id=id;s.textContent='" +
      "@media(max-width:1023px){" +
      ".office-shell aside{height:100%!important;max-height:100%!important;bottom:0!important;width:224px!important;max-width:78vw!important;padding-bottom:0!important;border-bottom-right-radius:0!important;overflow:hidden!important;background:#fff!important;}" +
      ".office-shell aside nav{flex:0 1 auto!important;min-height:0!important;max-height:calc(100dvh - 90px)!important;overflow-y:auto!important;padding-bottom:6px!important;}" +
      ".office-shell aside nav a,.office-shell aside nav button{gap:9px!important;padding-left:9px!important;padding-right:7px!important;}" +
      "}" +
      "';document.head.appendChild(s);})();";
    private void applySafeInset(WebView view, String url) {
        if (url == null) return;
        boolean remote = url.startsWith(REMOTE);
        int inset = remote ? topSafeInset : 0;
        // WebView padding does not reliably move HTML content out of display cutouts.
        // Move and resize the entire WebView viewport instead.
        ViewGroup.LayoutParams raw = view.getLayoutParams();
        if (raw instanceof ViewGroup.MarginLayoutParams) {
            ViewGroup.MarginLayoutParams params = (ViewGroup.MarginLayoutParams) raw;
            if (params.topMargin != inset || params.bottomMargin != (remote ? bottomSafeInset : 0)) {
                params.topMargin = inset;
                params.bottomMargin = remote ? bottomSafeInset : 0;
                view.setLayoutParams(params);
            }
        }
    }
    private void watchLoginResult(WebView view, int generation, int attempt) {
        if (generation != loginWatchGeneration || loginCover == null || loginCover.getVisibility() != View.VISIBLE) return;
        view.evaluateJavascript("(function(){var p=location.pathname; if(!location.host.endsWith('muhasebem.net.tr'))return 'waiting';if(p.startsWith('/app/') && p!='/app/giris' && p!='/app/mali-musavir/giris')return 'ready';if(document.querySelector('[role=alert],.text-red-600,.text-red-500') && document.querySelector('input[type=password]'))return 'error';return 'waiting';})()", result -> {
            if (generation != loginWatchGeneration) return;
            if ("\"ready\"".equals(result)) { rememberSession(view.getUrl() == null ? "" : view.getUrl()); completeSuccessfulLogin(); }
            else if ("\"error\"".equals(result)) { hideLoginCover(); }
            else if (attempt < 80) view.postDelayed(() -> watchLoginResult(view, generation, attempt + 1), 100);
            else hideLoginCover();
        });
    }
    private void showLoginCover() {
        if (loginCover != null) loginCover.setVisibility(View.VISIBLE);
    }
    private void hideLoginCover() {
        if (loginCover != null) loginCover.setVisibility(View.GONE);
    }
    private final class LoginBridge {
        @JavascriptInterface public void enrollNextLogin(String mode) {
            runOnUiThread(() -> {
                if (isLocalLogin() && biometricReady() && validMode(mode)) {
                    enrollmentRequested = true; enrollmentMode = mode;
                }
            });
        }
        // Giriş ekranındaki "muhasebem.net.tr" bağlantısı: sabit adres, telefonun tarayıcısında açılır.
        @JavascriptInterface public void openSite() {
            runOnUiThread(() -> {
                if (!isLocalLogin()) return;
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(REMOTE))); }
                catch (Exception e) { Toast.makeText(MainActivity.this, "Tarayıcı açılamadı", Toast.LENGTH_SHORT).show(); }
            });
        }
        @JavascriptInterface public void login(String email, String password, String mode) {
            runOnUiThread(() -> {
                if (bridge == null || bridge.getWebView() == null) return;
                if (!isLocalLogin() || !validMode(mode)) return;
                if (email == null || password == null || email.length() > 254 || password.length() > 1024) return;
                pendingEmail = email; pendingPassword = password; loginAttempted = false;
                // Enrollment is only finalized after the remote authenticated page is reached.
                if (enrollmentRequested && mode.equals(enrollmentMode)) {
                    enrollmentEmail = email; enrollmentPassword = password;
                } else { enrollmentRequested = false; enrollmentEmail = null; enrollmentPassword = null; enrollmentMode = null; }
                sessionProbe = false;
                showLoginCover();
                int generation = ++loginWatchGeneration;
                bridge.getWebView().postDelayed(() -> watchLoginResult(bridge.getWebView(), generation, 0), 100);
                // Failed credentials or network issues must not leave the UI blocked.
                bridge.getWebView().postDelayed(() -> { if (loginCover != null && loginCover.getVisibility() == View.VISIBLE) hideLoginCover(); }, 10000);
                bridge.getWebView().loadUrl(loginUrl(mode));
            });
        }
    }
    private void submitPendingLogin(WebView view, int tries) {
        if (pendingEmail == null || pendingPassword == null || loginAttempted || tries > 40) return;
        String js = "(function(){var email=document.querySelector('input[type=email]');" +
          "var pass=document.querySelector('input[type=password]');" +
          "if(!email||!pass)return false;" +
          "var set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;" +
          "set.call(email," + org.json.JSONObject.quote(pendingEmail) + ");email.dispatchEvent(new Event('input',{bubbles:true}));" +
          "set.call(pass," + org.json.JSONObject.quote(pendingPassword) + ");pass.dispatchEvent(new Event('input',{bubbles:true}));" +
          "var form=pass.closest('form');if(!form)return false;" +
          "var button=form.querySelector('button[type=submit],button:not([type])');" +
          "if(button)button.click();else form.requestSubmit();return true;})()";
        view.evaluateJavascript(js, result -> {
            if ("true".equals(result)) {
                loginAttempted = true; pendingEmail = null; pendingPassword = null;
            } else if (tries < 40) {
                view.postDelayed(() -> submitPendingLogin(view, tries + 1), 100);
            } else { pendingEmail = null; pendingPassword = null; hideLoginCover(); }
        });
    }

    private static final String BACK_HOOK =
        "(function(){if(window.__muhasebemBackInstalled)return;window.__muhasebemBackInstalled=true;" +
        "window.__muhasebemGoBack=function(){var path=location.pathname;" +
        "if(path==='/app/giris'||path==='/app/mali-musavir/giris')return false;" +
        "if(path==='/app/patron'||path.startsWith('/app/patron/'))return false;" +
        "if(!path.startsWith('/app/'))return false;" +
        "var state=history.state;var prev=state&&state.back;" +
        "if(prev&&prev!='/giris'&&prev!='/mali-musavir/giris'&&!prev.startsWith('/auth/')){history.back();return true;}" +
        "if(path.startsWith('/app/mali-musavir/')&&path!='/app/mali-musavir'&&path!='/app/mali-musavir/')" +
        "{location.assign('/app/mali-musavir');return true;}" +
        "if(path!='/app/'&&path!='/app'){location.assign('/app/');return true;}return false;};" +
        "var x=0,y=0,edge=false;document.addEventListener('touchstart',function(e){" +
        "if(e.touches.length!==1)return;var t=e.touches[0];x=t.clientX;y=t.clientY;edge=x<30;},{passive:true});" +
        "document.addEventListener('touchend',function(e){if(!edge||e.changedTouches.length!==1)return;" +
        "edge=false;var t=e.changedTouches[0],dx=t.clientX-x,dy=t.clientY-y;" +
        "if(dx>95&&Math.abs(dy)<Math.abs(dx)*0.55)window.__muhasebemGoBack();},{passive:true});" +
        "})();";
    private void navigateBack() {
        if (bridge == null || bridge.getWebView() == null) return;
        WebView view = bridge.getWebView();
        String url = view.getUrl();
        if (url != null && url.startsWith(REMOTE + "app/")) {
            view.evaluateJavascript("(function(){return window.__muhasebemGoBack?window.__muhasebemGoBack():false})()", result -> {
                if (!"true".equals(result)) {
                    if (view.canGoBack() && !enteredAuthenticatedApp) view.goBack();
                    else moveTaskToBack(true);
                }
            });
        } else if (url != null && (url.startsWith("https://localhost/") || url.startsWith("http://localhost/"))) {
            moveTaskToBack(true);
        } else if (view.canGoBack()) view.goBack();
        else moveTaskToBack(true);
    }

    // Only PDF bytes are accepted. Never expose a general filesystem writer to web content.
    private final class PdfBridge {
        @JavascriptInterface public void savePdf(String base64, String requestedName) {
            try {
                if (base64 == null || base64.length() > 28_000_000) throw new IllegalArgumentException("PDF boyutu sınırı aşıldı");
                byte[] data = Base64.decode(base64, Base64.DEFAULT);
                if (data.length < 5 || data.length > 20_000_000 || data[0] != '%' || data[1] != 'P' || data[2] != 'D' || data[3] != 'F' || data[4] != '-') {
                    throw new IllegalArgumentException("Geçersiz PDF dosyası");
                }
                String name = requestedName == null ? "fatura.pdf" : requestedName.replaceAll("[^a-zA-Z0-9._-]", "_");
                if (name.length() > 100) name = name.substring(name.length() - 100);
                if (!name.toLowerCase(Locale.ROOT).endsWith(".pdf")) name += ".pdf";
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, name);
                    values.put(MediaStore.Downloads.MIME_TYPE, "application/pdf");
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Muhasebem");
                    values.put(MediaStore.Downloads.IS_PENDING, 1);
                    android.net.Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) throw new IllegalStateException("Dosya oluşturulamadı");
                    try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                        if (out == null) throw new IllegalStateException("Dosya açılamadı");
                        out.write(data);
                    } catch (Exception e) { getContentResolver().delete(uri, null, null); throw e; }
                    values.clear(); values.put(MediaStore.Downloads.IS_PENDING, 0);
                    getContentResolver().update(uri, values, null, null);
                } else {
                    File dir = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Muhasebem");
                    if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("Klasör oluşturulamadı");
                    try (FileOutputStream out = new FileOutputStream(new File(dir, System.currentTimeMillis() + "-" + name))) { out.write(data); }
                }
                final String savedName = name;
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "PDF kaydedildi: " + savedName, Toast.LENGTH_LONG).show());
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "PDF kaydedilemedi: " + e.getMessage(), Toast.LENGTH_LONG).show());
            }
        }
    }

    private static final String PDF_HOOK = "(function(){if(window.__muhasebemPdfHook)return;window.__muhasebemPdfHook=true;" +
        "function save(url,name){if(!url||!url.startsWith('blob:'))return false;" +
        "fetch(url).then(r=>r.blob()).then(b=>{if(b.type&&!b.type.includes('pdf')&&!b.type.includes('octet-stream'))return;" +
        "var reader=new FileReader();reader.onload=()=>{var data=String(reader.result).split(',')[1];" +
        "if(data)window.MuhasebemPdf.savePdf(data,name||'fatura.pdf');};reader.readAsDataURL(b);" +
        "}).catch(e=>console.error('PDF save:',e));return true;}" +
        "var oldClick=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){" +
        "if(save(this.href,this.download))return;return oldClick.apply(this,arguments);};" +
        "document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href^=\"blob:\"]');" +
        "if(a&&save(a.href,a.download)){e.preventDefault();e.stopPropagation();}},true);" +
        "var oldOpen=window.open;window.open=function(url){if(typeof url==='string'&&save(url,'fatura.pdf'))return {closed:false,focus:function(){}};" +
        "return oldOpen.apply(window,arguments);};" +
        "})();";

    // Expose only the device's own FCM token to the trusted Muhasebem WebView origin.
    private volatile boolean trustedPushPage = false;
    private boolean firebaseConfigured() {
        try { return !com.google.firebase.FirebaseApp.getApps(this).isEmpty(); } catch (Throwable t) { return false; }
    }
    public class PushTokenBridge {
        @JavascriptInterface public String getToken() {
            // JavascriptInterface executes off the UI thread: never access WebView here.
            if (!trustedPushPage) return "";
            return getSharedPreferences("muhasebem.push", MODE_PRIVATE).getString("fcmToken", "");
        }
        /** google-services.json yoksa Firebase başlamaz; giriş ekranı bildirim kaydını hiç denemez. */
        @JavascriptInterface public boolean isConfigured() { return firebaseConfigured(); }
    }
    private void refreshPushToken() {
        if (!firebaseConfigured()) return;
        try {
            com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken()
                .addOnSuccessListener(token -> {
                    if (token != null && !token.isEmpty())
                        getSharedPreferences("muhasebem.push", MODE_PRIVATE).edit().putString("fcmToken", token).apply();
                });
        } catch (Throwable ignored) { }
    }
    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView web = bridge.getWebView();
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { navigateBack(); }
        });
        int insetId = getResources().getIdentifier("status_bar_height", "dimen", "android");
        topSafeInset = insetId > 0 ? getResources().getDimensionPixelSize(insetId) : (int) (32 * getResources().getDisplayMetrics().density);
        int navId = getResources().getIdentifier("navigation_bar_height", "dimen", "android");
        bottomSafeInset = navId > 0 ? getResources().getDimensionPixelSize(navId) : (int) (32 * getResources().getDisplayMetrics().density);
        ViewGroup root = (ViewGroup) web.getParent();
        LinearLayout cover = new LinearLayout(this);
        cover.setOrientation(LinearLayout.VERTICAL);
        cover.setGravity(Gravity.CENTER);
        cover.setBackgroundColor(Color.rgb(244, 249, 251));
        TextView title = new TextView(this);
        title.setText("Muhasebem");
        title.setTextColor(Color.rgb(16, 47, 64));
        title.setTextSize(30);
        title.setGravity(Gravity.CENTER);
        cover.addView(title);
        ProgressBar progress = new ProgressBar(this);
        LinearLayout.LayoutParams progressParams = new LinearLayout.LayoutParams(90, 90);
        progressParams.topMargin = 28;
        progressParams.gravity = Gravity.CENTER;
        cover.addView(progress, progressParams);
        TextView info = new TextView(this);
        info.setText("Giriş yapılıyor...");
        info.setTextSize(15);
        info.setTextColor(Color.rgb(79, 101, 116));
        info.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams infoParams = new LinearLayout.LayoutParams(-1, -2);
        infoParams.topMargin = 18;
        cover.addView(info, infoParams);
        loginCover = cover;
        root.addView(cover, new ViewGroup.LayoutParams(-1, -1));
        hideLoginCover();
        web.addJavascriptInterface(new PdfBridge(), "MuhasebemPdf");
        web.addJavascriptInterface(new LoginBridge(), "MuhasebemLogin");
        web.addJavascriptInterface(new BiometricBridge(), "MuhasebemBiometric");
        web.addJavascriptInterface(new PushTokenBridge(), "MuhasebemPush");
        refreshPushToken();
        web.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                trustedPushPage = false;
                super.onPageStarted(view, url, favicon);
            }
            @Override public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                trustedPushPage = url != null && url.startsWith(REMOTE + "app/");
                applySafeInset(view, url);
                if (url != null && (url.startsWith("https://localhost/") || url.startsWith("http://localhost/"))) {
                    probeSessionIfRemembered(view);
                }
                if (url != null && url.startsWith(REMOTE + "app/") && !isRemoteLogin(url)) {
                    if (sessionProbe) sessionProbe = false;
                    rememberSession(url);
                    if (!enteredAuthenticatedApp) completeSuccessfulLogin();
                    else hideLoginCover();
                }
                if (isRemoteLogin(url) && pendingEmail == null && (enteredAuthenticatedApp || sessionProbe)) {
                    enteredAuthenticatedApp = false;
                    sessionProbe = false;
                    clearSessionPreference();
                    hideLoginCover();
                    view.loadUrl(bridge.getLocalUrl());
                    return;
                }
                if (isRemoteLogin(url) && pendingEmail != null) {
                    submitPendingLogin(view, 0);
                }
                if (url != null && (url.startsWith(REMOTE) || url.startsWith("https://localhost/") || url.startsWith("http://localhost/"))) {
                    view.evaluateJavascript(PDF_HOOK, null);
                    if (url.startsWith(REMOTE + "app/")) {
                        view.evaluateJavascript("document.documentElement.style.setProperty('--muhasebem-nav-safe','0px')", null);
                        view.evaluateJavascript(MODAL_BOTTOM_HOOK, null);
                        view.evaluateJavascript("(function(){var nav=document.querySelector('.mobile-bottom-nav');if(nav){document.documentElement.style.setProperty('--muhasebem-dock-height',Math.ceil(nav.getBoundingClientRect().height)+'px')}})()", null);
                        view.evaluateJavascript(BACK_HOOK, null);
                    }
                    if (url.startsWith(REMOTE + "app/mali-musavir/")) {
                        view.evaluateJavascript("document.documentElement.style.setProperty('--muhasebem-bottom-safe','" + bottomSafeInset + "px')", null);
                        view.evaluateJavascript(OFFICE_BOTTOM_HOOK, null);
                    }
                }
            }
        });
    }
}
