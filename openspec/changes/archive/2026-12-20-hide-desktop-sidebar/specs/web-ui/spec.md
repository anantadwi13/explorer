## ADDED Requirements

### Requirement: Desktop sidebar can be hidden

At and above 800 CSS pixels, the SPA SHALL provide a button at the leading edge of the toolbar's controls row that hides and shows the sidebar. The button SHALL have an accessible name stating the action ("Hide sidebar" or "Show sidebar") and SHALL expose the sidebar's state with `aria-expanded`. While hidden, the main pane SHALL take the full width and nothing in the sidebar SHALL be focusable.

The choice SHALL be stored in `localStorage["explorer.sidebar"]` (`shown` or `hidden`; absent or any other value means shown) and SHALL apply to every route, including `/git/*`, and to later visits.

Hiding and showing SHALL keep the tree's expanded folders. When the sidebar is shown after the active path changed while it was hidden, or after a load with the sidebar hidden, the tree SHALL scroll the active entry into view.

Below 800 pixels the stored choice SHALL have no effect: the button SHALL NOT be rendered and the drawer SHALL behave as before.

#### Scenario: Hide the sidebar

- **WHEN** the viewport width is at or above 800 px
- **AND** the user activates "Hide sidebar"
- **THEN** the sidebar is not displayed and the main pane spans the viewport
- **AND** the button reads "Show sidebar"

#### Scenario: Choice survives reload

- **WHEN** the user hid the sidebar and reloads the page
- **THEN** the sidebar stays hidden

#### Scenario: Show keeps tree state

- **WHEN** the user expands a folder, hides the sidebar, then shows it
- **THEN** that folder is still expanded

#### Scenario: Active entry is revealed on show

- **WHEN** a deep link is opened while the sidebar is hidden
- **AND** the user shows the sidebar
- **THEN** the active entry is scrolled into view

#### Scenario: Mobile ignores the choice

- **WHEN** `explorer.sidebar` is `hidden` and the viewport width is below 800 px
- **AND** the user opens the drawer
- **THEN** the drawer shows the tree

## MODIFIED Requirements

### Requirement: SPA layout adapts to viewport

The SPA SHALL render a single-view layout below 800 CSS pixels of viewport width and a split tree-and-viewer layout at and above 800 CSS pixels. The application root SHALL occupy the full viewport (`100vh`) and SHALL NOT page-scroll; scrolling SHALL occur inside the sidebar tree and the main content region independently. Touch targets SHALL be at least 44×44 CSS pixels. The SPA SHALL NOT rely on hover-only affordances for any interaction reachable on mobile.

At and above 800 px, the SPA SHALL render a two-column layout, or a single main-pane column while the user has hidden the sidebar:

- A **sidebar** containing the brand identifier and the lazy folder tree.
- A **main pane** containing a two-row toolbar above the content region (folder listing or file viewer):
  - A **controls row** that contains the sidebar toggle at its leading edge and, right-aligned and in order: the branch picker, the changes badge, the search input, and the settings menu.
  - A **path row** beneath the controls row that contains the breadcrumb path and no other controls.

Below 800 px, the SPA SHALL render a single-column layout with a top bar containing, in order: the drawer menu affordance, the brand identifier, and the settings menu. The top bar SHALL NOT expose a standalone theme toggle; theme selection is reachable through the settings menu. The sidebar SHALL be hidden by default and SHALL open as an overlay drawer with a scrim when the user activates the top-bar menu affordance; activating the scrim or the drawer's close affordance SHALL close it. The mobile drawer header SHALL continue to host the branch picker and the changes badge (these do not appear in the mobile top bar or the mobile toolbar).

Below 800 px, the main pane SHALL render a single toolbar row containing the breadcrumb path; the controls-row members are placed elsewhere (settings menu in the top bar; branch picker and changes badge in the drawer header). The folder listing's modified column SHALL be hidden, the search input SHALL occupy the full toolbar width on its own row directly above the breadcrumbs (immediately below the top bar), and the file detail header's secondary actions (copy-link, download) SHALL collapse to icon-only buttons.

#### Scenario: Desktop split layout

- **WHEN** the viewport width is at or above 800 px
- **AND** the user has not hidden the sidebar
- **THEN** the SPA shows the sidebar on the left and the listing or viewer on the right at the same time

#### Scenario: Desktop toolbar splits into controls and path rows

- **WHEN** the viewport width is at or above 800 px
- **THEN** the main pane shows a controls row at the top of the toolbar with the sidebar toggle at its leading edge and the branch picker, the changes badge, the search input, and the settings menu right-aligned
- **AND** the controls row sits above a path row that contains the breadcrumb path alone

#### Scenario: Mobile top bar exposes settings in the top-right slot

- **WHEN** the viewport width is below 800 px
- **THEN** the top bar shows the drawer menu affordance at the leading edge, the brand identifier centered, and the settings menu at the trailing edge
- **AND** the top bar does not render a standalone theme toggle button

#### Scenario: Mobile listing view

- **WHEN** the viewport width is below 800 px
- **AND** the SPA is at a folder URL
- **THEN** the SPA shows the folder listing as the primary view
- **AND** the sidebar is not displayed

#### Scenario: Mobile viewer view

- **WHEN** the viewport width is below 800 px
- **AND** the SPA is at a file URL
- **THEN** the SPA shows the file viewer as the primary view

#### Scenario: Mobile drawer open

- **WHEN** the viewport width is below 800 px
- **AND** the user activates the top-bar menu affordance
- **THEN** the sidebar slides in as an overlay
- **AND** a scrim covers the rest of the viewport
- **AND** the drawer header shows the branch picker and the changes badge

#### Scenario: Mobile drawer dismiss

- **WHEN** the sidebar is open as an overlay
- **AND** the user activates the scrim or the drawer's close affordance
- **THEN** the sidebar closes

#### Scenario: Locked viewport on long content

- **WHEN** the user opens a long markdown file at a viewport size at or above 800 px
- **THEN** the toolbar remains pinned at the top of the main pane
- **AND** scrolling occurs inside the content region rather than the page
