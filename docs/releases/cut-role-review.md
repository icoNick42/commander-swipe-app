# Role browsing in Cut and deck review

In **Cut Cards**, tap Removal, Ramp, Draw, Wipes or Wipe tags to see cut options counted for that role. The card feed and **Cut List** use the same whole-deck recommendation order. **Any Role** clears the filter. An empty role shows how to switch roles.

Open **Deck → Changes** to see the current deck count and the next suggested cut alongside your Added, Maybe, Skipped and Applied Cuts history. Select the suggestion to open Cut Cards. Use **Undo** in Cut Cards or **Put Back** on an applied cut to recover a card.

To exercise the reviewed flow with synthetic cards and fixture responses, run `node tests/role-members.playwright.js URL chromium cut-role-review` and repeat with `webkit` against the guarded preview. The scenarios cover the role filters, Changes navigation, and cutting and undoing at 106 cards.
