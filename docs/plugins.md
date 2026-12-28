# Plugins

A plugin adds commands, a panel or themes to Topaz. It is one JavaScript file. Install it in **Settings → Extensions → Install from a file**. It is then on all devices that use
the same Topaz, and you can switch it off there. Three examples are in [`examples/plugins`](../examples/plugins).

Plugins for Obsidian do not work in Topaz. To connect a script that runs on a server, see [Your own tools](own-tools.md).

## Is it safe?

Each plugin runs locked away: in a worker of the browser, inside a frame that has no rights. It has no access to the page, to your login or to your computer. All it can do is ask
Topaz, and Topaz answers only what you allowed when you installed it.

- **Your calendar, mail, AI, settings and passwords** cannot be allowed at all.
- **The internet** is closed, except for the servers that are shown when you install it.
- **Its panel** is drawn by Topaz from a description, always with the name of the plugin. So it cannot imitate other parts of Topaz.
- **A new version** does nothing until you install it. If it wants more than before, Topaz says so.

What remains is up to you: a plugin that may **read notes and use the internet** can send your notes there. One that may **change notes** can write nonsense into them; the
version history of the note has the old text. A plugin that may read notes also sees passwords in them, even those that Topaz hides from the AI. Topaz does not check plugins, and the author is only what the file says.

## Write one

The file starts with a description, and then uses `topaz`:

```js
/* topaz-plugin
{
  "id": "hello",
  "name": "Hello",
  "version": "1.0.0",
  "author": "Your name",
  "description": "Greets you",
  "permissions": ["note:read"],
  "hosts": ["api.example.com"]
}
*/
topaz.command({
  id: 'greet', name: 'Greet me',
  async run() {
    const note = await topaz.note.current()
    await topaz.notice(note ? `Hello from ${note.path}` : 'Hello')
  },
})
```

`id` has small letters, digits and `-`. It must stay the same, because a file with the same `id` replaces the older version. `permissions` and `hosts` can be left out.

| Permission | What it allows |
| --- | --- |
| `note:read` | Read the open note and what is selected in it |
| `note:write` | Write into the open note |
| `notes:read` | List, read and open all notes. Contains `note:read` |
| `notes:write` | Change all notes and make new ones. Contains `note:write` |

Each of `hosts` is the whole name of a server, without `https://`. Use the usual `fetch`. The server has to allow requests from everywhere (`Access-Control-Allow-Origin: *`),
and cookies are never sent.

### What there is

All of it answers with a promise.

| Call | What it does |
| --- | --- |
| `topaz.command({ id, name, run })` | A command in the list (Ctrl+P). The user can give it a key |
| `topaz.notice(text)` | A short message |
| `topaz.on('note', fn)` | Calls `fn({ path })` when another note is open or its text has changed. Needs `note:read` |
| `topaz.note.current()` | `{ path, text, selection }`, or `null` |
| `topaz.note.insert(text)` | Writes at the cursor, or in place of what is selected |
| `topaz.note.change(fn)` | `fn` gets the text and gives back the new one. Also needs `note:read` |
| `topaz.notes.list()` | The paths of all notes |
| `topaz.notes.read(path)` | The text of one |
| `topaz.notes.change(path, fn)` | Like above, for any note. Also needs `notes:read` |
| `topaz.notes.create(path, text)` | A new note. Its name ends with `.md` |
| `topaz.notes.open(path)` | Shows it |
| `topaz.storage.get(key)`, `.set(key, value)` | Keeps something for this plugin on the server, up to 256 KB in all |
| `topaz.panel.show(blocks)`, `.close()` | Shows a panel, or replaces what is in it |

`change` calls `fn` again if the text was changed in the meantime, so nothing that somebody else wrote is lost. A plugin cannot delete notes.

### Themes

A plugin can bring themes. They are only colors in the description, so a plugin with nothing but themes needs no code and no permissions.
[`catppuccin.js`](../examples/plugins/catppuccin.js) is one. Once installed, they are in **Settings → Appearance → Theme**.

```json
"themes": [{
  "id": "night", "name": "Night",
  "dark": {
    "bg": "#1e1e2e", "side": "#181825", "raised": "#313244", "line": "#45475a", "edge": "#7f849c",
    "text": "#cdd6f4", "muted": "#a6adc8", "accent": "#cba6f7", "on-accent": "#11111b"
  }
}]
```

With `light` and `dark`, the theme follows the device. With one of them it always looks like that. All nine colors have to be there, written as `#rrggbb`:

| Color | For |
| --- | --- |
| `bg`, `side`, `raised` | The note, the sidebar, and windows in front |
| `line`, `edge` | Lines between things, and around fields |
| `text`, `muted` | Text, and less important text |
| `accent`, `on-accent` | Links and buttons, and the text on such a button |

`tint` (what is chosen), `danger`, and `code-word`, `code-text`, `code-value`, `code-name` and `code-type` for code can be added. Topaz refuses themes whose text is too hard to read
(a contrast below 3:1), so that no theme can hide a warning.

### The panel

`blocks` is a list. A text alone is a paragraph. Everything stays plain text, without Markdown or HTML.

```js
topaz.panel.show([
  { heading: 'Vocabulary' },
  'Choose a language.',
  { list: ['one', 'two'] },
  { head: ['Word', 'Times'], table: [['leaf', 3], ['root', 1]] },
  { progress: 0.4, label: 'Learned' },
  { note: 'School/Biology.md', label: 'Open the note' },
  { input: 'word', label: 'Word', value: '' },
  { input: 'text', label: 'Longer text', large: true },
  { select: 'language', label: 'Language', options: ['French', 'English'], value: 'English' },
  { button: 'Look it up', main: true, run: async values => { /* values.word, values.language */ } },
])
```

Mistakes in a plugin are shown under its name in **Settings → Extensions**. The plugin is loaded from the server when Topaz starts, so without a connection at the start there are none.
