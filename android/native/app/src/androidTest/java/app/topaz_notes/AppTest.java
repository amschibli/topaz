package app.topaz_notes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.os.SystemClock;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Uses the finished app on a real Android. Everything that needs no Android is checked before (android/test). */
@RunWith(AndroidJUnit4.class)
public class AppTest {

    private final File notes = FilesPlugin.folder(InstrumentationRegistry.getInstrumentation().getTargetContext());

    private static String js(ActivityScenario<MainActivity> app, String code) throws Exception {
        AtomicReference<String> out = new AtomicReference<>();
        CountDownLatch done = new CountDownLatch(1);
        app.onActivity(a -> a.getBridge().getWebView().evaluateJavascript(code, v -> {
            out.set(v);
            done.countDown();
        }));
        assertTrue("The page does not answer", done.await(30, TimeUnit.SECONDS));
        return out.get();
    }

    /** Waits for what a longer piece of code gives back. */
    private static String later(ActivityScenario<MainActivity> app, String code) throws Exception {
        js(app, "window.testOut = null; (async () => { " + code + " })().then(v => { window.testOut = String(v) }, e => { window.testOut = 'failed: ' + e })");
        for (int i = 0; i < 240; i++) {
            String v = js(app, "window.testOut");
            if (!"null".equals(v)) return v.substring(1, v.length() - 1);
            SystemClock.sleep(250);
        }
        throw new AssertionError("Never ready: " + code);
    }

    private static String page(ActivityScenario<MainActivity> app) throws Exception {
        String shown = "";
        for (int i = 0; i < 360; i++) {
            shown = js(app, "document.querySelector('nav') ? 'yes' : (document.body ? document.body.innerText.slice(0, 300) : '')");
            if ("\"yes\"".equals(shown)) return shown;
            SystemClock.sleep(250);
        }
        throw new AssertionError("The app did not start. It shows: " + shown + " " + js(app, "navigator.userAgent"));
    }

    @Test
    public void keepsNotesOnTheDevice() throws Exception {
        String answer;
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            page(app);
            assertEquals("ready", later(app, "return (await (await fetch('/api/session')).json()).state"));
            answer = later(app, "const r = await fetch('/api/file', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: 'School/Grüsse.md', content: 'Zürich', baseEtag: null, baseContent: '' }) }); return r.status");
            assertEquals("200", answer);
            assertEquals("Zürich", new String(Files.readAllBytes(new File(notes, "School/Grüsse.md").toPath()), StandardCharsets.UTF_8));
            for (String name : new File(notes, "School").list()) assertFalse(name, name.endsWith(".tmp"));

            // A picture comes from the program itself, not from the server in the page.
            Files.write(new File(notes, "p.svg").toPath(), "<svg xmlns='http://www.w3.org/2000/svg' width='7' height='5'/>".getBytes(StandardCharsets.UTF_8));
            assertEquals("7", later(app, "const i = new Image(); i.src = '/api/attachment?path=p.svg'; await i.decode(); return i.naturalWidth"));
            assertEquals("404", later(app, "return (await fetch('/api/attachment?path=none.png')).status"));
            // No folder for copies was chosen yet, and nothing is written without one.
            assertEquals("null", later(app, "return await window.topazCopies.folder()"));
            assertTrue(later(app, "return await window.topazCopies.write('a.zip', () => {})").contains("There is no folder for copies"));
            assertTrue(later(app, "return await window.topazCopies.remove('content://other/document/1')").contains("not in the folder"));
            // Nothing outside can be reached.
            assertTrue(later(app, "return (await fetch('https://example.org/')).status").startsWith("failed"));
        }
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            page(app);
            assertEquals("Zürich", later(app, "return (await (await fetch('/api/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths: ['School/Grüsse.md'] }) })).json())[0].content"));
            // The numbers of the files are really there. The server knows by them which version it has seen.
            assertTrue(new Disk(notes).stat("School/Grüsse.md").ino > 0);
        }
    }
}
