import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { EditorView, minimalSetup } from 'codemirror'
import { Compartment, EditorState, type Extension, type Text } from '@codemirror/state'
import { indentLess, indentMore } from '@codemirror/commands'
import { highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import { HighlightStyle, indentUnit, LanguageDescription, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { tags as t } from '@lezer/highlight'
import { detectIndentUnit } from './editText'
import './CodeEditor.css'

// This module and everything it imports is the "editor chunk": FileViewer
// loads it with React.lazy, so none of it is in the main bundle.

export interface CodeEditorHandle {
  // The document as it is now, and a function that marks that exact version as
  // the saved one (text typed while a save is in flight stays unsaved).
  snapshot(): { text: string; markSaved: () => void }
  focus(): void
}

interface Props {
  // The file's text with every line break as "\n" (the caller restores CRLF
  // and the byte-order mark when saving).
  initialText: string
  filename: string
  wrap: boolean
  onDirtyChange: (dirty: boolean) => void
  onSave: () => void
}

// Colours come from the same custom properties as the read-only code view
// (index.css and styles/syntax.css), so light and dark follow the theme with
// no second palette.
const theme = EditorView.theme({
  '&': {
    color: 'var(--fg)',
    backgroundColor: 'var(--bg-panel)',
    border: '1px solid var(--line)',
    borderRadius: 'var(--radius-lg)',
    overflow: 'hidden',
  },
  '&.cm-focused': { outline: '2px solid var(--accent)', outlineOffset: '-1px' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', fontSize: '13px', lineHeight: '20px', overflow: 'auto' },
  '.cm-content': { caretColor: 'var(--fg)', padding: '24px 0' },
  '.cm-line': { padding: '0 12px' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--fg)' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-soft)',
    color: 'var(--fg-faint)',
    border: 'none',
    borderRight: '1px solid var(--line-soft)',
    boxShadow: '-3px 0 0 var(--bg-soft)',
  },
  // Translucent, so the selection layer underneath still shows through.
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--fg) 4%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--hover)', color: 'var(--fg)' },
  '.cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--accent) 18%, transparent)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 28%, transparent)',
  },
  '.cm-content ::selection': { backgroundColor: 'color-mix(in srgb, var(--accent) 28%, transparent)' },
})

const highlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.modifier], color: 'var(--code-keyword)' },
    { tag: [t.string, t.regexp, t.special(t.string), t.monospace], color: 'var(--code-string)' },
    { tag: [t.comment, t.lineComment, t.blockComment, t.quote], color: 'var(--code-comment)', fontStyle: 'italic' },
    { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--code-number)' },
    { tag: [t.typeName, t.className, t.namespace, t.function(t.variableName), t.function(t.propertyName)], color: 'var(--code-builtin)' },
    { tag: [t.propertyName, t.attributeName], color: 'var(--code-attr)' },
    { tag: [t.tagName, t.angleBracket], color: 'var(--code-tag)' },
    { tag: [t.meta, t.processingInstruction, t.annotation, t.documentMeta], color: 'var(--code-meta)' },
    { tag: [t.variableName, t.name], color: 'var(--code-variable)' },
    { tag: t.heading, color: 'var(--code-keyword)', fontWeight: 'bold' },
    { tag: t.strong, fontWeight: 'bold' },
    { tag: t.emphasis, fontStyle: 'italic' },
    { tag: [t.link, t.url], color: 'var(--code-builtin)', textDecoration: 'underline' },
  ]),
)

const CodeEditor = forwardRef<CodeEditorHandle, Props>(function CodeEditor(
  { initialText, filename, wrap, onDirtyChange, onSave },
  ref,
) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const baseline = useRef<Text | null>(null)
  const wrapCompartment = useRef(new Compartment())
  const languageCompartment = useRef(new Compartment())
  // The editor is built once; callbacks and the initial values are read
  // through refs so it is never rebuilt (that would lose the undo history).
  const callbacks = useRef({ onDirtyChange, onSave })
  const initial = useRef({ initialText, wrap, filename })
  useEffect(() => {
    callbacks.current = { onDirtyChange, onSave }
  })

  useEffect(() => {
    const extensions: Extension[] = [
      minimalSetup,
      lineNumbers(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      // Only "\n" separates lines, so a stray "\r" stays a character.
      EditorState.lineSeparator.of('\n'),
      theme,
      highlight,
      wrapCompartment.current.of(initial.current.wrap ? EditorView.lineWrapping : []),
      languageCompartment.current.of([]),
      indentUnit.of(detectIndentUnit(initial.current.initialText, initial.current.filename)),
      // Tab indents. Escape then Tab still leaves the editor: CodeMirror skips
      // key bindings for Tab for a moment after Escape.
      keymap.of([
        {
          key: 'Tab',
          run: (v) => {
            if (v.state.selection.ranges.some((r) => !r.empty)) return indentMore(v)
            v.dispatch(v.state.replaceSelection(v.state.facet(indentUnit)), { scrollIntoView: true, userEvent: 'input' })
            return true
          },
          shift: indentLess,
        },
        {
          key: 'Mod-s',
          preventDefault: true,
          run: () => {
            callbacks.current.onSave()
            return true
          },
        },
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && baseline.current) {
          callbacks.current.onDirtyChange(!update.state.doc.eq(baseline.current))
        }
      }),
    ]
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({ doc: initial.current.initialText, extensions }),
    })
    baseline.current = v.state.doc
    view.current = v
    v.focus()
    return () => {
      v.destroy()
      view.current = null
    }
  }, [])

  useEffect(() => {
    view.current?.dispatch({
      effects: wrapCompartment.current.reconfigure(wrap ? EditorView.lineWrapping : []),
    })
  }, [wrap])

  useEffect(() => {
    const desc = LanguageDescription.matchFilename(languages, filename)
    if (!desc) return
    let cancelled = false
    desc.load().then(
      (support) => {
        if (!cancelled) view.current?.dispatch({ effects: languageCompartment.current.reconfigure(support) })
      },
      () => {
        // A language that fails to load leaves the file as plain text.
      },
    )
    return () => {
      cancelled = true
    }
  }, [filename])

  useImperativeHandle(ref, () => ({
    snapshot() {
      const v = view.current!
      const doc = v.state.doc
      return {
        text: doc.toString(),
        markSaved: () => {
          baseline.current = doc
          callbacks.current.onDirtyChange(!v.state.doc.eq(doc))
        },
      }
    },
    focus() {
      view.current?.focus()
    },
  }))

  return <div className="code-editor" ref={host} data-testid="code-editor" />
})

export default CodeEditor
