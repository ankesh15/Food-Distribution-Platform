# FoodShare development instructions

Read this file at the start of every development session. Review the [cumulative development progress report](docs/v2/DEVELOPMENT_PROGRESS.md) for the current phase and unresolved work. The objective is to make FoodShare a secure, reliable, scalable, maintainable, production-grade food redistribution platform.

## Mandatory rules

1. Always inspect existing source code before modifying it.
2. Understand the current architecture, dependencies, routes, database schemas and business logic.
3. Preserve all working functionality unless replacement is explicitly justified.
4. Never introduce fake analytics, fake GPS tracking, hardcoded success responses or placeholder implementations presented as complete features.
5. Never expose, overwrite or commit real credentials, tokens, passwords or environment secrets.
6. Never use destructive Git commands or discard existing user changes.
7. Never perform destructive database operations without explicit approval.
8. Use isolated development and test databases.
9. Follow secure coding practices and OWASP guidelines.
10. Validate and sanitize all external input.
11. Enforce authentication, authorization and resource ownership on the server.
12. Maintain backward compatibility wherever reasonably possible.
13. Avoid unnecessary dependencies and overengineering.
14. Write clean, modular and maintainable code.
15. Add regression tests for every confirmed bug fix.
16. Test every new feature, including failure cases.
17. Never claim a test passed unless it was actually executed successfully.
18. Do not disable tests, validation or security controls merely to obtain passing results.
19. Document important architectural decisions and trade-offs.
20. Do not proceed to the next development phase automatically. Wait for the user to authorize it.

## Phase completion requirements

Maintain development documentation under `docs/v2/`. At the end of each phase, append a dated entry to the [cumulative development progress report](docs/v2/DEVELOPMENT_PROGRESS.md), preserve previous entries, and report the following items to the user. State explicitly when an item does not apply or a check was skipped or blocked.

- Problems discovered.
- Changes implemented.
- Files created, modified or removed.
- Reasons for important changes.
- Security implications.
- Database migration requirements.
- Environment configuration changes.
- Commands executed.
- Actual test results.
- Remaining issues and blockers.
- Manual verification steps.
- Recommended next phase.
