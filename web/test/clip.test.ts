// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { convert, type Page } from '../src/clip/convert.ts'

const filler = '<p>' + 'This paragraph is long enough, with commas, so that the reader knows where the article is. '.repeat(4) + '</p>'
const page = (body: string, head = '', more: Partial<Page> = {}): Page => ({ url: 'https://docs.example/guide/install?x=1', title: 'Install Debian - Example Docs', html: `<html><head>${head}</head><body><nav><a href="/">Home</a></nav><article><h1>Install Debian</h1>${filler}${body}${filler}</article><footer>Imprint</footer></body></html>`, selection: '', ...more })
const text = (body: string) => convert(page(body), false).markdown

describe('web page to note', () => {
  it('keeps the article and leaves out the rest', () => {
    const a = convert(page('<h2>Steps<a class="headerlink" href="#steps">¶</a></h2>', '<meta property="og:site_name" content="Example Docs"><meta name="author" content="Ana Example"><meta property="article:published_time" content="2026-11-03T10:00:00Z"><meta name="description" content="How to install it.">'), false)
    expect(a).toMatchObject({ title: 'Install Debian', author: 'Ana Example', published: '2026-11-03', description: 'How to install it.' })
    expect(a.markdown).toMatch(/^This paragraph/)
    expect(a.markdown).toContain('\n\n## Steps\n\n')
    expect(a.markdown).not.toMatch(/Home|Imprint|# Install/)
  })
  it('keeps code with its language, without line numbers and buttons', () => {
    expect(text('<div class="highlight-source-shell"><pre><span class="lineno">1</span>apt update<br><span class="lineno">2</span>apt install <b>nginx</b><button>Copy</button></pre></div>')).toContain('```shell\napt update\napt install nginx\n```')
    expect(text('<pre><code class="language-md hljs">```js\nx < 1 # no tag\n```</code></pre>')).toContain('````md\n```js\nx < 1 # no tag\n```\n````')
    expect(text('<pre><div>one</div><div>two</div></pre>')).toContain('```\none\ntwo\n```')
    expect(text('<p>Run <code>a | b</code> now</p>')).toContain('Run `a | b` now')
  })
  it('keeps tables, lists and formulas', () => {
    expect(text('<table><thead><tr><th>Port</th><th>For</th></tr></thead><tbody><tr><td>22</td><td><p>SSH</p><p>a|b</p></td></tr></tbody></table>')).toContain('| Port | For |\n| --- | --- |\n| 22 | SSH a\\|b |')
    expect(text('<ol start="3"><li>one<ul><li>deep</li></ul></li><li>two</li></ol>')).toMatch(/3\. one\n+ {3}- deep\n4\. two/)
    expect(text('<p>So <span class="katex"><span class="katex-mathml"><math><semantics><mrow></mrow><annotation encoding="application/x-tex">E=mc^2</annotation></semantics></math></span><span aria-hidden="true">E=mc2</span></span> holds.</p>')).toContain('So $E=mc^2$ holds.')
    expect(text('<p>And <span class="mwe-math-element"><math display="block" alttext="{\\displaystyle a_1*b}"></math><img src="x.svg"></span></p>')).toContain('$$\na_1*b\n$$')
  })
  it('completes addresses, and takes only those of the web', () => {
    const t = text('<p><a href="../a (1).html#x">rel</a> <a href="javascript:alert(1)">bad</a> <img src="data:image/gif;base64,AA" data-src="/pic.png" alt="A [plan]"> <img src="/count.gif" width="1"></p>')
    expect(t).toContain('[rel](https://docs.example/a%20%281%29.html#x) bad ![A plan](https://docs.example/pic.png)')
    expect(t).not.toMatch(/javascript|count\.gif/)
  })
  it('does not let text of a page become part of the app', () => {
    const t = text('<p>#news and &lt;img src=x onerror=alert(1)&gt; for $5 or $6, [[Secret]] %%x%%</p>')
    expect(t).toContain('\\#news and \\<img src=x onerror=alert(1)> for \\$5 or \\$6, \\[\\[Secret\\]\\] \\%\\%x\\%\\%')
  })
  it('takes only the selected part if asked', () => {
    const p = page('', '', { selection: '<p>Only <b>this</b> <a href="/x">link</a></p>' })
    expect(convert(p, true).markdown).toBe('Only **this** [link](https://docs.example/x)')
    expect(convert(p, false).markdown).toContain('This paragraph')
  })
  it('gets along with a short page and an empty one', () => {
    expect(convert({ url: 'https://a.example/', title: 'Short', html: '<main><p>Just this.</p></main>', selection: '' }, false).markdown).toContain('Just this.')
    expect(convert({ url: 'https://a.example/', title: 'Empty', html: '', selection: '' }, false)).toMatchObject({ title: 'Empty', markdown: '' })
  })
})
