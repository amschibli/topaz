package app.topaz_notes;

import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.AccessDeniedException;
import java.nio.file.DirectoryNotEmptyException;
import java.nio.file.FileAlreadyExistsException;
import java.nio.file.FileSystemException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.NoSuchFileException;
import java.nio.file.NotDirectoryException;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The files of the notes. Each function does one simple thing. What makes saving safe is in server/src/localVault.ts, as on every other system.
 * It needs nothing of Android, so that the tests can use it on a computer (android/test/JavaDisk.java).
 */
final class Disk {

    /** Has the codes that Node also has. */
    static final class Problem extends Exception {
        final String code;

        Problem(String code, String message) {
            super(message);
            this.code = code;
        }
    }

    static final class Entry {
        String name;
        boolean dir;
        boolean file;
        long ino;
        double mtimeMs;
        long size;
    }

    private interface Work<T> {
        T run() throws IOException, Problem;
    }

    private static final Pattern INO = Pattern.compile("ino=(-?\\d+)");
    private static final int MAX_READ = 8 * 1024 * 1024;
    private final Path root;

    Disk(File root) throws IOException {
        this.root = root.toPath();
        Files.createDirectories(this.root);
    }

    /** Never leaves the folder. The server has checked the path already. */
    Path at(String path) throws Problem {
        if (path == null || path.startsWith("/") || path.indexOf('\0') >= 0 || path.indexOf('\\') >= 0) throw new Problem("EACCES", "This path is not allowed");
        Path cur = root;
        if (!path.isEmpty()) {
            for (String part : path.split("/")) {
                if (part.isEmpty() || part.equals("..") || part.equals(".")) throw new Problem("EACCES", "This path is not allowed");
                cur = cur.resolve(part);
                if (Files.isSymbolicLink(cur)) throw new Problem("EACCES", "This path is not allowed");
            }
        }
        return cur;
    }

    private Path nonRoot(String path) throws Problem {
        Path p = at(path);
        if (p.equals(root)) throw new Problem("EACCES", "This folder has to stay");
        return p;
    }

    Entry stat(String path) throws Problem {
        return named(() -> entry(at(path)));
    }

    List<Entry> list(String path) throws Problem {
        return named(() -> {
            List<Entry> out = new ArrayList<>();
            try (java.nio.file.DirectoryStream<Path> all = Files.newDirectoryStream(at(path))) {
                for (Path p : all) {
                    // One can go away meanwhile.
                    try {
                        out.add(entry(p));
                    } catch (NoSuchFileException e) {
                        continue;
                    }
                }
            } catch (java.nio.file.DirectoryIteratorException e) {
                throw e.getCause();
            }
            return out;
        });
    }

    byte[] read(String path, long from, int length) throws Problem {
        if (from < 0 || length < 0 || length > MAX_READ) throw new Problem("EINVAL", "Invalid read bounds");
        return named(() -> {
            Path p = nonRoot(path);
            if (Files.isDirectory(p, LinkOption.NOFOLLOW_LINKS)) throw new Problem("EISDIR", "This is a folder");
            try (FileChannel f = FileChannel.open(p, StandardOpenOption.READ)) {
                long left = Math.max(0, Math.min(length, f.size() - from));
                ByteBuffer b = ByteBuffer.allocate((int) left);
                while (b.hasRemaining()) if (f.read(b, from + b.position()) < 0) break;
                byte[] out = new byte[b.position()];
                System.arraycopy(b.array(), 0, out, 0, out.length);
                return out;
            }
        });
    }

    /** Adds to the end. With "create", the file must not be there yet. */
    void append(String path, byte[] data, boolean create) throws Problem {
        named(() -> {
            Path p = nonRoot(path);
            try (FileChannel f = create ? FileChannel.open(p, StandardOpenOption.WRITE, StandardOpenOption.CREATE_NEW) : FileChannel.open(p, StandardOpenOption.WRITE, StandardOpenOption.APPEND)) {
                ByteBuffer b = ByteBuffer.wrap(data);
                while (b.hasRemaining()) f.write(b);
            }
            return null;
        });
    }

    /** Waits until it is really on the disk. */
    void sync(String path) throws Problem {
        named(() -> {
            try (FileChannel f = FileChannel.open(at(path), StandardOpenOption.READ)) {
                f.force(true);
            }
            return null;
        });
    }

    /** Takes the place of what has this name, in one step. There is never a moment without a file. */
    void rename(String from, String to) throws Problem {
        named(() -> Files.move(nonRoot(from), nonRoot(to), StandardCopyOption.ATOMIC_MOVE));
    }

    void unlink(String path) throws Problem {
        named(() -> {
            Path p = nonRoot(path);
            if (Files.isDirectory(p, LinkOption.NOFOLLOW_LINKS)) throw new Problem("EISDIR", "This is a folder");
            Files.delete(p);
            return null;
        });
    }

    void mkdir(String path) throws Problem {
        named(() -> Files.createDirectory(nonRoot(path)));
    }

    /** Only an empty one. */
    void rmdir(String path) throws Problem {
        named(() -> {
            Path p = nonRoot(path);
            if (!entry(p).dir) throw new Problem("ENOTDIR", "This is not a folder");
            Files.delete(p);
            return null;
        });
    }

    private static Entry entry(Path p) throws IOException, Problem {
        BasicFileAttributes a = Files.readAttributes(p, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
        Entry e = new Entry();
        e.name = p.getFileName().toString();
        e.dir = a.isDirectory();
        e.file = a.isRegularFile();
        // Each version of a file has a number of its own. Without it, a newer version might look like the one before.
        Matcher ino = INO.matcher(String.valueOf(a.fileKey()));
        if (!ino.find()) throw new Problem("EIO", "This device does not number its files");
        e.ino = Long.parseLong(ino.group(1));
        e.mtimeMs = a.lastModifiedTime().to(java.util.concurrent.TimeUnit.MICROSECONDS) / 1000.0;
        e.size = a.size();
        return e;
    }

    private static <T> T named(Work<T> work) throws Problem {
        try {
            return work.run();
        } catch (IOException e) {
            throw new Problem(codeOf(e), String.valueOf(e.getMessage()));
        }
    }

    private static String codeOf(IOException e) {
        if (e instanceof NoSuchFileException) return "ENOENT";
        if (e instanceof FileAlreadyExistsException) return "EEXIST";
        if (e instanceof DirectoryNotEmptyException) return "ENOTEMPTY";
        if (e instanceof NotDirectoryException) return "ENOTDIR";
        if (e instanceof AccessDeniedException) return "EACCES";
        String why = String.valueOf(e instanceof FileSystemException ? ((FileSystemException) e).getReason() : e.getMessage());
        if (why.contains("Not a directory")) return "ENOTDIR";
        if (why.contains("Is a directory")) return "EISDIR";
        if (why.contains("not empty")) return "ENOTEMPTY";
        if (why.contains("No space left")) return "ENOSPC";
        if (why.contains("name too long")) return "ENAMETOOLONG";
        if (why.contains("Invalid argument")) return "EINVAL";
        if (why.contains("Read-only")) return "EROFS";
        return "EIO";
    }
}
