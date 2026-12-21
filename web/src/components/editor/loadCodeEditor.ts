// The one dynamic import of the editor chunk. React.lazy in EditSession and
// the background preload both call it, so there is a single chunk and the
// preload warms exactly the module the lazy component will use.
// Deliberately not memoised: a failed load must be able to run again.
export const loadCodeEditor = () => import('./CodeEditor')

let scheduled = false

// preloadCodeEditor fetches the editor chunk once the page has settled, so the
// first press of Edit is usually instant. It runs at most once per page load
// and never reports a failure: the normal lazy load still works afterwards.
// Only the editor chunk is fetched, not the language grammars.
export function preloadCodeEditor(): void {
  if (scheduled) return
  scheduled = true
  const run = () => {
    loadCodeEditor().catch(() => {
      // A failed preload shows nothing; Edit will load the chunk itself.
    })
  }
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: 2000 })
  } else {
    window.setTimeout(run, 1500)
  }
}

// For tests: forget that a preload was scheduled.
export function resetPreloadForTests(): void {
  scheduled = false
}
