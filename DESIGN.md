# Command Craft design history

**Archived December 24, 2026.** These examples began November 17, 2026. They preserve the reasons for earlier layout, color, copy and navigation choices. The examples below, including old labels, sizes, shorthand and process directions, are historical. For current work use [project guidance](AGENTS.md) and the [player review gate](docs/ux-release.md). Check the current styles in [index.html](index.html) in both themes.

---

# Design notes for Command Craft

The look and layout rules for `index.html`. Written in PM cycle 4 (2026-11-17). There was no design system before this, so these values are **provisional picks**, not a tested brand. Change them here first, then in the `:root` block of `index.html`, so the two stay in step.

## Spell Glow

- Import opens above the collection. Saved decks and draft builds show full commander images. Drafts have their own confirmed discard and restore controls. The collection link leaves an active deck's changes saved.
- Add Cards and Cut Cards share the card stage. Add keeps the quick lists, filters, and sort. Cut offers a swipe or list view for trimming to 100.
- Tune Deck pairs a card from the current deck with a recommendation at 100 cards. Keep, Pass, Swap, and Undo use the current deck state and card ranking. The pair comes first at every width. One Filters button holds every optional control, and the lines under the pair never repeat the rules printed on the cards.
- Your Deck opens to art, the live count and copy action, recent changes, role cards, and type groups. Changes retains the existing decision lists. Analysis brings together the existing game plan, bracket, role counts, and combos.
- **One phone layout for every deck** (under 900 px, `#app.card-first`). A 48 px deck bar holds the deck's name and its count and opens Your Decks, which has New Deck, Reset Choices, switching and updating. Under it come one row of list buttons that scrolls sideways, the card, its choices, and the role meters above the tabs. A draft and a full deck use the same rows. `fitCutCard()` gives the card whatever height the other rows leave, so add a row only when it is worth making the card smaller.
- **A phone on its side** (under 480 px tall) puts the whole card on the left and the lists, choices and meters on the right, so nobody has to scroll over a card that reads swipes.
- **Details are a tap on the card** on a phone, never a fold beneath it. The swipe hint goes away after three choices.
- **The deck answers in place.** The count in the bar and the role meter that grew move for half a second. Nothing pops up over the card, and the line above the card keeps its height so the card never shifts.
- **Commander art and its credit appear together,** on Your Deck only. Your Deck opens on the commander, the count and Copy side by side, then one sideways shelf of whole cards per type.
- **The start page shows cards early.** Import stays short until something is pasted. Commander ideas are a sideways shelf. The chosen commander replaces the ideas, so the card, the table choice and Start Building fit on one screen.
- The phone uses four bottom tabs. Desktop shows lists at left, the card stage in the middle, and Your Deck at right. Artwork uses the full card frame and has no stamps or color filters. Commander colors are used for light around the card. Reduced motion follows the device setting.

## Principles

1. **The card is the page.** On any screen, the card and the Skip / Maybe / Add buttons fit without scrolling. Everything else (piles, lists, filters) can scroll.
2. **Card images stay whole.** Scryfall's rules: never crop a card or cover the artist and copyright line. Swipe labels (ADD / SKIP / MAYBE) only show while dragging. The one other picture is the commander's art behind the header (cycle 36). It's Scryfall's own art crop, not a crop of the card, and the artist is always named beside it.
3. **Color means the choice.** Green = add, red = skip, amber = maybe, gold = "selected" and the focus ring. The main action is a light button (gold until cycle 68, when it measured the same as Maybe's amber; blue until cycle 36). Every colored control also has a text label, so color is never the only signal. The deck's own colors only tint the background (the spotlight and the pips); they never mark a control.
4. **Cool ink lit by the deck's colors (cycle 68, the "Deck colors" mockup; was cycle 36's warm game table).** A cool near-black page with soft glows in the commander's colors behind the card and the side column, serif headings, and as few boxes as possible. The glows are background only: they never mark a control, never sit under the buttons, and text keeps 4.5:1 over them. Card art is still the brightest thing on the page.

## Colors (CSS variables in `:root`)

Cycle 68 (the "Deck colors" mockup, Dec 7) replaced cycle 36's brown game table with cool ink lit by the deck's colors. The game-table values are in git history (`0cd2063` and before); the first cool blue-gray ones are at `dc73583` and before.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0f1016` | page background (cool ink) |
| `--panel` | `#1a1b23` | buttons, inputs, the plan check |
| `--panel-2` | `#22232d` | raised surfaces: the pile sheet, the menu |
| `--line` | `#2d2f3a` | borders where one is still needed |
| `--line-soft` | `#23242e` | dividers between list rows and side sections |
| `--text` | `#eef0f6` | main text (16.7:1 on `--bg`) |
| `--muted` | `#a3a7b5` | secondary text (7.9:1 on `--bg`, 6.5:1 on `--panel-2`, 4.9:1 or more where a glow peaks; WCAG AA needs 4.5:1) |
| `--title` | `#f6f1e6` | the app name and headings (warm white; Figtree 800 from cycle 83, Fraunces before) |
| `--accent` | `#e0b25a` | gold: focus ring (9.7:1 on `--bg`), selected pile, chip or choice; no longer a button fill |
| `--accent-bg` / `--accent-line` | `#2a2b38` / `#8a6a2c` | older selected states (cool fill, gold edge) |
| `--accent-hover` | `#30323f` | hover on panels |
| `--accent-text` | `#ffe6b0` | text and count on a selected pile or choice |
| `--soft` | `#252733` | cycle 82: every ordinary button's fill (no outline); muted text 6.2:1, text 13.0:1 on it |
| `--soft-2` | `#2e313e` | cycle 82: hover, and the pressed list or side tab; muted 5.4:1, text 11.3:1 |
| (literal) | `#222329` / `#352d22` | cycle 82: the pinned More tile, plain and open (it covers the tiles that scroll under it); muted 6.5 / 5.7:1, gold text 12.8 / 11.1:1 |
| main button (`.primary`) | `#eef0f6` fill, `#0f1016` text (16.7:1), `#ffffff` on hover | the one main action: Load deck, Copy whole deck (since cycle 82 always the big light button under the deck list, `.bigcopy`), Show cards in Filters, Yes on the plan check. Light, so it never reads as Maybe's amber (gold measured 1.01:1 against Maybe; light is 1.7:1 and has no hue) |
| `--glow-1` / `--glow-2` | the commander's colors, toned down, at 30% | soft glows in the page background (set by `showDeckIdentity`; see "Deck colors (cycle 68)") |
| `--add` | `#3fb768` | add |
| `--skip` | `#e0575b` | skip |
| `--maybe` | `#e3b341` | maybe |
| `--error-text` | `#ff8b8b` | error messages |
| `--notice-bg` / `--notice-line` | `#1f2233` / `#3a4366` | notice box |
| (literal) | `#a26ef0` / `#cbb0ff` | Game Changer badge |
| (literal) | `--add` border, `#9be3b4` text | Combo badge, brackets 1-2 |
| (literal) | `--maybe` border, `#f0d68a` text | Combo badge, bracket 3 and up |

Action buttons use their color as the border plus a see-through fill of the same color (12% for Skip and Maybe, 22% for Add, so Add reads as the main action).

## Spacing, shape, type

- Spacing steps: 4, 8, 12, 16, 24 px (`--space-1` to `--space-5`).
- Corners: 10 px for controls (`--r-sm`), 16 px for panels (`--r-md`), fully round for pile chips and the swipe buttons (cycle 36: 8 and 12 before).
- Type (cycle 83, picked from three candidate fonts): **Figtree** for everything, text at 16 px (400-700) and the app name and headings at 800 with -0.01 em letter spacing (-0.02 em on the app name). One file, `fonts/figtree.woff2` (the variable font, weights 300-900, Latin letters only, 20 KB, from the Fontsource package), under the SIL Open Font License (`fonts/OFL-Figtree.txt`). Its letter widths are close to Nunito Sans, so nothing moved. The page never fetches a font from another site; the installed app's offline copy (`sw.js`, cache `cs-shell-v2`) holds it. Before: Nunito Sans with Fraunces headings (cycle 36). Small text 0.85-0.9 rem; the footer 0.78 rem.
- Touch targets: the action buttons are at least 44 px tall.

## Layout

- **Pile row:** (on screens under 900 px it is replaced by the pile pill and sheet, cycle 57, below) chips for the main piles (Best for your deck first since cycle 12, then EDHREC's sections, Combos, Good in any deck; cycle 29 took out Budget and Everything in your colors), then two dropdowns styled as chips: Roles and Themes. A dropdown gets the selected look when one of its piles is open. Under 900 px the dropdowns come first in the row (at most 8.5 rem wide each), so a phone shows them without scrolling sideways.
- **Wide (900 px and up):** two columns. Left: deck bar, piles (wrapping chips), card, buttons. Right (340 px): Added, Maybe, Filters.
- **Narrow (under 900 px):** one column. Since cycle 57: the top row is the app name and a menu button; under it two pills (commander, pile); then the card and the four buttons in one row; a floating picks bar at the bottom. Lists and filters sit below the card. (Before cycle 57 the deck bar, the deck line and a sideways-scrolling pile row sat above the card.)
- **Phone (520 px and under):** the "Commander" label and the header tagline are hidden visually (the label stays for screen readers), and the three "how it works" steps shrink to one line each.
- **Card size:** `width = clamp(200px, min(--card-max, 86vw, (screen height - --chrome) x 0.7176), --card-max)` (`--card-max` is 340 px, 440 px from cycle 21 on screens at least 1200 px wide and 860 px tall), where 0.7176 is the card's width/height (488/680). `--chrome` is the height of everything around the card. Since cycle 57: 433 px from 900 px wide, 319 px from 1200 px wide, 322 px under 900 px (it was 454, 340, 364 and 352 at 520 px and under). The narrow value counts the top row (52 px), the pills (44 px), the stats and Fit lines, the buttons, the hint or swap line and the floating bar (52 px plus 8 px under it), which is reserved even while the bar is hidden so the card doesn't change size after the first pick. If something is added above or below the card, raise `--chrome` by its height.

Checked in cycle 4 (Chrome, fixtures): buttons in view at 375x667, 390x844, 412x915, 768x1024, 1366x700, 1280x860 and 1920x1080. Before this pass they were off screen on all three phone sizes and on 1366x700. Checked again in cycle 5 with the new pile row: all seven still in view; the pile row is the same height as before (3 rows wide, 1 row narrow).

- **Fit line (cycle 6):** one line under the card's stats, "Fit 84 · first reason", cut off with an ellipsis. It opens to all the reasons and stays open from card to card once opened. The Fit number is in `--text` and bold; the rest is `--muted`.
- **Your deck panel (cycle 6):** a closed panel in the side column, between Maybe and Filters, titled "Your deck: Fit N/100" (cycle 14; was "synergy", which is also an EDHREC number on the card).

Checked in cycle 6 (Chrome, fixtures): the buttons and the Fit line are in view at all seven sizes above (now part of `tools/page_check.py`).

- **Name line (cycle 7):** the card name and its badges (not on EDHREC, Game Changer, Combo) share one line; the name shortens with an ellipsis to make room. Before this, badges took their own line, which pushed the buttons 8 px off a 375x667 screen on any badged card. `--chrome` didn't change.
- **Combo badge (cycle 7):** a small button styled as a badge, "Combo: completes N". Pressing it shows the combo list under the Fit line (and hides it again); it starts hidden on every card, so it never pushes the buttons down on its own. Green border for brackets 1-2, amber with "(bracket N+)" for 3 and up.
- **First screen (cycle 7; cycle 14):** Load deck is the main button and the only one that loads a pasted list (the builds list and Your decks open saved ones). Paste from clipboard fills the box (cycle 14: Paste and load next to Load deck was confusing). Then Clear. (Try a sample deck went in cycle 52: it no longer helped.)
- **Your decks (cycle 52):** decks loaded before, above the how-it-works steps (opened last first, ten at most). Each row is one 44 px button (the commander's name in bold, the card count and date, joined by a middle dot, muted under it) plus a muted x (44 px) that takes it off the list, with Undo in a status line right under the list. Two rows for the same commander add the time and a card only that list has ("with Blood Artist"). A tapped row says "Opening..." and ignores more taps until the load ends; an error scrolls into view. Rows are divided by `--line-soft`, no boxes. Hidden when empty.
- **Switching decks (cycle 12):** Update or switch deck (called Change deck until cycle 14) opens the paste screen with a back bar: Back to swiping, then Start a different deck (empties the box; the deck's swipes stay saved). The deck bar keeps one button, so it still fits one row on a phone.

- **Changing the deck (cycle 8):** the side column runs Added, Cuts (only when there are cuts), Deck total (only when there are picks or cuts; amber when over 100), Maybe, Your deck, Filters. Cut buttons use the skip red as their border; a cut card in All cards is struck through with a pressed Keep button.
- **Swap prompt (cycle 8):** after an Add that takes the deck over 100, one line takes the keys line's place under the buttons: "N over 100. Cut [card] [Why? More] [x]". It never wraps (the card name shortens), so the buttons don't move; Why? More opens the reasons below it.
- **Progress link (cycle 8; moved to the floating bar in cycle 57):** under 900 px, once there are picks, maybes or cuts, the keys line showed "2 added · 1 maybe · 1 cut ↓" instead of the drag hint; it scrolls to the lists.
- **Deck line (cycle 8):** one line that cuts off with an ellipsis: "100 cards", plus problems or "swipes kept from your last version" when there are any. The details (lines read, Start fresh) are behind it.
- **Change deck (cycle 8):** opens the first screen with Back to swiping and a line saying an updated paste keeps your swipes; the how-it-works steps are hidden then.

- **Lists (cycle 9):** each Added and Maybe row shows the card's Fit ("Fit 72") in muted small text (cycle 21: a 3-dot meter; cycle 29: no price).
- **Pile dropdowns (cycle 9):** a mouse or touch pick opens the pile at once; with the arrow keys the page waits until they stop (0.7 s) or Enter, then opens it and moves focus off, so the arrow keys swipe again.
- **First screen (cycle 9):** pasting a deck into the box fills it and says how many cards it got; it doesn't load until Load deck.

- **Lists (cycle 14):** every row in Added, Maybe, Skipped, Cuts, Cut ideas, the over-100 list and All cards starts with a 32x45 px card image (Scryfall's small image, whole card, lazy-loaded). Tapping it opens the whole card in a dialog (Close, Escape or a tap outside closes it; arrow keys don't swipe while it's open). Lists show their newest 6 rows, then a "Show all N" button, so the page doesn't run on; on a phone (under 900 px) the lists have no scroll box of their own (All cards keeps one, 60% of the screen). Maybe and Skipped rows have an Add button (green border).
- **Skipped (cycle 14):** a closed panel after Maybe, "Skipped (N)", built only when opened, with "Nothing you skip is lost".
- **Deck total over 100 (cycle 14):** under the total, "To get back to 100, cut N cards" and that many cut ideas (lowest-Fit cards fill in when the clear ideas run out). The swap prompt under the buttons stays while the deck is over 100 (Skip and Maybe don't hide it); x hides it until the next Add.
- **Card stats line (cycle 14):** "$0.33 · in 50% of EDHREC decks · +32% synergy", one line with an ellipsis; the deck count is in its tooltip, and the opened Fit line explains the EDHREC numbers.
- **Pile row on a phone (cycle 14):** a 28 px fade at the right edge shows it scrolls; the open pile's chip is scrolled into view when a pile opens; used-up chips are hidden unless open.
- **Page width (cycle 14):** `html` and `body` clip sideways overflow, so a card flying off to the right never widens the page (iPhone Safari zoomed out to fit it).
- **One commander (cycle 14):** with a single legendary creature, the commander dropdown shows as plain text.
- **Second commander (cycle 43):** a "with" label and menu sit after the commander menu, only when a card in the list can pair with the commander. Its last option is "no second commander". The commander menu starts with legends that leave the fewest cards outside their colors, alone or as a pair, plus the commander the list names. Other legal legends follow under "Colors Don't Fit This Deck". The second commander menu lists every legal pairing, best color fit first. A partner the Commander heading leaves out joins only when the deck's colors need both. The pips show both commanders' colors.

- **Deck line and Sort (cycle 17):** the deck line reads "Deck: 100 cards" and shares its row with the Sort menu at the top right (a chip-shaped select, blue when it isn't Best overall; cycle 65 names). From 900 px up the row stops at the card column, so Sort sits over the card, not over the lists. The summary keeps 11.5 rem free on its right for the menu. The row is 28 px tall (the old line was 20 px plus an 8 px margin), and on phones the layout's top margin dropped 12 to 8 px, so `--chrome` didn't change.
- **Card motion (cycle 17; drag and fly-out changed in cycle 59, see Swipe feel):** the next card sits under the top one (4.5% lower, 95% size, 55% opacity) and steps up to full size while the top card flies off (0.2 s), so a swipe never flashes an empty stage. A card let go short of the line springs back with a small overshoot (0.32 s, `cubic-bezier(0.34, 1.56, 0.64, 1)`). A card that didn't come from underneath (a new pile, Undo, a sort) fades in over 0.18 s. Reduced motion turns all of this off.
- **Button feedback (cycle 17):** buttons scale to 95% while pressed. While a drag is past the line, the button it would pick lights up (a stronger fill plus a 2 px ring in its color); a keyboard or button pick lights it for 0.16 s. Phones that support it buzz briefly (15 ms for an add, 8 ms otherwise).
- **Status line (cycle 17):** colored by the choice (green with a check mark for an add, red for a skip, amber for a maybe); the Added or Maybe count, and the phone's progress link, pulse once.
- **Action buttons on touch (cycle 17):** the arrows (keyboard hints) are hidden on touch screens, so the row has room on narrow phones and wide system fonts; the touch hint names all three swipes: "Swipe right to add, left to skip, up for Maybe."
- **Empty lists (cycle 17):** an empty Added or Maybe shows one muted line on what goes there; Copy picks shows only once there are picks.
- **Pile counts (cycle 17):** a pile that loads when opened (roles, themes) shows no count until it's opened (tooltip: "Loads when you open it"); "..." now only means loading.
- **Deck bar (cycle 17):** the commander menu stops at 24 rem wide; on phones the deck button is a little tighter (8x10 px padding, 0.92 rem).

- **Fit in words (cycle 21, cycle 19 pick A):** the fit line under the card starts with "Strong fit", "Some fit" or "Little fit" (from tie-in: 70 and up, 30 and up, below 30; `CS.fitTier`) instead of "Fit 62". "Little fit" is `--muted`; the others are `--text`, bold. The Fit number and its parts are only in the opened fit line. List rows show the same as a 3-dot meter (7 px dots, 3 px apart: strong all three in `--text`, some two in `--muted`, little one in `--muted`, unlit dots in `--line`), labeled for screen readers and in its tooltip, because the words wrapped the card names in a 340 px column. The Your deck panel's title is "Your deck: game plan and roles"; the deck's score is in its first line. The Sort option is "Fits your list" (tie-in, then Fit; "Fits your deck" until cycle 65).
- **Stats line (cycle 21):** "in 64% of Zurgo decks" (the commander's short name: before a comma, the whole name if 14 characters or less or it starts with "The", else the first word; `CS.shortCommander`) instead of "of EDHREC decks"; the opened fit line says the numbers are EDHREC's.
- **Swap prompt on phones (cycle 21):** at 520 px and under, `.wideonly` text is hidden: "2 over. Cut [card] [Why? (4)] [x]" (wider: "2 over 100. Cut ... Why? Other options (4)"). The Why? button keeps the full words as its label. At 375 px the card name now shows whole (it was "R...").
- **Status line with the swap prompt (cycle 21):** visually hidden (`.vh`) while the prompt shows, so it doesn't repeat it or fall below a 375x667 screen; it stays a live region, so screen readers still hear each swipe.
- **Deck total (cycle 21):** the note reads as a sum: "100 in your deck + 2 added - 1 cut = 101, 1 over 100." The other cut options fold behind a "Show N other cut options" button (not saved; closed on reload).
- **Big screens (cycle 21):** at 1200 px wide and 860 px tall the card can grow to 440 px (1920x1080: 440; 1280x860: 373; 1366x768: unchanged).

## How it closes (cycle 89)

Dec 11: help decks close out more games (plan review step 2, approved Dec 13). The closing check and the Closers pile.

- **Closers row:** in Your Deck's Game Plan card, right after Wins With: the label Closers, then "6 main", "72% by turn 8" and "commander closes" joined by middle dots (`CS.closeItem`, through `CS.gamePlanItems`); a small muted line with the closers by type, the types as labels in title case ("Main: Drain 5, Big Threat 1", a middle dot, "Backup: Burn 3"); "Try:" and the first four Closers pile cards not swiped yet (short names); then Swipe Closers (a soft `.dkgo` button) and, when a win combo is one card away, "Win Combo Pieces (9)" (opens Combos; its title says how many cards finish one). A low check (fewer than `CS.WIN_MIN` main closers, or under 50% by turn 8) adds an amber chip like a short role's: Aim for 2+ or Few to Draw. On a phone both buttons open their pile on the Swipe tab. The Game Plan's (i) adds one short line of tags: "Closers", "cards that end the game", "% chance from the 99 by turn 8" (the commander is not in that chance).
- **Your Build:** the same line as a fold after Wins With, amber with its flag ("(aim for 2+)" or "(few to draw)") when low like the other rows, the same lines inside with link buttons. While the check shows, Wins With keeps its text but never flags: one closer definition flags, so the two rows can't read as the app contradicting itself (c89 fix round).
- **Closers pile:** a main pile chip after EDHREC's piles and before Combos. Its cards are the commander's EDHREC page and the decks-like-yours table's cards that `data/closers.json` knows (one Scryfall lookup per deck for those not loaded yet), in `CS.closerPile`'s order. The tags under the card are its closer type and what it does ("Burn", "Hits Every Opponent", "Backup"), never a share or a deck count; its title has no EDHREC numbers. The reason shows only when it adds to the type ("Drain", not "Drain", "Drains the Table") and is about 40 characters at most (no parenthesis; "Wins Another Way"). It never adds cards to Best for Your Deck or Fill.
- The check reads the deck as the game plan does (the pasted list, or a build's last read), so picks count at the next read; the "Try:" names skip cards already swiped.

## One rule for short, and All Cards by type (cycle 85)

From the Deck tab review handed over by the cycle 81 thread, and one note from the round 5 marks.

- **Fit row in title case:** the job tags under the card ("Works with Zurgo: Tokens", "Pays Off Creatures Dying") go through `CS.titleCase` like the fit badge beside them; a round 5 mark pointed at this row.

- **One "short":** a role is short when the deck has fewer than its usual count. The strip's amber meter, the Roles row's word and chip, and Best's gap cards all use that one rule (`CS.roleWord`; it was 75% of usual for the words, so 6 of ~7 read "about right" beside an amber meter). The chip says how many: Add 1, Add 1-2 or Add 2-3.
- **All Cards by type:** the commander first, then Creatures, Planeswalkers, Battles, Artifacts, Enchantments, Instants, Sorceries, Lands (the way deck sites list a deck; `CS.cardGroup`, `CS.groupDeckRows`), each heading with its count in `--muted`. A build's basics from Fill sit with the lands. The list runs in the page, with no scroll box of its own.

## Round 5: meters, title case, a flat Your Deck (cycle 83)

Dec 10, notes on live cycle 82 (marked screenshots): meters back in the strip, no plan question under the card, capital first letters in labels, a more pleasant font, and a Your Deck that was hard to follow (folded menus stacked on top of each other). Mocked over the live app as round 5; Figtree was picked. This section wins over the older ones below.

- **Strip meters again:** Removal, Ramp, Draw and Wipes are back in the deck strip (`#stripMeters`), as cycles 60-81 had them: a muted label over "have/usual" and a thin bar, amber when short. Phones: under the buttons, one 28 px row; at 100 after changes, Done and Copy Deck take the meters' place (`.deckstrip.isdone`). Wide screens: the strip heads the side column, over the Picks / Your Deck tabs, the meters on their own row.
- **Job tiles are one word:** Best, Removal, Ramp, Draw, Wipes, bold `--text`, no numbers (the counts are the strip's). From 1200 px each is a 36 px row in the pile column.
- **No plan question on the Swipe screen:** the one-line "Plan: ...? Yes / Change / x" is gone (`#planLine`, `--x-plan`). The plan sits in Your Deck with Check Plan (no answer yet) or Change Plan (answered), which opens the whole check in the card's place, as before. A deck with no plan read still gets the whole check first.
- **Title case for labels:** buttons, tabs, headings, sheet titles, pile names, the Sort list and the fit badge ("Strong Fit") put a capital on each word; short joining words stay small after the first word (a, an, the, and, or, nor, but, for, of, in, on, to, with, by, at, as, vs, per): "Best for Your Deck", "Copy Whole Deck", "Show All 100 Cards". `CS.titleCase` does it for names made in code (pile names, Sort, roles, themes); the rest are written that way. Reasons, tags, hints, statuses and sentences stay in sentence case.
- **Your Deck, flat** (`#deckFit`, now a plain region with no fold of its own): cards on `--panel-2`, 16 px corners, 14 x 16 px padding, 12 px apart, each with a plain heading (Figtree 800, 1 rem):
  1. **At a glance:** three stat tiles (`--soft`): Deck Score N/100 (green above the well-liked decks' range, amber below), Strength N/10 with its short tags, Cards N/100 (green at 100, else amber, "3 over 100"). Under them the plan ("Plan" or "Your Plan", in words) and Check Plan / Change Plan, then the Bracket row (cycle 92, `#bracketRow`, the same `.dk-plan` look with no button): the bracket and what puts it there as tags, and the cuts that bring it down one behind the (i).
  2. **Roles:** one row per role: name, "have of ~usual", a 6 px bar with a mark at the usual count (green about right, amber short, blue plenty), and a chip: Good, Plenty, or Add 1-2 / Add 2-3. A short role's Add is a button that opens that job's pile (on a phone, on the Swipe tab).
  3. **Game Plan:** Engine, Wins with, Interaction: a label, the line, and the cards behind it in small muted text, two lines at most.
  4. **Themes:** each theme with two bars, the cards that make it happen (blue `#7fb0ff`) and the ones that reward it (purple `#c49bff`), and the two counts.
  5. **Cut Ideas** (count at the right): the list as before, the first reason in the open.
  6. **Combos:** the two numbers big ("0 in the deck, 44 cards would finish one", with a middle dot), Swipe Combo Pieces (opens the Combos pile), then the close combos with their pieces in the open (three shown).
  7. **Show All N Cards:** the one fold, a wide soft button; open, it reads Hide All Cards.
- **The (i):** each card has one 28 px (i) button (`.dkinfo`, `aria-expanded`, titled "What's this?") that shows what the card means and the longer details (the plan's read, the basic-job cards, Protection, Tutors and Mana in the game plan, the game plan's full lines, every cut reason, the themes' example cards, combos past three, the Spellbook note). Which ones are open lasts for the visit (not saved).

## Beginner friendly (cycle 82)

Dec 10: clearly labeled buttons, not controls that blend into the interface. Four mock rounds; round 4 approved. The layout sections below are older; where they differ, this one wins.

- **Buttons:** every action is a soft-filled button (`--soft`, `--soft-2` on hover) with a bold word and, where it helps, a 16 px line icon; no outlines. One light main button per screen (`.primary`, `.bigcopy`). Gold marks only what's selected.
- **Top row:** the deck as one button (`#deckBtn`, the commander's name and a chevron, 44 px), then Sort, then Filters (`#filtersBtn`, a count badge while any filter is on). The old Deck menu is gone.
- **Your decks** (`#deckSheet`, from the deck button): the deck in use with its summary, Update list and the commander pickers; Other decks (one tap switches); New deck; Copy swipe log at the foot, small. The deck count left the top row.
- **Filters** (`#filterSheet`): card type chips and Hide Game Changers, for any pile (a job and a type together, e.g. Removal + Instant); Reset and Show cards. Saved as before (`cs:settings` v1, no format change).
- **Piles by job:** a row of tiles (`#roleRow`): Best, then the jobs (Ramp, Draw, Removal, Wipes, Protection and the rest), each with a small bar for how full the deck is in that job; a tile's tooltip says how many cards it holds. More (types and themes) is pinned to the row's right end on phones and 900-1199 px, and names the open type pile ("Creatures") in gold. From 1200 px the tiles sit in the pile column under Sort and Filters, the type list under them. Phones 40 px tall tiles, the pile column 36 / 30 px.
- **Best ranks job piles too:** Best for your deck now deals a job pile in fit order (`bestPile`, `rankBest`, the same order the fit pile uses), so the first Removal card is the best removal for this deck, not the most popular. Page only; nothing saved changes.
- **The why line:** the fit word as a badge ("Strong fit"), then whole tags in one row; a tag that doesn't fit drops out rather than ending in an ellipsis.
- **Lists one at a time:** the side column (900 px up) has Picks / Your deck tabs (Your deck holds the game plan and roles, `#deckFit`). Picks, like the phone's Picks tab, shows one list at a time through a switch (`#listSeg`: Added, Cuts, Skipped, Maybe, each with its count), then the total as a big number with short tags ("Deck done", "+3 added", "-3 cut", joined by middle dots; the full sum in its tooltip) and the big Copy whole deck button.
- **Done in the strip:** once changes bring the deck back to exactly 100, the deck strip shows Done and a Copy deck button (it copies the whole deck and reads Copied for a moment), so the line under the buttons keeps its place.
- **Sheets on wide screens** pop under their button (clamped 16 px from the window's edges) instead of sliding up; phones keep the bottom sheet.
- **Art credit** moved to the footer ("Background art: name").

## Phone screen (cycle 57)

Picked Dec 6: declutter the current screen, the first step toward a phone layout with Swipe / Picks / Deck tabs (later). On a 375x667 phone the card was 226 px wide with about 190 px of controls above it; now it is 248 px wide and starts 116 px down. Under 900 px:

- **Top row:** the app name and a 44 px round menu button (hamburger icon, `aria-label="Menu"`), shown only with a deck open. The header's tagline is hidden while a deck is open; the art credit stays.
- **Menu:** a panel under the button (`--panel-2`, 16 px corners, shadow). It holds the deck line ("Deck: 100 cards", opens to the details and Start fresh), Sort, the second commander ("Second commander", only when one can pair), Update or switch deck, Filters (opens the Filters panel and scrolls to it) and Copy swipe log (a test tool, muted; it left the Maybe section). The same nodes move there and back with the screen width (`placeControls`), so their ids and handlers don't change. Escape closes it and returns focus to the button; a tap outside or tabbing away closes it; arrow keys don't swipe while it is open. On wide screens the menu button stays in the header (it doesn't make the header taller) and holds Filters and Copy swipe log only.
- **Pills:** one row, 44 px tall, fully round. The commander pill shows the short name (`CS.shortCommander`) and the card count ("Zurgo 100"), with a chevron when there are several legends; the real menu is see-through on top of it, so it is still the native picker. The pile pill (gold at 16%, like any selected state) names the open pile, or "Cut cards" in cut mode, with a chevron.
- **Pile sheet:** the pile pill opens a sheet from the bottom (a modal `dialog`, so focus goes in and Escape closes it; a tap on the dimmed page closes it too; focus returns to the pill; arrow keys don't swipe while it is open). Top to bottom: Piles and Close, the Add cards / Cut cards switch, the main piles with counts (used-up piles hidden, as the chips did), then Roles and Themes as sections. Picking a pile closes the sheet.
- **Card:** the card's name is no longer repeated under the image (it is in the image and its alt text). It stays as a screen-reader-only line, and shows again if the image fails to load. The badges (Game Changer, Combo) now start the stats line, so the name line is gone on every screen width.
- **Floating bar:** fixed 8 px above the bottom (plus the safe area), up to 440 px wide, `--panel-2`, round: "2 added, 1 maybe, 1 cut" (joined by middle dots) (the progress link; a tap scrolls to the lists) and Copy picks (gold). Hidden until there are picks, maybes or cuts. It sits under the hint or swap line, never over the buttons or the swap prompt (page check at 375x667, 390x844 and 412x915). The footer gets 84 px of room at the bottom while it shows. Since cycle 58 the bar is hidden while a deck is open on a phone (its count moved to the Picks tab's badge); it still exists for the page script.

## Phone tabs (cycle 58)

Dec 6: option B first, then A. Under 900 px, with a deck open, a bottom tab bar splits the page into three views. `--chrome` stays 322 px (the tab bar takes the floating bar's reserved room), so the card is the same size as in cycle 57 (248 px at 375x667).

- **Tab bar:** fixed to the bottom (plus the safe area), `--bg` with a `--line-soft` top line, three equal buttons at least 56 px tall, each a 22 px line icon over a label: Swipe, Picks, Deck. The current tab is gold and has `aria-current="page"`; the bar is a `nav` labeled "Sections". The Picks tab has a badge (green, the picked count) and screen-reader text with the full "added, maybe, cut" line.
- **Swipe:** the top row, the pills, the card, the buttons and the hint or swap line. Nothing below it (the footer is hidden).
- **Picks:** Added, Maybe, Cuts, Skipped, the build panel (deck total, swaps, over 100), Copy picks and Copy whole deck.
- **Deck:** the Your deck panel (opened) and Filters. Menu > Filters switches here.
- **Behavior:** the same nodes are shown and hidden by body classes (`tab-swipe`, `tab-picks`, `tab-deck`), so ids and handlers don't change. The tab is not saved: a reload or a newly opened deck starts on Swipe. Arrow keys only swipe on the Swipe tab. The progress link and Copy fallbacks switch to Picks; the plan check switches to Swipe; leaving Swipe closes the pile sheet. Wide screens are unchanged.

## Out in the open, and the deck as it changes (cycle 60)

Dec 6: on phones too much was tucked away (all three fixes picked), and the deck was hard to keep track of as it changed (a deck bar plus change pops picked). Under 900 px with a deck open; wide screens unchanged. The card stays 248 px wide at 375x667 (`--chrome` still 322 px: the name row went, the tab bar is 50 px, the gaps shrank).

- **Top row:** the app name's row is gone (the name stays for screen readers; the art credit moves into the Deck menu). One row: the commander pill (short name only: the pasted count went, since it went stale after picks), then a **Sort** chip (the native menu see-through on top; gold when it isn't Best overall) and a labeled **Deck** button (opens the menu: deck line, second commander, Update or switch deck, Filters, Copy swipe log). All 44 px, no wrap at 375, 390 or 412 px.
- **Pile row:** the main piles are chips again (34 px tall, the open one gold, scrolling sideways with an edge fade), one tap each. **More** ends the row and opens the sheet (roles, themes, Add cards / Cut cards); with a role, theme or cut mode open it names it, in gold. In cut mode the chips step aside, as on wide screens.
- **Deck strip:** under the buttons (and the swap prompt), 28 px: the last three picks as whole small Scryfall images (a tap opens Picks), the live count ("102/100", amber over 100) and four role meters: Removal, Ramp, Draw, Wipes, each "have/usual" with a thin bar (green at the usual count, amber short). Counts read the deck as it stands (cuts out, picks in), from the one live count every screen shares (cycle 61; it was its own count here before). It updates on every add, cut and undo.
- **Change pop:** after an add or a cut (a swipe, cut mode or the swap prompt), a pill over the foot of the card says what changed in short tags: "+1 removal 4/6, over 100, cut 2" (joined by middle dots), "at 100", "3 to 100". 1.4 s, no pointer events, Swipe tab only; the same words go to a polite live region. Reduced motion: no pill, the words still read out. Undo updates the strip without a pop.
- **Swap prompt on a phone:** reads "Swap out [card]" (the strip carries "102/100"); wide screens keep "2 over 100. Cut".
- **Cut reasons:** plain tags in place of bare scores ("weak fit here", "weaker card"; was "tie-in 30", "strength 26"). The numbers stay in the card's open Fit line, where they're explained.

## One deck truth (cycle 61)

From the UI panel (Dec 6, Must 1, 4, 5 and Should 6, 7, 9); the pick was "One deck truth + safety fixes". The goal: always know where the deck stands, the same on every screen.

- **One count:** the deck as it stands is the pasted list less its cuts, plus the picks. `CS.liveRoles` counts its roles the way the deck read does (a land that draws isn't draw; a wipe isn't removal too) and `CS.liveScore` averages its blended Fit (the read cards, and each pick's own Fit). The page keeps them on `profile.liveRoles` and `S.liveScore` (`liveSync()`, never saved) and redraws the Deck tab on every add, cut and undo.
- **Who reads it:** the deck strip's meters, the Deck tab (the score and short/plenty lines, Roles, the game plan's mana line "Mana: 10 / removal 3 / wipes 1", the Answers line), card captions ("Removal / deck has 4, ~6 typical") and the cut ideas (their "Surplus" and keep rules). Before, the strip counted one way and the rest stayed at the pasted deck.
- **All cards:** the deck as it stands, with its count ("All cards (101)"). Picks are in it, tagged "added", with Remove. Cut cards are listed apart under "Cut (n)" with **Put back** (the old "Keep" button on a cut card read as "keep it cut").
- **Undo after Swap out:** a cut made from the swap prompt (or the over-100 list) for a pick is remembered with that pick (`S.swapCuts`, this visit only). Undoing the pick puts that cut back too, in one step, and the status says so with the count ("Undid: X, and put back Y. The deck is at 100."). The strip's live region hears it; no pop on screen.
- **Copy safety:** once the deck has cuts or is at 100 or more, **Copy whole deck** is the gold button (on the Picks tab, and the floating copy reads "Copy deck"). Copy picks now says "add these lines at the end; don't paste over the list" (pasting picks over the list in Bulk Edit replaced the whole deck), and that cuts aren't in it.
- **Plan check in one line:** on a first visit the card and the buttons show at once, with one line under them: "Plan: [the read]? Yes / Change / x". The chips (the old check) replace the card only after Change, from Your deck, or when there's no read. On a phone the line takes the deck strip's place until it's answered; swiping on is "not now" for this visit (nothing saved; it asks again next visit, and Your deck has it).
- **Done:** at 100 after changes, a green "Deck done: 100 cards." line (in the swap prompt's place) offers **Copy whole deck**, which copies and opens Picks at that button with Moxfield's steps. The strip's count turns green.
- **Why?** on the swap prompt counts the rows it opens ("Why? (5)").
- **Next (done in cycle 62):** cuts and picks that steer toward the short roles, and the Will of the Mardu miss.

## Desktop parity (cycle 67)

Dec 7: the desktop layout lacked some of the phone layout's UX improvements. A probe of the live site at 390, 1024, 1280 and 1366 px found the deck strip, its meters and the change pop were phone-only, desktop said "1 over 100. Cut" where phones say "Swap out", and at 1024x768 the swap prompt, plan line and done line sat under the fold (four rows of pile chips above the card).

- **Deck strip on every width:** on wide screens (900 px up) it heads the side column (count against 100, the four meters, the last picks), with a line under it; on phones it stays under the buttons. `placeControls` moves the one `#deckStrip`; the look moved out of the phone block. A click on the last picks scrolls to Added on wide screens (no tabs there).
- **Change pop on every width:** the same "+1 removal 4/7 / over 100 / cut 1" over the foot of the card after an add, cut or undo with a key, a drag or a button.
- **Swap out everywhere:** the swap prompt reads "Swap out [card]" on every width (the strip shows how far over 100 the deck is).
- **900-1199 px: chips + More,** as on a phone: the main piles in one scrolling row, More opens the pile sheet (roles, themes, Add or Cut cards; 560 px wide, centred). `--chrome` there 433 -> 359, so the card grows (1024x768: 240 -> 293 px) and the swap prompt, plan line and done line show without scrolling. `pileRow()` (phones or 900-1199) decides the chip row's behaviour.
- **Left phone-only, on purpose:** the Swipe / Picks / Deck tabs (wide screens show all three side by side), the labeled Deck menu button (wide screens show the deck line, second commander and Update or switch deck in the open; the menu there holds only Filters and Copy swipe log), the bottom-of-screen picks bar (the Added list is always in view), the sort hint under Sort on phones (no room; wide screens show it beside Sort), and the 248 px phone card sizing.
- **Already the same:** the one-line plan check, the done line, Copy whole deck turning gold, Undo after Swap out, the gap card every third place, the sort names, and the swipe feel (flick speed, momentum, grab-point tilt; the same pointer code runs for mouse and touch).

## Room on the phone, and the installed app (cycle 71)

From the Dec 8 review, at 375 x 667 and 375 x 812. The Swipe tab is sized to fill the screen exactly, so anything that opened under the card pushed what was below it under the fixed tab bar: with the Fit reasons open (they stay open from card to card), Skip, Maybe and Add sat under the bar on every card, and the swap prompt's "Why?" list showed a row and a half.

- **Open reasons take their room from the card.** On a phone's Swipe tab the open Fit reasons sit in one body (`.whybody`), at most 104 px tall (a longer list scrolls inside). `whyRoom()` measures it and sets `--x-why`; the card's width formula subtracts it, and the smallest card drops from 200 to 150 px wide while they're open. The card shrinks whole (never cropped, nothing laid over it), and the buttons, the prompt line and the strip stay where they were. Wide screens are unchanged.
- **Cut options in a sheet.** On a phone, "Why? (n)" on the swap prompt opens the options as a sheet from the bottom (the pile sheet's look and rules: a modal `dialog`, Close, a tap on the dimmed page or Escape; focus returns to Why?). Each row shows the card (48 x 67 px; a tap shows it whole over the sheet), its name and reason tags, and a Cut button 44 px tall. Focus starts on Close, so a stray Enter never cuts a card. Wide screens keep the list in place under the prompt.
- **The plan question and the deck strip together.** The strip used to hide until the plan question was answered; now both show, and the card gives up the strip's 30 px (`--x-plan`) while the question is up.
- **Clear of the tab bar.** The Swipe tab's `main` has the tab bar's height as bottom padding, like the other two tabs, so anything that still runs long (a three-line plan question at 320 px) scrolls clear of the bar.
- **Installed app.** `manifest.webmanifest` (standalone, this folder as its scope, `--bg` as both colors) and the icon in `icons/` (two plain cards and the green add arrow in the app's own colors; original artwork, no card frame, mana symbol or card back). `sw.js` keeps a copy of the page's own files so the installed app opens with no connection; it asks the network first, so a new version still goes live on the next load. `navigator.storage.persist()` is asked once a visit when a deck loads.

## Sort names (cycle 65)

"Recommended" and "Fits your deck" were hard to tell apart, a sign the names didn't work. A fresh-eyes panel weighed them and the coordinator picked these. Keys stay the same (`rec`, `fit`, `played`, `synergy`, `cmc`), so nothing saved changes.

| Key | Name | What it does (the hint) |
| --- | --- | --- |
| rec | Best overall | Strong picks for this commander and your list |
| fit | Fits your list | Ties into your plan and themes, popularity ignored |
| played | Popular with Zurgo | What most Zurgo decks run |
| synergy | Signature cards | Far more common in Zurgo decks than elsewhere |
| cmc | Lowest mana cost | Lowest mana value first |

- **The commander's name:** `CS.shortCommander` without a leading "The" ("The Ur-Dragon" -> "Ur-Dragon"); longer than 14 letters, or a partner pair, reads "this commander" ("What most decks for this commander run"). `CS.sortLabel(key, name)` and `CS.sortHint(key, name)`; the page refills the menu on every render, so it follows a commander change.
- **The hint:** small muted text just left of Sort, on its row, on wide screens (`#sortHint`, the select's `aria-describedby`; under Sort it lay over the card's top). Up to 12rem wide, so the longest hint takes two lines below 1200 px (21rem, one line, from 1200); the deck line keeps its text clear of it (summary padding 24.5 / 33.5rem). On phones the Sort chip sits in the one top row with no room under it, so the line is hidden there and the status line says the name and the hint after a pick ("Sorted: Fits your list. Ties into your plan and themes, popularity ignored."). Nothing is announced on load. Since cycle 82 the hint shows again on wide screens: from 1200 px it sits under Sort and Filters in the pile column (two lines at most), from 900 to 1199 px just left of Sort on its row; phones still hide it.

## Steer by the gaps (cycle 62)

Panel Must 2-3 and Should 8 (Dec 6): picks and cuts follow the short meters, from the one live count.

- **Picks, a layer on the pile only:** while a strip meter (Removal, Ramp, Draw, Wipes) is under its usual count, Best for your deck deals the best-ranked card for a short role in every third place (2nd, 5th, 8th...), sharing those places between short roles by how many cards each is short (`CS.gapQueue`, page `gapPile`; a role five short gets about five places for every one of a role one short). Lands never fill a gap. The rest keep Best order. When a meter fills, its cards go back to their own places. The ranking itself (`CS.recScore`) is unchanged, so the benchmark's r@20 (0.461) is the same by construction; steering the ranking was left out on purpose.
- **General fit and current need are two questions:** the ranking says how well a card fits the commander and the deck. `CS.deckNeed` says whether the deck is short of the card's job, about usual, or well over it. `CS.needOrder` joins them: the ranking stays, short jobs get the places above, and a card whose counted jobs are all well covered moves later in proportion to how far over the deck is. It never leaves the pile. The commander and lands count toward the number shown but not toward "well covered". A card isn't called covered when the commander pays off that job, when the player picked that plan, or when it also protects or finds cards.
- **Where the usual counts come from (`CS.edhrecRoleTargets`):** the commander page's cards, each counted by how many of the commander's decks run it, plus the places the page doesn't list filled at the rate those rarer cards do each job. Scaling the listed cards up to a whole deck instead read about two ramp cards too many, because listed staples hold far more ramp than the rest. The trained order keeps its own copy at the old scaling, since it learned from it.
- **Only the card's own words fill a gap:** a job known only from an outside tag stays in the ranking's order and never supports a "fills a gap" line.
- **Removal is compared by what it does (`CS.removalRead`):** targets by type and by whose permanents they are (controller and owner, `scope`), exile or destroy or bounce, speed, mana, extra costs and what the opponent gets. A gap place goes to a waiting card only when it is at least as good on every one of those facts and better on one. A spell that hits only what opponents control is never better than one that can also target your own cards, and wording about players the reader doesn't know makes no claim. When each card is better at something, the order stays and the details name one comparable card with what is gained and lost.
- **The reason is the order's own data (`CS.addReason`):** card details lead with the same state that moved the card, followed by the counts it used, when the card's effect has to wait, and the removal comparison. No popularity or price in it. Text the reader can't settle gives no line.
- **Cuts never from a short role:** with the live count on, a swap or cut idea never offers a card that holds a role at or under its target (it's "locked"). Cards from a role over its target (e.g. draw 12 vs ~8) get a boost and say so: "surplus Draw / 12 vs ~8".
- **No re-offer this visit:** a card kept in cut mode, or put back from All cards, isn't offered as a cut again until the deck is loaded again (`S.putBack`, never saved).
- **"New, so little play data":** only for a card that is new and also rare on EDHREC (under 5% of decks) and not popular. Emeritus of Woe // Demonic Tutor (2026) was flagged although decks play it.
- **Removal reader:** "deals damage equal to ... to target creature" counts as removal (Will of the Mardu). Changed 0 of 3,360 benchmark-deck cards.
- **Known:** the gap order can shift after an add (a meter fills); the swipe log's place is the Best rank, not the dealt place.

## Swipe feel (cycle 59)

From the research on what makes swiping feel good. The numbers live in one place, `FEEL`, next to the drag code in index.html.

- **Dead zone:** the card stays put until the finger moves 7 px, so a tap doesn't nudge it.
- **Speed counts, not only distance:** a drag counts past the line (30% of the card's width, as before), or with a flick of at least 0.11 px/ms (speed over the last 100 ms) once it has gone 10% of the width, or when where it would be 160 ms later is past the line. A finger that stops before letting go has no speed, so a gentle nudge springs back.
- **Fly-out:** the card keeps going the way it was thrown (its angle too) and starts at the speed it was let go: an ease-out curve (`cubic-bezier(0.2, 0.6, 0.35, 1)`, 3x steep at the start) over 140-280 ms, from distance / speed. It fades only in the last 110 ms. Button and key picks fly straight out in 200 ms, as before, now easing out too.
- **Tilt:** around the point where the card is held (`transform-origin`); held in the top half it turns clockwise going right, held low the other way. Thrown, it ends at up to twice its drag tilt (25 degrees at most).
- **The next card** steps up as the drag goes (up to 60% of the way at the line), then the rest as the top card leaves; it settles back if the card springs back.
- **Buzz:** 6 ms the first time a drag crosses the line (once per drag), then the old 15 or 8 ms when the swipe counts. iPhones ignore web buzzes.
- **Reduced motion:** no grab-point tilt, no stepping-up card, no fly-out (as before). The dead zone and flicks still count.

## Deck colors (cycle 68)

Dec 7: the brown background felt stale. Four mockups; "Deck colors" was picked.

- **Palette:** the table above. Fraunces for headings and Nunito Sans for the rest, as before (Figtree for both from cycle 83).
- **Glows:** `showDeckIdentity` sets `--glow-1` / `--glow-2` from the commander's first and last colors in WUBRG order, at 30%. The colors are toned down and two are shifted so they can't be mistaken for a choice: green leans teal (56, 148, 140), away from Add's green; red leans rose (176, 80, 128; 28 degrees of hue from Skip's red), away from Skip's red. White is a dim warm grey (150, 147, 138) so muted text keeps 4.5:1. Colorless or no deck: a neutral slate (112, 122, 142). Gradients only (no blur, no backdrop-filter), sized in vw/vh, fixed to the screen. Phones: one glow high left, one mid right, both gone by 66% of the height (the buttons start near 75%). Wide screens: one behind the card column, one behind the side column; both gone by 80% (the buttons sit near 90%). The two don't overlap at their bright centres, so text never sits on a double glow.
- **Main button:** light (`#eef0f6`, ink text). "Copy whole deck becomes the main button" (cycle 61) now means it turns light, not gold.
- **Commander art band:** kept, a little less saturated (`saturate(0.75)`) and at 28%, so it sits in the cool page.
- **Kept warm:** the gold focus ring and selected states, the title's warm white, the Maybe amber.

## The game-table look (cycle 36)

Picks from the design-council review: look A, the art banner with color tint, and the fonts stored in the repo. The words (a short verdict with the reasons one tap away) are cycle 37.

- **Commander art:** `showDeckIdentity(cmd)` runs when a commander is picked. If the card has an art crop from `cards.scryfall.io`, it shows behind the top 240 px of the page as `body.has-art::before`. It's faded to 32% and masked to nothing toward the bottom. It's a background, so no height changes and `--chrome` stays the same. "Art: <artist>" sits at the right end of the header. With no art crop there's no banner and no credit. `CS.slimCard` now keeps `art` and `artist` (not saved anywhere).
- **Deck colors:** the two spotlights take the commander's first and last colors in WUBRG order. A colorless commander gets gold. Small pips (12 px circles, plain colors, no Wizards symbols) follow the commander menu, named for screen readers ("Colors: white, black, red"). Hidden at 520 px and under, where the deck bar has no room.
- **Fewer boxes:** side sections (Added, Maybe, Skipped, Your deck, Filters) are divided by a `--line-soft` line, not boxed. Pile chips are a soft 5% fill with no outline. On wide screens (1200 px and up) the pile list is plain text, and the open pile gets a gold bar on its left. Every selected state (pile, dropdown, mode switch, plan chips, Sort when changed) uses gold at 16%.
- **Swipe buttons:** pills. Add is solid green with dark text, so it's the main action. Skip and Maybe keep their tinted outline. Undo has no outline.
- **+1:** an Add (not in cut mode) floats a green "+1" up from the Add button for 0.7 s. Off with reduced motion.
- **Phones (520 px and under):** the deck bar's menu text is 0.92 rem and the gaps are 8 px, so "Zurgo Stormrender" stays whole at 375 px in the wider font.

Checked (cycle 36): the page check's 7 screen sizes (buttons and Fit line in view), plus 11 new checks. Also looked at live with real card art at 1280x860 and 375x667.

## Words (cycle 37)

Explaining its choices is a strength of the app, but the explanations ran long. The rule for any text the page shows:

1. **Verdict first.** Each line leads with the answer in about 8 words, 14 at most ("Deck score 62/100 · above most popular decks"). The page check counts the words of the summary and game plan lines.
2. **The why is one tap away.** The full reason, card names and typical counts go behind the line, using `fold(head, why)` (a line with the same ▸ marker as the Fit line). Nothing the app knows is deleted, only moved. A section's general explanation goes behind a small closed "What's this?" (`tip(text)`).
3. **Numbers bare.** Write "board wipes 1" and put "most decks run about 3" behind the tap. No chains of parentheses.
4. **No "I".** Write "Looks like: going wide. Right?", not "I read this deck as..." (the full game plan line behind the tap still says what the app read when the player's answer differs).
5. **Say good or bad.** Use "Short on" and "Plenty of", or "fewer than most; consider 1-2 more", not "light" and "heavy".

In code: `CS.deckSummary` returns `[{text, why}]`, and `CS.gamePlanItems(g, combos)` pairs a short head with each full line of `CS.gamePlanLines` (which the benchmarks still read). `CS.planShort(route)` gives a plan in the plan check's own words.

## Audit, cycle 9 (against these notes)

Every color in the page is now a token above, apart from the action-button tints (the add/skip/maybe colors at 12-34% opacity) the badge colors listed in the table, and the black behind the card and its shadows. Contrast: no visible text below 4.5:1 (checked live). Still off the notes, left as they are because `--chrome` sizing depends on them: about 40 spacing values outside the 4/8/12/16/24 steps (2, 3, 5, 6, 7, 10, 14, 18 px), and 8 text sizes in use where the notes name 3 (0.75 and 0.8 rem are smaller than the footer's 0.78). Tidy these in one pass with a full size check.

## Known gaps

- Short laptop screens (about 700 px tall) get a small card (200 px wide), because the pile chips take three rows there. A side column for piles would fix it.
- Double-faced cards show the front only.
- No light theme.
- The 8 text sizes (see the cycle 9 audit) are still there; Fraunces only replaced the font on headings, not their sizes.
