# Frontend redesign explained

The problem was an inconsistent workspace, heavy initial loading and unclear navigation on narrow screens. FoodShare keeps React/Vite/MUI and its existing security contexts. Shared theme tokens and role links now shape the same pages consistently. No new UI framework or persisted personal-data cache was needed.

```mermaid
flowchart TD
  Router[Lazy route] --> Guard[Existing auth / role guard]
  Guard --> Shell[DashboardLayout + Navbar]
  Shell --> Page[Feature page]
  Page --> Context[Existing auth / tracking / inbox contexts]
  Context --> API[Authenticated API]
  Offline[Network failure] --> Fallback[Static offline help]
```

Implementation: design/theme.js and design/navigation.js define reusable appearance/navigation. DashboardLayout and Navbar use them. App.jsx defines lazy route boundaries; existing protected routes remain. CreateDonation holds the form in memory and opens a review Dialog before calling the existing create/update service. AppearancePreferences stores only foodshare-density. ConnectionStatus uses browser network events. service-worker.js allows public assets only; offline actions never appear successful.

Example actual page boundary:

```jsx
const Analytics = lazy(() => import('./pages/Analytics'));
```

Example request flow: submit a valid donation → review dialog → confirm → AuthContext.createDonation → authenticated POST /api/donations → server safety/ownership validation → MongoDB mutation → detail route only after confirmed success. Invalid input or failed save stays visible and does not navigate. No database operation happens merely from opening review.

Complexity: navigation is O(number of links), page controls render bounded API pages, map marker clustering is O(visible records), and the service-worker asset cache is bounded to 64 entries. Lazy loading reduces bootstrap transfer; its exact device performance still depends on hosted measurements. A new query library was evaluated but cancellation/debouncing/pagination already fit these screens. Full dark mode is deferred until literal colors across complex forms can be consistently migrated.

Verification uses real production rendering in Chrome, axe-core, responsive measurements, screenshots and existing component/server suites. It found and fixed contrast and keyboard-scroll problems. The source and final test report are evidence, not a promise of complete screen-reader/device compliance. External maps/fonts are blocked in automated browser runs; real providers need staging.

## Twenty interview questions and answers

1. **Why reuse MUI?** It already supports the forms, dialogs and responsive grids; another framework would duplicate behavior.
2. **Where are design tokens?** client/src/design/theme.js centralizes color, typography and component overrides.
3. **How are role links kept consistent?** Both navigation surfaces use design/navigation.js.
4. **Do hidden links enforce security?** No. Protected routes help users, while the server authorizes requests.
5. **What does route splitting change?** Feature-page code loads when its route is needed.
6. **What loads while a chunk is pending?** Suspense renders an explicitly labeled progress state.
7. **Why retain the existing auth context?** It preserves cookie rotation, in-memory access tokens and multi-tab session behavior.
8. **What protects a donation review?** Validation precedes review; only confirm calls the save API.
9. **Are drafts stored on disk?** No; they remain in mounted component memory through review.
10. **How are administrator registrations prevented in onboarding?** The query role allowlist accepts donor, recipient or volunteer; the backend also rejects public administrator creation.
11. **What happens when a save fails?** The error stays visible and the draft remains editable.
12. **How is mobile overflow managed?** Responsive grids/stacking, min-width boundaries and internal table scrolling.
13. **How can keyboard users scroll reports?** Scroll regions have a tabindex and accessible region label.
14. **What are chart alternatives?** Numeric tables remain available alongside decorative bars.
15. **What does the service worker cache?** Bounded public fingerprinted JS/CSS, icons, manifest and static offline help.
16. **Can offline claims succeed?** No; writes bypass the worker and require a server response.
17. **Are private API responses cached?** No, the worker excludes APIs, uploads and Socket.IO; HTTP responses also use no-store.
18. **Why not ship a dark-mode switch?** Existing literal light colors would create inconsistent contrast; the conditional feature is deferred honestly.
19. **What preferences persist?** Only non-secret table density; it is restored at startup.
20. **What does automated accessibility prove?** It identifies supported violations on exercised states; it cannot certify all assistive-device behavior.

## Request/response example

An unauthenticated `GET /api/users/profile` receives HTTP 401 with `{"message":"Sign-in required"}`; the existing session client may first attempt a secure refresh. The UI's access checks do not convert this into a success. On a confirmed donation write, the server returns a donation resource and AuthContext maps it to `{success: true, donation}`; on an error it returns `{success: false, error}` to the form. These describe code contracts, not fabricated live activity.
