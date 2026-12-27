package app.topaz_notes;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/** Lets the tests use Disk.java and Attachments.java on this computer (javaDisk.ts). One question and one answer per line. */
public final class JavaDisk {

    private static final PrintStream OUT = new PrintStream(System.out, true, StandardCharsets.UTF_8);

    private static String text(String s) {
        return new String(Base64.getDecoder().decode(s), StandardCharsets.UTF_8);
    }

    private static String quoted(String s) {
        return '"' + Base64.getEncoder().encodeToString(s.getBytes(StandardCharsets.UTF_8)) + '"';
    }

    private static String json(Disk.Entry e) {
        return "{\"name\":" + quoted(e.name) + ",\"dir\":" + e.dir + ",\"file\":" + e.file + ",\"ino\":" + e.ino + ",\"mtimeMs\":" + e.mtimeMs + ",\"size\":" + e.size + "}";
    }

    public static void main(String[] args) throws Exception {
        Disk disk = new Disk(new File(args[0]));
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        for (String line; (line = in.readLine()) != null; ) {
            String[] a = line.split(" ", -1);
            String out = "null";
            String error = "null";
            try {
                switch (a[1]) {
                    case "stat" -> out = json(disk.stat(text(a[2])));
                    case "list" -> {
                        StringBuilder all = new StringBuilder("[");
                        for (Disk.Entry e : disk.list(text(a[2]))) all.append(all.length() > 1 ? "," : "").append(json(e));
                        out = all.append("]").toString();
                    }
                    case "read" -> out = '"' + Base64.getEncoder().encodeToString(disk.read(text(a[2]), Long.parseLong(a[3]), Integer.parseInt(a[4]))) + '"';
                    case "append" -> disk.append(text(a[2]), Base64.getDecoder().decode(a[3]), a[4].equals("true"));
                    case "sync" -> disk.sync(text(a[2]));
                    case "rename" -> disk.rename(text(a[2]), text(a[3]));
                    case "unlink" -> disk.unlink(text(a[2]));
                    case "mkdir" -> disk.mkdir(text(a[2]));
                    case "rmdir" -> disk.rmdir(text(a[2]));
                    case "attachment" -> {
                        Attachments.Answer r = Attachments.answer(disk, text(a[2]), a[3].isEmpty() ? null : text(a[3]));
                        StringBuilder h = new StringBuilder("{");
                        r.headers.forEach((k, v) -> h.append(h.length() > 1 ? "," : "").append('"').append(k.toLowerCase()).append("\":").append(quoted(v)));
                        out = "{\"status\":" + r.status + ",\"type\":\"" + r.type + "\",\"headers\":" + h + "},\"body\":\"" + Base64.getEncoder().encodeToString(r.body.readAllBytes()) + "\"}";
                    }
                    default -> throw new IllegalArgumentException(a[1]);
                }
            } catch (Disk.Problem e) {
                error = "{\"code\":\"" + e.code + "\",\"message\":" + quoted(String.valueOf(e.getMessage())) + "}";
            }
            OUT.println("{\"id\":" + a[0] + ",\"value\":" + out + ",\"error\":" + error + "}");
        }
    }
}
