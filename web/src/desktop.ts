/** What the program for Windows, macOS and Linux adds to the page (desktop/preload.cjs). Null in a browser. */
export interface Desktop {
  /** The folder with the notes, or the one that is suggested. */
  folder(): Promise<string>
  /** Asks for another one. It is only used once the user confirms the choice. Null if they chose none. */
  chooseFolder(): Promise<string | null>
  openFolder(): Promise<void>
}
/** Set by the workspace. The program calls it before the window closes and waits for it, so that the last words are in the files, too. */
export const beforeClosing = (run: (() => Promise<void>) | undefined) => { (globalThis as { topazClosing?: () => Promise<void> }).topazClosing = run }
export const desktop = (globalThis as { topazDesktop?: Desktop }).topazDesktop ?? null
/** The app for Android with its own server in it (android/src/page.ts). It has no network yet. */
export const phoneApp = !!(globalThis as { topazPhone?: boolean }).topazPhone
/** Nobody else can reach the server, so there is nothing to share and nobody to log in. */
export const alone = !!desktop || phoneApp
