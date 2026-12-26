import { aiName, type AiStatus } from '../api.ts'
import { t } from '../i18n.ts'

/** Changes between the AI services that are set up. Only there if there are several. */
export function AiChoice({ status, use, disabled }: { status: AiStatus | null; use: (id: string) => Promise<void>; disabled: boolean }) {
  if (!status || status.saved.length < 2) return null
  return (
    <select aria-label={t`AI service`} value={status.ai?.id ?? ''} disabled={disabled} onChange={e => void use(e.target.value)}>
      {!status.ai && <option value="" disabled>{t`Choose…`}</option>}
      {status.saved.map(s => <option key={s.id} value={s.id}>{aiName(s)}</option>)}
    </select>
  )
}
