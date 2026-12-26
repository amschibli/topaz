/** Without the signs of Markdown, for one line of plain text. */
export const plain = (s: string) => s.replace(/!?\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|==|~~|`)(?=\S)(.+?)(?<=\S)\1/g, '$2')
