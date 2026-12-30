/** Single functions of Node, and packages of the server that make no sense in the app. */
export const tmpdir = () => '/tmp'
export const homedir = () => '/'
export const promisify = (fn: (...args: unknown[]) => void) => (...args: unknown[]) => new Promise((resolve, reject) => fn(...args, (e: Error | null, value: unknown) => (e ? reject(e) : resolve(value))))

const V4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?!$)|$)){4}$/
export const isIP = (s: string) => (V4.test(s) ? 4 : /^[0-9a-f:.]+$/i.test(s) && s.includes(':') && URL.canParse(`http://[${s}]/`) ? 6 : 0)
/** The app connects to nobody yet, so there is nothing to keep out. */
export class BlockList { addSubnet() {} addAddress() {} addRange() {} check() { return true } }
const missing = (): never => { throw new Error('This is not possible in the app') }
export const lookup = async () => missing()
export { missing as request }

// Claude Code, which is a program on a computer. The app never offers it.
export { missing as spawn, missing as createInterface }
// @simplewebauthn/server: the app has no login.
export { missing as generateAuthenticationOptions, missing as generateRegistrationOptions, missing as verifyAuthenticationResponse, missing as verifyRegistrationResponse }
// web-push: reminders come from the app itself.
export { missing as generateRequestDetails, missing as generateVAPIDKeys }
// imapflow
export const ImapFlow = missing
// Plugins of Fastify. Cookies are in fastify.ts, and nobody else can send requests.
export default async function plugin() {}
