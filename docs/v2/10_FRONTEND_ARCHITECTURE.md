# Frontend architecture

The existing React/Vite/MUI application and in-memory authentication remain. Routes are lazy imports beneath Suspense. Auth and role guards remain unchanged, with backend roles authoritative. Shared navigation definitions drive desktop sidebar and mobile menu. DashboardLayout adds breadcrumbs, a role workspace, responsive content and connection status. Guest pages retain their public navigation/footer.

Feature pages keep their existing services, contexts and cancellation hooks. Matching, logistics, verification, incidents, direct pickups, chat, notification preferences and sessions use the same APIs. Donation creation/editing adds a final review dialog; an invalid form cannot open review and review alone cannot write. Drafts survive review in component memory only. Registration accepts donor/recipient/volunteer intent from an allowlist and cannot advertise administrator registration.

AppearancePreferences contains only presentation state. OperationsHealth reads admin-only queue health and deployment matching weights. Administrative mutations retain existing confirmation flows. Structured analytics and operational event history are added in Phase 11 rather than duplicating their data layer here.

The public-only service worker caches bounded fingerprinted JS/CSS, icons, manifest and a static offline page. API, uploads, Socket.IO, third-party resources and mutations bypass caching. Navigation uses the network and a truthful offline fallback; private HTML and API responses are never cached. Reconnection offers manual retry; claims are never queued as offline successes. Production serves the service worker and manifest with no-cache update headers. Push subscriptions are deferred until a properly configured push provider exists.

No TanStack Query migration: existing useLatestRequest, cancellation, debouncing and backend pagination are adequate for the bounded current screens. Do not persist personal server responses in browser caches.
