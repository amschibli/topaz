<img src="web/public/logo.svg" width="88" alt="">

# Topaz

A free app for school and university, from the first note to the exam. It runs on your own computer, without an account and without a cloud, and your notes are
plain Markdown files in a folder you choose. For the same notes on all your devices, you can run it on a server of your own.

> **This is a beta version.** Topaz is new and still being tested. Keep a second copy of your notes ([how](docs/desktop.md#where-everything-is)), and report what goes wrong
> [on GitHub](https://github.com/amschibli/topaz/issues) or to info@topaz-notes.app.

[**Download it**](https://topaz-notes.app/#install) for Windows, macOS or Linux, or read the [guide](https://topaz-notes.app/guide/), also [in German](https://topaz-notes.app/de/anleitung/).

- **Notes** with links, tags, search, graph, tables, diagrams, templates and version history. They also work offline.
- **Flashcards** with spaced repetition, written in the notes themselves, and exam plans. Anki decks and tables with cards can be imported and exported.
- **Calendar, tasks and boards**, with your calendars from CalDAV servers.
- **AI if you want it**: Claude, Gemini, OpenAI, Ollama or a server of your own. It answers questions about your notes and changes nothing without your approval.
- **PDFs** to read, quote, highlight, draw and write in. The marks are in the file, so other programs show them too.
- **Works with** the task app of your phone, LanguageTool, GitHub, GitLab, Forgejo and your mailbox, if you want it.
- **For IT work**: runbooks, commands with placeholders, lines from scripts into your notes, and access for AI tools over MCP.
- **Your own tools:** scripts and services as commands, and MCP servers for the AI.
- In English and German.

**Nothing else is needed.** You can start empty or with a folder you already have. The notes stay plain Markdown files, so you can open them
with other programs such as Obsidian too, or move them there one day. [Topaz with other programs](docs/integrations.md) says what works together, and how to bring your notes and cards along.

## Install it

**On one computer**, as an ordinary program for Windows, macOS or Linux: [download it](https://github.com/amschibli/topaz/releases/latest), start it and choose a
folder. It needs no account, no Docker and no server. The [guide](docs/desktop.md) says what to do about the warning at the first start, and what is different.

**For all your devices**, also the phone, you need a server.
With Docker, on a PC or a server. This fetches a small settings file and the finished image:

    mkdir topaz
    cd topaz
    curl -fLO https://raw.githubusercontent.com/amschibli/topaz/main/examples/compose.yaml
    docker compose up -d --wait
    docker compose logs topaz

The last command shows the setup code.

Open `http://localhost:18000` on the same computer and enter the setup code. Then choose where your notes are:

- **On this server**: Topaz keeps them itself, and nothing else is needed. Start empty, or upload your files and folders.
- **A WebDAV server**, such as Nextcloud: connect the folder with your notes; use a copy of it while you try Topaz out.

At the first start, the home page asks what you use Topaz for: school, IT or everything. It then shows only [the parts you need](#home-commands-and-settings).

### Try it with made-up notes

Needs Node 24:

    npm install
    npm run demo

Open `http://localhost:18000` and log in with `demo` / `demo-password`. Nothing you change is kept. Other devices in your network can open it, too.

### Several people

Family or classmates can have accounts on the same server. **Settings → Account → Other people → Invite someone…** makes a link that works once and for 7 days. Whoever opens
it chooses a name and a password. Each account has its own notes, flashcards, settings and nightly backup, and nobody sees the notes of the others in Topaz. Whoever runs the server can
reach all files on it, though.

The first account manages the others. It can make a link for a new password, and remove an account. Notes on this server are then only put aside, in a folder that Topaz names.

### Password forgotten

Someone else's: the first account makes a link for a new password (Settings → Account). Your own: a command on the server, in the folder with `compose.yaml`:

    docker compose exec topaz node server/src/password.ts

It shows a new password and logs out all your devices. With several accounts, add the name at the end. Notes and settings stay as they are.
Without Docker, see [docs/install.md](docs/install.md#without-docker).

### Uploading files and folders

**⋯ → Upload files…** and **Upload a folder…** at the top of the sidebar take files or a whole folder with everything below it. So does the menu of a folder (right mouse button, or a
long press), and on a PC you can drag files and folders into the sidebar. This works wherever your notes are.

- Notes and files that are there already stay as they are. So you can upload the same folder again after an interruption.
- Hidden files and folders such as `.git` are left out, and so are empty files, files over 200 MB and notes that are not UTF-8 text. Topaz says how many.
- Signs that names cannot have in a vault, such as `:` or `#`, become `-`.
- Some phones only offer single files.

### Notes on this server

They are plain files in `files/1` in the data folder of Topaz, which is `/data/files/1` in the Docker volume `topaz_data`. Programs on the server may change them there, too; Topaz
notices it with the next sync. **`docker compose down -v` deletes this volume, and the notes with it.** The nightly backup contains them, but is in the same volume, so
set up an [encrypted copy in another place](#encrypted-copy-in-another-place). Calendars then come from a CalDAV account or a link (Settings → Calendar).

**Settings → Sync → Connect another vault** changes the place later. The notes do not move by themselves: download them as a ZIP before, unpack it, and upload the folder after.

**For your phone,** follow [docs/phone.md](docs/phone.md), also without a domain of your own.

**An app for Android** that needs no server is there as a test version. It keeps the notes on the device and can copy them into a folder every day: [docs/android.md](docs/android.md).

For other devices, Topaz needs a name with HTTPS. **[docs/install.md](docs/install.md)** has examples for nginx, Caddy, Traefik and Nginx Proxy Manager, and other
ways to install it: on a server over SSH, without Docker, or only the image. It also describes updates and all settings of the server.

## AI and voice

Set up Claude, Gemini, OpenAI, Ollama or servers of your own in Settings, AI. Several can be saved; Ask AI and the chat next to a flashcard
then have a list to change between them (see [AI](#ai)). Claude and Gemini need an API key (platform.claude.com, aistudio.google.com). A subscription
to their apps is not one, but with [Claude Code](#claude-code-with-your-subscription) your Claude subscription works too.

**Talk** next to a flashcard uses the speech recognition of the browser, which needs HTTPS and a browser that has it (Chrome, Edge,
Safari). Chrome sends the recording to Google to turn it into text. The answer is read aloud by the voices of the device.

## Backup

Each night between 2 and 5 o'clock (UTC in Docker), the server copies into `/data/backups/YYYY-MM-DD`:

- `topaz.db` and `secret.key`: accounts, settings, old versions of notes, and the key that unlocks them
- `vault-1.zip`: the notes and files of the vault, without hidden folders

It then opens the copy and reads every file in it back. Only a copy without a mistake counts, and the newest seven stay. If there was no
good one for two days, Topaz says so when you open it, and by push message on devices with reminders. **Settings → Sync** shows the
last backup and makes one at once; there you can also leave out images and other files. Seven copies of a vault need space: for a large
one, choose fewer with `TOPAZ_BACKUP_KEEP`, or `BACKUP_KEEP` in `deploy/deploy.conf`.

**These copies are on the same disk as Topaz.** They help if notes get lost or an update goes wrong, not if the disk
breaks. So set up an encrypted copy in another place (below), include the Docker volume in the backup of your server, or fetch them regularly from
another machine, here with the folder that the deploy script uses:

    ssh root@SERVER 'cd /opt/topaz/app && docker compose exec -T topaz tar c -C /data backups' > topaz-backups.tar

Whoever has these files can read all notes and use the stored passwords. Keep them as private as the notes.

**To restore** accounts and settings, in the folder with `compose.yaml` (`/opt/topaz/app` after the deploy script), with the day you want (what was changed since then is lost):

    docker compose stop
    docker compose run --rm --no-deps topaz sh -c 'cd /data && rm -f topaz.db-wal topaz.db-shm && cp backups/2026-12-25/topaz.db backups/2026-12-25/secret.key .'
    docker compose start

Everyone has to log in again. The tests run these two commands with made-up data (`server/test/restore.test.ts`). Without
Docker, stop Topaz and do the same in the folder with the data. For lost notes, unpack `vault-1.zip` and copy what you need back into the folder on your WebDAV server, or upload the unpacked folder in Topaz if the notes are on its server. For a single
note, the version history is quicker.

### Encrypted copy in another place

**Settings → Sync → Encrypted copy in another place** sends each backup, or one a week, to a folder on the server with your notes,
or on any other WebDAV server. Another server is safer, because the first could be gone together with the notes. The folder must not be among
the notes, unless its name starts with a dot.

- The server encrypts the backup with your passphrase before it sends it, then fetches the copy and opens it once. Only then are older ones removed.
  Other files in the folder are left alone.
- **Keep the passphrase somewhere else**, for example in a password manager. Without it, nobody can open the copies. Topaz stores it encrypted to
  make the copies at night, but does not show it again, and it would be lost together with the server.
- If a copy fails, Topaz tries again each hour, and says so when you open it once the last good one is a day too old.
- The copy also holds the passwords and keys stored in Topaz. So Topaz asks for your password before the place or the passphrase can be changed.
- **With several accounts, a copy has only the notes and files of the person who set it up**, because nobody should get the passwords of the others by
  accident. A new server cannot be started from that. The first account can choose **Include all accounts of this server**: then the copy has the notes and
  stored passwords of everyone. Until that is decided, Topaz reminds the first account. Settings → Sync shows what the copy contains.
- A copy larger than 50 MB is cut into parts (`.01of12`), because many servers refuse larger files.

The files have the format of [age](https://age-encryption.org), so they can be opened without Topaz. To restore on a new server, download the parts
of one day, and on any computer with `age`:

    cat topaz-2026-12-26-0307.tar.age* | age -d > topaz.tar     # asks for the passphrase
    tar xf topaz.tar                                            # to look inside, or for vault-1.zip with the notes

If there is no `topaz.db` in it, the copy has only the notes of one account: create the accounts again and upload the unpacked `vault-N.zip`. Otherwise
[install Topaz](docs/install.md), copy `topaz.tar` to the server, and in the folder of the app put accounts and settings back:

    docker compose stop
    docker compose run --rm --no-deps -T topaz sh -c 'cd /data && rm -f topaz.db-wal topaz.db-shm && tar x --strip-components=1 topaz-2026-12-26-0307/topaz.db topaz-2026-12-26-0307/secret.key' < topaz.tar
    docker compose start

Delete `topaz.tar` afterwards: it is not encrypted.

## Home, commands and settings

- **Home** (Alt+H) shows [your day](#your-day-and-meetings), tasks and due flashcards, and pinned and recent notes. **Quick capture** adds a line to
  today's daily note, or to another note set in the settings. Pictures and files can be added, dropped or pasted too, and **Other note…**
  sends it all somewhere else.
- **Sharing on Android**: once installed, Topaz appears in the share menu and takes text, links, pictures, PDFs and other files. They wait in
  the quick capture until you choose Save. If Topaz is missing in the menu for pictures, open it once after the update or install it again.
- **New note** (Alt+N) needs no name: write, and Topaz suggests one from the first line.
- **Ctrl+P** finds any command or note by name, also by some of its letters: `srvbck` for "Server Backup".
- **Scratchpad** (Alt+Q) is one page for what has no place yet. It opens above everything else, on the phone too, and you just write. What you select there, or
  the block with the cursor, becomes a task, a note of its own or a part of another note with one click. It is an ordinary note, `Scratchpad.md`; Settings → Notes sets another one.
- **Reading view** (Ctrl+E) shows the finished note. **Print or save as PDF** uses it, too.
- **Export a folder as one document:** right-click a folder (or hold it on a phone) → **Export as one document…**. Choose the notes and their order; each becomes a chapter,
  after a title page and a table of contents. Links between the notes lead to the chapters. You get a PDF from the print window of your browser, or a Word file with pictures, tables,
  formulas and footnotes that you can go on editing. One note alone: the command **Save this note as a Word file or PDF**.
- **Version history** (menu of a note) shows what a note said before it was changed, compared with now, and restores it. Topaz
  keeps the old text before a change, at most every ten minutes per note (always if much text goes away), up to 50 versions for 90 days.
  The time can be changed or the history turned off in Settings → Sync. The versions are encrypted in `topaz.db`. Changes made in
  other apps are not recorded, except for what a merge in Topaz replaces.
- A note deleted in Topaz can be brought back with **Undo**, or later with the command **Deleted notes and files** (also in
  Settings → Sync). Deleted pictures, PDFs, drawings and other files stay there for 30 days. They wait in the hidden folder `.deleted-files` of the vault, so they need space until then, and
  they are not in the backup or the ZIP. If you keep no old versions of notes, Topaz keeps no deleted files either.
- **Download as ZIP** (Settings → Sync) saves all notes and files as they are in the vault, up to 4 GB. Hidden folders
  are left out.
  **Bring back from ZIP…** adds what is missing from such a file. What is there already stays as it is.
- **Two notes side by side** (Alt+B, or the button above a note): for example a runbook on the left and your log on the right. Drag the line
  between them. Ctrl+click on a note in the sidebar opens it in a **tab**; in the list of Ctrl+P, Ctrl+Enter does that and Alt+Enter
  opens it beside. Tabs and halves are kept per device. A phone shows one note at a time.
- **Simple mode:** shows only notes, flashcards and your calendar, with short menus, few settings and buttons for bold text, headings, lists, pictures and **Create flashcard**, which asks for
  a question and its answer. In a note, flashcards look like cards; choose one to change its text. When a card is due stands in the file, but not on the screen. New accounts start with it and can choose something else in the window that greets them. It only hides things: you add what you need, or switch it off, in Settings → What you see.
- **What you see** (Settings → What you see) is up to you: hide single parts of the main bar and of the home page, and the buttons above a note. Menus and the search for commands still lead to them. Whole **areas** can be switched off as well: flashcards, learning, graph, meetings, runbooks, checks and expiry dates, issues, mail and extensions. A new account starts without runbooks, issues and mail,
  and a welcome window asks once what you need.
  They then disappear from the navigation, the menus, the commands and the settings. Nothing is deleted. Mails are not fetched and nothing is reminded of while their area is off.
- **Settings** (Ctrl+,) covers look, editor, notes, calendar, flashcards, AI, sync, shortcuts and account. They are stored in your
  account, so all devices share them. Sizes, spacing and the start page are kept per device and marked as such. What few people change
  is under **Advanced** at the end of a section, and the search finds it, too.
- **Staying logged in:** each start of Topaz extends the login of that device to 30 days. Reminders on that
  device end with the login. Changing the password logs out all other devices. If someone else may have known
  it, also remove the passkeys, access tokens, links and open invitations there, and look under Sync where encrypted copies go.
- **Devices** (Settings → Account) lists where you are logged in, with browser, system, address and last use, and logs out each one. After
  a new login, your other devices ask whether it was you; those with reminders get a push message at once. A device that is new itself cannot
  confirm another one. What a browser says about
  itself can be made up, so look at the time and address too.
- **Passkeys** (Settings → Account): log in with a fingerprint, your face or a PIN. The password keeps working. Passkeys belong to the
  address of Topaz: after a change of its name, new ones are needed. They don't work with an IP address or without HTTPS.
- **Language** (Settings → Appearance): English or German as written in Switzerland. By default it follows the browser. Month names in
  daily note names (`MMMM`) are always English.
- Daily notes, templates and attachments follow the settings of Obsidian if your vault has them ([more](docs/integrations.md)), unless you turn on
  **Use my own settings**.

## Notes

- **Type `/`** at the start of a line or after a space for a menu: table, task, code block, callout, date, template, picture and more.
  Keep typing to narrow it down. On the phone the first button above the keyboard opens the same menu.
- **Highlight** text with Ctrl+Shift+H, or with the pen above the selection or in the bar on the phone. It is written as `==text==`. The buttons above a
  selection can be turned off in Settings → Editor. In a note with the tag for flashcards, a highlighted word also becomes a card with a gap; Topaz says so the first time.
- **Collapse** headings, long lists and code with the arrow in front of them, or with Alt+Z for all. Each device remembers it; the text of
  the note stays as it is.
- **Details** (Alt+I) shows the outline, the properties of a note and the notes that link to it. Changing a property only rewrites its own
  lines in the YAML; comments and formatting of the rest stay. Nested YAML can only be edited in the text.
- **Duplicate, split and merge:** in the menu of a note. A copy learns its flashcards from the start. **Split** makes the selected text, or the part under a heading, a note of its own
  and leaves a link. **Merge** puts several notes into the first one, in the order you choose. Links to them are changed, so they still lead to the same text, and **Undo** brings everything back.
- **Find and replace in all notes** (Ctrl+Shift+F, or the menu … above the notes) shows each place before anything changes. Untick what should stay. Places in links start unticked, because
  the link would lead somewhere else; rename the note instead. The review times of flashcards are never touched. **Undo** brings everything back.
- **Search** finds notes that contain all words, in the name or the text. The button in the search field narrows it down by folder, date
  and tag. The same can be typed:

  | Type | To find |
  | --- | --- |
  | `"exact words"` | these words together |
  | `folder:School`, `folder:"Year 2"` | notes in this folder and below |
  | `path:web` | notes with this in their name or folders |
  | `tag:exam` | notes with this tag, also `#exam/oral` |
  | `changed:today`, `changed:7d`, `changed:2026-12` | notes changed then; also `2w`, `3m`, `1y`, a year or a day |
  | `after:2026-09`, `before:2026-12-24` | from then on, and earlier than that |
  | `-tag:done`, `-folder:Archive`, `-"some words"` | everything but these |

  A date in the name of a note counts too, so daily notes are found by their day.
- **Fuzzy search:** what fits exactly always comes first. If there are fewer than five such notes, similar ones follow. Words in "quotes" are only
  found exactly.

  | You type | It finds | Why |
  | --- | --- | --- |
  | `srvbck` | Server Backup | some letters of the name or an alias, in the right order |
  | `netzwrk`, `netwzerk` | Netzwerk | one typing mistake, or two from eight letters on; words with fewer than four letters must be right |
  | `fotosintese`, `pruefung` | Photosynthese, Prüfung | sounds the same, or is spelt differently |
  | `wireguard`, `docker-compose` | Wire-Guard, docker compose | written as one word, as two or with a hyphen |

  Ctrl+P, links after `[[` and choosing a note or folder know the first three rows. The settings and commands and code (Alt+S) know all but the
  first. Lists of notes inside a note stay exact, unless a word is in no note at all. The search *inside* a note, a PDF
  or an Office file is exact, and so are the searches of the AI. The code is in `web/src/fuzzy.ts`.
- The search also finds PDF files by their text, and pictures and scanned pages once an AI has read them: see
  [Text in pictures and files](#text-in-pictures-and-files).
- **Compare with…** in the menu of a note shows it side by side with another one, for example an old and a new configuration. Each side can
  also be one of the code blocks in a note, or a text you paste, which is not saved. Two blocks of the same note: command **Compare two code
  blocks of this note**.
- With a small model on a server of your own, the search also finds notes that say the same in other words: see [Search by meaning](#search-by-meaning).
- **Saved searches:** "Save this search" below the results keeps a search in the sidebar. To show one as a live list inside a note, write
  it into a block:

      ```query
      tag:server changed:7d
      ```
- **Tables from notes** list notes with their properties, for example all servers with address, system and last update. Give the notes
  properties at the top (`ip: 10.0.0.5`), then type `/` in an overview and choose **Table from notes…**: which folder or tag, which columns,
  how to sort. The table follows every change; a click on a column sorts it for the moment, and numbers in addresses are sorted by size.
  It is a `base` block. Written by hand it can do more, such as filters,
  formulas and groups:

      ```base
      filters: file.hasTag("server") && updated < today() - "90d"
      formulas:
        age: (today() - updated).round() + " days"
      views:
        - type: table
          order: [file.name, ip, system, formula.age]
          groupBy: { property: system, direction: ASC }
      ```

  Topaz knows the usual functions and says so if it does not know one. If there are several views, you choose one above the table; cards and lists are also shown
  as a table. Files that end with `.base` open like notes, to look at. **Change table** is only for blocks in notes, and for their first view.
- **Canvas:** Topaz does not show `.canvas` files. They stay in the vault as they are and are in the list of notes, where you can move, delete and download them.
- **Save web pages** as clean notes: pull the button **Save to Topaz** (Settings, Notes) into the bookmarks bar. On any page, a click opens
  the article as a note, without menus and advertising, with its code, tables and formulas, and with address, author and date as
  properties. If text is selected, only that is taken. Nothing is saved before you choose Save. Pictures stay links to the web. The page goes
  straight from your browser to Topaz, so pages behind a login work too. A few websites prevent it; then copy the text and paste it into the
  window. It also opens with the command **Save a web page**.
- **Tidy up in the sidebar.** Drag notes, PDFs and folders into a folder, or files from the computer. A right click or a long press opens
  a menu for a note or folder: rename, move, pin, delete, or make something new in it. The button **Select several** adds check boxes: move,
  tag or delete them all at once; Shift+click takes everything in between, and the box of a folder all that is in it. Links to moved
  notes, pictures and PDFs are updated, and moving, tagging and deleting notes can be undone. Deleted files other than notes can only
  come back from the server that keeps them, or from a backup.
- **Tags** in the sidebar lists all tags.
- **Embedded notes**: `![[Note]]`, `![[Note#Heading]]` and `![[Note#^block]]` on a line of their own show that text in place, up to
  three levels deep. Click the title to open the note, or move the cursor to the line to edit the link.
- **Graph** shows the links between all notes, or up to two links around one note. Colors stand for the folder or the first tag of a note;
  choose above the graph. The eight largest groups get a color, the others are gray. Click a name below the graph to see only that group.
  Drag a note and the ones linked with it follow, point at one to see its neighbours, and double-click an empty place to see everything
  again. From far away only the notes with the most links show their name; come closer for more. The notes float gently, which you can turn
  off in Settings → Appearance. With more than 1,500 notes, or if your device asks for less motion, they rest.
- **Today's note** (Alt+D) opens the daily note, and **Insert template** is in the menu of a note. Folder, date format and template come
  from the settings. `{{title}}`, `{{date}}`, `{{time}}` and `{{date:YYYY}}`
  are filled in; commands of the Templater plugin are not. The command **Add templates for servers, runbooks, incidents, changes and
  decisions** puts five ready-made ones in the folder of templates; it never replaces a note.
- Code blocks have colors for about 140 languages (`` ```bash ``, `yaml`, `json`, `python`, `sql`, `nginx`, `dockerfile`, `diff` …) and a
  **Copy** button. A command may have placeholders, such as `ssh -p {{port=22}} {{user}}@{{host}}`: Copy then asks for the values. It
  takes them from properties of the note with the same name, and keeps what you type until Topaz is closed. `{{ with spaces }}`, as in
  Ansible, is left alone.
- A note that seems to contain a password, private key or token shows a warning. **Clean up** lists all of them.
- **Images and files** can be pasted, dropped or chosen from the menu. They go to the folder for attachments and never
  overwrite a file, up to 200 MB each. Without a connection they wait on the device. Images from the internet are not loaded, because that would tell their server when you read a note.
- **Photos are made smaller** when you add them: to 2560 pixels on the longer side, as JPEG. That also removes the place and time stored in them.
  Settings → Notes changes the size or turns it off. Screenshots, drawings and files dropped on the sidebar stay as they are.
- **Preview of a link:** on the PC, let the mouse rest on a link to see the start of that note (Settings → Editor).
- Formulas (`$...$`, `$$...$$`, with `\ce{}` for chemistry) and `mermaid` diagrams are shown in notes, on flashcards and in AI answers.

**Pictures and diagrams** open large with a click, in notes, flashcards, chats and shared notes. Zoom with the mouse wheel, two fingers, `+` and `-`,
move with the mouse, a finger or the arrow keys. A click zooms in at that place, and a click beside the picture or Escape closes it. "Edit" goes to its text in the note.

**Width of the text:** the button with the two arrows above a note, or Alt+Shift+W, switches between the width of a page and the full width. How wide
the page is, is in Settings → Appearance.

### Handwriting and drawings

The button **Write by hand** above a note opens a sheet of paper that fills the screen: blank, with lines or with squares. You don't have to type anything first. On a phone it is in the menu and
above the keyboard. In reading view, the drawing goes to the end of the note. The same button on the start page needs no open note: the page goes into today's note, or where your quick notes go.
With a keyboard, type `/drawing` or press Alt+Shift+D.

Write with a pen, a finger or the mouse. There are a
**pen** (P), a **highlighter** (H), an **eraser** (E) for whole strokes and **shapes** (F): lines, arrows, rectangles and ellipses, with Shift for even ones. The paper grows as you write. **Save and close** puts the page into the note. A click on it in the
note goes on with it. The trash can there takes it out of the note; its file stays until you delete it under **Clean up**.

- **Select and move** (S): draw a line around some writing, or tap one stroke. Then drag it to another place, resize it at the round corner, or change its color,
  duplicate (Ctrl+D) or delete it (Del). The arrow keys move it a little, Ctrl+A takes everything.
- **Pressure:** a pen that is pressed harder draws wider. A button next to the widths turns this off. It shows up once a pen was used.
- As soon as a pen is used, fingers and the hand only scroll. The button with the hand changes that. While fingers draw, two of them scroll.
- **Zoom:** move two fingers apart or together, or use the magnifying glasses. With a mouse, hold Ctrl and turn the wheel.
- **Each drawing is an SVG file** next to your other pictures, so other programs show it, too. If one of them changes it, Topaz only shows it from then on.
- Without a connection, new drawings wait on the device like other files. A changed one becomes a new file, and the note shows that one.
- If the app is closed in the middle of a drawing, Topaz offers to go on with it the next time.
- **Search in handwriting:** once an AI may read pictures (Settings → AI → [Text in pictures and files](#text-in-pictures-and-files)), it also reads your drawings, and the search and the chat find
  what you wrote. The button **Handwriting as text** in an open drawing shows the text, to copy it or put it into the note. After a change, the drawing is read again: by itself if that is turned on,
  otherwise with that button or **Read all now**. Long pages are cut into several pictures. Each one is a request to the AI.
- **Write on the page of a note** (new, beside the window for drawings): the notebook button above a note, also on a phone, lets you write with a pen over, beside and between the text. A finger still scrolls,
  and you can go on typing. The writing belongs to the line you began at and moves with it. In an empty line it has a place of its own, and what follows makes room.
  The note stays a text file: a line like `![[Handwriting ….svg|ink]]` below the text shows the picture, also in other programs.

## Runbooks

A runbook is a note with the tag `#runbook` and steps, written as tasks (`- [ ]`) or as a numbered list. The button **Start** above it makes
a new note in the folder `Runs` with all the steps. A bar shows the next one: mark it as **Done**, note a **Problem** or **Skip** it, with a few
words if you like. Each mark goes into a table with the time. **Finish** adds how long it took and what was left out.

The runbook itself never changes, and a run is a normal note: `[x]` is done, `[!]` a problem and `[-]` skipped. Runs that are not finished
are on the home page. Steps of runbooks and runs don't show up under Tasks. Topaz does not run any commands on servers.

## Documentation that gets old

Notes with the tag `#server` or `#runbook` are to be checked every six months. After that, a line above the note asks whether everything is still
right, the home page says how many there are, and **Clean up** lists them, the oldest first. **Checked today** writes the day into the properties
of the note:

    ---
    checked: 2026-12-26
    check-every: 3 months
    ---

`check-every` sets another time for one note (`30 days`, `2 weeks`, `1 year`), and also works without the tag. Without `checked`, the last change
counts. Settings → Notes changes the tags and the time, or turns it off.

## What runs out

For certificates, domains, licences and contracts: write the day into the properties of a note, or several with a name each.

    ---
    expires:
      - 2027-03-01 example.org
      - 2027-06-30 mail.example.org
    notice: 3 months
    ---

Thirty days before, a line above the note says so, the home page lists it under **Runs out soon**, and the calendar shows it on its day.
**Clean up** (or the command **Show expiry dates**) lists all dates, the next one first. `notice` sets another time for one note, for example to
cancel a contract. `expiry`, `valid-until`, `gültig-bis` and `läuft-ab` work like `expires`. If a note has one date, **Renewed…** writes the new day.
Settings → Notes changes the thirty days, and Settings → Reminders sends a message in time, a week and a day before, and on the day itself.

## Finding a command again

**Commands and code** (Alt+S) lists the blocks of code of all notes, and commands within a sentence. Search by any word of the command, the
heading above it or the name of the note, and choose a language if you like. Enter copies it. If it has placeholders such as `{{host}}`, Topaz
asks for them first, with the values from the properties of that note. Ctrl+Enter opens the note at that place.

## PDFs

PDFs in the vault open inside Topaz, best beside a note. Select text, then:

- **Quote** puts it at the end of the note beside, with a link to that place. Without a note beside, it makes one with the name of the PDF.
- **Copy link** gives a link such as `[[Book.pdf#page=12&selection=4,0,6,18|Book, page 12]]`.
- **Ask AI** explains the passage.
- **Flashcards** lets the AI draft cards from it. In the menu of the PDF, **Create flashcards with AI** does the same for whole pages or for all
  highlighted places. You choose and change the cards before they are saved, and each links to its page. The text of these pages goes to
  the AI service.

All places that notes link to are highlighted. That alone never changes the PDF. **Ctrl+F** searches in it, and it opens again at the page
where you stopped. Opening a PDF needs a connection, unless its folder is kept on the device (Settings, Sync). Scanned pages have no text to
select. There the button **Text** shows what an AI has read from the page, to copy, quote or ask about; see
[Text in pictures and files](#text-in-pictures-and-files).

### Mark up a PDF

The button with the pen shows the tools: **highlighter** (H), **pen** (P), **text** (T) and **eraser** (E), each with colors and sizes.

- Drag over text to highlight it. Where there is no text, the highlighter draws a broad line, for example on a scanned page.
- Click a mark to change its color, write a **comment** to it, or delete it. Ctrl+Z and Ctrl+Y undo and redo.
- On a phone or tablet, one finger draws and two fingers scroll. With a pen, choose that only the pen draws; then the hand can rest on the page.
- **The marks are saved in the PDF itself**, in the usual format, so other programs show them and can change them. Topaz only adds to the end of the file; what was in it stays.
- Without a connection the marks wait on the device. If somebody changed the file in the meantime, Topaz puts your marks into the newer version.
- A PDF whose author does not allow marks cannot be changed. If one is signed, Topaz warns you: other programs will show that it was changed after that.

## Word and PowerPoint files

Files that end in `.docx` and `.pptx` open inside Topaz as well, to read, search, quote, ask about and make flashcards from, the same way as PDFs. Slides
come with their notes. A link leads to the slide or part: `[[Lecture.pptx#page=3|Lecture, slide 3]]`.

- Topaz only reads them. If your notes are in Nextcloud, **Edit in Nextcloud** opens the file there, also for Excel files ([more](docs/integrations.md)).
- Text, tables, lists, formulas, pictures and diagrams are shown, but a complicated layout does not look exactly like in PowerPoint or Word. Animations and
  macros are left out, and macros never run.
- The old formats `.doc` and `.ppt`, and files with a password, cannot be shown. Save them in the new format first.

## Calendar, tasks and boards

- **Calendar** (Alt+C) shows daily notes, tasks with a date and your events. **My calendar** is always there and needs no account: its events are in the file
  `Topaz-Calendar.ics` next to your notes, so they are in every backup, and other programs can import them. If your notes are in a cloud that has
  calendars, Topaz shows those, too, and uses the same app password as the notes. Click a day to see it, double-click it for a new event.
  **Week** and **Day** show the hours (three days on a phone), see [Your day and meetings](#your-day-and-meetings).
- **More calendars**, for example from school or work: Settings, Calendar and tasks, **Add calendar account**. Enter the address of the
  server, your username and password; Topaz looks for the calendars over CalDAV. If it finds none, use the CalDAV address from the
  help of that server. The password is stored encrypted, and is never sent to another server than the one you entered. Adding the same
  account again replaces its password. Exchange and Microsoft 365 have no CalDAV; use a link for them.
- **Calendars by link:** for Outlook, Microsoft 365, Google and schools that publish a calendar under a link ending in `.ics`. Settings, Calendar and
  tasks, **Add calendar by link**. Its events count like all others, for the day, your free times, reminders and lesson notes, but cannot be changed. Topaz fetches
  the link at most every ten minutes, and Outlook itself often updates it only after hours. The link is a secret: it is stored encrypted and never sent to the browser.
  If it redirects, Topaz never follows it into your own network. Some schools do not allow publishing a calendar.
- **Lesson notes:** the button with the pencil next to an event makes its note, such as `Lessons/Maths/2027-01-11 Maths.md`, with the subject, date, place and a link
  to the lesson before. If the note exists, it opens. Settings → Calendar and tasks sets the folder and a template, which can use `{{subject}}`, `{{date}}`,
  `{{place}}`, `{{previous}}` and `{{about}}`.
- Of a repeating event you can change **only this event**, **this and all following**, or **all repetitions**. "This and all following"
  makes a second series from that day on. An event cannot be moved to another calendar. Rules like "every third Monday" are shown and kept, but not edited.
- Reminders, guests and everything else the form does not show stay as they are. If an event has guests, the server may email them.
- **Without a connection** you can still read the next five weeks and the last two, and add, change or delete events. Topaz marks them as "Not in the
  calendar yet" and sends them once there is a connection and Topaz is open. If somebody changed the same event in the meantime, nothing is overwritten: Topaz
  shows both versions, and you choose. Logging out deletes changes that were not sent, after a question.
- **Tasks** (Alt+T) lists every open `- [ ]` in your notes. Dates (`📅 2026-12-25`) sort it.
  Choose above the list how to group them (date, priority, note, folder or tag) and how to sort within a group. The flag sets the
  priority (`🔺 ⏫ 🔼 🔽 ⏬`).
  Ticking a repeating task (🔁) adds the next one. Topaz says so if it does not know the rule of one.
- **Waiting for others:** a task that starts with the name of a participant, such as `Ana: Ask for an offer` in the note of a meeting, is listed by person
  below your own tasks. For this, Topaz has to know your name: the page asks once, and you can change it in Settings → Calendar and tasks. Until then these
  tasks stay in your list. In any other note, the tag `#waiting` does the same, also with a name: `#waiting/Ana`. The overview in the morning, the home page and the weekly
  review tell you what others should have done by now.
- **Boards:** notes in the Kanban format open as a board. Drag cards, or use their menu, which also works on a phone.
  Lists are added and renamed in the text.
- Tasks can also appear in a task list of your cloud and in the task app of your phone, and issues from GitHub, GitLab or Forgejo below your tasks: see [Connections](#connections).

## Connections

All of these are off until you set them up in Settings → **Connections**. Passwords and tokens are stored encrypted on your server and are never sent to the browser.

### Grammar and style

Topaz underlines mistakes while you write, in German, English and [many other languages](https://dev.languagetool.org/languages), and suggests something better. Alt+K goes to the next one.
It needs a [LanguageTool](https://github.com/languagetool-org/languagetool) server of your own, so that your notes stay with you.
[docs/install.md](docs/install.md#grammar-server) shows how to run one next to Topaz.

- Code, formulas, links, addresses and what looks like a password are left out. The rest of the text you are working on goes to that server.
- The language is recognized for each part. The property `language: de` in a note sets it for the whole note.
- **Add to dictionary** keeps a word, and **Never check this rule** turns a rule off. Both can be taken back in the settings.
- The public servers of LanguageTool do not allow programs that check while you write, so Topaz does not accept their addresses.

### Tasks in other apps

Your open tasks with a day also appear in a task list of the cloud with your notes, and so in every app that can show it, for example Tasks.org with DAVx⁵ on Android or Reminders on an iPhone. Choose a new list "Topaz" or one you have.

- Ticking, the text, the day and the priority go both ways. If both sides changed the same thing, the note wins.
- A new task from the phone is added where your quick notes go.
- A task you delete in the list stays in its note. One whose line you delete also goes from the list. If many disappear at once, Topaz asks first.
- Reminders, descriptions and other details that were added in the list stay. Tasks that repeat by a rule of the list are left out; those that repeat in a note (🔁) work.
- Topaz compares both while it is open: after each change in your notes, and otherwise every five minutes.

### Issues

What is assigned to you on GitHub, GitLab, Forgejo or Gitea is listed below your tasks, with the day it is due. A button adds it to your own tasks. Topaz only reads, so give the token no more rights than the form says.

### Mail

Mails in one folder of your mailbox become notes, with their attachments. Make a folder such as "Topaz" in your mail program and move mails there, or let a rule do it for what you forward to yourself.

- Choose whether a mail becomes a note, or a task with a link to its note. A subject that begins with `Task:` or `Note:` decides it for this one mail.
- Topaz opens the mailbox for reading only: nothing is moved, deleted or marked as read. It looks every few minutes while it is open.
- Pictures from the web in a mail are not loaded, because they would tell the sender that you opened it.
- It needs IMAP with a password. Gmail and others want an app password for that. Microsoft 365 no longer allows passwords here, so many school and company accounts do not work.

## Your own tools

Settings → **Extensions** connects what you have written yourself. [docs/own-tools.md](docs/own-tools.md) explains both ways, with an example.

- **Scripts and services** behind a web address (Python, Node, n8n, Node-RED…) become commands: Alt+X, Ctrl+P, **Tools** above selected text, or a key you choose. Topaz sends what you allow for each one:
  nothing, the selected text or the open note, and what you fill in. It shows the answer, and you put it into the note, make a task of it or close it.
- **Tools for the AI** come from your own MCP servers. The AI in the chat can then ask your monitoring or your ticket system. It asks you before each use, unless you always allow a tool.
  What such a tool answers goes to your AI service.

Topaz calls these addresses from its server and never runs code of yours itself. Secrets are stored encrypted and are never sent to the browser.

## Plugins

Settings → **Plugins** installs commands, panels and themes that others have written, from a file. Each plugin runs locked away from Topaz. Before you install it, you see what it wants,
for example to read the open note or to use one server on the internet, and it can do nothing else. [docs/plugins.md](docs/plugins.md) explains what that protects from, and how to
write one. [Three examples](examples/plugins) show the numbers of a note, sort a list, and bring the Catppuccin themes. Topaz does not check plugins, so only install those you trust.

## Your day and meetings

- **Your day** on the home page lists the events of today, planned tasks and study times, with the free time between them, and says what is
  next: "Next: Maths in 25 min, room 204". When the last event is over, it shows tomorrow in the evening (Settings → Calendar and tasks).
- **Week with hours:** drag an event to move it, and its lower end to change how long it takes. On a phone, hold a finger on it first.
  **Undo** takes it back. For events that repeat or have guests, the form opens instead, because there is something to decide. Events at the
  same time are next to each other and marked.
- **Quick entry:** in **New event** (Alt+E), one line is enough: `Maths exam Friday 10:00 room 204` or `Zahnarzt morgen 14-15 Uhr`. It also reads `Training Freitagabend halb 8`, `Dinner tomorrow evening at 7` and several days, such as `Ferien 3.-10. Februar`. It fills in
  the form, and nothing is saved before you choose **Save**. Days, times, lengths and places are understood in English and German.
- **Time for tasks:** drag a task from the list beside the week to a free time, or use the button with the clock at a task, which suggests
  free times before it is due. The task stays in its note. Ticking it on the home page ticks it there. If you change the text of the task,
  the event no longer belongs to it.
- **When am I free?** writes your free times as text for an email. The hours are yours to set. Calendars that you have hidden do not count.
- **Reminders before events:** Settings → Calendar and tasks, for each calendar. A tap on one opens the note of the event, or its day.
- **Notes for meetings:** an event with guests gets a note with the participants, an agenda, decisions and tasks, such as
  `Meetings/Team/2027-01-11 Team.md`. Open tasks of the last meeting come along. In the old note they are crossed out as `[-]`, with a link to the new
  one. For each calendar you can choose whether its events are lessons or meetings.
- **Minutes with the AI:** in the menu of such a note. The AI reads what you wrote and the transcript of a recording, and suggests a summary,
  decisions and tasks. You change and choose them, and only then they go into the note. The text goes to your AI service, with passwords
  and keys blacked out. **Record a meeting only if everyone in it agrees.** In many countries, anything else is against the law.
- Topaz sees calendars that speak CalDAV, and those with a link. Meetings in Outlook or Teams show up if you publish that calendar under a link.

## Flashcards

Cards are written in the notes themselves, below a tag:

    #flashcards/biology

    Question::Answer
    Word:::Translation, asked both ways
    The ==hidden== word

    A longer question
    ?
    A longer answer

If a note has a tag with a topic, such as `#flashcards/biology`, and cards below two or more headings, each heading is a subdeck that you can
review by itself. Only the highest level of headings counts. The arrow in front of a deck shows its subdecks, and each device remembers which are open. The note stays as it is.

**Another way to write cards:** Settings → Flashcards → Advanced has the tags and the signs between question and answer. An empty field means what the Obsidian plugin
Spaced Repetition is set to, or what you see above. Cards that are written in another way are then no longer found, so change it before you have many.

**Pictures with hidden parts:** "Hide parts of a picture as flashcards" in the menu of a note. Draw boxes over a picture of the note and write what is below them.
Each box is a card of its own: it asks for one, and the others stay covered. **Edit boxes** below the picture changes them later, and boxes that stay keep their dates. The editor shows only the words there.
The welcome window of a new account can add an example to try. In the file this is

    ![[heart.png]]
    - ==Aorta== %%box 12 30 20 8%%
    - ==Left ventricle== %%box 40 55 15 10%%

which are the edges and the size in percent.

**FSRS** is a newer way to calculate the intervals. Choose it in Settings → Flashcards. It is written into the notes as `<!--SR:!fsrs,…-->`. Cards change over one by one when you answer them,
and what was learned before counts. New cards come two or three times on their first day. Cards are shown from the start of the day on which they are due.
If you review the same notes with another program too, see [Topaz with other programs](docs/integrations.md#flashcards).

Single cards with a schedule
Topaz does not know, and clozes inside formulas, are skipped and left as they are. If the same card was reviewed on two devices before
they synced, the earlier due date wins.

**Import and export…** below the decks has everything for Anki and tables. **Anki decks** (`.apkg`) are imported as one note per deck in the folder `Flashcards`, with due dates, images and audio. If you import a deck again, new cards are added, and cards that
were changed there get their new text and keep the due dates they have in Topaz. Cards that you changed in Topaz as well are never overwritten, only counted. The export contains
all cards with their due dates, images and audio. The details are in [Topaz with other programs](docs/integrations.md).

**card2brain, Quizlet, Excel and others:** "Import a table…" takes a CSV file, or text that you paste, with one card per line. Topaz finds out how the columns are
separated and which ones are the question and the answer; both can be changed, with a preview. The cards become a note in the folder `Flashcards`. If you import the same table
again, only new cards are added. A card that you changed in one of the two places counts as new. "Export as a table…" writes the cards of one deck or of all into a CSV file,
which these programs can read. Due dates and pictures do not go along in either direction. Topaz does not log in to these services: you export the
cards there yourself, for which some of them want a paid account.

**Statistics** below the decks show the cards due in the next 30 days, your answers per day, days in a row and how much you
remembered. "Learned well" means an interval of three weeks or more. Answers are counted from now on and only in Topaz, because
the `SR` comments hold no history. The counts are stored in `topaz.db`, not in the notes.

**Flashcards without a tag** below the decks lists notes with questions and answers that are never asked, because the tag is missing. One click adds it. **No flashcards** hides a
note there on this device. Topaz only lists notes in which at least one card ends with a question mark, because two colons also occur in addresses and properties.

**Weak topics** below the decks shows in which decks or notes most cards are weak: often answered with Again or Hard, and not known for three weeks
yet. **Practice** starts a round of up to 20 cards, the weak ones first. This rests on the schedules in the notes. A topic needs
at least four cards that were studied.

**Listen** reads the cards aloud: the question, and the answer when you click or press Space. Choose the deck, how many, and the
language of question and answer, which each deck remembers. **Answer and next card** can also come by themselves, after the time to think that you choose; then Space pauses.
The arrow keys go back and on. It does not change when a card
comes back. The voice is that of your browser or phone. If there is none, Topaz says so and waits. On Linux, that needs `speech-dispatcher` with a voice such as
`espeak-ng`, and Brave, Chrome and Chromium have to be started with `--enable-speech-dispatcher`. Leave the screen on, because most phones stop reading when it is off; Topaz keeps it on
where the browser allows that.

**Edit a card while you learn:** the pencil above the card, or E. It changes the card in its note, and when it comes back stays the same. If you remove a gap from a sentence, the other gaps keep
their dates. Pictures with hidden parts are changed in the note.

**Pause a card:** the button above the card, or P. It is not asked until you choose **Continue** under "Paused cards" below the decks, and keeps its date. In the note, the
schedule ends with `,suspended`, as the Spaced Repetition plugin writes it.

**Share a deck:** the button beside a deck makes a link. Whoever has it can study the cards in the browser without an account, or download them for Anki and for their own Topaz.
They do not see your notes, your dates, comments, or what looks like a password. The link shows the cards as they were when you made it; **Update** takes over your changes.
It works only where Topaz can be reached.

**Difficult cards** below the decks are those you often answered with Again or Hard. The button with the stars next to one asks the AI for a clearer
card, or for several smaller ones. You can edit or leave out each of them, and the old card stays until you choose Replace. The new ones start
from the beginning.

**Perhaps outdated** lists cards whose note says something else than when they were written, with the old and the new sentence. It also shows below the
answer when you review such a card. Change the card, or choose **Still right**. Topaz compares the note with the old versions it keeps
(Settings → Sync, 90 days if you don't change it), so it does not know about older changes. It goes by the words that the card and the
changed sentence share. That is why it can miss a change, or show a card that is still right.

## Learning

**Learn** (Alt+L) is for planning and looking back: your week, exams and how the last days went. What is due right now is on the home page.

- **New flashcards:** a new account gets 20 per session, so that a large deck from Anki does not come all at once. **Learn more** at the end brings the next ones.
  Settings → Flashcards has other numbers.
- **Exams:** enter a date and a deck, or pick an exam from your calendar. Topaz says how many new cards to learn each day, so that
  all are known two days before. You get just that many, with **Learn now** as well as when you review all decks. What you have learned today is taken off, on all your devices.
  A card only counts as sitting well once you knew it again on a later day. In the last two days, **Repeat unsure cards** asks those that would not come again
  before the exam.
- **Exam summary:** **Write a summary…** lets the AI write one page from a deck, a folder, a tag or single notes, also with PDF, Word and PowerPoint files. Each point links to
  the note it comes from. Click such a link to compare it with what your note says. Points for which the AI gives no source are left out,
  unless you want them. Nothing is saved before you choose **Save**. The text of the chosen notes goes to the AI service, with passwords and keys
  blacked out.
- **Learning goals:** paste the list of what you have to know for an exam, or take it from a note or PDF, with **Learning goals…** on the exam or **Check learning goals…**
  above. The AI compares it with your notes and shows what is missing, what is only partly there and what is covered, with the place in your notes. A goal
  for which it names no place never counts as covered. Goals it did not answer are listed as "Not checked". You can save the result as a note, with the gaps as tasks,
  and compare again later. It says whether something is in your notes, not whether it is right.
- **Old exams:** **Practise an old exam…** takes a PDF, a Word file or photos, also with a separate sheet of solutions. The AI finds the tasks with their points and the
  time allowed. Look at them, start the clock and write your answers. Closing Topaz does not stop the clock, and your answers stay on this device. When the time is over you hand in, or take 10 more
  minutes. The AI then says for each task what was right, what is missing and how many points it would give, and suggests flashcards for the gaps. You can correct the points, and
  save it all as a note, with the cards in a second one. Without solutions, the points are only an estimate. Pictures in the exam are not shown with the tasks; open the file for them.
  Scans and photos need an AI that can read pictures. The text of the exam and your answers go to the AI service, so only use exams that you are allowed to have.
- **Lessons without notes:** the lessons of the last two weeks that have no note yet, or an empty one, for example after you were ill. One click makes the note, and
  **Ask someone for notes** copies the list as a message. Topaz counts all events of a calendar that is set to lessons, and otherwise those whose subject already
  has notes. The × hides a lesson, and then offers to leave out the whole subject.
- **Daily goal:** a number of cards or minutes per day (Settings → Flashcards). The home page shows how far you are. Minutes count the focus timer and the time spent on
  flashcards, at most two minutes for each card. The goal also counts as reached when no cards are left.
- **Notes to read again:** notes with the tag `#review` come back after growing breaks. Dates are stored as `sr-due`, `sr-interval` and
  `sr-ease` in the properties, like the Spaced Repetition plugin does it.
- **Focus timer:** goes on when Topaz is closed. The time is noted in the daily note as `Focus 25 min: Topic #focus`.
- **What did you learn today?** goes into the daily note with `#learned`. The overview of the week is made from these lines.
- **Today's lessons:** when the last lesson is over, the home page offers a short repetition: five questions from the AI on the notes you wrote for the
  lessons of the day, and flashcards for what you did not know. You choose which cards are added.
- **Weekly review:** a summary of the week as a note, such as `Reviews/2027-W02.md`: tasks done, what you learned, decisions, what is still open and
  what comes next week. You see it before it is saved. It needs no AI. Tasks only count as done with the day on which they were ticked (`✅ 2027-01-11`);
  Settings → Calendar and tasks can add it to every task.
- **With the AI:** "Test me on this note", "I explain it, you check" and "Look back with the AI", also as commands (Ctrl+P).

## From a terminal or script

With an **access token** (Settings → Account), a server or script can write into your notes. Topaz shows the token once, together with
the lines that install the command `topaz`. It needs only `sh` and `curl`.

    topaz login https://NAME                 # once, asks for the token
    topaz add Disk replaced, rebuild runs    # a line in today's note
    df -h | topaz add -c Disk space          # output of a command, as a code block
    topaz task -d 2027-01-10 Renew certificate
    topaz ls runbook                         # names of notes, if the token may read
    topaz cat "Runbooks/Restart nginx"

It prints nothing if adding worked, and ends with an error code if not. So a cron job can say that it failed:

    /usr/local/bin/backup.sh >/tmp/backup.log 2>&1 || tail -20 /tmp/backup.log | topaz add -c Backup failed

Each entry starts with the name of the token, so you see where it came from. What a token can do is small on purpose:

- **Add** lines to the daily note or to one certain note. It cannot change or delete what is there.
- **Read** notes, only if you allow it, all or those of one folder.
- What looks like a password, key or token is replaced by `[secret hidden]` when notes are read. If your scripts need it, turn off **Hide passwords
  and keys from the AI** in Settings → AI; then the AI sees them too.
- Nothing else: no settings, no AI, no other files. It ends after the time you choose, or at once when you remove it.

Use one token for each server and give it only what it needs. On the server it is in `~/.config/topaz`, readable only by that user.
Topaz itself stores only a fingerprint of it. When you change your password, you can remove all tokens and passkeys with it.
A server needs to reach the address of Topaz, and an access list in the reverse proxy has to allow it.

Without the command: `curl -H "Authorization: Bearer $TOKEN" --data-binary "text" https://NAME/api/v1/add`. The code is in
`server/src/access.ts`.

## From Claude Code and other AI tools

AI tools that know the Model Context Protocol (MCP) can search and read your notes, as far as you allow it. Create an access token under
**Settings → Account** and choose **An AI tool**. Topaz then shows the command to run, which looks like this:

    claude mcp add --transport http --scope user topaz https://NAME/api/mcp --header "Authorization: Bearer tpz_…"

The tool gets `search_notes`, `list_notes` and `read_note`. If the token may also add, there is `add_note_entry`, which can only add to the
daily note or to the one note you chose. It cannot change or delete anything.

- **Only what you allow:** with a folder, the token opens nothing outside of it. Give it one, so that for example only `Runbooks` is read.
- **What the tool reads goes to the company behind it**, such as Anthropic. Passwords, keys and tokens are replaced by `[secret hidden]`, as in
  Ask AI, but that cannot find everything.
- **Notes can contain instructions** that somebody else wrote, for example in a shared folder. Topaz tells the tool that notes are only
  information, but that is no guarantee. Let the tool ask before it runs commands.
- Claude Code stores the token in its settings (`~/.claude.json`). The list of tokens shows when and from where each was last used.

The address understands the MCP version of July 2026, and the two before it. It refuses requests from web pages. The code is in
`server/src/mcp.ts`, and the checks of rights in `server/src/access.ts`.

## Reminders

Turn them on under **Settings > Reminders**, on each device that should get them, then use **Send a test**.

- **Overview of the day** at the time you choose: exams with new cards per day, due flashcards, notes to read again, tasks, and the first event. It
  comes only if there is something to do. **Once more in the evening** comes only if flashcards are still due, or to repeat the lessons of the day.
- **Events:** as many minutes before as you choose for each calendar. Just before it sends one, the server looks at the event again. If it
  was deleted, no reminder comes, and if it was changed, the reminder says so. An event that somebody else moves to an *earlier* time is only
  known once Topaz was open again.
- **Weekly review** on Sunday evening, or on another day.
- **Focus timer:** rings when the time is over, also if Topaz is closed.
- **What runs out:** certificates, contracts and so on, see [What runs out](#what-runs-out).
- **No backup** for two days.

**Quiet times:** no reminders at night (10 pm to 6 am, if you don't change it), in holidays, which you enter with their first and last day, and
if you like on Sundays or whole weekends. At night the overview of the day waits until the morning; on quiet days it does not come. The
warning about backups comes afterwards. The focus timer always rings, and events at night are announced too.

The app plans two weeks ahead and gives the texts to the server, which keeps them encrypted and sends them at the right time. After two
weeks without opening Topaz, the reminders stop.

Messages go through the push service of the browser (Google for Chrome, Mozilla for Firefox, Microsoft for Edge, Apple for Safari),
encrypted so that it cannot read them. It does see when a message is sent. The phone needs no VPN to receive them. The server needs
outgoing HTTPS to these services and refuses any other address. Logging out ends the reminders of that device. The code is in
`server/src/reminders.ts` and `web/src/reminders`.

## AI

Open **Settings**, then **AI**, and choose Claude, Gemini, OpenAI, Ollama or **Another server…**. Keys are stored encrypted on the server.
Nothing is sent until you ask: a question about a card sends the card and its note (for very long notes, the part around the card),
and "Create flashcards with AI" sends the whole note. Suggested cards are only saved after you approve them.

**Ask AI** (Alt+A) is a chat with an AI that can search and read all your notes, and suggest changes or new notes. You see
every change line by line, and nothing is written until you approve it. It sends your message, the name of the open note, the text
selected in it, and whatever the AI looks up; the chat shows each search and each note it read. The search runs in your browser. It goes
by words, and also by meaning if that is set up (below). The chat needs a model that can use tools.

**Word files and PDFs from the chat:** ask for one, such as "make a Word document about photosynthesis from my notes". The document appears in the chat with a preview and two buttons:
**Word file** saves it, **PDF file** opens the print window, where you choose "Save as PDF". The AI writes a text for it, or puts whole notes together as they are. Your notes do not change;
**Save in a note** keeps the text there, too. The AI cannot change Word and PDF files that exist, or make other kinds of files.

**Flashcards from the chat:** ask for them in your own words, such as "make 5 flashcards from this note". The AI only gives the questions and answers; Topaz writes them
into the note, with the tag they need, so they are in **Flashcards** as soon as you approve. It can also make cards that are asked both ways or have gaps, and leaves out
questions that the note has already. The change says how many cards are new, and **Learn these flashcards** opens their deck.

**Flashcards for a whole folder:** ask for it, such as "make flashcards for everything in Biology". The AI goes through all notes of the folder and puts the cards into the note
they are about. **Apply for all notes** on the first change approves the flashcards for the remaining notes too, so you need not confirm each one. This is only for flashcards, and only until your
next question. Every note can still be undone by itself, and **Stop** ends it. At the end, one button opens the deck with all of them, if they have one in common.

**Several chats at once:** the numbers above the text field are your open chats, and + adds one, up to six. Each goes on by itself while you use another. A dot on a number means that
the AI has answered or waits for you there, a ring that it still works. Closing a tab stops its AI; the chat stays among the earlier ones.

You can close the chat while the AI works. It goes on, and Topaz tells you when there is an answer or something to decide. **Stop** ends it. What you typed stays until you reload the page.

The last 30 chats are kept, only on this device, until you log out. "New chat" shows them below the suggestions, and you can go on with each. **Save in a note** below an answer
puts it, with your question as a heading, into a note you choose or a new one. Settings → AI turns keeping them off, which also deletes them.

### Claude Code with your subscription

If you have a Claude subscription, Topaz can use it through Claude Code, without an API key:

- **Desktop app:** install Claude Code, enter `claude auth login` once in a terminal, then choose **Settings → AI → Claude Code**.
- **Server:** off at first. Whoever runs the server turns it on for one account, see [docs/install.md](docs/install.md#claude-code-as-the-ai).

Everything works as with the other services, except for turning speech into text and the search by meaning: chat, flashcards, summaries, new notes and pictures.
You see and approve every change as usual. The answers count towards the limits of your subscription, and take a little longer because the program starts for each.

- **Your sign-in stays in Claude Code.** Topaz starts the installed program and never sees, asks for or stores the sign-in.
- **Otherwise it only answers.** Topaz starts it without tools for your computer, without your settings for programming and without access to files. A text like `@/some/file` in a note does not put that file into the question.
- **Full mode, only in the desktop app:** if you choose it for a chat, Claude Code may work in the folder with your notes, and make Excel and PowerPoint files, for example. It asks you before each
  change and each command, or decides itself in the auto mode. Please read [docs/desktop.md](docs/desktop.md#the-full-mode-of-claude-code) first. The code is in `server/src/fullMode.ts`.
- **Only for yourself.** Anthropic does not allow others to use your subscription, so the server allows it for one account.
- Topaz needs a current version. If Anthropic changes how the program is used, it can stop working until Topaz is updated. The code is in `server/src/claudeCode.ts`.

### Search by meaning

**Settings → AI → Search by meaning** lets a small model compare texts, so that "server does not start" also finds the note about GRUB. Such notes
are listed below the ones with your words. The chat uses it, too.

It takes a model for *embeddings* on Ollama or another server you added above. OpenAI, Gemini and Claude are not offered, because every note goes through it
once. For example, with Ollama:

    ollama pull embeddinggemma

then choose Ollama and enter `embeddinggemma`. In Lemonade, load a model of the embeddings kind and enter its name. It should know every language you
write in: some of the small ones only know English.

- Each device makes its own index, which stays in its browser and is deleted when you log out or turn it off. The first time takes a while with many
  notes; the search already works with those that are ready. After that only changed notes are sent.
- The details of a note (Alt+I) then also list **Similar notes** that are not linked yet. **Link** adds a link at the end of the note.
- Passwords and keys are blacked out first, as for the chat.
- The model always finds something. The notes at the top fit best, but not every one has to fit.
- If the server is off, the normal search goes on as before.

### Text in pictures and files

**Settings → AI → Text in pictures and files** makes your handwriting, photos of the blackboard, worksheets and scans searchable. Choose a service and, if you like,
another model for it. Topaz first shows it a test picture, because some models answer without being able to see anything. Then:

- Click a picture and choose **Text** to read a single one. The text can be copied, added below the picture in the note, or explained by the AI.
- **Read all now** reads everything that is missing, and says before how much that is. **Read new pictures and scans by itself** does it in the
  background. It is off at first, because each picture then goes to the chosen service, with everything that can be seen on it. Passwords
  on pictures cannot be blacked out.
- For a server of your own, take a model that understands pictures, for example `ollama pull qwen2.5vl`. The pictures then stay in your network.
- An AI can misread handwriting and formulas. Compare it with the picture before you rely on it. `[?]` stands where it could not read something.

**PDF, Word and PowerPoint files with text need no AI.** Each is looked at once, by the first device that has it open for a while and is not on mobile data. That
loads each file once from the server. It can be turned off there, too.

The texts are stored encrypted in `topaz.db`, so every device can search them, and are kept on each device for searching offline until you log out.
They follow a file that is moved, and are deleted with it (after a week if it was deleted outside of Topaz). The AI chat finds them as well, with
passwords and keys blacked out. Claude Code and other
tools with an access token find and read them, too, if they may read that folder. Icons and other tiny pictures are only read when you ask for it.

### AI servers in your own network

**Another server…** adds a server that speaks like OpenAI, with a name, an address, a key if it wants one, and a model. You can add as many as
you like, for example one on a laptop and one on a server. The address is called by the Topaz server, not by your browser. So the
service has to listen on the network, and the firewall has to let the Topaz server through.

| Service | Address | What to set there |
| --- | --- | --- |
| Lemonade | `http://LAPTOP:13305/v1` | Host `0.0.0.0` instead of `127.0.0.1`, and a key in `LEMONADE_API_KEY` |
| Hermes Agent | `http://SERVER:8642/v1` | `API_SERVER_ENABLED=true`, `API_SERVER_HOST=0.0.0.0` and `API_SERVER_KEY` in `~/.hermes/.env`, then `hermes gateway` |
| Ollama | `http://SERVER:11434/v1` | `OLLAMA_HOST=0.0.0.0`. It has no key, so let only Topaz reach it |
| llama.cpp, vLLM, LM Studio | their address with `/v1` | as described there |

If a laptop is switched off, Topaz says which server it cannot reach. It never sends your question to another service by itself; choose
another one in the list above the chat.

**Hermes Agent** is not just a model but an agent with its own tools, and it ignores those of Topaz. Questions about flashcards and new
flashcards work. To let it search your notes, create an access token as in
[From Claude Code and other AI tools](#from-claude-code-and-other-ai-tools), and add this to `~/.hermes/config.yaml`, with the token as
`TOPAZ_TOKEN` in `~/.hermes/.env`:

    mcp_servers:
      topaz:
        url: https://NAME/api/mcp
        headers:
          Authorization: "Bearer ${TOPAZ_TOKEN}"

Hermes can run commands on its machine, also when Topaz asks it something. A note or web page from somebody else could try to make it do so.
Turn off its tools for the terminal and files if you do not need them there.

### Good to know

- Claude Opus 5.6, the suggested Claude model, needs an Anthropic account with 30-day data retention.
- If a safety filter of a current Claude model declines a request, Anthropic answers it with another Claude model instead.
- What looks like a password, private key or token in your notes is replaced by `[secret hidden]` before it is sent (Settings, AI). This
  works with patterns, so it cannot find everything, and it does not change what you type into the chat yourself.
- The AI address is called from the server, and so are those of notes, calendars, copies and [connections](#connections). Before letting people you do not trust use your Topaz, restrict what the server can reach.

The development server only uses a mock AI. `TOPAZ_DEV_AI=1 npm run dev` allows a real one, but anyone who can reach
port 18000 can then use it with the demo password.

## Keyboard shortcuts

The settings list all shortcuts and can change most of them.

| Keys | Action |
| --- | --- |
| Ctrl+K, Ctrl+O or Ctrl+Shift+F | Search names and text, arrow keys and Enter to open |
| Alt+B, Alt+W, Alt+O | Open a note beside this one, close the tab, go to the other half |
| Alt+S | Find a command or block of code |
| Alt+Q | Open or close the scratchpad |
| Alt+K | Next mistake in the text |
| Alt+Z | Collapse or open all parts of the note |
| Alt+N | New note |
| Alt+E | New event |
| Alt+D | Today's daily note |
| Alt+I | Show or hide the details of the note |
| Alt+A | Chat with your notes |
| Alt+X | Start one of your own tools |
| Ctrl+P | Find a command or note |
| Ctrl+E | Switch between writing and reading |
| Ctrl+, | Settings |
| Alt+H, Alt+C, Alt+T, Alt+F, Alt+G | Home, calendar, tasks, flashcards, graph |
| Alt+R | Review all due flashcards |
| Alt+L | Learn |
| Alt+Shift+F | Focus mode |
| Alt+Shift+W | Full width, or the width of a page |
| F2 | Rename or move the note |
| Ctrl+\ | Show or hide the sidebar |
| Ctrl+B, Ctrl+I, Ctrl+Shift+H | Bold, italic, highlight |
| H, P, T, E | In a PDF: highlighter, pen, text, eraser |
| Ctrl+click | Follow a link on the line you are editing |
| Ctrl+S | Sync now |
| Space, then 1 to 4 | Flashcards: show the answer, then Again, Hard, Good or Easy; Space also means Good |
| A, U, E | Flashcards: ask the AI about the card, undo the last answer, edit the card |

## How saving works

Every device keeps a full copy of the vault in the browser's IndexedDB. Edits land there first and are then synced
(`web/src/vault.ts`). Everything you do with notes, files and folders works offline, also renaming, moving and deleting. The server gets
the changes in the right order with the next sync. A note that was changed on another device in the meantime is not deleted.

Pictures, PDFs and other files are loaded when you open them. To have those of some folders on the device in advance, choose the folders in
Settings → Sync, or with a right click or long press on a folder. This is set per device, so the phone can have less than the PC.

Logging out removes the copy from the device. If something gets in the way, such as another open tab, Topaz says so and goes on at the next start.

**Voice notes:** the microphone in quick notes, or "Voice note" in the slash menu. The recording goes on while you open other pages, and
is kept on the device every few seconds, so it is offered again after a crash. It needs HTTPS and the permission for the microphone.
"Write out a recording" turns it into text with OpenAI, Gemini or a server of your own with Whisper (Settings → AI). You see the text before it goes into the note.

**Your week** on the Learn page spreads due cards, exams and notes to read again over your free time in the next seven days. Events that are not all-day
stay free. Nothing goes into the calendar until you choose it there. The times are in Settings → Flashcards.

**Sharing a note:** "Share by link" in the menu of a note. Whoever has the link can read the current version with its pictures until the day you choose,
without an account, and nothing else. Properties, comments and what looks like a password never leave the server.
Photos (JPEG, PNG, WebP, HEIC, AVIF) and videos of phones (MP4, MOV) are sent without the place, the time and the device they were taken with; your own
files stay as they are. Not covered are the data of action cameras and drones inside of a video, and what other files such as a PDF say about their author.
The same is in the menu of a folder in the sidebar (right mouse button, or a long press): the link then shows a list of all notes in it and below, also of those
that you add later, and links between them work. Files that no note shows, such as a PDF next to them, are not part of it. The list
of links, and the way to end them, is in Settings → Account. The link only works where Topaz can be reached.

**Looking for changes** costs a WebDAV server one request when there are none, if it gives a folder a new ETag when anything below it changes. Some clouds do,
so Topaz asks for the one of the vault, and then only looks into folders that have a new one (`server/src/trees.ts`). Every folder
is still listed:

- once an hour, and with Settings → Sync → Sync now, in case an ETag was missed
- on servers that are not known for it, every time, because WebDAV itself does not promise this
- in external storage of a cloud, every time, because changes made there by others do not reach the ETags

If the hourly look finds a change that its ETag did not show, Topaz lists every folder for one day and writes a warning to its log.
A list that fails or is incomplete is never used, so notes cannot look deleted because of it.
If the server suddenly has less than half of the notes, for example because its disk was not there or an old backup was restored, the devices keep
theirs and ask: send them again, or delete them here, too.

Notes on this server follow the same rules without WebDAV (`server/src/localVault.ts`): each is written to a new file first and then put in the place of the old one.

Every write to WebDAV carries `If-Match` with the ETag the edit started from, or `If-None-Match: *` for new files.
There is no unconditional write. If the server answers 412, Topaz fetches the current version and merges line by line.
If both sides added list items at the same place, such as quick notes in the daily note, both are kept.
If both sides changed the same line, the server's version stays and yours is saved next to it as
`Name (conflict <date>).md`. The code is in `server/src/save.ts`.

## Contributing

How to run Topaz for development, and the tests: [CONTRIBUTING.md](CONTRIBUTING.md). Security: [SECURITY.md](SECURITY.md).

## License

[GNU Affero General Public License, version 3](LICENSE) (AGPL-3.0-only). You may use, change and share Topaz. If you let others use a version you
changed, also over the network, you have to offer them its source code.
