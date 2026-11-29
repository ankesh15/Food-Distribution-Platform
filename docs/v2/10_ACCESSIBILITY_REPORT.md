# Accessibility verification

29 November 2026. Target WCAG 2.2 AA; this is not a certification of full conformance.

The reproducible `npm run test:browser` uses headless Chrome against the actual production build, HTTPS and a disposable MongoDB. The development-only axe-core checker runs WCAG A/AA tags including 2.1 and 2.2. No API mock interfaces are substituted for rendered screens. External fonts and map tiles are blocked so provider failures cannot contact third parties.

The final Phase 10 run passed **36 page/viewport checks with zero automated violations**: donor dashboard at 320/390/768/1440, discovery/create/request/profile/inbox/map/delivery/verification/safety/impact at 320/1440, and home/login/volunteer registration/recovery at 320/390/1440. Main document width never exceeded the viewport. Screenshots in screenshots/ contain only synthetic fixture accounts.

Initial scans found dashboard action contrast, listing metadata contrast, disabled-field helper contrast and an indistinguishable inline map link. The underlying components/theme were fixed and the entire browser scan repeated successfully. These rules remain enabled. Browser cookie isolation, real Socket.IO notification, two-tab refresh and all-device sign-out also passed.

Keyboard support uses native controls, explicit form labels, skip-to-content, visible focus, MUI dialog focus management and route focus. Charts retain readable data alternatives; maps retain linked lists. Reduced-motion rules already existed and are preserved. Remaining manual checks: screen reader reading order across complex date pickers/maps, switch access, physical device zoom, provider-backed maps, touch accuracy and all non-default administrator dialogs. Automated checks cannot establish these.

Official checker documentation: https://github.com/dequelabs/axe-core . Its reported incomplete checks require human review. The final combined test report distinguishes role-specific browser coverage added later.

Final review additionally checks all visible interactive control bounds (excluding intentional internal table/map scrolling and invisible native input overlays), keyboard Tab/Enter skip navigation, and tile image origin-only referrer policy. It found and fixed clipped 320px navigation/filter controls and responsive donation tag/review actions. These checks supplement the page-width check because overflow-hiding CSS alone can conceal clipping.
