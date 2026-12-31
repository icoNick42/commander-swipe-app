# Automated regression checks

From a clean isolated checkout with Node 24.21.0, run:

```sh
npm ci --ignore-scripts --no-audit --no-fund
node node_modules/playwright/cli.js install --only-shell chromium webkit
npm test
```

On Linux, add `--with-deps` to the browser install command when the OS packages are missing. The GitHub workflow uses the same lockfile and test command. It uses the official [checkout v6](https://github.com/actions/checkout/releases/tag/v6) and [setup-node v6](https://github.com/actions/setup-node/releases/tag/v6) actions on one standard Ubuntu runner. GitHub documents standard runner usage for public repositories as free. [GitHub-hosted runner reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners#standard-github-hosted-runners-for-public-repositories)

The workflow runs on pull requests to main, pushes to main and manual dispatch. It has read-only repository access, cancels superseded runs on the same ref and caps the job at 12 minutes. Each local test process has a three-minute limit. Failed test output goes to the Actions job log. Local runs retain separate logs in the printed OS temporary directory. There is no publishing step or artifact upload.

The Node pass runs every top-level `tests/*.test.js`, including the pure Map research tests. Some core assertions skip with an explicit message because they require EDHREC files excluded from the public repository. The browser smoke uses fresh profiles, committed card fixtures, synthetic feed responses and placeholder images. External requests outside the fixture routes are blocked. The preview serves only tracked app assets over loopback.

For Tune filter changes, run `tyvar-feedback.playwright.js` in both browsers. The Tune release gate runs its `filters` journey at the four target widths. The Tune goal row below the card is retired. The goal, mana range, Exclude lands and Card Types disclosure are now tested in one sheet. Role flow checks still exercise the direct Add and Cut meters and the contributor views.

- Desktop Chromium and mobile emulation cover the public sample, exact export, undo and isolation from existing work.
- Mobile WebKit covers navigation, touch targets, Add, Changes, Analysis and reset recovery after reload.
- Chromium covers fresh-profile backup restore, unsupported backup rejection and the retired Map entry point staying absent. Tune covers swap, undo, pin protection and exact export.
- Desktop Chromium and mobile WebKit check exact card function keys and labels across Add, Cut, Tune and Deck. The fixtures cover contextual functions, cards with no recognized function, and missing rules data.

Use [the interface release checks](ux-release.md) for the exact candidate and applicable journeys. Smoke coverage excludes live feeds, installed or offline PWA behavior, physical devices, full discovery, filter and gesture coverage, and human comprehension.

## v12 release checker audit

On `58fbaee66e84427f95bc18ab56ba2120156b41a1`, a real run of the old Map browser suite timed out at `#tuneView .tune-swap` before it reached the obsolete `#openMap` requirement. The old release checker stopped in navigation at the same type of Tune precondition. The v12 page has no Map launch button and retains only a hidden Map dialog. The old preview also omitted `reviewed-mode-context.js`, which v12 loads.

The active checker uses current sample, mobile deck, backup, Tune, Analysis and combo-cut journeys. Historical Map browser scripts still require the retired UI. Older navigation, touch, deck start, card-first start, assessment and combo browser scripts remain outside the active manifest. The baseline probes also found a changed sample source link, different draft role-meter visibility and different Analysis and combo browse controls. Run a current targeted journey for any change in those areas, and record uncovered interactions during release review.

The sample test now checks the section link to the published decklist. The plan backup test verifies v12's checklist and draw-estimate labels, the draw-only explanation and the three role rows. The obsolete layout assertion against `.dk-glance` was removed. The backup schema, restore and retired Map checks still run. The network deny rule exposed image requests from local metadata during backup and restore. The test now supplies placeholder art for those requests.
