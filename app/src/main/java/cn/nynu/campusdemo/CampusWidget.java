package cn.nynu.campusdemo;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.TemporalAdjusters;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public abstract class CampusWidget extends AppWidgetProvider {
    private static final String REFRESH = "cn.nynu.campusdemo.WIDGET_REFRESH";
    private static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");
    private static final String[] DAYS = {"周一", "周二", "周三", "周四", "周五", "周六", "周日"};
    private static final DateTimeFormatter DEADLINE = DateTimeFormatter.ofPattern("M月d日 HH:mm").withZone(BEIJING);
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("M月d日");

    public static final class Week extends CampusWidget {
        @Override int type() { return 0; }
    }
    public static final class Next extends CampusWidget {
        @Override int type() { return 1; }
    }
    public static final class Homework extends CampusWidget {
        @Override int type() { return 2; }
    }

    abstract int type();

    static void save(Context context, String json) {
        if (json.length() > 1500000) return;
        try {
            JSONObject data = new JSONObject(json);
            if (data.optJSONArray("lessons") == null || data.optJSONArray("tasks") == null) return;
            context.getSharedPreferences("campus_widget", Context.MODE_PRIVATE).edit()
                    .putString("snapshot", json).apply();
            refreshAll(context);
        } catch (JSONException ignored) {}
    }

    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (CampusWidget widget : new CampusWidget[]{new Week(), new Next(), new Homework()}) {
            int[] ids = manager.getAppWidgetIds(new ComponentName(context, widget.getClass()));
            if (ids.length != 0) widget.onUpdate(context, manager, ids);
        }
    }

    @Override public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (REFRESH.equals(intent.getAction())) {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            onUpdate(context, manager, manager.getAppWidgetIds(new ComponentName(context, getClass())));
        }
    }

    private PendingIntent alarm(Context context) {
        return PendingIntent.getBroadcast(context, type(),
                new Intent(context, getClass()).setAction(REFRESH), PendingIntent.FLAG_IMMUTABLE);
    }

    @Override public void onDisabled(Context context) {
        context.getSystemService(AlarmManager.class).cancel(alarm(context));
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        if (ids.length == 0) return;
        long now = System.currentTimeMillis();
        LocalDate today = Instant.ofEpochMilli(now).atZone(BEIJING).toLocalDate();
        JSONObject data;
        try {
            data = new JSONObject(context.getSharedPreferences("campus_widget", Context.MODE_PRIVATE)
                    .getString("snapshot", "{}"));
        } catch (JSONException ignored) { data = new JSONObject(); }
        int type = type();
        String title = new String[]{"本周课表", "下一节课", "学习通作业 DDL"}[type];
        String detail;
        long refresh = today.plusDays(1).atStartOfDay(BEIJING).toInstant().toEpochMilli();
        if (type == 2) {
            JSONArray tasks = data.optJSONArray("tasks");
            StringBuilder list = new StringBuilder();
            for (int i = 0, shown = 0; tasks != null && i < tasks.length() && shown < 3; i++) {
                JSONObject item = tasks.optJSONObject(i);
                if (item == null || item.optLong("due") <= now) continue;
                long due = item.optLong("due");
                refresh = Math.min(refresh, due + 1000);
                if (shown++ != 0) list.append('\n');
                list.append(DEADLINE.format(Instant.ofEpochMilli(due))).append("  ").append(item.optString("name"));
            }
            detail = list.length() != 0 ? list.toString() : data.optBoolean("learning")
                    ? "暂无已确认截止时间的待做作业" : "登录学习通并同步作业";
        } else {
            JSONArray lessons = data.optJSONArray("lessons");
            if (type == 0) {
                detail = weekList(today, lessons, data.optBoolean("school"));
            } else {
                detail = data.optBoolean("school") ? "暂无可确认时间的后续课程" : "登录学校账号并同步课表";
                for (int i = 0; lessons != null && i < lessons.length(); i++) {
                    JSONObject item = lessons.optJSONObject(i);
                    if (item == null || item.optLong("start") <= now) continue;
                    long start = item.optLong("start");
                    LocalDate date = Instant.ofEpochMilli(start).atZone(BEIJING).toLocalDate();
                    String day = today.equals(date) ? "今天" : DAY.format(date) + " " + DAYS[date.getDayOfWeek().getValue() - 1];
                    String room = item.optString("room");
                    detail = item.optString("name") + "\n" + day + " " + item.optString("time")
                            + (room.isEmpty() ? "" : "\n" + room);
                    refresh = Math.min(refresh, start + 1000);
                    break;
                }
            }
        }
        RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.campus_widget);
        view.setTextViewText(R.id.widget_title, title);
        view.setTextViewText(R.id.widget_text, detail);
        Intent launch = new Intent(context, MainActivity.class).setAction("cn.nynu.campusdemo.OPEN_WIDGET")
                .putExtra("page", type == 2 ? "tasks" : "grid")
                .setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        view.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(context, type, launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        manager.updateAppWidget(ids, view);
        context.getSystemService(AlarmManager.class).set(AlarmManager.RTC, refresh, alarm(context));
    }

    private String weekList(LocalDate today, JSONArray lessons, boolean synced) {
        if (!synced) return "登录学校账号并同步课表";
        LocalDate monday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        StringBuilder detail = new StringBuilder();
        for (int day = 0; day < DAYS.length; day++) {
            String date = monday.plusDays(day).toString();
            StringBuilder names = new StringBuilder();
            for (int i = 0; lessons != null && i < lessons.length(); i++) {
                JSONObject item = lessons.optJSONObject(i);
                if (item == null || !date.equals(item.optString("date"))) continue;
                if (names.length() != 0) names.append(" · ");
                names.append(item.optString("period")).append("节 ").append(item.optString("name"));
            }
            if (names.length() == 0) continue;
            if (detail.length() != 0) detail.append('\n');
            detail.append(DAYS[day]).append("  ").append(names);
        }
        return detail.length() == 0 ? "本周暂无已同步的课程" : detail.toString();
    }
}

