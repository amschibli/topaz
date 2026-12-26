/**
 * CodeMirror normally turns every line ending into \n. A pure CRLF file keeps CRLF as its
 * separator; in any other file \r stays in the text. Either way the file round-trips exactly.
 */
export function lineSeparatorOf(text: string): string {
  const lf = text.split('\n').length - 1
  const crlf = text.split('\r\n').length - 1
  return crlf > 0 && crlf === lf ? '\r\n' : '\n'
}
