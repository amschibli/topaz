import { describe, expect, it } from 'vitest'
import { findSnippets, hasSnippets, snippetsOf } from '../src/snippets.ts'

const docker = { path: 'Work/Docker.md', text: '# Docker\r\n\r\n## Logs\r\nUse `docker logs -f {{name}}` or `docker`.\r\n```bash\r\ndocker compose up -d\r\n# not a heading\r\n```\r\n' }
const nginx = { path: 'Nginx.md', text: '```Nginx title="x"\nlisten 443;\n```\n## Drawing\n```mermaid\ngraph TD\n```\n> ~~~\n> ls  -la\n> ~~~\n```\n\n```\n' }
const notes = [docker, nginx]
const times = new Map([['Work/Docker.md', 1], ['Nginx.md', 2]])

describe('commands and code', () => {
  it('finds blocks and commands in sentences, with the heading above', () => {
    expect(snippetsOf(docker).map(({ path: _, ...s }) => s)).toEqual([
      { text: 'docker logs -f {{name}}', language: '', under: 'Logs', from: docker.text.indexOf('`docker logs'), inline: true },
      { text: 'docker compose up -d\n# not a heading', language: 'bash', under: 'Logs', from: docker.text.indexOf('```bash'), inline: false },
    ])
  })
  it('leaves out drawings and empty blocks', () => {
    expect(snippetsOf(nginx).map(s => [s.language, s.text])).toEqual([['nginx', 'listen 443;'], ['', 'ls  -la']])
    expect(hasSnippets(notes)).toBe(true)
    expect(hasSnippets([{ path: 'a.md', text: 'text' }, { path: 'b.md', text: '```mermaid\nx\n```' }])).toBe(false)
  })
  it('wants all words, wherever they are, and prefers the code itself', () => {
    expect(findSnippets(notes, 'DOCKER compose', times).found.map(s => s.text)).toEqual(['docker compose up -d\n# not a heading'])
    expect(findSnippets(notes, 'docker', times).found.map(s => s.inline)).toEqual([false, true])
    expect(findSnippets(notes, 'logs up', times).found).toHaveLength(1)
    expect(findSnippets(notes, 'nginx', times).found.map(s => s.text)).toEqual(['listen 443;', 'ls  -la'])
    expect(findSnippets(notes, 'nothing', times).found).toEqual([])
  })
  it('tries similar words if there is nothing', () => {
    expect(findSnippets(notes, 'dokcer kubectl', times)).toEqual({ loose: false, found: [] })
    expect(findSnippets(notes, 'dokcer logs', times)).toMatchObject({ loose: true, found: [{ text: 'docker logs -f {{name}}' }, { text: 'docker compose up -d\n# not a heading' }] })
    expect(findSnippets(notes, 'docker-compose', times)).toMatchObject({ loose: true, found: [{ inline: false }] })
    expect(findSnippets(notes, 'docker compose', times).loose).toBe(false)
  })
  it('shows the newest notes first when nothing is searched for', () => {
    expect(findSnippets(notes, ' ', times).found.map(s => s.path)).toEqual(['Nginx.md', 'Nginx.md', 'Work/Docker.md', 'Work/Docker.md'])
    expect(findSnippets(notes, '', new Map([['Work/Docker.md', 3]])).found.map(s => [s.path, s.inline])).toEqual([['Work/Docker.md', false], ['Nginx.md', false], ['Nginx.md', false], ['Work/Docker.md', true]])
  })
})
