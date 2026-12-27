/* topaz-plugin
{
  "id": "sort-list",
  "name": "Sort list",
  "version": "1.0.0",
  "author": "Topaz",
  "description": "Sorts the selected lines by name",
  "permissions": ["note:read", "note:write"]
}
*/
topaz.command({
  id: 'sort', name: 'Sort the selected lines',
  async run() {
    const note = await topaz.note.current()
    if (!note?.selection.includes('\n')) return topaz.notice('Select some lines first.')
    const lines = note.selection.split('\n')
    // A line break at the end stays at the end.
    const end = lines.at(-1) === '' ? [lines.pop()] : []
    await topaz.note.insert([...lines.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), ...end].join('\n'))
  },
})
