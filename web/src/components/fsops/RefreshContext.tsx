import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

// A counter that goes up after every create, rename or delete. The folder
// listing and the sidebar tree depend on it and fetch again when it changes.
// Without a provider (tests, other trees) it stays 0 and bump does nothing.
interface Refresh {
  version: number
  bump: () => void
}

const RefreshCtx = createContext<Refresh>({ version: 0, bump: () => {} })

export function FsRefreshProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0)
  const bump = useCallback(() => setVersion((v) => v + 1), [])
  const value = useMemo(() => ({ version, bump }), [version, bump])
  return <RefreshCtx.Provider value={value}>{children}</RefreshCtx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components -- only affects hot reload in development
export function useFsRefresh(): Refresh {
  return useContext(RefreshCtx)
}
