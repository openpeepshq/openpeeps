Changelog for OpenPeeps
=======================

## Current

### Features

- **react,rn-components**: first-page/slide thumbnails for document attachments
- **react**: add main-navigation plugin slots
- **tls**: prefer X25519MLKEM768 on inbound Traefik
- **react**: add profile and settings plugin slots
- **atproto**: ingest, sync, and AppView-lite
- **api**: expose maxUploadSize on public server info endpoint
- **sso**: end the identity provider session on logout

### Bug Fixes

- **deps**: re-point the ws overrides to 6.2.9/7.5.16/8.23.4
- **deps**: pin ua-parser-js to 1.0.42 for GHSA-xmcr-vgrj-vxj8
- **react**: upgrade @mdxeditor/editor to 4.6.8 for security fixes
- **rn-components**: close dropdown menus when an item is pressed
- **jams**: make "Mute Participant" work before the track is attached
- **core**: rename the stored theme of communities from before OpenPeeps
- **deps**: re-point the js-yaml overrides to 3.15.3/4.3.3 (GHSA-2xrw-5p2q-h55j)
- **deps**: re-point the glob override to 15.0.20 (GHSA-c2rc-mfgr-7g6v et al.)
- **plugins**: prefer hybrid SSH KEX for git installs
- **rn-components**: open the photo library without a permission check
- **core**: report the post-reset migration run, not the pre-reset attempt
- **plugins**: resolve default plugin paths from the repo root
- **deps**: raise the minimatch override to 11.0.25 (GHSA-p9q2-3w37-w9wr)
- **core**: make member and group handles case-insensitive
- **deps**: move hono to 4.13.28 to fix GHSA-fchq-xxfc-3c5m

### Chores

- **deps**: record the #2543 merge-order outcome in the workspace note
- **deps**: pin es-toolkit 1.54.0 to fix GHSA-mc5p-3gj7-h877

## 2026-12-30

### Features

- **moderation**: notify moderators of report events (#146)
- **deps**: pin semver ReDoS remediation behind CI gates

### Bug Fixes

- **core**: stop conversation queries from scanning all posts
- **2459**: restore @-mention autocomplete in WYSIWYG composer
- **web**: show the boot splash in the right theme
- **react**: stop the page from reloading while a composer is open

### Documentation

- **agents**: exempt version-only bumps from the lockfile rule

### Chores

- **deps**: upgrade livekit-client from 2.19.2 to 2.26.3

## 2026-12-24

### Features

- **admin**: community subscription admin area
- **groups**: allow group handles to be changed when editing a group
- **react**: add key search filter to i18n customization screen
- **notifications**: notify the reporter when their report is resolved

### Bug Fixes

- **jobs**: update job ID format and add validation for job options
- **jams**: reconcile stuck recording HLS streams on worker boot
- **jams**: count human observers only in external session total
- **events**: keep recurring timed events on the event zone's wall clock
- **react**: center the Reveal-content overlay on the whole reported profile card
- **core**: rebuild reply audiences from thread membership
- **server**: surface the draft repost guard as 422 error.postNotPublished
- **deps**: override css-what to 8.1.0 to clear 3 moderate advisories
- **react**: sort translation key branches alphabetically in the admin i18n screen
- **core**: isolate failing schema migrations, report unapplied ones
- **core**: key 1:1 DM unread counts on the participant pair

### Documentation

- **deps**: record the #2498 re-verification in the css-what gate

### Tests

- **server,react**: address review round 7 — SSE parameters relay + prettier

### Chores

- **deps**: pin patched semver via pnpm overrides
- **deps**: move all pnpm overrides to package.json for consistent resolution

## 2026-12-10

### Bug Fixes

- **server**: decouple reply permission from post-creation capability
- **rn-components**: re-subscribe remote video that never paints a frame

## 2026-12-10

### Features

- **atproto**: write XRPC surface, JWT key rotation, and OAuth hardening
- **admin**: mask reported post/profile content in moderation queue
- **accounts**: self-delete account from Settings > Account (Web + RN)
- **sso**: add OIDC end_session support and OAuth logout callback
- **api**: one server error wire contract and a single conversion point
- **atproto**: add community-scoped AT Protocol adapter

### Bug Fixes

- **accounts**: let members delete their own account with password re-auth
- **api**: validate and default offset/limit on feed and range query params Feeds and search piped offset/limit straight into SQL LIMIT/OFFSET without bounds. A negative offset (e.g. ?offset=-5 on the events/jams feeds and the calendar range feed) coerced fine, reached Postgres, and 500'd — including for signed-out callers; limit=-1 on the range feed returned a short list instead of an error; offset=abc already 400'd because only the type was checked.
- **common**: decouple reply permission from post-creation capability
- **react**: standardize save button labels on "Save" across settings pages
- **roles**: include visibility scope in poll capability row labels
- **profiles**: return blocked error instead of 500 when following across a block
- **atproto**: harden DPoP proof validation
- **jams**: drop the request-join screen once a waiting-room jam ends
- **i18n**: correct "unresovled" typo and pluralize the unresolved-reports badge
- **rn-components**: pad the resource library card view
- **react**: confirm role updates, report sends, and group creation with toasts
- **roles**: align poll capability rows with the enforced question capability
- **roles**: grant admin core-local and gate the reply box on canReply
- **moderation**: gate report-resolution delete actions on caller capabilities
- **rn-components**: keep the record-audio sheet open when nested over the picker
- **events**: let co-organizers skip RSVP and start the jam (post-merge #383)
- **rn-components**: re-read useTracks when a remote camera subscribes mid-session
- **react**: lock the document scroll and center ?message= without scrollIntoView
- **react**: lock the document scroll so the app shell can never scroll
- **react**: scroll the conversation thread directly, not via scrollIntoView
- **rn-components**: keep retrying the first late screen share attach
- **react**: lock the app shell to the viewport so thread scroll stays contained

### Tests

- **atproto**: cover the identity and read XRPC surface

### Chores

- **deps**: patch glob@7.2.3 and glob@8.1.0 for GHSA-c6wh-w8c3-cv3g
- **deps**: bump mermaid from 12.3.0 to 12.4.1 in docs-site and platform/web
- **deps**: bump minimatch@>=7 override to 11.0.10
- **deps**: bump dompurify from 3.4.17 to 3.5.1
- **deps**: upgrade react-email to the consolidated react-email@6.x package
- **deps**: bump websocket-driver override to 0.8.3

## 2026-12-03

### Features

- **i18n**: localize front-end Zod field validation messages (2·E)
- **markdown**: default the composer to the rich editor, drop the mode switch
- **auth**: OpenPeeps as OIDC identity provider
- **markdown**: allow layout HTML in posts, sanitize Node/email HTML, declare AP source
- **events**: invite profiles as co-organizers
- **posts**: convert article slug support from plugin to core
- **errors**: shared localized API error mapper for auth flows
- **analytics**: track profile views
- **federation**: search for remote Fediverse identities
- **analytics**: add admin onboarding funnel (#1038)
- **federation**: implement Phase R remote mentions and edit/delete federation
- **analytics**: add Jam session and recording metrics to admin analytics
- **admin**: audit log of administrative actions
- **jams**: let hosts delete jam chat messages
- **posts**: add draft status for posts (published_at lifecycle)
- **federation**: follow any ActivityPub account by handle
- **posts**: republish public-group posts to the community feed (#654)
- **jams**: mirror the host spotlight into LiveKit room metadata
- **plugins**: add slug URL support for articles
- **welcome**: surface community federation and access status on /welcome
- **client**: surface SSE non-2xx failures as an API error, not a parse error
- **federation**: add per-host blocklist and core-federation-manage capability
- **markdown**: enhance markdown input components and localization updates
- **share**: add 'Share into group' and 'Send to conversation' targets
- **waiting-room**: implement participant reject
- **settings**: calendar feed link create/delete UI on web and RN
- **admin**: community reaction picker + removable default emojis
- **post**: record voice notes for statuses (up to 90s)
- **export**: async GDPR personal-data export with zip + one-time token
- **jams**: let moderators remove a participant and lift the ban (issue #303)
- **posts**: community-configurable post reactions
- **jams**: opt-in community jam broadcasts and group-scoped start alerts
- **jams**: toast moderators when someone joins the waiting room
- **profiles**: let members opt out of the community directory
- **events**: server-side ICS feed with per-profile subscription tokens
- **posts**: choose from a set of post reactions
- **notifications**: per-type filter for the notifications feed
- **jams**: stack jam banners through a shared container
- **profiles**: make new members auto-follow designated local accounts
- **share**: gate external share actions on public posts
- **skills**: add generated-at line to milestone stats
- **jams**: show observer presence indicator to participants
- **rn-components**: consolidate the mobile layout onto the web layout
- **skills**: link each needs-human gate to its milestone filter
- show post edit history on web and mobile
- **federation**: publish discoverable flag for opted-out profiles (Option 1)
- **theme**: add configurable Jam Lobby background image
- **resources**: single image per pick so the crop dialog always shows
- **i18n**: share 4+ strings under common keys without deleting aliases
- **rn-components**: make the Jam URL on the single event page tappable
- **theme**: preview light and dark mode colors with contrast check
- **skill**: drop the milestone stats table
- **skill**: split milestone burndown into four pipeline stages
- **skill**: add forgejo-first-issue skill for label-based issue picking
- **mcp**: extend community MCP to full member interactions
- **conversations**: enhance conversation creation with media attachments
- **posts**: playable video embeds for YouTube/Vimeo links
- **conversations**: allow reacting to DM messages
- **community**: bug report form link in side menu

### Bug Fixes

- **conversations**: keep both participants in 1:1 DM audience edges
- **deps**: bump ws override pins to patched versions (GHSA-37g9-w4hg-h9qr)
- **deps**: force faye-websocket's websocket-driver to patched 0.8.2
- **deps**: force cross-spawn to patched 7.1.2
- **events**: let co-organizers edit event details and manage the event menu
- **migrations**: apply pending schema migrations by hash, not journal timestamp
- **errors**: migrate web API error call sites to the shared mapper
- **react**: keep react-ui out of the React Native entry graph
- **react**: retire window.alert/confirm on web, use toast/in-app dialog
- **jams**: don't fail recording start when post-start steps fail
- **fetch-client**: omit undefined query params instead of sending "undefined"
- **react**: center the avatar disc as a block-level flex (issue #1666)
- **rn**: route jam lobby mic-probe fallback through apiErrorMessage
- **rn**: show server-specific messages in RN error toasts via apiErrorMessage
- **rn-components**: keep attendee count clear of participant avatars on the Live Jams card
- **rn-components**: use a fresh LiveKit Room per jam join
- **react**: contain conversation thread scrolling to the message pane
- **events**: hide "This event has ended." label while a Jam is in session
- **events**: use the rescheduled occurrence's location in ICS exports
- **groups**: use the i18n member-count plural in group headers and web card
- **rn-components**: remove duplicate profile block in DM view
- **rn-components**: size the reply-box avatar and separate it from the event tab bar
- **events**: render feed event cards in the viewer's display time zone
- **rn-components**: retry the first late screen share attach longer
- **deps**: update i18next to ^26.3.4 to fix GHSA-6jcc-5g8w-32mx DoS advisory
- **rn-components**: vertically center initials in avatar fallback tiles
- **rn-components**: contain DM conversation previews within the screen width (issue #2107)
- **push**: remove stale push subscriptions on logout
- **rn-components**: remount camera tile when a late mid-Jam camera track attaches
- **react**: single-line caption in member picker rows (issue #1666)
- **settings**: make notification save bar span full width on mobile
- **skills**: use plural milestone filter + per-mode milestone stats
- **profiles**: read auto-follow config fresh in worker once-queue handler
- **deps**: upgrade archiver from 7.0.1 to 8.0.0 in platform/core
- **deps**: upgrade firebase-admin from 13.10.0 to 14.5.1 in core
- **resources**: stop long category names overflowing cards, trees and breadcrumbs
- **rn-components**: stop clipping thread-reply author names in compact strips
- **rn-components**: keep avatar slot sized while media is loading (issue #1666)
- **server**: throw real 404s from jam, stream, recording and follow endpoints
- **deps**: override sdk-metrics to 2.12.0 to clear @opentelemetry/core 2.7.1
- **rn-components**: stop unread badges clipping in the RN app
- **rn-components**: keep dropdown menus inside the viewport
- **rn-components**: remount screen-share video a few times on late native attach
- **resources**: rename Add files button to Add file
- **rn-components**: avoid the keyboard in the jam chat drawer on both platforms
- **deps**: update mermaid to 12.3.0 (fixes katex advisory GHSA-238p-pmpm-9mq7)
- **auth**: show the welcome page as the first page shown after login
- **settings**: sticky save bar with unsaved-changes indicator on notification preferences
- **deps**: force postcss-selector-parser 6.1.5 via @tailwindcss/typography
- **rn-components**: re-render jam tiles when a remote video track swaps
- **rn-components**: keep jam chat above the soft keyboard
- **rn-components**: single-line picker rows with visible selection tint + a11y + SVG avatar (issue #1666)
- **conversations**: repair the archived conversations query (recursive CTE, text-cast joins)
- **events**: apply the active tab window to the calendar grid
- **analytics**: scope active members to live local profiles across card and series
- **composer**: keep typed text when switching composer type
- **deps**: refresh stale lockfile resolutions to patched transitive versions
- **rn**: keep action buttons on screen in overflow-prone rows
- **jams**: signed-out visitors stuck in waiting room
- **rn-components**: mount-gate ReactionsModal + RepostModal, fix i18n keys
- **skills**: stop the gate-link loop from clobbering the milestone API url
- **skills**: retry the milestone description write on transient HTTP errors
- **server,react,rn,core,common**: date-range event feed for the calendar (issue #2128)
- **posts**: count only visible text toward the 500-character note limit
- **rn-components**: attach the first late screen share by polling the stream
- **jams**: preserve pre-join mic state and surface mic failures in Jams
- **events**: filter past events on the Upcoming tab client-side
- **analytics**: show the report period once in the monthly analytics email
- **react,rn-components**: render event times in the viewer's time zone
- **deps**: bump firebase-admin to ^13.10.0 and force fast-xml-parser 5.12.1
- **deps**: remove @hono/node-server override pinning vulnerable 1.19.19
- **rn-components**: use localized audience/profile-picker titles for member selection
- **ci**: pre-push gates in AGENTS.md; fail-fast build; per-worker test DB
- **deps**: bump vite-plugin-dts to ^4.5.4 in greenscreen and react-ui
- **seo**: gate post meta on real capability checks; keep shells 200 + noindex
- **server**: block SSRF and bound url-preview fetches
- **resources**: injective keys for slash folder names; RN picker parity; blank path validation
- **rn-components**: give the poor-connection banner an opaque background
- **rn-components**: constrain ProfileCard bio layout to prevent button clipping
- **posts**: hide reactions from blocked/muted pairs in transformPost
- **core**: apply edgeFilter in relationsFrom and traverseRelation
- **settings**: indicate unsaved notification settings with a sticky save bar
- **rn-components**: gate resource download action on stable kind, not translated label
- **events**: reject end times before the start time in event forms
- **stats**: count needs-specs in the needs-human-intervention line
- **rn-components**: let attendees join a live jam from the event page
- **rn-components**: add setSearchParams to the native router adapter
- **resources**: make file downloads work cross-origin via Content-Disposition
- **resources**: persist library filters in the URL without breaking the tab hash
- **resources**: label the folder tree controls for assistive tech
- **dates**: tick UpdatingDate at minute boundaries instead of polling
- **i18n**: make the resource library count plural-aware
- **deps**: vitest 2.1.9 -> 4.1.12 to clear critical UI file-read and both tinypool criticals
- **deps**: in-range patch sweep to clear brace-expansion, js-yaml, minimatch, fast-uri, hono, joi, ws, qs advisories
- **deps**: force basic-ftp 6.2.6 tree-wide to clear remaining 3 advisories
- **deps**: bump @livekit/react-native-webrtc to 144.1.1
- **deps**: bump concurrently to 9.2.5 to clear shell-quote + lodash advisories
- **deps**: bump nodemailer to 10.5.0 and remove @types/nodemailer
- **deps**: force form-data 4.0.6 for jsdom instances in pnpm overrides
- **deps**: bump jsonpath to 1.3.0 in platform/server, force underscore 1.13.8 (#2068)
- **deps**: bump drizzle-orm to 0.45.4, clean up lockfile (fix #2008)
- **deps**: force node-forge 1.4.3 (latest 1.x) to clear the node-forge advisory backlog
- **deps**: force tar 7.5.22 in pnpm overrides to clear 12 advisories
- **deps**: force basic-ftp 5.3.1 for the get-uri instance in pnpm overrides
- **deps**: force protobufjs 7.6.6 in pnpm overrides
- **deps**: bump i18next-http-backend to 3.0.6 in react + rn-components
- **deps**: bump MCP SDK to server 2.4.0 + node 2.1.2 in platform/mcp
- **deps**: bump vite to 6.4.6 / 5.4.21 to clear 19 advisories
- **deps**: bump eslint to 10.14.0 to clear @humanfs/node advisory
- **deps**: force @google-cloud/storage>fast-xml-parser 4.5.7 to clear 5 advisories (1 critical)
- **deps**: bump zod to 4.6.7 (tree-wide override) to clear GHSA-mrhx-c7xc-m3w5
- **deps**: bump postcss to ^8.5.32 to clear 2 high + 2 moderate
- **deps**: bump vitest to 2.1.9 in six workspaces to clear critical RCE advisory GHSA-9crc-q9x8-hgqq
- **skill**: skip null timeline entries in milestone generate-stats
- **deps**: bump deepmerge-ts to 8.0.2 in core, cli, worker
- **deps**: force @types/request>form-data 2.5.6 to clear 2 advisories
- **deps**: force websocket-driver 0.7.5 to clear 2 advisories (1 critical, 1 moderate)
- **deps**: remove unused validator from platform/client to clear 2 advisories
- **deps**: bump sharp to 0.35.5 in core + server
- **deps**: force proxy-addr 2.0.8 in pnpm overrides
- **deps**: bump handlebars to 4.7.10
- **events**: preserve the event timezone in generated ICS files
- **previews**: prefer og:* metadata in link previews
- **deps**: bump react-router-dom to 7.18.5 to clear 2 high + 3 moderate
- **react, rn-components**: post-signup email verification reminder
- **conversations**: treat only replies that exclude their author as conversation leaves
- **jams**: warn before closing the tab while in a jam
- **deps**: bump undici to 7.30.2 via tree-wide override
- **admin**: search invites by invited member name or handle
- **roles**: prevent duplicate role assignments for a profile
- **posts**: reject replies to deleted posts

### Refactoring

- **rn-components**: migrate voice-note audio from audio-recorder-player to nitro-sound
- **i18n**: consolidate same-feature duplicate keys with divergent hierarchies (pass 3)
- **participant**: replace parseParticipantMetadata with participantTileProfile for improved profile handling

### Documentation

- **agents**: mandate PUT-by-id label replace-all in the in-progress protocol
- **deps**: name issue #2267 in the @sentry/node remediation posture note
- **agents**: add terminal discipline rules to prevent stuck runs
- **agents**: document worktree install rules for dependency changes
- **flow**: let review push test/doc/quality/dependency-only rounds straight back to implement
- **agents**: require a CI-fix loop — a run never finishes with red CI
- **agents**: require terse action comments and label-change explanations
- **skill**: add pre-existing-error verification guidance to openpeeps-pr-rebase
- **flow**: route RN-only merges to flow/waiting-for-app-build
- define the simplified issue flow in AGENTS.md
- codify org-level and issue-flow label rules in AGENTS.md

### Tests

- **rn-components**: pin FeedEvent flex roles inside the DM wrapper stack

### CI/CD

- **arm64**: skip the arm64 bake on same-commit re-runs when :SHA-arm64 exists
- **publish**: run the npm drift guard pre-merge in merge-gate
- **docker**: build arm64 app images on release refs and assemble multi-arch tags

### Chores

- **deps**: force terser to patched 5.51.4 (GHSA-6jpm-p5cq-9q44)
- **ui**: document silent catch swallows and add a no-empty guard
- **core**: replace fluent-ffmpeg with an explicit spawn wrapper
- **deps**: drop deprecated unused text-encoding from rn-components
- **deps**: bump bcrypt to 6.0.0 and remove the tree-wide tar override
- **deps**: pin @grpc/grpc-js 1.14.7 tree-wide to cover the ~1.9.0 firestore edge
- **deps**: bump sucrase to 3.35.1 to drop the vulnerable glob path (GHSA-3g3m-2fjr-6pw4)
- **deps**: remove unused google-auth-library devDependency from platform/core
- **rn-components**: ship the merged #2147 push-logout fix (react/rn-components/common/fetch-client) + drift guard
- **rn-components**: publish the #1808 mid-Jam camera fix
- **rn-components**: bump version to 0.28.0
- **deps**: override glob 9/10 to 14.0.6 (GHSA-3g3m-2fjr-6pw4)
- **deps**: upgrade @sentry/node from 9.13.0 to 10.78.0 to resolve opentelemetry vulnerabilities
- **deps**: upgrade bullmq 5.34.7 to 5.81.5 and override uuid to 11.1.1
- **deps**: override esbuild to 0.25.12 in the @esbuild-kit chain
- **deps**: replace extract-zip with node-stream-zip for backup restore
- **deps**: force minimatch 11.0.9 for all >=7 consumers
- **deps**: update @release-it/conventional-changelog to 12.0.2 in rn-components
- **deps**: add override for @hono/node-server to 1.19.19
- **deps**: update drizzle-kit to 0.31.11 in core
- **agents**: catch recurring review findings in the implementation round
- **deps**: update i18next-http-backend to 4.0.10 in react and rn-components
- **deps**: update ical-generator to ^11.1.3 and force moment 2.31.0 tree-wide
- **skill**: stats-only milestone skill; drop find-ready-to-test + rename
- remove __pycache__ .pyc files and ignore them
- **skill**: scale burndown bars to max count, mark ideal in-bar
- **deps**: wave-3 transitive security override batch
- **pnpm**: force shell-quote 1.12.0 tree-wide to clear 2 critical advisories
- **deps**: remove redundant pnpm overrides and pin dompurify (fix #2025)
- **pnpm**: force fast-jwt 6.3.6 override to clear multiple advisories (3 critical)
- **deps**: remove unused turbo devDependency from rn-components

## 2026-11-23

- No changes

## 2026-11-05

### Features

- **skills**: parameterize milestone triage scripts (milestone id + token)
- **events**: add role-based event creation restrictions and localization updates
- **conversations**: implement direct message search functionality
- **skills**: add milestone triage skill with burndown chart
- **groups**: enhance group visibility filters for profiles
- **admin**: add Access page for open signups and public content
- **posts**: announce community-wide articles and events
- **groups**: implement group creation capability based on user roles
- **resources**: aggregate group resources in top-level library
- **markdown**: unify abbreviated markdown previews
- **tooltip**: implement portal for tooltip content to prevent overlap with sidebar
- **navigation**: enhance mobile navigation with tooltips and improved accessibility
- **rsvp**: enhance RSVP functionality with event end validation and localization updates
- **welcome**: add welcome page functionality and localization updates
- **invite-links**: add update functionality for invite links with localization updates
- **posts**: play inline audio and video only as the sole attachment
- add occurrenceForJamStart function and related tests
- **share**: enhance sharing functionality with new translations and UI updates
- **lint**: upgrade to ESLint 10 and TypeScript 6, fix lint, prettier, type, and CI errors
- **livekit**: implement LiveKit diagnostics and enhance related components
- **waitlist**: implement waitlist functionality for events
- **forbidden-handles**: implement additional forbidden usernames feature
- **posts**: export event RSVPs as CSV
- **admin**: add media management endpoints and UI
- **conversations**: merge 1:1 conversations at display time
- **media**: add PDF and office document preview thumbnails
- **core**: add daily log retention job with configurable thresholds
- **notifications**: enhance jam moderator notifications with event updates
- **notifications**: add group notification settings and update related components
- **notifications**: refactor new group post notification logic
- **i18n**: add event title and subject for new group posts in email notifications
- **group**: enhance group section handling and sharing functionality
- **resources**: add resource post type and library
- **resources**: add resource post type and library
- **markdown**: unify HTML sanitization and iframe containment across web & RN
- **react**: harmonize avatar colors, ProfileCard API, migrate PostMenu/ShareMenu, fix occurrence URL handling
- **react**: harmonize web and rn-components component APIs
- **rn-components**: unify native pages onto RootLayout and AuthLayout
- **rn-components**: match native look and feel to web
- **rn-components**: match web side menu and plus buttons
- **rn-components**: align native compose and feed with web
- **eventCalendar**: implement recurring event handling in agenda
- **libraries**: ship packages as standard RN and web libraries
- **event**: enhance RSVP functionality with new occurrence handling
- **seo**: make public communities discoverable to search crawlers
- **rn**: mirror the web UI in the native component library
- **jams**: add speaker view and host spotlight
- **jams**: implement room reclamation logic for egress-only rooms
- **roles**: default roles history, adoption and rebase for customized roles
- **capabilities**: add roles and relations capability matrices and custom role creation
- **media**: enhance audio handling and waveform generation
- **account**: add user-facing export of account data
- **events**: introduce EventsView component for enhanced event display
- **rsvp**: implement RSVP cancellation handling and notifications
- **conversations**: allow leaving DM threads
- **media**: implement media upload size configuration
- **notification**: enhance new group post notifications for reposts
- **hashtags**: allow following hashtags for personal feed inclusion
- **profile**: use initials as default avatar instead of PNG
- **tests**: enhance Explore page tests and add data-testid for results
- **docs**: add back-end plugin development guide and update sidebar
- **docs**: add front-end plugin section to sidebar and documentation
- **admin**: add user activity summary detail view for members
- **article**: add minutes-to-read estimate for articles
- **analytics**: add verified vs unverified member metrics
- **admin**: add sorting to members screen
- **federation**: add public ActivityPub data model
- **pwa**: enhance stale app reload behavior and integrate jam room checks
- **markdown**: add markdownPlainText utility function and integrate into various components
- **plugins**: persist installed plugins via self-heal and backups
- **jams**: implement sorting of participants by raised hand timestamp
- **skill**: add openpeeps-pr-tea skill for tea CLI PR workflow
- **jams**: extend max recording duration to 2 hours
- **recordings**: enhance access control and user feedback for jam recordings
- **auth**: add invite link expiration handling and error messaging
- **polls**: add poll end functionality and notifications
- **conversations**: integrate OpenpeepsMarkdownInput for message composition
- **events**: add RSVP scope chooser for recurring dates
- **profile**: add activity summary feature to profiles
- **filters**: treat open-ended events as one hour when current
- **sso**: add GitHub OIDC extensions and dedicated admin page
- **posts**: use compact strips for threaded feed replies
- **profiles**: add directed profile blocking
- **groups**: enhance member search functionality and localization
- **posts**: show newest descendants in threaded feed preview
- **attendance**: add export functionality for jam attendees
- **event-time**: add timezone handling and formatting utilities
- **plugins**: support private install credentials
- **conversations**: replace text area with OpenpeepsMarkdownInput for message input
- **posts**: switchable threaded and linear feeds
- **admin**: show host memory and CPU on overview
- **admin**: show media folder size and 24h job counts on overview
- **cleanup**: remove unused Mastodon API compatibility types
- **admin**: add uptime, media disk, and analytics cards to overview
- **profiles**: add roles support to public profiles and enhance profile display
- **markdown**: enhance table styling for better readability
- **pwa**: enhance PwaProvider and service worker registration
- **docs**: integrate Mermaid for architecture diagrams and enhance styling
- **timezone**: add timezone support across various components and configurations
- **profiles**: add functionality to pin and unpin posts on user profiles
- **accessibility**: enhance button and component accessibility
- **PostPreview**: add PostInfoHeader to enhance post preview display
- **jams**: enhance error handling and logging for LiveKit interactions
- **arango-migrate**: ship a cutover image and fix baseline restore
- **push-notifications**: enhance push subscription handling and deduplication
- **post**: add group link on post detail Show the group name as a link in the post detail header so a single post includes a path back to its group. Update i18n and the UI test to target the first matching group link.
- **events**: add time zone support to event handling
- **emails**: enhance email layout with markdown support
- **sidebar**: add About link for public communities
- **cache**: add clearProfileCache function and update follow/unfollow logic
- **i18n**: add documentation search localization and enhance DocEntry structure
- **markdown**: enhance mention handling in markdown processing
- **badge**: introduce formatBadgeCount function for consistent unread count display
- **invites**: add QR codes with community logo for invite links
- **i18n**: add Markdown help text and update documentation
- **notifications**: integrate cached notifications marking functionality
- **cli**: add namespace option to config command
- **events**: add CalDAV-shaped recurring events
- **groups**: add owner role and template-based capability presets
- **sso**: add SSO login URL handling and related utilities
- **backups**: restore into a schema version then migrate forward
- **polls**: implement poll option length validation and UI feedback
- **groups**: enhance group form validation and error handling
- **core**: record createdAt in backup metadata
- **server**: expose lastAccessed from latest post view
- **ui**: standardise dialog cancel and action footer
- **plugins**: theme contract, live reload, and admin install for plugins
- **ui**: show signed-in status on auth layout pages
- **jams**: stream jam A/V to StreamYard over RTMP
- **archive**: introduce ArangoDB cutover tooling and update documentation
- **posts**: embed capped reposter list on posts
- **analytics**: add per-graph CSV, DAU/MAU, and anonymous click tracking
- **mcp**: add community and ops MCP endpoints
- **profiles**: enhance profiles endpoint with session event handling
- **react-ui**: add selectable OFL community theme fonts
- **poll**: add resolvePollOptionContents function and integrate into post forms
- **examples**: add multi-version component gallery site
- **react-ui**: straighten component framework and Figma tokens
- **plugins**: move example plugin to examples/, gate by root package.json
- **docs**: add multi-version docs.openpeeps.org static site
- **react**: streamline profile selection into shared modal
- **perf**: add live and offline performance profiling
- **db**: add migration command and enhance schema readiness checks
- **plugins**: route registration, config endpoint, frontend registry and example
- **analytics**: add rollup-based admin analytics platform
- **config**: update Sentry configuration and documentation for clarity
- **push**: add warning for Brave browser users regarding push notifications
- **jams**: stamp instanceDomain on LiveKit room create
- **auth**: allow capability-scoped register when sign-ups are closed
- **react-native**: enhance unread message and post tracking features
- **core**: add SERVER_MAX_PROFILES cap for non-deleted profiles
- **web**: responsive unread indicators and push notification badge sync
- **db**: migrate OpenPeeps from ArangoDB to PostgreSQL
- **react-ui**: replace loading text with LoadingSpinner animation
- **post**: integrate Popover component for mentions in markdown input
- **auth**: add email validation endpoint and update ValidateEmail component
- **recordings**: add delete recording functionality
- **events**: implement event capacity
- **web**: migrate in-app docs to React web with build-time markdown
- **admin**: add downloadable members CSV export (#88) Add admin members list CSV download with profile data from the profile cache and batch activity stats via membersExportMapping. API lives in platform/server; React admin UI gets a download button. Document platform/app and platform/svelte as deprecated in AGENTS.md.
- **posts**: add optional jam recording download and reply
- **events**: email an .ics file when a member RSVPs yes/maybe
- **react**: close low-severity Svelte UI parity gaps + i18n reconciliation
- **react**: close medium-severity Svelte UI parity gaps (M1–M54)
- **react**: close high-severity Svelte UI parity gaps (H1–H27)
- **react**: align banner and event image upload with Svelte UI
- **admin**: gate admin menu and routes by role capabilities (#629)
- **react**: align image upload and markdown editing with Svelte
- add OIDC SSO provider support
- **media**: Create better video preview
- **invite-links**: implement group membership validation for invite links
- **admin**: gate administration menu items by role capabilities Replace the bogus check for a non-existent `admin` capability with a shared adminSections map (path + required capabilities per item). Show the Administration parent when any section is visible; render only sections the profile is allowed to access.
- **search**: include attachment alt text and filenames in post search
- **debug**: add debug egress logging and capture scripts for LiveKit sessions
- **theme, modal**: enhance BaseSheet and DateSheet components with theme variables and improve DateTimePicker styling
- **react, react-native**: update versions and add VOD streaming support with new utility functions
- **notification**: add Rsvp type to notification component and types export
- **profile, navigation**: removing local image calss
- **backups**: enhance backup and restore functionality with timeout handling and validation checks
- **auth, group**: add member-only post visibility check and enhance capabilities for group members
- **api-keys**: Implement the possibility for personal and service access total
- **event**: implement dynamic event visibility labels in FullEvent component for React Native and Svelte
- **image-input**: enhance ImageInput component with aspect ratio cropping functionality
- **media**: implement upload progress tracking for media attachment              implement streaming API for video on demand
- **PostMenu**: implement bookmark functionality with loading state and dropdown menu integration

### Bug Fixes

- **rn-components**: remount jam video view when camera track changes
- **posts**: refuse to announce private posts
- **deps**: bump dompurify to 3.4.17 and i18next-fs-backend to 2.6.6
- **i18n**: add missing strings on the group page
- **markdown-input**: use useLayoutEffect to manage preview state
- **rn**: scale avatar fallback content with the requested size
- **media**: rasterize PDF previews with poppler's pdftoppm
- **rn**: keep the message composer above the keyboard on Android
- **rn**: make the notification settings sheet scrollable to reach Save
- **posts**: keep the delete button reachable on tall posts
- **posts**: show audio waveform previews on note attachments
- **resources**: show file name and extension on the resource page
- **composer**: keep typed text when switching note to poll
- **events**: label external events as External Event in list cards
- **media**: decode HEIC uploads via ImageMagick for thumbnails
- **api**: return a meaningful error when a member creates a non-group resource
- **resources**: hide Add files after first pick for non-gallery resources
- **api**: return 409 when changing email to one already in use
- **admin**: render community config card descriptions as markdown
- **markdown**: read RN markdown link href from node attributes
- **resources**: generate and show audio waveform thumbnails
- **resources**: limit multi-file upload to gallery resources
- **notifications**: render resource posts in notification emails
- **resources**: make resource hashtags clickable
- **resources**: show resource description once on the post detail page
- **media**: convert images to webp, validate pdfs, reject invalid image uploads
- **resources**: validate resource drafts before create
- **ui**: enhance event rendering for email previews
- **api**: improve handle validation in updateProfileRequestSchema
- **rn**: make notifications tappable to open posts
- **federation**: add Create inbox handler and switch to Traefik ACME
- **i18n**: fix copy issues, restore br tags, highlight external links
- **ui**: fix small onboarding and UI issues including markdown description rendering
- **resources**: prevent blank page when resource post data is missing
- **blocks**: return blocked error instead of 500/missing-capabilities
- **polls**: validate poll votes server-side before accepting
- **conversations**: return 404 for non-UUID conversation ids instead of 500
- **analytics**: bump cache version to invalidate stale entries missing resource field
- **accounts**: return 409 when updating email to one already in use
- **profiles**: label deleted profiles during hydration
- **jams**: drop late microphone audio before Chromium speeds it up
- **i18n**: add missing posts.menu.title translation
- **rn-components**: make resources clickable and viewable in resource library and list
- **ci**: detect publishable packages by comparing versions with npm
- **ci**: use resolvable actions/checkout ref (releases/v6 branch)
- **ci**: use actions/checkout SHA without v-prefix in publish-packages
- **ci**: decouple npm publish from Docker image build
- **ci**: skip prepublishOnly scripts in publish-packages
- **ci**: copy scripts/ dir for publish, skip tests on release branches
- **ci**: don't gate publish-packages on publish-gate
- **ci**: revert pnpm store cache, keep task graph + COPY optimizations
- **posts**: stop reactions from bumping lastActivityAt and reordering feed
- **ci**: include Dockerfile hash in BuildKit registry cache tag
- **ci**: pin BuildKit registry cache to lockfile hash
- **rn-components**: render SVG media in native
- **rn-components**: allow same-origin iframe navigations in WebView
- **rn-components**: render desktop jam footer on wide screens like web
- **rn-components**: render standalone routes full screen like web
- **jams**: fix recording control labels and indicator, add elapsed time
- **rn-components**: show community logo on iPad in light and dark mode
- **server**: align hashtag follow route segment with tag param
- **rn-components**: show recordings in RN like web version
- **ci**: keep per-commit VERSION out of the Docker build cache
- **jams**: align Start JAM button with web across event page and cards
- **rn-components**: fix Pressable crash from Button style prop
- **markdown, rn-components**: restore embedded iframe support after sandboxing
- **rn-components**: apply theme border radius via inline style
- **rn-components**: align direct messages view with web and add i18n defaults
- **rn-components**: align conversation UI with web parity
- **rn-components**: align conversation UI with web parity
- **rn-components**: move useSetPageHeader before early return in ConversationShow
- **dm**: align direct messages visual parity between web and RN
- **rn-components**: play hand-raise sound in native jam call
- **react-ui**: export AlertDialog and Sheet from ui barrel
- **rn-components**: stop page-chrome infinite update loops
- **rn-components**: remove create post from side menu
- **react**: refresh auth scopes on React Native
- **ci**: do not cancel in-progress workflows on main
- **rn-components**: rewrite ~/ imports to relative paths and gate publishes
- **jams**: retry livekit health probe before disabling jams
- **rn-components**: import Feed from barrel to match siblings
- **admin**: make theme color swatch chip circular
- **admin**: add loading spinner to Members page while fetching profiles
- **jams**: mobile screen-share layout keeps shared screen readable with many participants
- **admin**: update navigation action in MemberDetail to include section parameter
- **jams**: fix mobile scrolling, chat close button, and speaker-stage controls
- **notifications**: add poll notification emails
- **notifications**: add host rsvp notification emails
- **hashtags**: stop the hashtag page update loop
- **events**: hide full occurrence from rsvp scope choices
- **authz**: require service identity for jam/post service checks
- **jams**: hide event date line in live jams list
- **gallery**: add followedHashtags to ProfileWithMeta fixture
- **posts**: allow anonymous access to posts in public groups
- **plugins**: fix auth response typing and dev asset proxy
- **email**: use repost-specific i18n key in email notification
- **jams**: enforce RSVP capacity for live recurring events
- **i18n**: complete German translations and always enforce locale parity gate
- **email**: indicate repost in new group post notification
- **i18n**: add 242 missing German translations and a CI parity gate
- **search**: exclude guest profiles from profile search results
- **theme**: replace direct Tailwind colors with semantic theme tokens
- **analytics**: exclude guest profiles from total member counts
- **theme**: improve dark mode contrast for tertiary and error colors
- **ui**: stretch the desktop sidebar to the full content height
- **event**: update profile link format in FullEvent component
- **core**: include replies in group unread post count
- **jams**: add confirmation prompt before stopping recording
- **admin**: add outline to theme color swatches
- **jams**: raise recording S3 upload cap to 20GiB
- **jams**: keep stopped recordings uploadable after a new start
- **conversations**: open a participant list modal from abbreviated handles
- **profiles**: allow guest profile pages when publicContent is enabled
- **gallery**: type ProfileWithMeta block id lists
- **react**: type profile block hooks
- **jams**: keep recording parts on upload failure
- **api**: stabilize /server/info on a 10-minute bucket
- **api**: restore theme root fields for old mobile clients
- **notifications**: unique newProfile recipients by profile id
- **i18n**: update logo upload text for dark theme in German and English locales
- **groups**: backfill membership roles on legacy user_groups edges
- **cli**: close Redis so backup create and restore can exit
- **cli**: close Postgres so backup restore can exit
- **posts**: break thread rail between top-level replies
- **arango-migrate**: preserve repeated post impressions
- **ui**: restore LoadingSpinner rotation accent
- **jams**: stop reconnects from restarting an ended jam
- **admin**: restore SSO configuration field labels
- **docs**: clarify navigation and version
- **react-native**: keep event audience picker open
- **ui**: style welcome page links
- **docs**: use active theme logo
- **admin**: label typography theme modes
- **events**: surface My Events in header
- **ui**: show date icons in dark mode
- **profile**: update handle conflict message and enhance error handling
- **jams**: update error handling and localization for unavailable jams
- **invites**: initialize slug state with random string for unique invite links
- **i18n**: interpolate profile name in hostedBy field
- **jams**: use one LiveKit room per event
- **profile**: enhance profile field rendering with links
- **events**: show one upcoming row per recurring event
- **migrate**: enhance migration tests and ensure journal integrity
- **i18n**: use profile settings as language source of truth
- **notifications**: interpolate profile name on new-profile notices
- **ui**: center wrapping button labels on mobile
- **ui**: show notification unread badge in mobile nav
- **web**: prefer light logo for OG and drop unused theme fields
- **jams**: stop guest sessions from refreshing and noisy HTTP calls
- **analytics**: exclude guests from recent signups and use theme chart colors
- **jams**: let guests read profiles for public jam chat
- **admin**: reload page after plugin reload
- **posts**: allow repeated post_seen impression rows
- **analytics**: improve error handling and type safety in cache functions
- **jams**: use plural jams resource type in auth scopes
- **core**: rewrite post and group media hosts on backup restore
- **posts**: preserve group visibility when switching to article
- **jams**: do not rejoin after an intentional leave
- **ui**: link profiles in the post reactions popup
- **ui**: grey out post actions the viewer cannot use
- **i18n**: add missing DE translations for #1240
- **deps**: pin RN host versions and bump react 0.2.5 / rn-components 0.3.1
- **analytics**: brand the analytics PDF with the community name
- **poll**: mark the clicked poll option as selected
- **ui**: keep analytics metric values inside the card
- **analytics**: hide DMs and private-group posts from top posts
- **posts**: count and mark unseen reposts by the wrapper row
- **posts**: show tombstones for deleted authors and parents
- **posts**: mark group unread with the same SQL as the badge
- **posts**: exclude deleted authors from unseen counts
- **perf**: speed up inbox unseen counts and conversation APIs
- **tests**: resolve restore-fixture paths from tests or repo root
- **config**: reject empty community profile field keys
- **moderation**: keep reports usable for owners and deleted reporters
- **react-native**: clean up imports and improve Footer component
- **jams**: hide fullscreen when the API is unavailable
- **react-native**: cache hashed media images indefinitely
- **posts**: keep direct jam replies visible in DMs
- **posts**: close media gallery without navigating to the post
- **posts**: mark selected visibility with a primary border
- **admin**: use default variant for community theme save button
- **settings**: use ConfigMenuButton on notification settings
- **settings**: use default variant for theme save button
- **profiles**: drop duplicate following/followers page heading
- **ui**: make SVG avatars fill the circular crop
- **roles**: return updated role so capability save shows success
- **groups**: span group card hover across the full row
- **examples**: build gallery workspace deps including i18n
- **backups**: repoint restored URLs to the full server origin
- **posts**: show full image instead of preview in gallery
- **jams**: reconnect admitted guests after mobile idle disconnect
- **jams**: fix mobile jam menu contrast and footer overlap in dark mode
- **profiles**: clarify invalid handle errors on profile save
- **security**: harden LiveKit egress S3 receiver
- **jams**: stop orphan LiveKit rooms from staying Live
- **i18n**: move event location labels into locale file
- **form**: update HeaderAvatarInput to handle null values for header and avatar changes
- **groups**: stop plus-button jitter on short group feeds
- **posts**: coerce group-linked posts to visibility group
- **ui**: theme audience search input for dark mode
- **jams**: keep observer service JWTs from redirecting to login
- **emails**: restore jam-started notification body for event posts
- **jams**: keep jam recording edge ids aligned with row keys
- **jams**: restore jam recording updates on Postgres edges
- **server**: log Riddl internal errors at error level
- **push**: clear mismatched VAPID subscriptions before resubscribe
- **email**: remove unused renderHostBaseUrl
- **web**: inject community name into SPA Open Graph meta
- **config**: merge admin config PATCH instead of replacing
- **cli**: short-circuit opc JWT secret mint without loading core
- **jams**: restore default LiveKit test SFU URL
- **posts**: load and anonymize deleted authors so DMs open
- **admin**: add role-gated endpoint for deleting groups
- **framework**: update privacy policy text
- **core**: omit empty strings from stored config overrides
- **react**: stop push toggle hang and surface clear errors
- **core**: build post filters with Drizzle queries
- **react**: refresh JWTs earlier and redirect when session ends
- **config**: merge partial config updates instead of replacing them
- **core**: pin @types/node and align workspace on zod 4.4.3
- **react**: update PWA navigation handling and add new utility functions
- **core**: update conversation leaves mapping to sort by creation date
- **core**: stop concurrent migrators from dropping schema mid-import
- **core**: heal incomplete Postgres schema after public wipe
- **core**: remigrate after wipe that left drizzle journal
- **core**: normalize UUID case during Arango→Postgres import
- **core**: validate Arango migrate against post-import counts
- **core**: coerce legacy edge ids and keep failed migrate idle
- **events**: enhance event location resolution and refactor ICS generation
- **core**: harden Arango→Postgres automigration for hashtags
- **jams**: update JamFooter component styling for improved visibility
- **web**: put admin API keys under RootLayout
- **react**: updated various components to improve UX
- **post**: fixed  pinned post refetch
- **cleanup**: removed old skeleton theme files
- **HeaderAvatarInput**: add specsText for cover image description
- **form**: enhance FormInput checkbox to support children rendering
- **profiles**: enforce displayName max length on registration
- **poll**: fix undo vote and prevent feed navigation
- **community-favicons**: update button variant for improved UI consistency
- **groups**: restore add-member UI on members and create pages
- **pwa**: restore community favicons and dynamic manifest
- **conversations**: update input class for improved focus visibility
- **group-member-card**: enable navigation to member profile on press
- **web**: update sidebar navigation to include overview link
- **input**: update checkbox styling for improved usability
- **notifications**: guard newGroupPost and isolate render failures
- **jams**: make record button clearly indicate recording state
- **i18n**: enhance i18n initialization by creating a new instance and updating the I18nProvider to accept the instance; improve interpolation settings
- **context**: replace useEffect with useLayoutEffect in OpenpeepsContextProvider for improved layout handling; add useSetPageHeader in JamEvent for dynamic page title management
- **markdown**: open external links in a new tab
- **jams**: update recording titles
- **post-form**: add autoFocus prop to PostForm and enhance ReplyPost scrolling behavior
- **events**: update class names for event status indicators
- **jams**: streamline JamRoom component logic for capacity and auto RSVP handling
- **auth**: update privacy policy link fallback logic
- **jams**: add hand raise sound notification for participants
- **notifications**: pass FCM project ID and log each push attempt
- **react**: backport stable notification fixes
- **admin**: improve members CSV export feedback (#88)
- **groups**: allow moderator as a group membership role
- **react**: use react-ui UpdatingDate for date and time
- **backups**: stream downloads via /backups route
- **jams**: sync LiveKit theme with app light/dark mode
- **web**: show login error toast on first failed attempt
- **react**: show group name on group join notifications (#878)
- **client**: fixed backup download functionality
- **notifications**: navigate push taps to the correct group (#867)
- **i18n**: add direct message notification strings for settings
- **react-native**: iOS media pick, document sheet, and PDF preview
- **react-native**: attachment upload, preview remove, and iOS file handling
- **react-native**: guard useHasAuthToken for RN and notify credential changes
- **react**: add react-native entry and isolate LiveKit CSS from RN bundles
- **admin**: shorten logs filter placeholder and drop duplicate logs nav (#601)
- **jams**: reduce console errors when starting a jam (#821)
- **reports**: load reported posts for admin moderation (#835)
- **groups**: remove moderator role from group role selection
- **media**: always include full-res HLS variant for VOD transcoding
- **posts**: grant read scope for public post detail access
- **react**: improve video attachment previews
- **react**: enhance layout responsiveness in FeedPost and modals
- **groups**: use admin labels for posting permission radios
- **react**: update JamCallParticipant styles for improved visibility
- **react**: use profile selector for jam moderators on event form
- **react**: simplify DialogFooter components across multiple modals
- **navigation**: streamline logout action in LogoutRow component
- **react**: make event visibility selector look clickable
- **react**: keep page header actions after navigation
- **navigation**: unify sidebar nav link active styles
- **hashtags**: normalize hashtag case for consistency
- **react**: added Inter font and update styles
- **jams**: repair recording start button
- **react**: use modal for moderator jam leave/close choice
- **admin**: double community markdown field limit to 10000 (#773)
- **ci**: install pnpm in runtime image for package publishing
- **react-native**: send mark-all-seen request when clearing notification badge
- **groups**: exclude instance roles from group post capabilities
- **groups**: scope per-group capabilities to group relationship only
- **invites**: show target groups on admin invite links
- **react-native**: use system photo picker instead of camera roll
- **media**: crop header banners to aspect ratio, cap at 800px, use 3:1 covers
- **notifications**: moving push notifications into a worker thread
- **search**: index array fields for post and profile search-alias views
- **Auth**: update layout structure
- **capabilities**: standardize backup capabilities on plural core-backups-*
- **repo**: remove accidental .worktrees submodule from git index
- **core**: fix anonymous community feed when publicContent is enabled
- **react**: fix refresh logic for react native
- **cleanup**: Replaces AllPeeP logos with OpenPeeps logos.
- **GroupPageHeader**: adjust header image styling for improved layout
- **sidebar**: close drawer on MenuItem link click for improved navigation experience
- **conversations**: stop mutating state inside derived avatar layout
- **backups**: Prevent unzip pipe deadlock during large backup restore
- **backups**: Fix restore of very large backups
- **service-worker**: improve notification click handling to support dynamic URLs and enhance navigation logic
- **MediaPreview**: enhance image and document rendering logic in MediaPreview component
- **groups**: correct profile reference in RemoveAdminPrivileges modal
- **MediaPreview**: change XIcon color from white to foreground for better visibility
- **logs**: update timestamp format to UTC in logs diagnostics
- **email**: improve error handling in SMTP test email functionality
- **OpenPeepsMarkdown**: enhance link handling with newTab option and internal link detection
- **workflows**: update job dependencies in build.yaml
- **ConfigCommunityFavIcons**: remove mobile icon handling from community configuration
- **react-native**: fixing send icon positioning
- **react-native**: update version to 0.2.6 and adjust PostActions text based on post type

### Performance

- **posts**: filter my feed before hydration
- **posts**: speed up post context with CTE and lean mapping

### Refactoring

- **PostActions**: enhance button interactivity and styling
- **emails**: restructure props in AnalyticsMonthlyReport component
- **eventRecurrence**: update listRsvpOccurrences to include ongoing occurrences and adjust time horizon
- **i18n**: remove light and dark theme options from community settings localization
- **jam**: disable screen sharing functionality across components
- **configuration**: enhance default value handling in ConfigurationList
- **animations**: optimize animated emoji behavior and cleanup
- **analytics**: update active members calculation and descriptions
- **ConfigEditor**: reload page after successful config update
- **poll**: improve layout and structure of PollContent component
- **loaders**: replace LoadingIcon with LoadingSpinner and update documentation
- **poll**: improve poll option rendering and voting display
- **analytics**: enhance chart and table components for better responsiveness
- **BREAKING**: **rn-components**: publish as @openpeepshq/rn-components
- **react-native**: bug fix
- **jams**: enhance layout responsiveness and structure
- update role attributes and semantic elements across components
- **ProfileEventRelationship**: simplify badge rendering logic and integrate Badge component
- retire SvelteKit and allpeep port residue
- **notifications**: update jam moderator email and notification links
- **groups**: simplify conditional rendering for group actions
- **CardEvent**: update link structure and improve accessibility
- **push**: split PushSubscriptionData and PushSubscription schemas PushSubscriptionData is the create payload without id; pushSubscriptionSchema uses modelSchema per variant for API responses. Removes the separate create schema introduced in the prior fix.
- **FullEvent**: removed unnecessary border class
- Move app from svelte-kit to react and riddl
- **debug**: remove debug egress logging and capture scripts for LiveKit sessions
- **tab-screens-header**: improve layout
- **notifications**: update styling for push-enabled devices and delete modal for improved UI consistency
- **post-menu**: update bookmarking logic to handle reposts correctly
- **notifications**: enhance notification handling and badge management
- **jams**: wrap display name in ThemedView for improved styling
- **message-card**: comment out reaction handling code and button component
- **participant-view**: simplify layout and styling for video and avatar components
- **svelte**: updated log page to show absolute date

### Documentation

- **agents**: add openpeeps-pr-rebase skill
- **admin**: add roles and capabilities documentation
- **tests**: update UI test plans and README with new event features
- add one-PR-per-fix requirement to AGENTS.md and PR readiness skill
- **planning**: refresh the roadmap timeline
- **agents**: improve PR creation skill with tea CLI fixes
- **agents**: add agent working rules and changelog convention
- **mcp**: document community and ops MCP usage
- **admin**: add theming and messaging sections
- **agents**: stop hardcoding author in commit workflow
- **releases**: add 19 Aug and 26 Aug narrative notes
- **releases**: add narrative notes and static nginx publish flow
- **privacy**: retain analytics and post-seen data
- **planning**: refresh roadmap timeline snapshot
- **planning**: add regenerable roadmap timeline to 2028
- update frontend docs from Svelte to React
- **db**: prefer Drizzle / SQL-native for new features
- **architecture**: document realtime channel stack
- align migration guidance with Postgres ADR
- **agents**: add contributor skills for local run and PR readiness
- **admin**: add OIDC SSO setup guide for server settings
- **agents**: document rebase and single-commit PR requirements
- add AGENTS.md and Claude Code shim

### Style

- update heading styles in Article components for improved readability

### Tests

- **resources**: verify gallery images are stored in the order added
- **events**: cover public, group feed, and invitee event visibility
- **groups**: cover public and private group membership listings
- **s3**: add jam recording upload verification test with Fireplace.mp4 fixture
- **analytics**: add integration test for getAnalyticsOverview
- **session**: cover session SSE fan-out and presence
- **integration**: fill empty-suite gaps and fix closed-signup 403
- **email**: expand Mailpit coverage and fix settings cache
- **core**: cover db/pg map filters, relations, and capability helpers

### CI/CD

- use all runner slots for tests and cut image-build waste
- **build**: consolidate image builds into one bake job with persistent builder
- single merge-gate required job; schedule component-gallery daily
- pre-generate changelog, add build retries, fix i18n parity and warnings
- **build**: give app and test builds distinct BuildKit builders
- **tests**: warm host images and skip unused empty-suite services
- **tests**: shard the empty suite across four communities
- **tests**: build a shared integration image beside the app image
- **build**: cache image layers and share short integration jobs
- **build**: gate build job on i18n-check
- **perf**: keep the fixture API alive across workflow steps
- **perf**: connect Redis and drop GitHub Node actions
- **perf**: set JWT_SECRET so the fixture API can start
- **perf**: run the API performance fixture workflow daily
- pin actions/checkout to the v6.1.0 SHA
- use one floating actions/checkout ref in all workflows
- **changelog**: drop tag job from regenerate-changelog
- **changelog**: drop build job from regenerate-changelog
- **changelog**: push with dedicated CHANGELOG_USER/CHANGELOG_TOKEN
- **changelog**: push with Actions token instead of registry PAT
- **changelog**: push to main with container registry credentials
- **changelog**: revert to direct push to main
- **changelog**: regenerate changelog via PR instead of direct push to main

### Build

- **docker**: split monolithic build into per-package layers for cache

### Chores

- **packages**: bump versions for unreleased changes
- **ci**: optimize task graph and CI build speed
- **packages**: bump versions and fix source URLs
- **release**: bump @openpeepshq/react and @openpeepshq/rn-components to 0.5.0
- **packages**: bump versions for unpublished package changes
- **db**: remove leftover ArangoDB cutover tooling
- **packages**: bump versions for unpublished package changes
- **dev**: add one-command local stack with Mailpit
- **packages**: rename npm scope from @openpeeps to @openpeepshq
- update ESLint configurations and import paths across multiple libraries
- update .env.dev.example and documentation for improved configuration clarity
- point repository URLs at code.openpeeps.org
- **cursor**: enable Figma plugin in workspace settings
- remove Svelte stack and add React greenscreen demo
- **react-native**: update version and enhance document picker functionality
- **web**: sync public static assets from app
- **react-native**: bump package versions for changed dependencies
- **react-native**: bump version to 0.2.23 and enhance profile screen scroll behavior
- **react-native**: upgrade safe-area-context for RN 0.85
- bump version to 0.2.21 and update theme handling in OpenPeepsThemeProvider
- upgrade and sync livekit across openpeeps
- **notification**: update NotificationWrapper component layout and styles
- **changelog**: update CHANGELOG.md with new features, bug fixes, and refactoring details
- **react, react-native**: refactor MediaPreview and add attachment processing tracking
- **react-native**: bump version to 0.2.16 and enhance MediaPreview component with video preview handling
- **react, react-native**: update package versions and enhance OpenpeepsProvider for React Native support
- **package**: update package versions for fetch-client, client, common, react, and react-native
- **jams**: changing emoji set to emoji package
- **tsconfig**: add noCheck option to TypeScript configuration for improved build performance
- **build**: increase Node.js memory limit and update TypeScript configuration for better compatibility
- **deps**: update package manager to pnpm@11.1.3 and enable corepack for dependency management
- **react-native**: bump version to 0.2.8
- **react-native**: bump version to 0.2.6 and simplify Notifications component structure

## 2026-10-29

### Features

- **welcome**: add welcome page functionality and localization updates
- **invite-links**: add update functionality for invite links with localization updates
- **posts**: play inline audio and video only as the sole attachment
- add occurrenceForJamStart function and related tests
- **share**: enhance sharing functionality with new translations and UI updates
- **lint**: upgrade to ESLint 10 and TypeScript 6, fix lint, prettier, type, and CI errors
- **livekit**: implement LiveKit diagnostics and enhance related components
- **waitlist**: implement waitlist functionality for events
- **forbidden-handles**: implement additional forbidden usernames feature
- **posts**: export event RSVPs as CSV
- **admin**: add media management endpoints and UI
- **conversations**: merge 1:1 conversations at display time

### Bug Fixes

- **resources**: prevent blank page when resource post data is missing
- **blocks**: return blocked error instead of 500/missing-capabilities
- **polls**: validate poll votes server-side before accepting
- **conversations**: return 404 for non-UUID conversation ids instead of 500
- **analytics**: bump cache version to invalidate stale entries missing resource field
- **accounts**: return 409 when updating email to one already in use
- **profiles**: label deleted profiles during hydration
- **jams**: drop late microphone audio before Chromium speeds it up
- **i18n**: add missing posts.menu.title translation
- **rn-components**: make resources clickable and viewable in resource library and list

### Refactoring

- **PostActions**: enhance button interactivity and styling

### Style

- update heading styles in Article components for improved readability

## 2026-10-22

### Features

- **media**: add PDF and office document preview thumbnails
- **core**: add daily log retention job with configurable thresholds
- **notifications**: enhance jam moderator notifications with event updates
- **notifications**: add group notification settings and update related components
- **notifications**: refactor new group post notification logic
- **i18n**: add event title and subject for new group posts in email notifications
- **group**: enhance group section handling and sharing functionality

### Bug Fixes

- **ci**: detect publishable packages by comparing versions with npm
- **ci**: use resolvable actions/checkout ref (releases/v6 branch)
- **ci**: use actions/checkout SHA without v-prefix in publish-packages
- **ci**: decouple npm publish from Docker image build
- **ci**: skip prepublishOnly scripts in publish-packages
- **ci**: copy scripts/ dir for publish, skip tests on release branches
- **ci**: don't gate publish-packages on publish-gate
- **ci**: revert pnpm store cache, keep task graph + COPY optimizations
- **posts**: stop reactions from bumping lastActivityAt and reordering feed
- **ci**: include Dockerfile hash in BuildKit registry cache tag
- **ci**: pin BuildKit registry cache to lockfile hash
- **rn-components**: render SVG media in native
- **rn-components**: allow same-origin iframe navigations in WebView
- **rn-components**: render desktop jam footer on wide screens like web
- **rn-components**: render standalone routes full screen like web
- **jams**: fix recording control labels and indicator, add elapsed time
- **rn-components**: show community logo on iPad in light and dark mode
- **server**: align hashtag follow route segment with tag param
- **rn-components**: show recordings in RN like web version
- **ci**: keep per-commit VERSION out of the Docker build cache
- **jams**: align Start JAM button with web across event page and cards
- **rn-components**: fix Pressable crash from Button style prop
- **markdown, rn-components**: restore embedded iframe support after sandboxing
- **rn-components**: apply theme border radius via inline style
- **rn-components**: align direct messages view with web and add i18n defaults

### Refactoring

- **emails**: restructure props in AnalyticsMonthlyReport component
- **eventRecurrence**: update listRsvpOccurrences to include ongoing occurrences and adjust time horizon

### Documentation

- **agents**: add openpeeps-pr-rebase skill

### CI/CD

- pre-generate changelog, add build retries, fix i18n parity and warnings

### Build

- **docker**: split monolithic build into per-package layers for cache

### Chores

- **packages**: bump versions for unreleased changes
- **ci**: optimize task graph and CI build speed
- **packages**: bump versions and fix source URLs

## 2026-10-15

### Features

- **resources**: add resource post type and library
- **resources**: add resource post type and library
- **markdown**: unify HTML sanitization and iframe containment across web & RN
- **react**: harmonize avatar colors, ProfileCard API, migrate PostMenu/ShareMenu, fix occurrence URL handling
- **react**: harmonize web and rn-components component APIs
- **rn-components**: unify native pages onto RootLayout and AuthLayout
- **rn-components**: match native look and feel to web
- **rn-components**: match web side menu and plus buttons
- **rn-components**: align native compose and feed with web
- **eventCalendar**: implement recurring event handling in agenda
- **libraries**: ship packages as standard RN and web libraries
- **event**: enhance RSVP functionality with new occurrence handling
- **seo**: make public communities discoverable to search crawlers
- **rn**: mirror the web UI in the native component library

### Bug Fixes

- **rn-components**: align conversation UI with web parity
- **rn-components**: align conversation UI with web parity
- **rn-components**: move useSetPageHeader before early return in ConversationShow
- **dm**: align direct messages visual parity between web and RN
- **rn-components**: play hand-raise sound in native jam call
- **react-ui**: export AlertDialog and Sheet from ui barrel
- **rn-components**: stop page-chrome infinite update loops
- **rn-components**: remove create post from side menu
- **react**: refresh auth scopes on React Native
- **ci**: do not cancel in-progress workflows on main
- **rn-components**: rewrite ~/ imports to relative paths and gate publishes
- **jams**: retry livekit health probe before disabling jams
- **rn-components**: import Feed from barrel to match siblings
- **admin**: make theme color swatch chip circular
- **admin**: add loading spinner to Members page while fetching profiles

### CI/CD

- **build**: give app and test builds distinct BuildKit builders
- **tests**: warm host images and skip unused empty-suite services
- **tests**: shard the empty suite across four communities
- **tests**: build a shared integration image beside the app image
- **build**: cache image layers and share short integration jobs

### Chores

- **release**: bump @openpeepshq/react and @openpeepshq/rn-components to 0.5.0
- **packages**: bump versions for unpublished package changes

## 2026-10-08

### Features

- **jams**: add speaker view and host spotlight
- **jams**: implement room reclamation logic for egress-only rooms
- **roles**: default roles history, adoption and rebase for customized roles
- **capabilities**: add roles and relations capability matrices and custom role creation
- **media**: enhance audio handling and waveform generation
- **account**: add user-facing export of account data
- **events**: introduce EventsView component for enhanced event display
- **rsvp**: implement RSVP cancellation handling and notifications
- **conversations**: allow leaving DM threads
- **media**: implement media upload size configuration
- **notification**: enhance new group post notifications for reposts
- **hashtags**: allow following hashtags for personal feed inclusion
- **profile**: use initials as default avatar instead of PNG
- **tests**: enhance Explore page tests and add data-testid for results
- **docs**: add back-end plugin development guide and update sidebar
- **docs**: add front-end plugin section to sidebar and documentation

### Bug Fixes

- **jams**: mobile screen-share layout keeps shared screen readable with many participants
- **admin**: update navigation action in MemberDetail to include section parameter
- **jams**: fix mobile scrolling, chat close button, and speaker-stage controls
- **notifications**: add poll notification emails
- **notifications**: add host rsvp notification emails
- **hashtags**: stop the hashtag page update loop
- **events**: hide full occurrence from rsvp scope choices
- **authz**: require service identity for jam/post service checks
- **jams**: hide event date line in live jams list
- **gallery**: add followedHashtags to ProfileWithMeta fixture
- **posts**: allow anonymous access to posts in public groups
- **plugins**: fix auth response typing and dev asset proxy
- **email**: use repost-specific i18n key in email notification
- **jams**: enforce RSVP capacity for live recurring events
- **i18n**: complete German translations and always enforce locale parity gate
- **email**: indicate repost in new group post notification
- **i18n**: add 242 missing German translations and a CI parity gate

### Refactoring

- **i18n**: remove light and dark theme options from community settings localization
- **jam**: disable screen sharing functionality across components
- **configuration**: enhance default value handling in ConfigurationList

### Documentation

- **admin**: add roles and capabilities documentation
- **tests**: update UI test plans and README with new event features
- add one-PR-per-fix requirement to AGENTS.md and PR readiness skill
- **planning**: refresh the roadmap timeline

### Tests

- **events**: cover public, group feed, and invitee event visibility
- **groups**: cover public and private group membership listings

### CI/CD

- **build**: gate build job on i18n-check

## 2026-10-01

- No changes

## 2026-10-01

### Features

- **docs**: add back-end plugin development guide and update sidebar
- **docs**: add front-end plugin section to sidebar and documentation
- **admin**: add user activity summary detail view for members
- **article**: add minutes-to-read estimate for articles
- **analytics**: add verified vs unverified member metrics
- **admin**: add sorting to members screen
- **federation**: add public ActivityPub data model
- **pwa**: enhance stale app reload behavior and integrate jam room checks
- **markdown**: add markdownPlainText utility function and integrate into various components
- **plugins**: persist installed plugins via self-heal and backups
- **jams**: implement sorting of participants by raised hand timestamp
- **skill**: add openpeeps-pr-tea skill for tea CLI PR workflow

### Bug Fixes

- **i18n**: add 242 missing German translations and a CI parity gate
- **search**: exclude guest profiles from profile search results
- **theme**: replace direct Tailwind colors with semantic theme tokens
- **analytics**: exclude guest profiles from total member counts
- **theme**: improve dark mode contrast for tertiary and error colors
- **ui**: stretch the desktop sidebar to the full content height
- **event**: update profile link format in FullEvent component

### Refactoring

- **configuration**: enhance default value handling in ConfigurationList
- **animations**: optimize animated emoji behavior and cleanup
- **analytics**: update active members calculation and descriptions

### Documentation

- **planning**: refresh the roadmap timeline
- **agents**: improve PR creation skill with tea CLI fixes
- **agents**: add agent working rules and changelog convention

### Tests

- **s3**: add jam recording upload verification test with Fireplace.mp4 fixture
- **analytics**: add integration test for getAnalyticsOverview

## 2026-09-23

### Features

- **jams**: extend max recording duration to 2 hours
- **recordings**: enhance access control and user feedback for jam recordings
- **auth**: add invite link expiration handling and error messaging
- **polls**: add poll end functionality and notifications
- **conversations**: integrate OpenpeepsMarkdownInput for message composition
- **events**: add RSVP scope chooser for recurring dates
- **profile**: add activity summary feature to profiles
- **filters**: treat open-ended events as one hour when current
- **sso**: add GitHub OIDC extensions and dedicated admin page
- **posts**: use compact strips for threaded feed replies
- **profiles**: add directed profile blocking
- **groups**: enhance member search functionality and localization
- **posts**: show newest descendants in threaded feed preview
- **attendance**: add export functionality for jam attendees
- **event-time**: add timezone handling and formatting utilities
- **plugins**: support private install credentials
- **conversations**: replace text area with OpenpeepsMarkdownInput for message input
- **posts**: switchable threaded and linear feeds

### Bug Fixes

- **core**: include replies in group unread post count
- **jams**: add confirmation prompt before stopping recording
- **admin**: add outline to theme color swatches
- **jams**: raise recording S3 upload cap to 20GiB
- **jams**: keep stopped recordings uploadable after a new start
- **conversations**: open a participant list modal from abbreviated handles
- **profiles**: allow guest profile pages when publicContent is enabled
- **gallery**: type ProfileWithMeta block id lists
- **react**: type profile block hooks
- **jams**: keep recording parts on upload failure
- **api**: stabilize /server/info on a 10-minute bucket
- **api**: restore theme root fields for old mobile clients
- **notifications**: unique newProfile recipients by profile id
- **i18n**: update logo upload text for dark theme in German and English locales

## 2026-09-18

### Bug Fixes

- **api**: stabilize /server/info on a 10-minute bucket

## 2026-09-18

### Bug Fixes

- **api**: restore theme root fields for old mobile clients

## 2026-09-17

### Features

- **admin**: show host memory and CPU on overview
- **admin**: show media folder size and 24h job counts on overview
- **cleanup**: remove unused Mastodon API compatibility types
- **admin**: add uptime, media disk, and analytics cards to overview
- **profiles**: add roles support to public profiles and enhance profile display
- **markdown**: enhance table styling for better readability
- **pwa**: enhance PwaProvider and service worker registration
- **docs**: integrate Mermaid for architecture diagrams and enhance styling
- **timezone**: add timezone support across various components and configurations
- **profiles**: add functionality to pin and unpin posts on user profiles
- **accessibility**: enhance button and component accessibility
- **PostPreview**: add PostInfoHeader to enhance post preview display
- **jams**: enhance error handling and logging for LiveKit interactions
- **arango-migrate**: ship a cutover image and fix baseline restore

### Bug Fixes

- **groups**: backfill membership roles on legacy user_groups edges
- **cli**: close Redis so backup create and restore can exit
- **cli**: close Postgres so backup restore can exit
- **posts**: break thread rail between top-level replies
- **arango-migrate**: preserve repeated post impressions

### Refactoring

- **ConfigEditor**: reload page after successful config update

### Documentation

- **mcp**: document community and ops MCP usage
- **admin**: add theming and messaging sections

### Chores

- **db**: remove leftover ArangoDB cutover tooling

## 2026-09-10

### Features

- **push-notifications**: enhance push subscription handling and deduplication
- **post**: add group link on post detail Show the group name as a link in the post detail header so a single post includes a path back to its group. Update i18n and the UI test to target the first matching group link.

### Bug Fixes

- **ui**: restore LoadingSpinner rotation accent
- **jams**: stop reconnects from restarting an ended jam
- **admin**: restore SSO configuration field labels
- **docs**: clarify navigation and version
- **react-native**: keep event audience picker open
- **ui**: style welcome page links
- **docs**: use active theme logo
- **admin**: label typography theme modes
- **events**: surface My Events in header
- **ui**: show date icons in dark mode
- **profile**: update handle conflict message and enhance error handling

### Refactoring

- **poll**: improve layout and structure of PollContent component

### Documentation

- **agents**: stop hardcoding author in commit workflow

## 2026-09-04

### Features

- **events**: add time zone support to event handling
- **emails**: enhance email layout with markdown support
- **sidebar**: add About link for public communities
- **cache**: add clearProfileCache function and update follow/unfollow logic
- **i18n**: add documentation search localization and enhance DocEntry structure
- **markdown**: enhance mention handling in markdown processing
- **badge**: introduce formatBadgeCount function for consistent unread count display
- **invites**: add QR codes with community logo for invite links
- **i18n**: add Markdown help text and update documentation
- **notifications**: integrate cached notifications marking functionality

### Bug Fixes

- **jams**: update error handling and localization for unavailable jams
- **invites**: initialize slug state with random string for unique invite links
- **i18n**: interpolate profile name in hostedBy field

### Refactoring

- **loaders**: replace LoadingIcon with LoadingSpinner and update documentation
- **poll**: improve poll option rendering and voting display

### Documentation

- **releases**: add 19 Aug and 26 Aug narrative notes

## 2026-08-26

### Features

- **cli**: add namespace option to config command
- **events**: add CalDAV-shaped recurring events
- **groups**: add owner role and template-based capability presets
- **sso**: add SSO login URL handling and related utilities
- **backups**: restore into a schema version then migrate forward
- **polls**: implement poll option length validation and UI feedback
- **groups**: enhance group form validation and error handling
- **core**: record createdAt in backup metadata
- **server**: expose lastAccessed from latest post view
- **ui**: standardise dialog cancel and action footer
- **plugins**: theme contract, live reload, and admin install for plugins
- **ui**: show signed-in status on auth layout pages
- **jams**: stream jam A/V to StreamYard over RTMP
- **archive**: introduce ArangoDB cutover tooling and update documentation

### Bug Fixes

- **jams**: use one LiveKit room per event
- **profile**: enhance profile field rendering with links
- **events**: show one upcoming row per recurring event
- **migrate**: enhance migration tests and ensure journal integrity
- **i18n**: use profile settings as language source of truth
- **notifications**: interpolate profile name on new-profile notices
- **ui**: center wrapping button labels on mobile
- **ui**: show notification unread badge in mobile nav
- **web**: prefer light logo for OG and drop unused theme fields
- **jams**: stop guest sessions from refreshing and noisy HTTP calls
- **analytics**: exclude guests from recent signups and use theme chart colors
- **jams**: let guests read profiles for public jam chat
- **admin**: reload page after plugin reload
- **posts**: allow repeated post_seen impression rows
- **analytics**: improve error handling and type safety in cache functions
- **jams**: use plural jams resource type in auth scopes
- **core**: rewrite post and group media hosts on backup restore
- **posts**: preserve group visibility when switching to article
- **jams**: do not rejoin after an intentional leave
- **ui**: link profiles in the post reactions popup
- **ui**: grey out post actions the viewer cannot use
- **i18n**: add missing DE translations for #1240
- **deps**: pin RN host versions and bump react 0.2.5 / rn-components 0.3.1

### Performance

- **posts**: filter my feed before hydration

### Refactoring

- **analytics**: enhance chart and table components for better responsiveness
- **BREAKING**: **rn-components**: publish as @openpeepshq/rn-components

### Documentation

- **releases**: add narrative notes and static nginx publish flow
- **privacy**: retain analytics and post-seen data

## 2026-08-19

### Features

- **posts**: embed capped reposter list on posts
- **analytics**: add per-graph CSV, DAU/MAU, and anonymous click tracking
- **mcp**: add community and ops MCP endpoints
- **profiles**: enhance profiles endpoint with session event handling
- **react-ui**: add selectable OFL community theme fonts
- **poll**: add resolvePollOptionContents function and integrate into post forms
- **examples**: add multi-version component gallery site
- **react-ui**: straighten component framework and Figma tokens

### Bug Fixes

- **analytics**: brand the analytics PDF with the community name
- **poll**: mark the clicked poll option as selected
- **ui**: keep analytics metric values inside the card
- **analytics**: hide DMs and private-group posts from top posts
- **posts**: count and mark unseen reposts by the wrapper row
- **posts**: show tombstones for deleted authors and parents
- **posts**: mark group unread with the same SQL as the badge
- **posts**: exclude deleted authors from unseen counts
- **perf**: speed up inbox unseen counts and conversation APIs
- **tests**: resolve restore-fixture paths from tests or repo root
- **config**: reject empty community profile field keys
- **moderation**: keep reports usable for owners and deleted reporters
- **react-native**: clean up imports and improve Footer component
- **jams**: hide fullscreen when the API is unavailable
- **react-native**: cache hashed media images indefinitely
- **posts**: keep direct jam replies visible in DMs
- **posts**: close media gallery without navigating to the post
- **posts**: mark selected visibility with a primary border
- **admin**: use default variant for community theme save button
- **settings**: use ConfigMenuButton on notification settings
- **settings**: use default variant for theme save button
- **profiles**: drop duplicate following/followers page heading
- **ui**: make SVG avatars fill the circular crop
- **roles**: return updated role so capability save shows success
- **groups**: span group card hover across the full row
- **examples**: build gallery workspace deps including i18n
- **backups**: repoint restored URLs to the full server origin

### Refactoring

- **react-native**: bug fix
- **jams**: enhance layout responsiveness and structure
- update role attributes and semantic elements across components
- **ProfileEventRelationship**: simplify badge rendering logic and integrate Badge component

### Documentation

- **planning**: refresh roadmap timeline snapshot

### Tests

- **session**: cover session SSE fan-out and presence

### CI/CD

- **perf**: keep the fixture API alive across workflow steps
- **perf**: connect Redis and drop GitHub Node actions
- **perf**: set JWT_SECRET so the fixture API can start
- **perf**: run the API performance fixture workflow daily
- pin actions/checkout to the v6.1.0 SHA

### Chores

- **packages**: bump versions for unpublished package changes
- **dev**: add one-command local stack with Mailpit

## 2026-08-12

### Features

- **plugins**: move example plugin to examples/, gate by root package.json
- **docs**: add multi-version docs.openpeeps.org static site
- **react**: streamline profile selection into shared modal
- **perf**: add live and offline performance profiling
- **db**: add migration command and enhance schema readiness checks
- **plugins**: route registration, config endpoint, frontend registry and example
- **analytics**: add rollup-based admin analytics platform
- **config**: update Sentry configuration and documentation for clarity
- **push**: add warning for Brave browser users regarding push notifications

### Bug Fixes

- **posts**: show full image instead of preview in gallery
- **jams**: reconnect admitted guests after mobile idle disconnect
- **jams**: fix mobile jam menu contrast and footer overlap in dark mode
- **profiles**: clarify invalid handle errors on profile save
- **security**: harden LiveKit egress S3 receiver
- **jams**: stop orphan LiveKit rooms from staying Live
- **i18n**: move event location labels into locale file
- **form**: update HeaderAvatarInput to handle null values for header and avatar changes

### Documentation

- **planning**: add regenerable roadmap timeline to 2028
- update frontend docs from Svelte to React
- **db**: prefer Drizzle / SQL-native for new features
- **architecture**: document realtime channel stack
- align migration guidance with Postgres ADR

### CI/CD

- use one floating actions/checkout ref in all workflows

### Chores

- **packages**: rename npm scope from @openpeeps to @openpeepshq
- update ESLint configurations and import paths across multiple libraries

## 2026-08-06

### Bug Fixes

- **groups**: stop plus-button jitter on short group feeds
- **posts**: coerce group-linked posts to visibility group

### Performance

- **posts**: speed up post context with CTE and lean mapping

## 2026-08-06

### Features

- **jams**: stamp instanceDomain on LiveKit room create
- **auth**: allow capability-scoped register when sign-ups are closed
- **react-native**: enhance unread message and post tracking features
- **core**: add SERVER_MAX_PROFILES cap for non-deleted profiles
- **web**: responsive unread indicators and push notification badge sync
- **db**: migrate OpenPeeps from ArangoDB to PostgreSQL

### Bug Fixes

- **ui**: theme audience search input for dark mode
- **jams**: keep observer service JWTs from redirecting to login
- **emails**: restore jam-started notification body for event posts
- **jams**: keep jam recording edge ids aligned with row keys
- **jams**: restore jam recording updates on Postgres edges
- **server**: log Riddl internal errors at error level
- **push**: clear mismatched VAPID subscriptions before resubscribe
- **email**: remove unused renderHostBaseUrl
- **web**: inject community name into SPA Open Graph meta
- **config**: merge admin config PATCH instead of replacing
- **cli**: short-circuit opc JWT secret mint without loading core
- **jams**: restore default LiveKit test SFU URL
- **posts**: load and anonymize deleted authors so DMs open
- **admin**: add role-gated endpoint for deleting groups
- **framework**: update privacy policy text
- **core**: omit empty strings from stored config overrides
- **react**: stop push toggle hang and surface clear errors
- **core**: build post filters with Drizzle queries
- **react**: refresh JWTs earlier and redirect when session ends
- **config**: merge partial config updates instead of replacing them
- **core**: pin @types/node and align workspace on zod 4.4.3
- **react**: update PWA navigation handling and add new utility functions
- **core**: update conversation leaves mapping to sort by creation date
- **core**: stop concurrent migrators from dropping schema mid-import
- **core**: heal incomplete Postgres schema after public wipe
- **core**: remigrate after wipe that left drizzle journal
- **core**: normalize UUID case during Arango→Postgres import
- **core**: validate Arango migrate against post-import counts
- **core**: coerce legacy edge ids and keep failed migrate idle
- **events**: enhance event location resolution and refactor ICS generation
- **core**: harden Arango→Postgres automigration for hashtags
- **jams**: update JamFooter component styling for improved visibility
- **web**: put admin API keys under RootLayout
- **react**: updated various components to improve UX

### Refactoring

- retire SvelteKit and allpeep port residue
- **notifications**: update jam moderator email and notification links

### Tests

- **integration**: fill empty-suite gaps and fix closed-signup 403
- **email**: expand Mailpit coverage and fix settings cache
- **core**: cover db/pg map filters, relations, and capability helpers

### Chores

- update .env.dev.example and documentation for improved configuration clarity
- point repository URLs at code.openpeeps.org

## 2026-07-23

### Features

- **react-ui**: replace loading text with LoadingSpinner animation
- **post**: integrate Popover component for mentions in markdown input

### Bug Fixes

- **post**: fixed  pinned post refetch
- **cleanup**: removed old skeleton theme files
- **HeaderAvatarInput**: add specsText for cover image description
- **form**: enhance FormInput checkbox to support children rendering
- **profiles**: enforce displayName max length on registration
- **poll**: fix undo vote and prevent feed navigation
- **community-favicons**: update button variant for improved UI consistency

### Refactoring

- **groups**: simplify conditional rendering for group actions

### Chores

- **cursor**: enable Figma plugin in workspace settings

## 2026-07-10

### Bug Fixes

- **groups**: restore add-member UI on members and create pages

## 2026-07-09

### Features

- **auth**: add email validation endpoint and update ValidateEmail component

### Bug Fixes

- **pwa**: restore community favicons and dynamic manifest
- **conversations**: update input class for improved focus visibility
- **group-member-card**: enable navigation to member profile on press
- **web**: update sidebar navigation to include overview link
- **input**: update checkbox styling for improved usability
- **notifications**: guard newGroupPost and isolate render failures
- **jams**: make record button clearly indicate recording state
- **i18n**: enhance i18n initialization by creating a new instance and updating the I18nProvider to accept the instance; improve interpolation settings

## 2026-07-03

### Features

- **recordings**: add delete recording functionality
- **events**: implement event capacity
- **web**: migrate in-app docs to React web with build-time markdown
- **admin**: add downloadable members CSV export (#88) Add admin members list CSV download with profile data from the profile cache and batch activity stats via membersExportMapping. API lives in platform/server; React admin UI gets a download button. Document platform/app and platform/svelte as deprecated in AGENTS.md.
- **posts**: add optional jam recording download and reply
- **events**: email an .ics file when a member RSVPs yes/maybe
- **react**: close low-severity Svelte UI parity gaps + i18n reconciliation
- **react**: close medium-severity Svelte UI parity gaps (M1–M54)
- **react**: close high-severity Svelte UI parity gaps (H1–H27)
- **react**: align banner and event image upload with Svelte UI
- **admin**: gate admin menu and routes by role capabilities (#629)
- **react**: align image upload and markdown editing with Svelte

### Bug Fixes

- **context**: replace useEffect with useLayoutEffect in OpenpeepsContextProvider for improved layout handling; add useSetPageHeader in JamEvent for dynamic page title management
- **markdown**: open external links in a new tab
- **jams**: update recording titles
- **post-form**: add autoFocus prop to PostForm and enhance ReplyPost scrolling behavior
- **events**: update class names for event status indicators
- **jams**: streamline JamRoom component logic for capacity and auto RSVP handling
- **auth**: update privacy policy link fallback logic
- **jams**: add hand raise sound notification for participants
- **notifications**: pass FCM project ID and log each push attempt
- **react**: backport stable notification fixes
- **admin**: improve members CSV export feedback (#88)
- **groups**: allow moderator as a group membership role
- **react**: use react-ui UpdatingDate for date and time
- **backups**: stream downloads via /backups route
- **jams**: sync LiveKit theme with app light/dark mode
- **web**: show login error toast on first failed attempt
- **react**: show group name on group join notifications (#878)
- **client**: fixed backup download functionality
- **notifications**: navigate push taps to the correct group (#867)
- **i18n**: add direct message notification strings for settings
- **react-native**: iOS media pick, document sheet, and PDF preview
- **react-native**: attachment upload, preview remove, and iOS file handling
- **react-native**: guard useHasAuthToken for RN and notify credential changes
- **react**: add react-native entry and isolate LiveKit CSS from RN bundles
- **admin**: shorten logs filter placeholder and drop duplicate logs nav (#601)
- **jams**: reduce console errors when starting a jam (#821)
- **reports**: load reported posts for admin moderation (#835)
- **groups**: remove moderator role from group role selection
- **media**: always include full-res HLS variant for VOD transcoding
- **posts**: grant read scope for public post detail access
- **react**: improve video attachment previews
- **react**: enhance layout responsiveness in FeedPost and modals
- **groups**: use admin labels for posting permission radios
- **react**: update JamCallParticipant styles for improved visibility
- **react**: use profile selector for jam moderators on event form
- **react**: simplify DialogFooter components across multiple modals
- **navigation**: streamline logout action in LogoutRow component
- **react**: make event visibility selector look clickable
- **react**: keep page header actions after navigation
- **navigation**: unify sidebar nav link active styles
- **hashtags**: normalize hashtag case for consistency
- **react**: added Inter font and update styles
- **jams**: repair recording start button
- **react**: use modal for moderator jam leave/close choice
- **admin**: double community markdown field limit to 10000 (#773)
- **ci**: install pnpm in runtime image for package publishing

### Refactoring

- **CardEvent**: update link structure and improve accessibility
- **push**: split PushSubscriptionData and PushSubscription schemas PushSubscriptionData is the create payload without id; pushSubscriptionSchema uses modelSchema per variant for API responses. Removes the separate create schema introduced in the prior fix.
- **FullEvent**: removed unnecessary border class
- Move app from svelte-kit to react and riddl

### Documentation

- **agents**: add contributor skills for local run and PR readiness
- **admin**: add OIDC SSO setup guide for server settings
- **agents**: document rebase and single-commit PR requirements

### Chores

- remove Svelte stack and add React greenscreen demo
- **react-native**: update version and enhance document picker functionality
- **web**: sync public static assets from app
- **react-native**: bump package versions for changed dependencies
- **react-native**: bump version to 0.2.23 and enhance profile screen scroll behavior
- **react-native**: upgrade safe-area-context for RN 0.85
- bump version to 0.2.21 and update theme handling in OpenPeepsThemeProvider
- upgrade and sync livekit across openpeeps

## 2026-06-23

### Bug Fixes

- **notifications**: pass FCM project ID and log each push attempt

## 2026-06-23

### Features

- **notifications**: implement Firebase Cloud Messaging credential handling

### Refactoring

- **notifications**: update email notification component to use ExpandedNotification type

## 2026-06-22

### Bug Fixes

- **notifications**: add mention notification template and update email content

## 2026-06-21

### Bug Fixes

- **api**: export allpeep reroute from universal hooks.ts
- **api**: use SvelteKit reroute for /api/allpeep forwarding
- **api**: repair legacy /api/allpeep → /api/openpeeps forwarding

## 2026-06-17

### Refactoring

- **push-subscriptions**: update push subscription schemas and mutation handling

## 2026-06-16

### Features

- **notifications**: comprehensive push delivery logging

## 2026-06-10

### Features

- add OIDC SSO provider support
- **media**: Create better video preview
- **invite-links**: implement group membership validation for invite links
- **admin**: gate administration menu items by role capabilities Replace the bogus check for a non-existent `admin` capability with a shared adminSections map (path + required capabilities per item). Show the Administration parent when any section is visible; render only sections the profile is allowed to access.
- **search**: include attachment alt text and filenames in post search
- **debug**: add debug egress logging and capture scripts for LiveKit sessions
- **theme, modal**: enhance BaseSheet and DateSheet components with theme variables and improve DateTimePicker styling
- **react, react-native**: update versions and add VOD streaming support with new utility functions
- **notification**: add Rsvp type to notification component and types export
- **profile, navigation**: removing local image calss

### Bug Fixes

- **react-native**: send mark-all-seen request when clearing notification badge
- **groups**: exclude instance roles from group post capabilities
- **groups**: scope per-group capabilities to group relationship only
- **invites**: show target groups on admin invite links
- **react-native**: use system photo picker instead of camera roll
- **media**: crop header banners to aspect ratio, cap at 800px, use 3:1 covers
- **notifications**: moving push notifications into a worker thread
- **search**: index array fields for post and profile search-alias views
- **Auth**: update layout structure
- **capabilities**: standardize backup capabilities on plural core-backups-*
- **repo**: remove accidental .worktrees submodule from git index
- **core**: fix anonymous community feed when publicContent is enabled
- **react**: fix refresh logic for react native

### Refactoring

- **debug**: remove debug egress logging and capture scripts for LiveKit sessions
- **tab-screens-header**: improve layout

### Documentation

- add AGENTS.md and Claude Code shim

### CI/CD

- **changelog**: drop tag job from regenerate-changelog
- **changelog**: drop build job from regenerate-changelog
- **changelog**: push with dedicated CHANGELOG_USER/CHANGELOG_TOKEN
- **changelog**: push with Actions token instead of registry PAT
- **changelog**: push to main with container registry credentials
- **changelog**: revert to direct push to main
- **changelog**: regenerate changelog via PR instead of direct push to main

### Chores

- **notification**: update NotificationWrapper component layout and styles
- **changelog**: update CHANGELOG.md with new features, bug fixes, and refactoring details
- **react, react-native**: refactor MediaPreview and add attachment processing tracking
- **react-native**: bump version to 0.2.16 and enhance MediaPreview component with video preview handling
- **react, react-native**: update package versions and enhance OpenpeepsProvider for React Native support
- **package**: update package versions for fetch-client, client, common, react, and react-native

## 2026-05-29

### Features

- **backups**: enhance backup and restore functionality with timeout handling and validation checks
- **auth, group**: add member-only post visibility check and enhance capabilities for group members
- **api-keys**: Implement the possibility for personal and service access total
- **event**: implement dynamic event visibility labels in FullEvent component for React Native and Svelte
- **image-input**: enhance ImageInput component with aspect ratio cropping functionality
- **media**: implement upload progress tracking for media attachment              implement streaming API for video on demand
- **PostMenu**: implement bookmark functionality with loading state and dropdown menu integration

### Bug Fixes

- **cleanup**: Replaces AllPeeP logos with OpenPeeps logos.
- **GroupPageHeader**: adjust header image styling for improved layout
- **sidebar**: close drawer on MenuItem link click for improved navigation experience
- **conversations**: stop mutating state inside derived avatar layout
- **backups**: Prevent unzip pipe deadlock during large backup restore
- **backups**: Fix restore of very large backups
- **service-worker**: improve notification click handling to support dynamic URLs and enhance navigation logic
- **MediaPreview**: enhance image and document rendering logic in MediaPreview component
- **groups**: correct profile reference in RemoveAdminPrivileges modal
- **MediaPreview**: change XIcon color from white to foreground for better visibility
- **logs**: update timestamp format to UTC in logs diagnostics
- **email**: improve error handling in SMTP test email functionality
- **OpenPeepsMarkdown**: enhance link handling with newTab option and internal link detection
- **workflows**: update job dependencies in build.yaml
- **ConfigCommunityFavIcons**: remove mobile icon handling from community configuration
- **react-native**: fixing send icon positioning
- **react-native**: update version to 0.2.6 and adjust PostActions text based on post type

### Refactoring

- **notifications**: update styling for push-enabled devices and delete modal for improved UI consistency
- **post-menu**: update bookmarking logic to handle reposts correctly
- **notifications**: enhance notification handling and badge management
- **jams**: wrap display name in ThemedView for improved styling
- **message-card**: comment out reaction handling code and button component
- **participant-view**: simplify layout and styling for video and avatar components
- **svelte**: updated log page to show absolute date

### Chores

- **jams**: changing emoji set to emoji package
- **tsconfig**: add noCheck option to TypeScript configuration for improved build performance
- **build**: increase Node.js memory limit and update TypeScript configuration for better compatibility
- **deps**: update package manager to pnpm@11.1.3 and enable corepack for dependency management
- **react-native**: bump version to 0.2.8
- **react-native**: bump version to 0.2.6 and simplify Notifications component structure

## 2026-05-19

### Features

- **workflows**: add weblate PR workflow and refine build steps
- **workflows**: enhance build and Weblate squash PR workflows with SHA override support
- **workflows**: add Weblate squash PR workflow and enhance squash script for CI
- **event**: use UpdatingDate for jam attendee creation timestamps
- **i18n**: add German (de) translation
- **posts**: add post seen tracking backend
- **i18n**: add "View members" string to English locale
- **sidebar**: removed submenu and added to main menu
- **community**: add code of conduct page and update related configurations
- **fetch-client**: add support for AbortSignal in request handling
- **EventMenu**: add delete post functionality with modal confirmation
- **about**: add noRedirect prop to AuthLayout for conditional rendering
- **react-native**: update media handling and document picker functionality
- **workflows**: add commit check job to CI pipeline
- **tests**: add UI test fixtures and initial test cases
- **posts**: enhance feed filtering with group membership support
- **cli**: add community config command for managing configuration values
- **backups**: enhance backup and restore functionality with hostname management
- **api**: add current stats endpoint for OpenPeeps
- **cli, api**: rename CLI to OpenPeeps and add stats command

### Bug Fixes

- **workflows**: ignore 'weblate' branch in build workflow triggers
- **workflows**: enhance build and changelog workflows with repository input for image tagging
- **workflows**: update build.yaml to use github.repository for consistent image tagging
- **workflows**: update Weblate squash PR workflow to use Node.js image and install jq
- **urlFetcher**: update user-agent string from AllPeeP to OpenPeeps
- **groups**: fixed groups capabilities check
- **post**: fixing hashtags
- **fetch-client**: improve error handling in fetch response parsing
- **react-native**: revert misguided debug attempts

### Refactoring

- **workflows**: update Weblate squash PR workflow for improved branch handling
- **workflows**: improve SHA resolution and build steps in build.yaml
- **workflows**: update build and Weblate squash PR workflows for improved SHA handling
- **event**: update navigation and enhance FullEvent component structure
- **react-native**: update import paths and TypeScript configuration
- **react-native**: introduced full set of react native components

### Tests

- **auth**: enhance user registration test with dynamic data and improved error reporting

### CI/CD

- **forgejo**: rename nightly workflow and allow manual changelog runs

### Chores

- **workflows**: remove 'weblate' branch from build workflow triggers
- **react-native**: Fixing video player
- **dependencies**: update package versions and improve media cache handling
- **react-native**: bump version to 0.2.1 and enhance navigation logic
- **npm**: consolidate hoisting rules in root .npmrc and remove redundant react-native .npmrc
- **workflows**: simplify npm configuration for package publishing in CI
- **workflows**: enhance npm package publishing configuration in CI workflow
- **react-native**: update prepublishOnly script for targeted build process
- **workflows**: add pnpm install step to CI workflow for dependency management
- **workflows**: remove redundant build steps from CI workflow and remove hardcoded registry from react-native package.json
- **docker**: enhance Dockerfile and CI workflow for compatibility
- **docker**: streamline Dockerfile commands and add smoke test script
- **workflows**: adjust npm package publishing environment
- **react-native**: refine TypeScript exclusion patterns in configuration files
- **react-native**: update TypeScript configuration for improved module resolution
- **react-native**: update TypeScript configuration to include baseUrl and paths
- **workflows**: Build all packages before publish
- **react-native**: bump version to 0.2.0 in package.json

## 2026-04-24

### Features

- **api**: add GET and PATCH endpoints for account management

### Bug Fixes

- update config namespaces from 'allpeep' to 'openpeeps'
- **translations**: adding viewMembers translation

### Chores

- **i18n**: enhance translations across various components

## 2026-04-15

### Bug Fixes

- replace config namespaces where it was still allpeep
- enforce integer-only y-axis on signup chart

### Chores

- update dependencies in pnpm-lock.yaml and package.json, upgrade @types/node to 24.1.0
- renaming apat to OpenPeeps, put back .env.dev.example file.

## 2026-03-28

### Bug Fixes

- **docker**: renamed docker file
- **ci**: Correct npm registry owner name in build workflow

### Chores

- **ci**: Remove timezone specification from nightly workflow and update image tag syntax
- **ci**: Update workflows and scripts for changelog generation and branch checks
- **ci**: Update actions/checkout to v6 and fix changelog generation condition
- **ci**: Enhance build workflow with concurrency and release branch checks
- **ci**: Fix ci build workflow

