// Fills the part of the chat, or the window, in which Claude Code asks, and sends the answer. The page of Topaz never gets this.
const { ipcRenderer } = require('electron')
const $ = id => document.getElementById(id)
const answer = a => ipcRenderer.send('answer', a)
addEventListener('DOMContentLoaded', async () => {
  const q = await ipcRenderer.invoke('question')
  if (q.inside) document.documentElement.dataset.inside = ''
  if (q.dark) document.documentElement.dataset.dark = ''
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
  let wide = 0
  const measure = () => {
    if (innerWidth !== wide) {
      wide = innerWidth
      all.style.maxHeight = 'none'
      ipcRenderer.send('height', Math.ceil(all.getBoundingClientRect().height))
      all.style.maxHeight = ''
    }
    more()
  }
  addEventListener('resize', measure)
  measure()
})
