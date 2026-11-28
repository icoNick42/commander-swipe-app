# Creators' decks

Opponent decks built by well-known Commander deckbuilders, mixed into the sim tables like rotation decks (same power window). Added 2026-11-28.

- **Where they come from:** `creators` in `decks/pools.json`.
  - The Command Zone's Archidekt account (`GameKnights`): Game Knights, Extra Turns and Command Zone episode decks from Rachel Weeks, Jimmy Wong, Josh Lee Kwai and their guests (Brian Kibler, The Professor, Post Malone and more).
  - Single decks by id: the EDHRECast hosts (Dana Roach, Joey Schultz) and EDHREC's Matt Morgan, Jimmy's personal decks, and Kibler's Game Knights #64 Agatha.
- **Who fills it:** the laptop (the rotation's machine), with `python -m forgesim.creators`. It keeps up to 100 decks: the featured builders first (up to 10 each), then one-off guests. Decks outside the power window wait in `pool.json` "held" until the window moves.
- **They don't retire for age.** A deck only leaves if its score falls outside the window (it goes to `decks/retired`).
- **`pool.json`** lists each deck's builder, show, commander, power and Archidekt link.
- **Add a creator whose decks are on Moxfield:** put the Moxfield export here as `<creator>-<commander>.txt` (commander first, or under a "Commander" heading). The board turns it into a `.dck`.
- **Add an Archidekt creator:** add their account to `accounts`, or a deck to `decks` (with `builder` and `commander`), in `decks/pools.json`.
