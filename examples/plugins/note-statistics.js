/* topaz-plugin
{
  "id": "note-statistics",
  "name": "Note statistics",
  "version": "1.0.0",
  "author": "Topaz",
  "description": "Words, reading time and the most frequent words of the open note",
  "permissions": ["note:read"]
}
*/
let open = false

async function show() {
  const note = await topaz.note.current()
  if (!note) return topaz.panel.show([{ text: 'Open a note to see its numbers.' }])
  const goal = (await topaz.storage.get('goal')) ?? 500
  const words = note.text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const count = new Map()
  for (const w of words) if (w.length > 4) count.set(w, (count.get(w) ?? 0) + 1)
  const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 5)
  await topaz.panel.show([
    { heading: note.path.split('/').at(-1).replace(/\.md$/, '') },
    { list: [`${words.length} words`, `${Math.max(1, Math.round(words.length / 200))} min to read`] },
    { progress: words.length / goal, label: `Goal: ${goal} words` },
    ...(top.length ? [{ head: ['Word', 'Times'], table: top }] : []),
    { input: 'goal', label: 'Another goal', value: String(goal) },
    { button: 'Save the goal', main: true, run: async ({ goal }) => { await topaz.storage.set('goal', Math.max(1, Number(goal) || 500)); await show() } },
  ])
}

topaz.command({ id: 'show', name: 'Show', run: () => { open = true; return show() } })
topaz.command({ id: 'hide', name: 'Hide', run: () => { open = false; return topaz.panel.close() } })
// Keeps the numbers up to date while you write.
topaz.on('note', () => { if (open) return show() })
