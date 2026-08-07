# Feature Specification: HomeOS MVP — One App for Your Home and Rentals

**Feature Branch**: `001-homeos-mvp`
**Created**: 2026-08-06
**Status**: Draft
**Input**: User description: "HomeOS MVP — a mobile-first app combining rental property management (small landlords, 1–10 units) and homeowner life management in one product: properties in Home or Rental mode, per-property roles, leases with AI extraction, maintenance with AI triage and chat, appliances & warranties, documents vault, expenses & reports, unified calendar & reminders, AI assistant with approval, seeded demo mode, and a marketing landing page."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Set up properties, people, and access (Priority: P1)

A homeowner-landlord signs up, creates their primary residence as a "Home" property and their duplex as a "Rental" property, then invites people: a tenant to the duplex's Unit A, a family member to the home, and a contractor they work with. Each invited person lands in an experience scoped to their role — tenants and family members see a simplified portal for their property only; the owner sees the full management dashboard for everything.

**Why this priority**: Every other capability hangs off properties, roles, and access boundaries. Nothing is safe to build before "who can see what" works and is proven.

**Independent Test**: Create two accounts. Account A creates a Home and a Rental property and invites Account B as a tenant of one unit. Verify B sees only the portal for that property/unit, cannot reach any management screen or any other property's data, and a third account sees nothing at all.

**Acceptance Scenarios**:

1. **Given** a new visitor, **When** they sign up with email/password or a Google account and create a property choosing Home or Rental mode, **Then** the property appears on their dashboard with mode-appropriate structure (rooms/zones for Home, units for Rental).
2. **Given** an owner viewing a rental property, **When** they invite a tenant by email to a specific unit, **Then** the invitee receives an email, accepts, and lands in a tenant portal scoped to that unit — with no access to financials, other units, or other properties.
3. **Given** any signed-in user, **When** they attempt to access a property they have no membership in (e.g., by guessing an address/URL), **Then** the system denies access and reveals nothing about that property.
4. **Given** an owner, **When** they remove a member, **Then** that person immediately loses access to the property's data.

---

### User Story 2 - Run properties manually: structure, leases, assets, money (Priority: P1)

The owner fills in their world without any AI: units and rooms, a lease for Unit A with tenants, rent amount and due day; appliances with purchase dates and warranties; documents (insurance policy, manuals) into a vault; expenses with receipts and rental income. They see an income-vs-expense report per property and export it for their accountant.

**Why this priority**: This is the daily-use core. It must be fully usable with zero AI so the product stands on its own and AI failures never block real work.

**Independent Test**: Without any AI involvement, enter a complete rental (units, lease, tenants), a furnished home (rooms, appliances, warranty), 10 expenses and 2 income entries, upload 3 documents — then verify the report totals match hand computation and the export opens correctly in a spreadsheet.

**Acceptance Scenarios**:

1. **Given** a rental property, **When** the owner creates a lease on a unit with rent amount, due day, term dates, deposit, and tenant names, **Then** the lease appears on the unit with its key dates visible.
2. **Given** a home property, **When** the owner adds an appliance with brand/model/purchase date and a warranty with an expiry date, **Then** the appliance shows its age and warranty status at a glance.
3. **Given** expenses and income recorded across categories and properties, **When** the owner opens the report for a property and time period, **Then** totals by category and income-vs-expense are correct and exportable as a spreadsheet-compatible file.
4. **Given** an uploaded document, **When** a tenant of that property looks for it, **Then** they see only documents shared with them (their lease), never the owner's financial or insurance documents.

---

### User Story 3 - AI reads the paperwork: lease & warranty extraction with citations (Priority: P2)

Instead of typing lease terms, the owner uploads the signed lease PDF. The system reads it in the background and presents a review screen: each extracted field (rent, due day, dates, deposit, late fee, policies) is shown with the exact quoted passage and page it came from. The owner corrects anything wrong and accepts; the lease record fills itself in. The same works for warranty documents on appliances.

**Why this priority**: This is the differentiator no small-landlord tool offers — but it layers on top of the manual lease/warranty records from Story 2, which must exist first.

**Independent Test**: Upload a sample lease PDF; watch the processing status update live; verify at least rent amount, term dates, and deposit are extracted with quotes that actually appear in the document; edit one field; accept; verify the lease record matches the reviewed values. Disable AI and verify the manual path still works and the failure is communicated gracefully.

**Acceptance Scenarios**:

1. **Given** an uploaded lease PDF, **When** processing completes, **Then** the review screen shows each field with value, confidence, and a page-anchored quote, and nothing is written to the lease until the owner accepts.
2. **Given** a field the AI got wrong, **When** the owner edits it before accepting, **Then** the corrected value is what lands on the lease.
3. **Given** an AI processing failure, **When** the owner views the document, **Then** the document itself remains stored and usable, the failure is visible, and a retry is offered.
4. **Given** an accepted extraction, **When** the owner asks a question about that document, **Then** they receive an answer grounded in the document's content.

---

### User Story 4 - Report, triage, and resolve maintenance together (Priority: P2)

A tenant notices a leak, snaps two photos in the portal, and submits a request. The system immediately suggests what kind of problem it is, how urgent it is, and sensible first steps ("shut the supply valve"). The owner sees the request, accepts the suggested category, assigns their plumber, and everyone involved chats on the request thread — messages appear for the other party without refreshing. Status moves Open → Assigned → In Progress → Completed.

**Why this priority**: Maintenance is the highest-frequency interaction between landlords and tenants and the most-validated AI use case — but it depends on properties, units, and membership from P1.

**Independent Test**: From a tenant account, submit a request with photos; verify a triage suggestion appears within seconds and the owner account sees the request, can assign it, and both sides can chat with live delivery; verify the tenant cannot change status or see other units' requests.

**Acceptance Scenarios**:

1. **Given** a tenant submitting a request with description and photos, **When** submission completes, **Then** the request exists immediately and an AI suggestion (category, urgency, next steps) appears alongside it — or, if AI fails, the request stands without it and shows a retry option.
2. **Given** an emergency-level triage result, **When** it is produced, **Then** the owner is notified immediately.
3. **Given** an open request, **When** the owner assigns a contractor and updates status, **Then** the tenant sees the change and the assignee is notified; the tenant cannot alter status or assignment themselves.
4. **Given** two participants viewing the same request thread, **When** one sends a message, **Then** the other sees it without reloading, and unread indicators update accordingly.

---

### User Story 5 - Never miss a date: calendar, tasks, reminders (Priority: P2)

The owner opens one calendar showing everything with a date: rent due for each active lease, lease end dates, warranty expiries, recurring upkeep (HVAC filter every 3 months), and one-off tasks. Reminders arrive where the user wants them — in-app, by email, and as device notifications: "Rent due tomorrow," "Lease ends in 60 days — start the renewal conversation," "Water heater is past its expected lifespan."

**Why this priority**: Recurring value that brings users back weekly; depends on leases, warranties, and schedules existing (P1/P2 stories).

**Independent Test**: With a seeded lease, warranty, and recurring schedule in place, view the calendar and verify all expected entries appear on correct dates; advance a schedule and verify a task materializes and its reminder is delivered in-app, by email, and as a push notification on a subscribed device.

**Acceptance Scenarios**:

1. **Given** an active lease with a monthly due day, **When** the owner views the calendar, **Then** rent-due entries appear on the correct days alongside lease end, warranty expiry, schedule, and task dates for all their properties.
2. **Given** a recurring upkeep schedule that comes due, **When** the daily cycle runs, **Then** a task is created, an in-app notification appears, and an email is sent.
3. **Given** a user who enabled device notifications, **When** a reminder fires, **Then** a push notification is delivered to their device.
4. **Given** an appliance past its expected lifespan, **When** alerts are evaluated, **Then** the owner receives a consider-inspection/replacement notice.

---

### User Story 6 - Ask the assistant (Priority: P3)

The owner chats with an assistant that knows their data: "How much did I spend on plumbing this year?" returns the same number as the report. "Draft a polite rent reminder for Unit A" produces a message they can copy or send. "Create a maintenance request for the garage door" shows exactly what will be created and requires an explicit approve before anything is written.

**Why this priority**: High-delight capstone that depends on every prior story's data being in place.

**Independent Test**: Ask a financial question and verify the answer matches the report page; request a data-changing action and verify nothing happens on deny and the correct record appears on approve; ask about a property the account cannot access and verify refusal.

**Acceptance Scenarios**:

1. **Given** recorded expenses, **When** the owner asks for a spend total, **Then** the assistant's figure matches the reports screen for the same scope and period.
2. **Given** a request to create or change data, **When** the assistant proposes the action, **Then** a clear approval prompt shows exactly what will be written, and only approval executes it.
3. **Given** any assistant conversation, **When** the user asks about data outside their memberships, **Then** the assistant declines and discloses nothing.

---

### User Story 7 - Try it in one click: demo mode (Priority: P3)

A visitor (recruiter, evaluator, or the product's own developer) clicks "Try the live demo" on the login page and lands in a fully-populated world: a furnished family home and a duplex rental with tenants, an extracted lease, maintenance history with chat, a year of finances, and a busy calendar. A tenant-view login is offered too. The demo resets itself nightly.

**Why this priority**: The portfolio moment — but it exercises every feature, so it must come last.

**Independent Test**: From a private browser session, click the demo button and verify every major screen shows realistic data with no errors and no empty states; log in as the demo tenant and verify the portal view; trigger two resets and verify no duplicates and dates still look current.

**Acceptance Scenarios**:

1. **Given** the login page, **When** a visitor clicks the demo button, **Then** they are signed in to the demo owner account with two fully-populated properties and a live-looking calendar.
2. **Given** the demo account, **When** the nightly reset runs, **Then** demo data returns to its canonical state with dates kept relative to today.
3. **Given** a demo session, **When** the user tries to change account credentials, **Then** the change is blocked with a friendly explanation.

---

### User Story 8 - Understand the product in 30 seconds: landing page (Priority: P3)

A first-time visitor hits the public page and immediately understands "one app for your home and rentals," sees the product's personality, and is funneled to the demo or sign-up.

**Why this priority**: Pure presentation; depends on nothing but frames everything.

**Independent Test**: Load the public page on a phone and a laptop; verify the value proposition is readable without scrolling on desktop, all calls-to-action work, and the page scores well on standard performance/accessibility audits.

**Acceptance Scenarios**:

1. **Given** a visitor on any device, **When** the page loads, **Then** the headline value proposition and a working demo call-to-action are visible and functional.

---

### Edge Cases

- Invitation accepted twice, expired, or sent to an email that already has an account → single membership, clear messaging, no duplicates.
- A person who is an owner of one property and a tenant of another → both experiences work under one account without leakage between roles.
- Lease PDF is scanned (image-only), enormous, or not actually a lease → processing either succeeds via visual reading, is rejected with a size message, or completes with low-confidence/empty fields — never a silent hang; stuck jobs are automatically retried and capped.
- Two leases overlapping on the same unit → warned and prevented unless the prior lease is ended.
- Maintenance photos too large or in odd formats → downscaled/converted client-side before upload; unsupported files rejected with a clear message.
- Recurring schedule whose due date passed while the system was idle → next daily cycle materializes the missed task exactly once.
- Push notifications on devices that never granted permission → email and in-app channels still deliver; no errors surface.
- Demo reset racing a live demo session → the session may end, but the next login lands in a clean world.
- A removed member's open chat/screen → subsequent reads and writes are denied at the data layer, not just hidden in the interface.
- AI unavailable entirely (no key, provider outage) → every module remains usable; AI surfaces show a graceful "unavailable" state; automated tests run with AI mocked.

## Requirements *(mandatory)*

### Functional Requirements

**Identity & access**

- **FR-001**: System MUST support account creation and sign-in with email/password and with a Google account, including password reset.
- **FR-002**: Users MUST be able to create properties in one of two modes — Home (rooms/zones) or Rental (units) — and hold multiple properties of mixed modes under one account.
- **FR-003**: Owners MUST be able to invite people to a property by email with a role (manager, tenant, family, contractor) and, for tenants, a specific unit; invitations MUST expire and be single-use.
- **FR-004**: Access to every piece of property data MUST be enforced at the data layer by property membership and role — tenants scoped to their unit's records, financial records restricted to owner/manager — such that no interface path or crafted request can cross the boundary.
- **FR-005**: Removing a member MUST immediately revoke their access to the property's data.
- **FR-006**: Tenants, family members, and contractors MUST land in a simplified portal experience; owners and managers in the full management dashboard.

**Property structure & leases**

- **FR-007**: Rental properties MUST support units; Home properties MUST support rooms/zones; both MUST support attaching appliances, documents, and maintenance to the right location.
- **FR-008**: Owners MUST be able to create leases on units with rent amount, due day, start/end dates, deposit, late-fee terms, notice period, policies, and one or more tenants (who may or may not have accounts).
- **FR-009**: The system MUST prevent two active leases from overlapping on the same unit.

**AI document intelligence**

- **FR-010**: Users MUST be able to upload a lease or warranty document and have key fields extracted in the background, with visible processing status that updates live.
- **FR-011**: Every extracted field MUST carry a confidence level and a page-anchored quotation from the source document; extraction results MUST NOT modify any record until a human reviews and accepts them, with per-field editing before acceptance.
- **FR-012**: Failed or stuck processing MUST leave the uploaded document intact, be automatically retried a bounded number of times, and offer manual retry.
- **FR-013**: Users MUST be able to request a summary of a stored document and ask questions answered from that document's content.

**Maintenance & communication**

- **FR-014**: Tenants, family members, owners, and managers MUST be able to submit maintenance requests with title, description, location, and photos.
- **FR-015**: On submission, the system MUST produce an AI suggestion of category, urgency, likely cause, and next steps; the request MUST exist and be fully usable even if the suggestion fails; emergency-level urgency MUST notify the owner immediately.
- **FR-016**: Requests MUST move through Open → Assigned → In Progress → Completed (with cancel), with assignment to a member or a contractor from the owner's directory; only owners/managers may change status and assignment, except contractors advancing their own assigned work.
- **FR-017**: Every request MUST have a message thread; messages MUST appear to other participants without a page reload, and unread indicators MUST track reading.
- **FR-018**: Owners MUST be able to keep a contractor directory (name, trade, contact, notes) usable for assignment even when the contractor has no account.

**Assets & warranties**

- **FR-019**: Users MUST be able to inventory appliances/assets with identifying details, location, purchase date, photos, and attached manuals.
- **FR-020**: Appliances MUST support one or more warranties with coverage windows; the system MUST surface expiring warranties and appliances past their expected lifespan as alerts.
- **FR-021**: Users MUST be able to define recurring upkeep schedules (e.g., quarterly filter change) that materialize as dated tasks.

**Documents**

- **FR-022**: Each property MUST have a documents vault with categories, upload, and viewing; document access MUST follow role rules (e.g., a tenant sees their lease, never the owner's financials).
- **FR-023**: Stored files MUST be reachable only through access-controlled links, never publicly.

**Money**

- **FR-024**: Users MUST be able to record expenses and income per property with category, date, amount, vendor, optional receipt, and optional recurrence.
- **FR-025**: The system MUST provide per-property, per-period reports of income vs. expense and spend by category, exportable as a spreadsheet-compatible file, with totals that exactly match the recorded entries.

**Calendar & reminders**

- **FR-026**: The system MUST present one calendar unifying rent due dates, lease ends, warranty expiries, schedule due dates, and task due dates across the user's properties.
- **FR-027**: The system MUST deliver reminders through in-app notifications, email, and (where the user opts in) device push notifications; failure of one channel MUST NOT block the others.
- **FR-028**: A daily cycle MUST materialize due recurring items exactly once each (including catch-up after idle periods) and generate upcoming-date reminders (e.g., lease ending soon).

**Assistant**

- **FR-029**: The assistant MUST answer questions strictly from data the asking user can access, and its figures MUST agree with the corresponding report screens.
- **FR-030**: Any assistant action that creates or changes data MUST present exactly what will be written and execute only on explicit user approval.
- **FR-031**: The assistant MUST be able to draft communications (e.g., rent reminder) for the user to review; sending anything remains a user action.

**Demo & marketing**

- **FR-032**: The login page MUST offer one-click entry into a seeded demo world (owner view and tenant view) containing one furnished home and one duplex rental with realistic history across every module, with dates generated relative to the current day.
- **FR-033**: Demo data MUST reset nightly to canonical state without duplication; demo accounts MUST NOT be able to change their credentials.
- **FR-034**: A public marketing page MUST present the product's value proposition with working paths to demo and sign-up.

**Quality & operations**

- **FR-035**: Every AI-dependent surface MUST have a defined non-AI fallback state, and all AI behavior MUST be mockable for development and automated testing.
- **FR-036**: Long-running work (document processing) MUST run in the background with visible status — never blocking interactive use.
- **FR-037**: Automated tests are required: unit tests for core logic (validation, recurrence/date math, report aggregation, exports), a mandatory authorization matrix suite proving the role × record-type × action boundaries of FR-004, and end-to-end smoke flows of the primary journeys with AI mocked.
- **FR-038**: The application MUST be installable on phones (home-screen app experience) and fully usable at small phone widths.

### Key Entities

- **Profile**: A person using the system; may hold different roles on different properties.
- **Property**: A home or rental with mode, address, and members; the unit of access control.
- **Membership**: Links a profile to a property with a role (owner, manager, tenant, family, contractor) and, for tenants, a unit; **Invitation** is its pending form.
- **Unit / Room**: Location structure inside a rental (units) or home (rooms/zones).
- **Lease**: Terms binding tenants to a unit for a period — rent, due day, deposit, fees, policies; linked to its source document and extraction when AI-created. **Lease Tenant** names occupants who may lack accounts.
- **Maintenance Request**: A reported issue with location, photos, status lifecycle, assignment, AI triage suggestion, and a message thread.
- **Contractor**: An owner's directory entry for a service provider, assignable to requests with or without an account.
- **Thread / Message**: Conversation attached to a request or property, with participants and read tracking.
- **Appliance**: An owned asset with identity, location, purchase info, expected lifespan, manuals, and photos; **Warranty** covers an appliance for a window with coverage details.
- **Maintenance Schedule**: A recurring upkeep rule that materializes tasks.
- **Document**: A stored file with category, summary, and searchable content; source for extractions.
- **Extraction Job**: Background processing of a document with status, attempts, and reviewed results.
- **Expense/Income Entry**: A dated, categorized money record with optional receipt and recurrence.
- **Task**: A dated to-do, manual or materialized from schedules/leases/warranties.
- **Notification**: An in-app alert with read state, mirrored to email/push per user settings; **Push Subscription** records a device opt-in.
- **Assistant Conversation**: A persisted chat with the assistant, including approved/denied proposed actions.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new user can sign up, create a property, and record their first item (expense, appliance, or request) in under 5 minutes without documentation.
- **SC-002**: A visitor can reach a fully-populated demo from the login page in one click and under 10 seconds.
- **SC-003**: Lease upload → reviewed, accepted lease record completes in under 3 minutes for a typical residential lease, with every accepted field traceable to a quoted passage.
- **SC-004**: 100% of the authorization matrix (every role × record type × action combination) passes — zero cross-tenant reads or writes.
- **SC-005**: Maintenance triage suggestions appear within 10 seconds of submission for 95% of requests, and a chat message is visible to the other participant within 2 seconds.
- **SC-006**: Report totals and assistant-quoted figures agree with recorded entries to the cent, and exports open cleanly in spreadsheet software.
- **SC-007**: Reminders for due items are delivered on the correct day across in-app and email channels, and to push-subscribed devices.
- **SC-008**: Every module remains fully usable with AI disabled; automated end-to-end flows pass with AI mocked.
- **SC-009**: The application installs to a phone home screen and all primary journeys complete on a 360px-wide viewport.
- **SC-010**: Public page and dashboard score ≥ 90 on standard performance and accessibility audits on mobile.

## Assumptions

- Single production environment on free-tier hosting; portfolio usage volumes (tens of users, not thousands). Cost ceilings favor graceful limits over scale engineering.
- Online rent payment collection is out of scope for the MVP (tracking rent as income entries is in scope); Phase-2 candidates also excluded: contractor ratings, smart-home integrations, native mobile apps.
- English-only interface for the MVP.
- Tenants named on a lease may never create accounts; the lease remains fully manageable regardless.
- Document processing operates on PDFs (including scanned/image-only PDFs) up to a bounded size; other file types are stored in the vault but not processed by AI.
- Email is the only guaranteed notification channel; push requires user opt-in per device and modern-browser support (on iPhone, installation to the home screen first).
- The demo world is shared by all visitors and may show other visitors' transient changes until the nightly reset.
- Recurring generation and reminder evaluation run on a daily cadence; same-day precision (not same-minute) is acceptable for reminders.
- The approved implementation plan (architecture, data model, milestones) exists separately and governs the technical realization of this spec.
