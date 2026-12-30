package app.topaz_notes;

import java.io.File;
import java.io.FileInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Answers the address of pictures, sounds and films in a note as the server does it (/api/attachment in server/src/app.ts). It needs nothing of Android. */
final class Attachments {

    static final class Answer {
        int status = 200;
        String reason = "OK";
        String type = "text/plain";
        final Map<String, String> headers = new LinkedHashMap<>();
        InputStream body = new java.io.ByteArrayInputStream(new byte[0]);
    }

    /** The same as in server/src/attachments.ts. Everything else is only a download. */
    static final Map<String, String> TYPES = new HashMap<>();

    static {
        String[] all = {
            "png", "image/png", "jpg", "image/jpeg", "jpeg", "image/jpeg", "gif", "image/gif", "webp", "image/webp", "avif", "image/avif", "bmp", "image/bmp", "svg", "image/svg+xml",
            "mp3", "audio/mpeg", "m4a", "audio/mp4", "ogg", "audio/ogg", "oga", "audio/ogg", "opus", "audio/ogg", "wav", "audio/wav", "flac", "audio/flac",
            "mp4", "video/mp4", "webm", "video/webm", "mov", "video/quicktime"
        };
        for (int i = 0; i < all.length; i += 2) TYPES.put(all[i], all[i + 1]);
    }

    private static final Pattern RANGE = Pattern.compile("bytes=(\\d*)-(\\d*)");

    /** @param range the part that a film asks for, or null */
    static Answer answer(Disk disk, String path, String range) {
        Answer a = new Answer();
        a.headers.put("X-Content-Type-Options", "nosniff");
        a.headers.put("Cache-Control", "no-cache");
        // An SVG opened on its own could otherwise run scripts with access to the notes.
        a.headers.put("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'; frame-ancestors 'none'; sandbox");
        try {
            if (path == null || path.isEmpty() || path.toLowerCase(Locale.ROOT).endsWith(".md") || path.indexOf('\\') >= 0) throw new Disk.Problem("EACCES", "This is not an attachment");
            for (int i = 0; i < path.length(); i++) if (path.charAt(i) < 0x20) throw new Disk.Problem("EACCES", "This is not an attachment");
            for (String part : path.split("/")) if (part.isEmpty() || part.startsWith(".")) throw new Disk.Problem("EACCES", "This is not an attachment");
            File file = disk.at(path).toFile();
            if (!disk.stat(path).file) throw new Disk.Problem("ENOENT", "This is not a file");
            long size = file.length();
            long from = 0;
            long to = size - 1;
            Matcher part = range == null ? null : RANGE.matcher(range.trim());
            if (part != null && part.matches() && !(part.group(1).isEmpty() && part.group(2).isEmpty())) {
                if (part.group(1).isEmpty()) from = Math.max(0, size - Long.parseLong(part.group(2)));
                else {
                    from = Long.parseLong(part.group(1));
                    if (!part.group(2).isEmpty()) to = Math.min(to, Long.parseLong(part.group(2)));
                }
                if (from > to) {
                    a.status = 416;
                    a.reason = "Range Not Satisfiable";
                    a.headers.put("Content-Range", "bytes */" + size);
                    return a;
                }
                a.status = 206;
                a.reason = "Partial Content";
                a.headers.put("Content-Range", "bytes " + from + "-" + to + "/" + size);
            }
            InputStream in = new FileInputStream(file);
            try {
                for (long left = from; left > 0; ) {
                    long skipped = in.skip(left);
                    if (skipped <= 0) break;
                    left -= skipped;
                }
            } catch (IOException e) {
                try { in.close(); } catch (IOException ignored) {}
                throw e;
            }
            String fileName = file.getName();
            int dot = fileName.lastIndexOf('.');
            String ext = dot >= 0 && dot < fileName.length() - 1 ? fileName.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
            String type = TYPES.get(ext);
            a.type = type == null ? "application/octet-stream" : type;
            a.headers.put("Accept-Ranges", "bytes");
            a.headers.put("Content-Length", String.valueOf(to - from + 1));
            String encoded = java.net.URLEncoder.encode(fileName, "UTF-8").replace("+", "%20");
            a.headers.put("Content-Disposition", (type == null ? "attachment" : "inline") + "; filename*=UTF-8''" + encoded);
            a.body = new Part(in, to - from + 1);
        } catch (Disk.Problem | IOException | NumberFormatException e) {
            a.status = 404;
            a.reason = "Not Found";
        }
        return a;
    }

    /** Ends after so many bytes. */
    private static final class Part extends FilterInputStream {
        private long left;

        Part(InputStream in, long left) {
            super(in);
            this.left = left;
        }

        @Override
        public int read() throws IOException {
            if (left <= 0) return -1;
            int b = super.read();
            if (b >= 0) left--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (left <= 0) return len == 0 ? 0 : -1;
            int n = super.read(b, off, (int) Math.min(len, left));
            if (n > 0) left -= n;
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            long done = super.skip(Math.min(n, left));
            left -= done;
            return done;
        }

        @Override
        public int available() throws IOException {
            return (int) Math.min(super.available(), left);
        }

        @Override
        public boolean markSupported() {
            return false;
        }
    }
}
