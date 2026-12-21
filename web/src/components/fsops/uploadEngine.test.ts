import { describe, expect, it } from 'vitest'
import type { ApiResult } from '../../api/types'
import { RETRY_DELAYS_MS, sendChunks, type EngineApi } from './uploadEngine'

type R<T> = ApiResult<T>
const net = (): R<never> => ({ ok: false, status: 0, error: { error: 'internal_error', message: 'Failed to fetch' } })
const fail = (status: number, error: string): R<never> =>
  ({ ok: false, status, error: { error, message: error } }) as R<never>

// A server in a variable: `received` is what it holds. `script` can override an answer.
function makeServer(size: number, script: Array<(() => R<{ received: number }>) | null> = []) {
  const state = { received: 0, chunkCalls: [] as number[], statusCalls: 0, sleeps: [] as number[] }
  const api: EngineApi = {
    async chunk(_id, offset, body) {
      state.chunkCalls.push(offset)
      const step = script.shift()
      if (step) return step()
      if (offset > state.received) return fail(409, 'conflict')
      state.received = Math.max(state.received, offset + body.size)
      return { ok: true, data: { received: state.received } }
    },
    async status() {
      state.statusCalls++
      return { ok: true, data: { path: 'a.bin', size, received: state.received } }
    },
  }
  return { state, api }
}

const file = (size: number) => ({ size, slice: (a: number, b: number) => new Blob([new Uint8Array(b - a)]) })
const run = (o: Partial<Parameters<typeof sendChunks>[0]> & { size: number; api: EngineApi }, sleeps: number[] = []) =>
  sendChunks({
    id: 'x',
    file: file(o.size),
    received: 0,
    signal: new AbortController().signal,
    onProgress: () => {},
    sleep: async (ms) => {
      sleeps.push(ms)
    },
    chunkSize: 4,
    ...o,
  })

describe('sendChunks', () => {
  it('sends the file in order, in slices', async () => {
    const { state, api } = makeServer(10)
    const progress: number[] = []
    const out = await run({ size: 10, api, onProgress: (r) => progress.push(r) })
    expect(out).toEqual({ kind: 'sent' })
    expect(state.chunkCalls).toEqual([0, 4, 8])
    expect(progress).toEqual([4, 8, 10])
  })

  it('sends nothing for an empty file or one that is already complete', async () => {
    const a = makeServer(0)
    expect(await run({ size: 0, api: a.api })).toEqual({ kind: 'sent' })
    expect(a.state.chunkCalls).toEqual([])
    const b = makeServer(10)
    expect(await run({ size: 10, api: b.api, received: 10 })).toEqual({ kind: 'sent' })
    expect(b.state.chunkCalls).toEqual([])
  })

  it('starts at the given offset', async () => {
    const { state, api } = makeServer(10)
    state.received = 4
    await run({ size: 10, api, received: 4 })
    expect(state.chunkCalls).toEqual([4, 8])
  })

  it('asks the server where it is and retries from there after a network error', async () => {
    const { state, api } = makeServer(10, [null, () => net()])
    const sleeps: number[] = []
    const out = await run({ size: 10, api }, sleeps)
    expect(out).toEqual({ kind: 'sent' })
    expect(sleeps).toEqual([1000])
    expect(state.statusCalls).toBe(1)
    expect(state.chunkCalls).toEqual([0, 4, 4, 8]) // the second chunk was sent again
  })

  it('continues from what the server says arrived, not from what was sent', async () => {
    // the 2nd chunk failed on the wire, but 2 of its bytes arrived
    const { state, api } = makeServer(10, [null, () => { state.received = 6; return net() }])
    await run({ size: 10, api })
    expect(state.chunkCalls).toEqual([0, 4, 6])
  })

  it('treats a 5xx like a network error', async () => {
    const { state, api } = makeServer(8, [() => fail(503, 'internal_error')])
    expect(await run({ size: 8, api })).toEqual({ kind: 'sent' })
    expect(state.chunkCalls).toEqual([0, 0, 4])
  })

  it('waits 1, 2 and 4 seconds and then pauses', async () => {
    const { state, api } = makeServer(8, [() => net(), () => net(), () => net(), () => net()])
    const sleeps: number[] = []
    const out = await run({ size: 8, api }, sleeps)
    expect(out).toEqual({ kind: 'paused' })
    expect(sleeps).toEqual(RETRY_DELAYS_MS)
    expect(sleeps).toEqual([1000, 2000, 4000])
    expect(state.chunkCalls).toHaveLength(4)
    expect(state.statusCalls).toBe(3)
  })

  it('counts a failing status request as a failed retry', async () => {
    const { state, api } = makeServer(8, [() => net()])
    let n = 0
    const status = api.status
    api.status = async (id) => (n++ < 2 ? net() : status(id))
    const sleeps: number[] = []
    expect(await run({ size: 8, api }, sleeps)).toEqual({ kind: 'sent' })
    expect(sleeps).toEqual([1000, 2000, 4000])
    expect(state.chunkCalls).toEqual([0, 0, 4])
  })

  it('starts counting again after a chunk goes through', async () => {
    const script = [null, () => net(), () => net(), null, () => net(), () => net()]
    const { api } = makeServer(16, script)
    const sleeps: number[] = []
    expect(await run({ size: 16, api }, sleeps)).toEqual({ kind: 'sent' })
    expect(sleeps).toEqual([1000, 2000, 1000, 2000])
  })

  it('asks and continues on a conflict instead of failing', async () => {
    const { state, api } = makeServer(8, [() => fail(409, 'conflict')])
    expect(await run({ size: 8, api }, [])).toEqual({ kind: 'sent' })
    expect(state.statusCalls).toBe(1)
    expect(state.chunkCalls).toEqual([0, 0, 4])
  })

  it('gives up on a conflict that never clears', async () => {
    const { api } = makeServer(8, Array(10).fill(() => fail(409, 'conflict')))
    const out = await run({ size: 8, api })
    expect(out.kind).toBe('failed')
  })

  it('fails on other 4xx answers and reports a vanished upload', async () => {
    const a = makeServer(8, [() => fail(400, 'bad_request')])
    expect((await run({ size: 8, api: a.api })).kind).toBe('failed')
    const b = makeServer(8, [() => fail(404, 'not_found')])
    expect(await run({ size: 8, api: b.api })).toEqual({ kind: 'gone' })
    const c = makeServer(8, [() => fail(401, 'unauthorized')])
    expect((await run({ size: 8, api: c.api })).kind).toBe('failed')
  })

  it('stops when aborted', async () => {
    const { state, api } = makeServer(100)
    const ac = new AbortController()
    const out = await run({ size: 100, api, signal: ac.signal, onProgress: () => ac.abort() })
    expect(out).toEqual({ kind: 'aborted' })
    expect(state.chunkCalls).toEqual([0])
  })
})
