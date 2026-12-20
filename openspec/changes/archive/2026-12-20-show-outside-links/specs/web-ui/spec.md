## ADDED Requirements

### Requirement: Links leaving the served folder

The folder view and sidebar SHALL show symlinks, followed or outward, with a link icon; a followed linked folder keeps its expand control. `outside_link` entries SHALL also carry a text or accessible label saying they point outside the served folder, be greyed in the sidebar, and have no size, time, preview or expand control. Opening one SHALL show an "Access Denied" message explaining that the path leads outside the served folder. The target SHALL NOT be shown.

#### Scenario: Open an outward link

- **WHEN** the user selects such an entry
- **THEN** the page shows "Access Denied" and "This path leads outside the served folder, so it can't be opened."
