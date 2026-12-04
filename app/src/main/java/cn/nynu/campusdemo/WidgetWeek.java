package cn.nynu.campusdemo;

import android.content.Context;
import android.graphics.Color;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/** Renders the weekday-only desktop timetable from the local course snapshot. */
final class WidgetWeek {
    private static final String[] DAYS = {"一", "二", "三", "四", "五"};
    private static final int[] COLORS = {
            R.drawable.widget_week_course_mint, R.drawable.widget_week_course_lilac,
            R.drawable.widget_week_course_sky
    };
    private static final int SLOTS = 6;

    private WidgetWeek() {}

    static RemoteViews render(Context context, LocalDate today, boolean synced, int week,
                              List<WidgetLesson> weekLessons, long now) {
        String pkg = context.getPackageName();
        RemoteViews widget = new RemoteViews(pkg, R.layout.widget_week_panel);
        widget.setTextViewText(R.id.widget_week_number, week > 0 ? "第 " + week + " 周" : "");
        widget.removeAllViews(R.id.widget_week_grid);
        int todayIndex = today.getDayOfWeek().getValue() - 1;

        RemoteViews header = new RemoteViews(pkg, R.layout.widget_week_head_row);
        for (int day = 0; day < DAYS.length; day++) {
            RemoteViews cell = cell(pkg, day == todayIndex);
            cell.setTextViewText(R.id.widget_week_label, DAYS[day]);
            cell.setTextViewTextSize(R.id.widget_week_label, TypedValue.COMPLEX_UNIT_SP, 13);
            if (day == todayIndex) {
                cell.setInt(R.id.widget_week_chip, "setBackgroundResource", R.drawable.widget_week_today_chip);
                cell.setTextColor(R.id.widget_week_label, Color.WHITE);
            }
            header.addView(R.id.widget_week_cells, cell);
        }
        widget.addView(R.id.widget_week_grid, header);

        List<List<WidgetLesson>> groups = new ArrayList<>(SLOTS * DAYS.length);
        for (int i = 0; i < SLOTS * DAYS.length; i++) groups.add(new ArrayList<>());
        int rows = 4;
        WidgetLesson upcoming = null;
        boolean hasCourses = false;
        if (synced) {
            for (WidgetLesson lesson : weekLessons) {
                if (lesson.date == null || lesson.name == null || lesson.name.trim().isEmpty()) continue;
                int day = lesson.date.getDayOfWeek().getValue() - 1;
                if (day >= DAYS.length) continue;
                // Android launchers have limited height. Adjacent periods share a row;
                // retain earlier empty rows and keep all evening courses in the last rows.
                int slot = Math.min(SLOTS - 1, Math.max(0, (lesson.from - 1) / 2));
                rows = Math.max(rows, slot + 1);
                groups.get(slot * DAYS.length + day).add(lesson);
                hasCourses = true;
                if (lesson.date.equals(today) && lesson.start > now
                        && (upcoming == null || lesson.start < upcoming.start)) upcoming = lesson;
            }
        }

        widget.setViewVisibility(R.id.widget_week_empty, hasCourses ? View.GONE : View.VISIBLE);
        if (!hasCourses) {
            widget.setTextViewText(R.id.widget_week_empty,
                    synced ? "本周工作日暂无课程" : "登录学校账号并同步课表");
        }

        for (int slot = 0; hasCourses && slot < rows; slot++) {
            RemoteViews row = new RemoteViews(pkg, R.layout.widget_week_row);
            for (int day = 0; day < DAYS.length; day++) {
                RemoteViews cell = cell(pkg, day == todayIndex);
                List<WidgetLesson> courses = groups.get(slot * DAYS.length + day);
                if (!courses.isEmpty()) {
                    WidgetLesson first = courses.contains(upcoming) ? upcoming : courses.get(0);
                    cell.setTextViewText(R.id.widget_week_label, WidgetCourseAliases.displayName(first.name));
                    if (courses.size() > 1) {
                        cell.setTextViewText(R.id.widget_week_overflow, "+" + (courses.size() - 1));
                        cell.setViewVisibility(R.id.widget_week_overflow, View.VISIBLE);
                    }
                    cell.setInt(R.id.widget_week_chip, "setBackgroundResource",
                            first == upcoming ? R.drawable.widget_week_course_next
                                    : COLORS[Math.floorMod(first.name.hashCode(), COLORS.length)]);
                    StringBuilder accessible = new StringBuilder("周").append(DAYS[day]);
                    for (WidgetLesson course : courses) {
                        accessible.append("，第").append(course.from).append("节 ").append(course.name);
                    }
                    cell.setContentDescription(R.id.widget_week_label, accessible.toString());
                }
                row.addView(R.id.widget_week_cells, cell);
            }
            widget.addView(R.id.widget_week_grid, row);
        }
        return widget;
    }

    private static RemoteViews cell(String pkg, boolean today) {
        RemoteViews cell = new RemoteViews(pkg, R.layout.widget_week_cell);
        if (today) cell.setInt(R.id.widget_week_cell, "setBackgroundResource", R.drawable.widget_week_cell_today);
        return cell;
    }

}
