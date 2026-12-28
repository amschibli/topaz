# Topaz with other programs

Topaz needs none of the programs on this page. It is for you if you use one of them already, or if you want to move from or to one.

## Obsidian

Topaz writes notes in the same way as Obsidian, so both can use one folder. It reads Obsidian's settings but never writes to `.obsidian`.

- **Daily notes, templates and attachments** follow Obsidian's settings (`daily-notes.json`, `templates.json` and the folder for attachments), unless you turn on
  **Use my own settings**. Commands of the Templater plugin are not filled in.
- **Names of daily notes:** month names (`MMMM`) are always English in Topaz. If your Obsidian runs in German, use a date format with numbers only, or both apps would look for different notes.
- **Lists and tables in notes:** Obsidian shows a similar list for a `query` block, but does not know `changed:`, `after:` and `before:`. A `base` block is in the format of Obsidian's Bases,
  which shows the same table there.
- **Links to a place in a PDF** and `==highlighted text==` are written in the same way.
- **Tasks** use the format of the plugin Tasks, for dates (`📅 2026-12-25`) and priorities (`🔺 ⏫ 🔼 🔽 ⏬`). Repeating tasks with a rule Topaz does not know have to be ticked in Obsidian.
- **Boards** use the format of the plugin Kanban.
- **Canvas:** Topaz does not show `.canvas` files. They stay as they are. If you rename a note in Topaz, a canvas that shows it still has the old name.
- Plugins for Obsidian do not work in Topaz.

### Flashcards

Topaz reads and writes cards the way the Obsidian plugin [Spaced Repetition](https://github.com/st3v3nmw/obsidian-spaced-repetition)
does (checked against version 1.15.4), so you can review the same cards in both. It follows the plugin's settings in
`.obsidian/plugins/obsidian-spaced-repetition/data.json` and never changes that file.

- **FSRS:** Topaz uses it if the plugin does, or if you choose it in Settings → Flashcards. It is the same library with the same settings as in the plugin (1.15.4 and 1.16.0), and is
  written into the notes in the same form. If you review in Obsidian too, choose FSRS there as well: a plugin set to SM-2 changes each card back, and versions without FSRS cannot read
  these schedules. Topaz shows cards from the start of the day on which they are due, the plugin from the exact time.
- Reviewing is turned off if the plugin stores schedules outside the notes.
- If headings make subdecks in Topaz, the plugin shows one deck.
- **Pictures with hidden parts:** the plugin asks for the same cards and shares their dates, but does not cover the picture. Obsidian shows the picture with the list.
- Reviews done in Obsidian count for reminders once Topaz was opened again, and always for the weak topics.

## Anki

Decks are imported as one note per deck in the folder `Flashcards`, with due dates. Images and audio are stored in `Flashcards/media`. The export contains all cards with their due dates, images and audio.

- Each card gets an id at its end, such as `^anki-1a2b3c-4d5e6f`, which reading mode, reviews and Obsidian hide. If you import the deck again, new cards are added, and cards that were
  changed in Anki get their new text here and keep the due dates they have in Topaz. Cards that you changed in Topaz as well are never overwritten, only counted.
- Cards that were imported before there were ids get one the next time, if their text is still the same in both.
- Text below a sentence with clozes is not updated, and neither are cards that end with code or a table, because an id has no place there.
- Subdecks stay subdecks. If the Obsidian plugin is set to take folders as decks, each one gets a folder of its own. Decks that were imported before, all into one folder, are also shown as subdecks in Topaz.
- Clozes become a cloze note, with one card for each number. In older exports each was a basic card, which you can delete in Anki.
- A picture with hidden parts becomes a plain card for each box, with the covered picture. Importing Anki's own "Image Occlusion" cards does not bring their boxes along.

## Nextcloud

Your notes can be in a folder on Nextcloud. Topaz connects to it over WebDAV with an app password.

- **Calendars:** the events of all your Nextcloud calendars appear in Topaz, with the same app password.
- **Tasks:** your open tasks can appear in a list of Nextcloud Tasks (Settings → Connections). Tasks that repeat by a rule of Nextcloud are left out; those that repeat in a note (🔁) work.
- **Edit in Nextcloud** opens Word, PowerPoint and Excel files there, for example in OnlyOffice or Collabora. If your server reaches Nextcloud by another address than your browser does, enter
  that of the browser in Settings → Connections. The button is only there if your notes are in Nextcloud.
- **Deleted files** stay in Topaz for 30 days, in the hidden folder `.deleted-files` of the vault. After that, they are in the deleted files of Nextcloud, as long as it keeps them.
- **Encrypted backups** can go to the Nextcloud with your notes, or better to another one.
- **Looking for changes** costs one request when there are none, because Nextcloud and ownCloud give a folder a new ETag when anything below it changes. In external storage of
  Nextcloud, Topaz looks into every folder each time, because changes made there by others do not reach the ETags.
