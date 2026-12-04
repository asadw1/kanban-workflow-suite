# Development Roadmap

**System:** Collaborative Real-Time Workflow & Kanban Suite
**Status:** Draft v0.1
**Related documents:** [README](../README.md) · [Technical Architecture Document](technical-architecture.md) · [Database Design Document](database-design.md)

This roadmap breaks the build into a completed foundation stage, a completed CI stage, and six weekly stages. Tick a box when the item is merged and meets the stage's exit criteria. The week boundaries are planning targets, not commitments.

---

## Overview

```mermaid
timeline
    title Development Roadmap
    Stage 0 - Foundation : Repository and monorepo scaffold : Architecture and database design docs
    Stage 0.5 - CI : GitHub Actions pipeline : CodeQL and Dependabot
    Stage 1 - Week 1 : Data architecture and authentication
    Stage 2 - Week 2 : Kanban and data table engines
    Stage 3 - Week 3 : Real-time layer and presence
    Stage 4 - Week 4 : Card details and custom fields
    Stage 5 - Week 5 : Automation builder and queue processor
    Stage 6 - Week 6 : Accessibility and deployment
```

### Stage dependencies

```mermaid
flowchart LR
    S0[Stage 0<br/>Foundation] --> S05[Stage 0.5<br/>CI]
    S05 --> S1[Stage 1<br/>Data and Auth]
    S1 --> S2[Stage 2<br/>Kanban and Table]
    S1 --> S3[Stage 3<br/>Real-Time]
    S2 --> S3
    S2 --> S4[Stage 4<br/>Card Details]
    S3 --> S4
    S4 --> S5[Stage 5<br/>Automation]
    S3 --> S5
    S5 --> S6[Stage 6<br/>Hardening and Deploy]
    S4 --> S6
```

### Standing requirements for every stage

These apply to all items below and are part of each stage's definition of done:

- [ ] Code follows the rules in the project's agent instructions: strict TypeScript with no `any`, SOLID structure, and enterprise-grade comments.
- [ ] Inbound payloads are validated with Zod schemas from `packages/shared-types`.
- [ ] Every write path enforces RBAC and workspace scoping.
- [ ] Unit tests cover new logic, and integration tests cover new endpoints and handlers.
- [ ] Any new diagram is Mermaid, and affected docs under `docs/` are updated.
- [ ] New UI meets ADA and WCAG 2.2 AA: keyboard operable, accessible names, sufficient contrast, and `expectNoA11yViolations` passes in its tests. Styling uses design tokens only, with no inline styles.

---

## Stage 0: Foundation (complete)

**Goal:** A documented, scaffolded repository ready for feature work.

- [x] Create the GitHub repository
- [x] Write the README and agent instructions
- [x] Scaffold the monorepo folder structure
- [x] Add root config: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.gitignore`
- [x] Add `docker-compose.yml` for PostgreSQL and Redis
- [x] Add `.env.example` files for `apps/web` and `apps/api-server`
- [x] Write the Technical Architecture Document
- [x] Write the Database Design Document
- [x] Add the Prisma schema file

---

## Stage 0.5: CI & Repository Automation (complete)

**Goal:** Every push and pull request is verified automatically, and dependencies and code security are monitored, before feature work accelerates. Deployment lanes are deliberately deferred to Stage 6, when there is something to deploy.

### Continuous integration

- [x] GitHub Actions workflow `ci.yml`, run on pushes to `main` and on pull requests, with concurrency cancellation and read-only token permissions
- [x] `verify` job: format check, lint, type-check, unit tests with the coverage gates for `shared-types`, `api-server` and `web`, `database` tests, and the full Turborepo build
- [x] `integration` job: API integration suite against a PostgreSQL 15 service container, with committed migrations applied through `prisma migrate deploy`
- [x] Build `database` and `shared-types` before tests, because workspace packages resolve through their `dist/` output
- [x] pnpm store and Turborepo caches to keep runs fast

### Security and dependency hygiene

- [x] CodeQL static analysis on pushes, pull requests and a weekly schedule
- [x] Dependabot monthly updates, with minor and patch bumps grouped, GitHub Actions bumps grouped, and all npm major bumps ignored so major upgrades (prisma 7, Next 16, vitest 5, typescript 6 and so on) are scheduled deliberately
- [x] Bring actions and dependencies to current versions

### Deferred

- [ ] Branch protection on `main` requiring `verify` and `integration` (needs a pull-request workflow, which the solo commit-to-`main` flow does not use)
- [ ] Playwright E2E job (Stage 2 onward, once there are pages worth testing)
- [ ] GitHub Environments for deployment lanes (see Stage 6, Deployment)
- [ ] Pre-commit hooks (husky and lint-staged)

### Exit criteria

- [x] CI is green on `main`, including the integration suite against a real database
- [x] CodeQL runs without findings blocking merges
- [x] Dependabot configuration is live and its initial backlog is cleared

---

## Stage 1: Data Architecture & Authentication (Week 1)

**Goal:** A working database, authenticated API, and the application shell.

### Tooling and workspace setup

- [x] Add TypeScript base config (`strict: true`) and per-package `tsconfig` files with `@/` aliases
- [x] Configure ESLint and Prettier across the monorepo
- [x] Wire `dev`, `build`, `lint`, and `test` scripts in each workspace so Turborepo can run them
- [x] Choose and configure the unit test runner (Vitest)
- [x] Add startup environment validation with Zod (fail fast on bad config)

### Database

- [x] Add Prisma and the generated client to `packages/database`
- [x] Add `db:push`, `db:migrate`, `db:generate`, and `db:seed` scripts
- [x] Create the initial migration from `schema.prisma`
- [x] Add the recommended indexes from the database design doc that Stage 1 queries need
- [x] Set binary-safe collation on all `position` columns
- [x] Write the seed script: a mock workspace, members in every role, a board, columns, and cards
- [x] Export a shared Prisma client from `packages/database/src`

### Shared contracts

- [x] Set up `packages/shared-types` with build output consumable by both apps
- [x] Define Zod schemas and inferred types for auth and workspace DTOs
- [x] Define the standard error response shape `{ message, code, details? }`

### API server

- [x] Decide Express or Fastify and record it as an architecture decision
- [x] Create the server entry point with graceful shutdown
- [x] Add liveness and readiness endpoints
- [x] Add centralized error-handling middleware
- [x] Add structured logging with request IDs
- [x] Implement registration and login endpoints
- [x] Implement JWT issuance and verification middleware
- [x] Decide token lifetime, refresh, and revocation, then implement it
- [x] Implement workspace resolution middleware
- [x] Implement RBAC middleware enforcing `OWNER`, `ADMIN`, `MEMBER`, and `VIEWER`
- [x] Implement workspace create, list, and switch endpoints
- [x] Implement member invite and role-change endpoints
- [x] Write audit entries for role changes within the same transaction
- [x] Add Redis-backed rate limiting (closes the nine CodeQL "Missing rate limiting" findings and the gap noted in ADR-011):
  - [x] Connect Redis through an injected client, and add it to the readiness check
  - [x] Register `@fastify/rate-limit` with a Redis store, so limits hold across instances and nothing lives in process memory
  - [x] Apply strict per-IP limits to `/auth/login`, `/auth/register` and `/auth/refresh`, and a general per-user limit to the authenticated routes
  - [x] Return `429` in the standard `{ message, code, details? }` shape, with a `Retry-After` header
  - [x] Cover limits, the 429 response, the Redis-unavailable behaviour (a deliberate fail-open or fail-closed choice recorded in the ADR) and per-route overrides with tests, and add an integration test against real Redis
  - [x] Update ADR-011
  - [x] Confirm the CodeQL alerts close on the next scan after pushing

### Web application

- [x] Initialize Next.js (App Router) with Tailwind and shadcn/ui
- [x] Set up the TanStack Query provider and client
- [x] Data layer: typed `ApiError`, fetch `HttpClient` with refresh-and-retry, in-memory `SessionManager` with cross-tab refresh coordination, abstract `DataService`, central `queryKeys`, and the service context
- [x] Design tokens: light azure brand palette (light and dark) in `globals.css`, with a system-following theme provider; inline styles are banned by lint
- [x] shadcn primitives: button, input, label, dialog, sheet, select, command, dropdown-menu, avatar, badge, skeleton, sonner
- [x] Shared components: `FormField`, `ConfirmDialog`, `FormDialog`, `EmptyState`, `ErrorState`, `UserAvatar`, `RoleBadge`
- [x] Notifications: `Notifier` service, `useNotifier` hook and the global toaster
- [x] Routing foundation: route registry, `useNavigation` adapter and the open-redirect guard
- [x] Accessibility enforcement: `jsx-a11y` lint and axe-core checks in component tests
- [x] Reserve route-conflicting workspace slugs (`login`, `register`, `workspaces`, and so on) in the shared slug schema, guarded by a web test that fails when a new top-level route is not reserved
- [x] Concrete services and hooks: `WorkspaceApi` and `MemberApi` extend `DataService`; `AuthApi` is a plain command client because authentication is not a CRUD resource
- [x] Build `(auth)` routes: login, register (the invite route waits for pending invites and the email queue in Stage 5)
- [x] `AuthGate` that redirects unauthenticated users to `/login?next=`
- [x] Build the protected `(dashboard)/[workspaceSlug]` layout shell: app frame with skip link, workspace boundary (loading, not found, retry) and landing page
- [x] Build the workspace switcher and the `/workspaces/new` page
- [x] Build the command palette shell (`Cmd+K`) with a permission-filtered `commandRegistry` and navigation commands (providers are the extension point; capabilities come from the map shared with the API)
- [x] Build the members settings page with the invite dialog and role change

### Exit criteria

- [x] A new user can register, create a workspace, and invite a member
- [x] Negative tests exist for every role and endpoint pair
- [x] A cross-tenant access attempt is rejected and tested
- [x] `pnpm dev`, `pnpm build`, `pnpm lint`, and `pnpm test` all pass from a clean clone (after the README environment setup)

---

## Stage 2: Kanban & Data Table Engines (Week 2)

**Goal:** Boards, columns, and cards with ordered drag-and-drop, plus a table view over the same data.

### Follow-ups from Stage 1

- [x] Refetch a stale workspace list when the command palette or workspace switcher opens, so a workspace added elsewhere (another tab, an invite, a seed run) appears without reloading the page

### Ordering

- [x] Implement the Lexorank utilities in `packages/shared-types` so the client and server share one algorithm (`rankBetween`, `rankBefore`, `rankAfter`, `rankInitial`, `compareRanks`, `rankSchema`)
- [x] Implement the matching server-side validation and collision handling (`OrderingService`: rejects malformed ranks, re-ranks only the moved item on a collision, answers 409 `POSITION_CONFLICT` when a gap is exhausted)
- [x] Implement rebalancing for a parent's children when no midpoint exists or keys grow too long
  - [x] `spreadRanks`, the 32-character threshold and `RebalanceService`, behind the `RankStore` and `RebalanceScheduler` ports
  - [x] Prisma `RankStore` (row-locking respread, one `UPDATE ... unnest` statement), with a logging scheduler as a stand-in. Its SQL is exercised by `boards.integration.test.ts`, which needs a local database
  - [x] BullMQ scheduler (one deduplicated job per list), validating processor, worker process (`src/worker.ts`, `pnpm --filter api-server dev:worker`) and a Redis integration test. `LoggingRebalanceScheduler` remains only for Redis-less tests
- [ ] Unit-test boundaries: empty list, single item, adjacent keys, repeated insertion in one gap

### API

- [x] CRUD endpoints for boards, columns, and cards, all workspace-scoped
  - [x] Boards: list, get, create (appended at the end), rename, move (`PUT .../position`) and delete, with `boards.*` capabilities (delete needs ADMIN)
  - [x] Columns: list, create (appended), rename, move (`PUT .../columns/:columnId/position`) and delete under `/workspaces/:workspaceId/boards/:boardId/columns`, with `columns.*` capabilities (delete needs ADMIN)
  - [x] Cards: list per column, get, create (appended), edit, move within or across columns of one board (`PUT /workspaces/:workspaceId/cards/:cardId/position`) and delete, with `cards.*` capabilities
- [x] Move endpoint that accepts only the moved item's new `position` (`PUT .../position` on boards, columns and cards)
- [x] Paginated card queries and a board-load endpoint (`GET /workspaces/:workspaceId/boards/:boardId/view`: board, a page of columns and the first page of cards per column, every level bounded; further cards continue through the per-column cards endpoint)
- [x] Optimistic concurrency check on card writes using `updatedAt` (compare-and-set; 409 `STALE_CARD`; moves bump `updatedAt` too)
- [x] Audit entries written in the same transaction as each mutation

### Resilience and multi-tab behaviour (requirements for the Kanban UI and Stage 3)

- [x] API client: per-attempt timeout, damaged or truncated bodies and gateway errors mapped to `ApiError`, simulated with fake timers
- [x] Server: stale rename of a board, column or card refused with 409 (two-tab, simultaneous, replayed and deleted-in-other-tab cases run against Postgres)
- [ ] Optimistic drag-and-drop: rollback and error toast when the move request times out, drops or answers 409/404, and no duplicate when a timed-out create is retried
- [ ] Two tabs, same browser: an edit made in one tab appears in the other without reload (Stage 3 Socket.io); a stale tab recovers from `STALE_*` by reloading the item
- [ ] Reconnect: after the socket drops and returns, missed changes are fetched, not lost
- [ ] Playwright E2E with two browser contexts for the scenarios above
- [ ] Playwright accessibility pass in a real browser: tab order and visible focus on every screen, axe with the color-contrast rule on, 200% and 400% zoom reflow, 24px targets, and a keyboard alternative for drag-and-drop on the board

### Kanban UI

- [ ] Board list and board page (Server Component initial fetch)
  - [x] Web data layer: `BoardApi`, `ColumnApi`, `CardApi`, board query keys, `useBoards`, `useBoardView`, `useCreateBoard`, create-column and create-card hooks
  - [x] Board list page (`/{slug}/boards`): loading, empty, error and paged states, create dialog gated by `boards.create`, "View boards" palette command. Client-fetched with TanStack Query, so the Server Component initial fetch is still open
  - [ ] Board page (`/{slug}/boards/{id}`) rendering the bounded board view
- [ ] Column and card components in `components/kanban/`
- [ ] Column reordering with `@dnd-kit/sortable`
- [ ] Card reordering within a column
- [ ] Card movement across columns
- [ ] Optimistic updates with snapshot and rollback via `setQueryData`
  - [x] `useMoveCard` and `useMoveColumn` edit the cached view through pure helpers (`board-view-cache.ts`), send only the new rank, adopt the server's stored rank and restore the snapshot then refetch on failure. Not yet wired to a screen
- [ ] Error toast on rollback
- [ ] Create, rename, and delete flows for boards, columns, and cards

### Table view

- [ ] Board view toggle between Kanban and table, stored in Zustand
- [ ] TanStack Table with column visibility toggles
- [ ] Multi-column sorting
- [ ] Multi-facet filtering by tag and assignee
- [ ] Pagination
- [ ] Inline cell editing for title, assignee, due date, and priority
- [ ] CSV export

### Exit criteria

- [ ] A move changes exactly one row in the database
- [ ] A failed move rolls the UI back to the previous state
- [ ] Concurrent moves into the same gap resolve to a consistent order
- [ ] The Kanban and table views stay in sync from one query cache

---

## Stage 3: Real-Time Layer & Presence (Week 3)

**Goal:** Multiple users see each other's changes and activity live, across more than one server instance.

### Gateway

- [ ] Set up the Socket.io server and decide whether it runs in the API process or separately
- [ ] JWT authentication in the connection handshake
- [ ] Implement `room:join` with membership and role verification
- [ ] Join sockets to `workspace:<id>` and `board:<id>` rooms only
- [ ] Evict sockets from rooms when membership or role changes
- [ ] Validate every inbound event payload with Zod and reject failures
- [ ] Per-socket rate limiting for high-frequency events
- [ ] Wire `@socket.io/redis-adapter` and verify cross-instance delivery

### Events

- [ ] Define payload schemas for all events in `packages/shared-types`
- [ ] Implement `card:move` with persistence, audit, and broadcast
- [ ] Broadcast `card:updated` to other clients in the board room
- [ ] Implement `presence:update`
- [ ] Implement `field:lock` claim and release
- [ ] Implement reconnection recovery: invalidate and refetch board queries

### Live workspace invites

- [ ] Decide how to reach a user who is not yet in the workspace room (for example a server-joined `user:<id>` room), and amend the room rule in `CLAUDE.md` and the architecture document before building it
- [ ] Emit a membership event, with its payload schema in `packages/shared-types`, after an invite commits, delivered only to the invited user's authenticated sockets
- [ ] Refetch the workspace list on that event and after reconnecting, so a new workspace appears without reloading the page
- [ ] Test that no other user receives the event, including across gateway instances

### Presence and locks

- [ ] Store presence in Redis with heartbeat-refreshed TTLs
- [ ] Store field locks in Redis with owner and TTL, releasing on disconnect
- [ ] Throttle cursor updates on the client and keep them ephemeral

### Client

- [ ] `useSocket`, `useKanban`, and `usePresence` hooks
- [ ] Online member avatars on the board
- [ ] Live cursor layer in `components/real-time/`
- [ ] Remote card moves applied to the query cache without flicker
- [ ] Visual lock indicators on fields being edited
- [ ] Connection status indicator

### Exit criteria

- [ ] Two clients on different gateway instances see each other's moves
- [ ] A crashed client's presence and locks expire automatically
- [ ] No event reaches a socket outside its authorized rooms, with a test proving it
- [ ] Reconnection restores a correct board state

---

## Stage 4: Card Details & Custom Fields (Week 4)

**Goal:** Rich card detail, comments, attachments, tags, and workspace-defined custom fields.

### Card detail

- [ ] Slide-over `Sheet` for card detail
- [ ] Description editing with sanitized rich text
- [ ] Comment thread: create, list, and delete
- [ ] Checklists: create, add items, toggle, and progress bar
- [ ] Attachments: upload, list, and delete
- [ ] Per-card activity feed from `ActivityLog`

### Attachments backend

- [ ] Choose the storage backend and record the decision
- [ ] Signed upload and download URLs
- [ ] Enforce type and size limits
- [ ] Clean up stored files when attachments or cards are deleted

### Tags

- [ ] Workspace-scoped tag CRUD
- [ ] Apply and remove tags on cards
- [ ] Enforce that a tag and card share a workspace

### Custom fields

- [ ] Field-definition CRUD in workspace settings
- [ ] Field type registry: one handler per `CustomFieldType` for validation, storage, and rendering
- [ ] Support `TEXT`, `NUMBER`, `SELECT`, `MULTI_SELECT`, `DATE`, `CHECKBOX`, and `USER`
- [ ] Validate each value against its field type before writing
- [ ] Write field values and card changes in one transaction
- [ ] Render custom fields in the card sheet, table columns, and filters
- [ ] Field builder UI in `settings/`

### Optimistic updates

- [ ] Apply the optimistic pattern with rollback to comments, checklists, tags, and field edits
- [ ] Reconcile real-time `card:updated` events with in-flight optimistic changes

### Exit criteria

- [ ] Adding a new field type requires adding a handler, not editing existing branching code
- [ ] Invalid field values are rejected server-side with a typed error
- [ ] Cross-workspace tag and field references are rejected and tested

---

## Stage 5: Visual Automation Builder & Queue Processor (Week 5)

**Goal:** Users build trigger and action rules visually, and workers execute them reliably.

### Queue infrastructure

- [x] Set up BullMQ queues and a worker process type (rebalance queue and `worker.ts` so far; automation and webhook queues follow in later stages)
- [x] Deterministic job IDs for idempotency (`rebalance_<entity>_<parentId>`)
- [x] Retry with exponential backoff and a bounded attempt count (5 attempts, 1 s base; malformed payloads fail at once)
- [ ] Dead-letter queue and a way to inspect failures
- [ ] Authenticated internal queue dashboard
- [ ] Worker graceful shutdown

### Rule engine

- [ ] Rule CRUD endpoints, restricted to `ADMIN` and above
- [ ] Trigger registry: `CARD_CREATED`, `CARD_MOVED`, `DUE_DATE_APPROACHING`
- [ ] Action registry: `REASSIGN`, `CHANGE_PRIORITY`, `SEND_WEBHOOK`
- [ ] Validate `triggerConfig` and `actionConfig` with Zod per type
- [ ] Enqueue evaluation after commit, never inline in a request
- [ ] Loop protection with a depth counter and a maximum depth
- [ ] Per-workspace rate cap on automation jobs
- [ ] Scheduled scan for due-date triggers
- [ ] Record each automation action in `ActivityLog` with the rule in `details`

### Webhooks

- [ ] Short timeouts and bounded retries
- [ ] Block private and link-local destinations
- [ ] Signed payloads so receivers can verify origin

### Notifications

- [ ] Publish `automation:triggered` to the board room after a rule runs
- [ ] Notification email job

### Visual builder

- [ ] React Flow canvas in `components/canvas/`
- [ ] Trigger and action node types with configuration forms
- [ ] Connect nodes and validate that the graph is a legal rule
- [ ] Save and load rules, with an active/inactive toggle
- [ ] Show recent execution history per rule

### Exit criteria

- [ ] Moving a card to a column fires the matching rule exactly once, even on retry
- [ ] A rule cycle is stopped by loop protection and logged
- [ ] A failing webhook does not delay unrelated jobs
- [ ] Adding a new trigger or action requires adding a handler only

---

## Stage 6: Accessibility, Performance & Deployment (Week 6)

**Goal:** A production-ready, accessible, observable, and deployable system.

### Accessibility

- [ ] Keyboard navigation for the board, drag handles, and table grid
- [ ] ARIA roles, labels, and live regions for drag-and-drop and real-time updates
- [ ] Focus management in dialogs, sheets, and the command palette
- [ ] Command palette: board search, card jump, workspace switch, and bulk actions
- [ ] Color contrast and reduced-motion review
- [ ] Automated accessibility checks in CI

### Performance

- [ ] Define performance budgets from the TAD targets
- [ ] Load test the gateway's fan-out and board load
- [ ] Add list virtualization for large boards
- [ ] Review query plans for hot paths and add justified indexes
- [ ] Bundle analysis and code splitting

### Testing

- [ ] Playwright end-to-end tests for the critical user journeys
- [ ] Multi-user concurrent sync tests using multiple browser contexts
- [ ] Complete the RBAC matrix test suite
- [ ] Cross-tenant isolation test suite
- [ ] Dependency and container vulnerability scanning in CI

### Observability

- [ ] Structured logs with correlation IDs across HTTP, socket, and queue
- [ ] Metrics for requests, sockets, event throughput, and queue health
- [ ] Alerts for latency, errors, backlog growth, and dead-letter arrivals

### Deployment

- [ ] Dockerfiles for `web`, `api-server`, and `worker`
- [ ] Choose the hosting platform and record the decision
- [x] CI pipeline: install, lint, type-check, test, build (done in Stage 0.5)
- [ ] Extend CI to scan and publish container images
- [ ] CD through GitHub Environments (dev, uat, preprod, production) with smoke tests and approval gates, promoting the same built image through each lane
- [ ] Backward-compatible migration process for rolling deploys
- [ ] Automated database backups with point-in-time recovery
- [ ] Rehearse a backup restore
- [ ] Production secrets management

### Documentation

- [ ] Update the TAD and database design doc to match what was built
- [ ] Resolve or re-assign every open question in the TAD
- [ ] Operations runbook: deploy, rollback, backup restore, incident response
- [ ] Add the `LICENSE` file referenced by the README

### Exit criteria

- [ ] End-to-end suite passes in CI on every merge
- [ ] Performance budgets are met under load test
- [ ] A staging deploy and a rollback have both been rehearsed
- [ ] No open question in the TAD remains unassigned
