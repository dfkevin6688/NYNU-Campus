package cn.nynu.campusdemo;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.DateTimeException;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

public abstract class CampusWidget extends AppWidgetProvider {
    private static final String REFRESH = "cn.nynu.campusdemo.WIDGET_REFRESH";
    static final String OPEN = "cn.nynu.campusdemo.OPEN_WIDGET";
    private static final String PREFS = "campus_widget", SNAPSHOT = "timetable_snapshot";
    private static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");

    public static final class Week extends CampusWidget { @Override boolean weekly() { return true; } }
    public static final class Next extends CampusWidget { @Override boolean weekly() { return false; } }
    // The old homework widget remains disabled; don't show or maintain its old text.
    public static final class Homework extends CampusWidget { @Override boolean weekly() { return false; } }

    abstract boolean weekly();

    static void save(Context context, String json) {
        if (json == null || json.length() > 4_000_000) return;
        try {
            JSONObject data = new JSONObject(json);
            if (data.optJSONArray("lessons") == null || data.optJSONArray("covered") == null) return;
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            if (json.equals(prefs.getString(SNAPSHOT, ""))) return;
            prefs.edit().remove("snapshot").putString(SNAPSHOT, json).apply();
            refreshAll(context, data);
        } catch (JSONException ignored) {
            // A damaged payload should never affect the main timetable or login.
        }
    }

    private static void refreshAll(Context context, JSONObject data) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (CampusWidget widget : new CampusWidget[]{new Week(), new Next()}) {
            int[] ids = manager.getAppWidgetIds(new ComponentName(context, widget.getClass()));
            widget.update(context, manager, ids, data);
        }
    }

    static boolean requestPin(Context context, String type) {
        Class<? extends CampusWidget> provider;
        if ("today".equals(type)) provider = Next.class;
        else if ("week".equals(type)) provider = Week.class;
        else return false;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        return manager.isRequestPinAppWidgetSupported()
                && manager.requestPinAppWidget(new ComponentName(context, provider), null, null);
    }

    private static JSONObject read(Context context) {
        try {
            return new JSONObject(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .getString(SNAPSHOT, "{}"));
        } catch (JSONException ignored) { return new JSONObject(); }
    }

    @Override public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent.getAction();
        if (REFRESH.equals(action) || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            onUpdate(context, manager, manager.getAppWidgetIds(new ComponentName(context, getClass())));
        }
    }

    private PendingIntent alarm(Context context) {
        return PendingIntent.getBroadcast(context, 0,
                new Intent(context, getClass()).setAction(REFRESH), PendingIntent.FLAG_IMMUTABLE);
    }

    @Override public void onDisabled(Context context) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        if (manager != null) manager.cancel(alarm(context));
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        if (ids.length != 0) update(context, manager, ids, read(context));
    }

    @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        onUpdate(context, manager, new int[]{id});
    }

    private void update(Context context, AppWidgetManager manager, int[] ids, JSONObject data) {
        if (ids.length == 0 || this instanceof Homework) return;
        long now = System.currentTimeMillis();
        LocalDate today = Instant.ofEpochMilli(now).atZone(BEIJING).toLocalDate();
        LocalDate monday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        boolean weekView = weekly();
        int week = 0;
        try {
            long gap = ChronoUnit.DAYS.between(LocalDate.parse(data.optString("term")), today);
            if (gap >= 0 && gap < 24 * 7) week = (int)(gap / 7) + 1;
        } catch (DateTimeException ignored) {}
        boolean synced = data.optBoolean("school");
        boolean covered = false;
        JSONArray coverage = data.optJSONArray("covered");
        for (int i = 0; week != 0 && coverage != null && i < coverage.length(); i++)
            if (coverage.optInt(i) == week) { covered = true; break; }

        List<WidgetLesson> shown = new ArrayList<>();
        long nextRefresh = today.plusDays(1).atStartOfDay(BEIJING).toInstant().toEpochMilli();
        JSONArray lessons = data.optJSONArray("lessons");
        String firstDate = (weekView ? monday : today).toString();
        String lastDate = (weekView ? monday.plusDays(4) : today).toString();
        for (int i = 0; synced && covered && lessons != null && i < lessons.length(); i++) {
            JSONObject row = lessons.optJSONObject(i);
            if (row == null) continue;
            String date = row.optString("date");
            if (date.compareTo(firstDate) < 0 || date.compareTo(lastDate) > 0) continue;
            long start = row.optLong("start");
            if (!weekView && start <= now) continue;
            int from = row.optInt("from"), to = row.optInt("to");
            if (from < 1 || to < from || to > 24) continue;
            try {
                WidgetLesson lesson = new WidgetLesson(LocalDate.parse(date), from, to,
                        row.optString("name"), row.optString("room"), row.optString("time"), start);
                if (lesson.name.isEmpty()) continue;
                shown.add(lesson);
                if (start > now && date.equals(today.toString())) nextRefresh = Math.min(nextRefresh, start + 1000);
            } catch (DateTimeException ignored) {}
        }
        if (weekView) shown.sort(Comparator.comparing((WidgetLesson l) -> l.date).thenComparingInt(l -> l.from));
        else shown.sort(Comparator.comparingLong((WidgetLesson l) -> l.start).thenComparingInt(l -> l.from));

        RemoteViews view = weekView ? WidgetWeek.render(context, today, synced, week, shown, now)
                : WidgetToday.render(context, today, synced, shown);
        Intent launch = new Intent(context, MainActivity.class).setAction(OPEN)
                .putExtra("page", weekView ? "grid" : "home")
                .setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        view.setOnClickPendingIntent(weekView ? R.id.widget_week_root : R.id.widget_today_root,
                PendingIntent.getActivity(context, weekView ? 101 : 102, launch,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        manager.updateAppWidget(ids, view);

        // Inexact/non-wakeup: update around the next class or midnight without requesting
        // exact-alarm permission or waking the phone for a home-screen card.
        AlarmManager alarmManager = context.getSystemService(AlarmManager.class);
        if (alarmManager != null) alarmManager.set(AlarmManager.RTC, nextRefresh, alarm(context));
    }
}
