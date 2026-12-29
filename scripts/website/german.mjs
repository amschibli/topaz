/**
 * Makes the German page, website/de/index.html, from the English one. Run `npm run website` after each change to the English page.
 * A test fails if a text here is not on the page anymore, or if something on the German page is still English.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const at = path => fileURLToPath(new URL('../../website/' + path, import.meta.url))

/** Line breaks do not matter. Very short texts have their surroundings with them, so that nothing else is changed. */
export const TEXTS = [
  // ---- Head ----
  ['<html lang="en">', '<html lang="de-CH">'],
  ['<title>Topaz notes app</title>', '<title>Topaz: Notizen-App</title>'],
  ['Topaz is a free, self-hosted app for Markdown notes, flashcards and your calendar. Everything stays in plain files in a folder you own.', 'Topaz ist eine kostenlose App für Markdown-Notizen, Karteikarten und Kalender. Sie läuft auf deinem eigenen Computer oder Server und speichert alles in normalen Dateien.'],
  ['Topaz: notes, flashcards and calendar in a folder you own', 'Topaz: Notizen, Karteikarten und Kalender in einer App'],
  ['A free app you run yourself. Your notes stay plain files.', 'Kostenlos, quelloffen und auf deinem eigenen Gerät. Deine Notizen bleiben normale Dateien.'],
  ['<meta property="og:url" content="https://topaz-notes.app/">', '<meta property="og:url" content="https://topaz-notes.app/de/">'],
  ['https://topaz-notes.app/preview.png', 'https://topaz-notes.app/preview-de.png'],
  ['The golden gem of Topaz next to the words: Your notes, with the flashcards already in them', 'Der goldene Edelstein von Topaz, daneben steht: Notizen schreiben und gleich damit lernen'],
  ['<link rel="canonical" href="https://topaz-notes.app/">', '<link rel="canonical" href="https://topaz-notes.app/de/">'],
  // ---- Navigation ----
  ['Skip to the content', 'Zum Inhalt springen'],
  ['aria-label="Main"', 'aria-label="Hauptmenü"'], ['aria-label="Menu"', 'aria-label="Menü"'],
  ['>Learn</a>', '>Lernen</a>'], ['>Your day</a>', '>Dein Tag</a>'], ['>Pen</a>', '>Stift</a>'], ['>Files</a>', '>Dateien</a>'], ['>Privacy</a>', '>Privatsphäre</a>'],
  ['>Install</a>', '>Installieren</a>'], ['>The app</a>', '>Die App</a>'],
  ['<summary aria-label="Language">', '<summary aria-label="Sprache">'], ['<span>Language</span>', '<span>Sprache</span>'],
  ['<a href="./" hreflang="en" lang="en" aria-current="true">English</a><a href="de/" hreflang="de" lang="de">Deutsch</a>', '<a href="../" hreflang="en" lang="en">English</a><a href="./" hreflang="de" lang="de" aria-current="true">Deutsch</a>'],
  // ---- Start ----
  ['Your notes, with the flashcards already in them</h1>', 'Notizen schreiben und gleich damit lernen</h1>'],
  ['Topaz is a free app for notes, spaced repetition and your calendar. You run it yourself, and everything stays in plain files in a folder you own.', 'Topaz vereint Notizen, Karteikarten und Kalender in einer kostenlosen App. Sie läuft auf deinem eigenen Computer oder Server, und alles bleibt in normalen Dateien, die dir gehören.'],
  ['>Get Topaz</a>', '>Topaz installieren</a>'], ['See what it does</a>', 'Funktionen ansehen</a>'],
  ['aria-pressed="false">Note</button>', 'aria-pressed="false">Notiz</button>'], ['aria-pressed="true">Card</button>', 'aria-pressed="true">Karteikarte</button>'],
  // ---- The app ----
  ['Shows only what you need', 'Zeigt nur, was du brauchst'], ['When you start, choose school, IT or everything. You can switch each part on or off later.', 'Beim Start wählst du Schule, IT oder alles. Jeden Bereich kannst du später ein- oder ausschalten.'],
  ['Several people on one server', 'Mehrere Personen auf einem Server'], ['Invite your family or classmates with a link. They all get an account and notes of their own.', 'Lade Familie oder Mitschüler per Link ein. Alle erhalten ein eigenes Konto mit eigenen Notizen.'],
  ['Deleted by mistake?', 'Aus Versehen gelöscht?'], ['You can bring back deleted notes, pictures and PDFs, normally for at least 30 days.', 'Gelöschte Notizen, Bilder und PDFs kannst du zurückholen, normalerweise mindestens 30 Tage lang.'],
  ['Notes, cards and calendar in one window', 'Notizen, Karteikarten und Kalender in einem Fenster'],
  ['Install it as a program on your computer. With a server of your own, you can also use it in the browser and on your phone.', 'Topaz gibt es als Programm für deinen Computer. Mit einem eigenen Server nutzt du es zusätzlich im Browser und auf dem Handy.'],
  ['Drawing of the Topaz window: folders on the left, a note about photosynthesis in the middle, its outline and linked notes on the right', 'Das Topaz-Fenster als Zeichnung: links die Ordner, in der Mitte eine Notiz zur Photosynthese, rechts Gliederung und verlinkte Notizen'],
  ['</svg>Home</span>', '</svg>Start</span>'], ['</svg>Notes</span>', '</svg>Notizen</span>'], ['</svg>Cards</span>', '</svg>Karteikarten</span>'], ['</svg>Calendar</span>', '</svg>Kalender</span>'],
  ['</svg>Tasks</span>', '</svg>Aufgaben</span>'], ['</svg>Learn</span>', '</svg>Lernen</span>'], ['</svg>Ask AI</span>', '</svg>KI fragen</span>'], ['</svg>Search</span>', '</svg>Suchen</span>'],
  ['</svg>Biology</span>', '</svg>Biologie</span>'], ['</svg>Languages</span>', '</svg>Sprachen</span>'], ['</svg>Projects</span>', '</svg>Projekte</span>'], ['</svg>Science</span>', '</svg>Chemie</span>'],
  ['<span class="on">Photosynthesis</span><span>Plant cells</span><span>Lab report</span>', '<span class="on">Photosynthese</span><span>Pflanzenzellen</span><span>Laborbericht</span>'],
  ['<b class="ttl">Photosynthesis</b><span class="tag">#flashcards/biology</span>', '<b class="ttl">Photosynthese</b><span class="tag">#flashcards/biologie</span>'],
  ['Plants turn light, water and CO₂ into glucose and oxygen. See <span class="lnk">Plant cells</span>.', 'Pflanzen bilden aus Licht, Wasser und CO₂ Glukose und Sauerstoff. Siehe <span class="lnk">Pflanzenzellen</span>.'],
  ['<b class="sub">Light reactions</b>', '<b class="sub">Lichtreaktionen</b>'], ['<b class="sub">Calvin cycle</b>', '<b class="sub">Calvin-Zyklus</b>'],
  ['Where do they take place?<i>::</i>In the thylakoid membrane', 'Wo finden sie statt?<i>::</i>In der Thylakoidmembran'],
  ['They split <mark>water</mark> and release oxygen.', 'Sie spalten <mark>Wasser</mark> und setzen Sauerstoff frei.'],
  ['What does it produce?<i>::</i>Sugar precursors (G3P)', 'Was entsteht dabei?<i>::</i>Eine Vorstufe von Zucker (G3P)'],
  ['</span>Draw the diagram</p>', '</span>Diagramm zeichnen</p>'],
  ['<b>Outline</b><span>Light reactions</span><span>Calvin cycle</span><b>Linked from</b><span class="lnk">Plant cells</span><span class="lnk">Lab report</span><b>Properties</b><span>subject: Biology</span><span>exam: 2027-01-22</span>', '<b>Gliederung</b><span>Lichtreaktionen</span><span>Calvin-Zyklus</span><b>Verlinkt von</b><span class="lnk">Pflanzenzellen</span><span class="lnk">Laborbericht</span><b>Eigenschaften</b><span>fach: Biologie</span><span>exam: 2027-01-22</span>'],
  ['Simplified view with example notes.', 'Vereinfachte Darstellung mit Beispielnotizen.'], ['The real app, with example notes.', 'Die echte App mit Beispielnotizen.'],
  ['aria-label="What to look at"', 'aria-label="Ansicht"'], ['>On a computer</button>', '>Am Computer</button>'], ['>On a phone</button>', '>Auf dem Handy</button>'], ['>Simplified</button>', '>Vereinfacht</button>'],
  ['Topaz on a computer: folders on the left, a note about photosynthesis with a formula and flashcards on the right', 'Topaz am Computer: links die Ordner, rechts eine Notiz zur Photosynthese mit einer Formel und Karteikarten'],
  ['The same note on a phone', 'Dieselbe Notiz auf dem Handy'], ['A flashcard on a phone, with its answer and four buttons for how well you knew it', 'Eine Karteikarte auf dem Handy, mit der Antwort und vier Knöpfen dafür, wie gut du sie wusstest'],
  ...['pc', 'phone', 'card'].flatMap(x => ['light', 'dark'].map(y => [`"app/${x}-en-${y}.webp"`, `"../app/${x}-de-${y}.webp"`])),
  // ---- Learning ----
  ['Drawing of a plant cell with its parts named', 'Zeichnung einer Pflanzenzelle mit beschrifteten Teilen'],
  ['>Vacuole</text>', '>Vakuole</text>'], ['>Nucleus</text>', '>Zellkern</text>'], ['>Chloroplast</text>', '>Chloroplast</text>'], ['>Cell wall</text>', '>Zellwand</text>'],
  ['Cover a label, and it becomes a question', 'Aus Bildern werden Karteikarten'],
  ['Draw boxes over any picture in your notes, such as a diagram or a photo of the blackboard. Each box is a flashcard of its own. Try it: click a box.', 'Verdecke auf einem Schema oder einem Foto der Wandtafel, was du lernen willst. Jede verdeckte Stelle wird zu einer eigenen Karteikarte. Probier es aus: Klick auf ein Kästchen.'],
  ['For everything else, a line with <code>::</code> between question and answer is enough. The card stays in the note where you learned it.', 'Für alles andere genügt eine Zeile: Frage und Antwort, getrennt durch <code>::</code>. Die Karteikarte bleibt in der Notiz, zu der sie gehört.'],
  ['Each “Good” buys you more time', 'Was sitzt, kommt immer seltener dran'],
  ['<b>New</b></span>', '<b>Neu</b></span>'], ['<b>2 days</b>', '<b>2 Tage</b>'], ['<b>11 days</b>', '<b>11 Tage</b>'], ['<b>6 weeks</b>', '<b>6 Wochen</b>'], ['<b>5 months</b>', '<b>5 Monate</b>'],
  ['When a new card comes back with FSRS, if you answer “Good” every time.', 'So wachsen die Abstände einer neuen Karteikarte mit FSRS, wenn du jedes Mal «Gut» wählst.'],
  ['Biology exam on 22 January', 'Biologieprüfung am 22. Januar'],
  ['Twelve days of learning, four of them done, then two free days before the exam', 'Zwölf Lerntage, vier davon geschafft, danach zwei Tage ohne neue Karteikarten vor der Prüfung'],
  ['<strong>Today: 12 new cards.</strong> 96 to go, and the last two days stay free of new ones. An example.', '<strong>Heute: 12 neue Karteikarten.</strong> Danach bleiben noch 96. In den letzten zwei Tagen wird nur noch wiederholt. (Beispiel)'],
  ['Reviewed at the right time', 'Im richtigen Moment wiederholen'],
  ['Cards you know come back later, hard ones sooner. Choose the modern FSRS schedule or the classic one.', 'Was du gut kannst, kommt später wieder, Schwieriges früher. Zur Wahl stehen das moderne Verfahren FSRS und das klassische.'],
  ['Bring the cards you have', 'Vorhandene Karteikarten übernehmen'],
  ['Import Anki decks with their due dates and pictures, or a table from card2brain, Quizlet or Excel. You can export your cards at any time.', 'Importiere Anki-Stapel samt Bildern und Fälligkeiten oder eine Tabelle aus card2brain, Quizlet oder Excel. Exportieren kannst du deine Karteikarten jederzeit.'],
  ['Ready for the exam', 'Rechtzeitig bereit für die Prüfung'],
  ['Enter the date. Topaz says how many new cards to learn each day, so that all are known two days before.', 'Gib das Datum ein, und Topaz berechnet, wie viele neue Karteikarten pro Tag nötig sind. So hast du zwei Tage vor der Prüfung alle gelernt.'],
  ['Chapter by chapter', 'Kapitel für Kapitel lernen'],
  ['The headings of a note become subdecks, so you can study only React and leave HTML for tomorrow.', 'Aus den Überschriften einer Notiz werden Unterstapel. So lernst du heute nur React und morgen HTML.'],
  ['Read aloud', 'Karteikarten anhören'],
  ['Listen to a deck: first the question, then the answer when you are ready.', 'Topaz liest die Frage vor und wartet mit der Antwort, bis du bereit bist.'],
  ['For the whole class', 'Mit der Klasse teilen'],
  ['Share a note, a chapter or a whole deck with a link. Your classmates can read it and study the cards without an account, but not change anything.', 'Teile eine Notiz, ein Kapitel oder einen ganzen Stapel per Link. Zum Lesen und Lernen ist kein Konto nötig, und bearbeiten kannst nur du.'],
  // ---- The day ----
  ['Lessons, free time and tasks on one page', 'Dein ganzer Tag auf einen Blick'],
  ['Topaz puts your calendars next to what is due, and shows the gaps in between.', 'Topaz zeigt Stundenplan, Termine und fällige Aufgaben auf einer Seite. So siehst du sofort, wo noch Zeit frei ist.'],
  ['Next: Physics in 25 min, room 204', 'Als Nächstes: Physik in 25 Min., Zimmer 204'],
  ['<b>Your school’s calendar too</b>Connect a CalDAV account, or add a published link from Outlook, Microsoft 365 or Google.', '<b>Mit dem Kalender deiner Schule</b>Verbinde ein CalDAV-Konto, oder füge den Kalender-Link aus Outlook, Microsoft 365 oder Google ein.'],
  ['<b>A note for each lesson</b>One click creates it, with subject, date, room and a link to the previous lesson.', '<b>Eine Notiz pro Lektion</b>Ein Klick genügt: Fach, Datum, Zimmer und der Link zur letzten Lektion sind schon eingetragen.'],
  ['<b>Tasks find their time</b>Drag a task to a free hour. It stays in the note where you wrote it.', '<b>Aufgaben einplanen</b>Zieh eine Aufgabe auf eine freie Stunde, und sie steht im Kalender. In der Notiz bleibt sie erhalten.'],
  ['<b>“Maths exam Friday 10:00 room 204”</b>One line is enough for a new event, in English or German.', '<b>«Matheprüfung Freitag 10:00 Zimmer 204»</b>Eine Zeile genügt für einen neuen Termin, auf Deutsch oder Englisch.'],
  ['An example day.', 'So könnte ein Tag aussehen.'],
  // ---- The pen ----
  ['Write by hand, right in your notes', 'Von Hand schreiben, direkt in deinen Notizen'],
  ['Some things are quicker to draw than to type. Add a sheet of paper to a note and write on it. You can try it right here.', 'Manches ist schneller gezeichnet als getippt. Füge in deiner Notiz ein leeres Blatt ein und schreib los. Hier kannst du es gleich ausprobieren.'],
  ['<b>Pen, finger or mouse</b>Press the pen harder for a wider line. There is also a highlighter, an eraser, and arrows and boxes that come out straight.', '<b>Mit Stift, Finger oder Maus</b>Je stärker du mit dem Stift drückst, desto breiter wird der Strich. Dazu gibt es Leuchtstift, Radierer und gerade Formen wie Pfeile und Rechtecke.'],
  ['<b>Move what you wrote</b>Draw a line around it, then drag it elsewhere, resize it or change its color.', '<b>Nachträglich anpassen</b>Kreise etwas ein. Danach kannst du es verschieben, vergrössern, verkleinern oder umfärben.'],
  ['<b>Room for your hand</b>Once you use a pen, only the pen writes. Fingers scroll.', '<b>Platz für deine Hand</b>Sobald du einen Stift verwendest, schreibt nur noch er. Mit den Fingern scrollst du.'],
  ['<b>Still a file of your own</b>Each page is a normal SVG picture in your folder. Other programs can open it, too.', '<b>Als normales Bild gespeichert</b>Jede Zeichnung ist eine SVG-Datei in deinem Ordner. Auch andere Programme können sie öffnen.'],
  ['aria-label="Tools"', 'aria-label="Werkzeuge"'], ['aria-pressed="true">Pen</button>', 'aria-pressed="true">Stift</button>'], ['>Highlighter</button>', '>Leuchtstift</button>'], ['>Eraser</button>', '>Radierer</button>'], ['>Clear</button>', '>Leeren</button>'],
  ['A sheet of squared paper with a sketch: light from the sun falls on a leaf, which makes sugar', 'Skizze auf kariertem Papier: Sonnenlicht fällt auf ein Pflanzenblatt, und daraus entsteht Zucker'],
  ['Write on it. Nothing leaves your browser.', 'Schreib oder zeichne, was du willst. Nichts verlässt deinen Browser.'],
  // The handwriting of the sketch: "Licht" and "Zucker".
  ['<path d="M0 0C-1 12 0 24 1 36" /><path d="M12 15C11 22 12 30 13 36" /><path d="M12 4 12.5 4.5" /><path d="M33 17C24 13 17 20 19 28 21 36 31 36 33 26" /><path d="M34 15C34 28 36 42 32 48 28 54 20 52 18 47" /><path d="M46 -1C45 12 46 24 46 36" /><path d="M46 24C50 14 60 14 60 24 60 29 60 32 61 36" /><path d="M74 4C73 14 73 24 74 31 75 37 80 36 83 33" /><path d="M66 14C72 13 78 13 83 12" />',
    '<path d="M0 0C-1 12 0 24 1 35 6 36 10 35 15 34" /><path d="M24 15C23 22 24 30 25 36" /><path d="M24 4 24.5 4.5" /><path d="M46 19C39 12 31 19 32 27 33 37 42 38 47 32" /><path d="M56 -1C55 12 56 24 56 36" /><path d="M56 24C60 14 70 14 70 24 70 29 70 32 71 36" /><path d="M84 4C83 14 83 24 84 31 85 37 90 36 93 33" /><path d="M76 14C82 13 88 13 93 12" />'],
  ['<g transform="translate(420 284) rotate(-3)"><path d="M14 17C6 12 0 16 2 21 4 26 14 25 13 31 12 37 3 37 0 33" /><path d="M23 15C22 24 22 36 30 36 36 36 38 28 38 15" /><path d="M38 15C38 24 38 30 40 36" /><path d="M62 17C53 13 46 20 48 28 50 36 60 36 62 26" /><path d="M63 15C63 28 65 42 61 48 57 54 49 52 47 47" /><path d="M86 18C77 13 70 20 72 28 74 38 84 36 86 25" /><path d="M87 15C86 24 86 32 90 36" /><path d="M99 15C98 24 99 30 99 36" /><path d="M99 25C101 17 106 14 112 17" />',
    '<g transform="translate(408 284) rotate(-3)"><path d="M0 2C6 2 12 1 18 0 13 12 7 23 1 35 8 34 14 34 20 34" /><path d="M29 15C28 24 28 36 36 36 42 36 44 28 44 15" /><path d="M44 15C44 24 44 30 46 36" /><path d="M66 19C59 12 51 19 52 27 53 37 62 38 67 32" /><path d="M75 -1C74 12 75 24 75 36" /><path d="M88 15C84 20 80 24 76 27 81 29 85 33 89 36" /><path d="M95 26C102 26 108 24 107 19 105 13 95 14 94 25 93 37 104 38 109 31" /><path d="M117 15C116 24 117 30 117 36" /><path d="M117 25C119 17 124 14 130 17" />'],
  ['M420 307C450 302 490 304 526 298', 'M416 307C450 302 500 304 532 297'],
  // ---- Files ----
  ['Every note is a file you can open without Topaz', 'Deine Notizen lassen sich auch ohne Topaz öffnen'],
  ['They are plain Markdown files. Any text editor can open them. Obsidian can use the same folder, but you don’t need it.', 'Es sind normale Markdown-Dateien. Jeder Texteditor kann sie öffnen. Auch Obsidian kann denselben Ordner nutzen, nötig ist es aber nicht.'],
  ['aria-label="Example files"', 'aria-label="Beispieldateien"'],
  // ---- AI ----
  ['An AI that asks before it writes', 'Die KI schlägt vor, du entscheidest'],
  ['Connect Claude, Gemini, OpenAI or a model on your own server. It can search your notes, quiz you, draft cards and suggest changes. You see every line first, and nothing is written until you approve it.', 'Auf Wunsch verbindest du Claude, Gemini, OpenAI oder ein Modell auf deinem eigenen Server. Die KI durchsucht deine Notizen, fragt dich ab, entwirft Karteikarten und schlägt Änderungen vor. Du siehst jede Zeile im Voraus, und ohne deine Zustimmung wird nichts gespeichert.'],
  ['Leave it off, and no text goes to an AI. If you use it, Topaz blacks out whatever looks like a password before sending, but it can’t catch everything.', 'Solange du keine KI einrichtest, geht kein Text an eine KI. Mit KI schwärzt Topaz vor dem Senden alles, was nach einem Passwort aussieht. Eine Garantie ist das aber nicht.'],
  ['Is anything missing in my note about photosynthesis?', 'Fehlt in meiner Notiz zur Photosynthese noch etwas?'],
  ['Your note names the Calvin cycle but doesn’t say where it happens. I suggest this change:', 'Du erwähnst den Calvin-Zyklus, aber nicht, wo er stattfindet. Mein Vorschlag:'],
  ['− The Calvin cycle makes sugar.', '− Im Calvin-Zyklus entsteht Zucker.'],
  ['+ The Calvin cycle makes sugar. It runs in the stroma, with energy from the light reactions.', '+ Im Calvin-Zyklus entsteht Zucker. Er läuft im Stroma ab und nutzt die Energie aus den Lichtreaktionen.'],
  // ---- Your own ----
  ['Your server, your folder, your notes', 'Deine Notizen gehören dir'],
  ['There is no company behind Topaz and nowhere to sign up. Your devices talk to your server, and your server to your folder.', 'Hinter Topaz steht keine Firma, und du musst dich nirgends registrieren. Deine Geräte verbinden sich direkt mit deinem Server, und dieser speichert alles in deinem Ordner.'],
  ['<b>Your devices</b>PC, tablet, phone', '<b>Deine Geräte</b>PC, Tablet, Handy'], ['<b>Topaz</b>on your computer or server', '<b>Topaz</b>auf deinem Computer oder Server'], ['<b>Your folder</b>there too, or on a WebDAV server', '<b>Dein Ordner</b>am selben Ort oder auf einem WebDAV-Server'],
  ['Works without a connection', 'Funktioniert auch offline'],
  ['Every device keeps a copy of all notes. Write on the train, and Topaz syncs later.', 'Jedes Gerät hat eine Kopie aller Notizen. Was du im Zug schreibst, gleicht Topaz später ab.'],
  ['Never silently overwritten', 'Nichts wird unbemerkt überschrieben'],
  ['If two devices change the same line, both versions are kept. Older versions of a note can be restored.', 'Ändern zwei Geräte dieselbe Zeile, bleiben beide Versionen erhalten. Auch ältere Versionen einer Notiz lassen sich wiederherstellen.'],
  ['Backed up every night', 'Jede Nacht ein Backup'],
  ['Each backup is opened and checked. An encrypted copy can go to a second place.', 'Topaz öffnet und prüft jedes Backup. Auf Wunsch wird eine verschlüsselte Kopie an einem zweiten Ort gespeichert.'],
  ['No pictures from other servers', 'Keine Bilder von fremden Servern'],
  ['Topaz loads no pictures from the internet in your notes, so nobody learns when you read them.', 'Topaz lädt in Notizen keine Bilder aus dem Internet. So erfährt niemand, wann du sie liest.'],
  // ---- Server room ----
  ['Useful if you run servers, too', 'Auch für die Arbeit an Servern'],
  ['Runbooks with a start button and a log, commands with blanks to fill in, and a warning before a certificate runs out.', 'Runbooks startest du per Knopfdruck, und Topaz führt das Protokoll. Befehle können Felder zum Ausfüllen enthalten, und bevor ein Zertifikat abläuft, erhältst du eine Warnung.'],
  ['Scripts can add lines to today’s note, and AI tools such as Claude Code can search the folders you allow, over MCP.', 'Skripte können Zeilen in die Tagesnotiz schreiben. KI-Werkzeuge wie Claude Code durchsuchen über MCP die Ordner, die du freigibst.'],
  ['# a line in today’s note', '# eine Zeile in die Tagesnotiz schreiben'], ['topaz add Disk replaced, rebuild runs', 'topaz add Disk ersetzt, Rebuild läuft'], ['# the output of a command', '# die Ausgabe eines Befehls festhalten'],
  ['topaz add -c Disk space', 'topaz add -c Speicherplatz'], ['# a task with a date', '# eine Aufgabe mit Datum anlegen'], ['topaz task -d 2027-01-10 Renew certificate', 'topaz task -d 2027-01-10 Zertifikat erneuern'],
  ['aria-label="More features"', 'aria-label="Weitere Funktionen"'],
  // ---- Installing ----
  ["<h2>Download Topaz</h2>","<h2>Topaz herunterladen</h2>"],
  ["<p>Free and open source.</p>","<p>Kostenlos und quelloffen.</p>"], ['aria-label="Where Topaz runs"', 'aria-label="Wo Topaz läuft"'], ['>On one device</button>', '>Auf einem Gerät</button>'], ['>On your own server</button>', '>Auf eigenem Server</button>'],
  ["aria-label=\"Your device\"","aria-label=\"Dein Gerät\""],
  [">Download for Windows</a>",">Für Windows herunterladen</a>"],
  [">Open the downloaded file.</li>",">Öffne die heruntergeladene Datei.</li>"],
  ["Windows says that it protected your PC, because Topaz has no paid certificate. Click “More info”, then “Run anyway”.","Windows meldet, dass der Computer geschützt wurde, weil Topaz kein bezahltes Zertifikat hat. Klick auf «Weitere Informationen», dann auf «Trotzdem ausführen»."],
  ["Choose a folder for your notes and start writing. You need no account.","Wähle einen Ordner für deine Notizen und schreib los. Du brauchst kein Konto."],
  [">Mac with an Apple chip</a>",">Mac mit Apple-Chip</a>"],
  [">Mac with Intel</a>",">Mac mit Intel</a>"],
  ["Macs since late 2020 have an Apple chip. To check, open the Apple menu and “About This Mac”.","Macs seit Ende 2020 haben einen Apple-Chip. Nachsehen kannst du im Apple-Menü unter «Über diesen Mac»."],
  ["Open the downloaded file and drag Topaz into “Applications”.","Öffne die heruntergeladene Datei und zieh Topaz in den Ordner «Programme»."],
  ["Start Topaz and close the warning. It comes because Topaz has no paid certificate.","Starte Topaz und schliess die Warnung. Sie erscheint, weil Topaz kein bezahltes Zertifikat hat."],
  ["In the system settings, open “Privacy &amp; Security”, scroll down and click “Open Anyway”.","Öffne in den Systemeinstellungen «Datenschutz &amp; Sicherheit», scroll nach unten und klick auf «Dennoch öffnen»."],
  [">Other Linux</a>",">Anderes Linux</a>"],
  ["Open the downloaded file and install it. Allow the AppImage to run first, in its properties.","Öffne die heruntergeladene Datei und installiere sie. Ein AppImage musst du zuerst in seinen Eigenschaften als Programm erlauben."],
  ["<strong>This is a test version.</strong> The notes are only on this device. In the settings, under Sync, choose a folder, and Topaz puts a copy there every day you use it.","<strong>Das ist eine Testversion.</strong> Die Notizen sind nur auf diesem Gerät. Wähle in den Einstellungen unter «Synchronisation» einen Ordner, dann legt Topaz an jedem Tag, an dem du es benutzt, eine Kopie hinein."],
  [">Download for Android</a>",">Für Android herunterladen</a>"],
  ["Android asks whether your browser may install apps. Allow it.","Android fragt, ob dein Browser Apps installieren darf. Erlaube es."],
  ["Start writing. You need no account.","Schreib los. Du brauchst kein Konto."],
  [">iPhone and iPad</h3>",">iPhone und iPad</h3>"],
  ["There is no app for them yet. If Topaz runs on a server, it opens in Safari, and you can put it on your home screen.","Dafür gibt es noch keine App. Läuft Topaz auf einem Server, öffnest du es in Safari und legst es auf den Home-Bildschirm."],
  ["This guide shows how.</a>","Die Anleitung zeigt, wie (auf Englisch).</a>"],
  [">All files and what is new</a>",">Alle Dateien und Neuerungen</a>"],
  [">More about the first start</a>",">Mehr zum ersten Start (auf Englisch)</a>"],
  ["For all your devices: on a server, with Docker","Für alle Geräte: mit Docker auf einem Server"],
  ['The last command shows a setup code. Open localhost:18000, enter it, and upload your notes or start empty.', 'Der letzte Befehl zeigt einen Einrichtungscode an. Öffne localhost:18000 und gib ihn ein. Danach lädst du deine Notizen hoch oder beginnst mit einem leeren Ordner.'],
  ['Then put it on your phone, also without a domain.', 'So kommt Topaz aufs Handy, auch ohne eigene Domain (auf Englisch).'],
  ['Or just look around with example notes', 'Oder zuerst mit Beispielnotizen ausprobieren'],
  ['You need Git and Node 24. Run this, open localhost:18000 and log in with demo and demo-password.', 'Du brauchst Git und Node 24. Führe die Befehle aus, öffne localhost:18000 und melde dich mit dem Namen demo und dem Passwort demo-password an.'],
  ['class="copy">Copy</button>', 'class="copy">Kopieren</button>'],
  ['Good to know first', 'Gut zu wissen'],
  ['On a single computer, the app is all you need. For several devices, you need a computer or server that stays on. Your notes can live there, too, or on a WebDAV server such as Nextcloud.', 'Auf einem einzelnen Computer genügt die App. Für mehrere Geräte brauchst du einen Computer oder Server, der immer läuft. Deine Notizen liegen dort oder auf einem WebDAV-Server wie Nextcloud.'],
  ['To have the same notes on your phone, Topaz needs a server and an address with HTTPS. The guide shows how to get one with Tailscale, or with nginx, Caddy and Traefik.', 'Für dieselben Notizen auf dem Handy brauchst du einen Server und eine HTTPS-Adresse. Die Anleitung zeigt, wie das mit Tailscale oder mit nginx, Caddy und Traefik geht.'],
  ['An AI is not included. Claude, Gemini and OpenAI need an API key, which costs money. A model of your own doesn’t.', 'Eine KI ist nicht enthalten. Für Claude, Gemini und OpenAI brauchst du einen kostenpflichtigen API-Schlüssel, für ein eigenes Modell nicht.'],
  ['Word and PowerPoint files can be read, but not edited, in Topaz.', 'Word- und PowerPoint-Dateien kannst du in Topaz ansehen, aber nicht bearbeiten.'],
  ['The app speaks English and German.', 'Die App gibt es auf Deutsch und Englisch, die Anleitungen nur auf Englisch.'],
  ['It is free and open source, under the AGPL 3.0. <a href="https://github.com/amschibli/topaz">Read the code on GitHub</a>.', 'Topaz ist kostenlos und Open Source (AGPL 3.0). <a href="https://github.com/amschibli/topaz">Den Code findest du auf GitHub</a>.'],
  // ---- Footer ----
  ['Free software, AGPL-3.0', 'Freie Software, AGPL-3.0'], ['Source code on GitHub</a>', 'Quellcode auf GitHub</a>'],
  ['Topaz is independent of Anki, Obsidian and Nextcloud. This page loads nothing from other websites.', 'Topaz ist unabhängig von Anki, Obsidian und Nextcloud. Diese Seite lädt keine Inhalte von anderen Websites.'],
  ['<a href="contact/">Contact and privacy</a>', '<a href="kontakt/">Kontakt und Datenschutz</a>'],
  ['Back to the top</a>', 'Nach oben</a>'],
  // ---- What the script writes ----
  ["['Where does photosynthesis take place?', 'In the chloroplasts'], ['The [...] holds the DNA of a cell.', 'The nucleus holds the DNA of a cell.']", "['Wo findet die Photosynthese statt?', 'In den Chloroplasten'], ['Der [...] enthält die DNA einer Zelle.', 'Der Zellkern enthält die DNA einer Zelle.']"],
  ['<b># Plant cells</b><br><i>#flashcards/biology</i><br><br>Where does photosynthesis take place?<i>::</i>In the chloroplasts<br><br>The <mark>==nucleus==</mark> holds the DNA of a cell.', '<b># Pflanzenzellen</b><br><i>#flashcards/biologie</i><br><br>Wo findet die Photosynthese statt?<i>::</i>In den Chloroplasten<br><br>Der <mark>==Zellkern==</mark> enthält die DNA einer Zelle.'],
  ['One text, 2 cards', 'Ein Text, 2 Karteikarten'],
  ["['Again', '1 min'], ['Hard', '6 min'], ['Good', '10 min'], ['Easy', '8 days']", "['Nochmal', '1 min'], ['Schwer', '6 min'], ['Gut', '10 min'], ['Einfach', '8 Tage']"],
  ['>Show answer</button>', '>Antwort anzeigen</button>'], ['>Card ${at + 1} of ${CARDS.length}<', '>Karteikarte ${at + 1} von ${CARDS.length}<'],
  ["['Vacuole', 166", "['Vakuole', 166"], ["['Nucleus', 372", "['Zellkern', 372"], ["['Cell wall', 32", "['Zellwand', 32"],
  ['`${BOXES[i][0]}. Cover it again` : `Hidden label ${i + 1}. Show it`', '`${BOXES[i][0]}. Wieder abdecken` : `Abgedeckte Beschriftung ${i + 1}. Anzeigen`'],
  ["'In your note:\\n![[plant-cell.png]]\\n'", "'In deiner Notiz:\\n![[pflanzenzelle.png]]\\n'"], ["'- one line for each box'", "'- eine Zeile pro Kästchen'"],
  ["'Biology', 'Lab 2', '#3044e4'", "'Biologie', 'Labor 2', '#3044e4'"], ["'Physics', 'Room 204'", "'Physik', 'Zimmer 204'"], ["'Free until 13:00'", "'Frei bis 13:00'"], ["'Learn 24 biology cards', 'Planned from your tasks'", "'24 Karteikarten in Biologie', 'Eingeplante Aufgabe'"], ["'Dentist'", "'Zahnarzt'"],
  ['An empty sheet. It is all yours.', 'Ein leeres Blatt. Es gehört ganz dir.'], ['In Topaz, “Save and close” puts this page into your note.', 'In Topaz landet deine Zeichnung mit «Speichern und schliessen» in der Notiz.'],
  ["['Photosynthesis.md', 'A note', `<h3>Photosynthesis</h3><p>Plants turn light, water and CO₂ into glucose and oxygen. This happens in the <mark>chloroplasts</mark>, see <span class=\"lnk\">Plant cells</span>.</p><blockquote><b>For the exam</b><br>Know the two stages: light reactions and Calvin cycle.</blockquote>", "['Photosynthese.md', 'Eine Notiz', `<h3>Photosynthese</h3><p>Pflanzen bilden aus Licht, Wasser und CO₂ Glukose und Sauerstoff. Das geschieht in den <mark>Chloroplasten</mark>, siehe <span class=\"lnk\">Pflanzenzellen</span>.</p><blockquote><b>Für die Prüfung</b><br>Beide Phasen erklären können: Lichtreaktionen und Calvin-Zyklus.</blockquote>"],
  ['Links, tags, tables, formulas, diagrams and code with colours. A graph shows how your notes connect.', 'Mit Links, Tags, Tabellen, Formeln, Diagrammen und farbigem Code. Der Graph zeigt, wie deine Notizen zusammenhängen.'],
  ["['Exams.base', 'A table made from notes', `<h3>Exams</h3>", "['Prüfungen.base', 'Eine Tabelle aus Notizen', `<h3>Prüfungen</h3>"],
  ['<th>Note</th><th>Date</th><th>Room</th>', '<th>Notiz</th><th>Datum</th><th>Zimmer</th>'], ['>Maths</td><td>15 Jan</td>', '>Mathe</td><td>15. Jan.</td>'], ['>Biology</td><td>22 Jan</td><td>Lab 2</td>', '>Biologie</td><td>22. Jan.</td><td>Labor 2</td>'], ['>Physics</td><td>5 Feb</td>', '>Physik</td><td>5. Feb.</td>'],
  ['It reads the properties of your notes and follows every change. Click a column to sort.', 'Die Tabelle entsteht aus den Eigenschaften deiner Notizen und ist immer aktuell. Zum Sortieren klickst du auf eine Spalte.'],
  ["['Lecture 4.pdf', 'A PDF with your marks', `<h3>Lecture 4, page 12</h3><p>The light reactions take place in the thylakoid membrane. <mark>Water is split, and oxygen is released.</mark> The energy is stored in ATP and NADPH.</p><blockquote>“Water is split, and oxygen is released.”<br><span class=\"lnk\">Lecture 4, page 12</span>", "['Vorlesung 4.pdf', 'Ein PDF mit deinen Markierungen', `<h3>Vorlesung 4, Seite 12</h3><p>Die Lichtreaktionen finden in der Thylakoidmembran statt. <mark>Wasser wird gespalten, und Sauerstoff wird frei.</mark> Die Energie wird in ATP und NADPH gespeichert.</p><blockquote>«Wasser wird gespalten, und Sauerstoff wird frei.»<br><span class=\"lnk\">Vorlesung 4, Seite 12</span>"],
  ['Highlight, draw and write in PDFs. A quote goes into your note with a link back to its page, and the marks are saved in the PDF itself.', 'In PDFs kannst du markieren, zeichnen und schreiben. Zitate übernimmst du samt Link zur Seite in deine Notiz. Die Markierungen werden direkt im PDF gespeichert.'],
  ["['Lab report.md', 'Tasks inside a note', `<h3>Lab report</h3>", "['Laborbericht.md', 'Aufgaben in einer Notiz', `<h3>Laborbericht</h3>"], ['Write down the results</label>', 'Ergebnisse aufschreiben</label>'], ['Draw the diagram 📅', 'Diagramm zeichnen 📅'], ['Ana: Send the photos', 'Ana: Fotos schicken'],
  ['All open tasks also appear on one page, sorted by date. Tasks for other people are listed by name.', 'Alle offenen Aufgaben stehen zusätzlich auf einer eigenen Seite, nach Datum sortiert. Aufgaben für andere sind dort nach Namen aufgeführt.'],
  ['>Start again</button>', '>Von vorn</button>'], ['>Approve</button>', '>Übernehmen</button>'], ['>Discard</button>', '>Verwerfen</button>'], ["'Written into the note.'", "'In der Notiz gespeichert.'"], ["'Nothing was changed.'", "'Die Notiz bleibt unverändert.'"],
  ['Pause flashcards you do not need for now', 'Karteikarten pausieren, die du gerade nicht brauchst'],
  ['Search that forgives typing mistakes', 'Suche, die Tippfehler verzeiht'], ['Search by meaning, with a model on your server', 'Suche nach Bedeutung statt Wortlaut, mit einem Modell auf deinem Server'], ['Kanban boards', 'Kanban-Boards'], ['Voice notes, turned into text by an AI', 'Sprachnotizen, von einer KI in Text umgewandelt'],
  ['Two notes side by side, and tabs', 'Tabs und zwei Notizen nebeneinander'], ['Templates and a daily note', 'Vorlagen und Tagesnotizen'], ['Save web pages without the ads', 'Webseiten ohne Werbung speichern'], ['Word and PowerPoint files to read and quote', 'Aus Word- und PowerPoint-Dateien zitieren'],
  ['Reminders on your phone, with quiet times', 'Erinnerungen auf dem Handy, mit Ruhezeiten'], ['A focus timer and a daily goal', 'Fokus-Timer und Tagesziel'], ['Plugins that can only do what you allow', 'Plugins, die nur das dürfen, was du erlaubst'], ['Weekly review', 'Wochenrückblick'],
  ['Notes for meetings, with open tasks carried over', 'Sitzungsnotizen, die offene Aufgaben übernehmen'], ['Spelling and grammar with your own LanguageTool', 'Rechtschreib- und Grammatikprüfung mit eigenem LanguageTool'], ['Issues from GitHub, GitLab and Forgejo', 'Issues aus GitHub, GitLab und Forgejo'], ['Mails that become notes or tasks', 'Aus Mails werden Notizen oder Aufgaben'],
  ['Your own scripts as commands', 'Eigene Skripte als Befehle'], ['Login with fingerprint, face or PIN', 'Anmelden mit Fingerabdruck, Gesicht oder PIN'], ['A shortcut for nearly everything', 'Tastenkürzel für fast alles'],
  ["b.textContent = 'Copied'", "b.textContent = 'Kopiert'"], ["b.textContent = 'Select the text to copy it'", "b.textContent = 'Bitte von Hand markieren und kopieren'"], ["b.textContent = 'Copy'}", "b.textContent = 'Kopieren'}"],
  // ---- One folder further down ----
  ['url(fonts/', 'url(../fonts/'], ['href="logo.svg"', 'href="../logo.svg"'], ['src="logo.svg"', 'src="../logo.svg"'],
]

/** The German page, and the texts of the list that are not on the English one. */
export function german(english) {
  const missing = []
  // What was translated is put aside, so that a later text cannot change it again.
  const done = []
  let page = english
  for (const [en, de] of TEXTS) {
    const pattern = new RegExp(en.trim().split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g')
    let found = false
    page = page.replace(pattern, () => { found = true; done.push(de); return `\u0001${done.length - 1}\u0002` })
    if (!found) missing.push(en)
  }
  const note = '<!-- Made by scripts/website/german.mjs from the English page. Changes here get lost. -->\n'
  return { page: page.replace(/\u0001(\d+)\u0002/g, (_, i) => done[i]).replace('<!DOCTYPE html>\n', () => '<!DOCTYPE html>\n' + note), missing, left: page.replace(/\u0001\d+\u0002/g, '\u0001') }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { page, missing } = german(readFileSync(at('index.html'), 'utf8'))
  if (missing.length) { console.error('Not on the English page anymore:\n' + missing.map(m => '- ' + m).join('\n')); process.exit(1) }
  mkdirSync(at('de'), { recursive: true })
  writeFileSync(at('de/index.html'), page)
  console.log('website/de/index.html is up to date')
}
