package cn.nynu.campusdemo;

import java.text.Normalizer;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Local-only shortlist; an unknown course is not evidence that it has no assignments. */
final class HomeworkCourseScope {
    private static final Pattern SEASON = Pattern.compile("(20\\d{2})年?([春秋])");
    private static final Pattern YEAR_TERM = Pattern.compile(
            "(?<!\\d)(20\\d{2}|\\d{2})[-/](20\\d{2}|\\d{2})(?:[-/(]|学年第?)([12一二])(?:学期)?(?!\\d)");
    private static final Pattern SUFFIX = Pattern.compile(
            "[-_:]?(?:\\(?(?:20\\d{2}年?[春秋](?:季|期|学期)?|(?:20\\d{2}|\\d{2})[-/](?:20\\d{2}|\\d{2})(?:[-/(]|学年第?)[12一二](?:学期)?)\\)?)$");

    private final LocalDate start;
    private final String term;
    private final Set<String> names = new HashSet<>();

    HomeworkCourseScope(LocalDate start, Iterable<String> courses) {
        this.start = start;
        int year = start.getYear();
        boolean fall = start.getMonthValue() >= 8;
        term = (fall ? year : year - 1) + (fall ? "-1" : "-2");
        for (String course : courses) {
            String key = nameKey(course);
            if (!key.isEmpty()) names.add(key);
        }
    }

    boolean hasNames() { return !names.isEmpty(); }

    boolean matches(String name, String starts) {
        String label = semester(name);
        if (!label.isEmpty()) return term.equals(label);
        if (names.contains(nameKey(name))) return true;
        try {
            LocalDate date = LocalDate.parse(starts);
            return !date.isBefore(start) && date.isBefore(start.plusDays(140));
        } catch (java.time.DateTimeException e) {
            return false;
        }
    }

    static String normalize(String value) {
        String canonical = Normalizer.normalize(value, Normalizer.Form.NFKC);
        StringBuilder key = new StringBuilder(canonical.length());
        for (int i = 0; i < canonical.length();) {
            int cp = canonical.codePointAt(i);
            i += Character.charCount(cp);
            if (Character.isWhitespace(cp) || Character.isSpaceChar(cp) || cp == 0x85) continue;
            key.appendCodePoint(cp == '—' || cp == '–' ? '-' : cp);
        }
        return key.toString().toLowerCase(Locale.ROOT);
    }

    static String nameKey(String name) {
        return SUFFIX.matcher(normalize(name)).replaceFirst("")
                .replace("中国近现代史纲要", "中国近代史纲要");
    }

    static String semester(String name) {
        String value = normalize(name);
        Matcher year = YEAR_TERM.matcher(value);
        if (year.find()) {
            int first = 2000 + Integer.parseInt(year.group(1)) % 100;
            if (Integer.parseInt(year.group(2)) % 100 == (first + 1) % 100)
                return first + ("1一".contains(year.group(3)) ? "-1" : "-2");
        }
        Matcher season = SEASON.matcher(value);
        if (!season.find()) return "";
        int first = Integer.parseInt(season.group(1));
        return "秋".equals(season.group(2)) ? first + "-1" : (first - 1) + "-2";
    }
}
