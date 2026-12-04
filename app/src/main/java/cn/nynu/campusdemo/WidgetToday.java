package cn.nynu.campusdemo;

import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;

final class WidgetToday {
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT)
            .withZone(ZoneId.of("Asia/Shanghai"));
    private static final String[] DAYS = {"周一", "周二", "周三", "周四", "周五", "周六", "周日"};
    private static final int[][] FOLLOWING = {
            {R.id.widget_today_row_1, R.id.widget_today_time_1, R.id.widget_today_class_1, R.id.widget_today_room_1},
            {R.id.widget_today_row_2, R.id.widget_today_time_2, R.id.widget_today_class_2, R.id.widget_today_room_2}
    };

    private WidgetToday() {}

    static RemoteViews render(Context context, LocalDate today, boolean synced, List<WidgetLesson> upcomingToday) {
        RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.widget_today_card);
        view.setTextViewText(R.id.widget_today_weekday, DAYS[today.getDayOfWeek().getValue() - 1]);
        boolean hasClass = synced && !upcomingToday.isEmpty();
        view.setViewVisibility(R.id.widget_today_next, hasClass ? View.VISIBLE : View.GONE);
        view.setViewVisibility(R.id.widget_today_empty, hasClass ? View.GONE : View.VISIBLE);
        if (hasClass) {
            WidgetLesson lesson = upcomingToday.get(0);
            view.setTextViewText(R.id.widget_today_next_label, isApproximate(lesson) ? "下节课 · 约" : "下节课");
            view.setTextViewText(R.id.widget_today_next_time, startTime(lesson));
            view.setTextViewText(R.id.widget_today_next_class, lesson.name);
            view.setTextViewText(R.id.widget_today_next_room, roomOf(lesson));
        } else {
            view.setTextViewText(R.id.widget_today_empty, synced ? "今天没课了" : "同步课表后查看今日课程");
        }
        for (int i = 0; i < FOLLOWING.length; i++) {
            int[] ids = FOLLOWING[i];
            boolean visible = hasClass && i + 1 < upcomingToday.size();
            view.setViewVisibility(ids[0], visible ? View.VISIBLE : View.GONE);
            if (visible) {
                WidgetLesson lesson = upcomingToday.get(i + 1);
                view.setTextViewText(ids[1], (isApproximate(lesson) ? "~" : "") + startTime(lesson));
                view.setTextViewText(ids[2], WidgetCourseAliases.displayName(lesson.name));
                view.setTextViewText(ids[3], roomOf(lesson));
            }
        }
        return view;
    }

    private static String startTime(WidgetLesson lesson) {
        return CLOCK.format(Instant.ofEpochMilli(lesson.start));
    }

    private static boolean isApproximate(WidgetLesson lesson) {
        return lesson.time != null && lesson.time.contains("所属时段");
    }

    private static String roomOf(WidgetLesson lesson) {
        return lesson.room == null || lesson.room.trim().isEmpty() ? "教室待定" : lesson.room;
    }
}