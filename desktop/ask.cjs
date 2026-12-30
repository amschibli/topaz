// Fills the part of the chat, or the window, in which Claude Code asks, and sends the answer. The page of Topaz never gets this.
const { ipcRenderer } = require('electron')
const $ = id => document.getElementById(id)
const answer = a => ipcRenderer.send('answer', a)
addEventListener('DOMContentLoaded', async () => {
  const q = await ipcRenderer.invoke('question')
  if (q.inside) document.documentElement.dataset.inside = ''
  const { style } = document.documentElement
  style.colorScheme = q.looks.dark ? 'dark' : 'light'
  style.fontSize = q.looks.size + 'px'
  for (const [name, color] of Object.entries(q.looks.colors)) style.setProperty('--' + name, color)
  document.documentElement.lang = q.lang
  for (const id of ['title', 'about-label', 'about-text', 'note', 'files-label', 'more', 'no', 'yes']) $(id).textContent = q[id] ?? ''
  $('about').hidden = !q['about-text']
  $('files-row').hidden = !q['files-label']
  $('text').hidden = !q.text
  $('note').hidden = !q.note
  $('text').setAttribute('aria-label', q.title)
  for (const line of q.text.split('\n')) {
    const div = document.createElement('div')
    div.textContent = line
    if (q.edit) div.className = line.startsWith('+ ') ? 'new' : line.startsWith('− ') ? 'old' : ''
    $('text').append(div)
  }
  $('no').onclick = () => answer('no')
  $('yes').onclick = () => answer($('files').checked ? 'files' : 'once')
  addEventListener('keydown', e => { if (e.key === 'Escape') answer('no') })
  // Somebody may be typing or clicking in the chat when the window comes up. So no button has the focus, and "Allow" waits a moment.
  // Also when it moves to another place.
  let timer
  const pause = () => { $('yes').disabled = true; clearTimeout(timer); timer = setTimeout(() => { $('yes').disabled = false }, 600) }
  pause()
  ipcRenderer.on('moved', pause)
  const box = $('text'), more = () => { $('more').hidden = true; $('more').hidden = box.scrollTop + box.clientHeight >= box.scrollHeight - 4 }
  box.onscroll = more
  // As high as it needs to be, which depends on the width. The program and the page keep it on the screen.
  const all = document.querySelector('main')
  let told = 0
  const measure = () => {
    all.style.maxHeight = 'none'
    const high = Math.ceil(all.getBoundingClientRect().height) + (q.inside ? 2 : 0) // with the border
    all.style.maxHeight = ''
    if (high !== told) { told = high; ipcRenderer.send('height', high) }
    more()
  }
  // The font changes how high it is.
  await Promise.race([Promise.all(['1em Topaz', '600 1em Topaz', '1em "Topaz Mono"'].map(f => document.fonts.load(f))).catch(() => {}), new Promise(done => setTimeout(done, 300))])
  document.fonts.addEventListener('loadingdone', measure)
  addEventListener('resize', measure)
  measure()
})
