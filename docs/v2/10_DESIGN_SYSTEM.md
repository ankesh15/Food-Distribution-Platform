# FoodShare design system

29 November 2026. Reuses existing MUI and Lucide; no competing UI framework.

`client/src/design/theme.js` defines forest #123c2f, emerald #047857, mint #e7f4ec, canvas #f5f7f4, ink #192d25, muted #52645b, borders #dce5dc, amber #9a5900 and error red #b42318. Semantic colors retain text labels. Plus Jakarta Sans falls back to system fonts. Responsive headings and an 8px MUI spacing scale support 320px–desktop layouts.

Cards use 18px corners and subtle borders; inputs/buttons 10px corners. Buttons and icon buttons have 44px minimum targets. Tables scroll within their container. Dialogs have 16px viewport margins, focus trapping and explicit labels. Tabs, chips, alerts, tooltips and focus rings share centralized overrides. Existing StatusChip, PageFeedback and notification toasts remain reusable rather than being duplicated.

Light theme is consistently implemented. Dark theme is deferred because existing complex forms have literal light colors; advertising an incomplete dark mode would reduce readability. Profile settings support comfortable/compact table density, stored as a non-secret preference and restored at startup. No auth, location or form contents are stored there. Reduced-motion and higher-contrast preferences are supported in index.css.
