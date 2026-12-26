/** Without the signs of Markdown, for one line of plain text. */
export const plain = (s: string) => s.replace(/!?\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|==|~~|`)(?=\S)(.+?)(?<=\S)\1/g, '$2')

/** Text from elsewhere for the line of a task. Its signs cannot become a link, a tag, a flashcard or a date. */
export const asWords = (s: string) => s.replace(/[\[\]\\*_`~=<>|]/g, '\\$&').replace(/(^|\s)#(?=[\p{L}\p{N}])/gu, '$1\\#').replace(/::/g, ':').replace(/[📅📆🗓⏳⌛🛫✅❌➕🔁🔺⏫🔼🔽⏬]\uFE0F?/gu, '').replace(/\s+/g, ' ').trim()
