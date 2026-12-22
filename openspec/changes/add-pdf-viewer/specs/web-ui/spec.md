## ADDED Requirements

### Requirement: PDF preview

For a file of kind `pdf` the file viewer SHALL show a tablist with a single `Preview` tab (no Code or Blame tab, whatever `?view=` says) and render the document's pages inside the page, scrolled continuously, fitted to the available width by default. The PDF renderer SHALL be loaded only when a PDF is opened. The viewer SHALL show the current page number and the page count, SHALL NOT show the wrap toggle or an Edit action, and SHALL NOT offer text selection, links, forms or run scripts contained in the document. All files the renderer needs SHALL come from the explorer server, never a third-party host.

#### Scenario: Open a PDF

- **WHEN** the SPA navigates to `/view/spec.pdf`
- **THEN** the Preview tab shows page 1 fitted to the width, with `1 / <pages>`

#### Scenario: Long document

- **WHEN** the user scrolls through a PDF with hundreds of pages
- **THEN** only pages near the viewport are drawn, and pages scrolled away are released

#### Scenario: Pinned to a commit

- **WHEN** the URL carries `?ref=<sha>`
- **THEN** the pages shown are those of the file at that commit

#### Scenario: Large PDF

- **WHEN** the PDF is larger than 5 MiB
- **THEN** it is previewed, and a working-tree file is requested in byte ranges

### Requirement: PDF zoom

The PDF preview SHALL provide zoom-out, zoom-in and fit-width buttons with touch targets of at least 44px at every viewport width, and SHALL support two-finger pinch-zoom on touch screens. Zoom SHALL be limited to between 0.5 and 4 times fit-width. Zooming SHALL affect only the document, not the rest of the page, and pages SHALL be redrawn sharp at the new scale, subject to a canvas size limit.

#### Scenario: Buttons

- **WHEN** the user activates zoom-in on desktop
- **THEN** the pages grow and are redrawn, and a zoomed page can be scrolled horizontally

#### Scenario: Pinch

- **WHEN** the user spreads two fingers over a page on a phone
- **THEN** the document zooms around the point between the fingers while the header stays the same size

#### Scenario: One-finger scrolling

- **WHEN** the user drags with one finger
- **THEN** the view scrolls as normal

### Requirement: PDF preview failures

When a PDF cannot be shown, the viewer SHALL show a message saying why, with a Download button.

#### Scenario: Password-protected or damaged

- **WHEN** the document needs a password or cannot be parsed
- **THEN** the message says so and Download is offered; no password is asked for

#### Scenario: File changes while open

- **WHEN** a later range response has a different `ETag`
- **THEN** the viewer stops reading and offers to reload

#### Scenario: Session expires while open

- **WHEN** a range request answers `unauthorized`
- **THEN** the SPA goes to the login screen as for any other request

## MODIFIED Requirements

### Requirement: Non-previewable file fallback

When the file viewer's file is not in a previewable category (e.g. archives, executables, video, audio, Office documents, or any binary mime), the SPA SHALL render a "Not previewable" placeholder containing the filename, size, and a Download button. The Download button SHALL be `<a href="/raw/<path>" download="<filename>">` so the browser saves the bytes from `/raw/`.

#### Scenario: ZIP archive

- **WHEN** the SPA navigates to `/view/release.zip`
- **THEN** the viewer shows a "Not previewable" placeholder with the file name and size
- **AND** the placeholder includes a Download button linking to `/raw/release.zip` with a `download="release.zip"` attribute

#### Scenario: PDF is previewed instead

- **WHEN** the SPA navigates to `/view/spec.pdf`
- **THEN** the viewer shows the PDF preview, not the "Not previewable" placeholder
