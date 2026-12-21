# Write mode (`--write`)

- [Editing](#editing)
- [New files and folders, rename, delete](#new-files-and-folders-rename-delete)
- [Uploading](#uploading)

Write mode always needs a login, and anyone who logs in can change any file in the served folder outside `.git/` and `.explorer/`. Read the [security model](security.md) before turning it on.

## Editing

`--write` turns on write mode: the file viewer gets an **Edit** button for text and markdown files (UTF-8, up to 5 MB, not when viewing a commit). It opens an editor with syntax highlighting, a **Save** button and `Ctrl/Cmd+S`; the editor code is only downloaded when you press **Edit**.

With `EXPLORER_PASSWORD` unset or empty, a password is generated on each start and printed in the terminal (a new one each time, which logs browsers out; set `EXPLORER_PASSWORD` to keep one):

```
explorer (playground build — password login, no audit; do not expose publicly)
explorer serving /home/alice/docs
  → http://127.0.0.1:8080
  🔒 password: k7qm-2xvd-9prt (generated; set EXPLORER_PASSWORD to keep one)
  ✎ write mode: files can be changed after login
  ⚠ the password is sent over plain HTTP — fine on a trusted network, not on public Wi-Fi.
```

What saving does and does not do:

- The file is replaced atomically (temporary file in the same folder, then rename) and keeps its permission bits. A symlink inside the root keeps pointing at its updated target.
- If the file changed on disk after you pressed **Edit**, saving shows "This file changed on disk since you opened it." with **Overwrite** and **Cancel** instead of replacing it silently.
- A leading byte-order mark is kept. Line endings are kept as one kind: a file with at least as many CRLF as bare LF is saved with CRLF everywhere, otherwise with LF everywhere, so a file with mixed line endings comes out uniform.
- The rename gives the file a new inode: hard links to it stop sharing its content, and the file becomes owned by the user running `explorer`.
- Nothing inside a `.git` folder can be written. Names that other file systems treat as `.git` (such as `.git.` or `GIT~1` on Windows) are refused too.
- Leaving the editor with unsaved changes asks "Discard changes?"; closing or reloading the tab triggers the browser's own warning.

## New files and folders, rename, delete

In write mode a **+** button next to the settings icon opens "Add to <folder>/" with **New file** (an empty file), **New folder** and **Upload file**. Every folder row, and the file header after **Download**, has a **⋯** menu with **Rename** and **Delete**; it is always visible, so it works on a phone.

- **Delete is permanent** (no trash). The dialog shows the item's path and, for a folder, how many files it holds (up to "1,000+"), and **Delete** stays disabled until you type the path exactly. The server checks the same confirmation, so a script cannot delete by accident either.
- **Rename** keeps the item in its folder; moving between folders is not supported. A name that already exists is refused (`exists`), as are names with `/` or `\`, `.`, `..`, longer than 255 bytes, and `.git`.
- **What is protected:** the served folder itself cannot be renamed or deleted, and nothing at or inside `.git` can be created, renamed or deleted. Renaming or deleting a symlink acts on the link, never on what it points to.
- **Containment:** all changes go through Go's `os.Root`, so no path, symlink or race can reach outside the served folder. One change runs at a time.
- The HTTP surface is `POST /api/create`, `POST /api/rename`, `POST /api/delete` and `GET /api/count`. Without `--write` they answer `403 read_only`.

## Uploading

**Upload file** in the **+** dialog sends one file of up to 100 MB into the folder you are viewing. It goes in 4 MiB chunks, so a dropped connection costs at most one chunk:

- A progress bar shows the bytes sent. After a network error the page asks the server how much arrived and retries (after 1, 2 and 4 seconds); if that fails it shows "Upload paused — connection lost" with **Resume** and **Cancel**.
- **Resuming after a reload or a server restart:** open **Upload file** in the same folder and pick the same file again. It continues from the bytes already received (the page remembers the upload in `localStorage`, keyed by target path, size and the file's last-modified time).
- If the name is taken, you are asked "Replace it?" before anything is sent. The server checks again when the upload finishes, because the name can be taken meanwhile. Only a regular file is ever replaced (never a folder or a symlink), and it keeps its permission bits. The file is moved into place with one rename, so a reader sees the old file or the complete new one.
- Escape and clicking outside do not close the dialog while it sends, and leaving the page shows the browser's warning. **Cancel** stops the upload and throws the received bytes away.
- At most **10 unfinished uploads** can exist at once. When you start an 11th, the dialog turns into a list of the unfinished ones (name, folder, progress, last activity) so you can **Discard** one; to finish one instead, upload that file again into its folder.
- **The `.explorer/` folder:** unfinished uploads live in `<served folder>/.explorer/uploads/`, created by the first upload (mode 0700, files 0600). `.explorer/.gitignore` contains `*`, so git ignores the folder without touching your own `.gitignore`. An upload with no new bytes for 24 hours is deleted (checked when the server starts with `--write` and then hourly). The folder is kept when it is empty.
- **`.explorer` is a reserved name** at the served folder's root, with or without `--write`: it is left out of the listing, and viewing, saving, creating, renaming, deleting and uploading to it answer `403 forbidden_path`. If you keep a folder of your own with that name at the root, it will be hidden. A `.explorer` deeper down (for example `docs/.explorer`) is an ordinary folder.
- The HTTP surface is `POST /api/upload`, `PUT|GET /api/upload/<id>`, `POST /api/upload/<id>/finish`, `POST /api/upload/<id>/cancel` and `GET /api/upload`; see [`openspec/specs/write-mode/spec.md`](../openspec/specs/write-mode/spec.md).
