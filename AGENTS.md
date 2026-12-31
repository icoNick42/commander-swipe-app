# Working on Command Craft

[Repository](https://github.com/icoNick42/commander-swipe-app) · [Live app](https://iconick42.github.io/commander-swipe-app/) · [Player guide](README.md) · [Interface release checks](docs/ux-release.md)

## Start with the player

- Keep the card and the next decision easy to find. Add discovers cards. Cut proposes removals. Tune compares swaps. Changes reviews decisions. Preserve the current deck, count, undo and a predictable route back.
- Use full card names and short, complete sentences to explain what a player gains, loses or needs. Label controls by their effect. Show the useful result first and let the player open the precise rules, costs and assumptions.
- Say what each number measures. An opening draw estimate cannot establish overall strength. [Commander brackets](https://magic.wizards.com/en/formats/commander) describe table expectations. Verify current guidance and the actual final list. Fill can miss combinations.

## Improve the shared card model

Use the same evidence for familiar and unfamiliar cards. Start with current Oracle text and the [Comprehensive Rules](https://magic.wizards.com/en/rules). Model who acts, legal targets, zones, timing, costs, conditions, actions and outcomes. Follow effects into dependent events. Compare the whole deck before and after an edit, including alternative routes, conflicts, shared resources and lost options. Reuse supported facts across analysis, recommendations and the map.

Fix a general rule. Never key a score or exception to a card name, printing or a unique sentence. Resolve names when rules explicitly reference them. Keep identity lookups separate from judgment. Budget can constrain a search. Price, popularity, tag overlap and link counts cannot prove an upgrade. Say when evidence is missing and decline unsupported advice.

Run finite, decision-focused comparisons. Freeze a baseline, fresh independent cases and success criteria before implementation. Include unseen cards, alternate wording, near misses and harmful changes. Check actual deck choices, false offers, missed opportunities, abstentions and runtime on identical inputs; distinguish verified card mechanics from strategic judgment. Retain exposed cases as regressions. Require fresh validation after tuning, and keep unproven logic private. When continued development is explicitly authorized, save each checkpoint and carry on with the next evidence-backed task without overlapping writers or restarting proven work. Reassess the architecture when repeated comparisons fail to improve decisions. Do not create unrequested recurring jobs or let test infrastructure substitute for decision-quality progress.

## Protect player data and sources

- Work in a clean, isolated checkout. Keep personal decks, raw data dumps, credentials, private research, screenshots and review records outside this public repository. Use synthetic profiles and public fixtures.
- Preserve the existing URL, install scope, storage identifiers and backup formats. Use the existing storage helpers and keep the `cs:` namespace isolated. Handle unavailable storage and preserve unknown versions. Never clear site storage wholesale. Check switching, reload, recovery, copy and restore. Get independent review of save or migration changes.
- Keep pasted imports and compatible exports. Do not scrape deck sites. Describe external lookups accurately. Keep Scryfall requests at least 100 ms apart, request JSON and respect backoff. Keep full card frames, credits and fan-content notices. Cache optional EDHREC lookups and preserve fallbacks. Use the local combo data and link to Commander Spellbook for details. Verify permission, licenses and attribution before using new data or assets. Obtain approval before incurring costs.

## Test and release

GitHub Pages serves the static files directly. The page, styles and UI are in `index.html`. Shared logic is in `core.js`. From the repository root, run `node tests/core.test.js` and the relevant suites in `tests/`. Preview with `python3 -m http.server 8000 --bind 127.0.0.1` and open http://127.0.0.1:8000/. No app build step is required.

For interface changes follow [the release review policy](docs/ux-release.md) on the exact revision, with real interactions on mobile and desktop and proportionate independent validation. Routine, owner-authorized feedback corrections may publish after passing those checks without requiring the owner to personally test a private build. Reserve fresh human decision/review for material design, recommendation-ranking, data, audience, scope or other meaningful risks, unless the owner explicitly authorizes the exact exception. Do not manufacture a review result. [Design history](DESIGN.md) and research examples describe earlier experiments. Use current applicable release checks for decisions.

Publish only authorized, verified changes. Inspect the diff and clean status, coordinate a single writer, fetch latest main immediately before publishing and verify the tested revision advances it. Never force push. If upstream changed, reconcile and retest. Verify the public URL, served files and affected journey. Report the commit, checks, limitations and any unresolved risk.
