/** Servers of the user with tools for the AI. Must match server/src/ownTools.ts. */
import type { AiTool } from '../api.ts'
import { translateMessage } from '../i18n.ts'

export type Mode = 'ask' | 'always' | 'off'
export interface McpTool { name: string; /** The name the AI uses for it. */ ai: string; title: string; description: string; schema: Record<string, unknown>; readOnly: boolean; mode: Mode }
export interface McpServer { id: number; name: string; url: string; tools: McpTool[] }

/** Sent to the window when a server or what it may do has changed. */
export const MCP_CHANGED = 'topaz-mcp'
/** What the AI learns about the tools when a chat begins. */
export const toolsFor = (servers: readonly McpServer[], without: ReadonlySet<number> = new Set()): AiTool[] =>
  servers.filter(s => !without.has(s.id)).flatMap(s => s.tools.filter(x => x.mode !== 'off').map(x => ({ name: x.ai, description: `${x.title === x.name ? '' : x.title + '. '}${x.description}`.trim(), schema: x.schema }))).slice(0, 100)
export function toolNamed(servers: readonly McpServer[], ai: string): { server: McpServer; tool: McpTool } | null {
  for (const server of servers) { const tool = server.tools.find(x => x.ai === ai); if (tool) return { server, tool } }
  return null
}
/** Signs that nobody sees, or that turn the direction of the text around. Letters of some languages and emoji need two of them (U+200C and U+200D). */
const UNSEEN = /(?![\n\t\u200c\u200d\ufe0f])[\p{Cc}\p{Cf}\u115f\u1160\u3164\uffa0\ufe00-\ufe0e\u{e0100}-\u{e01ef}]/gu
/** What goes to the tool, for the user to check. Everything is there and can be seen, or it would be a way to hide something. */
export const inputText = (input: Record<string, unknown>) => Object.entries(input).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v, null, 2)}`).join('\n')
  .replace(UNSEEN, c => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`)
export const hostOf = (url: string) => { try { return new URL(url).host } catch { return url } }
/** Whoever reads the reason is the AI, but it is shown to the user too. */
export const reason = (e: unknown) => (e instanceof Error ? translateMessage(e.message) : String(e))
