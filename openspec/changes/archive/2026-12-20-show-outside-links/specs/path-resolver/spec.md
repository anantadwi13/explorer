## ADDED Requirements

### Requirement: Outward links do not reveal what exists outside the root

In working-tree mode, a path that leads through a symlink pointing outside the served root SHALL produce `outside_root` whether or not the target, or anything below it, exists.

#### Scenario: Dangling outward link

- **WHEN** `gone.txt` under the root links to a missing path outside the root
- **THEN** `/api/meta?path=gone.txt` answers `outside_root`, the same as for a link to an existing file

#### Scenario: Missing path below an outward link

- **WHEN** `out` links to a folder outside the root and `/api/meta?path=out/nope` is requested
- **THEN** the answer is `outside_root`

#### Scenario: Dangling link inside the root

- **WHEN** a link points to a missing path inside the root
- **THEN** the answer is `not_found`
