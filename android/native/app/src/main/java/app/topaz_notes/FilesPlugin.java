package app.topaz_notes;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/** What the page of the app can ask of Android (src/files.ts). Capacitor calls these one after the other, not in the thread of the screen. */
@CapacitorPlugin(name = "Files")
public class FilesPlugin extends Plugin {

    /** The folder with the notes. It belongs to the app, so nobody else can read it, and it goes away with the app. */
    static File folder(android.content.Context context) {
        return new File(context.getFilesDir(), "notes");
    }

    private interface Work {
        JSObject run() throws Exception;
    }

    private static final class Saving {
        final Uri place;
        final OutputStream out;

        Saving(Uri place, OutputStream out) {
            this.place = place;
            this.out = out;
        }
    }

    private Disk disk;
    private int count = 0;
    private final Map<Integer, Saving> saving = new HashMap<>();

    @Override
    public void load() {
        try {
            disk = new Disk(folder(getContext()));
        } catch (java.io.IOException e) {
            throw new IllegalStateException("There is no place for the notes", e);
        }
    }

    private void answer(PluginCall call, Work work) {
        try {
            JSObject out = work.run();
            if (out == null) call.resolve();
            else call.resolve(out);
        } catch (Disk.Problem e) {
            call.reject(e.getMessage(), e.code);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()), "EIO", e);
        }
    }

    private static JSObject json(Disk.Entry e) {
        return new JSObject().put("name", e.name).put("dir", e.dir).put("file", e.file).put("ino", e.ino).put("mtimeMs", e.mtimeMs).put("size", e.size);
    }

    @PluginMethod
    public void stat(PluginCall call) {
        answer(call, () -> json(disk.stat(call.getString("path"))));
    }

    @PluginMethod
    public void list(PluginCall call) {
        answer(call, () -> {
            JSArray entries = new JSArray();
            for (Disk.Entry e : disk.list(call.getString("path"))) entries.put(json(e));
            return new JSObject().put("entries", entries);
        });
    }

    @PluginMethod
    public void read(PluginCall call) {
        // Numbers come as whole or as broken ones, as it fits.
        answer(call, () -> new JSObject().put("data", Base64.encodeToString(disk.read(call.getString("path"), call.getData().getLong("from"), call.getData().getInt("length")), Base64.NO_WRAP)));
    }

    @PluginMethod
    public void append(PluginCall call) {
        answer(call, () -> {
            disk.append(call.getString("path"), Base64.decode(call.getString("data", ""), Base64.DEFAULT), Boolean.TRUE.equals(call.getBoolean("create", false)));
            return null;
        });
    }

    @PluginMethod
    public void sync(PluginCall call) {
        answer(call, () -> {
            disk.sync(call.getString("path"));
            return null;
        });
    }

    @PluginMethod
    public void rename(PluginCall call) {
        answer(call, () -> {
            disk.rename(call.getString("from"), call.getString("to"));
            return null;
        });
    }

    @PluginMethod
    public void unlink(PluginCall call) {
        answer(call, () -> {
            disk.unlink(call.getString("path"));
            return null;
        });
    }

    @PluginMethod
    public void mkdir(PluginCall call) {
        answer(call, () -> {
            disk.mkdir(call.getString("path"));
            return null;
        });
    }

    @PluginMethod
    public void rmdir(PluginCall call) {
        answer(call, () -> {
            disk.rmdir(call.getString("path"));
            return null;
        });
    }

    // ---- Files that leave the app ----

    @PluginMethod
    public void saveAs(PluginCall call) {
        Intent ask = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        ask.addCategory(Intent.CATEGORY_OPENABLE);
        ask.setType(call.getString("type", "application/octet-stream"));
        ask.putExtra(Intent.EXTRA_TITLE, call.getString("name", "topaz"));
        try {
            startActivityForResult(call, ask, "placeChosen");
        } catch (ActivityNotFoundException e) {
            call.reject("This device cannot save files");
        }
    }

    @ActivityCallback
    private void placeChosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        // Without a number, the user changed their mind.
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve();
            return;
        }
        answer(call, () -> {
            OutputStream out = getContext().getContentResolver().openOutputStream(data.getData(), "wt");
            if (out == null) throw new java.io.IOException("The file could not be opened");
            synchronized (saving) {
                saving.put(++count, new Saving(data.getData(), out));
                return new JSObject().put("id", count);
            }
        });
    }

    private Saving savingOf(PluginCall call, boolean last) throws java.io.IOException {
        synchronized (saving) {
            Integer id = call.getInt("id", 0);
            Saving s = last ? saving.remove(id) : saving.get(id);
            if (s == null) throw new java.io.IOException("This file is not open");
            return s;
        }
    }

    @PluginMethod
    public void saveMore(PluginCall call) {
        answer(call, () -> {
            savingOf(call, false).out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            return null;
        });
    }

    @PluginMethod
    public void saveEnd(PluginCall call) {
        answer(call, () -> {
            Saving s = savingOf(call, true);
            boolean ok = Boolean.TRUE.equals(call.getBoolean("ok", false));
            try {
                s.out.close();
            } finally {
                // Half a file must not look like a whole one.
                if (!ok) DocumentsContract.deleteDocument(getContext().getContentResolver(), s.place);
            }
            return null;
        });
    }

    // ---- Copies of the notes in a folder outside of the app ----

    private static final int BOTH = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    private SharedPreferences kept() {
        return getContext().getSharedPreferences("copies", android.content.Context.MODE_PRIVATE);
    }

    /** The chosen folder, or null. */
    private Uri copyFolder() {
        String s = kept().getString("folder", null);
        return s == null ? null : Uri.parse(s);
    }

    private static Uri inside(Uri tree) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
    }

    /** One thing that Android knows about a file or folder there, or null if it is gone. */
    private String about(Uri document, String column) {
        try (Cursor c = getContext().getContentResolver().query(document, new String[] { column }, null, null, null)) {
            return c != null && c.moveToFirst() ? c.getString(0) : null;
        } catch (RuntimeException e) {
            // Deleted, on a card that was taken out, or no longer allowed.
            return null;
        }
    }

    private JSObject folderInfo() {
        Uri tree = copyFolder();
        if (tree == null) return new JSObject();
        boolean allowed = false;
        for (UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) allowed |= p.getUri().equals(tree) && p.isWritePermission();
        String name = allowed ? about(inside(tree), DocumentsContract.Document.COLUMN_DISPLAY_NAME) : null;
        if (name != null) kept().edit().putString("name", name).apply();
        return new JSObject().put("name", name != null ? name : kept().getString("name", "?")).put("ok", name != null);
    }

    private void release(Uri tree) {
        if (tree == null) return;
        try {
            getContext().getContentResolver().releasePersistableUriPermission(tree, BOTH);
        } catch (SecurityException e) {
            // Android has taken it back already.
        }
    }

    @PluginMethod
    public void folder(PluginCall call) {
        answer(call, this::folderInfo);
    }

    @PluginMethod
    public void chooseFolder(PluginCall call) {
        try {
            startActivityForResult(call, new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(BOTH | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION), "folderChosen");
        } catch (ActivityNotFoundException e) {
            call.reject("This device cannot choose folders");
        }
    }

    @ActivityCallback
    private void folderChosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri tree = result.getData() == null ? null : result.getData().getData();
        // Without a name, the user changed their mind.
        if (result.getResultCode() != Activity.RESULT_OK || tree == null) {
            call.resolve();
            return;
        }
        answer(call, () -> {
            Uri before = copyFolder();
            getContext().getContentResolver().takePersistableUriPermission(tree, BOTH);
            kept().edit().putString("folder", tree.toString()).remove("name").apply();
            if (!tree.equals(before)) release(before);
            return folderInfo();
        });
    }

    @PluginMethod
    public void forgetFolder(PluginCall call) {
        answer(call, () -> {
            release(copyFolder());
            kept().edit().clear().apply();
            return null;
        });
    }

    @PluginMethod
    public void copyNew(PluginCall call) {
        answer(call, () -> {
            Uri tree = copyFolder();
            if (tree == null) throw new java.io.IOException("There is no folder for copies");
            Uri file = DocumentsContract.createDocument(getContext().getContentResolver(), inside(tree), "application/zip", call.getString("name", "Topaz.zip"));
            if (file == null) throw new java.io.IOException("The file could not be opened");
            OutputStream out;
            try {
                out = getContext().getContentResolver().openOutputStream(file, "w");
            } catch (Exception e) {
                try { DocumentsContract.deleteDocument(getContext().getContentResolver(), file); } catch (Exception ignored) {}
                throw e;
            }
            if (out == null) {
                try { DocumentsContract.deleteDocument(getContext().getContentResolver(), file); } catch (Exception ignored) {}
                throw new java.io.IOException("The file could not be opened");
            }
            synchronized (saving) {
                saving.put(++count, new Saving(file, out));
                return new JSObject().put("id", count).put("place", file.toString());
            }
        });
    }

    /** A file in the chosen folder (never the folder itself). The page can ask for nothing else. */
    private Uri copyAt(PluginCall call) throws java.io.IOException {
        Uri file = Uri.parse(call.getString("place", ""));
        Uri tree = copyFolder();
        if (tree == null || !file.toString().startsWith(tree + "/document/")) throw new java.io.IOException("This file is not in the folder for copies");
        if (DocumentsContract.getDocumentId(file).equals(DocumentsContract.getTreeDocumentId(tree))) throw new java.io.IOException("This file is not in the folder for copies");
        return file;
    }

    @PluginMethod
    public void copySize(PluginCall call) {
        answer(call, () -> {
            String size = about(copyAt(call), DocumentsContract.Document.COLUMN_SIZE);
            long n = -1;
            if (size != null) {
                try { n = Long.parseLong(size); } catch (NumberFormatException ignored) {}
            }
            return new JSObject().put("size", n);
        });
    }

    @PluginMethod
    public void copyDelete(PluginCall call) {
        answer(call, () -> {
            DocumentsContract.deleteDocument(getContext().getContentResolver(), copyAt(call));
            return null;
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        answer(call, () -> {
            String path = call.getString("path");
            if (path == null || path.isEmpty() || path.indexOf('\\') >= 0) throw new Disk.Problem("EACCES", "This path is not allowed");
            for (int i = 0; i < path.length(); i++) if (path.charAt(i) < 0x20) throw new Disk.Problem("EACCES", "This path is not allowed");
            for (String part : path.split("/")) if (part.isEmpty() || part.startsWith(".")) throw new Disk.Problem("EACCES", "This path is not allowed");
            File file = disk.at(path).toFile();
            if (!file.isFile()) throw new Disk.Problem("ENOENT", "This file is not there");
            Uri address = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".files", file);
            String fileName = file.getName();
            int dot = fileName.lastIndexOf('.');
            String ext = dot >= 0 && dot < fileName.length() - 1 ? fileName.substring(dot + 1).toLowerCase(java.util.Locale.ROOT) : "";
            String type = ext.isEmpty() ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            Intent show = new Intent(Intent.ACTION_VIEW).setDataAndType(address, type == null ? "application/octet-stream" : type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (getActivity() == null) throw new java.io.IOException("The app is closing");
            getActivity().startActivity(show);
            return null;
        });
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (saving) {
            for (Saving s : saving.values()) {
                try { s.out.close(); } catch (Exception ignored) {}
            }
            saving.clear();
        }
        super.handleOnDestroy();
    }
}
