import { useState } from 'react'
import { t } from '../i18n.ts'
import { buttonCode } from './inbox.ts'

/** The button to pull into the bar of the browser. */
export function ClipButton() {
  const [copied, setCopied] = useState(false)
  const code = buttonCode(location.origin)
  return (
    <section>
      <h3>{t`Save web pages`}</h3>
      <p className="muted">{t`Pull this button into the bookmarks bar of your browser. On any page, one click then shows the page as a clean note, and you save it.`}</p>
      <div className="setting-actions">
        {/* React does not allow such an address, but the browser needs it when the button is pulled away. */}
        <a className="clip-button" ref={el => { el?.setAttribute('href', code) }} onClick={e => e.preventDefault()}>{t`Save to Topaz`}</a>
        <button type="button" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? t`Copied` : t`Copy its address`}</button>
      </div>
      <p className="muted">{t`Without a bookmarks bar, create any bookmark and paste the copied address into it.`}</p>
    </section>
  )
}
