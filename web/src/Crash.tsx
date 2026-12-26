import { Component, type ReactNode } from 'react'
import { t } from './i18n.ts'

/** Keeps an error in one part from taking everything else off the screen. After an error it tries again when `on` changes, such as the open page. */
export class Crash extends Component<{ children: ReactNode; on?: unknown }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(e: unknown) { return { error: e instanceof Error ? e : new Error(String(e)) } }
  componentDidUpdate(before: { on?: unknown }) { if (this.state.error && before.on !== this.props.on) this.setState({ error: null }) }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    // Parts that are loaded when needed are missing after an update of the server, or without a connection.
    const missing = /import|module|load/i.test(error.message) && /fetch|dynamically|script/i.test(error.message)
    return (
      <div className="crash" role="alert">
        <h2>{missing ? t`This part could not be loaded` : t`Something went wrong here`}</h2>
        <p>{missing ? t`Topaz was probably updated, or there is no connection.` : t`The rest of Topaz still works.`} {t`Your notes are not affected.`}</p>
        <button className="primary" onClick={() => location.reload()}>{t`Reload`}</button>
        <pre>{error.message}</pre>
      </div>
    )
  }
}
