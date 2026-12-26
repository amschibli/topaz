import { DavError, type WebDav } from './webdav.ts'

/** The settings of Obsidian that Topaz follows. Only these leave the hidden folder. */
export interface VaultSettings {
  /** "" or "/" for the top folder, "./" for the folder of the note, "./x" below it, or a folder. */
  attachmentFolder: string
  daily: { folder: string; format: string; template: string }
  templates: { folder: string; dateFormat: string; timeFormat: string }
}

async function json(dav: WebDav, file: string): Promise<Record<string, unknown>> {
  try {
    const data: unknown = JSON.parse((await dav.read('.obsidian/' + file)).content)
    return data && typeof data === 'object' ? data as Record<string, unknown> : {}
  } catch (e) {
    if (e instanceof SyntaxError || (e instanceof DavError && e.status === 404)) return {}
    throw e
  }
}
const text = (v: unknown, fallback = '') => (typeof v === 'string' && v.trim() ? v.trim() : fallback)
const folder = (v: unknown) => text(v).replace(/^\/+|\/+$/g, '')

export async function readVaultSettings(dav: WebDav): Promise<VaultSettings> {
  const [app, daily, templates] = await Promise.all([json(dav, 'app.json'), json(dav, 'daily-notes.json'), json(dav, 'templates.json')])
  return {
    attachmentFolder: text(app.attachmentFolderPath),
    daily: { folder: folder(daily.folder), format: text(daily.format, 'YYYY-MM-DD'), template: folder(daily.template) },
    templates: { folder: folder(templates.folder), dateFormat: text(templates.dateFormat, 'YYYY-MM-DD'), timeFormat: text(templates.timeFormat, 'HH:mm') },
  }
}
