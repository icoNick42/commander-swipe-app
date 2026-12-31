# Player review before an interface release

Publication requires real browser checks and proportionate independent review of the exact candidate. Routine owner-authorized feedback corrections may ship after those checks; the live app is the normal feedback surface. A fresh uncoached human review is required when a material design decision, recommendation-ranking change, data risk, audience or scope change, or other meaningful unresolved risk needs the owner, unless they explicitly authorize an exact exception. A working button can still be unclear: preserve observed failures and independent evidence. Do not invent a player review or claim that the human-review checker passed when it was not applicable.

## What a player should experience

Start each review with a card and a goal. Ask the player to predict the next screen or the change to their list **before** tapping. Compare that answer with what actually happened.

- Add discovers cards. Cut removes cards. Tune swaps cards. Changes reviews decisions. An add must leave the player browsing. Only Cut Cards proposes removals. Confirm the badge count, then check Changes and Analysis with one and two additions pending.
- Show the full deck or commander name, one clear next action and an honest count. Keep technical terms, queue sizes and inferred judgments out of the way. Check the header with a long name, artist credit, enlarged text and safe insets.
- Put the visual result first. A player should be able to explain a combo from its cards and then find the setup, costs, dependencies and source. Check a pair, its extension and a near miss. Separate missing prerequisites, conditional results, table intent and archived labels.
- Say what a number measures. Have the player explain an early draw estimate and the role goals. Compare an incomplete list with the same list at 100. Never imply a win rate, overall power, guaranteed finish or that a card over a target is expendable.
- Show the deck as a whole before asking the player to drill into a card. In Analysis, check that the player can find a role gap and inspect the cards and assumptions behind it.
- Block a release when an action surprises the player with lost work, a misleading claim, a hidden control or a silent switch of task. Repair and rerun the affected journey on the actual revision.

## Prepare

Use a clean isolated checkout and the [regression setup](regression.md) with Chromium and WebKit. Give each candidate a new evidence directory **outside** the public repo. Never include personal decks, accounts or player screenshots. Use public sample cards, a synthetic import, and a fresh browser profile for each player.

```sh
node tests/ux-release.js candidate ../player-review
node tests/ux-release.js serve 8650
```

The first command starts a loopback server for the tests. It captures logs, screenshots and the Git revision. It stops short of approval. The second command runs the same checkout at http://127.0.0.1:8650/ for hands-on review. Stop it with Ctrl+C. Record the full SHA, address, viewport, engine and whether card feeds, clipboard or safe areas are simulated.

Use the full run for changes across the app. For a bounded change, pass every affected group after the directory, for example `candidate ../review-2 decks tune`. Use the same groups for verification. Sample entry, mobile navigation and backup/restore always run.

| Group | Automated journeys |
| --- | --- |
| core | Home and sample, exact export and undo, mobile Add, Cards, Changes and Analysis, reset and reload recovery, and fresh-profile backup restore |
| decks | Commander selection for pasted lists, partners, per-list reset, cancel, reopen, undo, quota and stale data |
| tune | Compared actions, pin protection, swap and undo, one-visit choices, and exact exports |
| analysis | Deck grid, list and search, card facts, role and opening-draw estimates, plan and combo inspection |
| combos | Combo inspection, paired and manual cuts, 108-card recovery and undo |

For combo changes, give the player a list and a card under consideration. Ask what playing it enables, what resources remain, and how they would describe it to the table. Record their answer before disclosing the test key. Verify the equalities in `tests/combo-evidence.test.js`, including zero net mana, a real surplus, and a counter-dependent case.

## Give tasks only

Choose someone familiar with Commander who has neither worked on nor seen this change. A fresh independent evaluator can run this check, with their role stated. Do not present an automated test as a real player. Supply only the candidate, a disposable list and a goal at a time. Keep code, selectors, button names, prior explanations, route hints and expected answers out of the briefing.

- Find a useful upgrade, pass one you dislike, try one and show what changed. Put the deck back as it was.
- Try a new commander halfway through working on your list. Return to the first deck. Clear your decisions, change your mind and recover the work after reopening.
- Find a combo in Analysis. Explain what must be true for it to work, inspect the cards and return to the deck.
- Decide what to improve next and what the numbers tell you. Save a copy and reopen it in a clean profile.

Before each consequential tap, record what the player expects. Then record what they saw, any detour or surprise, and the outcome. If they need help, record a failure before offering it. Do not count a coached repeat as independent evidence.

## Check the result

- [ ] **Findability.** New, resume and reset take one or two clear decisions. The active deck and destination stay obvious. Back, close and finish return to a predictable place. No hidden mode switches, ambiguous Keep/Skip actions, duplicate routes or stale prior-action messages.
- [ ] **Readability.** Inspect 320 and 390 px mobile WebKit and desktop Chromium, system light and dark. Check keyboard focus, contrast, long names and larger text. Inspect screenshots and use actual taps near outer corners, sticky controls and the bottom of long panels. Essential touch controls have at least 44 by 44 CSS px. Try zero and simulated safe insets, rotation and changing viewport height. Focus and dismiss the import keyboard with enlarged text and a bottom inset. Check the active field, Back and submit by coordinates. Record physical device tests separately.
- [ ] **Clarity.** The player sees the action and its consequence first. Extra rules and calculations are optional. Check card counts versus points, estimate versus win rate, and power versus bracket. Trace any recommendation or arrow to real evidence.
- [ ] **Cut Cards.** Add two cards and keep browsing. The Cut Cards badge should show two. Check that Deck → Changes shows a suggested-cut card and the existing decision history. The card opens Cut Cards, where the player can compare the card feed and Cut List and act on an option. Verify a late tap cannot cut twice, review the applied changes and undo them. Try a role meter, clear it with Any Role, and make a deliberate manual edit in Deck Cards. Run `node tests/combo-cuts.playwright.js URL webkit` and repeat with `chromium` when changing cut eligibility.
- [ ] **Integrity.** Compare totals and full exports through add, cut, swap, undo, switching, reload and recovery. Confirm what reset will remove. Verify other versions, drafts, protection and saved choices remain intact. Check interrupted storage and stale controls. Use the separate save review when data code changes.
- [ ] **Analysis.** Verify the player can explain a role gap or combo, inspect the evidence and return with edits intact. Check conditional results and missing evidence.

Block on any lost data, wrong scope, false result, inaccessible essential action or unresolved critical/high issue. Record lower-priority findings and limitations. Add a regression for each reproduced defect. Fix blockers and obtain new evidence for the revised candidate before publication.

## Verify and release

For a material change that needs human review, fill the generated private `review.json` after the uncoached session. Include predictions, resulting state, evidence references, device limitations and unresolved severity counts. Keep names and private notes out of the repository. Record the checkout’s independent save review separately when applicable.

```sh
node tests/ux-release.js verify ../player-review
```

For an owner-authorized routine feedback correction, use `node tests/ux-release.js verify-routine ../player-review` with the same groups as the candidate. It checks the exact revision, scope, logs and screenshots. Record independent validation of the affected journey and owner authorization separately. Leave the human-review record blank when a human session is inapplicable.

Both paths require the applicable exact-revision tests, clean status, the latest upstream check and authorization before publication. Confirm the public entry point, served assets and affected workflows after deployment. Hold release for a material unresolved defect or missing required evidence. Record any inapplicable or unavailable check.
