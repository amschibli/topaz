// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { api } from '../src/api.ts'
import { ConnectVault } from '../src/Forms.tsx'

afterEach(() => vi.restoreAllMocks())
it('starts without another server, or connects one', async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const connect = vi.spyOn(api, 'connectVault').mockResolvedValue({ ok: true } as never)
  const box = document.body.appendChild(document.createElement('div'))
  const root = createRoot(box)
  const done = vi.fn()
  await act(async () => root.render(<ConnectVault onDone={done} />))
  const submit = () => act(async () => { box.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(box.querySelector('input[type=password]')).toBeNull()
  await submit()
  expect(connect).toHaveBeenLastCalledWith({ kind: 'local' })
  expect(done).toHaveBeenCalledOnce()
  await act(async () => { box.querySelectorAll<HTMLInputElement>('input[type=radio]')[1]!.click() })
  for (const [name, value] of [['url', 'https://cloud.example.com'], ['username', 'sam'], ['password', 'made-up']]) box.querySelector<HTMLInputElement>(`input[name=${name}]`)!.value = value!
  await submit()
  expect(connect).toHaveBeenLastCalledWith({ kind: 'nextcloud', url: 'https://cloud.example.com', username: 'sam', password: 'made-up', folder: '' })
  await act(async () => root.unmount())
})
