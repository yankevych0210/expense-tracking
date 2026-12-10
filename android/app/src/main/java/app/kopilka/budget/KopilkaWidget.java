package app.kopilka.budget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import org.json.JSONObject;

/**
 * Виджет «Свободно и в день». Числа присылает приложение (KopilkaWidgetPlugin);
 * «в день» считается здесь, поэтому пересчитывается каждую полночь без открытия приложения.
 */
public class KopilkaWidget extends AppWidgetProvider {
    static final String PREFS = "kopilka_widget";
    static final String KEY = "widget";
    private static final String ACTION_MIDNIGHT = "app.kopilka.budget.WIDGET_MIDNIGHT";

    static void refreshAll(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] ids = m.getAppWidgetIds(new ComponentName(ctx, KopilkaWidget.class));
        for (int id : ids) render(ctx, m, id);
        scheduleMidnight(ctx, ids.length > 0);
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) {
        for (int id : ids) render(ctx, m, id);
        scheduleMidnight(ctx, true);
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        super.onReceive(ctx, intent);
        String a = intent.getAction();
        if (ACTION_MIDNIGHT.equals(a) || Intent.ACTION_DATE_CHANGED.equals(a) || Intent.ACTION_TIMEZONE_CHANGED.equals(a)) refreshAll(ctx);
    }

    @Override
    public void onDisabled(Context ctx) {
        scheduleMidnight(ctx, false);
    }

    private static void scheduleMidnight(Context ctx, boolean on) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        Intent i = new Intent(ctx, KopilkaWidget.class).setAction(ACTION_MIDNIGHT);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        am.cancel(pi);
        if (!on) return;
        long at = LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli() + 60_000;
        am.set(AlarmManager.RTC, at, pi); // неточный будильник: разрешение на точные не нужно
    }

    static String uah(double v) {
        DecimalFormatSymbols sym = new DecimalFormatSymbols();
        sym.setGroupingSeparator(' ');
        sym.setMinusSign('−');
        return new DecimalFormat("#,##0", sym).format(Math.round(v)) + " ₴";
    }

    static String daysText(long n) {
        if (n == 1) return "последний день";
        long m10 = n % 10, m100 = n % 100;
        String w = (m10 == 1 && m100 != 11) ? "день" : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) ? "дня" : "дней";
        return "осталось " + n + " " + w;
    }

    private static void render(Context ctx, AppWidgetManager m, int id) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.kopilka_widget);
        Intent open = new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        v.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_IMMUTABLE));

        String msg = "Откройте Копилку, чтобы увидеть, сколько свободно";
        boolean show = false;
        try {
            String raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null);
            if (raw != null) {
                JSONObject o = new JSONObject(raw);
                if (o.optBoolean("ok") && o.has("free") && o.has("end")) {
                    double free = o.getDouble("free");
                    long days = ChronoUnit.DAYS.between(LocalDate.now(), LocalDate.parse(o.getString("end"))) + 1;
                    if (days > 0) {
                        show = true;
                        v.setTextViewText(R.id.w_free, uah(free));
                        v.setTextViewText(R.id.w_day, uah(Math.max(0, free) / days));
                        v.setTextViewText(R.id.w_days, daysText(days));
                        v.setTextViewText(R.id.w_now, o.has("now") ? "Прямо сейчас: " + uah(o.getDouble("now")) : "");
                    } else {
                        msg = "Период закончился — откройте приложение";
                    }
                }
            }
        } catch (Exception ignored) {
        }
        v.setViewVisibility(R.id.w_data, show ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.w_empty, show ? View.GONE : View.VISIBLE);
        v.setTextViewText(R.id.w_empty_text, msg);
        m.updateAppWidget(id, v);
    }
}
