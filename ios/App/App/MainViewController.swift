import UIKit
import WebKit
import Capacitor
import LocalAuthentication
import Security
import UserNotifications

/// Android MainActivity köprülerinin iOS karşılığı:
/// - MuhasebemLogin: yerel giriş ekranındaki bilgilerle sunucudaki güvenli giriş sayfasını otomatik doldurur.
/// - MuhasebemBiometric: giriş bilgilerini Face ID / Touch ID korumalı Anahtar Zinciri'nde saklar ve doldurur.
/// - MuhasebemPdf: web panelinde üretilen PDF'i paylaşım menüsüyle (Dosyalar'a kaydet vb.) sunar.
/// - Oturum hatırlama: son giriş türünü saklar, açılışta oturum geçerliyse doğrudan panele geçer.
/// Giriş türleri: business (İşletme), boss (Yapay Zeka Patron Raporu → /app/patron), office (Mali müşavir).
/// Köprüler yalnızca ana çerçevede ve beklenen kaynakta (yerel giriş sayfası / muhasebem.net.tr) çalışır.
class MainViewController: CAPBridgeViewController, WKScriptMessageHandler {
    private let remoteHost = "muhasebem.net.tr"
    private let remoteBase = "https://muhasebem.net.tr"
    private let localStart = URL(string: "capacitor://localhost/")!
    private let keychainService = "muhasebem.biometric"
    private let sessionModeKey = "muhasebem.session.lastMode"
    private let modes: Set<String> = ["business", "boss", "office"]

    private var pendingEmail: String?
    private var pendingPassword: String?
    private var enrollmentRequested = false
    private var enrollmentMode: String?
    private var enrollmentEmail: String?
    private var enrollmentPassword: String?
    private var enteredApp = false
    private var sessionProbe = false
    private var sessionProbeDone = false

    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let controller = webView?.configuration.userContentController else { return }
        controller.add(WeakScriptHandler(self), name: "muhasebem")
        controller.addUserScript(WKUserScript(source: Self.bridgeScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        NotificationCenter.default.addObserver(self, selector: #selector(pushTokenChanged), name: MuhasebemPushToken.didChange, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(notificationOpened(_:)), name: MuhasebemPushToken.opened, object: nil)
        MuhasebemNotificationTap.shared.install()
    }

    // MARK: - Bildirim token'ı (yalnızca güvenilir /app/ sayfalarına)

    @objc private func pushTokenChanged() {
        DispatchQueue.main.async { [weak self] in self?.injectPushToken() }
    }

    private func isTrustedAppPage() -> Bool {
        guard let url = webView?.url else { return false }
        return url.scheme == "https" && url.host == remoteHost && url.path.hasPrefix("/app/")
    }

    private func injectPushToken() {
        guard isTrustedAppPage() else { return }
        UNUserNotificationCenter.current().getNotificationSettings { [weak self] settings in
            let permission: String
            switch settings.authorizationStatus {
            case .denied: permission = "denied"
            case .notDetermined: permission = "prompt"
            default: permission = "granted"
            }
            DispatchQueue.main.async {
                guard let self = self, self.isTrustedAppPage() else { return }
                var js = "window.__muhasebemPushPermission=\(Self.jsString(permission));"
                let token = MuhasebemPushToken.current
                if !token.isEmpty { js += "window.__muhasebemPushToken=\(Self.jsString(token));" }
                self.webView?.evaluateJavaScript(js, completionHandler: nil)
            }
        }
    }

    // MARK: - Bildirime dokunma: bildirimdeki sayfayı aç

    private var pendingNotificationPath: String?

    @objc private func notificationOpened(_ note: Notification) {
        guard let path = note.userInfo?["path"] as? String else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            if self.enteredApp, let url = URL(string: self.remoteBase + "/app" + path) {
                self.webView?.load(URLRequest(url: url))
            } else {
                // Giriş yapılınca açılır.
                self.pendingNotificationPath = path
            }
        }
    }

    // MARK: - Mesaj yönlendirme

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }
        let origin = message.frameInfo.securityOrigin
        let isLocal = origin.protocol == "capacitor" && origin.host == "localhost"
        let isRemote = origin.protocol == "https" && origin.host == remoteHost
        let rawMode = body["mode"] as? String
        let mode = rawMode.flatMap { modes.contains($0) ? $0 : nil }

        switch action {
        case "localReady" where isLocal:
            probeSessionIfRemembered()
        case "login" where isLocal:
            guard let mode = mode, let email = body["email"] as? String, let password = body["password"] as? String,
                  !email.isEmpty, !password.isEmpty, email.count <= 254, password.count <= 1024 else { return }
            startLogin(email: email, password: password, mode: mode)
        case "registrationPage" where isRemote:
            webView?.load(URLRequest(url: localStart))
        case "enroll" where isLocal:
            guard let mode = mode, biometryAvailable() else { return }
            enrollmentRequested = true
            enrollmentMode = mode
        case "bioStatus" where isLocal:
            guard let mode = mode else { return }
            let detail = (biometryAvailable() ? "available:" : "unavailable:") + (credentialsSaved(mode) ? "saved" : "empty") + ":" + mode
            dispatchLocal("muhasebem:biometric-status", detail: detail)
        case "bioFill" where isLocal:
            guard let mode = mode else { return }
            fillFromKeychain(mode)
        case "bioRemove" where isLocal:
            guard let mode = mode else { return }
            SecItemDelete(keychainQuery(mode) as CFDictionary)
            dispatchLocal("muhasebem:biometric-saved", detail: mode)
        case "page" where isRemote:
            guard let path = body["path"] as? String else { return }
            handleRemotePage(path)
        case "pdf" where isRemote:
            savePdf(base64: body["data"] as? String, requestedName: body["name"] as? String)
        default:
            return
        }
    }

    // MARK: - Giriş ve oturum

    private func loginPath(_ mode: String) -> String {
        switch mode {
        case "office": return "/app/mali-musavir/giris"
        case "boss": return "/app/giris?tab=patron"
        default: return "/app/giris"
        }
    }

    private func homePath(_ mode: String) -> String {
        switch mode {
        case "office": return "/app/mali-musavir/dashboard"
        case "boss": return "/app/patron"
        default: return "/app/"
        }
    }

    private func isLoginPath(_ path: String) -> Bool {
        path.hasPrefix("/app/giris") || path.hasPrefix("/app/mali-musavir/giris")
    }

    private func startLogin(email: String, password: String, mode: String) {
        pendingEmail = email
        pendingPassword = password
        if enrollmentRequested && enrollmentMode == mode {
            enrollmentEmail = email
            enrollmentPassword = password
        } else {
            clearEnrollment()
        }
        sessionProbe = false
        load(remoteBase + loginPath(mode))
    }

    private func handleRemotePage(_ path: String) {
        if isLoginPath(path) {
            if let email = pendingEmail, let password = pendingPassword {
                pendingEmail = nil
                pendingPassword = nil
                webView?.evaluateJavaScript(Self.fillScript(email: email, password: password), completionHandler: nil)
            } else if enteredApp || sessionProbe {
                // Çıkış yapıldı veya kayıtlı oturumun süresi doldu: yerel giriş ekranına dön.
                enteredApp = false
                sessionProbe = false
                UserDefaults.standard.removeObject(forKey: sessionModeKey)
                webView?.load(URLRequest(url: localStart))
            }
            return
        }
        guard path.hasPrefix("/app/") || path == "/app" else { return }
        sessionProbe = false
        injectPushToken()
        let mode = path.hasPrefix("/app/mali-musavir") ? "office" : (path.hasPrefix("/app/patron") ? "boss" : "business")
        UserDefaults.standard.set(mode, forKey: sessionModeKey)
        if !enteredApp {
            enteredApp = true
            completeEnrollmentIfRequested()
        }
        if let pending = pendingNotificationPath, let url = URL(string: remoteBase + "/app" + pending) {
            pendingNotificationPath = nil
            webView?.load(URLRequest(url: url))
        }
    }

    private func probeSessionIfRemembered() {
        guard !sessionProbeDone else { return }
        sessionProbeDone = true
        guard let mode = UserDefaults.standard.string(forKey: sessionModeKey), modes.contains(mode) else { return }
        sessionProbe = true
        load(remoteBase + homePath(mode))
        DispatchQueue.main.asyncAfter(deadline: .now() + 7) { [weak self] in
            guard let self = self, self.sessionProbe else { return }
            self.sessionProbe = false
            self.webView?.load(URLRequest(url: self.localStart))
        }
    }

    private func load(_ address: String) {
        guard let url = URL(string: address) else { return }
        webView?.load(URLRequest(url: url))
    }

    // MARK: - Biyometrik kayıt (Anahtar Zinciri, Face ID / Touch ID)

    private func biometryAvailable() -> Bool {
        LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
    }

    private func keychainQuery(_ mode: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: keychainService,
         kSecAttrAccount as String: mode]
    }

    private func credentialsSaved(_ mode: String) -> Bool {
        var query = keychainQuery(mode)
        let context = LAContext()
        context.interactionNotAllowed = true
        query[kSecUseAuthenticationContext as String] = context
        let status = SecItemCopyMatching(query as CFDictionary, nil)
        return status == errSecSuccess || status == errSecInteractionNotAllowed
    }

    private func clearEnrollment() {
        enrollmentRequested = false
        enrollmentMode = nil
        enrollmentEmail = nil
        enrollmentPassword = nil
    }

    private func completeEnrollmentIfRequested() {
        guard enrollmentRequested, let mode = enrollmentMode, let email = enrollmentEmail, let password = enrollmentPassword else {
            clearEnrollment()
            return
        }
        clearEnrollment()
        let context = LAContext()
        context.localizedCancelTitle = "İptal"
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Giriş bilgilerini bu cihaza güvenle kaydet") { [weak self] success, _ in
            guard success, let self = self else { return }
            DispatchQueue.main.async { self.storeCredentials(mode: mode, email: email, password: password) }
        }
    }

    private func storeCredentials(mode: String, email: String, password: String) {
        guard let data = try? JSONSerialization.data(withJSONObject: ["email": email, "password": password]) else { return }
        var error: Unmanaged<CFError>?
        guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .userPresence, &error) else { return }
        SecItemDelete(keychainQuery(mode) as CFDictionary)
        var query = keychainQuery(mode)
        query[kSecAttrAccessControl as String] = access
        query[kSecValueData as String] = data
        SecItemAdd(query as CFDictionary, nil)
    }

    private func fillFromKeychain(_ mode: String) {
        guard biometryAvailable() else {
            dispatchLocal("muhasebem:biometric-error", detail: "Bu cihazda Face ID veya telefon şifresi tanımlı değil.")
            return
        }
        guard credentialsSaved(mode) else {
            dispatchLocal("muhasebem:biometric-error", detail: "Bu giriş türü için önce biyometrik kaydı etkinleştirin.")
            return
        }
        var query = keychainQuery(mode)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        let context = LAContext()
        context.localizedReason = "Kayıtlı giriş bilgilerini doldur"
        query[kSecUseAuthenticationContext as String] = context
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            var result: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &result)
            DispatchQueue.main.async {
                guard let self = self else { return }
                guard status == errSecSuccess, let data = result as? Data,
                      let payload = try? JSONSerialization.jsonObject(with: data) as? [String: String],
                      payload["email"] != nil, payload["password"] != nil else {
                    let message = status == errSecUserCanceled ? "Biyometrik doğrulama tamamlanmadı." : "Biyometrik kayıt açılamadı. Normal giriş yapın."
                    self.dispatchLocal("muhasebem:biometric-error", detail: message)
                    return
                }
                self.dispatchLocal("muhasebem:biometric-filled", detail: payload)
            }
        }
    }

    private func dispatchLocal(_ event: String, detail: Any) {
        guard webView?.url?.scheme == "capacitor",
              let eventData = try? JSONSerialization.data(withJSONObject: [event]),
              let detailData = try? JSONSerialization.data(withJSONObject: [detail]),
              let eventJson = String(data: eventData, encoding: .utf8),
              let detailJson = String(data: detailData, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent((\(eventJson))[0],{detail:(\(detailJson))[0]}));", completionHandler: nil)
    }

    // MARK: - PDF

    private func savePdf(base64: String?, requestedName: String?) {
        guard let base64 = base64, base64.count <= 28_000_000,
              let data = Data(base64Encoded: base64, options: .ignoreUnknownCharacters),
              data.count >= 5, data.count <= 20_000_000, data.prefix(5) == Data("%PDF-".utf8) else {
            showToast("PDF kaydedilemedi: Geçersiz PDF dosyası")
            return
        }
        var name = (requestedName ?? "fatura.pdf").replacingOccurrences(of: "[^A-Za-z0-9._-]", with: "_", options: .regularExpression)
        if name.count > 100 { name = String(name.suffix(100)) }
        if !name.lowercased().hasSuffix(".pdf") { name += ".pdf" }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do {
            try data.write(to: url, options: .atomic)
        } catch {
            showToast("PDF kaydedilemedi")
            return
        }
        let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        share.popoverPresentationController?.sourceView = view
        share.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
        present(share, animated: true)
    }

    private func showToast(_ text: String) {
        let alert = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Tamam", style: .default))
        present(alert, animated: true)
    }

    // MARK: - Enjekte edilen betikler

    private static func jsString(_ value: String) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: [value]),
              let json = String(data: data, encoding: .utf8) else { return "\"\"" }
        return "(\(json))[0]"
    }

    /// Sunucudaki giriş formunu doldurup gönderir (Vue formu için input olayı tetiklenir).
    private static func fillScript(email: String, password: String) -> String {
        "(function(){var e=\(jsString(email)),p=\(jsString(password)),n=0;" +
        "function run(){var em=document.querySelector('input[type=email]'),pw=document.querySelector('input[type=password]');" +
        "if(!em||!pw){if(++n<40)setTimeout(run,100);return;}" +
        "var set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;" +
        "set.call(em,e);em.dispatchEvent(new Event('input',{bubbles:true}));" +
        "set.call(pw,p);pw.dispatchEvent(new Event('input',{bubbles:true}));e=p=null;" +
        "var f=pw.closest('form');if(!f)return;var b=f.querySelector('button[type=submit],button:not([type])');" +
        "if(b)b.click();else f.requestSubmit();}run();})();"
    }

    /// Android'deki window.Muhasebem* arayüzlerinin aynısı; mesajlar yalnızca "muhasebem" işleyicisine gider.
    private static let bridgeScript = """
    (function(){
      if (window.__muhasebemIOS) return; window.__muhasebemIOS = true;
      var h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.muhasebem;
      if (!h) return;
      function post(action, data) { data = data || {}; data.action = action; h.postMessage(data); }
      if (location.protocol === 'capacitor:' && location.host === 'localhost') {
        window.MuhasebemLogin = {
          login: function (e, p, m) { post('login', { email: String(e), password: String(p), mode: String(m) }); },
          enrollNextLogin: function (m) { post('enroll', { mode: String(m) }); }
        };
        window.MuhasebemBiometric = {
          status: function (m) { post('bioStatus', { mode: String(m) }); },
          fill: function (m) { post('bioFill', { mode: String(m) }); },
          remove: function (m) { post('bioRemove', { mode: String(m) }); }
        };
        document.addEventListener('DOMContentLoaded', function () { post('localReady'); });
        return;
      }
      if (location.protocol !== 'https:' || location.host !== 'muhasebem.net.tr') return;
      var registrationPaths = ['/kayit', '/app/kayit', '/app/mali-musavir/kayit'];
      function isRegistration(address) {
        try {
          var url = new URL(address, location.href);
          return url.hostname === location.hostname && registrationPaths.indexOf(url.pathname.replace(/[/]+$/, '')) !== -1;
        } catch (_) { return false; }
      }
      if (isRegistration(location.href)) { post('registrationPage'); return; }
      // Vue renders the hosted login and password recovery pages after the document loads.
      function removeRegistrationLink(link) {
        if (isRegistration(link.href)) link.remove();
      }
      function removeRegistrationLinks(node) {
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        if (node.matches('a[href]')) removeRegistrationLink(node);
        node.querySelectorAll('a[href]').forEach(removeRegistrationLink);
      }
      new MutationObserver(function (changes) {
        changes.forEach(function (change) {
          if (change.type === 'attributes') removeRegistrationLinks(change.target);
          change.addedNodes.forEach(removeRegistrationLinks);
        });
      }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
      document.addEventListener('click', function (event) {
        var link = event.target.closest && event.target.closest('a[href]');
        if (link && isRegistration(link.href)) { event.preventDefault(); event.stopImmediatePropagation(); }
      }, true);
      window.MuhasebemPush = { platform: 'ios', get permission() { return String(window.__muhasebemPushPermission || ''); }, getToken: function () { return String(window.__muhasebemPushToken || ''); } };
      window.MuhasebemPdf = { savePdf: function (b, n) { post('pdf', { data: String(b), name: String(n || 'fatura.pdf') }); } };
      var last = null;
      function report() {
        if (isRegistration(location.href)) { post('registrationPage'); return; }
        if (location.pathname !== last) { last = location.pathname; post('page', { path: last }); }
      }
      ['pushState', 'replaceState'].forEach(function (k) {
        var original = history[k];
        history[k] = function () { var r = original.apply(this, arguments); setTimeout(report, 0); return r; };
      });
      window.addEventListener('popstate', report);
      document.addEventListener('DOMContentLoaded', report);
      function save(url, name) {
        if (!url || url.indexOf('blob:') !== 0) return false;
        fetch(url).then(function (r) { return r.blob(); }).then(function (b) {
          if (b.type && b.type.indexOf('pdf') < 0 && b.type.indexOf('octet-stream') < 0) return;
          var reader = new FileReader();
          reader.onload = function () { var data = String(reader.result).split(',')[1]; if (data) window.MuhasebemPdf.savePdf(data, name || 'fatura.pdf'); };
          reader.readAsDataURL(b);
        }).catch(function (e) { console.error('PDF save:', e); });
        return true;
      }
      var oldClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { if (save(this.href, this.download)) return; return oldClick.apply(this, arguments); };
      document.addEventListener('click', function (e) {
        var a = e.target.closest && e.target.closest('a[href^="blob:"]');
        if (a && save(a.href, a.download)) { e.preventDefault(); e.stopPropagation(); }
      }, true);
      var oldOpen = window.open;
      window.open = function (url) {
        if (typeof url === 'string' && save(url, 'fatura.pdf')) return { closed: false, focus: function () {} };
        return oldOpen.apply(window, arguments);
      };
    })();
    """
}

/// WKUserContentController işleyiciyi güçlü tutar; denetleyiciyle döngüsel referansı önlemek için zayıf aracı.
private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

/// Kök denetleyici: Capacitor web görünümünü (MainViewController) güvenli alanın içine yerleştirir.
/// Böylece sitedeki sabit üst menü saat/çentik alanının, alt menü de ana ekran çizgisinin altına girmez
/// ve kaydırma sırasında yerinde kalır.
class SafeAreaContainerViewController: UIViewController {
    private let bridgeController = MainViewController()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        addChild(bridgeController)
        let content: UIView = bridgeController.view
        content.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(content)
        NSLayoutConstraint.activate([
            content.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            content.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            content.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])
        bridgeController.didMove(toParent: self)
    }

    override var childForStatusBarStyle: UIViewController? { bridgeController }
    override var childForStatusBarHidden: UIViewController? { bridgeController }
}

/// Bildirime dokunmayı yakalar; asıl işleyiciye (Capacitor) aynen iletir, bildirimdeki güvenli sayfa yolunu yayınlar.
final class MuhasebemNotificationTap: NSObject, UNUserNotificationCenterDelegate {
    static let shared = MuhasebemNotificationTap()
    private weak var original: UNUserNotificationCenterDelegate?
    private var installed = false

    func install() {
        guard !installed else { return }
        installed = true
        let center = UNUserNotificationCenter.current()
        original = center.delegate
        center.delegate = self
    }

    /// Yalnızca uygulama içi göreli yol kabul edilir (ör. /bildirimler); dış adres veya // ile başlayan yol yok sayılır.
    static func safePath(_ raw: Any?) -> String? {
        guard let link = raw as? String, link.hasPrefix("/"), !link.hasPrefix("//"), link.count <= 200,
              link.range(of: "^/[A-Za-z0-9/_\\-?=&.%]*$", options: .regularExpression) != nil else { return nil }
        return link.hasPrefix("/app/") ? String(link.dropFirst(4)) : link
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        if let path = Self.safePath(response.notification.request.content.userInfo["link"]) {
            NotificationCenter.default.post(name: MuhasebemPushToken.opened, object: nil, userInfo: ["path": path])
        }
        if let original = original, original.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:didReceive:withCompletionHandler:))) {
            original.userNotificationCenter?(center, didReceive: response, withCompletionHandler: completionHandler)
        } else {
            completionHandler()
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        if let original = original, original.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:willPresent:withCompletionHandler:))) {
            original.userNotificationCenter?(center, willPresent: notification, withCompletionHandler: completionHandler)
        } else {
            completionHandler([.banner, .sound, .badge])
        }
    }
}
