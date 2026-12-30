/** Puts the replacements for Node and Fastify under the code of the server (src/node). */
import { fileURLToPath } from 'node:url'

const own = name => fileURLToPath(new URL(`./src/node/${name}.ts`, import.meta.url))
const rest = own('rest')
export const REPLACED = {
  'node:crypto': own('crypto'), 'node:fs': own('fs'), 'node:fs/promises': own('fs-promises'), 'node:path': own('path'), 'node:sqlite': own('sqlite'),
  'node:stream': own('stream'), 'node:stream/promises': own('stream'), 'node:zlib': own('zlib'),
  'node:os': rest, 'node:util': rest, 'node:net': rest, 'node:dns/promises': rest, 'node:https': rest, 'node:child_process': rest, 'node:readline': rest,
  fastify: own('fastify'), '@fastify/cookie': rest, '@fastify/rate-limit': rest, '@fastify/static': rest, '@simplewebauthn/server': rest, 'web-push': rest, imapflow: rest,
}
/** Only for the server itself. Its made-up counterparts for the tests stay with Node. */
const forServer = from => /\/server\/src\/(?!mock-)[\w-]+\.ts$/.test(from ?? '')
export const replaceNode = () => ({
  name: 'topaz-node',
  enforce: 'pre',
  // In the text itself, because Vitest never asks where a module of Node is.
  transform(code, id) {
    if (!forServer(id.split('?')[0])) return null
    return { code: code.replace(/((?:^import|^export|^\} from)[^'\n]*?|\bimport\()'([^'\n]+)'/gm, (all, before, name) => (Object.hasOwn(REPLACED, name) ? `${before}'${REPLACED[name]}'` : all)), map: null }
  },
})
