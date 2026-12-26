/**
 * The editor is nearly as large as the rest of the app, and the home page does not need it. So it comes after the start, or as
 * soon as a note is opened. Whoever has an EditorView can be sure that it is there.
 */
type Parts = typeof import('./editorParts.ts')
let parts: Parts | null = null
export const loadEditor = async (): Promise<Parts> => (parts ??= await import('./editorParts.ts'))
export const editing = () => parts
