package cn.nynu.campusdemo;

import java.time.LocalDate;

final class WidgetLesson {
    final LocalDate date;
    final int from, to;
    final String name, room, time;
    final long start;

    WidgetLesson(LocalDate date, int from, int to, String name, String room, String time, long start) {
        this.date = date;
        this.from = from;
        this.to = to;
        this.name = name;
        this.room = room;
        this.time = time;
        this.start = start;
    }
}
