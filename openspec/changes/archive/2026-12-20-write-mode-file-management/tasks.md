## 1. Server: shared rules

- [x] 1.1 Open an `os.Root` at the served root when write mode is on (in `server.New` with `WithWrite`), keep it on the server, close it on shutdown; fail startup clearly if it cannot be opened
- [x] 1.2 Rename `saveMu` to `writeMu` and use it for every change, saves included
- [x] 1.3 Path helpers: normalise (trim `/`), syntax check (`outside_root`), root-as-entry (`forbidden_path`), `.git` segment check reusing `hasGitSegment`, name rules (`invalid_name`), parent resolution with `resolver.Resolve` plus the `.git` rule on its real path
- [x] 1.4 Add `exists` (409) and `invalid_name` (400) to `errors.go` and to the `ApiError` union in `web/src/api/types.ts`; map `fs.ErrExist` from `os.Root` calls to `exists`, `fs.ErrNotExist` to `not_found`, permission errors to `permission_denied`, and "path escapes" errors from `os.Root` to `outside_root`
- [x] 1.5 JSON body reader capped at 4 KB, unknown or missing fields → `bad_request`

## 2. Server: endpoints

- [x] 2.1 `POST /api/create` with `type` `file` (`O_EXCL`) or `folder` (`Mkdir`); any other `type` → `bad_request`; 201 `{path}`
- [x] 2.2 `POST /api/rename` (Lstat target, `exists` unless `os.SameFile`, same-name no-op, 200 `{path}`)
- [x] 2.3 `POST /api/delete` (confirm match → else `bad_request`; `Remove` for files and links, `RemoveAll` for folders; 204)
- [x] 2.4 `GET /api/count` (`fs.WalkDir` over `root.FS()`, no symlink following, stop after 1,000, skip unreadable folders, `not_regular` for files)
- [x] 2.5 Register the routes in `routes.go`; answer `read_only` for all of them in `ServeHTTP` before the `Origin` check when write mode is off; 405 `bad_request` on wrong methods
- [x] 2.6 Go tests: every scenario in the `write-mode` delta spec, plus symlink to a folder inside the root as parent (allowed), dangling symlink as target (`exists`), concurrent same-name creates, delete of a symlink to a folder, the check order from design decision 8, and that nothing outside a temp root is ever touched

## 3. SPA: plumbing

- [x] 3.1 API client functions for the five endpoints in `web/src/api/`, going through `rawFetch` so `unauthorized` keeps working
- [x] 3.2 Move `Dialog` out of `EditSession.tsx` into a shared component (keep its behaviour and the editor's tests passing)
- [x] 3.3 A refresh mechanism so the folder listing and the sidebar tree re-fetch after a change, keeping expanded tree folders expanded
- [x] 3.4 `PlusIcon` and `MoreIcon` in `icons.tsx`

## 4. SPA: UI

- [x] 4.1 **+** button before `SettingsMenu` in `Toolbar.tsx` and in the mobile top bar in `Layout.tsx`, write mode only, not on git views or the login screen
- [x] 4.2 Add modal: "Add to <folder>/", **New file** / **New folder**, name step, errors, navigation after success
- [x] 4.3 Folder listing rows: sibling **⋯** button and menu (Rename, Delete); keep row layout, keyboard navigation and existing tests intact
- [x] 4.4 File viewer header **⋯** after Download, hidden while editing
- [x] 4.5 Rename dialog (pre-fill, select before the last `.`, URL replace when the viewed item or an ancestor is renamed)
- [x] 4.6 Delete dialog (count for folders, typed confirmation, danger button, navigation to the nearest remaining parent)
- [x] 4.7 Styles for desktop and phone in light and dark themes; 44px touch targets; check at 390px width
- [x] 4.8 Unit tests for every scenario in the `web-ui` delta spec

## 5. End-to-end

- [x] 5.1 Playwright tests in write mode against a temporary copy of a fixture folder (like `write.spec.ts`): create file, create folder, rename the viewed file, delete a folder with typed confirmation, the **+** button absent on a read-only server
- [x] 5.2 Make sure no test changes tracked files

## 6. Docs

- [x] 6.1 README write-mode section: new file and folder, rename, delete, what is protected
- [x] 6.2 CLAUDE.md: write-mode paragraph (`os.Root`, the endpoints, `writeMu`), error kinds list
- [x] 6.3 Confirm the demo GIFs need no re-recording (the demo runs read-only); re-record only if something visible changed

## 7. Verification

- [x] 7.1 `make build`, `make test`, `go vet`, web `npm test`, `npm run lint`, `npx tsc -b`, `make e2e`, `openspec validate write-mode-file-management --strict`
- [x] 7.2 User checks it on their phone over the network
