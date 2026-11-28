"""Creators: opponent decks built by well-known Commander deckbuilders.

Nick asked (2026-11-28) for decks from online personalities known for their
deckbuilding (Rachel Weeks, Brian Kibler and the like) in the sim rotation.
They live in decks/creators and play like rotation decks: the standing job
draws them for the other seats, inside the same power window. Unlike the
rotation they don't retire after a few weeks; the pool only grows (up to
creators.size) as the creators post new decks.

Where the decks come from (decks/pools.json "creators"):

  accounts  Archidekt accounts that hold a creator's decks. "GameKnights" is
            The Command Zone's: every Game Knights, Extra Turns and Command
            Zone episode deck, from Jimmy Wong, Josh Lee Kwai (JLK), Rachel
            Weeks and every guest (Brian Kibler, The Professor, ...). The
            builder comes from the deck name ("Kibler's Agatha | Game Knights
            #64"); decks with no name in front count as the account's label.
  decks     single Archidekt decks by id, with the builder's name, for
            creators who post links rather than one shared account (the
            EDHRECast hosts, say). "commander" is a check: if the fetched
            deck's commander doesn't contain it, the id is wrong and the deck
            is skipped.
  Moxfield  can't be fetched by the board. Put a creator's Moxfield export in
            decks/creators/<name>.txt instead; the board converts it like a
            chosen opponent.

The refresh (on the rotation's machine, once a week, or daily while short):

  1. Retire decks whose score left the default window (to decks/retired).
  2. Gather candidates: each account's Commander decks, most viewed first,
     plus the listed decks. Stock precons ("... Precon" without "Upgrade")
     are skipped.
  3. Take them builder by builder, round robin: the "featured" builders
     first (the hosts and big-name guests, up to per_builder_max each),
     then everyone else (one-off guests) round robin by their best deck's
     views, at most per_commander deck per commander.
  4. Each deck must load in Forge (all cards known, under 10 AI-weak cards)
     and score inside the default window; one that fails only the window or
     its commander's limit is kept in pool.json "held" and tried again when
     the window moves.

    python -m forgesim.creators            # refresh now
    python -m forgesim.creators --dry-run  # show what it would take
"""

import json
import os
import re
import sys
import time
import urllib.parse

from . import decks as D
from . import power as P
from . import rotation as RT

ROOT = P.ROOT
CRE = os.path.join(ROOT, "decks", "creators")
RETIRED = os.path.join(ROOT, "decks", "retired")
POOL = os.path.join(CRE, "pool.json")

# "Kibler's Agatha", "CZ 760 | Rachel's Upgraded Dakkon"; not "Kykar, Wind's Fury"
OWNER_RE = re.compile(r"^([A-Za-z][A-Za-z0-9.\-]*(?: [A-Za-z0-9.\-]+){0,2})['’]s\s+\S")
SHOW_RE = re.compile(r"(game knights|extra turns|\bcz\b|command zone)\s*#?\s*\d*", re.I)


def conf():
    return RT.cfg().get("creators") or {}


def load_pool():
    try:
        with open(POOL, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {"refreshed": None, "decks": {}, "seen": [], "held": {}}


def save_pool(pool):
    os.makedirs(CRE, exist_ok=True)
    with open(POOL, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(pool, fh, indent=1, sort_keys=True, ensure_ascii=False)
        fh.write("\n")


def due(machine):
    c = conf()
    if not c or not (c.get("accounts") or c.get("decks")):
        return False
    refresh_on = c.get("refresh_on") or RT.cfg()["rotation"]["refresh_on"]
    if machine.lower() != refresh_on.lower():
        return False
    pool = load_pool()
    if not pool.get("refreshed"):
        return True
    if RT._days_since(pool["refreshed"]) >= c.get("refresh_days", 7):
        return True
    if len(pool.get("decks", {})) < c.get("size", 80):
        return "tried" not in pool or RT._days_since(pool["tried"]) >= 1
    return False


def builder_of(name, label, aliases):
    """("Brian Kibler", "Game Knights #64") from a deck name."""
    parts = [p.strip() for p in (name or "").split("|")]
    who, show = None, None
    for p in parts:
        q = re.sub(r"^CZ\s*\d+\s*", "", p).strip()
        m = OWNER_RE.match(q)
        if m and who is None:
            who = m.group(1)
        s = SHOW_RE.search(p)
        if s and show is None:
            show = s.group(0).strip()
    if who is None:
        return label, show
    return aliases.get(who.lower(), who), show


def stock_precon(name):
    return bool(re.search(r"\bprecon\b", name or "", re.I)) and not re.search(
        r"upgrade", name or "", re.I
    )


def account_candidates(acct, c, log):
    """One Archidekt account's Commander decks, most viewed first."""
    user = acct["user"]
    aliases = {k.lower(): v for k, v in (c.get("aliases") or {}).items()}
    out = []
    for page in range(1, int(acct.get("pages", c.get("pages", 10))) + 1):
        q = urllib.parse.urlencode(
            {
                "ownerUsername": user,
                "deckFormat": 3,
                "orderBy": "-viewCount",
                "pageSize": 50,
                "page": page,
            }
        )
        try:
            res = RT.get("https://archidekt.com/api/decks/v3/?" + q)
        except Exception as e:
            log("creators: archidekt search for %s failed: %r" % (user, e))
            break
        rows = res.get("results") or []
        if not rows:
            break
        foreign = 0
        for d in rows:
            owner = (d.get("owner") or {}).get("username")
            if owner and owner.lower() != user.lower():
                foreign += 1  # the search ignored the owner filter
                continue
            if d.get("size") != 100 or d.get("private"):
                continue
            if (d.get("viewCount") or 0) < c.get("min_views", 0):
                continue
            if stock_precon(d.get("name")):
                continue
            who, show = builder_of(d.get("name"), acct.get("label", user), aliases)
            tags = [
                t.get("name") if isinstance(t, dict) else t for t in d.get("tags") or []
            ]
            out.append(
                {
                    "id": d["id"],
                    "name": d.get("name"),
                    "views": d.get("viewCount") or 0,
                    "builder": who,
                    "show": show,
                    "account": user,
                    "tags": tags,
                    "plan": RT.plan_of(tags),
                }
            )
        if foreign > len(rows) // 2:
            log(
                "creators: Archidekt didn't filter by owner %s; stopped that account"
                % user
            )
            return []
        time.sleep(1)
    return out


def listed_candidates(c):
    out = []
    for d in c.get("decks") or []:
        out.append(
            {
                "id": int(d["id"]),
                "name": d.get("name")
                or "%s's %s" % (d["builder"], d.get("commander", "deck")),
                "views": 0,
                "builder": d["builder"],
                "show": d.get("show"),
                "account": None,
                "commander_hint": d.get("commander"),
                "tags": [],
                "plan": d.get("plan") or "unknown",
            }
        )
    return out


def order(cands, c):
    """Featured builders first, round robin among them (so each gets up to
    per_builder_max before the guests start); then everyone else, round
    robin by their best deck's views."""
    by = {}
    for x in sorted(cands, key=lambda x: -(x["views"] or 0)):
        by.setdefault(x["builder"], []).append(x)
    featured = [b for b in (c.get("featured") or []) if b in by]
    rest = sorted(
        (b for b in by if b not in featured), key=lambda b: -(by[b][0]["views"] or 0)
    )
    out = []
    for tier in (featured, rest):
        while any(by[b] for b in tier):
            for b in tier:
                if by[b]:
                    out.append(by[b].pop(0))
    return out


def hint_ok(hint, commanders):
    if not hint:
        return True
    words = [w for w in re.split(r"[^a-z0-9]+", hint.lower()) if len(w) > 2][:1]
    names = " ".join(n.lower() for _, n in commanders)
    return all(w in names for w in words)


def build(x, window, crowded, log):
    commanders, main, owner = RT.fetch_lists(x["id"])
    if x["account"] and owner and owner.lower() != x["account"].lower():
        log("creators: skip %s (owner %s, not %s)" % (x["name"], owner, x["account"]))
        return "foreign", None
    if not commanders or sum(q for q, _ in commanders + main) != 100:
        return "no", None
    if not hint_ok(x.get("commander_hint"), commanders):
        log(
            "creators: skip %s (commander %s, expected %s: wrong id?)"
            % (x["name"], " + ".join(n for _, n in commanders), x["commander_hint"])
        )
        return "no", None
    problems = D.check(commanders, main)
    if problems["missing"] or len(problems["ai_weak"]) >= 10:
        log(
            "creators: skip %s (%d not in Forge, %d AI-weak)"
            % (x["name"], len(problems["missing"]), len(problems["ai_weak"]))
        )
        return "no", None
    commanders, _ = D.to_forge_names(commanders)
    main, _ = D.to_forge_names(main)
    key = RT.commander_key(n for _, n in commanders)
    if crowded(key):
        return "held", {"commander": key}
    score = P.score_lists(commanders, main)
    held = {
        "step": score["step"],
        "label": score["label"],
        "commander": key,
        "method": P.METHOD,
    }
    if not (window[0] <= score["step"] <= window[1]):
        log("creators: hold %s (%s, outside the window)" % (x["name"], score["label"]))
        return "held", held
    fname = "ar%d-%s-%s.dck" % (
        x["id"],
        RT.D_slug(x["builder"])[:16],
        RT.D_slug(commanders[0][1]),
    )
    D.write_dck(os.path.join(CRE, fname), "ar%d" % x["id"], commanders, main)
    entry = {
        "file": fname,
        "name": x["name"],
        "builder": x["builder"],
        "show": x.get("show"),
        "commander": " + ".join(n for _, n in commanders),
        "plan": x["plan"],
        "views": x["views"],
        "power": score["label"],
        "step": score["step"],
        "source": "https://archidekt.com/decks/%d" % x["id"],
        "owner": owner,
        "added": time.strftime("%Y-%m-%d"),
    }
    return "ok", entry


def retire(fname, decks, dry_run):
    decks.pop(fname, None)
    if dry_run:
        return
    src = os.path.join(CRE, fname)
    if os.path.exists(src):
        os.makedirs(RETIRED, exist_ok=True)
        os.replace(src, os.path.join(RETIRED, fname))


def refresh(log=print, dry_run=False):
    c = conf()
    window = RT.cfg()["windows"]["default"]
    size = int(c.get("size", 80))
    per_builder = int(c.get("per_builder_max", 10))
    per_cmd = int(c.get("per_commander", 1))
    pool = load_pool()
    decks = pool.setdefault("decks", {})
    seen = set(pool.get("seen", []))
    held = pool.setdefault("held", {})

    # 1. scores that left the window
    pw = P.load()
    for f in list(decks):
        s = pw["decks"].get("decks/creators/" + f)
        if s and not (window[0] <= s["step"] <= window[1]):
            log("creators: retire %s (now %s)" % (f, s["label"]))
            m = re.match(r"ar(\d+)-", f)
            if m:
                seen.discard(int(m.group(1)))
                held[m.group(1)] = {
                    "step": s["step"],
                    "label": s["label"],
                    "method": P.METHOD,
                    "commander": RT.commander_key(decks[f]["commander"].split(" + ")),
                }
            retire(f, decks, dry_run)

    builders, cmds = {}, {}
    for e in decks.values():
        builders[e["builder"]] = builders.get(e["builder"], 0) + 1
        k = RT.commander_key(e["commander"].split(" + "))
        cmds[k] = cmds.get(k, 0) + 1

    def crowded(key):
        return cmds.get(key, 0) >= per_cmd

    def worth(x):
        if x["id"] in seen:
            return False
        h = held.get(str(x["id"]))
        if not h:
            return True
        if (
            "step" in h
            and h.get("method") == P.METHOD
            and not (window[0] <= h["step"] <= window[1])
        ):
            return False
        return not crowded(h["commander"])

    # 2. candidates
    cands = listed_candidates(c)
    for acct in c.get("accounts") or []:
        cands += account_candidates(acct, c, log)
    ids, uniq = set(), []
    for x in cands:  # a listed deck may also turn up under its account
        if x["id"] not in ids:
            ids.add(x["id"])
            uniq.append(x)
    cands = [x for x in order(uniq, c) if worth(x)]
    log("creators: %d candidates worth a try" % len(cands))

    # 3./4. take, builder by builder
    foreign = {}  # account -> decks it turned out not to own
    for x in cands:
        if len(decks) >= size:
            break
        if foreign.get(x["account"], 0) >= 3:
            continue  # the owner filter isn't working for this account
        if builders.get(x["builder"], 0) >= per_builder:
            continue
        if dry_run:
            log(
                "creators: would try %s (%s, %s views)"
                % (x["name"], x["builder"], x["views"])
            )
            decks["ar%d" % x["id"]] = {
                "builder": x["builder"],
                "commander": "?%d" % x["id"],
            }
            builders[x["builder"]] = builders.get(x["builder"], 0) + 1
            continue
        try:
            kind, got = build(x, window, crowded, log)
        except Exception as e:
            log("creators: %s failed: %r" % (x["name"], e))
            continue
        time.sleep(1)
        if kind == "foreign":
            foreign[x["account"]] = foreign.get(x["account"], 0) + 1
            continue
        if kind == "held":
            old = held.get(str(x["id"])) or {}
            old.update(got)
            held[str(x["id"])] = old
            continue
        seen.add(x["id"])
        held.pop(str(x["id"]), None)
        if kind != "ok":
            continue
        decks[got["file"]] = got
        builders[got["builder"]] = builders.get(got["builder"], 0) + 1
        k = RT.commander_key(got["commander"].split(" + "))
        cmds[k] = cmds.get(k, 0) + 1
        log("creators: add %s (%s, %s)" % (got["name"], got["builder"], got["power"]))

    today = time.strftime("%Y-%m-%d")
    pool["tried"] = today
    if (
        not pool.get("refreshed")
        or len(decks) >= size
        or RT._days_since(pool["refreshed"]) >= c.get("refresh_days", 7)
    ):
        pool["refreshed"] = today
    pool["builders"] = dict(sorted(builders.items()))
    pool["seen"] = sorted(seen)
    pool["held"] = dict(sorted(held.items(), key=lambda kv: int(kv[0])))
    if dry_run:
        log(
            "creators (dry run): %d decks, builders %s" % (len(decks), pool["builders"])
        )
        return pool
    save_pool(pool)
    P.update(log=log)
    return pool


if __name__ == "__main__":
    refresh(dry_run="--dry-run" in sys.argv[1:])
