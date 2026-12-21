## ADDED Requirements

### Requirement: Login screen

The SPA SHALL provide a `/login` route, rendered outside the main layout, with one password field (`type="password"`, `autocomplete="current-password"`), a submit button labelled "Log in", and a place for an error message. Inside the field's right edge, a button labelled "Show password" switches the field to plain text and becomes "Hide password" (with `aria-pressed` reflecting the state); it never submits the form and returns focus to the field. Submitting SHALL send `POST /api/login`. On success the SPA SHALL navigate to the path in the `next` query parameter when it is a path inside the app (it starts with a single `/`), and to `/` otherwise. On `unauthorized` it SHALL show "Wrong password", clear the field and keep focus in it. While a request is in flight the button SHALL be disabled.

Whenever an API request made by the SPA answers `unauthorized`, the SPA SHALL navigate to `/login?next=<current path and query>`, replacing the current history entry. This SHALL be handled once, in the API client, not per page. Without a configured password the SPA never receives `unauthorized`, so the login screen never appears.

The screen SHALL follow the active theme and the design tokens, and its controls SHALL meet the 44px touch-target rule on phones.

#### Scenario: Opening a file while logged out

- **WHEN** a password is configured and the browser has no session
- **AND** the user opens `/view/notes/todo.md`
- **THEN** the SPA shows the login screen at `/login?next=%2Fview%2Fnotes%2Ftodo.md`

#### Scenario: Logging in returns to the requested page

- **WHEN** the user is at `/login?next=%2Fview%2Fnotes%2Ftodo.md`
- **AND** submits the correct password
- **THEN** the SPA navigates to `/view/notes/todo.md` and shows the file

#### Scenario: Showing the typed password

- **WHEN** the user has typed a password and presses "Show password"
- **THEN** the field shows the text in plain characters
- **AND** the button becomes "Hide password", which masks it again
- **AND** no login request is sent

#### Scenario: Wrong password

- **WHEN** the user submits a wrong password
- **THEN** the screen shows "Wrong password"
- **AND** the field is empty and focused

#### Scenario: `next` pointing elsewhere is ignored

- **WHEN** the user logs in at `/login?next=https%3A%2F%2Fevil.example` or `/login?next=%2F%2Fevil.example`
- **THEN** the SPA navigates to `/`

#### Scenario: Button disabled while checking

- **WHEN** the user submits and the server has not answered yet
- **THEN** the "Log in" button is disabled

#### Scenario: No password configured

- **WHEN** no password is configured
- **THEN** browsing never shows the login screen
