import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import * as api from '../api/client'
import type { Capabilities } from '../api/types'
import { preloadCodeEditor } from '../components/editor/loadCodeEditor'

// What the server allows, fetched once from /api/capabilities. Until the
// answer arrives (and when it fails) the app is read-only: no Edit button.
const CapabilitiesCtx = createContext<Capabilities>({ write: false })

export function CapabilitiesProvider({ children }: { children: ReactNode }) {
  const [caps, setCaps] = useState<Capabilities>({ write: false })

  useEffect(() => {
    let cancelled = false
    api.getCapabilities().then((res) => {
      if (!cancelled && res.ok) setCaps({ write: res.data.write === true })
    })
    return () => {
      cancelled = true
    }
  }, [])

  // In write mode, warm the editor chunk in the background. Read-only
  // sessions never load it, and /login is outside this provider.
  useEffect(() => {
    if (caps.write) preloadCodeEditor()
  }, [caps.write])

  const value = useMemo(() => caps, [caps])
  return <CapabilitiesCtx.Provider value={value}>{children}</CapabilitiesCtx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components -- only affects hot reload in development
export function useCapabilities(): Capabilities {
  return useContext(CapabilitiesCtx)
}
