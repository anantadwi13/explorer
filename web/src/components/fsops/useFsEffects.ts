import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useFsRefresh } from './RefreshContext'
import { isSameOrInside, parentFolder, viewedEntry, viewUrl } from './paths'

// What the app does after a change: refresh the listing and the tree, and
// move the URL when the change touched what is on screen.
export function useFsEffects() {
  const navigate = useNavigate()
  const location = useLocation()
  const { bump } = useFsRefresh()

  const afterCreate = useCallback(
    (path: string, type: 'file' | 'folder') => {
      bump()
      navigate(viewUrl(path, type === 'folder'))
    },
    [bump, navigate],
  )

  const afterRename = useCallback(
    (oldPath: string, newPath: string) => {
      bump()
      const cur = viewedEntry(location.pathname)
      if (!cur || !isSameOrInside(cur.path, oldPath)) return
      const moved = newPath + cur.path.slice(oldPath.length)
      const url = viewUrl(moved, cur.trailingSlash)
      navigate({ pathname: url, search: location.search, hash: location.hash }, { replace: true })
    },
    [bump, navigate, location],
  )

  const afterDelete = useCallback(
    (path: string) => {
      bump()
      const cur = viewedEntry(location.pathname)
      if (!cur || !isSameOrInside(cur.path, path)) return
      navigate(viewUrl(parentFolder(path), true), { replace: true })
    },
    [bump, navigate, location],
  )

  return { afterCreate, afterRename, afterDelete }
}
