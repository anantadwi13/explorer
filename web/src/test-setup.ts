import '@testing-library/jest-dom'
import { configure } from '@testing-library/react'

// The suite runs many jsdom files in parallel; under that load the default
// 1 s for findBy*/waitFor is sometimes too short and tests fail on timing
// alone. A missing element still fails, only later.
configure({ asyncUtilTimeout: 4000 })

// jsdom doesn't implement matchMedia; stub it for components that read the
// `(min-width: 800px)` breakpoint at mount.
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList
}
