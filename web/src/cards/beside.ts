/** The place beside the page, where the chat about the notes is as well. Only one of the two is open. */
export const BESIDE = 'beside-page'
export const CLOSE = 'topaz-close-card-chat'
export const closeCardChat = () => window.dispatchEvent(new Event(CLOSE))
