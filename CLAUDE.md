# SA Data Hub

South African public data at sadatahub.tech. Next.js (App Router), TypeScript, Tailwind, JSON datasets in git. Vercel deploys every merge to `main`.

Read `docs/PRODUCT_DIRECTION.md` before changing what readers see. The current plan is `docs/plan-map.md`. The open data-refresh tasks in `docs/plan-2026-12.md` are on hold. Lessons from earlier tasks are in `docs/agent-lessons.md` when it exists.

## Rules

- No script, automation or agent loop sends requests to statssa.gov.za. The one exception: the `browse-for-me` skill in Ubayd's own Chrome, while Ubayd is there, a few pages at a time, stopping at any block, with Ubayd's yes before each download. Never read or print `.env` files.
- Every figure shows its source, the source's release date and the date checked. A figure that can't be traced to a held release is not shown.
- Do not publish anything derived from CEF data until CEF agrees.
- Never commit publisher files or Search Console exports.
- Plain English, short sentences, no em dashes.
- No new categories, no database migration, no rate limiting.

## Map

- The map's shapes come from the Municipal Demarcation Board. Credit it, say the shapes are simplified, never commit the raw download and offer no geometry download.
- Keep within the byte budgets in `docs/plan-map.md`. If one can't be met, stop and report. Do not raise it.

## Work

- One task, one branch, one pull request, with the task ID in the branch name and title.
- Commit messages are one plain sentence saying what changed and why, in the style of `git log`.
- Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run validate`, `npm run build`. For `scripts/fuel/`, also `python -m pytest -q scripts/fuel/tests`.
- UI changes are checked at 375 px and 1280 px, light and dark.
- Pull request bodies include a `## Lesson` section.

## Merge policy

Protected paths: `CLAUDE.md`, `docs/plan-2026-12.md`, `docs/plan-map.md`, `LICENSE`, `LICENSE-boundaries.md`, `next.config.js`, `src/middleware.ts`, `.github/workflows/`, `vercel.json`, `package.json`, `package-lock.json`, `src/data/`, and any change that removes or renames a public URL.

Normal rule: the owner merges changes to protected paths.

Only for these task IDs in `docs/plan-2026-12.md` (T0, S1 to S6, O1 to O6, W2, W3), on 27 November 2026 the owner authorised Claude to merge them, protected paths included, once all of these hold: CI is green, the row's done-test passed on the branch, and a fresh reviewer found no blocker. Use a merge commit (`gh pr merge --merge --delete-branch`). After each merge, check the production deployment status. If it fails, stop merging and tell the owner.

For tasks M0 to M10 and M12 in `docs/plan-map.md`, the owner authorised Claude on 28 November 2026 to merge, protected paths included, with no size limit, once CI is green, the row's done-test was re-run on the branch by someone other than the builder, and a fresh reviewer found no blocker. Use a merge commit. Check the production deployment after each merge and stop if it fails. M12 also needs the owner's phone check (M11). Adding a task or widening this rule needs the owner.

Neither permission covers: closing pull requests or deleting unmerged branches, publishing the fuel estimate, anything that costs money, force pushes, or deploying from the command line.
