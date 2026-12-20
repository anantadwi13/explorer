import { useCallback } from 'react'
import { useLocalStorageSetting } from './useLocalStorageSetting'

export type SidebarChoice = 'shown' | 'hidden'

const isSidebarChoice = (v: string): v is SidebarChoice => v === 'shown' || v === 'hidden'

// The user's desktop-only choice. The mobile drawer does not read it.
export function useSidebarHidden(): [boolean, (hidden: boolean) => void] {
  const [choice, setChoice] = useLocalStorageSetting<SidebarChoice>(
    'explorer.sidebar',
    'shown',
    isSidebarChoice,
  )
  const setHidden = useCallback(
    (hidden: boolean) => setChoice(hidden ? 'hidden' : 'shown'),
    [setChoice],
  )
  return [choice === 'hidden', setHidden]
}
