let query: MediaQueryList | undefined
const phone = () => (query ??= matchMedia('(max-width: 720px)'))
export const isPhone = () => phone().matches
export const onPhone = (fn: () => void) => { phone().addEventListener('change', fn); return () => phone().removeEventListener('change', fn) }

/** Where a note opens: in place of the open one, in a new tab, or in the other half of the window. */
export type How = 'here' | 'tab' | 'beside'
/** What a click with a key held down means. On a phone there is only one place. */
export const howOf = (e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; button?: number }): How => (isPhone() ? 'here' : e.ctrlKey || e.metaKey || e.button === 1 ? 'tab' : e.altKey ? 'beside' : 'here')
