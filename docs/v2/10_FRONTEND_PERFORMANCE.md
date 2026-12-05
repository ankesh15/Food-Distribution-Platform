# Frontend performance

Existing Phase 4 recorded a 1.21 MB minified / 357 kB gzip main JavaScript bundle. This is a historical baseline, not a controlled identical-source benchmark. Before this redesign, the application eagerly imported most ordinary pages; logistics and matching already had lazy boundaries.

All feature pages now use route imports, preserving the router and authentication bootstrap. Phase 10 build measured main JS **652.65 kB / 206.94 kB gzip**, plus separately loaded page chunks. This reduces initial transfer relative to the recorded baseline but does not imply equivalent improvements on all devices. Vite still reports a >500 kB main-chunk warning; the warning remains enabled. MUI, authentication, routing and home remain bootstrap dependencies.

Existing cancellation, latest-request guards, search debounce and bounded server pagination are retained. Map marker clustering bounds rendering density. No new server-state cache or query framework was justified; personal API responses stay in memory. Images retain server-side signature checks, sharp normalization and bounded dimensions. Public asset cache is bounded to 64 entries and never contains authenticated JSON, uploads or external tiles.

Production build succeeded. Browser responsive and accessibility timing is functional testing, not a Lighthouse/Web Vitals score or sustained-load benchmark. Hosted cold-start, slow-device LCP/INP, network shaping and long-session memory measurements remain staging work. Do not invent scores from bundle size.
