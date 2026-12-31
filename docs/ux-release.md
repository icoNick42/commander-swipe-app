# Player review before an interface release

Publication requires real browser checks and proportionate independent review of the exact candidate. Routine owner-authorized feedback corrections may ship after those checks; the live app is the normal feedback surface. A fresh uncoached human review is required when a material design decision, recommendation-ranking change, data risk, audience or scope change, or other meaningful unresolved risk needs the owner, unless they explicitly authorize an exact exception. A working button can still be unclear: preserve observed failures and independent evidence. Do not invent a player review or claim that the human-review checker passed when it was not applicable.

## What a player should experience

Start each review with a card and a goal. Ask the player to predict the next screen or the change to their list **before** tapping. Compare that answer with what actually happened.

- Add discovers cards. Cut removes cards. Tune swaps cards. Changes reviews decisions. An add must leave the player browsing. Only Cut Cards proposes removals. Confirm the badge count, then check Changes and Analysis with one and two additions pending.
- Show the full deck or commander name, one clear next action and an honest count. Keep technical terms, queue sizes and inferred judgments out of the way. Check the header with a long name, artist credit, enlarged text and safe insets.
- Put the visual result first. A player should be able to explain a combo from its cards and then find the setup, costs, dependencies and source. Check a pair, its extension and a near miss. Separate missing prerequisites, conditional results, table intent and archived labels.
- Say what a number measures. Have the player explain an early draw estimate and the role goals. Compare an incomplete list with the same list at 100. Never imply a win rate, overall power, guaranteed finish or that a card over a target is expendable.
- Show the deck as a whole before asking the player to drill into a card. Verify direction, dependencies, a connection away from the commander and a support card without a recognized link. Only show evidence-backed relationships. Keep unknowns distinct from conflicts and unassessed cards.
- Block a release when an action surprises the player with lost work, a misleading claim, a hidden control or a silent switch of task. Repair and rerun the affected journey on the actual revision.

## Prepare

Use a clean isolated checkout, Node 18+ and the existing Playwright test setup with Chromium and WebKit. The app has no new runtime dependencies. Give each candidate a new evidence directory **outside** the public repo. Never include personal decks, accounts or player screenshots. Use public sample cards, a synthetic import, and a fresh browser profile for each player.

```sh
node tests/ux-release.js candidate ../player-review
node tests/ux-release.js serve 8650
```

The first command starts a loopback server for the tests. It captures logs, screenshots and the Git revision. It stops short of approval. The second command runs the same checkout at http://127.0.0.1:8650/ for hands-on review. Stop it with Ctrl+C. Record the full SHA, address, viewport, engine and whether card feeds, clipboard or safe areas are simulated.

Use the full run for changes across the app. For a bounded change pass the affected groups after the directory, e.g. `candidate ../review-2 decks map`. Use the same groups for verification. Navigation, backup/restore and mobile touch checks always run. Include every affected group.

| Group | Automated journeys |
| --- | --- |
| core | Home, sample, discovery, import, filters, Add/Cut/Tune, Changes, export, fresh restore, mobile bars and scroll limits |
| decks | New import, naming the commander when the list doesn't, draft, switching and canceling, per-list reset, reopen, undo, quota and stale data |
| tune | Predictable Keep, Skip, Swap, quick double taps, repeated taps when swaps run out, preview, recap, paired undo and one cut per pending add in Cut Cards |
| analysis | Actionable gaps, odds, score boundaries, 99/100/101, actual post-swap values, undo and abstention |
| combos | Illustrated recipes, named pieces, conditional results, paired cuts, failed list loads and 108-card recovery |
| map | Whole-deck exploration, evidence, card focus, zoom, access, conflicts, return and edits |

For combo changes, give the player a list and a card under consideration. Ask what playing it enables, what resources remain, and how they would describe it to the table. Record their answer before disclosing the test key. Verify the equalities in `tests/combo-evidence.test.js`, including zero net mana, a real surplus, and a counter-dependent case.

## Before opening the map

Write a short answer key **before** inspecting the candidate. The current trial uses Scions & Spellcraft. For the map check, use the already reviewed Deadly Disguise fixture or another public development list. Never use sealed scoring cases for a player review. Check the printed conditions against Oracle and pin the reference. Include at least two supported interactions, a near miss and a required support card whose value the map may not describe. Keep the key away from the player.

In the Deadly Disguise test deck, a player can attack with a face-down Master of Pearls, use Kaust to turn it up, and give the team +2/+2 before combat damage. Trail of Mystery can also give the face-up creature +2/+2. Beast Whisperer can draw on casting a creature face down, never just for turning it face up. Arcane Signet still helps cast spells even if there is no line for its fixing. Check against the card text in `tests/fixtures/manafold_precons_c80.json`, the current Oracle text and [combat and face-down rules](https://magic.wizards.com/en/rules). These are consumed development examples.

Ask the player to find a plausible way to close the game and locate a support card, with no hint that a particular route is guaranteed. Record **valid examples omitted** separately from **incorrect claims shown**. Distinguish a filtered link, no recognized pair in the assessed set and unassessed data. An absent link is never a cut recommendation. Report missing coverage to the scoring owner. Navigation can pass with disclosed gaps. Unsupported claims need correction.

## Give tasks only

Choose someone familiar with Commander who has neither worked on nor seen this change. A fresh independent evaluator can run this check, with their role stated. Do not present an automated test as a real player. Supply only the candidate, a disposable list and a goal at a time. Keep code, selectors, button names, prior explanations, route hints and expected answers out of the briefing.

- Find a useful upgrade, pass one you dislike, try one and show what changed. Put the deck back as it was.
- Try a new commander halfway through working on your list. Return to the first deck. Clear your decisions, change your mind and recover the work after reopening.
- Find two different ways your cards work together, including one away from the commander. Explain what must be true for one to work. Explore further and find your way back.
- Decide what to improve next and what the numbers tell you. Save a copy and reopen it in a clean profile.

Before each consequential tap, record what the player expects. Then record what they saw, any detour or surprise, and the outcome. If they need help, record a failure before offering it. Do not count a coached repeat as independent evidence.

## Check the result

- [ ] **Findability.** New, resume, reset and the map take one or two clear decisions. The active deck and destination stay obvious. Back, close and finish return to a predictable place. No hidden mode switches, ambiguous Keep/Skip actions, duplicate routes or stale prior-action messages.
- [ ] **Readability.** Inspect 320 and 390 px mobile WebKit and desktop Chromium, system light and dark. Check keyboard focus, contrast, long names and larger text. Inspect screenshots and use actual taps near outer corners, sticky controls and the bottom of long panels. Essential touch controls have at least 44 by 44 CSS px. Try zero and simulated safe insets, rotation and changing viewport height. Focus and dismiss the import keyboard with enlarged text and a bottom inset. Check the active field, Back and submit by coordinates. Record physical device tests separately.
- [ ] **Clarity.** The player sees the action and its consequence first. Extra rules and calculations are optional. Check card counts versus points, estimate versus win rate, and power versus bracket. Trace any recommendation or arrow to real evidence.
- [ ] **Cut Cards.** Add two cards and keep browsing. The Cut Cards badge should show two. Check that Add, Changes and Analysis show no suggested removals. Open Cut Cards, compare Swipe and List, review a different option, then resolve each addition once. Verify a late tap cannot cut twice, review the changes and undo both swaps. Also test Whole deck and a deliberate manual edit. Run `node tests/combo-cuts.playwright.js URL webkit` and repeat with `chromium` when changing cut eligibility.
- [ ] **Integrity.** Compare totals and full exports through add, cut, swap, undo, switching, reload and recovery. Confirm what reset will remove. Verify other versions, drafts, protection and saved choices remain intact. Check interrupted storage and stale controls. Use the separate save review when data code changes.
- [ ] **Exploration.** Verify the player finds the map, follows a link beyond the commander, can zoom, recenter and return with edits intact. Inspect alternate paths, missing evidence and a conflict if available. No invented connections, route guarantees or weight-by-link-count claims.

Block on any lost data, wrong scope, false result, inaccessible essential action or unresolved critical/high issue. Record lower-priority findings and limitations. Add a regression for each reproduced defect. Fix blockers and obtain new evidence for the revised candidate before publication.

## Verify and release

After the blind session, fill the generated private `review.json` from actual observations. Include predictions, resulting state, evidence references, device limitations and unresolved severity counts. Keep names and private notes out of the repository. Record the checkout’s independent save review separately when applicable.

```sh
node tests/ux-release.js verify ../player-review
```

This command checks the recorded revision, scope, test logs, images and review when a human review is required; it never pushes. Routine authorized corrections use applicable exact browser and regression results, independent review, permission, clean status and latest upstream checks. Confirm the public entry point, exact assets and affected workflows after deployment. Hold release for a material unresolved defect or missing required evidence; record any inapplicable or unavailable check honestly.
