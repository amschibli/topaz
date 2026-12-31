/**
 * Makes the guide in both languages, website/guide/index.html and website/de/anleitung/index.html. Run `npm run website` after each change here.
 * Names of buttons stand in {braces}, in English as in the app. The German ones come from web/src/de.ts, so a name that the app no longer has is noticed.
 */
import { de as WORDS } from '../../web/src/de.ts'

const DOCS = 'https://github.com/amschibli/topaz/blob/main/docs/'
/** Each picture is there in both languages and for a light and a dark screen: guide/<name>-<en or de>-<light or dark>.webp */
export const TASKS = [
  {
    id: ['first-note', 'erste-notiz'], picture: 'note', size: [1400, 868],
    title: ['Write your first note', 'Die erste Notiz schreiben'],
    about: ['A note is a text file in your folder. Topaz saves it while you write.', 'Eine Notiz ist eine Textdatei in deinem Ordner. Topaz speichert sie, während du schreibst.'],
    steps: [
      ['Choose {New note} and start writing. You can give it a name later.', 'Wähle {New note} und schreibe los. Einen Namen kannst du später geben.'],
      ['Type <code>/</code> to insert a table, a picture or a list of tasks.', 'Tippe <code>/</code>, um eine Tabelle, ein Bild oder eine Aufgabenliste einzufügen.'],
      ['Type <code>[[</code> and choose another note to link to it.', 'Tippe <code>[[</code> und wähle eine andere Notiz, um sie zu verlinken.'],
      ['Find it again with {Search notes} above the list.', 'Über {Search notes} oberhalb der Liste findest du sie wieder.'],
    ],
    alt: ['A note about photosynthesis, with the folders beside it', 'Eine Notiz über Photosynthese, daneben die Ordner'],
  },
  {
    id: ['flashcards', 'karteikarten'], picture: 'cards', size: [1400, 912],
    title: ['Make flashcards and learn them', 'Karteikarten erstellen und lernen'],
    about: ['Flashcards are part of your notes. Topaz asks you again just before you would forget.', 'Karteikarten stehen in deinen Notizen. Topaz fragt dich wieder, kurz bevor du etwas vergisst.'],
    steps: [
      ['Write a tag at the top of the note, such as <code>#flashcards/biology</code>. The word after the slash is the deck.', 'Schreibe oben in die Notiz ein Tag, zum Beispiel <code>#flashcards/Biologie</code>. Das Wort nach dem Schrägstrich ist der Stapel.'],
      ['Write each card on a line of its own, with two colons: <code>Which gas do plants release?::Oxygen</code>', 'Schreibe jede Karte auf eine eigene Zeile, mit zwei Doppelpunkten: <code>Welches Gas geben Pflanzen ab?::Sauerstoff</code>'],
      ['Open {Flashcards} and choose the deck.', 'Öffne {Flashcards} und wähle den Stapel.'],
      ['Answer in your head, choose {Show answer}, and say how well you knew it: {Again}, {Hard}, {Good} or {Easy}.', 'Antworte im Kopf, wähle {Show answer} und sage, wie gut du es wusstest: {Again}, {Hard}, {Good} oder {Easy}.'],
    ],
    tip: ['In the simple mode, the button {Create flashcard} asks for the question and the answer, and you need no signs. With an AI, {Create flashcards with AI} in the menu ⋯ of a note suggests cards.', 'Im einfachen Modus fragt der Knopf {Create flashcard} nach Frage und Antwort, ganz ohne Zeichen. Mit einer KI schlägt {Create flashcards with AI} im Menü ⋯ einer Notiz Karten vor.'],
    alt: ['A flashcard with its answer, and four buttons below it', 'Eine Karteikarte mit Antwort, darunter vier Knöpfe'],
  },
  {
    id: ['hide-labels', 'bild-verdecken'], picture: 'cover', shape: 'narrow', size: [1120, 1439],
    title: ['Cover a label in a picture', 'Beschriftungen in einem Bild verdecken'],
    about: ['Good for anatomy, maps and diagrams: each covered label becomes a flashcard.', 'Gut für Anatomie, Karten und Schemas: Aus jeder verdeckten Beschriftung wird eine Karteikarte.'],
    steps: [
      ['Drag a picture into a note, or paste it with Ctrl+V.', 'Ziehe ein Bild in eine Notiz oder füge es mit Ctrl+V ein.'],
      ['Open the menu ⋯ of the note and choose {Hide parts of a picture as flashcards}.', 'Öffne das Menü ⋯ der Notiz und wähle {Hide parts of a picture as flashcards}.'],
      ['Draw a box over a label, and write below what is there. Do this for each label.', 'Ziehe ein Kästchen über eine Beschriftung und schreibe darunter, was dort steht. Das machst du für jede Beschriftung.'],
      ['Choose {Save}. The cards are in {Flashcards} now.', 'Wähle {Save}. Die Karten sind jetzt unter {Flashcards}.'],
    ],
    tip: ['Topaz writes some lines with numbers below the picture. They say where the boxes are, so leave them as they are. To change a box, open the same menu again.', 'Topaz schreibt unter das Bild einige Zeilen mit Zahlen. Darin steht, wo die Kästchen sind, also lass sie so. Um ein Kästchen zu ändern, öffnest du dasselbe Menü nochmals.'],
    alt: ['A plant cell with four covered labels, and a field for each answer', 'Eine Pflanzenzelle mit vier verdeckten Beschriftungen und einem Feld für jede Antwort'],
  },
  {
    id: ['exam', 'pruefung-vorbereiten'], picture: 'exam', size: [1400, 1042],
    title: ['Prepare for an exam', 'Eine Prüfung vorbereiten'],
    about: ['Topaz spreads your cards over the days until the exam.', 'Topaz verteilt deine Karten auf die Tage bis zur Prüfung.'],
    steps: [
      ['Open {Learn} and choose {Add exam}.', 'Öffne {Learn} und wähle {Add exam}.'],
      ['Enter the name, the date and the deck, then choose {Save}.', 'Gib Name, Datum und Stapel ein und wähle {Save}.'],
      ['Come back each day and choose {Learn now}. You get as many cards as you need to be ready in time.', 'Komm jeden Tag vorbei und wähle {Learn now}. Du bekommst so viele Karten, dass du rechtzeitig fertig bist.'],
      ['With {Practice exam}, you check yourself before it counts.', 'Mit {Practice exam} prüfst du dich, bevor es zählt.'],
    ],
    tip: ['With an AI, {Learning goals…} shows what is still missing in your notes, and {Summary…} writes one page to read.', 'Mit einer KI zeigt {Learning goals…}, was in deinen Notizen noch fehlt, und {Summary…} schreibt dir eine Seite zum Durchlesen.'],
    alt: ['The page for learning, with an exam in 22 days and what to do today', 'Die Seite zum Lernen, mit einer Prüfung in 22 Tagen und dem, was heute ansteht'],
  },
  {
    id: ['old-exam', 'alte-pruefung'], picture: 'old', size: [1400, 1172],
    title: ['Practise with an old exam', 'Mit einer alten Prüfung üben'],
    about: ['You solve it against the clock, and an AI says what is still missing. This needs an AI, see <a href="#ai">below</a>.', 'Du löst sie auf Zeit, und eine KI sagt dir, was noch fehlt. Dafür brauchst du eine KI, siehe <a href="#ki">unten</a>.'],
    steps: [
      ['Open {Learn} and choose {Practise an old exam…}.', 'Öffne {Learn} und wähle {Practise an old exam…}.'],
      ['Add the exam as a PDF, Word file or photo, and the solutions if you have them. Choose {Find the tasks}.', 'Füge die Prüfung als PDF, Word-Datei oder Foto hinzu, und die Lösungen, falls du sie hast. Wähle {Find the tasks}.'],
      ['Look at the tasks and correct them if needed. {Start} starts the clock.', 'Sieh dir die Aufgaben an und korrigiere sie, wenn nötig. {Start} startet die Uhr.'],
      ['Write your answers and choose {Hand in}. You then see points, what was missing, and flashcards for your gaps.', 'Schreibe deine Antworten und wähle {Hand in}. Danach siehst du Punkte, was gefehlt hat, und Karteikarten für deine Lücken.'],
    ],
    tip: ['The points are an estimate, and the AI can be wrong. The exam and your answers go to the AI service, so only use exams that you are allowed to have.', 'Die Punkte sind eine Schätzung, und die KI kann sich irren. Prüfung und Antworten gehen an den KI-Dienst. Verwende deshalb nur Prüfungen, die du haben darfst.'],
    alt: ['The result of an old exam: points for each task, what was right and what is missing', 'Das Ergebnis einer alten Prüfung: Punkte pro Aufgabe, was richtig war und was fehlt'],
  },
  {
    id: ['calendar', 'kalender'], picture: 'week', size: [1400, 952],
    title: ['Use the calendar', 'Den Kalender verwenden'],
    about: ['Lessons, free time and tasks are on one page.', 'Lektionen, freie Zeit und Aufgaben stehen auf einer Seite.'],
    steps: [
      ['Open {Calendar} and choose {New event}.', 'Öffne {Calendar} und wähle {New event}.'],
      ['One line is enough: <code>Maths exam Friday 10:00 room 204</code>. Look at what Topaz made of it, and choose {Save}.', 'Eine Zeile genügt: <code>Matheprüfung Freitag 10:00 Zimmer 204</code>. Schau, was Topaz daraus gemacht hat, und wähle {Save}.'],
      ['The pencil beside a lesson makes a note for it.', 'Der Stift neben einer Lektion legt eine Notiz dazu an.'],
      ['Drag a task into a free hour of the week to plan it.', 'Ziehe eine Aufgabe in eine freie Stunde der Woche, um sie einzuplanen.'],
    ],
    tip: ['Does your school publish its calendar? Add it in {Settings}, {Calendar and tasks}, {Add calendar by link}. That also works with Outlook and Google.', 'Gibt deine Schule ihren Kalender heraus? Füge ihn unter {Settings}, {Calendar and tasks}, {Add calendar by link} hinzu. Das geht auch mit Outlook und Google.'],
    alt: ['A school week in the calendar, with lessons and two tasks', 'Eine Schulwoche im Kalender, mit Lektionen und zwei Aufgaben'],
  },
  {
    id: ['handwriting', 'handschrift'], picture: 'pen', size: [1400, 912],
    title: ['Write by hand', 'Von Hand schreiben'],
    about: ['For sketches, formulas and everything that is quicker with a pen. A finger or the mouse works, too.', 'Für Skizzen, Formeln und alles, was mit dem Stift schneller geht. Finger oder Maus gehen auch.'],
    steps: [
      ['Open a note and choose {Write by hand} above it. On a phone, it is in the menu ⋯.', 'Öffne eine Notiz und wähle oben {Write by hand}. Auf dem Handy steht es im Menü ⋯.'],
      ['Write. Above are the pen, highlighter, eraser and shapes, and the kind of paper.', 'Schreibe. Oben findest du Stift, Marker, Radierer und Formen sowie das Papier.'],
      ['Choose {Save and close}. The page is in your note now.', 'Wähle {Save and close}. Die Seite steht jetzt in deiner Notiz.'],
      ['Click the drawing to go on with it.', 'Klicke auf die Zeichnung, um weiterzumachen.'],
    ],
    alt: ['A sketch on squared paper: light falls on a leaf, which makes sugar', 'Eine Skizze auf kariertem Papier: Licht fällt auf ein Blatt, und daraus wird Zucker'],
  },
  {
    id: ['phone', 'handy'], picture: 'phone', size: [640, 1247], shape: 'tall',
    title: ['Put Topaz on your phone', 'Topaz aufs Handy holen'],
    about: ['The phone opens Topaz from your server and then works without a connection, too.', 'Das Handy öffnet Topaz von deinem Server und funktioniert danach auch ohne Verbindung.'],
    steps: [
      [`You need Topaz <a href="${DOCS}install.md">on a server</a>, with an address that begins with <code>https://</code>. The <a href="${DOCS}phone.md">guide for phones</a> shows two ways to get one.`, `Du brauchst Topaz <a href="${DOCS}install.md">auf einem Server</a>, mit einer Adresse, die mit <code>https://</code> beginnt. Die <a href="${DOCS}phone.md">Anleitung für Handys</a> (englisch) zeigt zwei Wege dazu.`],
      ['Android: open the address in Chrome, then the menu with the three dots, and install the app.', 'Android: Öffne die Adresse in Chrome, dann das Menü mit den drei Punkten, und installiere die App.'],
      ['iPhone and iPad: open the address in Safari, then <b>Share</b> and <b>Add to Home Screen</b>.', 'iPhone und iPad: Öffne die Adresse in Safari, dann <b>Teilen</b> und <b>Zum Home-Bildschirm</b>.'],
      ['Log in, and wait until {Synced} is shown. Your notes are on the phone now.', 'Melde dich an und warte, bis {Synced} steht. Deine Notizen sind jetzt auf dem Handy.'],
    ],
    tip: ['{Settings}, {Reminders} tells you when cards are due.', 'Unter {Settings}, {Reminders} lässt du dich an fällige Karten erinnern.'],
    alt: ['The start page of Topaz on a phone', 'Die Startseite von Topaz auf dem Handy'],
  },
  {
    id: ['backup', 'sicherung'], picture: 'backup', size: [1400, 1140],
    title: ['Keep your notes safe', 'Notizen sichern'],
    about: ['Topaz makes a backup by itself: a server each night, the desktop app each day that it is open.', 'Topaz sichert von selbst: auf einem Server jede Nacht, in der Desktop-App an jedem Tag, an dem sie offen ist.'],
    steps: [
      ['Open {Settings}, {Sync}. {Last backup} shows when it was, and {Back up now} makes one at once.', 'Öffne {Settings}, {Sync}. {Last backup} zeigt, wann es war, und {Back up now} macht sofort eine.'],
      ['These copies are on the same disk. Save one somewhere else from time to time with {Download as ZIP}.', 'Diese Kopien liegen auf derselben Festplatte. Speichere ab und zu eine an einem anderen Ort, mit {Download as ZIP}.'],
      ['Deleted something? {Deleted notes and files} brings it back.', 'Etwas gelöscht? {Deleted notes and files} holt es zurück.'],
      ['Want an older text of a note? Choose {Version history} in its menu ⋯.', 'Du willst einen älteren Text einer Notiz? Wähle {Version history} in ihrem Menü ⋯.'],
    ],
    alt: ['The settings for syncing, with the last backup', 'Die Einstellungen zur Synchronisation, mit der letzten Sicherung'],
  },
  {
    id: ['ai', 'ki'], picture: 'ai', size: [1400, 868],
    title: ['Ask an AI about your notes', 'Eine KI zu deinen Notizen fragen'],
    about: ['You choose the AI yourself. Without one, everything else works just the same.', 'Die KI wählst du selbst. Ohne funktioniert alles andere genau gleich.'],
    steps: [
      ['Open {Settings}, {AI}, and choose Claude, Gemini, OpenAI or a server of your own. Most of them want an API key, and may cost something.', 'Öffne {Settings}, {AI} und wähle Claude, Gemini, OpenAI oder einen eigenen Server. Die meisten wollen einen API-Schlüssel und kosten vielleicht etwas.'],
      ['Choose {Test connection}, then {Save and use}.', 'Wähle {Test connection}, dann {Save and use}.'],
      ['Open {Ask AI} and ask. The answer says which notes it comes from.', 'Öffne {Ask AI} und frage. In der Antwort steht, aus welchen Notizen sie kommt.'],
      ['If the AI wants to change a note, you see every line first. Nothing is written until you agree.', 'Will die KI eine Notiz ändern, siehst du zuerst jede Zeile. Ohne deine Zustimmung wird nichts geschrieben.'],
    ],
    tip: ['Your question and the notes that the AI reads go to the service that you chose.', 'Deine Frage und die Notizen, die die KI liest, gehen an den Dienst, den du gewählt hast.'],
    alt: ['A question to the AI beside a note, with an answer from it', 'Eine Frage an die KI neben einer Notiz, mit einer Antwort daraus'],
  },
]
const TEXTS = {
  title: ['Guide · Topaz', 'Anleitung · Topaz'],
  description: ['How to do the most important things in Topaz, step by step and with pictures: notes, flashcards, exams, calendar, handwriting and backups.', 'Das Wichtigste in Topaz, Schritt für Schritt und mit Bildern: Notizen, Karteikarten, Prüfungen, Kalender, Handschrift und Sicherung.'],
  heading: ['How to use Topaz', 'So verwendest du Topaz'],
  intro: ['Ten short guides. Choose what you want to do.', 'Zehn kurze Anleitungen. Wähle, was du tun willst.'],
  missing: ['<b>A button is missing?</b> Topaz can hide what you do not need, and the simple mode hides a lot. Open {Settings}, {What you see}, and switch it on.', '<b>Ein Knopf fehlt?</b> Topaz kann ausblenden, was du nicht brauchst, und der einfache Modus blendet viel aus. Öffne {Settings}, {What you see} und schalte es ein.'],
  install: ['Not installed yet? <a href="../#install">Download Topaz</a>', 'Noch nicht installiert? <a href="../#install">Topaz herunterladen</a>'],
  contents: ['Contents', 'Inhalt'],
  tip: ['Good to know', 'Gut zu wissen'],
  more: ['More details are in the <a href="https://github.com/amschibli/topaz#readme">documentation on GitHub</a>. Something is wrong or unclear? <a href="https://github.com/amschibli/topaz/issues">Tell us there</a>.', 'Mehr Einzelheiten stehen in der <a href="https://github.com/amschibli/topaz#readme">Dokumentation auf GitHub</a> (englisch). Etwas stimmt nicht oder ist unklar? <a href="https://github.com/amschibli/topaz/issues">Melde es dort</a>.'],
  made: ['The pictures show made-up notes.', 'Die Bilder zeigen erfundene Notizen.'],
}

/** The page in English (0) or German (1). */
export function guide(l) {
  const lang = ['en', 'de'][l]
  const root = ['../', '../../'][l]
  const name = s => {
    if (!Object.hasOwn(WORDS, s)) throw new Error(`The app has no button “${s}”`)
    return l ? WORDS[s] : s
  }
  const text = pair => pair[l].replace(/\{([^}]+)\}/g, (_, s) => `<b>${name(s)}</b>`).replaceAll('…</b>.', '…</b>')
  const section = x => {
    const file = theme => `${root}guide/${x.picture}-${lang}-${theme}.webp`
    const [width, height] = x.size
    return `    <section id="${x.id[l]}"${x.shape ? ` class="${x.shape}"` : ''}>
      <h2>${x.title[l]}</h2>
      <p>${text(x.about)}</p>
      <ol>
${x.steps.map(s => `        <li>${text(s)}</li>`).join('\n')}
      </ol>
      <picture><source srcset="${file('dark')}" media="(prefers-color-scheme: dark)"><img src="${file('light')}" width="${width}" height="${height}" loading="lazy" alt="${x.alt[l]}"></picture>${x.tip ? `
      <p class="tip"><b>${TEXTS.tip[l]}:</b> ${text(x.tip)}</p>` : ''}
    </section>`
  }
  const here = ['guide/', 'de/anleitung/']
  return `<!DOCTYPE html>
<!-- Made by scripts/website/guide.mjs. Changes here get lost. -->
<html lang="${['en', 'de-CH'][l]}">

<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${TEXTS.title[l]}</title>
  <meta name="description" content="${TEXTS.description[l]}">
  <link rel="canonical" href="https://topaz-notes.app/${here[l]}">
  <link rel="alternate" hreflang="en" href="https://topaz-notes.app/${here[0]}">
  <link rel="alternate" hreflang="de" href="https://topaz-notes.app/${here[1]}">
  <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#0c0d11" media="(prefers-color-scheme: dark)">
  <link rel="icon" href="${root}logo.svg">
  <style>
    @font-face { font-family: "Atkinson Next"; src: url(${root}fonts/next.woff2) format("woff2"); font-weight: 200 800; font-display: swap }
    @font-face { font-family: "Atkinson Mono"; src: url(${root}fonts/mono.woff2) format("woff2"); font-weight: 200 800; font-display: swap }
    :root {
      color-scheme: light dark;
      --bg: light-dark(#fff, #0c0d11);
      --ink: light-dark(#0e1015, #f1f2f6);
      --dim: light-dark(#565b69, #a3a9b8);
      --pale: light-dark(#f4f5f8, #13151b);
      --line: light-dark(#e1e4ea, #292d38);
      --accent: light-dark(#3044e4, #98a7ff)
    }
    * { box-sizing: border-box; min-width: 0 }
    html { scroll-behavior: smooth; scroll-padding-top: 20px }
    body { margin: 0; background: var(--bg); color: var(--ink); font: 17px/1.6 "Atkinson Next", system-ui, sans-serif; overflow-wrap: break-word }
    header, main, footer { max-width: 860px; margin: 0 auto; padding: 0 20px }
    header { display: flex; align-items: center; justify-content: space-between; min-height: 68px }
    header a { display: inline-flex; align-items: center; min-height: 44px }
    .logo { gap: 10px; font-weight: 750; font-size: 1.2rem; text-decoration: none }
    .logo img { width: 30px; height: 30px }
    main { padding-block: clamp(28px, 6vw, 64px) }
    h1 { margin: 0; font-size: clamp(2rem, 6vw, 3rem); line-height: 1.08; letter-spacing: -.03em; text-wrap: balance }
    h2 { margin: 0; font-size: clamp(1.5rem, 4vw, 2rem); line-height: 1.15; letter-spacing: -.02em; text-wrap: balance }
    p { margin: 12px 0 0; max-width: 66ch }
    a { color: inherit; text-underline-offset: 3px }
    main a { color: var(--accent) }
    code { padding: 1px 5px; border-radius: 5px; background: var(--pale); font: .9em "Atkinson Mono", ui-monospace, Menlo, Consolas, monospace }
    :focus-visible { outline: 3px solid var(--accent); outline-offset: 3px }
    nav ol { columns: 2; column-gap: 32px; margin: 28px 0 0; padding: 0 0 0 1.6em }
    nav li { padding: 5px 0; break-inside: avoid }
    section { margin-top: clamp(48px, 8vw, 80px) }
    section ol { max-width: 66ch; margin: 16px 0 0; padding-left: 1.6em }
    section li { padding: 4px 0 4px 4px }
    li::marker { color: var(--dim); font-weight: 650 }
    section img { display: block; width: 100%; height: auto; margin-top: 22px; border: 1px solid var(--line); border-radius: 12px }
    .narrow img { max-width: 560px }
    .tall img { max-width: 300px }
    .tip { padding: 12px 16px; border-radius: 10px; background: var(--pale) }
    section .tip { margin-top: 18px }
    footer { padding-block: 24px; border-top: 1px solid var(--line); color: var(--dim); font-size: .95rem }
    @media (max-width: 560px) { nav ol { columns: 1 } }
    @media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto } }
  </style>
</head>

<body>
  <header><a class="logo" href="../"><img src="${root}logo.svg" alt="">Topaz</a><a href="${['../de/anleitung/" hreflang="de" lang="de">Deutsch', '../../guide/" hreflang="en" lang="en">English'][l]}</a></header>
  <main>
    <h1>${TEXTS.heading[l]}</h1>
    <p>${TEXTS.intro[l]} ${TEXTS.install[l]}</p>
    <nav aria-label="${TEXTS.contents[l]}">
      <ol>
${TASKS.map(x => `        <li><a href="#${x.id[l]}">${x.title[l]}</a></li>`).join('\n')}
      </ol>
    </nav>
    <p class="tip">${text(TEXTS.missing)}</p>
${TASKS.map(section).join('\n')}
  </main>
  <footer>
    <p>${TEXTS.more[l]}</p>
    <p>${TEXTS.made[l]}</p>
  </footer>
</body>

</html>
`
}
