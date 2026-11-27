package muhasebem.net.tr;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * Muhasebem FCM servisi: cihaz token'ını yalnızca uygulama içinde saklar (MuhasebemPush köprüsü güvenilir sayfaya verir)
 * ve gelen bildirimi "Muhasebem bildirimleri" kanalında gösterir. Bildirime dokunmak uygulamayı açar;
 * bildirim içeriğindeki adreslere gidilmez.
 */
public class MuhasebemMessagingService extends FirebaseMessagingService {
    static final String CHANNEL = "muhasebem_alerts";

    @Override public void onNewToken(@NonNull String token) {
        getSharedPreferences("muhasebem.push", MODE_PRIVATE).edit().putString("fcmToken", token).apply();
    }

    @Override public void onMessageReceived(@NonNull RemoteMessage message) {
        String title = "Muhasebem";
        String body = "";
        if (message.getNotification() != null) {
            if (message.getNotification().getTitle() != null) title = message.getNotification().getTitle();
            if (message.getNotification().getBody() != null) body = message.getNotification().getBody();
        } else {
            if (message.getData().get("title") != null) title = message.getData().get("title");
            if (message.getData().get("body") != null) body = message.getData().get("body");
        }
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null && manager.getNotificationChannel(CHANNEL) == null) {
                manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Muhasebem bildirimleri", NotificationManager.IMPORTANCE_DEFAULT));
            }
        }
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pending = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification_muhasebem)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pending);
        try {
            NotificationManagerCompat.from(this).notify((int) (System.currentTimeMillis() & 0x7fffffff), builder.build());
        } catch (SecurityException ignored) {
            // Android 13+: bildirim izni verilmemiş.
        }
    }
}
