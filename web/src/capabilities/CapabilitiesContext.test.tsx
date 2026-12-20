import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiResult, Capabilities } from '../api/types'

interface NodeLikeProcess {
  on(ev: string, fn: () => void): void
  off(ev: string, fn: () => void): void
}

const hoisted = vi.hoisted(() => ({ loaded: vi.fn(), fail: { on: false } }))
const capsMock = vi.fn<() => Promise<ApiResult<Capabilities>>>()
vi.mock('../api/client', () => ({ getCapabilities: () => capsMock() }))

beforeEach(() => {
  vi.useFakeTimers()
  hoisted.loaded.mockClear()
  hoisted.fail.on = false
  // A fresh module graph, so the mocked editor module (and the once-per-page
  // flag) start over in every test.
  vi.resetModules()
  vi.doMock('../components/editor/CodeEditor', () => {
    hoisted.loaded()
    if (hoisted.fail.on) throw new Error('chunk failed')
    return { default: () => null }
  })
  vi.stubGlobal('requestIdleCallback', undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function mount(write: boolean) {
  const { CapabilitiesProvider } = await import('./CapabilitiesContext')
  capsMock.mockResolvedValue({ ok: true, data: { write } })
  const r = render(<CapabilitiesProvider>x</CapabilitiesProvider>)
  await act(async () => {})
  return r
}

describe('editor preload', () => {
  it('runs once after the page settles when write is true', async () => {
    const { rerender } = await mount(true)
    const { CapabilitiesProvider } = await import('./CapabilitiesContext')
    expect(hoisted.loaded).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600)
    })
    expect(hoisted.loaded).toHaveBeenCalledTimes(1)
    // a remount (e.g. after login) does not fetch again
    rerender(<CapabilitiesProvider>y</CapabilitiesProvider>)
    await mount(true)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(hoisted.loaded).toHaveBeenCalledTimes(1)
  })

  it('uses requestIdleCallback with a 2 s timeout when available', async () => {
    const ric = vi.fn((cb: () => void) => {
      cb()
      return 1
    })
    vi.stubGlobal('requestIdleCallback', ric)
    await mount(true)
    expect(ric).toHaveBeenCalledWith(expect.any(Function), { timeout: 2000 })
    await vi.waitFor(() => expect(hoisted.loaded).toHaveBeenCalledTimes(1))
  })

  it('never runs when write is false', async () => {
    await mount(false)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000)
    })
    expect(hoisted.loaded).not.toHaveBeenCalled()
  })

  it('never runs when the capabilities request fails', async () => {
    const { CapabilitiesProvider } = await import('./CapabilitiesContext')
    capsMock.mockResolvedValue({ ok: false, status: 401, error: { error: 'unauthorized', message: '' } })
    render(<CapabilitiesProvider>x</CapabilitiesProvider>)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000)
    })
    expect(hoisted.loaded).not.toHaveBeenCalled()
  })

  it('swallows a failed import without an unhandled rejection', async () => {
    hoisted.fail.on = true
    const unhandled = vi.fn()
    const proc = (globalThis as unknown as { process: NodeLikeProcess }).process
    proc.on('unhandledRejection', unhandled)
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await mount(true)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })
    await vi.waitFor(() => expect(hoisted.loaded).toHaveBeenCalled())
    vi.useRealTimers()
    await new Promise((r) => setTimeout(r, 10))
    proc.off('unhandledRejection', unhandled)
    expect(hoisted.loaded).toHaveBeenCalled()
    expect(unhandled).not.toHaveBeenCalled()
    expect(err).not.toHaveBeenCalled()
  })
})
