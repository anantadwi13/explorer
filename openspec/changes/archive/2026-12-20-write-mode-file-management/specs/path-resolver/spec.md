## ADDED Requirements

### Requirement: Containment for changes to the filesystem

Operations that create, rename or delete entries SHALL NOT rely on resolving a path first and changing it afterwards. They SHALL be carried out through an `os.Root` opened once at the served root, which refuses at the time of the change any path component, including a symlink, that would lead outside the root. `resolver.Resolve` MAY still be used beforehand to check a parent folder, for example for the `.git` rule.

For rename and delete, the last path component SHALL be acted on itself: a symlink is renamed or removed as a link, and its target is never renamed, removed or followed into.

#### Scenario: Symlink swapped in during a request

- **WHEN** a create request's parent folder is replaced by a symlink to a folder outside the root after the server checked it
- **THEN** the create fails
- **AND** nothing is created outside the served root

#### Scenario: Removing a link, not its target

- **WHEN** `link` is a symlink to `docs/`
- **AND** a delete of `link` is carried out
- **THEN** only the link is removed
