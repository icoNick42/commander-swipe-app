# Agent instructions: Commander Swipe

If something I ask conflicts with this file, do what I asked and mention the conflict. If it would lose saved data or cost money, check with me first.

## Project
- What this is: a page where I paste a Moxfield deck export and swipe through recommended cards for my commander (right = add, left = skip, up = maybe), then copy the picks back into Moxfield. Mainly for my own use, but kept shareable.
- Design notes: `../Architecture and plan.md` (parent folder). Read it before your first change; it explains the data flow and the saved-data format.
- This folder will be the Git repository and the public GitHub Pages site. Never put anything private here. Notes, drafts, reviews and handoffs go in the parent folder.
- Layout: `DESIGN.md` (colors, sizes and layout rules); `README.md` (public front page); `combos/` (combo lists the page reads, one per commander); `index.html` (layout, styles, page script); `core.js` (pure logic with no page access, loaded with a plain `<script src>`, never as a module, so the page also works when opened straight from the folder; it must also run in Node); `tests/` (Node tests and fixtures).
- No build step, framework, package manager or outside library. GitHub Pages serves the files as-is. Ask before adding any library, font or asset, and tell me its license.
- Preview: serve the folder (`py -m http.server 8000`, then http://localhost:8000). Tests: `node tests/core.test.js`.
- Git: when I say so (from any device, including my phone), commit and push from my PC with git, then check the live link. Before pushing: the tests and page check pass, `git status` shows only the files the change needs, and no `edhrec_*.json` is staged. Otherwise don't commit or push; give me the GitHub Desktop steps. (Changed 2026-11-20: going to the desktop just to push is tedious when I'm working remotely.) Exception: push every build to its own `cycle-NN` branch before the chat ends, even when unfinished. When a build is ready (tests, page check and the PC guards pass), merge it into main and push, so it goes live without waiting for me; leftover steps for me make things messy. (Changed 2026-12-04; this wins over "when I say so" above.) Only one app cycle stays unmerged at a time: a new build waits until the last one is merged or parked on its branch. (Added 2026-11-29, cycle 40 pick 1A; in force Dec 3, loop check pick 4A. For `cycle-NN` branches this wins over "otherwise don't commit or push".)

## Data sources
- Scryfall API (card data, images, role searches): send `Accept: application/json`, keep at least 100 ms between requests, and show card images whole (don't crop them or cover the artist and copyright line).
- EDHREC (`json.edhrec.com/pages/commanders/<slug>.json`, plus `<slug>/budget.json` and `<slug>/<theme>.json`): unofficial and undocumented. At most one fetch per EDHREC page per visit; the budget and theme pages only when that pile is opened. Nothing may depend on it alone; the Scryfall piles (Everything in your colors, roles) must work without it.
- Moxfield: never call its API or scrape it. Input is pasted Export text.
- Commander Spellbook (combos): the page never calls it (its API doesn't allow web pages). `../tools/spellbook_combos.js` asks it about one deck (one request per run) and saves `combos/<commander slug>.json`, which the page reads from its own site. Keep only what the page shows (no copied combo steps; link to Spellbook for those).
- Anything that costs money (a paid API, a service, a purchase) needs my yes first.

## Don't break these
- Saved data lives in localStorage under `cs:` keys only, read and written through the `store` helper. The one exception is `cs:last` (the last loaded deck), which is kept per tab in sessionStorage so closing the tab forgets it. Never use another prefix (other apps on the same github.io address share storage, such as the Trestleboard's `tb:`). Never rename keys or change a saved format without a `v` bump and code that converts old saves.
- The page must keep working when storage is missing or throws.
- "Copy picks" output is one `1 Card Name` per line, nothing else. "Copy whole deck" keeps the pasted export's own lines as they are (minus cut copies) and adds the picks as `1 Card Name` lines at the end. A build's basic lands from Fill follow them as `N Name` lines (added 2026-12-04, cycle 47).
- Carrying swipes over to an edited deck never uses another commander's saves, and Start fresh must put the earlier save back.

## Working rules
- Plan first only when a decision needs me (direction, scope, money). Otherwise build and say what you chose.
- Change only what the task needs. List unrelated problems you notice in your summary and add them to `../Later list.md`.
- When I point out a bad call (a card, a cut, a reason), don't patch that one case. Work out why the logic reached it, fix the rule that produced it so the fix shows up everywhere downstream, and check it across the benchmark decks. A one-card fix only for a truly unique case, and say why. (Added 2026-11-23; where this and "change only what the task needs" pull apart, this wins: the rule is the task.)
- Card price never counts in recommendations, Fit or cuts: I proxy cards. (Added 2026-11-23.)
- Reasons the app shows (Fit, cuts, swaps, why it might stay, the game plan, the deck summary) are short tags joined by `CS.DOT` (a middle dot), not full sentences: a few words each, numbers short, no closing period. (Added 2026-12-04, cycle 51: "I want the reasoning in the app to not include many full sentences. Keep it brief.")
- After a change: run the tests, preview the page, check the console for errors, and read each saved file back. A build that touches plan reads, Fit or cuts also runs the hold-out and the cut test on the PC (`tools\benchmark\bench.ps1`) as "didn't get worse" guards before it's pushed; a cloud stand-in doesn't count. A change that adds or changes a `cs:` key also updates the saved-data section of `Architecture and plan.md`. The page check on Windows runs through a copy that launches Edge (`channel="msedge"`); its 2 Copy checks fail there because of the clipboard's carriage returns. (Added 2026-11-29; in force Dec 3.)
- Edit app files only with scripts that read the file and replace exact text (one match per edit). Keep escapes as text: build any `\u` escape from a placeholder, never type it. After each write, check the file is still plain ASCII outside old comments before sending it to the PC. Test files too: write and change them with the same patch scripts, never a shell heredoc (non-ASCII got in that way twice, cycles 15 and 23; added 2026-11-23).
- A change to saved-data code gets one review by a fresh agent that sees the request and the finished change, not your reasoning. It reports Must / Should / Note.
- Finish with a short summary: what changed, what was checked, what wasn't, and either the commit you pushed or the GitHub Desktop steps.
