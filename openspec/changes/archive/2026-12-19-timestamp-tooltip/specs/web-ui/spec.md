## ADDED Requirements

### Requirement: Timestamp tooltip

Every date or relative time the SPA displays SHALL offer a tooltip containing the full timestamp. This covers the commits list, commit detail header, blame chunk metadata, per-file last-commit strip, folder listing modified column, and file viewer header. The visible label SHALL keep its existing form.

The tooltip text SHALL be RFC 3339 with second precision in the browser's local timezone, as `YYYY-MM-DDTHH:MM:SS±HH:MM`. A zero offset SHALL be written `+00:00`.

Except in folder listing rows, the tooltip SHALL open on mouse hover, on keyboard focus, and on touch tap. It SHALL close when the pointer leaves, focus moves away, the user taps elsewhere or on the label again, presses Escape, or scrolls. It SHALL be fully visible within the viewport and SHALL NOT be clipped by its container. At most one tooltip SHALL be open at a time.

In a folder listing row, the tooltip SHALL open on mouse hover only. A tap or click on the date SHALL open the entry as it does elsewhere on the row, and the date SHALL NOT add a keyboard tab stop.

Where no timestamp exists, the SPA SHALL show its existing placeholder with no tooltip.

#### Scenario: Hover a relative time

- **WHEN** the browser timezone is UTC+07:00 and the user hovers a commit time of `2026-09-19T10:36:20Z`
- **THEN** a tooltip shows `2026-09-19T17:36:20+07:00`

#### Scenario: Tap a time on a touch screen

- **WHEN** the user taps a relative time in the commits list
- **THEN** the tooltip with the full timestamp opens
- **AND** tapping outside it closes it

#### Scenario: Hover the date in a folder row

- **WHEN** the user hovers the modified date of a file row with a mouse
- **THEN** the tooltip shows the full timestamp

#### Scenario: Tap or click the date in a folder row

- **WHEN** the user taps or clicks the modified date of a file row
- **THEN** the SPA navigates to that file and no tooltip stays open

#### Scenario: Time inside a truncating container

- **WHEN** the tooltip opens in the last-commit strip or a wrap-off blame view
- **THEN** the whole timestamp is visible within the viewport

#### Scenario: Directory row

- **WHEN** a folder listing row is a directory
- **THEN** its modified column shows `—` and no tooltip
