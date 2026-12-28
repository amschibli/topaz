package app.topaz_notes;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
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

    @PluginMethod
    public void open(PluginCall call) {
        answer(call, () -> {
            File file = disk.at(call.getString("path")).toFile();
            if (!file.isFile()) throw new Disk.Problem("ENOENT", "This file is not there");
            Uri address = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".files", file);
            String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.getName().substring(file.getName().lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT));
            Intent show = new Intent(Intent.ACTION_VIEW).setDataAndType(address, type == null ? "application/octet-stream" : type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(show);
            return null;
        });
    }
}
