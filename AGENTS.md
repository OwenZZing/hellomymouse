# HelloMyMouse development

Run `node project-check.mjs` from the root for a short map and check commands.
Use `node project-check.mjs changed` for a preview of checks suggested by the local Git diff, or give it repository-relative paths after `changed`. Run the relevant groups explicitly. A suggestion never replaces the release checks.

## Find the active code first

- Trainer — follow the module in `frontend/public/surgery-trainer/index.html` and the entry it imports. Do not scan embedded image data or assume the newest-looking filename is used. Keep the notice, language choice, sound opt-in and all three role branches. Check Korean and English text, skip targets and mute recovery in both orientations.
- Confocal — start at `frontend/public/confocal-lab/index.html`. Several CSS layers intentionally coexist. Check the tutorial, quiz retries, guided and free practice, and both orientations. Compare raw RGBA results if changing display math.
- Shared frontend — routes in `frontend/app/(ko)` and `frontend/app/en`. Check both when editing shared navigation, styles or tools. Keep research-specific rules in the research layout. Preserve existing CSP and the iframe routes.
- API — work under `backend/` for the deployed service. The top-level Python tools have separate entry points. Keep provider tests offline. Never commit credentials, real documents, request bodies or user records.

## Verify and hand off

Use Node 24, npm ci under frontend for the Next app, Python with the project's backend requirements and pytest for the API. Match Playwright and both browsers to the versions in .github/workflows. The runner does not install anything. Run `node project-check.mjs all` for cross-cutting web changes. Check git diff and staged files, report skipped checks, and distinguish local builds from deployment. Keep measurements specific to the tested environment.
