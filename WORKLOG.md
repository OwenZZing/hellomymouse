# HelloMyMouse engineering history

Keep this file in Git alongside the code. Add a dated entry for a release or consequential fix. Record what changed, why, verification, revision and any unresolved item. Correct past entries by adding a follow-up. Do not include names of users, raw logs, patient or research records, access details or accounting data.

For a fresh six-month index run `node history.mjs` in a full checkout. It is generated locally from the current branch, including new commits automatically. Older reachable changes remain in Git. For a particular entry use `git show --stat <revision>`. Check out a prior revision in a separate worktree to compare it without changing the current working tree. A source revision alone does not certify deployment.

## 2027-01-02

| Revision | Change and evidence |
|---|---|
| [#37](https://github.com/OwenZZing/hellomymouse/pull/37) | Improved dialogue legibility and skip targets. The trainer suite covers both languages and tablet orientations, mute recovery and the three intro branches. |
| [#38](https://github.com/OwenZZing/hellomymouse/pull/38) | Added confocal tablet checks and navigation back to the site. Keep the tutorial, retry scoring and free practice in coverage. |
| [#39](https://github.com/OwenZZing/hellomymouse/pull/39) | Pruned superseded game files after tracing active entries. Recheck imports before removing assets from later releases. |
| [#40](https://github.com/OwenZZing/hellomymouse/pull/40) and [#41](https://github.com/OwenZZing/hellomymouse/pull/41) | Reduced repeat requests and released idle server resources after heavy work. Track billing separately from code changes. |
| [#42](https://github.com/OwenZZing/hellomymouse/pull/42) | Moved five existing PNGs out of the entry module graph. Static JS including the loader fell from 6,858,346 to 1,349,392 bytes for v2.32. Confocal matched 643 RGBA comparisons. The homepage loads shared CSS before any research-only CSS. Both simulator checks and production deployment passed. |
| [d29496e](https://github.com/OwenZZing/hellomymouse/commit/d29496e2e56fe862ab74f554f95c139367145f81) and [#43](https://github.com/OwenZZing/hellomymouse/pull/43) | The new v2.33 animation reintroduced inline artwork. The asset check caught it. The same five references are restored in [9f68d55](https://github.com/OwenZZing/hellomymouse/commit/9f68d5503a5317589d147e12604287b21b920986) and the tested branch. The animation remains intact. Local trainer tests passed in WebKit and Chromium, 68 views each. Use the project runner to rediscover the active entry before editing. |

## Next entry

Add the date, revision or PR, reason, checks with their scope, and any remaining follow-up. Keep this short enough to review before returning to a feature.
