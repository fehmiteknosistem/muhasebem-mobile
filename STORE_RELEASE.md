# Muhasebem Mobil — mağaza yayın kontrolü

## Durum
Android debug APK oluşturuldu (VPS). iOS yerel proje üretildi (VPS).
Gerçek Muhasebem kimlik doğrulama entegrasyonu ve mobil kullanıcı deneyimi tamamlanmadı.
Bu aşamada mağazalara başvuru yapılmamalı.

## Apple App Store (bireysel hesap)
- Apple Developer hesabı bireysel: mağazada satıcı adı Apple'ın bireysel hesap gösterim kurallarına göre hesap sahibinin adı olabilir.
- App Store Connect'te uygulama kaydı açılması, Bundle ID `tr.net.muhasebem.mobile` uygunluğunun doğrulanması.
- Apple Distribution sertifikası, provisioning profile ve App Store Connect API anahtarı; **GitHub deposuna eklenmez**.
- TestFlight için macOS/Xcode üzerinde arşiv ve imzalı yükleme gerekir.
- Uygulama yalnızca web sitesi sarmalayıcısı olmamalı; mobil işlevler ve App Review 4.2 açısından gözden geçirilmeli.
- Hesap oluşturulabiliyorsa uygulama içinden hesap silme başlatılabilmeli; gizlilik politikası ve veri kullanımı beyanları hazırlanmalı.
- Apple incelemesi için gerektiğinde demo hesap sağlanmalı; gerçek müşteri verisi kullanılmamalı.

## Google Play
- Play Console uygulama kaydı, paket adı `tr.net.muhasebem.mobile` uygunluk kontrolü.
- Play App Signing, güvenli upload key ve imzalı release AAB.
- Veri güvenliği formu, gizlilik politikası, hesap silme yolu, içerik derecelendirme ve erişim bilgileri.
- Gerekli kapalı test ve üretim erişimi koşulları Play Console hesap durumuna göre doğrulanmalı.
- Target API düzeyi yayın tarihinde geçerli Play gereklilikleriyle kontrol edilmeli.

## Güvenlik
- Kimlik bilgileri, imzalama anahtarları, keystore, .p12 ve .mobileprovision dosyaları repoya commit edilmez.
- Android/iOS yayın iş akışları yalnızca manuel başlatılır.
- Canlı Laravel koduna ve diğer VPS hizmetlerine dokunulmaz.
