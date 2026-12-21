import { act, render, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { EditorView } from 'codemirror'
import CodeEditor, { type CodeEditorHandle } from './CodeEditor'

// jsdom has no layout; CodeMirror measures with these.
beforeAll(() => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) }
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => rect as DOMRect
})

function setup(props: Partial<React.ComponentProps<typeof CodeEditor>> = {}) {
  const ref = createRef<CodeEditorHandle>()
  const onDirtyChange = vi.fn()
  const onSave = vi.fn()
  const utils = render(
    <CodeEditor
      ref={ref}
      initialText={'one\ntwo\n'}
      filename="notes.txt"
      wrap
      onDirtyChange={onDirtyChange}
      onSave={onSave}
      {...props}
    />,
  )
  return { ref, onDirtyChange, onSave, ...utils }
}

describe('CodeEditor (CodeMirror)', () => {
  it('shows the text with line numbers and returns it unchanged', () => {
    const { ref, container } = setup()
    expect(container.querySelector('.cm-content')?.textContent).toContain('one')
    expect(container.querySelector('.cm-lineNumbers')).not.toBeNull()
    expect(ref.current!.snapshot().text).toBe('one\ntwo\n')
  })

  it('wraps lines only when the setting is on', () => {
    const on = setup({ wrap: true })
    expect(on.container.querySelector('.cm-lineWrapping')).not.toBeNull()
    on.unmount()
    const off = setup({ wrap: false })
    expect(off.container.querySelector('.cm-lineWrapping')).toBeNull()
  })

  it('follows a change of the wrap setting without losing the text', () => {
    const { container, rerender, ref, onDirtyChange, onSave } = setup({ wrap: true })
    rerender(
      <CodeEditor ref={ref} initialText="ignored" filename="notes.txt" wrap={false} onDirtyChange={onDirtyChange} onSave={onSave} />,
    )
    expect(container.querySelector('.cm-lineWrapping')).toBeNull()
    expect(ref.current!.snapshot().text).toBe('one\ntwo\n')
  })

  it('reports dirty state against the last saved version', () => {
    const { ref, container, onDirtyChange } = setup()
    const view = EditorView.findFromDOM(container.querySelector('.cm-editor') as HTMLElement)!
    act(() => {
      view.dispatch({ changes: { from: 0, insert: 'X' } })
    })
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)
    const snap = ref.current!.snapshot()
    expect(snap.text).toBe('Xone\ntwo\n')
    // text typed after the snapshot stays unsaved
    act(() => {
      view.dispatch({ changes: { from: 0, insert: 'Y' } })
    })
    act(() => snap.markSaved())
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)
    // reverting to the saved text is clean again
    act(() => {
      view.dispatch({ changes: { from: 0, to: 1, insert: '' } })
    })
    expect(onDirtyChange).toHaveBeenLastCalledWith(false)
  })

  it('keeps a stray carriage return as a character', () => {
    const { ref } = setup({ initialText: 'a\rb\n' })
    expect(ref.current!.snapshot().text).toBe('a\rb\n')
  })

  it('loads the language for the file name on demand', async () => {
    const { container } = setup({ initialText: 'const x = 1\n', filename: 'app.ts' })
    await waitFor(() => expect(container.querySelector('.cm-content')?.innerHTML).toMatch(/<span class="[^"]+">const<\/span>/), {
      timeout: 20000,
    })
  }, 25000)

  it('edits unknown types as plain text', () => {
    const { container } = setup({ filename: 'something.unknownext' })
    expect(container.querySelector('.cm-content')?.textContent).toContain('one')
  })
})

describe('CodeEditor Tab handling', () => {
  function viewOf(container: HTMLElement) {
    return EditorView.findFromDOM(container.querySelector('.cm-editor') as HTMLElement)!
  }
  function key(view: EditorView, k: string, extra: KeyboardEventInit = {}) {
    const codes: Record<string, number> = { Tab: 9, Escape: 27 }
    const ev = new KeyboardEvent('keydown', { key: k, keyCode: codes[k], bubbles: true, cancelable: true, ...extra })
    view.contentDOM.dispatchEvent(ev)
    return ev
  }

  it('inserts a tab in a tab-indented file and keeps focus', () => {
    const { container } = setup({ initialText: 'a {\n\tb\n}\n', filename: 'x.txt' })
    const view = viewOf(container)
    view.dispatch({ selection: { anchor: 0 } })
    const ev = key(view, 'Tab')
    expect(ev.defaultPrevented).toBe(true)
    expect(view.state.doc.toString()).toBe('\ta {\n\tb\n}\n')
    expect(document.activeElement).toBe(view.contentDOM)
  })

  it('inserts four spaces in a 4-space file', () => {
    const { container } = setup({ initialText: 'a:\n    b\n        c\n', filename: 'x.py' })
    const view = viewOf(container)
    view.dispatch({ selection: { anchor: 0 } })
    key(view, 'Tab')
    expect(view.state.doc.toString().startsWith('    a:')).toBe(true)
  })

  it('indents every selected line with Tab and outdents with Shift+Tab', () => {
    const { container } = setup({ initialText: 'a\nb\nc\n', filename: 'notes.md' })
    const view = viewOf(container)
    view.dispatch({ selection: { anchor: 0, head: 3 } })
    key(view, 'Tab')
    expect(view.state.doc.toString()).toBe('  a\n  b\nc\n')
    key(view, 'Tab', { shiftKey: true })
    expect(view.state.doc.toString()).toBe('a\nb\nc\n')
  })

  it('lets Tab leave the editor right after Escape', () => {
    const { container } = setup({ initialText: 'a\n', filename: 'notes.md' })
    const view = viewOf(container)
    key(view, 'Escape')
    const ev = key(view, 'Tab')
    expect(ev.defaultPrevented).toBe(false)
    expect(view.state.doc.toString()).toBe('a\n')
  })
})
