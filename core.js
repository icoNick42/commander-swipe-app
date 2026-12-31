/*
 * Command Craft core logic.
 *
 * Pure functions with no page access, so the same file runs in the browser
 * (loaded with a plain <script src="core.js">, which makes `CS` a global)
 * and in Node for the tests (require('./core.js')). The one exception is the
 * `store` helper, which is handed its storage object (or finds localStorage
 * itself, safely).
 *
 * Design notes: ../Architecture and plan.md
 */
(function (root) {
  "use strict";

  var CS = {};
  // Optional research-only public mode evidence. A proof is attached to this
  // freshly slimmed object in memory, never to its serialized/cached data.
  var reviewedBinding = root.CSReviewedModeContext || null;
  if(typeof module!=="undefined"&&module.exports){
    try{reviewedBinding=require("./reviewed-mode-context.js");}catch(_){reviewedBinding=null;}
  }
  var reviewedProofs=typeof WeakMap==="function"?new WeakMap():null;
  var reviewedObserved=new Map(); // later incompatible observations invalidate current-session proofs
  var reviewedPrinting=new Map(); // invalidation only; NEVER a source-binding lookup
  function reviewedSlimStamp(card){
    return JSON.stringify([card.id,card.oracleId,card.name,card.layout,card.typeLine,card.frontType,
      card.oracle,card.text,card.manaCost,card.cmc,card.colorIdentity,card.power,card.toughness,
      card.keywords,card.printedManaSource,card.faces,card.types,card.rulesTextKnown,card.identityKnown]);
  }
  function bindReviewedSource(raw,slim){
    if(!reviewedProofs||!reviewedBinding||reviewedBinding.schema!=="reviewed-mode-binding-canonical-integer-v1"||
      reviewedBinding.manifest_sha256!=="2866d01b6578e3a0feb12a345266791775d8ca16c7b0b9d519b3bcb6c7df4fff")return;
    try{
      CS.observeReviewedSource(raw);
      var record=reviewedBinding.bind(raw);
      if(record){
        var revision=reviewedObserved.get(record.oracle_id);
        if(!revision||revision.key!==record.binding_key){
          revision={key:record.binding_key};
          reviewedObserved.set(record.oracle_id,revision);
        }
        if(raw&&typeof raw.id==="string")reviewedPrinting.set(raw.id,record.oracle_id);
        reviewedProofs.set(slim,{record:record,revision:revision,stamp:reviewedSlimStamp(slim)});
      }else if(raw&&reviewedObserved.has(raw.oracle_id))reviewedObserved.set(raw.oracle_id,null);
    }catch(_){/* Missing or invalid source evidence is not a hit. */}
  }
  // Every successfully observed raw card must invalidate old evidence even
  // when existing application cache handlers keep their earlier slim object.
  // Observation is invalidation only: it never grants or restores a proof.
  CS.observeReviewedSource=function(raw){
    if(!raw||!reviewedBinding)return [];
    // A previously proven printing can invalidate its old identity when a
    // later response lacks or changes Oracle ID; it cannot grant a proof.
    var previous=typeof raw.id==="string"?reviewedPrinting.get(raw.id):null;
    var ids=Array.from(new Set([previous,raw.oracle_id].filter(function(x){return typeof x==="string";})));
    var invalidated=[];
    ids.forEach(function(id){
      var revision=reviewedObserved.get(id);
      if(!revision)return;
      try{if(id===raw.oracle_id&&reviewedBinding.key(raw)===revision.key)return;}catch(_){}
      reviewedObserved.set(id,null);invalidated.push(id);
    });
    return invalidated;
  };
  // Display only: omit literal duplicates and exact contained fragments.
  // The public reviewed record and all original source refs stay unchanged.
  CS.reviewedConditionDisplayQuotes=function(quotes){
    var unique=Array.from(new Set((quotes||[]).filter(function(q){return typeof q==="string"&&q.length>0;})));
    return unique.filter(function(q){return !unique.some(function(other){return other!==q&&other.indexOf(q)!==-1;});});
  };  CS.reviewedModeContext=function(card){
    if(!reviewedProofs||!card||typeof card!=="object")return null;
    try{
      var proof=reviewedProofs.get(card);
      return proof&&reviewedObserved.get(proof.record.oracle_id)===proof.revision&&proof.stamp===reviewedSlimStamp(card)?JSON.parse(JSON.stringify(proof.record)):null;
    }catch(_){return null;}
  };

  // ---------------------------------------------------------------- names

  // Moxfield writes double-faced cards as "Front / Back"; Scryfall and
  // EDHREC write "Front // Back". Real card names never contain " / ".
  var FACE_SPLIT = /\s+\/\/?\s+/;

  /** Front-face name: "Indulge / Excess" -> "Indulge". */
  CS.frontName = function (name) {
    return String(name || "")
      .split(FACE_SPLIT)[0]
      .trim();
  };

  /** Removes accents: "Lim-Dûl" -> "Lim-Dul". */
  function stripAccents(s) {
    return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  /** Key for comparing names: front face, no accents, lowercase, single spaces. */
  // Keep legacy deck identifiers stable even for exports with smart quotes.
  function lookupName(name) {
    return CS.frontName(name).replace(/[\u2018\u2019\u02bc\uff07]/g, "'").replace(/[\u2010\u2011]/g, "-");
  }
  CS.nameKey = function (name) {
    return storageKey(lookupName(name));
  };
  function storageKey(name) {
    return stripAccents(CS.frontName(name))
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  };

  /**
   * EDHREC page slug for a commander: front face, no accents, lowercase,
   * punctuation removed, spaces to hyphens.
   * "Zurgo Stormrender" -> "zurgo-stormrender".
   */
  CS.commanderSlug = function (name) {
    return stripAccents(CS.frontName(name))
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .trim()
      .replace(/[\s-]+/g, "-")
      .replace(/^-+|-+$/g, "");
  };

  var BASICS = ["plains", "island", "swamp", "mountain", "forest", "wastes"];

  /** True for basic lands, snow-covered ones included. */
  CS.isBasicLand = function (name) {
    var k = CS.nameKey(name).replace(/^snow-covered /, "");
    return BASICS.indexOf(k) !== -1;
  };

  // ---------------------------------------------------------------- export

  var CARD_LINE = /^(\d+)x?\s+(.+?)(?:\s+\(([A-Za-z0-9]+)\)\s+(\S+))?$/;
  var MARKERS = /\s\*[A-Z]+\*/g; // *F* foil, *E* etched, and the like
  var SECTION_WORDS =
    /^(commanders?|companions?|deck|main ?deck|mainboard|sideboard|maybeboard|considering|tokens?)$/i;
  // Sections that aren't part of the 100 (cycle 8: counts, cuts and the whole-deck copy skip them).
  var SIDE_WORDS = /^(sideboard|maybeboard|considering|tokens?|companions?)$/i; // cycle 43: a companion sits outside the 100

  /**
   * Reads a Moxfield Export.
   * Returns {cards: [{qty, name, set, number, lineNo, side}], unread: [{lineNo, text}]}. `cmdSection` is set on
   * either kind when the line sits under a Commander heading.
   * Blank lines, // comments and section headers ("SIDEBOARD:") are skipped
   * quietly; any other line that isn't a card goes in `unread`. `side` is
   * true for cards under a sideboard, maybeboard, considering or tokens
   * header (not part of the 100).
   */
  CS.parseExport = function (text) {
    var cards = [];
    var unread = [];
    var side = false;
    var cmdSec = false; // cycle 43: under a "Commander" heading
    String(text || "")
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/)
      .forEach(function (raw, i) {
        var line = raw.replace(MARKERS, "").trim();
        if (!line || line.indexOf("//") === 0) return;
        var m = CARD_LINE.exec(line);
        if (m) {
          var card = {
            qty: parseInt(m[1], 10),
            name: m[2].trim(),
            set: m[3] ? m[3].toLowerCase() : null,
            number: m[4] || null,
            lineNo: i + 1,
            side: side,
          };
          if (cmdSec) card.cmdSection = true;
          cards.push(card);
          return;
        }
        var bare = line.replace(/:$/, "").trim();
        if (/:$/.test(line) || SECTION_WORDS.test(bare)) {
          side = SIDE_WORDS.test(bare); // section header
          cmdSec = /^commanders?$/i.test(bare);
          return;
        }
        var skipped = { lineNo: i + 1, text: raw };
        if (cmdSec) skipped.cmdSection = true;
        unread.push(skipped);
      });
    return { cards: cards, unread: unread };
  };

  // ---------------------------------------------------------------- Scryfall

  /** Splits a list into chunks of n. */
  CS.chunk = function (arr, n) {
    var out = [];
    for (var i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
  };

  /**
   * Scryfall /cards/collection identifiers for parsed export lines:
   * set + collector number when the line has them, otherwise the name.
   * Send at most 75 per request (see CS.chunk).
   */
  CS.deckIdentifiers = function (cards) {
    return cards.map(function (c) {
      return c.set && c.number
        ? { set: c.set, collector_number: c.number }
        : { name: lookupName(c.name) };
    });
  };

  /**
   * Names Scryfall answered with some other card. Within one request it can give a two-part card for any name on
   * that card's second half ("Emeritus of Truce" first, then "Swords to Plowshares"). Asked again without the
   * two-part card, the name finds its own card. Names it reported as not found are left out: asking again won't help.
   */
  CS.unansweredNames = function (identifiers, scryCards, notFound) {
    var done = Object.create(null);
    (scryCards || []).forEach(function (sc) {
      if (sc && sc.layout !== "art_series") done[CS.nameKey(sc.name)] = true;
    });
    (notFound || []).forEach(function (x) {
      if (x && x.name) done[CS.nameKey(x.name)] = true;
    });
    return (identifiers || []).filter(function (x) {
      var k = x && x.name ? CS.nameKey(x.name) : "";
      if (!k || done[k]) return false;
      done[k] = true;
      return true;
    });
  };

  /** A card's rules identity. Reversible printings only have it on their halves. */
  function oracleId(sc) {
    return sc.oracle_id || face0(sc).oracle_id || null;
  }

  /**
   * True when a printing carries the name written on a line: its card name, or a name printed on that version (a
   * flavor name like "Ya viene el coco", or a translation). The name on a second half doesn't count, because another
   * card can own it. Those names are looked up instead.
   */
  function carriesName(sc, name) {
    if (!sc.name) return true;
    var names = [sc.name];
    [sc].concat(sc.card_faces || []).forEach(function (x) {
      if (x && x.flavor_name) names.push(x.flavor_name);
      if (x && x.printed_name) names.push(x.printed_name);
    });
    var k = CS.nameKey(name);
    return names.some(function (n) { return CS.nameKey(n) === k; });
  }

  function halfNamed(sc, name) {
    return (sc.card_faces || []).some(function (f) { return f && CS.nameKey(f.name) === CS.nameKey(name); });
  }

  /**
   * Lines the export up with Scryfall's answer. Returns one entry per export
   * line, in export order: {line, card} where card is the Scryfall card or null.
   * Matches by set + number first, then by name (whole or front face). When the
   * two are different cards, the written name wins and `other` is the card the
   * set and number belong to, so the page can say so. When the printing has
   * another name and no card was found under the written one, the printing is
   * used and `unnamed` is true. `failed`: the second lookup (CS.retryIdentifiers)
   * got no answer, so a second half's name may still belong to another card.
   */
  CS.matchCollection = function (cards, scryCards, failed) {
    var bySetNum = Object.create(null);
    var byName = Object.create(null);
    (scryCards || []).forEach(function (sc) {
      if (!sc || sc.layout === "art_series") return;
      if (sc.set && sc.collector_number) {
        bySetNum[sc.set.toLowerCase() + "|" + sc.collector_number] = sc;
      }
      var k = CS.nameKey(sc.name);
      var other = byName[k];
      // Two different game cards need an exact printing. Never guess by arrival order.
      if (other && other.oracle_id && sc.oracle_id && other.oracle_id !== sc.oracle_id) byName[k] = null;
      else if (other === undefined) byName[k] = sc;
    });
    return cards.map(function (line) {
      var card = null;
      if (line.set && line.number)
        card = bySetNum[line.set + "|" + line.number] || null;
      var named = byName[CS.nameKey(line.name)] || null;
      if (!card) card = named;
      else if (!carriesName(card, line.name)) {
        // A token or a pack insert ("Blood", "Day") never replaces a card from the list.
        if (!named || /^(?:Token|Card|Emblem)\b/.test(named.type_line || "")) {
          if (failed || !halfNamed(card, line.name)) return { line: line, card: card, unnamed: true };
        } else if (!(oracleId(card) && oracleId(card) === oracleId(named))) return { line: line, card: named, other: card };
      }
      return { line: line, card: card };
    });
  };

  function face0(sc) {
    return (sc.card_faces && sc.card_faces[0]) || {};
  }

  /**
   * Cycle 42: the deck's cards as slim cards (for CS.deckProfile), one per
   * export line that Scryfall matched, with `copies` when a line has more
   * than one (29 Rat Colony). `matched`: CS.matchCollection's output.
   */
  CS.deckSlimsFrom = function (matched) {
    var byOracle = Object.create(null);
    var cards = [];
    (matched || [])
      .filter(function (m) {
        return m && m.card && !(m.line && m.line.side); // cycle 43: a sideboard or companion card isn't part of the deck
      })
      .forEach(function (m) {
        var oid = m.card.oracle_id;
        var q = m.line && typeof m.line.qty === "number" ? m.line.qty : 1;
        if (oid && byOracle[oid]) {
          var first = byOracle[oid];
          first.copies = (first.copies || 1) + q;
          return;
        }
        var s = CS.slimCard(m.card);
        if (q > 1) s.copies = q;
        if (oid) byOracle[oid] = s;
        cards.push(s);
      });
    return cards;
  };

  // Keep every pasted line for editing and export. Only known main-deck copies can be analyzed.
  CS.importCounts = function (matched) {
    var out = { resolved: 0, unresolved: 0 };
    (matched || []).forEach(function (m) {
      if (!m.line.side) out[m.card ? "resolved" : "unresolved"] += m.line.qty || 1;
    });
    return out;
  };

  /**
   * The parts of a Scryfall card the page uses, flattened. Double-faced
   * cards use the front face for image, text and cost.
   */
  // Descriptive source metadata only. Do not reuse these facts as a score or a
  // castability test. Preserve missing versus explicitly empty printed costs.
  function printedManaSource(sc) {
    function face(f) {
      f=f||{};
      return {name:typeof f.name === "string" ? f.name : null,
        type:typeof f.type_line === "string" && f.type_line ? f.type_line : null,
        cost:typeof f.mana_cost === "string" ? f.mana_cost : null};
    }
    return {layout:typeof sc.layout === "string" ? sc.layout : null,
      main:face(sc), faces:Array.isArray(sc.card_faces) ? sc.card_faces.map(face) : [],
      keywords:Array.isArray(sc.keywords) ? sc.keywords.slice() : null};
  }
  CS.cardManaFacts = function(card) {
    card=card||{};
    var source=card.printedManaSource;
    if(!source||typeof source.main!=="object"||!source.main||!Array.isArray(source.faces))source=null;
    var layout=source&&source.layout||card.layout||null;
    var faces=source&&source.faces.length ? source.faces :
      Array.isArray(card.faces)&&card.faces.length ? card.faces.map(function(f){
        return {name:f.name||null,type:f.typeLine||f.frontType||null,cost:typeof f.manaCost==="string"&&f.manaCost ? f.manaCost : null};
      }) : [];
    var main=source ? source.main : {name:card.name||null,type:card.frontType||card.typeLine||null,
      cost:typeof card.manaCost==="string"&&card.manaCost ? card.manaCost.split(" // ")[0] : null};
    var isLand=function(f){return !!(f.type&&/\bland\b/i.test(f.type));};
    var mode=function(f,label,kind){
      var cost=typeof f.cost==="string"?f.cost:null;
      return {name:f.name||null,type:f.type||null,kind:kind,label:label,cost:cost,
        costStatus:cost===null?"unknown":cost===""?"no_cost":"printed",
        variable:kind==="spell"&&cost!==null&&/\{[XYZ]\}/.test(cost)};
    };
    var modes=[],limited=false,alternateLayout=["split","aftermath","adventure","modal_dfc"].indexOf(layout)!==-1;
    if(alternateLayout){
      if(faces.length===2)faces.forEach(function(f,i){
        var kind=!f.type?"unknown":isLand(f)?"land":"spell";
        modes.push(mode(f,layout==="adventure"?(i?"Adventure":"Main card"):layout==="modal_dfc"?(i?"Back face":"Front face"):(i?"Second half":"First half"),kind));
      });
      else{
        limited=true;
        // Older cached slim data can omit face costs. Do not manufacture them
        // from a combined cost string or the card's aggregate mana value.
        if(layout!=="split"&&layout!=="aftermath")modes.push(mode(main,"Main card",main.type?(isLand(main)?"land":"spell"):"unknown"));
      }
    }else if(layout==="transform"){
      var front=faces.length?faces[0]:main;
      modes.push(mode(front,"Front face",front.type?(isLand(front)?"land":"spell"):"unknown"));
      if(faces.length===2)modes.push(mode(faces[1],"Transformed face","transformed"));
      else limited=true;
    }else if(["normal","saga","class","leveler","mutate","meld",null].indexOf(layout)!==-1&&!faces.length){
      modes.push(mode(main,"Printed card",main.type?(isLand(main)?"land":"spell"):"unknown"));
    }else{
      // Unmodeled layouts: report literal front metadata only, not cast modes.
      limited=true;modes.push(mode(faces.length?faces[0]:main,"Printed front","unknown"));
    }
    var keywords=source&&Array.isArray(source.keywords)?source.keywords:Array.isArray(card.keywords)?card.keywords:[];
    var recognized=["adventure","aftermath","bestow","blitz","dash","disturb","emerge","escape","evoke","flashback","foretell","harmonize","madness","miracle","morph","megamorph","mutate","overload","plot","prototype","prowl","spectacle","suspend","surge","warp","fuse","cleave","disguise","kicker","multikicker","buyback","entwine","spree"];
    var mechanics=Array.from(new Set(keywords.map(function(k){return String(k).toLowerCase();}).filter(function(k){return recognized.indexOf(k)!==-1;}))).sort();
    // Nonempty legacy main cost may retain a variable symbol even when
    // face metadata is missing. This is printed evidence, not a mode claim.
    var variable=modes.some(function(f){return f.variable;})||
      (!source&&typeof card.manaCost==="string"&&/\{[XYZ]\}/.test(card.manaCost));
    return {printedManaValue:Number.isFinite(card.cmc)&&card.cmc>=0?card.cmc:null,
      modes:modes,variable:variable,alternateLayout:alternateLayout,mechanics:mechanics,
      limited:limited||modes.some(function(f){return f.costStatus==="unknown"||f.kind==="unknown";})};
  };
  CS.slimCard = function (sc) {
    var f = face0(sc);
    var img =
      (sc.image_uris && sc.image_uris.normal) ||
      (f.image_uris && f.image_uris.normal) ||
      null;
    // cycle 36: the art crop and artist, for the commander's banner (credited on the page)
    var art =
      (sc.image_uris && sc.image_uris.art_crop) ||
      (f.image_uris && f.image_uris.art_crop) ||
      null;
    // cycle 29: no price (cards are proxied; price never counts, AGENTS.md)
    var slim = {
      printedManaSource: printedManaSource(sc), // display-only source context; existing scoring fields unchanged
      layout: sc.layout || "",
      id: sc.id,
      oracleId: sc.oracle_id || null,
      name: sc.name,
      front: CS.frontName(sc.name),
      typeLine: sc.type_line || f.type_line || "",
      frontType: f.type_line || sc.type_line || "",
      oracle: sc.oracle_text != null ? sc.oracle_text : f.oracle_text || "",
      text:
        sc.oracle_text != null
          ? sc.oracle_text
          : (sc.card_faces || [])
              .map(function (x) {
                return x.oracle_text || "";
              })
              .join("\n"),
      types: sc.type_line || f.type_line || "",
      manaCost: sc.mana_cost || f.mana_cost || "",
      image: img,
      art: art,
      artist: sc.artist || f.artist || null,
      gameChanger: sc.game_changer === true,
      colorIdentity: sc.color_identity || [],
      identityKnown: Array.isArray(sc.color_identity) && sc.color_identity.every(function(x){return /^[WUBRG]$/.test(x);}),
      commanderLegality: sc.legalities && typeof sc.legalities.commander === "string" ? sc.legalities.commander : null,
      rulesTextKnown: typeof sc.oracle_text === "string" || (Array.isArray(sc.card_faces) && sc.card_faces.length > 0 && sc.card_faces.every(function(f){return typeof f.oracle_text === "string";})),
      edhrecRank: sc.edhrec_rank != null ? sc.edhrec_rank : null,
      cmc: typeof sc.cmc === "number" ? sc.cmc : null,
      // cycle 19: for big bodies (Kozilek), keyword donors (Rayami) and new cards (Graduation Day)
      power: /^\d+$/.test(String(sc.power != null ? sc.power : f.power)) ? parseInt(sc.power != null ? sc.power : f.power, 10) : null,
      toughness: /^\d+$/.test(String(sc.toughness != null ? sc.toughness : f.toughness)) ? parseInt(sc.toughness != null ? sc.toughness : f.toughness, 10) : null, // cycle 43
      loyalty: /^\d+$/.test(String(sc.loyalty != null ? sc.loyalty : f.loyalty)) ? parseInt(sc.loyalty != null ? sc.loyalty : f.loyalty, 10) : null, // cycle 44: a planeswalker's starting loyalty
      keywords: (sc.keywords || []).map(function (k) {
        return String(k).toLowerCase();
      }),
      released: sc.reprint ? null : sc.released_at || null, // a reprint's date isn't the card's first printing
      printed: sc.released_at || null, // cycle 84: this printing's own date (a reprint's too): a card printed before a day existed before it
      // cycle 44 (tester run: Fire // Ice scored as a 4-mana card): a split card is cast one half at a time
      faces: (sc.layout === "split" || sc.layout === "aftermath") && Array.isArray(sc.card_faces) ? sc.card_faces.map(function (x) {
        var cost = x.mana_cost || "";
        var mv = (cost.match(/\{[^}]+\}/g) || []).reduce(function (a, p) {
          var v = p.slice(1, -1);
          return a + (/^\d+$/.test(v) ? parseInt(v, 10) : v === "X" ? 0 : 1);
        }, 0);
        return { id: sc.id + ":" + x.name, name: x.name, typeLine: x.type_line || "", frontType: x.type_line || "", oracle: x.oracle_text || "", text: x.oracle_text || "",
          manaCost: cost, cmc: mv, colorIdentity: sc.color_identity || [], edhrecRank: sc.edhrec_rank != null ? sc.edhrec_rank : null, gameChanger: sc.game_changer === true, keywords: [] };
      }) : null,
    };
    bindReviewedSource(sc,slim);
    return slim;
  };


  // Informational only, using current deck entries. Missing facts are not proof of legality.
  CS.deckRuleCheck = function(cards, team, basics, unread) {
    var known=[], groups=Object.create(null), uncertain=!!unread;
    var members=team && team.partner ? [team.base,team.partner] : [team];
    // A pregame color choice is not in the imported identity. Only withhold the color check.
    var colorsKnown=members.every(function(x){
      return x && x.identityKnown===true && x.rulesTextKnown===true &&
        !/choose a colou?r before the game begins/i.test(x.text || "");
    }) && Array.isArray(team.colorIdentity);
    function note(kind,name,count){known.push({kind:kind,name:name,count:count||1});}
    (cards||[]).forEach(function(x){
      if(!x || !x.name){uncertain=true;return;}
      var key=x.oracleId ? "id:"+x.oracleId : "name:"+String(x.name).toLowerCase().trim();
      var n=x.copies>0?x.copies:1, g=groups[key];
      if(!g) groups[key]=g={x:x,n:0};
      g.n+=n;
      if(!colorsKnown || x.identityKnown!==true || !Array.isArray(x.colorIdentity)) uncertain=true;
      else if(x.colorIdentity.some(function(k){return team.colorIdentity.indexOf(k)<0;})) note("colors",x.name,n);
      if(x.commanderLegality==="banned" || x.commanderLegality==="not_legal") note(x.commanderLegality,x.name,n);
      else if(x.commanderLegality!=="legal") uncertain=true;
    });
    var numberWords={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12};
    Object.keys(groups).forEach(function(key){
      var g=groups[key],x=g.x;
      if(g.n<2)return;
      if(!x.typeLine){uncertain=true;return;}
      if(/(?:^|\s)Basic(?:\s|$)/.test(x.typeLine.split(/\s[—–-]\s/)[0]))return;
      if(x.rulesTextKnown!==true){uncertain=true;return;}
      var limit=1,clause=/A deck can have (any number of|up to (\w+)) cards named ([^.]+)\./ig,m;
      while((m=clause.exec(x.text||""))){
        if(m[3].trim().toLowerCase()!==String(x.name).trim().toLowerCase())continue;
        if(m[1].toLowerCase()==="any number of"){limit=Infinity;break;}
        var v=/^\d+$/.test(m[2])?Number(m[2]):numberWords[m[2].toLowerCase()];
        if(!Number.isSafeInteger(v)||v<1){uncertain=true;return;}
        limit=Math.max(limit,v);
      }
      if(g.n>limit)note("copies",x.name,g.n);
    });
    var generated={Plains:"W",Island:"U",Swamp:"B",Mountain:"R",Forest:"G",Wastes:"C"};
    Object.keys(basics||{}).forEach(function(name){
      if(!(basics[name]>0))return;
      var color=generated[name];
      if(!color||!colorsKnown)uncertain=true;
      else if(color!=="C" && team.colorIdentity.indexOf(color)<0)note("colors",name,basics[name]);
    });
    // Multiple printings can repeat the same fact. Do not repeat a card name in the warning.
    var seen=Object.create(null);
    return {known:known.filter(function(k){var key=k.kind+"|"+k.name;if(seen[key])return false;seen[key]=true;return true;}),unverified:uncertain};
  };

  /**
   * Cards that could be the commander, in deck order: legendary creatures, legendary Vehicles and Spacecraft
   * with power and toughness (cycle 43), and cards whose text says they can be your commander. Takes the output
   * of CS.matchCollection; returns slim cards.
   */
  CS.commanderCandidates = function (matched) {
    var seen = {};
    var out = [];
    matched.forEach(function (m) {
      if (!m.card || (m.line && m.line.side)) return; // cycle 43: not from the sideboard
      var sc = m.card;
      var type = face0(sc).type_line || sc.type_line || "";
      var text = (sc.oracle_text || "") + "\n" + (face0(sc).oracle_text || "");
      var pt = face0(sc).power != null ? face0(sc).power : sc.power;
      var ok =
        (/\bLegendary\b/.test(type) && /\bCreature\b/.test(type)) ||
        // cycle 43: legendary Vehicles and Spacecraft with a power/toughness box (Commander rules, June 2025)
        (/\bLegendary\b/.test(type) && /\b(Vehicle|Spacecraft)\b/.test(type) && pt != null) ||
        /can be your commander/i.test(text);
      if (ok && !seen[sc.id]) {
        seen[sc.id] = true;
        out.push(CS.slimCard(sc));
      }
    });
    return out;
  };

  // ---------------------------------------------------------------- pairs (cycle 43, cycle 37's design)

  /**
   * Cycle 43 (Background commanders were still missed; cycle 37's fix never shipped):
   * how a card can share the command zone, read from its text. Returns null or {kind, name?, variant?}:
   * "partner", "with" (Partner with <name>, `name` as a name key), "variant" (Partner\u2014<variant>), "friends"
   * (Friends forever), "chooser" (Choose a Background), "background" (a Background enchantment),
   * "companion" (Doctor's companion) or "doctor" (a Time Lord Doctor creature).
   */
  CS.pairRule = function (slim) {
    return CS.pairRules(slim)[0] || null;
  };

  /** Cycle 43: every pairing ability a card has (Amy Pond: Partner with Rory, and Doctor's companion). */
  CS.pairRules = function (slim) {
    if (!slim) return [];
    var out = [];
    var add = function (r) {
      if (r && r.kind === "variant" && r.variant === "friends forever") r = { kind: "friends" };
      if (r && !out.some(function (o) {
        return o.kind === r.kind;
      })) out.push(r);
    };
    var rest = slim;
    for (var i = 0; i < 4 && rest; i++) {
      var r = pairRuleOne(rest);
      if (!r) break;
      add(r);
      rest = r.line ? { name: slim.name, frontType: r.kind === "background" ? "legendary" : slim.frontType || slim.typeLine, text: r.rest } : null;
    }
    out.forEach(function (o) {
      delete o.line;
      delete o.rest;
    });
    return out;
  };

  function pairRuleOne(slim) {
    var type = String(slim.frontType || slim.typeLine || slim.types || "").toLowerCase().split("//")[0];
    if (!/\blegendary\b/.test(type)) return null;
    var text = String((slim.text != null ? slim.text : slim.oracle) || "").toLowerCase();
    var bare = ("\n" + text.replace(/\([^)]*\)/g, "") + "\n").replace(/[ \t]+\n/g, "\n");
    // `line` and `rest`: the matched line and the text without it, so CS.pairRules can look for a second ability
    var found = function (r, re) {
      r.line = true;
      r.rest = bare.replace(re, "\n");
      return r;
    };
    if (/\benchantment\b/.test(type) && /\bbackground\b/.test(type)) {
      var bg = { kind: "background", line: true, rest: bare };
      return bg; // Faceless One is a Background with Choose a Background too: CS.pairRules reads on without the type
    }
    var m = /\n(?:[a-z ]+, )*partner with ([^\n(]+?)\s*\n/.exec(bare);
    if (m) return found({ kind: "with", name: CS.nameKey(m[1]) }, m[0]);
    m = /\n(?:[a-z ]+, )*partner ?(?:\u2014|-|\u2013) ?([^\n(]+?)\s*\n/.exec(bare);
    if (m) return found({ kind: "variant", variant: m[1].trim() }, m[0]);
    m = /\n(?:[a-z ]+, )*partner(?:, [a-z ,]+)?\n/.exec(bare);
    if (m) return found({ kind: "partner" }, m[0]);
    m = /\n(?:[a-z ]+, )*friends forever(?:, [a-z ,]+)?\n/.exec(bare);
    if (m) return found({ kind: "friends" }, m[0]);
    m = /\nchoose a background\n/.exec(bare);
    if (m) return found({ kind: "chooser" }, m[0]);
    m = /\ndoctor's companion\n/.exec(bare);
    if (m) return found({ kind: "companion" }, m[0]);
    if (/\bcreature\b/.test(type) && /\btime lord\b/.test(type) && /\bdoctor\b/.test(type)) return { kind: "doctor" };
    return null;
  }

  /** Cycle 43: true when two cards (slims) can be commanders together. */
  CS.canPair = function (a, b) {
    if (!a || !b || a.id === b.id || CS.nameKey(a.name) === CS.nameKey(b.name)) return false;
    var rbs = CS.pairRules(b);
    return CS.pairRules(a).some(function (ra) {
      return rbs.some(function (rb) {
        return pairsWith(ra, rb, a, b);
      });
    });
  };

  function pairsWith(ra, rb, a, b) {
    if (ra.kind === "with" || rb.kind === "with")
      return ra.kind === "with" && rb.kind === "with" && ra.name === CS.nameKey(b.name) && rb.name === CS.nameKey(a.name);
    if (ra.kind === "variant" || rb.kind === "variant") return ra.kind === "variant" && rb.kind === "variant" && ra.variant === rb.variant;
    if (ra.kind === rb.kind) return ra.kind === "partner" || ra.kind === "friends";
    var k = [ra.kind, rb.kind].sort().join("+");
    return k === "background+chooser" || k === "companion+doctor";
  }

  /**
   * Cycle 43 (agent "pairs"): a pair's EDHREC slug. A Background pair is the creature's slug, then the
   * Background's (wilson-refined-grizzly-raised-by-giants); other pairs are in alphabetical order. Takes slims or names.
   */
  CS.pairSlug = function (list) {
    var items = (list || []).filter(Boolean).map(function (x) {
      var name = typeof x === "string" ? x : x.name;
      var bg = typeof x === "object" && CS.pairRules(x).some(function (r) {
        return r.kind === "background";
      }) && !CS.pairRules(x).some(function (r) {
        return r.kind === "chooser";
      });
      return { slug: CS.commanderSlug(name), bg: !!bg };
    });
    var bgs = items.filter(function (i) {
      return i.bg;
    });
    if (bgs.length === 1 && items.length === 2)
      return items.filter(function (i) {
        return !i.bg;
      })[0].slug + "-" + bgs[0].slug;
    return items.map(function (i) {
      return i.slug;
    }).sort().join("-");
  };

  /** Cycle 43: the cards in a deck list (slims, deck order) that can pair with the main commander, each once. */
  CS.pairOptions = function (main, slims) {
    var seen = {};
    return (slims || []).filter(function (s) {
      if (!s || seen[s.id] || !CS.canPair(main, s)) return false;
      seen[s.id] = true;
      return true;
    });
  };

  /**
   * How many cards sit outside a commander team's colors. Cards without a known identity don't count: missing data
   * is never proof of a conflict.
   */
  CS.outsideColors = function (team, slims) {
    var colors = CS.teamColors(team);
    return (slims || []).reduce(function (n, s) {
      var off = s && s.identityKnown === true && (s.colorIdentity || []).some(function (c) {
        return colors.indexOf(c) === -1;
      });
      return n + (off ? s.copies || 1 : 0);
    }, 0);
  };

  /**
   * Which legends in a list to offer as its commander. `choices` are those that, alone or with a partner from the
   * list, leave no more cards outside their colors than the best one does, plus `keep` (a named, saved or listed
   * commander). `others` leave more outside, fewest first. They stay reachable because one stray legend with wider
   * colors can beat the real commander. Cards Commander doesn't allow are left out of both.
   * Colors and legality only: this never judges which legend is stronger.
   */
  CS.commanderChoices = function (candidates, slims, keep) {
    var rows = (candidates || []).map(function (c) {
      var least = CS.pairOptions(c, slims).filter(playable).reduce(function (n, p) {
        return Math.min(n, CS.outsideColors([c, p], slims));
      }, CS.outsideColors([c], slims));
      return { card: c, outside: least, ok: playable(c) };
    });
    var open = rows.filter(function (r) { return r.ok; });
    if (!open.length) open = rows;
    var fewest = open.reduce(function (n, r) { return Math.min(n, r.outside); }, Infinity);
    var fits = open.filter(function (r) { return r.outside === fewest; });
    var shown = rows.filter(function (r) {
      return fits.indexOf(r) !== -1 || (keep && r.card.id === keep.id);
    });
    var card = function (r) { return r.card; };
    return {
      best: fits.length ? fits[0].card : null,
      choices: shown.map(card),
      others: open.filter(function (r) { return shown.indexOf(r) === -1; })
        .sort(function (a, b) { return a.outside - b.outside; }).map(card),
    };
  };

  /**
   * Some exports put the commander, or both partners, ahead of an alphabetical list with no heading. Returns the first
   * legend when the first line is out of order and the lines after it run in order through most of the list. Cards added
   * at the end, as in our own copies, don't hide it. A shuffled or short list says nothing: null.
   */
  CS.commanderListedFirst = function (lines, candidates) {
    var names = (lines || []).filter(function (l) { return l && !l.side; }).map(function (l) { return l.name; });
    var legend = function (name) {
      return (candidates || []).filter(function (c) { return CS.nameKey(c.name) === CS.nameKey(name); })[0] || null;
    };
    var inOrder = function (a, b) {
      return CS.nameKey(a) <= CS.nameKey(b) || String(a).localeCompare(String(b), "en") <= 0;
    };
    var first = names.length ? legend(names[0]) : null;
    if (!first) return null;
    var found = [1, 2].some(function (start) {
      var rest = names.slice(start), run = 1;
      while (run < rest.length && inOrder(rest[run - 1], rest[run])) run++;
      return run >= 8 && run * 2 > rest.length && !inOrder(names[0], rest[0]) && (start === 1 || legend(names[1]));
    });
    return found ? first : null;
  };

  /**
   * What a list says under its Commander heading, or null without one. `leader` is the legend named there. When it is
   * null the list names a commander we can't use: `line` is that line, and `found` tells a card that can't lead from a
   * name nobody knows. Then only the player can say who leads. Another legend in the list is never the answer.
   * A deck has one commander or two. More lines than that mean no later heading ended the section, so only the first
   * one names the commander.
   */
  CS.headedCommander = function (parsed, matched, candidates) {
    var rows = (matched || []).filter(function (m) { return m.line.cmdSection; }).map(function (m) {
      return { at: m.line.lineNo, line: m.line.name, found: !!m.card, leader: m.card && (candidates || []).filter(function (c) {
        return c.name === m.card.name;
      })[0] || null };
    }).concat(((parsed && parsed.unread) || []).filter(function (u) { return u.cmdSection; }).map(function (u) {
      return { at: u.lineNo, line: u.text.trim(), found: false, leader: null };
    })).sort(function (a, b) { return a.at - b.at; });
    if (!rows.length) return null;
    if (rows.length > 2) rows = rows.slice(0, 1);
    var named = rows.filter(function (r) { return r.leader; })[0];
    return { leader: named ? named.leader : null, line: rows[0].line, found: rows[0].found };
  };

  function playable(s) {
    return s.commanderLegality !== "banned" && s.commanderLegality !== "not_legal";
  }

  /** Cycle 43: both commanders' color identities, in WUBRG order. */
  CS.teamColors = function (cards) {
    var have = {};
    (cards || []).forEach(function (c) {
      ((c && c.colorIdentity) || []).forEach(function (x) {
        have[x] = true;
      });
    });
    return ["W", "U", "B", "R", "G"].filter(function (x) {
      return have[x];
    });
  };

  /** Cycle 43: "Karlach + Sword Coast Sailor" (each name up to its comma, front face). */
  CS.teamName = function (names) {
    return (Array.isArray(names) ? names : [names])
      .filter(Boolean)
      .map(function (n) {
        return CS.frontName(n).split(",")[0].trim();
      })
      .join(" + ");
  };

  /**
   * Role piles: Scryfall Tagger tags (otag:), searched inside the
   * commander's colors. `extra` narrows a noisy tag (fetch lands count as
   * "tutors"; so do Path to Exile and Wayfarer's Bauble, which fetch a land).
   * Tags checked on Scryfall 2026-11-17.
   */
  CS.ROLES = [
    { key: "removal", label: "Removal", tag: "removal" },
    { key: "ramp", label: "Ramp", tag: "ramp" },
    { key: "draw", label: "Card draw", tag: "draw" },
    { key: "protection", label: "Protection", tag: "protection" },
    { key: "wipes", label: "Board wipes", tag: "board-wipe" },
    { key: "tutors", label: "Tutors", tag: "tutor", extra: "-t:land -otag:land-ramp" },
    { key: "recursion", label: "Recursion", tag: "recursion" },
    { key: "sac", label: "Sacrifice outlets", tag: "sacrifice-outlet" },
    { key: "tokens", label: "Token makers", tag: "repeatable-token-generator" },
    { key: "haste", label: "Haste", tag: "gives-haste" },
    { key: "anthems", label: "Anthems", tag: "anthem" },
    { key: "combats", label: "Extra combats", tag: "extra-combat" },
    { key: "gyhate", label: "Graveyard hate", tag: "graveyard-hate" },
  ];

  function colorsFor(colorIdentity) {
    return (colorIdentity || []).join("").toLowerCase() || "c";
  }

  CS.roleQuery = function (tag, colorIdentity, extra) {
    return (
      "id<=" +
      colorsFor(colorIdentity) +
      " f:commander otag:" +
      tag +
      (extra ? " " + extra : "") +
      " order:edhrec"
    );
  };

  /** Every Commander-legal card in the colors, most played first (basics left out). */
  CS.everythingQuery = function (colorIdentity) {
    return (
      "id<=" + colorsFor(colorIdentity) + " f:commander -t:basic order:edhrec"
    );
  };

  CS.searchUrl = function (query) {
    return "https://api.scryfall.com/cards/search?q=" + encodeURIComponent(query);
  };

  CS.roleSearchUrl = function (tag, colorIdentity, extra) {
    return CS.searchUrl(CS.roleQuery(tag, colorIdentity, extra));
  };

  /**
   * Scryfall's next_page link, only if it really is a Scryfall search URL
   * (it's fetched as-is, so nothing else gets through). Otherwise null.
   */
  CS.safeNextPage = function (res) {
    var u = res && res.has_more ? res.next_page : null;
    return typeof u === "string" &&
      u.indexOf("https://api.scryfall.com/cards/search?") === 0
      ? u
      : null;
  };

  CS.edhrecUrl = function (commanderName) {
    // cycle 43: a list of two commanders (slims or names) gives the pair's page (CS.pairSlug)
    var slug = Array.isArray(commanderName) ? CS.pairSlug(commanderName) : CS.commanderSlug(commanderName);
    return "https://json.edhrec.com/pages/commanders/" + slug + ".json";
  };

  var SUB_OK = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  /**
   * One of a commander's extra EDHREC pages: a theme slug from the main
   * page ("tokens"). ("budget" also works; the page stopped using it in cycle 29.) `slug` is the commander's page slug. Returns
   * null for anything that isn't a plain slug.
   */
  CS.edhrecSubUrl = function (slug, sub) {
    if (!SUB_OK.test(String(slug)) || !SUB_OK.test(String(sub))) return null;
    return (
      "https://json.edhrec.com/pages/commanders/" + slug + "/" + sub + ".json"
    );
  };

  /**
   * Themes EDHREC lists for the commander (its "taglinks"), most decks
   * first: [{slug, label, count}]. Themes with fewer than `minDecks` decks
   * (default 20) are left out, as are odd slugs; at most `max` (default 15).
   */
  CS.edhrecThemes = function (edhrecJson, minDecks, max) {
    var min = minDecks == null ? 20 : minDecks;
    var cap = max == null ? 15 : max;
    var links =
      edhrecJson && edhrecJson.panels && edhrecJson.panels.taglinks;
    if (!Array.isArray(links)) return [];
    var seen = {};
    return links
      .filter(function (t) {
        var good =
          t &&
          typeof t.slug === "string" &&
          SUB_OK.test(t.slug) &&
          t.slug !== "budget" &&
          typeof t.value === "string" &&
          t.value.trim() &&
          typeof t.count === "number" &&
          t.count >= min &&
          !seen[t.slug];
        if (good) seen[t.slug] = true;
        return good;
      })
      .sort(function (a, b) {
        return b.count - a.count;
      })
      .slice(0, cap)
      .map(function (t) {
        return { slug: t.slug, label: t.value.trim(), count: t.count };
      });
  };

  // ---------------------------------------------------------------- piles

  /**
   * EDHREC sections grouped into piles. Unknown sections (if EDHREC adds
   * some) land in "Other" rather than being lost.
   */
  CS.EDHREC_PILES = [
    {
      key: "best",
      label: "Best for this commander",
      tags: ["topcards", "highliftcards", "newcards"],
    },
    { key: "creatures", label: "Creatures", tags: ["creatures"] },
    {
      key: "spells",
      label: "Instants and sorceries",
      tags: ["instants", "sorceries"],
    },
    {
      key: "artifacts",
      label: "Artifacts",
      tags: ["utilityartifacts", "manaartifacts"],
    },
    {
      key: "enchantments",
      label: "Enchantments and planeswalkers",
      tags: ["enchantments", "planeswalkers", "battles"],
    },
    { key: "lands", label: "Lands", tags: ["utilitylands", "lands"] },
  ];

  /** A Set-like lookup of the deck's names (front face, compared loosely). */
  CS.deckNameSet = function (cards) {
    var set = {};
    cards.forEach(function (c) {
      set[CS.nameKey(c.name)] = true;
    });
    return set;
  };

  /**
   * The deck's names as Scryfall knows them, added to an export's name set.
   * A printing with a flavor name ("Ya viene el coco") exports under that
   * name, but EDHREC and Scryfall list the card as Tibalt's Trickery, so
   * without this the deck's own cards come back as recommendations.
   * `matched`: CS.matchCollection output. Returns a new set.
   */
  CS.matchedNameSet = function (cards, matched) {
    var set = CS.deckNameSet(cards || []);
    (matched || []).forEach(function (m) {
      if (m && m.card && m.card.name && !(m.line && m.line.side))
        set[CS.nameKey(m.card.name)] = true;
    });
    return set;
  };

  /**
   * Export lines Scryfall didn't find by set and number (Moxfield's own
   * numbering, like "(PLIST) 789"), or whose set and number are a card with
   * another name, as name identifiers for a second /cards/collection call.
   * Returns [] when every line was found under its own name.
   */
  CS.retryIdentifiers = function (cards, scryCards) {
    var found = {};
    (scryCards || []).forEach(function (sc) {
      if (sc && sc.layout !== "art_series" && sc.set && sc.collector_number)
        found[sc.set.toLowerCase() + "|" + sc.collector_number] = sc;
    });
    var seen = {};
    var out = [];
    (cards || []).forEach(function (c) {
      if (!c.set || !c.number) return;
      var sc = found[c.set + "|" + c.number];
      if (sc && carriesName(sc, c.name)) return;
      var n = lookupName(c.name);
      if (seen[n.toLowerCase()]) return;
      seen[n.toLowerCase()] = true;
      out.push({ name: n });
    });
    return out;
  };

  function skipCard(name, deckNames) {
    return deckNames[CS.nameKey(name)] === true || CS.isBasicLand(name);
  }

  /** Share of this commander's decks that run the card (0 to 1). */
  CS.inclusion = function (cv) {
    return cv && cv.potential_decks > 0 ? cv.num_decks / cv.potential_decks : 0;
  };

  function recFrom(cv, section) {
    return {
      id: cv.id,
      name: cv.name,
      synergy: typeof cv.synergy === "number" ? cv.synergy : 0,
      inclusion: CS.inclusion(cv),
      numDecks: cv.num_decks || 0,
      potentialDecks: cv.potential_decks || 0,
      section: section,
      onEdhrec: true,
    };
  }

  /** EDHREC's card lists, or [] when the page isn't the shape we expect. */
  CS.edhrecLists = function (edhrecJson) {
    var lists =
      edhrecJson &&
      edhrecJson.container &&
      edhrecJson.container.json_dict &&
      edhrecJson.container.json_dict.cardlists;
    return Array.isArray(lists) ? lists : [];
  };

  /**
   * Builds the EDHREC piles. Cards already in the deck and basic lands are
   * left out; each pile lists a card once. A card can sit in two piles (Best
   * and Creatures, say): the page skips any card already decided.
   * Returns [{key, label, cards: [rec]}], empty piles dropped.
   */
  CS.buildEdhrecPiles = function (edhrecJson, deckNames) {
    var byTag = {};
    var known = {};
    CS.EDHREC_PILES.forEach(function (p) {
      p.tags.forEach(function (t) {
        known[t] = true;
      });
    });
    var other = [];
    CS.edhrecLists(edhrecJson).forEach(function (cl) {
      var tag = cl.tag || "";
      var views = Array.isArray(cl.cardviews) ? cl.cardviews : [];
      if (known[tag])
        byTag[tag] = (byTag[tag] || []).concat(
          views.map(function (cv) {
            return [cv, tag];
          }),
        );
      else
        other = other.concat(
          views.map(function (cv) {
            return [cv, tag];
          }),
        );
    });
    var groups = CS.EDHREC_PILES.map(function (p) {
      var pairs = [];
      p.tags.forEach(function (t) {
        pairs = pairs.concat(byTag[t] || []);
      });
      return { key: p.key, label: p.label, pairs: pairs };
    });
    groups.push({ key: "other", label: "Other", pairs: other });
    return groups
      .map(function (g) {
        var seen = {};
        var cards = [];
        g.pairs.forEach(function (pair) {
          var cv = pair[0];
          if (
            !cv ||
            !cv.id ||
            !cv.name ||
            seen[cv.id] ||
            skipCard(cv.name, deckNames)
          )
            return;
          seen[cv.id] = true;
          cards.push(recFrom(cv, pair[1]));
        });
        return { key: g.key, label: g.label, cards: cards };
      })
      .filter(function (p) {
        return p.cards.length > 0;
      });
  };

  /** Every EDHREC card by Scryfall id (EDHREC's id is Scryfall's id). */
  CS.edhrecById = function (edhrecJson) {
    var map = {};
    CS.edhrecLists(edhrecJson).forEach(function (cl) {
      (cl.cardviews || []).forEach(function (cv) {
        if (cv && cv.id && !map[cv.id]) map[cv.id] = recFrom(cv, cl.tag || "");
      });
    });
    return map;
  };

  /** Scryfall identifiers for every EDHREC card, for /cards/collection. */
  CS.edhrecIdentifiers = function (edhrecJson) {
    return Object.keys(CS.edhrecById(edhrecJson)).map(function (id) {
      return { id: id };
    });
  };

  var BEST_TAGS = ["topcards", "highliftcards"];

  /**
   * One pile from a whole EDHREC page (a theme page):
   * its Top and High Lift cards first, in that order, then every other card
   * by synergy (highest first; New Cards go here, since they have few decks
   * behind them yet). Deck cards and basics are left out; each card once.
   * Returns {key, label, cards}.
   */
  CS.buildEdhrecPagePile = function (key, label, edhrecJson, deckNames) {
    var seen = {};
    var best = [];
    var rest = [];
    CS.edhrecLists(edhrecJson).forEach(function (cl) {
      var tag = cl.tag || "";
      (Array.isArray(cl.cardviews) ? cl.cardviews : []).forEach(function (cv) {
        if (
          !cv ||
          !cv.id ||
          !cv.name ||
          seen[cv.id] ||
          skipCard(cv.name, deckNames)
        )
          return;
        seen[cv.id] = true;
        var rec = recFrom(cv, key);
        var at = BEST_TAGS.indexOf(tag);
        if (at === -1) rest.push(rec);
        else best.push([at, best.length, rec]);
      });
    });
    best.sort(function (a, b) {
      return a[0] - b[0] || a[1] - b[1];
    });
    best = best.map(function (x) {
      return x[2];
    });
    rest.sort(function (a, b) {
      return b.synergy - a.synergy;
    });
    return { key: key, label: label, cards: best.concat(rest) };
  };

  /**
   * More Scryfall search results for a pile already on screen: the cards
   * not in it yet, in Scryfall's order. Cards EDHREC also recommends keep
   * their EDHREC numbers. Deck cards and basics are left out.
   */
  CS.moreSearchCards = function (pile, scryCards, edhrecMap, deckNames) {
    var have = {};
    ((pile && pile.cards) || []).forEach(function (c) {
      have[c.id] = true;
    });
    var out = [];
    (scryCards || []).forEach(function (sc) {
      if (!sc || !sc.id || have[sc.id] || skipCard(sc.name, deckNames)) return;
      have[sc.id] = true;
      var rec = edhrecMap && edhrecMap[sc.id];
      out.push(
        rec
          ? Object.assign({}, rec, { section: pile.key })
          : {
              id: sc.id,
              name: sc.name,
              synergy: 0,
              inclusion: 0,
              numDecks: 0,
              potentialDecks: 0,
              section: pile.key,
              onEdhrec: false,
            },
      );
    });
    return out;
  };

  /**
   * Cycle 29 (pick 2A): the Good in any deck pile. One more page of
   * the colors' most played cards (Scryfall, order:edhrec), minus the cards
   * on the commander's EDHREC page (its own piles have those), the deck and
   * basics. Each page's new cards go strongest first (CS.strength: how
   * widely played, and how good at its job), so the pile is strong cards
   * this commander's page misses. Works with an empty edhrecMap (EDHREC
   * down): then it's simply the strongest popular cards in the colors.
   * `cardInfo`: slim cards by id, for strength. Returns the new cards.
   */
  CS.anyDeckCards = function (pile, scryCards, edhrecMap, deckNames, cardInfo) {
    var info = cardInfo || {};
    var add = CS.moreSearchCards(pile, scryCards, edhrecMap, deckNames).filter(
      function (c) {
        return !CS.onEdhrecPage(c.id, edhrecMap);
      },
    );
    var str = {};
    add.forEach(function (c, i) {
      str[c.id] = [info[c.id] ? CS.strength(info[c.id]).score : -1, i];
    });
    return add.sort(function (a, b) {
      return str[b.id][0] - str[a.id][0] || str[a.id][1] - str[b.id][1];
    });
  };

  /** Whether a card is on the commander's EDHREC page (cycle 29). */
  CS.onEdhrecPage = function (id, edhrecMap) {
    var e = edhrecMap && edhrecMap[id];
    return !!(e && e.onEdhrec !== false);
  };

  /**
   * A role pile from one page of Scryfall search results: cards EDHREC also
   * recommends come first, by synergy; then up to `extra` (default 25)
   * Scryfall-only cards in Scryfall's order, marked onEdhrec: false.
   * Works with an empty edhrecMap (EDHREC down or no page).
   */
  CS.buildRolePile = function (role, scryCards, edhrecMap, deckNames, extra) {
    var limit = extra == null ? 25 : extra;
    var onE = [];
    var offE = [];
    var seen = {};
    (scryCards || []).forEach(function (sc) {
      if (!sc || !sc.id || seen[sc.id] || skipCard(sc.name, deckNames)) return;
      seen[sc.id] = true;
      var rec = edhrecMap && edhrecMap[sc.id];
      if (rec) {
        onE.push(Object.assign({}, rec, { section: role.key }));
      } else if (offE.length < limit) {
        offE.push({
          id: sc.id,
          name: sc.name,
          synergy: 0,
          inclusion: 0,
          numDecks: 0,
          potentialDecks: 0,
          section: role.key,
          onEdhrec: false,
        });
      }
    });
    onE.sort(function (a, b) {
      return b.synergy - a.synergy;
    });
    return { key: role.key, label: role.label, cards: onE.concat(offE) };
  };

  // ---------------------------------------------------------------- combos

  /*
   * Combos come from Commander Spellbook (commanderspellbook.com). Its API
   * doesn't let web pages read it, so a helper script asks it about one
   * deck and saves a trimmed copy as combos/<commander slug>.json, which
   * the page reads from its own site. The page then works out, for the
   * deck pasted now, which combos are already in it and which are one card
   * away. Combos are shown as information, with Spellbook's bracket tag, so
   * a deck can stay at the table's power level.
   */

  /** Spellbook's bracket tags and the Commander bracket each one points to. */
  CS.COMBO_BRACKETS = {
    E: { n: 1, label: "Exhibition" },
    C: { n: 2, label: "Core" },
    O: { n: 2, label: "Oddball" },
    P: { n: 3, label: "Powerful" },
    S: { n: 3, label: "Spicy" },
    R: { n: 4, label: "Ruthless" },
    B: { n: null, label: "Marked banned in snapshot" },
  };

  /** Source label and sort hint only. Unknown and banned have no numeric bracket. */
  CS.comboBracket = function (tag) {
    return Object.prototype.hasOwnProperty.call(CS.COMBO_BRACKETS,tag) ? CS.COMBO_BRACKETS[tag] : { n: null, label: "Unknown" };
  };

  /**
   * Cycle 92 (Wizards' Dec 14 2026 bracket update: two-card combos are out of brackets 1-3 at any turn): a combo of
   * two named cards that needs no other kind of card (Spellbook's `needs`) and whose prerequisites ask for no other
   * card (CS.noteNeedsCard) is a two-card combo, a commander counted as one of the two. comboBracketOf: a combo's
   * {n, label}, a two-card combo at bracket 4 at least whatever Spellbook's tag says.
   */
  CS.isTwoCardCombo = function (c) {
    return !!(
      c && c.bracket!=="B" && Array.isArray(c.cards) && c.cards.length===2 && c.cards.every(function (n) {return typeof n==="string" && CS.nameKey(n);}) &&
      CS.nameKey(c.cards[0])!==CS.nameKey(c.cards[1]) && !(c.needs && c.needs.length) &&
      !CS.noteNeedsCard(c.note)
    );
  };

  /**
   * Cycle 92 (Edge page check: Gravecrawler + Phyrexian Altar read as a two-card combo, but it needs another Zombie):
   * Spellbook writes some of a combo's pieces only in its notable prerequisites (`note`), which its own bracket
   * estimate counts as a possible extra card. A sentence there that asks for another creature, card or permanent
   * ("an additional Zombie", "another creature") or for three or more of a kind ("at least five Elves") adds a card.
   * Sentences about lands (basic land types too: a deck's mana base, where a Gate or a Desert is a card it adds) or
   * mana, about what an opponent has, optional ones, ones that ask for any card in hand, and ones that ask for a
   * single permanent of a kind (one of the two cards may be it) or a game state (summoning sickness, life) don't.
   */
  CS.NOTE_SKIP_RE = /^\s*optionally\b|for an additional result|beyond this minimum|^\s*(?:an? )?opponents?\b|\bthe other\b|\blands?\b|\b(?:plains|islands?|swamps?|mountains?|forests?)\b|\b(?:another|additional) cards? in (?:your )?hand\b|\bproduce\b|\btap for\b|mana-producing/i;
  CS.NOTE_MORE_RE = /\b(?:additional|another|other)\b(?!\s+(?:have|has)\b)/i;
  CS.NOTE_COUNT_RE =
    /(?:\b(?:control|are|have)\s+(?:at least\s+|up to\s+)?|^\s*[Aa]t least\s+)(?:three|four|five|six|seven|eight|nine|ten|[3-9]|[1-9]\d)\s+(?:or more\s+)?(?:[\w-]+\s+){0,2}?(?:creatures|artifacts|enchantments|planeswalkers|permanents|tokens|[A-Z][a-z]+s)\b/;
  CS.noteNeedsCard = function (note) {
    return String(note || "")
      .split(/[.;]\s*/)
      .some(function (s) {
        return !CS.NOTE_SKIP_RE.test(s) && (CS.NOTE_MORE_RE.test(s) || CS.NOTE_COUNT_RE.test(s));
      });
  };
  CS.comboBracketOf = function (c) {
    var b = CS.comboBracket(c && c.bracket);
    // This is the conservative pile order, never a source label or a deck ruling.
    return b.n!=null && CS.isTwoCardCombo(c) && b.n < 4 ? { n: 4, label: "Two-card" } : b;
  };

  /** Where the page finds a commander's combo file (on its own site). */
  CS.comboFileUrl = function (commanderName) {
    var slug = CS.commanderSlug(commanderName);
    return slug ? "combos/" + slug + ".json" : null;
  };

  /** Cycle 44: every commander's combo list pooled (a slug never starts with "_"). */
  CS.COMBO_POOL_URL = "combos/_pool.json";

  /**
   * Cycle 44 (tester run: "Combos: 0" while a Veyran deck held Dualcaster Mage + Twinflame, and Twinflame was dealt as
   * a cut): the combos from every commander's list (combos/_pool.json) that are already whole in the deck join the
   * commander's own list, so their pieces are protected and listed, even for a commander with no list of its own.
   * Only whole ones with no extra requirement: what's a card away still comes from the commander's own list.
   * Returns a combo file for CS.deckCombos, or null when there's nothing.
   */
  CS.withPooledCombos = function (own, pool, deckNames, colorIdentity) {
    var ownOk = !!(own && own.v === 1 && Array.isArray(own.combos));
    var seen = {};
    if (ownOk)
      own.combos.forEach(function (c) {
        if (c && c.id) seen[c.id] = true;
      });
    var names = deckNames || {};
    var extra =
      pool && pool.v === 1 && Array.isArray(pool.combos)
        ? pool.combos.filter(function (c) {
            return (
              c && Array.isArray(c.cards) && c.cards.length && !(c.id && seen[c.id]) && !(c.needs && c.needs.length) &&
              CS.identityFits(c.identity, colorIdentity) &&
              c.cards.every(function (n) {
                return names[CS.nameKey(n)] === true;
              })
            );
          })
        : [];
    if (!ownOk && !extra.length) return null;
    var base = ownOk ? own : { v: 1, made: (pool && pool.made) || "", pooled: true, combos: [] };
    // the pool leaves out empty fields to stay small; the page reads them, so they come back here
    extra = extra.map(function (c) {
      return Object.assign({ produces: [], needs: [], commanderOnly: [], note: "", popularity: 0 }, c);
    });
    return Object.assign({}, base, { combos: base.combos.concat(extra) });
  };

  /** A combo's page on Commander Spellbook. */
  CS.comboLink = function (id) {
    return "https://commanderspellbook.com/combo/" + encodeURIComponent(id) + "/";
  };

  var NOTE_MAX = 200;

  /**
   * Trims a find-my-combos reply to what the page uses: the combos already
   * in the deck and those one card away in the deck's colors (Spellbook's
   * "included" and "almostIncluded"). Each combo is {id, cards, identity,
   * produces (up to 3), bracket, popularity, needs (other pieces described,
   * not named), note (Spellbook's notable prerequisites, cut to 200
   * characters), commanderOnly (cards that must be the commander)}.
   * Most popular first.
   */
  CS.trimSpellbook = function (reply, commanderName, made) {
    var r = (reply && reply.results) || {};
    var seen = {};
    var combos = [];
    ["included", "almostIncluded"].forEach(function (k) {
      (Array.isArray(r[k]) ? r[k] : []).forEach(function (v) {
        if (!v || v.id == null || seen[v.id] || !Array.isArray(v.uses)) return;
        var cards = v.uses
          .map(function (u) {
            return u && u.card && u.card.name;
          })
          .filter(Boolean);
        if (!cards.length || cards.length !== v.uses.length) return;
        seen[v.id] = true;
        var note =
          typeof v.notablePrerequisites === "string"
            ? v.notablePrerequisites.replace(/\s+/g, " ").trim()
            : "";
        if (note.length > NOTE_MAX) note = note.slice(0, NOTE_MAX - 3) + "...";
        combos.push({
          id: String(v.id),
          cards: cards,
          identity: typeof v.identity === "string" ? v.identity : "",
          produces: (Array.isArray(v.produces) ? v.produces : [])
            .map(function (p) {
              return p && p.feature && p.feature.name;
            })
            .filter(Boolean)
            .slice(0, 3),
          bracket: typeof v.bracketTag === "string" ? v.bracketTag : "",
          popularity: typeof v.popularity === "number" ? v.popularity : 0,
          needs: (Array.isArray(v.requires) ? v.requires : [])
            .map(function (q) {
              return q && q.template && q.template.name;
            })
            .filter(Boolean),
          note: note,
          commanderOnly: v.uses
            .filter(function (u) {
              return u.mustBeCommander === true;
            })
            .map(function (u) {
              return u.card.name;
            }),
        });
      });
    });
    combos.sort(function (a, b) {
      return b.popularity - a.popularity || (a.id < b.id ? -1 : 1);
    });
    return {
      v: 1,
      source: "Commander Spellbook (commanderspellbook.com)",
      commander: String(commanderName || ""),
      identity: typeof r.identity === "string" ? r.identity : "",
      made: String(made || ""),
      combos: combos,
    };
  };

  /** True when every color in a Spellbook identity ("RWB", "C") is in the commander's colors. */
  CS.identityFits = function (identity, colorIdentity) {
    var have = {};
    (colorIdentity || []).forEach(function (c) {
      have[String(c).toUpperCase()] = true;
    });
    return String(identity || "")
      .toUpperCase()
      .split("")
      .every(function (c) {
        return c === "C" || have[c] === true;
      });
  };

  /**
   * Which combos the pasted deck has, and which are one card away.
   * deckNames is CS.deckNameSet of the deck (commander included).
   * Returns {inDeck, needsPiece, oneAway}. inDeck: combos whose cards are
   * all in the deck. needsPiece: all its named cards are in, but Spellbook
   * says it also needs a kind of card ("Persist Creature"). oneAway:
   * [{name, key, best, combos}], one per missing card. Each combo entry is
   * the combo plus {bracketN, bracketLabel, others: the pieces already in
   * the deck}. oneAway is sorted lowest bracket first,
   * then more combos, then popularity. Combos outside the commander's
   * colors, or whose missing card would have to be the commander, are left
   * out. Anything malformed gives empty lists.
   */
  CS.deckCombos = function (file, deckNames, colorIdentity) {
    var out = { inDeck: [], needsPiece: [], oneAway: [] };
    if (!file || file.v !== 1 || !Array.isArray(file.combos)) return out;
    var byKey = {};
    file.combos.forEach(function (c) {
      if (!c || !Array.isArray(c.cards) || !c.cards.length || c.bracket==="B") return;
      if (!CS.identityFits(c.identity, colorIdentity)) return;
      var missing = c.cards.filter(function (n) {
        return deckNames[CS.nameKey(n)] !== true;
      });
      if (missing.length > 1) return;
      var b = CS.comboBracketOf(c); // cycle 92: a two-card combo is bracket 4 at least
      var entry = Object.assign({}, c, {
        bracketN: b.n,
        bracketLabel: b.label,
        others: c.cards.filter(function (n) {
          return missing.indexOf(n) === -1;
        }),
      });
      if (!missing.length) {
        if (entry.needs && entry.needs.length) out.needsPiece.push(entry);
        else out.inDeck.push(entry);
        return;
      }
      var name = missing[0];
      if ((c.commanderOnly || []).indexOf(name) !== -1) return;
      if (CS.isBasicLand(name)) return;
      var key = CS.nameKey(name);
      if (!byKey[key]) byKey[key] = { name: name, key: key, combos: [] };
      byKey[key].combos.push(entry);
    });
    var rank = function (a, b) {
      return (a.bracketN || Infinity) - (b.bracketN || Infinity) || b.popularity - a.popularity;
    };
    out.inDeck.sort(rank);
    out.needsPiece.sort(rank);
    out.oneAway = Object.keys(byKey).map(function (k) {
      var g = byKey[k];
      g.combos.sort(rank);
      g.best = g.combos[0].bracketN;
      g.popularity = g.combos[0].popularity; // of its lowest-bracket combo
      return g;
    });
    out.oneAway.sort(function (a, b) {
      return (
        (a.best || Infinity) - (b.best || Infinity) ||
        b.combos.length - a.combos.length ||
        b.popularity - a.popularity ||
        (a.key < b.key ? -1 : 1)
      );
    });
    return out;
  };


  // Analysis is a read of the cards left after edits. It never changes a pile, bracket or cut score.
  // A match verifies printed pieces, not zones, mana, timing or the rest of the game state.
  CS.comboEvidence = function (own, pool, slims, commanders, identity) {
    var names = Object.create(null), cmd = Object.create(null), seen = Object.create(null);
    var eligible = [], historical = [];
    [].concat(commanders || []).forEach(function (name) { cmd[CS.nameKey(name)] = true; });
    (slims || []).forEach(function (s) { if (s && s.name) names[CS.nameKey(s.name)] = true; });

    function collect(file, pooled) {
      if (!file || file.v !== 1 || !Array.isArray(file.combos)) return;
      file.combos.forEach(function (c) {
        if (!c || !c.id || seen[c.id] || !Array.isArray(c.cards) || !c.cards.length) return;
        if (pooled && !c.cards.every(function (n) { return n && names[CS.nameKey(n)]; })) return;
        if (!CS.identityFits(c.identity, identity)) return;
        if ((c.commanderOnly || []).some(function (n) { return !cmd[CS.nameKey(n)]; })) return;
        seen[c.id] = true;
        if (c.bracket==="B") {
          if (c.cards.every(function (n) {return names[CS.nameKey(n)];})) historical.push(c);
          return;
        }
        eligible.push(Object.assign({ needs: [], produces: [], note: "", popularity: 0 }, c, { pooled: pooled, made:file.made || "" }));
      });
    }
    collect(own, false);
    collect(pool, true);
    var d = CS.deckCombos({ v: 1, combos: eligible }, names, identity);
    // Conservative printed matches. Never infer a free cast, an unblocked attack or a permanent in play.
    function possible(s, need) {
      var type = String(s.frontType || s.typeLine || "").split("//")[0];
      if (!/\bCreature\b/i.test(type)) return false;
      var oracle = String(s.oracle != null ? s.oracle : s.text || "");
      if (/^persist creature$/i.test(need)) return /^Persist\b/im.test(oracle);
      if (/^(?:undying creature|creature with undying)$/i.test(need)) return /^Undying\b/im.test(oracle);
      if (/^creature with persist or undying$/i.test(need)) return /^(?:Persist|Undying)\b/im.test(oracle);
      var kind = /^(zombie|dragon|merfolk|hero) creature$/i.exec(need);
      return !!(kind && (type.toLowerCase().split(/\s+/).indexOf(kind[1].toLowerCase()) >= 0 || /^Changeling\b/im.test(oracle)));
    }
    function explain(c) {
      var need = c.needs.length === 1 ? c.needs[0] : "";
      if (!need && /\b(?:additional|another) zombie\b/i.test(c.note)) need = "Zombie Creature";
      var parts = c.cards.map(CS.nameKey);
      c.examples = need ? (slims || []).filter(function (s) {
        return s && s.name && parts.indexOf(CS.nameKey(s.name)) < 0 && possible(s, need);
      }).map(function (s) { return s.name; }).slice(0, 3) : [];
      // Printed results are truncated in the archive. Do not infer a win from a resource loop,
      // a single opponent losing or an extra prerequisite. Pooled 3+ card records omit setup notes.
      c.finish = !(c.pooled && c.cards.length > 2) && !c.note && !c.needs.length &&
        c.produces.some(function (r) { return /^(win the game|each opponent loses the game|infinite (?:damage|lifeloss|mill))$/i.test(r); });
      return c.finish;
    }
    d.historical = historical;
    d.byKey = Object.create(null);
    d.finishes = { inDeck: d.inDeck.filter(explain), oneAway: [] };
    d.needsPiece.forEach(explain);
    d.oneAway.forEach(function (g) {
      d.byKey[g.key] = g;
      var wins = g.combos.filter(explain);
      if (wins.length) d.finishes.oneAway.push({ name: g.name, combos: wins });
    });
    return d;
  };

  /**
   * The Combos pile: one card per oneAway entry, in that order, from the
   * Scryfall cards looked up by name. A card EDHREC also recommends keeps
   * its EDHREC numbers and id (matched by id, then by name), so it's never
   * offered twice under two printings. Cards Scryfall didn't find, and
   * cards already in the deck, are left out.
   */
  CS.buildComboPile = function (oneAway, scryCards, edhrecMap, deckNames) {
    var byName = {};
    (scryCards || []).forEach(function (sc) {
      if (sc && sc.id && sc.name && !byName[CS.nameKey(sc.name)])
        byName[CS.nameKey(sc.name)] = sc;
    });
    var edhrecByName = {};
    Object.keys(edhrecMap || {}).forEach(function (id) {
      var rec = edhrecMap[id];
      if (rec && rec.name) edhrecByName[CS.nameKey(rec.name)] = rec;
    });
    var seen = {};
    var cards = [];
    (oneAway || []).forEach(function (g) {
      var sc = byName[g.key];
      if (!sc || seen[g.key] || skipCard(sc.name, deckNames || {})) return;
      seen[g.key] = true;
      var rec = (edhrecMap && edhrecMap[sc.id]) || edhrecByName[g.key];
      cards.push(
        rec
          ? Object.assign({}, rec, { section: "combos" })
          : {
              id: sc.id,
              name: sc.name,
              synergy: 0,
              inclusion: 0,
              numDecks: 0,
              potentialDecks: 0,
              section: "combos",
              onEdhrec: false,
            },
      );
    });
    return { key: "combos", label: "Combos", cards: cards };
  };

  // ---------------------------------------------------------------- synergy

  /*
   * Our own synergy score ("Fit"), built only from rules text and type
   * lines, so it works for any deck and needs no outside data.
   *
   * Each card gets "gives" and "wants" labels from its text (a token maker
   * gives "bodies"; a sacrifice outlet wants "fodder" and gives "deaths"; a
   * death trigger wants "deaths"). A recommended card scores for every deck
   * card it pairs with: it gives what that card wants, or wants what that
   * card gives. The commander counts three times, since it's always there.
   * Each label's count is square-rooted, so a card that ties into several
   * of the deck's plans beats one that only piles onto a single plan.
   * Creature types (tribal) and roles the deck is short on add a little.
   * The total is squashed to 0-100.
   */

  /** Rules text of every face, lowercase, with the card's own name as "~". */
  // cycle 90: words before a legend's name that are titles, not its name (Captain James T. Kirk, Dr. Beverly Crusher)
  var NAME_RULE_WORD = /^(you|your|yours|mana|don't|can't|the|a|an|of|and|or|to|in|on|it|its|each|target|this|that|card|cards|player|players|creature|creatures|spell|spells|land|lands|turn|life|damage|counter|counters|token|tokens|more|less|other|another|any|all|one|two|three|x)$/; // review of cycle 90
  var NAME_TITLE = /^(captain|dr\.|doctor|ensign|commander|general|professor|lieutenant|lt\.|admiral|mister|mr\.|sir|lady|lord|king|queen|prince|princess|agent|chancellor|president|grand|high|saint|st\.|the|madame|uncle|aunt|mother|father|sister|brother|baron|count|duke|emperor|empress|chief|elder|old|young|great|archmage|master|mistress|warlord|overlord)$/;
  CS.synText = function (slim) {
    var t = String((slim && (slim.text != null ? slim.text : slim.oracle)) || "")
      .toLowerCase()
      .replace(/\u2212/g, "-");
    var names = [], words = []; // cycle 90: words are swapped as whole words only
    var faceTypes = String((slim && (slim.typeLine || slim.types)) || "").toLowerCase().split("//"), faceIx = 0;
    String((slim && slim.name) || "")
      .split(FACE_SPLIT)
      .forEach(function (n) {
        n = n.trim().toLowerCase();
        if (!n) return;
        names.push(n);
        var short = n.split(",")[0].trim();
        if (short.length > 3 && short !== n) names.push(short);
        // cycle 90: on a legendary face, a short name of 2-3 letters (Pia, Nev, Jet, Koh); and on a legendary creature or
        // planeswalker without a comma, its first word (Shang-Chi), or after a title the title and last word and the last
        // word (Captain Kirk, Dr. Crusher); not a word that is one of its own types, nor a name about another ("'s")
        var ft = faceTypes[faceIx++] || "";
        if (/\blegendary\b/.test(ft) && short.length > 1 && short.length <= 3 && short !== n && !NAME_RULE_WORD.test(short)) words.push(short);
        var ws = n.split(/\s+/);
        if (/\blegendary\b/.test(ft) && /\b(creature|planeswalker)\b/.test(ft) && short === n && ws.length > 1 && !/'s\b/.test(n)) {
          var subs = " " + ft.replace(/[^a-z ]+/g, " ") + " ";
          var own = function (w) {
            return subs.indexOf(" " + w + " ") !== -1 || subs.indexOf(" " + w.replace(/s$/, "") + " ") !== -1 || subs.indexOf(" " + w.replace(/ves$/, "f") + " ") !== -1 || NAME_RULE_WORD.test(w);
          };
          var last = ws[ws.length - 1];
          if (NAME_TITLE.test(ws[0])) {
            if (ws.length > 2 && last.length > 2 && !own(last)) words.push(ws[0] + " " + last, last);
          } else if (ws[0].length > 2 && !own(ws[0])) words.push(ws[0]);
        }
        // cycle 25 (Karlov, Bruvac): a legendary card's text uses its first name when the name has no comma
        var lead = /^([a-z'-]+) (of|the) /.exec(n);
        if (lead && lead[1].length > 3 && lead[1] !== "the" && /\blegendary\b/i.test(String((slim && (slim.typeLine || slim.types)) || "")))
          names.push(lead[1]);
      });
    names.sort(function (a, b) {
      return b.length - a.length;
    });
    names.forEach(function (n) {
      t = t.split(n).join("~");
    });
    words.sort(function (a, b) {
      return b.length - a.length;
    }).forEach(function (n) {
      t = t.replace(new RegExp("(^|[^a-z0-9~])" + n.replace(/[^a-z0-9 ]/g, "\\$&") + "(?![a-z0-9])", "g"), "$1~");
    });
    // cycle 44 (tester run: Lord Windgrace read as tokens and sacrifice from its -11): a planeswalker's ultimate (a
    // minus more than its starting loyalty + 3) rarely happens, so it isn't what the card does
    if (slim && typeof slim.loyalty === "number")
      t = t.replace(/(^|\n)-(\d+): [^\n]*/g, function (m, a, n) {
        return +n > slim.loyalty + 3 ? a : m;
      });
    // cycle 43 (agent "pairs": Partner with's reminder, "when this creature enters, ...", read as an enter trigger):
    // a pairing line with its reminder text is a deckbuilding rule, not something the card does
    t = t.replace(/(^|\n)(partner( with [^\n(]+| ?(\u2014|\u2013|-) ?[^\n(]+)?|choose a background|doctor's companion|friends forever)[ \t]*(\([^)]*\))?[ \t]*(?=\n|$)/g, "$1");
    return t.replace(
      /\bthis (creature|artifact|enchantment|land|equipment|aura|permanent|card|spell|vehicle)\b/g,
      "~",
    );
  };

  /** Every face's type line, lowercase. */
  function synTypes(slim) {
    return String((slim && (slim.types || slim.typeLine)) || "").toLowerCase();
  }

  var NUM = "(?:a|an|one|two|three|four|five|x|that many|\\d+)";
  // "land", or a basic land type: fetch lands and Farseek name the type ("a
  // Forest or Island card"), not the word land
  var LAND_WORD = "(lands?|forests?|islands?|plains|swamps?|mountains?|wastes)";

  // [label, regex] pairs. Order doesn't matter.
  var GIVES = [
    ["evoke", /\bevoke\b/], // cycle 46 (tester run 29, Ashling)
    // creature bodies: tokens and anything that makes extra creatures
    ["bodies", /\bcreates?\b[^.]*\bcreature tokens?\b/],
    ["bodies", /\b(myriad|mobilize|squad|populate|amass|incubate|afterlife|fabricate|embalm|eternalize|encore)\b/],
    ["bodies", /\bcreate\b[^.]*\btokens? that'?s? (are |is )?(a )?cop(y|ies)\b/],
    // cycle 90 (plan review: Coruscation Mage, Zinnia, Ginger): offspring, and a named token whose creature part is only
    // in its reminder text ("create a Gingerbrute token. (It's a 1/1 ... artifact creature ...)")
    ["bodies", /\boffspring\b|\bcreates? [^.]*\btokens?\.? \((it's|they're) [^)"]*\b\d+\/\d+ [^)"]*\bcreatures?\b/],
    // fodder: bodies, plus creatures that are worth sacrificing
    ["fodder", /\bcreates?\b[^.]*\bcreature tokens?\b/],
    ["fodder", /\b(myriad|mobilize|squad|populate|amass|afterlife|fabricate|persist|undying|escape)\b/],
    ["fodder", /\bwhen ~ dies\b/],
    ["fodder", /\boffspring\b|\bcreates? [^.]*\btokens?\.? \((it's|they're) [^)"]*\b\d+\/\d+ [^)"]*\bcreatures?\b/], // cycle 90: as bodies
    // deaths: sacrifice outlets and wipes
    ["deaths", /\bsacrifice (a|an|another|one or more|x|two|three)( other)? ((nontoken|white|blue|black|red|green|artifact|legendary) )?(creatures?|artifact or creature|creature or artifact|permanents?|nonland permanents?)\b/],
    ["deaths", /\b(destroy|exile) all (other )?(creatures|nonland permanents)\b/],
    // cycle 46 (wording sweep: Goblin Trashmaster, Shadow-Rite Priest, Empty the Laboratory, devour): a creature type, any number of creatures
    ["deaths", new RegExp("\\bsacrifice (a|an|another|one or more|x|two|three|four|five|any number of)( other)?( nontoken| suspected)? " + "(?!(?:land|artifact|enchantment|permanent|card|planeswalker|equipment|aura|vehicle|treasure|clue|food|token|saga|battle|spell|blood|map|powerstone|gold|incubator|junk|shard|role|creature|it|them|this|that|island|swamp|mountain|plain|forest|room|desert|gate|cave|waste|lair|locus|sphere)s?\\b)[a-z]+s?\\b(?! (card|spell|token)s?\\b)(?=[^.]*:)")],
    ["deaths", /\bsacrifice any number of (other )?(creatures|artifacts and\/or creatures|creatures and\/or artifacts)\b/],
    ["deaths", /\bsacrifice (it|them) at (the beginning of the next end step|end of combat)\b|\bdecayed\b/],
    ["deaths", /\beach creature gets -|\ball creatures get -|\bdamage to each creature\b/],
    ["deaths", /\bsacrifices? all (other )?creatures\b|\beach (player|opponent) sacrifices (a|an|one|two|three|x|\d+|[a-z]*teen) creatures?\b/], // cycle 19: Blasphemous Edict (thirteen)
    // attacks: attack triggers and things that make attacking better
    ["attacks", /\bwhenever (~|you|one or more (other )?creatures( you control)?|a creature you control|another creature you control|equipped creature|enchanted creature|a (\w+ )?token you control) attacks?\b/],
    ["attacks", /\bwhenever you attack\b|\b(myriad|mobilize|battle cry|exalted|melee|dethrone|firebending)\b/],
    ["attacks", /\bwhenever ~ (enters|blocks) or attacks\b|\bwhenever ~ attacks or blocks\b/],
    ["attacks", /\b(have|has|gains?|gets?)\b[^.]*\bhaste\b/],
    ["attacks", /\badditional combat phases?\b/], // cycle 42: Full Throttle's "two additional combat phases"
    // cycle 31 (Reconnaissance in Zurgo): pulling your attackers out of combat, untapping them
    // or giving the team vigilance makes attacking free, so it serves attack triggers like other attack help
    ["attacks", /\bremove (target|that|an|each) attacking creatures? you control from combat\b|\buntap (that creature|it) and remove it from combat\b|\bcreatures you control (have|gain) (vigilance|[^.]*\band vigilance)\b/],
    ["attacks", /\bcreatures you control (have|gain) [^.]*(menace|trample|flying|double strike|can't be blocked)/],
    ["attacks", /\bcreatures? can't block\b|~ can't be blocked\b|\bshadow\b/],
    // treasure and other artifact tokens
    ["treasure", /\bcreates? [^.]*\btreasure\b/],
    ["artifacts", /\bcreate\b[^.]*\b(treasure|clue|food|blood|map|powerstone|gold|incubator)\b|\bartifact creature tokens?\b|\bartifact token\b/],
    // +1/+1 counters
    ["counters", /\bput[^.]*\+1\/\+1 counters? on\b|\benters with[^.]*\+1\/\+1 counters?\b|\bproliferate\b|\bdouble the number of (each kind of )?counters?\b/],
    ["poison", /\binfect\b|\btoxic \d|\bgets? (a|an|one|two|three|x|\d+) poison counters?\b|\bpoison counters? on\b/], // cycle 45 (tester run, Atraxa poison)
    ["counters", /\+1\/\+1 counters? would be put on\b|\bthat many plus one\b|\btwice that many (?![^.]*\brad counters)[^.]*counters\b|\bmove [^.]*\bcounters? [^.]*\bonto\b/],
    // life gain
    ["lifegain", /\byou gain (\d+|x|that much|life)\b|\bgain (\d+|x|that much) life\b|\blifelink\b|\byou gain [^.]*\blife\b/],
    // graveyard fillers
    ["graveyard", /\brad counters?\b/],
    ["graveyard", /\bput (the rest|all other cards revealed this way|all other revealed cards|the other cards?|those cards|them|that card) [^.]*\binto your graveyard\b/],
    // cycle 44 (tester run: Fact or Fiction, Gifts Ungiven, Mulch, Gravebreaker Lamia read as no tie-in in Muldrotha)
    ["graveyard", /\band the (rest|other|others|other pile) into your graveyard\b|\bthe rest into your graveyard\b|\binto your graveyard and the (rest|others?) into your hand\b/],
    // cycle 90: tutoring a card into your graveyard with "put it" (Goblin Engineer, Lively Dirge), optional and whole-hand
    // discards (Fable, Neheb), a target player's loot (Prismari Command); not "whenever ... discard" payoffs or an opponent's loot
    ["graveyard", /\bsearch your library for [^.]*\bput it into your (hand or )?graveyard\b|(?<!\bwhenever [^.,]*)\bdiscard (any number of|up to (one|two|three|x)|one or more) cards\b|\bdiscard all the cards in your hand\b|\b(target|each) player draws [^.]*\bthen discards (two|three|x|\d+) cards\b/],
    // cycle 25: milling yourself fills your graveyard; "each opponent mills" doesn't (that's oppmill)
    ["graveyard", /\b(you|~|target player|each player|that player|its owner|their owner|controller)( may)? mills?\b|(^|[.:,;\n]\s*|\b(then|and|may|or) )mill (a|an|one|two|three|four|five|six|seven|eight|nine|ten|x|that many|half|cards|\d+)\b|\bwhenever you mill\b|\bsurveil\b|\bdiscard (a|two|three|x|your hand|that many)\b|\bdiscards? (their|your) hands?\b/],
    // blink
    ["blink", /\bexile\b[^.]*\breturn (it|them|that card|those cards) to the battlefield\b(?! transformed)/], // cycle 90: not a Saga turning over
    ["blink", /\breturn (another )?target (creature|nonland permanent|permanent) you control to (its owner's|your) hand\b/],
    ["blink", /\bexile (another|up to one other|any number of other|up to (one|two|three) other|one or more other|target)( target)? [^.]*\. (at the beginning of the next end step, )?return (it|them|that card|those cards) to the battlefield\b/], // cycle 90: two-sentence flickers
    // cycle 18 (held-back decks: Phantasmal Image, Spark Double, Mockingbird): clones re-use enter triggers too
    ["blink", /\benters? as a copy of (any|a|an|another|target) (creature|artifact or creature|nonland permanent|permanent|creature or planeswalker)\b/],
    ["copyab", /\benters? as a copy of (any|a|an|another|target) (creature|artifact or creature|nonland permanent|permanent|creature or planeswalker)\b/],
    // cycle 18 (The Jolly Balloon Man, Kiki-Jiki, Splinter Twin, Panharmonicon): copies and doubled enter triggers re-use enter triggers
    ["blink", /\bcreate (a|x|that many) tokens? that'?s? (a )?cop(y|ies) of (another )?(target (nonlegendary )?creature you control|~)(?![a-z])|\bentering( the battlefield)? causes a triggered ability [^.]*\btriggers? an additional time\b/],
    ["blink", /\bexile (any number of |x |up to (one|two|three) )?(other )?target (creatures?|nonland permanents?|permanents?|artifacts? or creatures?) you control\b|\bdies, return (that card|it) to the battlefield\b/],
    ["blink", /\bcreature card in your graveyard\b[^.]*\.[^.]*\breturn it to the battlefield\b|\breturn target creature card from your graveyard to the battlefield\b/],
    // landfall enablers
    ["landfall", new RegExp("\\bsearch your library for [^.]*\\b" + LAND_WORD + "\\b[^.]*(onto|put)[^.]*battlefield\\b")],
    ["landfall", /\bput [^.]*\blands? cards? [^.]*onto the battlefield\b|\bplay (an|up to (two|three)|two|three|any number of) additional lands?\b|\bplay lands from (your graveyard|the top of your library)\b/],
    ["landfall", new RegExp("\\breturn (a|an) " + LAND_WORD + "[^.]* you control to (its|their) owner('s|s'|s)? hands?\\b")],
    ["landfall", /\bcreatures you control are [^.]*\blands?\b|\bare (forest |plains |island |swamp |mountain )?lands in addition\b/],
    // cycle 45 (tester run, Teval): returning land cards from the graveyard to the battlefield is landfall
    ["landfall", /\breturn (a|an|all|up to (one|two|three)|target|each) [^.]*\bland cards? [^.]*from (your|a) graveyard (to|onto) the battlefield\b|\bland cards? (is|are) put into your graveyard from your library, put (it|them) onto the battlefield\b/],
    // cycle 90: earthbend (a land you control becomes a creature and returns when it dies) and creating land tokens
    ["landfall", /\bearthbend\b|\bcreates? [^.]*\bland (creature )?tokens?\b/],
    // cycle 90 (plan review: Agate-Blade Assassin, Debt to the Deathless, Parker Luck): more loss subjects ("defending
    // player", "each other player", "they each"), "two times x", and "they each lose life equal to"; "each player loses
    // life equal to" stays out (Deadly Tempest, Goblin Game: every player's loss, often your own)
    ["drain", /\b(defending player|each other player|the chosen player|those players|each of those players|they each|each of your opponents|that opponent) loses? (\d+|x|that much|half their) life\b|\b(each opponent|target opponent|target player|that player|each player|they|defending player|each other player|they each|each of your opponents|that opponent) loses? two times x life\b|\b(defending player|each other player|the chosen player|they|they each|that opponent) loses? life equal to\b/],
    ["drain", /\b(each opponent|target opponent|target player|that player|each player|they) loses? (\d+|x|that much|half their) life\b|\b(each opponent|target opponent|target player|that player|they) lose (\d+|x|that much|half their) life\b|\b(each opponent|target opponent|target player|that player) loses life equal to\b/], // cycle 45: "loses life equal to"
    // cycle 91 (drain wording): an opponent's loss after another clause: "each opponent discards two cards and loses 2
    // life" (Junji), "each opponent with no cards in hand loses 10 life" (Tinybones), "each opponent who ... loses"
    ["drain", /\b(each opponent|each of your opponents|target opponent|each other player|defending player)( (with|who|that) [^.;]{1,60}?)? [^.;]{0,60}?\b(and|then) loses? (\d+|x|that much|half their) life\b|\b(each opponent|each of your opponents|target opponent|each other player) (with|who|that) [^.;]{1,60}? loses? (\d+|x|that much|half their) life\b/],
    // cycle 46 (wording sweep, tester run 28 Valgavoth: Manabarbs, Sulfuric Vortex, Zo-Zu): damage to a player makes them lose life
    ["drain", /\bdeals? ([^.]{0,40}? )?damage to (each opponent|each player|target player|target opponent|that player|its controller|that creature's controller|that permanent's controller|that land's controller|that spell's controller|defending player|each other player|enchanted player|each of your opponents)\b|\b(its controller|that creature's controller|that permanent's controller|enchanted player) loses (\d+|x|that much) life\b/],
    ["lifegain", /\bdouble (target player's|your) life total\b/],
    ["lifeloss", /\byou lose (\d+|x|half your|that much) life\b|\bpays? (\d+|x) life\b|\bpay life equal\b/],
    // cycle 11: dungeons, opponents drawing, opponents sacrificing or discarding,
    // noncombat damage, targeting what opponents control, casting from exile
    ["dungeon", /\bventure into (the dungeon|undercity)\b|\b(take|takes|have|has) the initiative\b/],
    ["oppdraw", /\beach player draws\b|\beach opponent draws\b|\btarget opponent draws\b|\b(that|each|target) (player|opponent) draws? (an|one|two) additional cards?\b|\beach player (discards|shuffles) [^.]*\bthen draws\b/],
    ["oppsac", /\b(each|target) (opponent|player)\b[^.]*\b(sacrifices|discards)\b|\bthat player (sacrifices|discards)\b|\bunless (they|that player) (sacrifices?|discards?)\b|\bsacrifices? [^.]*\bor discards?\b/],
    ["targets", /\btarget (creature|permanent|nonland permanent|artifact|enchantment|planeswalker|player|opponent|spell|creature or planeswalker)\b(?! you control)/],
    ["exile", /\bexile the top [^.]*\.\s*(until [^,]*, )?you may (play|cast)\b|\byou may (play|cast) (that card|those cards|it|them|cards exiled)[^.]*\b(this turn|for as long as|until)\b|\bexile it face down\. you may play\b/],
    // cycle 90 (cascade and discover cast from exile, so they count): exiling from the top of your library until a nonland card
    // (Lady Loki), choose-one impulse (Tectonic Giant), "the exiled card this turn" (Expressive Iteration); not when an
    // opponent's library is named (that's theft) and not hideaway's "play the exiled card without paying"
    ["exile", /\b(cascade|discover (\d+|x))\b|\bexiles? cards from the top of your library until [^.]*\.\s*([^.]*\.\s*)?(you may )?(cast|play) (it|that card|those cards|them|the exiled card|any number of)\b|\bexile the top [^.]*\bof your library\b[^.]*\.\s*(choose|pick) [^.]*\.\s*(until [^,]*, )?you may (play|cast)\b|^(?![\s\S]*\b(opponent's|opponents'|that player's|each player's|their|target player's|defending player's) library\b)[\s\S]*\byou may (play|cast) the exiled cards? (this turn|until)\b/],
    // cycle 12: the Ring tempting you, amass (Armies), the monarch, keeping
    // attackers off you (goad, attack taxes, fogs, damage reflection),
    // tapping your creatures (crew, station, convoke), riot
    ["ring", /\bthe ring tempts you\b/],
    ["army", /\bamass\b/],
    ["monarch", /\bmonarch\b/],
    ["deter", /\bgoads?\b|\battacks? each combat if able\b|\battacks? a player other than you\b|\bcan't attack you\b|\bprevent all (combat )?damage that would be dealt to you\b|\bwhenever enchanted player is attacked\b|\bdeals? that much damage to (that source's|the source's|its) controller\b|\bdeals damage equal to its power to its controller\b|\bwhenever ~ is dealt damage, it deals that much damage\b|\bdeals that much damage to each other creature and each player\b|\bwhenever a creature deals (combat )?damage to you, destroy (it|that creature)\b/], // cycle 90: No Mercy, Dread
    // cycle 91: more ways to keep attackers off you: no life lost to damage (Archon of Coronation), damage to you dealt to
    // something else for good (Pariah, Protector of the Crown; not for one turn: Heroic Sacrifice), an attack on you that
    // costs the attacker (Kazuul's tax, Revenge of Ravens, MacCready, Cunning Rhetoric, Tomik, Wielder of Law, Lost in the
    // Woods, a flier punisher like Raking Canopy), and attackers that get -N/-0 (Boarded Window); one-shot fogs and wanting or
    // making the monarch alone stay out
    ["deter", /\bdamage doesn't cause you to lose life\b|(?<!\buntil end of turn, [^.]*)\bdamage that would be dealt to you\b[^.]{0,40}? is dealt to [^.]*\binstead\b|(\bwhenever (a|an|one or more) [a-z0-9 ]{0,30}?(creatures?|[a-z]+s)( with [a-z0-9 ]{1,30}?)? (an opponent controls |your opponents control )?attacks?( you\b|[^.]{0,20}?\bif you're the defending player\b)|\bwhenever (an opponent|a player) attacks you\b|\bwhenever an opponent attacks with creatures, if [^.]*\battacking you\b)[^.]*?(\.\s[^.]*?)?\b(unless (that creature's|its|that player's|their) controller pays|(that creature's|its) controller (loses|mills|sacrifices)|(that player|that opponent) (loses|mills|sacrifices|gets [^.]*\brad counters)|deals? [^.]{0,40}?damage\b[^.]{0,40}?\bto (that player|that creature's controller|its controller|that creature|it)\b|(it|that creature|those creatures|target attacking creature) gets? -\d+\/-0|exile the top card of that player's library|remove that creature from combat)|\b(all )?creatures attacking you get -\d+\/-0\b/],
    ["tap", /\bcrew \d+\b|\bstation\b|\bconvoke\b|\btap (an|one|two|three|x|any number of|one or more) untapped (creatures?|artifacts? or creatures?|creatures? or artifacts?)( you control)?\b|\btap an untapped creature you control\b/],
    // cycle 46 (wording sweep, tester runs 25 Isshin and 27-30): any creature attacking, a creature of a kind ("with reach",
    // "with a +1/+1 counter", "a Samurai or Warrior ... alone"), attacks on you, and battalion
    ["attacks", /\bwhenever (a|an|one or more|another)( other)?( nontoken| modified| tapped| untapped| attacking| legendary| artifact| [a-z]+ or [a-z]+| non-?[a-z]+)? creatures?( you control)?( with [^.,]{1,40}?| that's [^.,]{1,30}?)? attacks?\b(?! you\b)|\bwhenever (a|an) [a-z]+( or [a-z]+)+ you control attacks\b|\bwhenever (a|an) [a-z]+ you control attacks alone\b|\bwhenever a creature attacks (one of your opponents|an opponent)\b|\bbattalion\b|\band at least two other creatures attack\b/],
    // cycle 46 (wave 5 Isshin: Hissing Miasma, Caltrops, Blood Reckoning cut): triggers when you're attacked; Isshin doubles them
    ["attacked", /\bwhenever (a|an|one or more) creatures? (an opponent controls |your opponents control )?attacks? (you|you or a planeswalker you control|you or a permanent you control)\b|\bwhenever (a|an|one or more) creatures? (an opponent controls|your opponents control) attacks?\b|\bwhenever (an opponent|a player) attacks (you|with)\b|\bwhenever (enchanted player|you) (is|are) attacked\b/],
    ["attacks", /\briot\b/],
    // cycle 90 (plan review: Kindred Discovery, Tome of Legends, Norn's Choirmaster): "<a creature or your commander>
    // enters or attacks"; not a trigger that only returns the card from your graveyard (Endless Ranks of HYDRA)
    ["attacks", /\bwhenever [^.,]{1,60}? enters or attacks\b(?!,( [^.]*\. if you do,)?( you may)? return ~ from your graveyard)/],
    ["lifegain", /\b(target player|you) gains? (\d+|x|twice x|that much|life)\b/],
    // cycle 90: group hug from the text (the Tagger slug was the only source): tempting offer, demonstrate, giving your
    // permanents away (Harmless Offering, Pendant of Prosperity), "each player may draw", "you and target opponent each"
    ["hug", /\btempting offer\b|\bdemonstrate\b|\b(target|an) (opponent|player) gains control of (another |up to (one|two|x) |any number of )?target [^.]*\byou control\b|\beach player may (draw|put a land|search)\b|\b(two target players|you and target (opponent|player)) each (draw|create|gain(?! control)|put|search)\b|\beach other player (draws|gains|creates)\b/], // cycle 91: "may" offers moved to HUG_OFFER
    ["oppdraw", /\byou and (target|that|each) (opponent|player)s? each draws?\b|\beach opponent may draw\b|\bthat player draws (two|three|four|five|six|seven|x|\d+) cards\b/],
    // cycle 25 (outcome check: Bruvac, Phenax, Zellix read as graveyard): milling opponents
    ["oppmill", /\b(each opponent|target opponent|target player|each player|that player|defending player|each other player|any number of target players|those players|each of those players|controller) (mills?|gets? (\w+ )?rad counters?)\b|\bthey get (\w+ )?rad counters?\b|\bopponents? mills?\b|\bif an opponent would mill\b/],
    // cycle 90: "enchanted player mills" (Fraying Sanity), "any number of target players each mill" (Singularity Rupture)
    ["oppmill", /\b(enchanted player|(any number of )?target players each) mills?\b/],
    // cycle 42 (Marrow-Gnawer's 29 Rat Colony): a card a deck can run any number of
    ["samename", /\ba deck can have (any number of|up to [a-z]+) cards named ~/],
    // cycle 43 (Kudo): pumps your team or a group of your creatures (anthems, lords, Overrun, counters on each)
    ["pump", /\b(other )?(creatures|[a-z]+s) you control (of the chosen type )?get \+(\d+|x)\/\+(\d+|x)\b|\beach (other )?creature you control gets \+(\d+|x)\/\+(\d+|x)\b|\bdouble the power (and toughness )?of each creature you control\b/],
    ["pump", /\bput (a|an|one|two|three|x|that many) \+1\/\+1 counters? on each (other )?(creature|[a-z]+) you control\b/],
  ];

  // cycle 43: the pillow-fort reading, for telling goad apart from it
  // cycle 91: every deter entry, so a later wording isn't dropped by the checks that read this again
  var DETER_GIVES = new RegExp(GIVES.filter(function (g) {
    return g[0] === "deter";
  }).map(function (g) {
    return "(?:" + g[1].source + ")";
  }).join("|"));

  // cycle 43: "whenever another <Type> you control <verb>", where the word isn't a card type or token kind
  var NOT_A_TYPE = "(?!(?:land|artifact|enchantment|permanent|card|planeswalker|equipment|aura|vehicle|treasure|clue|food|token|nontoken|saga|battle|spell|room|class|case|attraction|contraption|blood|map|powerstone|gold|incubator|shard|role|background|creature|source|player|opponent|forest|island|plains|swamp|mountain|desert|gate|cave|town)s?\\b)"; // cycle 90: land subtypes
  function TYPED(verb) {
    return new RegExp("\\bwhenever (a|an|another|one or more)( other)?( nontoken)? " + NOT_A_TYPE + "[a-z]+ you control " + verb + "\\b");
  }

  var WANTS = [
    // go-wide and token payoffs
    ["bodies", /\bcreature tokens? you control\b|\bwhenever you create (one or more )?(creature )?tokens?\b/],
    ["bodies", /\bfor each (other )?creature you control\b(?! with)|\bnumber of (other )?creatures you control\b(?! with)|\bcreatures you control get \+\d/],
    ["bodies", /\bwhenever (a|an|one or more|another)( other)?( nontoken)? creatures?( you control)?( with (power|mana value|toughness) \d or less)? enters?\b/], // cycle 43: mana value
    ["bodies", /\bwould create one or more (creature )?tokens\b|\bif one or more (creature )?tokens would be created\b|\bwhenever you create( or sacrifice)? (a|one or more) (creature )?tokens?\b|\bwhenever a (creature )?token you control leaves\b/], // cycle 46 (wording sweep)
    ["bodies", /\bconvoke\b|\b(twenty|ten|\d+) or more (other )?creatures\b/],
    // sacrifice outlets want fodder
    ["fodder", /\bsacrifice (a|an|another|one or more|x|two|three)( other)? ((nontoken|white|blue|black|red|green|artifact|legendary) )?(creatures?|artifact or creature|creature or artifact)\b/],
    ["fodder", /\beach player\b[^.]*\bsacrifices (a|an|one|two) (creatures?|nonland permanents?|permanents?)\b/], // cycle 16: symmetric edicts (Smallpox) want something to give up
    // death payoffs
    ["deaths", /\bwhenever (a|an|another|one or more)( other)?( nontoken)? creatures?( you control)?( or planeswalkers?)? (dies|die)\b/],
    ["deaths", /\bwhenever you sacrifice (a|an|another|one or more)( other)? (creatures?|permanents?)\b/], // cycle 16: Dina, Essence Brewer
    // cycle 46 (wording sweep; tester run 29 Ashling: "whenever you sacrifice a nontoken Elemental")
    ["deaths", new RegExp("\\bwhenever (you|a player) sacrifices? (a|an|another|one or more)( other)?( nontoken)? " + NOT_A_TYPE + "[a-z]+\\b")],
    ["deaths", /\bwhenever a player sacrifices (a|an|another|one or more)( other)?( nontoken)? (creatures?|permanents?)\b|\bif you('ve)? sacrificed (a|an|another) (creature|permanent|nontoken permanent) this turn\b|\b(creatures|permanents) you('ve)? sacrificed this turn\b/],
    ["counters", /\bwhenever (a|one or more) \+1\/\+1 counters? (is|are) put on\b/], // cycle 16: Fathom Mage
    ["deaths", /\bwhenever (a|an|another)( other)?( nontoken)? creature you control (with|without) [a-z ]{1,20}? dies\b/],
    ["deaths", /\bwhenever ~ or another (nontoken )?creature( or (planeswalker|artifact|enchantment))*( you control)? dies\b|\bwhenever a creature an opponent controls dies\b|\ba creature dying\b|\bcreatures? (that )?(died|have died) this turn\b|\bwhenever equipped creature dies\b/],
    // cycle 90 (plan review: Rancor, Ichor Wellspring and every afterlife reminder read as death payoffs): "put into a
    // graveyard from the battlefield" pays off deaths when a creature is put there (Bridge from Below, Marionette
    // Apprentice, Knucklebone Witch's Goblins), not the card itself, an artifact or a land
    ["deaths", new RegExp("\\b(creatures?|creature or artifact|artifact or creature|artifacts and\\/or creatures|creatures and\\/or artifacts|nonland permanents?)( you control)?( or (a|an) [a-z]+ you control)? ((is|are|was|were) )?put into (a|your) graveyard from the battlefield\\b|\\b(a|another) permanent other than ~ is put into a graveyard from the battlefield\\b|\\b(a|an|another|one or more)( other)?( nontoken)? (?!curses?\\b)" + NOT_A_TYPE + "[a-z]+( you control)? (is|are) put into (a|your) graveyard from the battlefield\\b")],
    // cycle 44 (tester run: Lord Windgrace's -3 and Splendid Reclamation read as death payoffs): not land cards
    ["deaths", /\bcreature cards? [^.]*from your graveyard\b|\b(?!lands?\b)[a-z]+ cards? ([^.]*? )?from your graveyard to the battlefield\b|(~|\b(it|them|that card|those cards)) from your graveyard to the battlefield\b/],
    ["deaths", /\bcreature cards? from (their|all|each player's|a) graveyards?\b|\ball creature cards from\b/],
    ["deaths", /\bwhenever a creature token you control leaves\b/],
    // cycle 90 (plan review: Outpost Siege, Tokka & Rahzar, Twilight Drover, Kingpin): a creature leaving the battlefield
    // (not "without dying") and "whenever you sacrifice ~ or another creature" pay off deaths; any token leaving or being
    // sacrificed doesn't (Treasure and Food leave too)
    ["deaths", /\bwhenever (~ or )?(a|an|another|one or more)( other)?( nontoken)? (creatures?|creature tokens?)( you control)? leaves? the battlefield\b(?!,? without dying|, if it (didn't die|had)|, exile all tokens\b)|\bwhenever you sacrifice ~ or (a|an|another|one or more)( other)?( nontoken)? creatures?\b/],
    // attack payoffs
    ["attacks", /\bwhenever (~|you|one or more (other )?creatures( you control)?|a creature you control|another creature you control|equipped creature|enchanted creature|a (\w+ )?token you control) attacks?\b/],
    ["attacks", /\bwhenever ~ (enters|blocks) or attacks\b|\bwhenever ~ attacks or blocks\b/],
    // cycle 46 (wording sweep, tester runs 25 Isshin and 27-30): any creature attacking, a creature of a kind ("with reach",
    // "with a +1/+1 counter", "a Samurai or Warrior ... alone"), attacks on you, and battalion
    ["attacks", /\bwhenever (a|an|one or more|another)( other)?( nontoken| modified| tapped| untapped| attacking| legendary| artifact| [a-z]+ or [a-z]+| non-?[a-z]+)? creatures?( you control)?( with [^.,]{1,40}?| that's [^.,]{1,30}?)? attacks?\b(?! you\b)|\bwhenever (a|an) [a-z]+( or [a-z]+)+ you control attacks\b|\bwhenever (a|an) [a-z]+ you control attacks alone\b|\bwhenever a creature attacks (one of your opponents|an opponent)\b|\bbattalion\b|\band at least two other creatures attack\b/],
    ["attacks", /\braid\b|\bif you attacked (this turn|with)\b|\bcreatures? that attacked this turn\b/],
    // cycle 90 (plan review: Legion's Landing, All-Out Assault): "when you (next) attack"; not "when you attack enchanted
    // opponent", a drawback (Tenuous Truce)
    ["attacks", /\bwhen you (next )?attack\b(?! enchanted (opponent|player))/],
    // cycle 90 (plan review: Kindred Discovery, Tome of Legends, Norn's Choirmaster): "<a creature or your commander>
    // enters or attacks"; not a trigger that only returns the card from your graveyard (Endless Ranks of HYDRA)
    ["attacks", /\bwhenever [^.,]{1,60}? enters or attacks\b(?!,( [^.]*\. if you do,)?( you may)? return ~ from your graveyard)/],
    // cycle 23 (Winota): "whenever a non-Human creature you control attacks" pays off attacking too
    ["attacks", /\bwhenever (a|an|one or more|another) non-?[a-z]+ creatures? you control attacks?\b/],
    ["attacks", /\bwhenever you attack\b|\b(myriad|mobilize|battle cry|exalted|melee|dethrone|firebending)\b|\battacking creatures?\b|\bcreature attacking causes\b|\bwhenever a creature you control that's [^.]*\battacks\b|\bdeals? combat damage to (a player|an opponent)\b|\bif it was attacking\b|\b(equipped|enchanted) creature is attacking\b/],
    // treasure and artifact payoffs
    ["treasure", /\bsacrifice (a|an|x|one or more|two) (treasures?|artifacts?|clues?|foods?)\b|\bsacrifice an artifact\b|\bwhenever you sacrifice (a|an|another|one or more)( other)? (treasures?|artifacts?|clues?|foods?)\b/], // cycle 45: Hearthhull
    // cycle 90: counting or boosting Treasures (Goldspan Dragon, Smaug, Magda, Revel in Riches, Rain of Riches)
    ["treasure", /\btreasures? (tokens? )?you control\b|\bfor each treasure\b|\bnumber of treasures\b|\bcontrol (x|[a-z]+|\d+) or more treasures\b|\bmana from a treasure (was|is) spent\b|\bsacrifice (three|four|five|six|seven) treasures\b/],
    ["artifacts", /\bartifacts? you control\b|\bwhenever (an|one or more) artifacts? (you control )?enters?\b|\bfor each artifact\b|\baffinity for artifacts\b|\bimprovise\b|\bmetalcraft\b/],
    // counters payoffs
    ["counters", /\bwith (a|one or more) \+1\/\+1 counters?\b|\bwith \+1\/\+1 counters on (it|them)\b|\bwhenever one or more \+1\/\+1 counters\b|\bproliferate\b|\bdouble the number of (each kind of )?counters?\b|\bfor each \+1\/\+1 counter\b|\bnumber of \+1\/\+1 counters\b/],
    ["counters", /\bwith (a|one or more) counters? on (it|them)\b|\bif it had (one or more )?counters on it\b|\+1\/\+1 counters? would be put on\b|\bwhenever you put one or more (\+1\/\+1 )?counters\b|\bwhenever one or more (\+1\/\+1 )?counters are put on\b/],
    // cycle 69 (The Wise Mothman: Incubation Druid and counter doublers read as plain cards; tester run M7): a card
    // that grows what counters do (Doubling Season, Vorinclex, Winding Constrictor) or works better with one on it pays them off
    // cycle 70 (the sweep: Devoted Druid, River Kelpie): +1/+1 counters cancel -1/-1 counters, so a creature that pays
    // with -1/-1 counters on itself or has persist gets more out of every +1/+1 counter
    ["counters", /\bpersist\b|\bput a -1\/-1 counter on ~:/],
    ["counters", /\b(more|\+1\/\+1) counters would be put on\b|\bwould put one or more counters\b|\bhas (a|an|one or more) (\+1\/\+1 )?counters? on (it\b|~)/], // review: not -1/-1 counters (Vizier of Remedies)
    // life gain payoffs
    // cycle 90: "if you gained or lost life this turn" (Starseer Mentor, Star Charter)
    ["lifegain", /\bwhenever you gain life\b|\bif you gained life\b|\bif you gained or lost life\b|\bgained life this turn\b|\bamount of life you gained\b|\bif you would gain life\b|\b(\d+|thirty|forty|fifty) or more life\b/],
    // graveyard payoffs
    ["graveyard", /\bleaves? your graveyard\b|\bcards? (are|is) milled\b|\bcards? (are )?in (your|all|each player's) graveyards?\b/],
    ["graveyard", /\bfrom your graveyard\b|\bfrom a graveyard\b|\b(escape|flashback|unearth|aftermath|embalm|eternalize|disturb|delve|jump-start|retrace)\b/],
    // cycle 73 (Zimone: Wonder offered as a cut though manifest dread puts it where it works): a card whose
    // ability works while the card itself sits in the graveyard (the Incarnations, Genesis, Ichorid, Squee) wants to
    // be put there, the same as a card that is cast or returned from it
    ["graveyard", /~ is in your graveyard\b/],
    // cycle 90: payoffs for cards put into your graveyard from your library or from anywhere but the battlefield
    // (Sidisi, Narcomoeba, Disa), land cards from anywhere (Gitrog), and The Mimeoplasm's "creature cards from graveyards";
    // other cards "from anywhere" include deaths (Raphael), so they stay out; Gaea's Blessing shuffles the graveyard away (cycle 73)
    ["graveyard", /(~|\bcards?) (is|are|was|were) put into your graveyard from (your library|anywhere other than the battlefield)\b(?![^.]*\bshuffle your graveyard into your library\b)|\bland cards? (is|are) put into your graveyard from anywhere\b|\bcreature cards from graveyards\b/],
    // blink payoffs: the card's own enter trigger
    ["blink", /\bwhen ~ enters\b|\bentering( the battlefield)? causes a triggered ability\b/],
    // landfall payoffs
    // cycle 44 (tester run: Field of the Dead tied in at 13 in a lands deck): "~ or another land you control enters"
    ["landfall", /\bwhenever (a land|one or more lands) (you control )?enters?\b|\bwhenever (~ or )?(another|one or more other) lands? (you control )?enters?\b|\blandfall\b|\ba land entering\b/],
    // cycle 90: "whenever a Forest / Swamp / Gate you control enters" (Necklace of Girion, Dread Presence, Guild Summit)
    ["landfall", /\bwhenever (a|an|one or more|another) (forest|island|plains|swamp|mountain|desert|gate|cave|town)s? (you control )?enters?\b/],
    // cycle 11 payoffs
    ["dungeon", /\broom abilit(y|ies)\b|\bcompleted? (a|that) dungeon\b|\bdungeons? you own\b/],
    ["oppdraw", /\bwhenever (an opponent|a player) draws\b/],
    ["oppdraw", /\bif an opponent would draw\b|\bwhenever enchanted player draws\b/], // cycle 90: Notion Thief, Curse of Fool's Wisdom
    // cycle 25: payoffs for opponents' milled cards and full graveyards
    ["oppmill", /\bwhenever (a player|an opponent|one or more opponents) mills?\b|\bcards? (are|is) milled\b|\b(if|whenever) an opponent would mill\b|\bcards? in (target|each|an|that) (opponent's|player's) graveyard\b|\bcards? in (your )?opponents' graveyards\b|\bwhenever (a|one or more) (creature )?cards? (is|are) put into an opponent's graveyard from (anywhere|(their|a) library)\b|\bno cards in (their|his or her) library\b/],
    ["drawing", /\bwhenever you draw (a|your second|one or more) cards?\b/],
    ["oppsac", /\bwhenever (an opponent|a player|one or more opponents) (sacrifices|discards)\b/],
    ["burn", /\bnoncombat damage\b|\bif a source you control would deal damage\b|\bwould deal damage to an opponent\b|\bwhenever an opponent is dealt damage\b|\bwhenever (a|another) (red )?source you control deals damage\b/],
    ["targets", /\bbecomes the target of a spell or ability you control\b|\bcommit a crime\b|\bcounters? on (a |one or more )?(creatures?|permanents?) you don't control\b/],
    ["exile", /\b(plays? a land|casts? a spell|cast spells?|play lands?) from exile\b|\bspells? you cast from exile\b|\bspells you cast but don't own\b|\bwhenever you cast a spell from anywhere other than your hand\b/],
    // cycle 90: playing cards from exile (Prosper, Klaw), "if ~ was cast from exile" (Delayed Blast Fireball), foretell payoffs
    ["exile", /\bplays? (a card|cards) from exile\b|(?<!being |~ is |\bit is )\bcast from exile\b|\bwhenever you foretell\b|\bforetold cards?\b/],
    ["etb", /\bwhenever (a|an|another|one or more)( other)?( nontoken)? creatures?( you control)? enters?\b|\b(creature|permanent) entering( the battlefield)? causes a triggered ability\b/],
    ["poison", /\bproliferate\b|\bcorrupted\b|\bpoison counters\b|\binfect\b|\btoxic \d/], // cycle 45 (tester run, Atraxa poison)
    ["walkers", /\bwould put one or more counters on a permanent you control\b|\bplaneswalkers? you control\b|\bloyalty abilit(y|ies)\b|\bproliferate\b|\bplaneswalker (cards?|spells?)\b|\bplaneswalkers' loyalty\b/], // cycle 45: Deploy the Gatewatch
    ["enchantments", /\bwhenever you cast an? enchantment spell\b|\benchantments? you control\b|\bfor each enchantment\b|\bconstellation\b|\bwhenever an(other)? enchantment (you control )?enters\b/],
    ["xspells", /\bwith \{x\} in (its|their) mana costs?\b|\bspells? with \{x\}\b/],
    ["devotion", /\bdevotion to (white|blue|black|red|green|that color|the chosen color)\b|\byour devotion\b/],
    ["drain", /\bwhenever (one or more opponents|one or more players) each lose (exactly )?(\d+|one) or more life\b|\bwhenever (one or more opponents|one or more players) each lose (exactly )?(\d+|one) life\b|\bwhenever (an opponent|a player|one or more opponents|each opponent) loses? (\d+ or more )?life\b|\bwhenever an opponent is dealt damage or loses life\b|\bif an opponent lost (\d+ or more )?life\b|\bif (a|an|any) (player|opponent) lost (\d+ or more )?life this turn\b/], // cycle 45: Y'shtola
    // cycle 90 (plan review: Teysa, Opulent Oligarch, Reaper's Scythe, Neheb, the Eternal, Florian): counting the players
    // who lost life this turn, or the life opponents lost this turn
    ["drain", /\b(players?|opponents?) who lost life this turn\b|\blife (your opponents|opponents|they) (have )?lost this turn\b/],
    ["lifeloss", /\blife you('ve)? lost this turn\b|\bwhenever you lose life\b|\bif you('ve)? lost life\b/],
    // cycle 18: speed goes up when an opponent loses life during your turn (The Speed Demon)
    ["drain", /\bstart your engines\b|\bmax speed\b/],
    // cycle 18: defenders (Arcades, the Strategist) and colorless spells (Kozilek's Eldrazi)
    ["defender", /\bcreatures you control with power (or toughness )?\d or less\b[^.]*\bcan't be blocked\b|\bcan't block creatures with power \d or less\b|\bcreatures with power [3-9] or greater (don't untap|can't attack)\b|\b(destroy all creatures|creatures) with power [3-9] or greater\b|\btotal power \d or less\b/],
    ["defender", /\b(creatures?|each creature|walls?) (you control )?with defender\b|\bas though (it|they) didn't have defender\b/], // cycle 43: toughness damage moved to "tough"
    ["colorless", /\bcolorless (spells?|creatures?|permanents?)\b|\bwhenever you tap a permanent for \{c\}|\bpermanents? that'?s? one or more colors\b|\bpermanents? they control that are one or more colors\b/],
    ["instant", /\bwhenever you cast a spell (while|during)\b|\bwhenever you cast a spell during an opponent's turn\b/],
    ["enchantments", /\benchantment cards? (from|in) your graveyard\b|\benchantment spells? you cast\b/],
    ["enchantments", /\benchantment cards?\b|\benchantment creatures? you control\b|\bshrines? you control\b|\bnumber of shrines\b/], // cycle 90: Enlightened Tutor, Shrines
    ["artifacts", /\bartifact cards?\b|\bartifact spells? you cast\b/],
    // cycle 90: Treasure, Food, Clue and other artifact-token payoffs (Goldspan Dragon, Professional Face-Breaker, Gilded Goose,
    // Nuka-Cola Vending Machine) and artifact-token replacement (Academy Manufactor, Xorn)
    ["artifacts", /\b(treasures|foods|clues|thopters|servos|powerstones|blood tokens|maps|junk tokens|incubator tokens) you control\b|\bsacrifice (a|an|x|two|three|one or more|another) (treasures?|foods?|clues?|blood tokens?|maps?|powerstones?)\b|\bwhenever you sacrifice (a|an|another|one or more) (treasures?|foods?|clues?|blood tokens?|maps?)\b|\bwhenever (a|an|one or more) (treasures?|foods?|clues?)( tokens?)? (you control )?(is|are) put into a graveyard\b|\bif (you|an effect) would create (a|an|one or more) ([a-z]+, )*(or )?(clue|food|treasure|artifact|blood|map)\b|\b(clue|food|treasure|artifact) tokens? would be created\b/],
    ["artifacts", /\bhistoric spells?\b|(?<!\btarget (nonland )?)\bhistoric permanents?\b/], // cycle 90: historic payoffs (Jhoira's Familiar), not "target historic permanent"
    // cycle 12 payoffs
    ["ring", /\bwhenever the ring tempts you\b|\bring-bearer\b/],
    ["army", /\barm(y|ies) you control\b|\bwhenever you amass\b/],
    ["monarch", /\bmonarch\b/],
    ["deter", /\byou become the monarch\b|\bwhenever (an opponent|a player) attacks (another one of your opponents|one of your opponents|a player other than you)\b|\bgoaded\b/],
    ["tap", /\bbecomes? tapped\b/],
    ["bigspell", /\bat least (\w+) mana (was )?spent\b|\b(four|five|six|\d+) or more mana (was )?spent\b|\bif (four|five|six|seven|\d+) or more mana was spent\b|\bamount of mana spent to cast (it|that spell)\b|\bwhere x is (that spell's|the) mana value( of that spell)?\b/],
    // cycle 42: pays off copies of one card (Mirror Box, Thrumming Stone, Locket of Yesterdays, Echoing Return, Relentless Rats)
    ["samename", /\bwith the same name as\b|\bcards? with the same name\b|\bripple \d\b|\bother (creatures?|cards?) (you control )?named ~|\bcreatures? you control named ~/],
    // cycle 43 (Kutzil, Malamet Exemplar): pays off creatures bigger than their base size
    ["pump", /\bpower greater than (its|their) base power\b|\btoughness greater than (its|their) base toughness\b|\bcreatures with power less than ~'s power can't block\b|\battacks with another creature with greater power\b/],
    ["counters", /\bpower greater than (its|their) base power\b/], // cycle 43: a +1/+1 counter does it
    // cycle 43 (agent "sweep": Theoden's "another Human you control enters" tied in to nothing): a trigger that names
    // a creature type pays off like the "creature" one
    ["evoke", /\b(gain|have|has) evoke\b/], // cycle 46 (tester run 29, Ashling)
    ["attacked", /\bcreature attacking causes a triggered ability\b/], // cycle 46 (wave 5 Isshin)
    ["bodies", TYPED("enters?")],
    ["etb", TYPED("enters?")],
    ["deaths", TYPED("(dies|die)")],
    ["attacks", TYPED("attacks?")],
    // cycle 42 (Beast Whisperer in Sidisi's creature deck): pays off casting creature spells
    ["crspell", /\bwhenever you cast (a|an|your first|your second) ([a-z]+ )?creature spells?\b|\bcreature spells you cast cost \{\d+\} less\b/],
  ];

  /**
   * Plain words for the labels, used in reasons: what the card does when it
   * gives the label, when it wants it, and when it does both; `short` is
   * used after the commander's name.
   */
  CS.SYN_LABELS = {
    bodies: { g: "Makes creature tokens", w: "Pays off going wide", b: "Makes tokens and pays off going wide", short: "tokens" },
    fodder: { g: "Makes sacrifice fodder", w: "Sacrifice outlet", b: "Sacrifice outlet that makes its own fodder", short: "sacrifice" },
    deaths: { g: "Makes creatures die", w: "Pays off creatures dying", b: "Makes creatures die and pays it off", short: "death triggers" },
    attacks: { g: "Helps or rewards attacking", w: "Helps or rewards attacking", b: "Helps or rewards attacking", short: "attacking" }, // cycle 32: Reconnaissance helps, it doesn't reward
    treasure: { g: "Makes Treasure", w: "Uses Treasure", b: "Makes and uses Treasure", short: "Treasure" },
    artifacts: { g: "Is or makes an artifact", w: "Pays off artifacts", b: "Artifact that pays off artifacts", short: "artifacts" },
    counters: { g: "Adds +1/+1 counters", w: "Uses +1/+1 counters", b: "Adds and uses +1/+1 counters", short: "+1/+1 counters" },
    lifegain: { g: "Gains life", w: "Pays off life gain", b: "Gains life and pays it off", short: "life gain" },
    graveyard: { g: "Fills your graveyard", w: "Uses your graveyard", b: "Fills and uses your graveyard", short: "graveyard" },
    blink: { g: "Blinks creatures", w: "Has an enter trigger", b: "Blinks and has an enter trigger", short: "blink" },
    landfall: { g: "Puts extra lands out", w: "Pays off lands entering", b: "Ramps lands and pays it off", short: "landfall" },
    gear: { g: "Equipment or Aura", w: "Pays off Equipment and Auras", b: "Equipment payoff", short: "Equipment" },
    spells: { g: "Instant or sorcery", w: "Pays off instants and sorceries", b: "Spell payoff", short: "spells" },
    facedown: { g: "Puts cards face down", w: "Turns face-down cards up or pays them off", b: "Puts cards face down and pays it off", short: "face-down cards" },
    top: { g: "Sets up the top of your library", w: "Uses the top of your library", b: "Sets up and uses the top of your library", short: "top of library" },
    big: { g: "Big card worth putting into play for free", w: "Puts cards into play without paying for them", b: "Big card that also cheats others into play", short: "big cards for free" },
    landyard: { g: "Puts lands in your graveyard", w: "Uses lands from your graveyard", b: "Puts lands in your graveyard and uses them", short: "lands in your graveyard" },
    landhand: { g: "Gets land cards into your hand", w: "Wants land cards in hand to discard", b: "Gets lands into your hand and uses them", short: "lands in hand" },
    discard: { g: "Discards cards", w: "Pays off discarding", b: "Discards and pays it off", short: "discarding" },
    color: { g: "Changes what color things are", w: "Cares about a color", b: "Changes colors and cares about them", short: "color tricks" },
    protect: { g: "Protects your creatures", w: "Needs a creature to stay on the battlefield", b: "Protects creatures and needs them", short: "protecting a key creature" },
    stax: { g: "Taxes or slows opponents", w: "Taxes or slows opponents", b: "Taxes or slows opponents", short: "taxing opponents" },
    // cycle 20 (from Scryfall Tagger): pile-on labels like stax, each card both gives and wants them
    hug: { g: "Helps every player (group hug)", w: "Helps every player (group hug)", b: "Helps every player (group hug)", short: "group hug" },
    oppmill: { g: "Mills opponents", w: "Mills opponents", b: "Mills opponents", short: "milling opponents" },
    theft: { g: "Plays or takes opponents' cards", w: "Plays or takes opponents' cards", b: "Plays or takes opponents' cards", short: "playing opponents' cards" },
    oneturn: { g: "Does something when it enters, attacks or dies", w: "Gives creatures one turn (blitz or dash)", b: "One-turn creature that pays off", short: "one-turn creatures" },
    cast: { g: "A big creature your commander helps you cast", w: "Helps you cast big creatures", b: "Helps cast big creatures, and is one", short: "big creature spells" },
    animate: { g: "A big artifact or enchantment your commander animates", w: "Turns big artifacts or enchantments into creatures", b: "Animates big permanents, and is one", short: "big artifacts and enchantments" },
    dungeon: { g: "Ventures into the dungeon", w: "Pays off dungeons", b: "Ventures and pays off dungeons", short: "dungeons" },
    oppdraw: { g: "Makes opponents draw", w: "Punishes or taxes opponents' draws", b: "Makes opponents draw and pays it off", short: "opponents drawing" },
    drawing: { g: "Draws cards", w: "Pays off drawing cards", b: "Draws cards and pays it off", short: "drawing cards" },
    oppsac: { g: "Makes opponents sacrifice or discard", w: "Pays off opponents sacrificing or discarding", b: "Makes opponents sacrifice or discard and pays it off", short: "opponents sacrificing or discarding" },
    burn: { g: "Deals damage to opponents", w: "Boosts noncombat damage", b: "Deals and boosts damage", short: "noncombat damage" },
    targets: { g: "Targets things", w: "Pays off targeting opponents' things", b: "Targets and pays it off", short: "targeting opponents' things" },
    exile: { g: "Lets you play cards from exile", w: "Pays off casting from exile", b: "Casts from exile and pays it off", short: "casting from exile" },
    etb: { g: "A creature", w: "Pays off creatures entering", b: "A creature that pays off creatures entering", short: "creatures entering" },
    walkers: { g: "A planeswalker", w: "Pays off planeswalkers", b: "Planeswalker payoff", short: "planeswalkers" },
    enchantments: { g: "An enchantment", w: "Pays off enchantments", b: "Enchantment that pays off enchantments", short: "enchantments" },
    sagas: { g: "A Saga", w: "Pays off Sagas", b: "Saga payoff", short: "Sagas" },
    xspells: { g: "A spell with X in its cost", w: "Pays off X spells", b: "X spell payoff", short: "X spells" },
    devotion: { g: "Adds devotion (two or more pips of one color)", w: "Counts devotion", b: "Adds and counts devotion", short: "devotion" },
    drain: { g: "Makes opponents lose life", w: "Pays off opponents losing life", b: "Drains and pays it off", short: "draining opponents" },
    lifeloss: { g: "Costs you life", w: "Pays off losing life", b: "Costs life and pays it off", short: "paying life" },
    instant: { g: "Can be cast at instant speed", w: "Pays off spells cast at the right moment", b: "Instant-speed payoff", short: "instant-speed spells" },

    ring: { g: "Makes the Ring tempt you", w: "Pays off the Ring tempting you", b: "Tempts you and pays it off", short: "the Ring" },
    army: { g: "Amasses (grows an Army)", w: "Pays off Armies", b: "Amasses and pays off Armies", short: "Armies" },
    monarch: { g: "Makes you the monarch", w: "Pays off being the monarch", b: "Monarch card", short: "the monarch" },
    deter: { g: "Keeps attackers off you (goad, attack taxes, damage reflection)", w: "Wants opponents attacking someone else", b: "Keeps attackers off you and pays it off", short: "keeping attackers away" },
    tap: { g: "Taps your creatures (crew, station, tap abilities)", w: "Pays off your creatures becoming tapped", b: "Taps creatures and pays it off", short: "tapping your creatures" },
    bigspell: { g: "A noncreature spell costing 4 or more (or X)", w: "Pays off spells with 4 or more mana spent", b: "Big spell payoff", short: "big noncreature spells" },

    evasion: { g: "Hard to block, or makes attackers hard to block", w: "Pays off creatures connecting (combat damage, ninjutsu)", b: "Evasive creature with a combat-damage payoff", short: "evasive attackers" },
    noncreature: { g: "A noncreature spell", w: "Pays off noncreature spells", b: "Noncreature spell that pays off noncreature spells", short: "noncreature spells" }, // cycle 23
    copyab: { g: "Copies or doubles abilities", w: "Has abilities worth copying", b: "Copies abilities and has its own", short: "copying abilities" },
    untap: { g: "Untaps your artifacts or other permanents", w: "Has a tap ability worth untapping", b: "Untaps and has a tap ability", short: "untapping" },
    // cycle 16 synergy audit (10 hand-mapped decks; Nelly Borca and Land Tax notes)
    untapc: { g: "Untaps your creatures", w: "A creature with a tap ability worth untapping", b: "Untaps creatures and has a tap ability", short: "untapping creatures" },
    dietrig: { g: "Has a death trigger", w: "Doubles death triggers (each one happens twice)", b: "Doubles death triggers and has one", short: "doubling death triggers" },
    combats: { g: "Gives an extra combat", w: "Pays off extra combats", b: "Gives and pays off extra combats", short: "extra combats" }, // cycle 43
    forced: { g: "Makes opponents' creatures attack (goad, forced attacks)", w: "Pays off opponents' creatures attacking each other", b: "Forces attacks and pays them off", short: "forcing opponents to attack" },
    defender: { g: "A creature with defender", w: "Pays off defenders (draws, attacks using toughness, or helps low-power creatures)", b: "Defender that pays off defenders", short: "defenders" },
    colorless: { g: "A colorless spell", w: "Pays off colorless spells", b: "Colorless spell that pays off colorless spells", short: "colorless spells" },
    lowlands: { g: "Sacrifices or returns your own lands", w: "Better while an opponent has more lands than you", b: "Keeps your land count low and pays it off", short: "staying behind on lands" },
    // cycle 19 (Rayami and Elsha decks)
    keywords: { g: "A creature with combat keywords (flying, deathtouch, hexproof...)", w: "Borrows keywords from other creatures", b: "Has keywords and borrows more", short: "borrowed keywords" },
    // cycle 42
    samename: { g: "A deck can run any number of copies", w: "Pays off copies of one card", b: "Runs as many copies as you like and pays them off", short: "copies of one card" },
    crspell: { g: "A creature spell", w: "Pays off casting creature spells", b: "A creature spell that pays off casting creature spells", short: "creature spells" },
    tough: { g: "High toughness, or raises toughness", w: "Deals damage with toughness", b: "High toughness and pays it off", short: "high toughness" }, // cycle 43
    small: { g: "A small creature (or makes every creature small)", w: "Pays off or locks out small creatures", b: "Small creature that pays off small creatures", short: "small creatures" }, // cycle 43
    pump: { g: "Pumps your team (anthem, lord or counters on each)", w: "Wants your creatures bigger than their base size", b: "Pumps the team and pays it off", short: "pumping your team" }, // cycle 43
    heroic: { g: "A spell that targets your creature (pump or protection)", w: "Pays off spells that target your creatures", b: "Targets your creatures and pays it off", short: "spells that target your creatures" },
  };

  /**
   * "Makes creature tokens \u00b7 15 cards use it" and the like. Cycle 51 (full-sentence reasons read as too long):
   * every reason is a few short tags joined by CS.DOT.
   */
  CS.DOT = " \u00b7 ";

  /**
   * Cycle 83 (Dec 10: labels read better capitalized): a label in title
   * case, for buttons, tabs, headings, chips and badges (never for reasons or sentences). Short joining words stay
   * small after the first word; a word with a capital inside it ("EDHREC", "McGee") is left as it is.
   */
  var TC_MINOR = { a: 1, an: 1, the: 1, and: 1, or: 1, nor: 1, but: 1, for: 1, of: 1, in: 1, on: 1, to: 1, with: 1, by: 1, at: 1, as: 1, vs: 1, per: 1 };
  CS.titleCase = function (s) {
    var k = 0;
    return String(s == null ? "" : s).replace(/[A-Za-z][A-Za-z'\u2019]*/g, function (w) {
      var first = k++ === 0;
      if (/[A-Z]/.test(w.slice(1))) return w;
      if (!first && TC_MINOR[w.toLowerCase()]) return w.toLowerCase();
      return w.charAt(0).toUpperCase() + w.slice(1);
    });
  };
  CS.reasonFor = function (label, link) {
    var lab = CS.SYN_LABELS[label];
    var n = link.n;
    var cards = n === 1 ? "1 card" : n + " cards";
    if (label === "attacks") return "Helps or rewards attacking" + CS.DOT + n + " more in deck";
    if (label === "stax") return "Taxes or slows opponents" + CS.DOT + n + " more in deck";
    if (label === "hug" || label === "oppmill" || label === "theft") return lab.g + CS.DOT + n + " more in deck";
    if (link.g && link.w) return lab.b + CS.DOT + "ties in with " + cards;
    if (link.g) return lab.g + CS.DOT + cards + (n === 1 ? " uses" : " use") + " it";
    return lab.w + CS.DOT + cards + (n === 1 ? " feeds" : " feed") + " it";
  };

  /**
   * Roles a deck needs a few of, with rough targets (a common rule of
   * thumb, not a law): ramp 10, card draw 10, removal 8, board wipes 3,
   * tutors 2, protection 3.
   */
  // cycle 42: keywords a deck can be built around ("creatures you control with deathtouch")
  var KW_MATTERS = ["deathtouch", "flying", "lifelink", "trample", "first strike", "double strike", "menace", "vigilance", "haste", "reach"];
  KW_MATTERS.forEach(function (k) {
    CS.SYN_LABELS["kw" + k.replace(/ /g, "")] = {
      g: "Has or gives " + k,
      w: "Pays off creatures with " + k,
      b: "Has " + k + " and pays it off",
      short: k + " creatures",
    };
  });

  // cycle 45 (EDHREC tester run): big power (Kiora), poison (Atraxa), legends (Jodah), sacrificing lands (Hearthhull),
  // and noncreature spells of mana value N+ (Y'shtola)
  CS.SYN_LABELS.bigp = { g: "A creature with 4 or more power", w: "Pays off creatures with big power", b: "Big creature that pays off big creatures", short: "big-power creatures" };
  CS.SYN_LABELS.poison = { g: "Poison, infect or toxic", w: "Pays off poison counters", b: "Poison source that pays off poison", short: "poison" };
  CS.SYN_LABELS.legend = { g: "A legendary card", w: "Pays off legendary spells and creatures", b: "A legendary card that pays off legends", short: "legendary cards" };
  CS.SYN_LABELS.evoke = { g: "Can be evoked (cast cheap, then sacrificed)", w: "Gives evoke", b: "Evoke card that gives evoke", short: "evoke" }; // cycle 46
  CS.SYN_LABELS.attacked = { g: "Triggers when you're attacked", w: "Doubles triggers from attacks, yours or theirs", b: "Triggers on attacks and doubles them", short: "triggers when you're attacked" }; // cycle 46
  CS.SYN_LABELS.actcost = { g: "Makes activated abilities cheaper", w: "Has abilities worth activating again and again", b: "Cheapens activated abilities and has some", short: "activated abilities" }; // cycle 46
  CS.SYN_LABELS.landsac = { g: "Sacrifices lands", w: "Pays off sacrificing lands", b: "Sacrifices lands and pays it off", short: "sacrificing lands" };
  [2, 3, 4, 5, 6, 7].forEach(function (n) {
    CS.SYN_LABELS["nc" + n] = {
      g: "A noncreature spell with mana value " + n + " or more",
      w: "Pays off noncreature spells with mana value " + n + " or more",
      b: "A noncreature spell with mana value " + n + "+ that pays them off",
      short: "noncreature spells of mana value " + n + "+",
    };
  });
  CS.SYN_ROLES = [
    { key: "ramp", label: "Ramp", target: 10, re: new RegExp("\\{t\\}[^:]*: add \\{|\\badd (one|two|three) mana\\b|\\badd \\{[wubrgc]\\}|\\badds? an additional (one )?(mana|\\{)|\\badds? (one|two) additional mana\\b|\\bsearch your library for [^.]*\\b" + LAND_WORD + " cards?\\b[^.]*battlefield|\\bcreate (a|two|x|that many) ([a-z]+ token or a )?treasure|\\bplay (an|up to (two|three)|two|three) additional lands?\\b|\\bput (a|up to (one|two)) (basic )?land cards? from your hand onto the battlefield\\b|\\bspells you cast cost \\{\\d+\\} less\\b|\\badd x mana\\b|\\beach spell you cast that'?s [^.]*\\bcosts \\{\\d+\\} less\\b") },
    // cycle 44 (tester run: Tireless Tracker): investigate is card draw (a Clue); "its controller investigates" isn't yours
    { key: "draw", label: "Card draw", target: 10, re: /\binvestigate\b|\bdraws? (a|an|one|two|three|four|five|six|seven|x|that many|\d+) cards?\b|\bdraws? (an|one|two|three|x|\d+) additional cards?\b|\bdraw cards equal\b|\bexile the top [^.]*\. (until [^.]*, )?you may play\b|\bat the beginning of your upkeep\b[^.]*\bsearch your library for up to (two|three) basic land cards\b[^.]*\binto your hand\b/ },
    // cycle 44 (tester run): bite and fight spells (Ram Through, Rabid Bite), divided damage (Fire // Ice, Electrolyze)
    // and Auras that stop a creature from attacking or blocking (Pacifism) are removal too
    { key: "removal", label: "Removal", target: 8, re: /\bdeals? damage equal to (its|his|her|their|that creature's) (power|toughness) to (up to one )?(another )?target (creature|planeswalker)|\bfights? (up to one )?(another )?target (creature|planeswalker)\b|\bdeals? (\d+|x) damage divided as you choose among\b|\benchanted creature can't attack or block\b|\b(destroy|exile) (up to (one|two) )?target ((white|blue|black|red|green|multicolored|monocolored|nonland|nontoken|tapped|nonartifact|noncreature|non[a-z]+) )*(creature|artifact|enchantment|planeswalker|permanent|nonland|attacking)(?! cards?\b)(?!s?,? (and\/or [a-z]+s? )?(you|that you) (control|own))(?! if it'?s (white|blue|black|red|green)\b)|-1\/-1 counters? on (up to (one|two) )?target creature|\b(destroy|exile) each (nonland )?permanents? with the most votes\b|\beach (player|opponent) (sacrifices|exiles) (a|an|one) (creature|nonland permanent|attacking creature)\b|\bthe owner of target (nonland )?permanent shuffles it into\b|\bdeals? (\d+|x) damage to (any target|target (creature|attacking|blocking))|\bdeals? (that much )?damage to (up to one )?(another )?target (creature|planeswalker)(?! you control)( or planeswalker)? equal to\b|\btarget creature (an opponent controls )?gets -|\btarget creature gets -x\/-x|\breturn (up to (one|two) )?target (creature|nonland permanent|permanent|artifact|enchantment|planeswalker)s?( or [a-z]+)?( an opponent controls| you don't control)? to (its|their) owner('s|s'|s)? hands?\b/ },
    { key: "wipes", label: "Board wipes", target: 3, re: /\b(destroy|exile) all (other )?((tapped|untapped|attacking|non-[a-z]+|non[a-z]+) )?(creatures|nonland permanents|nontoken|artifacts|enchantments|permanents)|\beach creature gets -|\ball creatures get -|\bdamage to each creature\b|\bsacrifices? all (other )?creatures\b|\beach player sacrifices (x|\d+|ten|twenty|[a-z]*teen) creatures\b|\bairbend all (other )?creatures\b|\bthen sacrifices the rest\b|\breturn (all|each) (other )?(creatures?|nonland permanents?)[^.]*to (their|its) owners?('s|s'|s)? hands?\b/ },
    { key: "tutors", label: "Tutors", target: 2, re: new RegExp("\\bsearch your library for (a|an|up to (one|two)) (?!cards? named\\b)(?![^.]*\\b" + LAND_WORD + "\\b)[^.]*\\bcards?\\b" +
      // cycle 18 (Starfield Shepherd: "a basic Plains card or a creature card with mana value 1 or less"; Finale of Devastation; Demonic Consultation)
      "|\\bsearch your library for [^.]*\\b(or|and/or) (a|an) ([a-z0-9]+ )*(creature|artifact|enchantment|instant|sorcery|planeswalker|equipment|aura|legendary|nonland) cards?\\b" +
      "|\\bsearch your library and/or graveyard for (a|an|up to one)\\b(?! cards? named\\b)|\\buntil you reveal (a card with the chosen name|the named card)\\b" +
      "|\\btransmute\\b|\\bsearch your library for (a|an) (nonbasic )?land card\\b|\\bsearch your library for (a|an) ([a-z0-9]+ )*(creature|artifact|enchantment|instant|sorcery|planeswalker|equipment|aura) card[^.]*\\bor (a|an)\\b") },
    { key: "protection", label: "Protection", target: 3, re: /\b(creatures|permanents) you control (gain|have|get)[^.]*\b(indestructible|hexproof|shroud|protection)\b|\byour opponents can't cast spells\b|\b(each opponent|opponents) can't cast spells (during your turn|this turn)\b|\bequipped creature has[^.]*\b(shroud|hexproof|indestructible|protection)\b|\btarget (creature|permanent|artifact or creature)( you control)? (becomes [^.]*and )?gains?[^.]*\b(indestructible|hexproof|protection)\b|\ball creatures gain protection\b|\b(enchanted|equipped) creature (gets [^.]*and )?has [^.]*\b(shroud|hexproof|indestructible|protection)\b|\bprevent all combat damage\b|\bphases? out\b|\btarget (creature|permanent)( you control)? gains? shroud\b|\byou (have|gain) (hexproof|shroud|protection)\b|\b(change (the|a) target of|choose new targets for) target spell\b|\bexile (any number of )?target spells?\b|\bcounter target (noncreature |creature |instant |sorcery |instant or sorcery |activated or triggered |activated |triggered )?(spell|ability)\b|\breturn target spell to its owner's hand\b|\bspells you (cast|control) can't be countered\b|\b(have|has|gains?) ward\b/ },
  ];

  /**
   * Cycle 44 (tester run; cycle 42's pick): role targets from the commander's own EDHREC decks. Each card on the
   * page counts toward its roles by how many of the commander's decks run it (inclusion). The page lists most of
   * what those decks run, not all of it, so the sums are scaled up to a whole deck's nonland cards (at most 2x).
   * `edhrecMap`: CS.edhrecById; `cardInfo`: slim cards by id; `o.lands`: the page's average land count, if known.
   * Returns {ramp: n, draw: n, ...}, or null when the page is too thin to say (then the fixed targets stand).
   */
  CS.edhrecRoleTargets = function (edhrecMap, cardInfo, o) {
    var opts = o || {};
    var sums = {}, frozen = {};
    function add(row, t, share) {
      Object.keys(t.roles).forEach(function (r) {
        if (r === "removal" && t.roles.wipes) return;
        row[r] = (row[r] || 0) + share;
      });
    }
    var total = 0;
    var n = 0;
    Object.keys(edhrecMap || {}).forEach(function (id) {
      var e = edhrecMap[id];
      var s = cardInfo && cardInfo[id];
      if (!e || !s || e.onEdhrec === false || !(e.inclusion > 0)) return;
      // The trained model also consumes page role counts. Keep those features
      // on its original definitions while the deck meter uses current rules.
      var t = CS.cardTraits(opts.blendV1 ? CS.blendV1Card(s) : s);
      if (t.land) return;
      n++;
      total += e.inclusion;
      add(sums, t, e.inclusion);
      if (!opts.blendV1) {
        var feature = CS.blendV1Card(s);
        add(frozen, feature === s ? t : CS.cardTraits(feature), e.inclusion);
      }
    });
    if (n < 40 || total < 20) return null;
    var lands = typeof opts.lands === "number" && opts.lands >= 25 && opts.lands <= 45 ? opts.lands : 37;
    var scale = Math.min(2, Math.max(1, (99 - lands) / total));
    function targets(row) {
      var out = {};
      CS.SYN_ROLES.forEach(function (r) {
        out[r.key] = Math.max(1, Math.round((row[r.key] || 0) * scale));
      });
      return out;
    }
    var current = targets(sums);
    if (!opts.blendV1) trainedPageTargets.set(current, targets(frozen));
    return current;
  };

  // A new page read has a new target object. No deck, mutable traits or card
  // details survive here after the corresponding targets leave the profile.
  var trainedPageTargets = new WeakMap();
  CS.trainedTargets = function (current) {
    return current && trainedPageTargets.get(current);
  };

  /** Cycle 44: the usual count for a role, from the commander's own decks when known, else the fixed rule of thumb. */
  CS.roleTarget = function (profile, key) {
    var t = profile && profile.roleTargets && profile.roleTargets[key];
    if (typeof t === "number" && t > 0) return t;
    for (var i = 0; i < CS.SYN_ROLES.length; i++) if (CS.SYN_ROLES[i].key === key) return CS.SYN_ROLES[i].target;
    return 0;
  };

  var COLOR_WORD = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
  var BASIC_COLOR = { plains: "W", island: "U", swamp: "B", mountain: "R", forest: "G" };
  /**
   * Cycle 44 (tester run: Jet and Pearl Medallion, off-color fetch lands, Urborg and Farseek offered to decks that
   * can't use them): why a card's job needs colors or basic land types outside `colors`, or null. Reads a cost
   * reducer for one color, a search for basic land types, and a land that adds a basic land type to every land.
   * Takes a Scryfall card or a slim card.
   */
  CS.offColorJob = function (card, colors) {
    if (!card || !Array.isArray(colors)) return null;
    var has = function (c) {
      return colors.indexOf(c) !== -1;
    };
    var t = card.oracle_text != null ? card.oracle_text : card.oracle != null ? card.oracle : card.text;
    if (t == null && Array.isArray(card.card_faces))
      t = card.card_faces.map(function (f) {
        return f.oracle_text || "";
      }).join("\n");
    t = String(t || "").toLowerCase();
    var cheap = /\b(white|blue|black|red|green) spells you cast cost\b/.exec(t);
    if (cheap && !has(COLOR_WORD[cheap[1]])) return "makes " + cheap[1] + " spells cheaper";
    var find = /\bsearch your library for an? ((plains|island|swamp|mountain|forest)(,? (or )?(plains|island|swamp|mountain|forest))*) card/.exec(t);
    if (find) {
      var kinds = find[1].match(/plains|island|swamp|mountain|forest/g) || [];
      if (!kinds.some(function (k) {
        return has(BASIC_COLOR[k]);
      })) return "finds " + find[1] + " cards";
    }
    // cycle 45 (tester run, Giada: Mana Confluence and City of Brass offered to mono-white)
    if (colors.length === 1) {
      var tl1 = String(card.type_line != null ? card.type_line : card.typeLine || "").toLowerCase();
      if (/\bland\b/.test(tl1) && !/\bcreature\b/.test(tl1) && /\badd one mana of any color\b/.test(t) && /\bpay 1 life\b|\bdeals 1 damage to you\b/.test(t))
        return "only fixes colors a one-color deck doesn't need";
      if (/\blands you control have "\{t\}: add one mana of any color/.test(t)) return "only fixes colors a one-color deck doesn't need";
    }
    var every = /\beach land is an? (plains|island|swamp|mountain|forest) in addition\b/.exec(t);
    if (every && !has(BASIC_COLOR[every[1]])) return "makes every land a " + every[1];
    return null;
  };

  /**
   * The part of a card's text (reminder text already removed) that counts
   * as ramp: Treasure only when it comes every turn or with each land
   * (not one-off, on a death or a hit, or for another player); not an
   * altar's "sacrifice a creature: add" (a sacrifice outlet); not a land
   * search that sacrifices a land first (Crop Rotation swaps, it doesn't ramp).
   */
  CS.rampText = function (bare) {
    var t = String(bare || "").replace(/[^.]*\btreasures?\b[^.]*/g, function (s) {
      var steady = /\bat the beginning of\b|\bwhenever (a|one or more) lands?\b|\blandfall\b/.test(s);
      var forOthers = /\b(its controller|each opponent|target (player|opponent)|that player)\b/.test(s);
      return steady && !forOthers ? s : "";
    });
    t = t.replace(/\bsacrifice (a|an|another) (creature|artifact|permanent|nonland permanent)[^:.]*: add\b[^.]*/g, "");
    // cycle 44 (tester run): Scapeshift swaps any number of lands, it doesn't ramp
    if (/\bsacrifice (an?|any number of|x) lands?\b/.test(t) && !/\bsearch your library for up to (two|three)\b/.test(t))
      t = t.replace(/[^.]*\bsearch your library for\b[^.]*/g, "");
    return t;
  };

  var COMMON_TYPES = { human: true }; // too common to count as a tribe
  // cycle 90: a creature type's plural as Oracle text spells it (Mice, Heroes, Allies, Fungi, Octopuses)
  var KIN_IRREG = { hero: "heroes", mouse: "mice", fungus: "fungi", pegasus: "pegasi", child: "children", ox: "oxen", cyclops: "cyclopes", homunculus: "homunculi" };
  function kinPlural(t) {
    if (KIN_IRREG[t]) return KIN_IRREG[t];
    if (/(f|fe)$/.test(t)) return t.replace(/fe?$/, "ves");
    if (/(s|x|ch|sh)$/.test(t)) return t + "es";
    if (/[^aeiou]y$/.test(t)) return t.replace(/y$/, "ies");
    return t + "s";
  }
  // cycle 90: kindred support, a card that works with whatever type you choose (Herald's Horn, Roaming Throne, Kindred Discovery)
  var KIN_SUP = /\bchoose a creature type\b|\bcreature type of your choice\b|\bshares? a creature type\b|\bname a creature type\b/;
  // cycle 90: a member of every tribe, read on bare text: the changeling keyword on the card itself (not a token maker,
  // Black Market Connections) or "creatures you control are every creature type" (Maskwood Nexus)
  var CH_MEMBER = /(^|\n)changeling\b|(^|[^a-z])(~|creatures you control) (is|are) every creature type\b/; // review of cycle 90: Mistform Ultimus
  // review of cycle 90: a tribal hoser (Plague Engineer, Extinction, Coward // Killer) isn't kindred support, and
  // "shares a creature type with ~" (kinship: Wolf-Skull Shaman) supports only a tribe the card is in; "with it" (Shared
  // Animosity) and a quoted ability granted to a commander (Folk Hero) are about other creatures and support any tribe
  var KIN_HOSE = /\bcreatures? (of the chosen type|of the creature type of your choice|of that type)( [a-z]+){0,4} gets? -|\b(destroy|exile) all creatures (of the chosen type|of the creature type of your choice|of that type|that share a creature type)\b|\bcreatures of (the chosen type|the creature type of your choice)[^.]*\b(don't untap|can't (attack|block)|attack this turn if able|to (their|its) owner'?s'? hands?)\b|\bprotection from (creatures of )?the chosen (creature )?type\b|\ba creature of the chosen type would deal damage to you\b|\bdeals? \d+ damage to [^.]*\bshares? a creature type\b/;
  function isKinSupport(c, top) {
    var t = String(c.text || "").replace(/\([^)]*\)/g, "");
    if (!KIN_SUP.test(t) || KIN_HOSE.test(t)) return false;
    if (!/\bchoose a creature type\b|\bcreature type of your choice\b|\bname a creature type\b/.test(t) && /\bshares? a creature type with ~/.test(t.replace(/"[^"]*"/g, "")))
      return !!(top && (c.subtypes || {})[top]);
    return true;
  }

  // Labels read from the text without reminder text (the part in
  // parentheses), since morph and manifest reminders say "turn it face up"
  // and scry's says "look at the top card" on every card that has them.
  var BARE_GIVES = [
    // face-down cards: manifest, cloak, morph, disguise, "put it face down"
    ["facedown", /\bmanifest\b|\bmanifest dread\b|\bcloak\b|\b(mega)?morph\b|\bdisguise\b|\bface down\b/],
    // arranging the top of the library
    ["top", /\bscry (\d+|x)\b|\bsurveil (\d+|x)\b|\bon top of (your|its owner's|their owner's) library\b|\bput (them|those cards) back in any order\b/],
    // manifest dread puts the other card in the graveyard
    ["graveyard", /\bmanifest dread\b/],
    // lands into the graveyard: sacrificing or discarding lands (fetch lands are added below)
    // cycle 44 (tester run: Realms Uncharted): a land search that puts the rest into your graveyard
    ["landyard", /\bsearch your library for [^.]*\bland cards?\b[^\n]*\binto your graveyard\b|\bsacrifice (a|an|two|x|one or more) (lands?|forests?|plains|islands?|swamps?|mountains?)\b|\bdiscard (a|x|two|one or more) land cards?\b|\bdiscarding a land card\b/],
    // land cards into hand: Life from the Loam, Kodama's Reach, Borborygmos
    ["landhand", /\bexplores?\b/],
    ["landhand", /\bland cards?\b[^.]*\binto your hand\b|\breturn [^.]*\blands?\b[^.]*\bto (your|its owner's|their owners'|their owner's) hands?\b|\bland cards? [^.]*\bto your hand\b|\bwhenever a land is tapped for mana, return it to its owner's hand\b/],
    // discarding as a cost or an effect (Borborygmos, Mox Diamond, cycling)
    // cycle 46 (wording sweep, tester run 27 Hashaton: Troll's swampcycling, Lore Broker, Tortured Existence, Ledger Shredder):
    // any card word ("a creature card", "two artifact cards"), any amount, every typecycling, "each player discards",
    // and the keywords whose reminder text discards (connive, learn, recruit, jump-start, retrace, Blood tokens)
    ["discard", /(^|[^a-z])discard (a|an|x|one|two|three|four|five|seven|one or more|that many|any number of|up to (one|two|three|x)|all|that) ([a-z-]+ (or [a-z-]+ )?)?cards?\b|\bdiscarding (a|an|that|x) ([a-z-]+ )?cards?\b|\b[a-z]*cycling\b|\bchannel\b|\bdiscards? (their|your) hands?\b|\bdiscard all the cards in your hand\b|\beach player discards (a|an|x|two|three|their hand|all)\b|\bthen discards? (a|an|x|two|three) ([a-z-]+ )?cards?\b|\bconnives?\b|\blearn\b|\brecruit\b|\bjump-start\b|\bretrace\b|\bblood tokens?\b/],
    // cycle 90: optional and pronoun wheels (Raphael's Technique, Miss Highwater: "they draw seven cards"), each other player
    // drawing, and a player drawing off their own trigger (Horn of Greed); bare text, so gift's "they draw a card" stays out
    ["oppdraw", /\beach (other )?player may (discard [^.]*and )?draw\b|\beach other player draws\b|\b(any number of |two )?target players each draw\b|\bthey (may )?draw (two|three|four|five|six|seven|x|that many|\d+) cards\b|\b(whenever (a|an) (player|opponent)|at the beginning of each (player's|opponent's))\b[^.]*, that player draws\b|\bthe attacking player draws a card\b/],
    // color changers: Painter's Servant, Eight-and-a-Half-Tails, Distorting Lens
    ["color", /\bbecomes? (the color of your choice|the chosen color|white|blue|black|red|green|colorless)\b|\b(are|is) the chosen color\b|\bin addition to (its|their) other colors\b|\bnonland permanents you control are (white|blue|black|red|green)\b/],
  ];
  var TOP_GIVE_RE = BARE_GIVES.filter(function (g) {
    return g[0] === "top";
  })[0][1]; // cycle 74: read again without a one-time scry 1
  var BARE_WANTS = [
    ["facedown", /\bface-down (creatures?|permanents?|spells?)\b|\bturn(s|ed)? [^.]*\bface up\b|\bwhenever you (manifest|cloak)\b|\bexile (this creature|~|target (creature|permanent)[^.,]*|another target [^.,]*), then return (it|that card|them|those cards) to the battlefield\b(?! transformed)/], // cycle 90: not a card turning over
    ["top", /\b(look at|play with) the top card of your library (any time|revealed)\b|\b(play|cast) [^.,]*\bfrom the top of your library\b|\bmanifest (dread|the top card)\b|\breveal the top card of your library\b|\bmiracle\b|\breveal (that many|x) cards from the top of your library\b/],
    // cheat effects: free casting, putting a permanent card into play,
    // reanimation, and flipping a face-down card without paying for it
    // uses lands from the graveyard: Crucible, Ramunap, Life from the Loam, Splendid Reclamation
    ["landyard", /\bplay lands? from your graveyard\b|\bland cards? (from|in) your graveyard\b|\breturn [^.]*\bland cards?\b[^.]*\bgraveyard\b|\blands? in your graveyard\b/],
    // discard payoffs: Glint-Horn Buccaneer, madness
    ["discard", /\bwhenever you (discard|cycle or discard|cycle)\b|\bmadness\b|\bwhenever (a player|one or more players|an opponent or you) discards?\b|\bwhen you discard (this card|~|a [a-z]+ card this way)\b|\bmayhem\b|\b(you've |a player |you )discarded (a card|one or more cards|it|this card|cards)( this turn)?\b|\bcards? you've discarded this turn\b/], // cycle 46 (wording sweep)
    // wants land cards in hand: discarding lands as a cost or for value
    ["landhand", /\bdiscard (a|x|two|one or more) land cards?\b|\bdiscarding a land card\b|\bput a land card from your hand onto the battlefield\b/],
    // cares about colors: color hosers and color protection (with a color changer, these hit or dodge anything)
    ["color", /\b(non)?(white|blue|black|red|green|multicolored|monocolored) (source|permanent|creature|spell)s?\b|\bprotection from (white|blue|black|red|green|the color of your choice|the chosen color|each color|all colors|its colors|their colors|each of (its|their) colors)\b|\bsource of the color of your choice\b|\bof the chosen color\b|\bshares a color\b/],
    // cycle 91: an X the card sets itself, in an earlier sentence too ("where X is its power": Emergent Woodwurm, Hatchery
    // Spider), isn't paid, so "mana value X or less" isn't a cap there
    // cycle 91: a mana value one to three above another card's ("equal to 1 plus", "where X is 2 plus", "lesser mana value":
    // Birthing Pod, Kodama of the East Tree) or below it ("less than that creature's mana value": Arni Metalbrow; "less
    // than X" where X is a sacrificed artifact's: Scrap Welder) is a step, not a cheat
    ["big", /(?<!(?:this spell|~) )\bwithout paying (its|their|the) mana costs?\b|(?<!\b(they|that player|its owner|its controller|target opponent|an opponent|each opponent) )\b(put|puts|return|returns) (?![^.]*\b(mana value|power) (less than )?([0-6]\b|x\b(?<!\bwhere x is (?!(1|one|2|two|3|three) plus\b)[\s\S]*)(?![^.]*\bwhere x is\b(?! (1|one|2|two|3|three) plus\b)))(?! or (more|greater))|[^.]*\bless than or equal to ([0-6]\b|x\b(?<!\bwhere x is (?!(1|one|2|two|3|three) plus\b)[\s\S]*)(?![^.]*\bwhere x is\b(?! (1|one|2|two|3|three) plus\b)))|[^.]*\bunder (their|that player's) control\b|[^.]*\bmana value (equal to )?(1|one|2|two|3|three) (plus|greater than)\b|[^.]*\blesser mana value\b|[^.]*\bless than( or equal to)? (that|the sacrificed|the exiled|the discarded|target|enchanted|equipped)\b[^.]*?\bmana value\b)[^.]*?\b(creature|permanent|artifact|planeswalker) cards? [^.]*\b(onto|to) the battlefield\b|\breturn (from your graveyard )?to the battlefield (?![^.]*\b(mana value|power) (less than )?([0-6]\b|x\b(?<!\bwhere x is (?!(1|one|2|two|3|three) plus\b)[\s\S]*)(?![^.]*\bwhere x is\b(?! (1|one|2|two|3|three) plus\b)))(?! or (more|greater))|[^.]*\bless than or equal to ([0-6]\b|x\b(?<!\bwhere x is (?!(1|one|2|two|3|three) plus\b)[\s\S]*)(?![^.]*\bwhere x is\b(?! (1|one|2|two|3|three) plus\b)))|[^.]*\bunder (their|that player's) control\b|[^.]*\bmana value (equal to )?(1|one|2|two|3|three) (plus|greater than)\b|[^.]*\blesser mana value\b|[^.]*\bless than( or equal to)? (that|the sacrificed|the exiled|the discarded|target|enchanted|equipped)\b[^.]*?\bmana value\b)[^.]*\bcreature cards?\b|\b(creature|permanent|planeswalker) cards?\b(?![^.]*\b(mana value|power) (less than )?([0-6]\b|x\b(?<!\bwhere x is (?!(1|one|2|two|3|three) plus\b)[\s\S]*)(?![^.]*\bwhere x is\b(?! (1|one|2|two|3|three) plus\b)))(?! or (more|greater))|[^.]*\bless than or equal to ([0-6]\b|x\b(?<!\bwhere x is (?!(1|one|2|two|3|three) plus\b)[\s\S]*)(?![^.]*\bwhere x is\b(?! (1|one|2|two|3|three) plus\b)))|[^.]*\bunder (their|that player's) control\b|[^.]*\bmana value (equal to )?(1|one|2|two|3|three) (plus|greater than)\b|[^.]*\blesser mana value\b|[^.]*\bless than( or equal to)? (that|the sacrificed|the exiled|the discarded|target|enchanted|equipped)\b[^.]*?\bmana value\b)[^.]*(?<!\b(they|that player|its owner|its controller|target opponent|an opponent|each opponent) )\b(put|puts|return|returns) (it|them|that card|those cards|all cards|each of them|one of them|any number of them)\b[^.]*\b(onto|to) the battlefield\b|\b(creature|planeswalker) cards?\b[^]*\b(put|return) (those|the chosen) cards (onto|to) the battlefield\b|\b(put|return) enchanted creature card\b|\byou may turn [^.]*\bface up\b|\bturn target [^.]*\bface up\b/], // review of cycle 90: caps 6 and X; cycle 91
  ];
  var BIG_CMC = 7; // a permanent card this costly is worth cheating into play

  // Taxes and locks on opponents (Thalia, Esper Sentinel, Ghostly Prison,
  // Linvala). A pile-on theme: each piece is better next to the others, so
  // a card with it both gives and wants the label.
  // cycle 90: a trigger on an opponent's cast, draw or search that only costs them life or damage is a punisher (drain),
  // not a tax: it needs "unless", a counter or a payment to read as stax
  var STAX =
    /\b(spells|abilities)[^.]*\bcost \{\d+\} more\b|\bcost \{\d+\} more to (cast|activate)\b|\bactivated abilities of [^.]*can't be activated\b|\bwhenever an opponent (casts|draws|searches)\b[^.]*\b(unless|counter|pays?)\b|\bunless (that player|its controller|they) pays? \{|\bcan't attack you\b[^.]*\bunless\b|\byour opponents can't (cast|search|draw|gain|activate)\b|\beach opponent can't\b|\bif no mana was spent to cast it, counter\b|\bopponents? (draws?|casts?) (their|a) second\b|\bdon't untap during\b|\bnonbasic lands are\b|\bif an opponent would (search|draw)\b/;
  // review of cycle 90: a punisher, a trigger on a player's cast, draw, search or land play that costs that player life or
  // damage (Spiteful Visions, Eidolon of the Great Revel); STAX leaves it out, and it beats a Tagger stax code too
  var PUNISHER = /\bwhenever (a player|an opponent|each opponent|one or more opponents) (casts|draws|searches|plays)\b[^.]*\b(loses? (\d+|x|that much) life|deals? ([^.]{0,40}? )?damage to (that player|them|each opponent))\b/;
  // review of cycle 90: a damage doubler limited to noncombat damage or to instant and sorcery damage (Solphim, Mayhem
  // Dominus; Fire Servant) doesn't pay off attacking; one that doubles all damage or life loss does (City on Fire)
  var DOUBLER_NONCOMBAT = /\bwould deal noncombat damage\b[^.]*\b(double|triple|twice) that damage\b|\binstant or sorcery spell you control would deal damage, it deals (double|triple|twice) that damage\b/;

  /**
   * What a commander does for one kind of card, read from its text, for
   * labels no card's own text can show. Now: commanders that help cast
   * creature spells (Henzie gives creatures with mana value 4+ blitz;
   * Hamza makes creature spells cheaper). Returns {castMin} or {}.
   */
  CS._applyHooks = function (traits, slim, hooks) {
    applyHooks(traits, slim, hooks);
  }; // cycle 46: for tools/tests

  CS.commanderHooks = function (slim) {
    var t = CS.synText(slim).replace(/\([^)]*\)/g, "");
    var hooks = {};
    var m = /\bcreature spells? you cast with (mana value|converted mana cost) (\d+) or greater\b/.exec(t);
    if (m) hooks.castMin = parseInt(m[2], 10);
    else if (/\bcreature spells you cast (cost \{\d+\} less|have|gain)\b/.test(t)) hooks.castMin = 4;
    // cycle 45 (tester run, Y'shtola): "whenever you cast a noncreature spell with mana value 3 or greater"
    var ncm = /\bnoncreature spells? with (mana value|converted mana cost) (\d+) or greater\b/.exec(t);
    if (ncm) hooks.ncMin = parseInt(ncm[2], 10);
    // cycle 45 (tester run, Kaalia): "put an Angel, Demon, or Dragon creature card from your hand onto the battlefield"
    var ctm = /\bput (?:a|an|up to one) ((?:[a-z]+, )*(?:[a-z]+,? (?:or|and\/or) )?[a-z]+) creature cards? from your hand onto the battlefield\b/.exec(t);
    if (ctm && !/^(?:nonland|permanent|creature|legendary|nonlegendary)$/.test(ctm[1]))
      hooks.cheatTypes = ctm[1].split(/,? (?:or|and\/or) |, /).map(function (x) { return x.trim(); }).filter(Boolean);
    // blitz or dash (read with reminder text): the creature stays one turn,
    // so the best ones do something when they enter, attack or die
    if (hooks.castMin && /\b(blitz|dash)\b/.test(CS.synText(slim))) hooks.oneTurn = true;
    // cycle 11: commanders that make big noncreature artifacts or enchantments
    // into creatures (Bello: "... with mana value 4 or greater is a 4/4")
    var pm = /\b(artifacts?|enchantments?)\b[^.]*\byou control with (mana value|converted mana cost) (\d+) or greater (is|are|becomes?)\b/.exec(t);
    if (pm) {
      hooks.permMin = parseInt(pm[3], 10);
      hooks.permTypes = /artifact/.test(pm[0]) && /enchantment/.test(pm[0]) ? "both" : /artifact/.test(pm[1]) ? "artifact" : "enchantment";
    }
    // cycle 23 (Winota): a commander that triggers when a creature that ISN'T a type attacks. Creatures
    // outside that type, and tokens of another type, are what make it go (the type itself is the payoff).
    var an = /\bwhenever (a|an|one or more|another) non-?([a-z]+) creatures? you control attacks?\b/.exec(t);
    if (an) hooks.attackNot = an[2];
    // cycle 42 (Yennett: "you may cast it without paying its mana cost if its mana value is odd"): a commander that
    // casts any card for free wants big instants and sorceries too, and only the odd (or even) ones when it says so
    if (/\bcast (it|that card|those cards|them|that spell)( [a-z ]+)? without paying (its|their) mana costs?\b/.test(t)) hooks.freeSpell = true;
    var par = /\bwithout paying its mana cost if (its|that card's) mana value is (odd|even)\b/.exec(t);
    if (par) hooks.parity = par[2];
    // cycle 43 (Kudo): sets every other creature's base size, so the deck wins by pumping its own past that
    var lv = levelOf(t);
    if (lv) hooks.level = lv;
    // cycle 43 (Kudo: "and are Bears in addition to their other types"): every creature is that type
    var gt = grantOf(t);
    if (gt) hooks.grantType = gt;
    // cycle 43 (Ezuri: "whenever a creature you control with power 2 or less enters"): small creatures are the fuel
    var sm = /\bwhenever (a|an|another|one or more)( other)? creatures? (you control )?with power (\d) or less (you control )?enters?\b/.exec(t);
    if (sm) hooks.smallMax = parseInt(sm[4], 10);
    // cycle 46 (tester run 31, Chatterfang; Peregrin Took, Adrix and Nev): adds to every token you make
    if (/\bif (one or more|an effect would create one or more) tokens would be created under your control\b|\bif you would create one or more tokens\b/.test(t)) hooks.tokenReplace = true;
    return hooks;
  };

  /** Cycle 43: {p, t} when a text sets the base size of creatures other than its own side's (Kudo: 2/2). */
  function levelOf(t) {
    var m = /\b(all other creatures|all creatures|other creatures|each other creature|creatures your opponents control|nonlegendary creatures)( [a-z]+)? (have|has) base power and toughness (\d+)\/(\d+)\b/.exec(String(t || ""));
    return m ? { p: parseInt(m[4], 10), t: parseInt(m[5], 10) } : null;
  }

  /** Cycle 43: the creature type a text makes all your creatures ("are Bears in addition to their other types"), singular. */
  function grantOf(t) {
    var m = /(^|\n|\. )(all other creatures|all creatures|other creatures|each other creature|other creatures you control|creatures you control)( (have|has) [^.]*? and)? are ([a-z]+) in addition to their other (creature )?types\b/.exec(String(t || ""));
    if (!m) return null;
    var w = m[5];
    if (/(l|r)ves$/.test(w)) return w.replace(/ves$/, "f"); // elves, dwarves, wolves
    if (/ies$/.test(w)) return w.replace(/ies$/, "y"); // mercenaries
    return w.replace(/s$/, "");
  }

  /** Adds the labels a commander's hooks give a card (a creature it helps cast). */
  function applyHooks(traits, slim, hooks) {
    if (!hooks || traits.land) return;
    // cycle 46 (tester run 31, Chatterfang): a token-replacement commander turns any token maker into a body maker
    if (hooks.tokenReplace && !traits.gives.bodies &&
      /\bcreates?\b[^.]*\btokens?\b|\b(investigate|amass|incubate|fabricate|populate|food tokens?|treasure tokens?|clue tokens?)\b/.test(String(traits.text || "").replace(/\b(its controller|that player|that creature's controller|target opponent|each opponent|its owner|target player) creates?\b[^.]*/g, "")))
      traits.gives.bodies = true;
    var front = String((slim && (slim.frontType || slim.typeLine || slim.types)) || "").toLowerCase();
    // cycle 45 (tester run, Y'shtola): a noncreature spell of the commander's mana value or more (or with X) feeds it
    if (hooks.ncMin && !/\bcreature\b/.test(front.split("//")[0]) && (typeof slim.cmc !== "number" || slim.cmc >= hooks.ncMin || /\{x\}/i.test(String(slim.manaCost || ""))))
      traits.gives["nc" + hooks.ncMin] = true;
    if (hooks.permMin && typeof slim.cmc === "number" && slim.cmc >= hooks.permMin) {
      var f0 = front.split("//")[0];
      var kind = /\bartifact\b/.test(f0) && !/\bequipment\b/.test(f0) ? "artifact" : /\benchantment\b/.test(f0) && !/\baura\b/.test(f0) ? "enchantment" : null;
      if (kind && !/\bcreature\b/.test(f0) && (hooks.permTypes === "both" || hooks.permTypes === kind)) traits.gives.animate = true;
    }
    if (hooks.attackNot) {
      var fa = front.split("//")[0];
      var other = /\bcreature\b/.test(fa) && !(traits.subtypes || {})[hooks.attackNot] && !CH_MEMBER.test(String(traits.text || "").replace(/\([^)]*\)/g, "")); // cycle 91
      var otherTokens = traits.gives.bodies && Object.keys(traits.tokenTypes || {}).some(function (k) {
        return k !== hooks.attackNot;
      });
      if (other || otherTokens) traits.gives.attacks = true;
    }
    // cycle 42: see CS.commanderHooks (freeSpell, parity)
    var f1 = front.split("//")[0];
    // cycle 45 (tester run, Ur-Dragon: Kiora and Return of the Wildspeaker cut): a 4+ power creature feeds "power 4 or greater"
    if (/\bcreature\b/.test(f1) && typeof slim.power === "number" && slim.power >= 4) traits.gives.bigp = true;
    // cycle 45 (tester run, Kaalia): a commander that puts only some creature types into play doesn't cheat in the others
    if (hooks.cheatTypes && traits.gives.big && /\bcreature\b/.test(f1) && !CH_MEMBER.test(String(traits.text || "").replace(/\([^)]*\)/g, "")) && // cycle 91
      !hooks.cheatTypes.some(function (k) { return (traits.subtypes || {})[k]; }))
      delete traits.gives.big;
    if (hooks.freeSpell && typeof slim.cmc === "number" && slim.cmc >= BIG_CMC && /\b(instant|sorcery)\b/.test(f1)) traits.gives.big = true;
    if (hooks.parity && traits.gives.big && typeof slim.cmc === "number" && (slim.cmc % 2 === 1 ? "odd" : "even") !== hooks.parity)
      delete traits.gives.big;
    // cycle 43 (Kudo): every creature is the commander's type; a creature's counters grow it past the level
    if (hooks.grantType && /\bcreature\b/.test(f1) && !(traits.subtypes || {})[hooks.grantType]) {
      var st = {};
      Object.keys(traits.subtypes || {}).forEach(function (k) {
        st[k] = traits.subtypes[k];
      });
      st[hooks.grantType] = true;
      traits.subtypes = st;
      traits.granted = hooks.grantType;
    }
    if (hooks.level && traits.gives.counters && !traits.gives.pump && /\+1\/\+1 counters?\b/.test(traits.text || "")) traits.gives.pump = true;
    if (hooks.smallMax != null && /\bcreature\b/.test(f1) && typeof slim.power === "number" && slim.power <= hooks.smallMax) traits.gives.small = true; // cycle 43
    if (!hooks.castMin) return;
    if (/\bcreature\b/.test(front.split("//")[0]) && typeof slim.cmc === "number" && slim.cmc >= hooks.castMin) {
      traits.gives.cast = true;
      if (hooks.oneTurn && /\bwhen(ever)? ~ (enters|dies|attacks)\b|\bwhen ~ enters or (dies|attacks)\b/.test(traits.text))
        traits.gives.oneturn = true;
    }
  }

  /**
   * Reads one card: its gives/wants labels, roles, creature types and the
   * creature types its text cares about. Lands get labels but no roles.
   */
  /**
   * Cycle 20: card tags from Scryfall Tagger, trimmed to what the app's text rules miss
   * (tools/tagger/build_tags.js writes data/card_tags.json). `data`: {v, codes: {short: label}, cards: {name key: "gstax wstax"}}.
   * The page loads the file once; without it (offline, file missing) the text rules work alone.
   */
  var TAG_CARDS = null;
  var TAG_CODE = {};
  CS.setCardTags = function (data) {
    TAG_CARDS = data && data.cards && typeof data.cards === "object" ? data.cards : null;
    TAG_CODE = (data && data.codes) || {};
    return !!TAG_CARDS;
  };
  CS.hasCardTags = function () {
    return !!TAG_CARDS;
  };

  /**
   * Cycle 55 (stage 1, the interaction pilot; Project doc "Cycle 50 design (B)", section 7): each card's answers,
   * protection and recursion from the axis reader (tools/model/axes.js; tools/model/build_page_axes.js writes
   * data/axes.json). `data`: {v: 1, cards: {name key: "APR reach scope timing"}}: A, P and R are the scores x10, one
   * character each ("a" is 1.0); reach letters c creature, a artifact, e enchantment, p planeswalker, l land, s stack,
   * g graveyard; scope o one, s some, a all, x one-sided all; timing r response, h ahead, w always ("-" for none).
   * The page loads the file once; without it the meter rows and tags below don't show.
   */
  var AXIS_CARDS = null;
  CS.setCardAxes = function (data) {
    // cycle 56: v 2 adds mana, card flow, bodies and pump after A, P and R ("APRMCBU"); v 1 is still read
    AXIS_CARDS = data && (data.v === 1 || data.v === 2) && data.cards && typeof data.cards === "object" ? data.cards : null;
    return !!AXIS_CARDS;
  };
  CS.hasCardAxes = function () {
    return !!AXIS_CARDS;
  };
  var AXIS_REACH = { c: "creature", a: "artifact", e: "enchantment", p: "planeswalker", l: "land", s: "stack", g: "graveyard" };
  var AXIS_SCOPE = { o: "one", s: "some", a: "all", x: "one-sided all" };
  var AXIS_TIMING = { r: "response", h: "ahead", w: "always" };
  /**
   * A card's interaction by name: {answers, protection, recursion, mana, cardflow, bodies, pump (0-1), reach: [type],
   * scope, timing}, or null. (Cycle 56: the last four are 0 in a v 1 file.)
   */
  CS.cardAxes = function (name) {
    var s = AXIS_CARDS && name ? AXIS_CARDS[CS.nameKey(name)] : null;
    if (typeof s !== "string" || s.length < 3) return null;
    var dig = function (ch) {
      if (ch === "a") return 1;
      var d = parseInt(ch, 10);
      return d >= 0 && d <= 9 ? d / 10 : 0;
    };
    var parts = s.split(" ");
    var d7 = parts[0].length >= 7;
    return {
      answers: dig(s.charAt(0)),
      protection: dig(s.charAt(1)),
      recursion: dig(s.charAt(2)),
      mana: d7 ? dig(s.charAt(3)) : 0,
      cardflow: d7 ? dig(s.charAt(4)) : 0,
      bodies: d7 ? dig(s.charAt(5)) : 0,
      pump: d7 ? dig(s.charAt(6)) : 0,
      reach: String(parts[1] || "")
        .split("")
        .map(function (c) {
          return AXIS_REACH[c];
        })
        .filter(Boolean),
      scope: AXIS_SCOPE[parts[2]] || "",
      timing: AXIS_TIMING[parts[3]] || "",
    };
  };
  /** A card counts toward a meter row at this score or more. */
  CS.AXIS_ON = 0.5;
  /**
   * Counterspells are settled by plan: in plans that win by protecting a key piece (a combo, commander damage,
   * planeswalkers) they count as Protection; otherwise as Answers on the stack.
   */
  CS.COUNTER_PROTECT_PLANS = ["combo", "voltron", "superfriends"];
  CS.countersProtect = function (route) {
    var ks = route && route.kind ? [route.kind].concat(route.also || []) : [];
    return ks.some(function (k) {
      return CS.COUNTER_PROTECT_PLANS.indexOf(k) !== -1;
    });
  };
  /** Which rows a card counts toward: {answers: "board" | "stack" | null, protection: bool, recursion: bool}. */
  CS.interactionRows = function (ax, route) {
    var out = { answers: null, protection: false, recursion: false };
    if (!ax) return out;
    var stackOnly =
      ax.reach.indexOf("stack") !== -1 &&
      !ax.reach.some(function (r) {
        return r !== "stack" && r !== "graveyard";
      });
    var counter = stackOnly && ax.answers >= CS.AXIS_ON;
    var guard = CS.countersProtect(route);
    if (counter && guard) out.protection = true;
    else if (ax.answers >= CS.AXIS_ON) out.answers = stackOnly ? "stack" : "board";
    if (ax.protection >= CS.AXIS_ON && !(counter && !guard)) out.protection = true;
    if (ax.recursion >= CS.AXIS_ON) out.recursion = true;
    return out;
  };
  /**
   * The meter rows: how many cards answer (on the board or on the stack), protect and bring cards back. `slims`: the
   * deck as read (`copies` counted); `route`: CS.deckRoute's result (counterspells by plan); `skip(slim)`: true for a
   * card not to count (the commanders). Returns {answers, board, stack, protection, recursion, names: {answers,
   * protection, recursion}} or null without data/axes.json.
   */
  CS.interactionCounts = function (slims, route, skip) {
    if (!AXIS_CARDS) return null;
    var out = { answers: 0, board: 0, stack: 0, protection: 0, recursion: 0, names: { answers: [], protection: [], recursion: [] } };
    (slims || []).forEach(function (s) {
      if (!s || !s.name || (skip && skip(s))) return;
      var k = s.copies > 1 ? s.copies : 1;
      var rows = CS.interactionRows(CS.cardAxes(s.name), route);
      if (rows.answers) {
        out.answers += k;
        out[rows.answers] += k;
        out.names.answers.push(CS.frontName(s.name));
      }
      if (rows.protection) {
        out.protection += k;
        out.names.protection.push(CS.frontName(s.name));
      }
      if (rows.recursion) {
        out.recursion += k;
        out.names.recursion.push(CS.frontName(s.name));
      }
    });
    return out;
  };
  /**
   * The rows' usual counts from the commander's own EDHREC decks, the way CS.edhrecRoleTargets counts roles:
   * {answers, protection, recursion}, or null when the page is too thin (or data/axes.json isn't loaded).
   */
  CS.axisTargets = function (edhrecMap, cardInfo, route, o) {
    if (!AXIS_CARDS) return null;
    var opts = o || {};
    var sums = { answers: 0, protection: 0, recursion: 0 };
    var total = 0;
    var n = 0;
    Object.keys(edhrecMap || {}).forEach(function (id) {
      var e = edhrecMap[id];
      var s = cardInfo && cardInfo[id];
      if (!e || !s || e.onEdhrec === false || !(e.inclusion > 0) || isLandSlim(s)) return;
      n++;
      total += e.inclusion;
      var rows = CS.interactionRows(CS.cardAxes(s.name), route);
      if (rows.answers) sums.answers += e.inclusion;
      if (rows.protection) sums.protection += e.inclusion;
      if (rows.recursion) sums.recursion += e.inclusion;
    });
    if (n < 40 || total < 20) return null;
    var lands = typeof opts.lands === "number" && opts.lands >= 25 && opts.lands <= 45 ? opts.lands : 37;
    var scale = Math.min(2, Math.max(1, (99 - lands) / total));
    return {
      answers: Math.max(1, Math.round(sums.answers * scale)),
      protection: Math.max(1, Math.round(sums.protection * scale)),
      recursion: Math.max(1, Math.round(sums.recursion * scale)),
    };
  };
  var AXIS_PLURAL = { creature: "creatures", artifact: "artifacts", enchantment: "enchantments", planeswalker: "planeswalkers", land: "lands" };
  /**
   * Short reason tags from a card's interaction (AGENTS.md: tags, no sentences): "answers anything" + "in response",
   * "board wipe", "counters spells", "protects your board", "recursion" + "to battlefield". `ax`: CS.cardAxes;
   * `route`: the deck's plan (counterspells by plan). Returns [tag], at most 4.
   */
  CS.interactionTags = function (ax, route) {
    if (!ax) return [];
    var rows = CS.interactionRows(ax, route);
    var tags = [];
    var stackOnly = rows.answers === "stack" || (rows.protection && !rows.answers && ax.answers >= CS.AXIS_ON && ax.reach.indexOf("stack") !== -1);
    if (rows.answers === "board") {
      var types = ax.reach.filter(function (r) {
        return AXIS_PLURAL[r];
      });
      var any = ["creature", "artifact", "enchantment", "planeswalker"].every(function (r) {
        return types.indexOf(r) !== -1;
      });
      tags.push(
        ax.scope === "one-sided all"
          ? "one-sided wipe"
          : ax.scope === "all"
            ? "board wipe"
            : any
              ? "answers anything"
              : types.length && types.length <= 3
                ? "answers " +
                  types
                    .map(function (r) {
                      return AXIS_PLURAL[r];
                    })
                    .join(", ")
                : "answers",
      );
    } else if (rows.answers === "stack") tags.push("counters spells");
    else if (stackOnly) tags.push("counters to protect");
    if (rows.protection && !stackOnly) tags.push(ax.protection >= 0.9 ? "protects your board" : "protection");
    if (tags.length && (rows.answers || rows.protection)) {
      if (ax.timing === "response") tags.push("in response");
      else if (ax.timing === "always") tags.push("always on");
    }
    if (rows.recursion) tags.push(ax.recursion >= 0.9 ? "recursion to battlefield" : "recursion");
    return tags.slice(0, 4);
  };

  /**
   * Cycle 56 (stage 2, deck wants and need match; Project doc "Cycle 50 design (B)", sections 2-3 and 7). What a deck
   * wants on each axis blends what decks with its plan run (data/plan_wants.json: per-plan averages over the train-side
   * Archidekt decks, tools/model/plan_wants.js) with what decks with its commander run (the EDHREC page, weighted by
   * inclusion). What it has is the sum of its cards' axis scores. A card's need match is how much it fills the axes the
   * deck is short on, with less credit as a gap closes; Best for your deck adds it as a term (CS.NEED_WEIGHT).
   * Tutors are left out (the reader is weak there); pump is provisional.
   */
  CS.NEED_AXES = ["answers", "protection", "recursion", "mana", "cardflow", "bodies", "pump"];
  CS.NEED_AXIS_WEIGHT = { answers: 1, protection: 0.8, recursion: 0.6, mana: 1, cardflow: 1, bodies: 0.6, pump: 0.5 }; // hand-set
  CS.NEED_PLAN_SHARE = 0.5; // the plan's share of the want when the commander's page is known
  var PLAN_WANTS = null;
  CS.setPlanWants = function (data) {
    PLAN_WANTS = data && data.v === 1 && data.plans && typeof data.plans === "object" && data.all ? data : null;
    return !!PLAN_WANTS;
  };
  CS.hasPlanWants = function () {
    return !!PLAN_WANTS;
  };
  /** What decks with this plan run, per axis: the route's main plan counts twice, each other plan once. */
  CS.planWants = function (route) {
    if (!PLAN_WANTS) return null;
    var ks = route && route.kind ? [route.kind].concat(route.also || []) : [];
    var sum = {};
    var wt = 0;
    ks.forEach(function (k, i) {
      var p = PLAN_WANTS.plans[k];
      if (!p) return;
      var w = i === 0 ? 2 : 1;
      wt += w;
      CS.NEED_AXES.forEach(function (a) {
        sum[a] = (sum[a] || 0) + w * (p[a] || 0);
      });
    });
    var out = {};
    CS.NEED_AXES.forEach(function (a) {
      out[a] = wt ? sum[a] / wt : PLAN_WANTS.all[a] || 0;
    });
    return out;
  };
  /**
   * What decks with this commander run, per axis: each EDHREC card's axis scores weighted by its inclusion, scaled to a
   * deck's nonland cards the way CS.edhrecRoleTargets scales roles. Null when the page is thin.
   */
  CS.commanderWants = function (edhrecMap, cardInfo, o) {
    if (!AXIS_CARDS) return null;
    var opts = o || {};
    var sums = {};
    var total = 0;
    var n = 0;
    Object.keys(edhrecMap || {}).forEach(function (id) {
      var e = edhrecMap[id];
      var s = cardInfo && cardInfo[id];
      if (!e || !s || e.onEdhrec === false || !(e.inclusion > 0) || isLandSlim(s)) return;
      n++;
      total += e.inclusion;
      var ax = CS.cardAxes(s.name);
      if (!ax) return;
      CS.NEED_AXES.forEach(function (a) {
        sums[a] = (sums[a] || 0) + e.inclusion * ax[a];
      });
    });
    if (n < 40 || total < 20) return null;
    var lands = typeof opts.lands === "number" && opts.lands >= 25 && opts.lands <= 45 ? opts.lands : 37;
    var scale = Math.min(2, Math.max(1, (99 - lands) / total));
    var out = {};
    CS.NEED_AXES.forEach(function (a) {
      out[a] = (sums[a] || 0) * scale;
    });
    return out;
  };
  /**
   * The deck's wants, haves and gaps: {want: {axis: n}, has: {axis: n}}, or null without the data files. `slims`: the
   * deck as read (`copies` counted); `route`: the plan; `skip(slim)`: true for the commanders; `cmdWants`:
   * CS.commanderWants or null.
   */
  CS.deckNeeds = function (slims, route, skip, cmdWants) {
    if (!AXIS_CARDS) return null;
    var pw = CS.planWants(route);
    if (!pw && !cmdWants) return null;
    var want = {};
    var has = {};
    CS.NEED_AXES.forEach(function (a) {
      want[a] = pw && cmdWants ? CS.NEED_PLAN_SHARE * pw[a] + (1 - CS.NEED_PLAN_SHARE) * cmdWants[a] : pw ? pw[a] : cmdWants[a];
      has[a] = 0;
    });
    (slims || []).forEach(function (s) {
      if (!s || !s.name || (skip && skip(s))) return;
      var ax = CS.cardAxes(s.name);
      if (!ax) return;
      var k = s.copies > 1 ? s.copies : 1;
      CS.NEED_AXES.forEach(function (a) {
        has[a] += k * ax[a];
      });
    });
    return { want: want, has: has };
  };
  /**
   * Sets profile.needs from the deck's cards (commanders skipped) and the commander's EDHREC page, when known.
   * `edhrecMap`/`cardInfo` may be null (then the plan's wants alone). Returns the needs or null.
   */
  CS.attachNeeds = function (profile, slims, edhrecMap, cardInfo, o) {
    if (!profile) return null;
    var cmd = {};
    (profile.cards || []).forEach(function (c) {
      if (c.commander) cmd[CS.nameKey(c.name)] = true;
    });
    var cw = edhrecMap && cardInfo ? CS.commanderWants(edhrecMap, cardInfo, o) : null;
    profile.needs = CS.deckNeeds(
      slims,
      profile.route,
      function (s) {
        return !!cmd[CS.nameKey(s.name)];
      },
      cw,
    );
    return profile.needs;
  };
  /**
   * How much a card fills what the deck is short on, 0-1: for each axis, the card's score x the share of the want
   * still missing x the axis weight, summed and capped at 1. `without`: a deck card to leave out of the haves (when a
   * deck card is scored as if it weren't there). Returns {score, axis (the biggest part), short, want} or null.
   */
  CS.needScore = function (slim, needs, without) {
    if (!needs || !slim) return null;
    var ax = CS.cardAxes(slim.name);
    if (!ax) return { score: 0, axis: null, short: 0, want: 0 };
    var wo = without ? CS.cardAxes(without.name) : null;
    var sum = 0;
    var best = null;
    CS.NEED_AXES.forEach(function (a) {
      var want = needs.want[a] || 0;
      if (!(want > 0) || !(ax[a] > 0)) return;
      var have = needs.has[a] - (wo ? wo[a] : 0);
      var short = Math.max(0, want - have);
      var v = (CS.NEED_AXIS_WEIGHT[a] || 0) * ax[a] * Math.min(1, short / Math.max(1, want));
      sum += v;
      if (v > 0 && (!best || v > best.v)) best = { v: v, axis: a, short: short, want: want, have: have };
    });
    return {
      score: Math.min(1, sum),
      axis: best ? best.axis : null,
      short: best ? Math.round(best.short) : 0,
      want: best ? Math.round(best.want) : 0,
      have: best ? Math.round(Math.max(0, best.have)) : 0,
    };
  };
  var NEED_WORD = { answers: "answers", protection: "protection", recursion: "recursion", mana: "mana", cardflow: "card flow", bodies: "bodies", pump: "pump" };
  /** A short reason tag for a card's need match: "fills answers gap" + "has 5 of ~8", or "" when it fills little. */
  CS.needTag = function (n) {
    if (!n || !n.axis || n.score < 0.15 || !(n.short >= 1)) return "";
    return "fills " + NEED_WORD[n.axis] + " gap" + CS.DOT + "has " + n.have + " of ~" + n.want;
  };

  /**
   * Cycle 55 (stage 1, the swipe log; design decision 6A): a deck's swipes as text to copy out, for training later.
   * Reads the saved state as it is: `state`: the cs:deck2 save ({decisions, history, cards, ctx});
   * cycle 56 (log v 2): each swipe's pile, place in it and sort order, when the save has them (`ctx`);
   * `o`: {commander, deckId, nameOf: function (id) -> card name or ""}. Swipes come in the order made (the undo
   * history), then any decision the history no longer holds. Returns JSON text.
   */
  CS.swipeLog = function (state, o) {
    var opts = o || {};
    var st = state || {};
    var dec = st.decisions && typeof st.decisions === "object" ? st.decisions : {};
    var nameOf =
      opts.nameOf ||
      function () {
        return "";
      };
    var seen = {};
    var swipes = [];
    var ctx = st.ctx && typeof st.ctx === "object" ? st.ctx : {};
    var put = function (id, ordered) {
      if (seen[id] || typeof dec[id] !== "string") return;
      seen[id] = true;
      var w = cleanCtx1(ctx[id]);
      swipes.push({
        n: swipes.length + 1,
        decision: dec[id],
        name: nameOf(id) || "",
        id: id,
        ordered: ordered,
        pile: w ? w.pile : null,
        pos: w ? w.pos : null,
        shown: w && w.shown ? w.shown : null,
        sort: w && w.sort ? w.sort : null,
      });
    };
    (Array.isArray(st.history) ? st.history : []).forEach(function (id) {
      put(id, true);
    });
    Object.keys(dec).forEach(function (id) {
      put(id, false);
    });
    return JSON.stringify(
      {
        v: 2,
        log: "commander swipe swipes",
        commander: opts.commander || st.commander || "",
        deck: opts.deckId || "",
        deckCards: Array.isArray(st.cards) ? st.cards.slice() : null,
        counts: {
          add: swipes.filter(function (x) {
            return x.decision === "add";
          }).length,
          skip: swipes.filter(function (x) {
            return x.decision === "skip";
          }).length,
          maybe: swipes.filter(function (x) {
            return x.decision === "maybe";
          }).length,
        },
        swipes: swipes,
      },
      null,
      1,
    );
  };

  // cycle 91: text about the other side of the table: an emblem an opponent gets (Garruk, Apex Predator), and creatures
  // blocking or blocked by this one (Alms Beast): what they get or have goes to opponents' creatures (what this card does to
  // them, removal or damage, stays)
  var OPP_SIDE = /\b(target opponent|each opponent|an opponent|each other player) gets? an emblem with "[^"]*"?|\b(each )?creatures? (blocking or blocked by|blocked by or blocking|blocking|blocked by) (~|it) (have|has|gains?|gets? \+)[^.]*/g;
  // cycle 91: an offer the other players may take is group hug (Tempting Contract, Ghirapur Orrery, Orzhov Advokist); so is
  // "that player may draw" on each player's turn or after combat damage to an opponent (Peace in Our Time, Willie Lumpkin)
  var HUG_OFFER = /\b(each opponent|target opponent|each other player) may (create|draw|gain|put|search|return|copy)\b|\beach player may (play an additional land|put (a|an|one|two|three|x) \+1\/\+1 counters?|create)\b|\b(each player's|each opponent's|each other player's) [^.]*\bthat player may draw\b|\bdeals combat damage to (an opponent|a player)\b[^.]*\bthat player may draw\b/;
  // cycle 91: an offer that is bait is not a gift: a punisher choice ("if they don't, ...", casting from their hand: Kuroki)
  // or a goad (Agitator Ant)
  var HUG_BAIT = /\bif (they|that player|the player|a player|an opponent) (don't|doesn't)\b|\bfrom (their|that player's) hand\b|\bgoad\b|\battacks? each combat if able\b/;
  var SAMENAME_WANT = WANTS.filter(function (w) {
    return w[0] === "samename";
  })[0][1];
  // cycle 91: theft in more words: control of it or that permanent for any time (Treasure Nabber, Willbreaker), "x target"
  // and "any number of target" (Mass Manipulation), a type after "target" or "all" (Olivia Voldaren, Karrthus), "a creature
  // that player controls" (Seize the Spotlight), and an exchange with an opponent's permanent (Gilded Drake, Oko); not
  // another player gaining control (Stardew Valley, Vislor Turlough) and not control of a player's turn (Emrakul, the
  // Promised End)
  var THEFT_WIDE = /(?<!\b(player|players|opponent|opponents|they|choice)( may| can't| cannot)? )\bgain control of ((target|all|each|x target|any number of target|up to (one|two|three|x)( other)?( target)?|another target) (?!(player|opponent)s?\b)[a-z]+|(it|them|that [a-z]+|those [a-z]+|enchanted [a-z]+)\b|(a|an|one) [^.]*\b(that player|an opponent|target opponent|defending player) controls\b)/;
  var THEFT_SWAP = /\bexchange control of [^.]*\b(an opponent controls|you don't control|controlled by different players|you neither own nor control)\b|\bexchange control of two (other )?target\b/;
  CS.cardTraits = function (slim) {
    var text = CS.synText(slim);
    var types = synTypes(slim);
    var gives = {};
    var wants = {};
    // cycle 11: Beast Within's "its controller creates a 3/3 Beast" makes a
    // token for someone else, so it isn't fodder or a body for you
    // cycle 91: kept when "its controller" is whoever controls any creature entering or dying (Dual Nature, Genesis
    // Chamber): that includes you
    var ownText = text.replace(/(\bwhenever (a|an|another)( nontoken)? creature (enters|dies)\b[^.]*?)?\b(its controller|that player|that creature's controller|target opponent|each opponent|its owner) creates?\b[^.]*/g, function (m, sym) {
      return sym ? m : "";
    });
    ownText = ownText.replace(OPP_SIDE, ""); // cycle 91: not what an opponent's emblem or their blockers get
    GIVES.forEach(function (g) {
      if (g[1].test(ownText)) gives[g[0]] = true;
    });
    // cycle 91: "whenever a nontoken creature enters, its controller creates a token that's a copy of that creature" (Dual
    // Nature) copies your creatures too; not a copy given to another player (Fractured Identity, Echocasting Symposium)
    if (/\bwhenever (a|an|another)( nontoken)? creature enters\b[^.]*\bits controller creates (a|x|that many) tokens? that'?s? (a )?cop(y|ies)\b/.test(text)) gives.bodies = true;
    // cycle 90: casting a card from your graveyard "this turn" (Emry, Tablet of Discovery) isn't casting from exile
    if (gives.exile && !/\bexile|\b(cascade|discover)\b/.test(ownText)) delete gives.exile;
    // cycle 43 (agent "sweep"): playing cards exiled from an opponent's library, or taking an opponent's permanent, is theft
    // cycle 90 (plan review): read without reminder text, and "you may play / cast" (or "put ... onto the battlefield under
    // your control": Bribery) in the same or the next sentence as the opponent's library, not Tibalt's Trickery's "they may cast"
    if (/\b(target opponent's|each opponent's|that player's|defending player's|an opponent's|target player's|each player's|their) library\b[^.]*(\.[^.]*)?\b(you may (look at and )?(play|cast)|(you may )?put [^.]*onto the battlefield under your control)\b/.test(ownText.replace(/\([^)]*\)/g, ""))) gives.theft = true;
    // cycle 91: Threaten-style theft of artifacts, lands, enchantments and planeswalkers too (Joven and Chandler, Hellkite
    // Tyrant, Dack Fayden), "untap target creature and gain control of it" (Threaten); a duration or a count that names
    // what you control ("for as long as you control ~": Dragonlord Silumgar; "the number of Islands you control") isn't
    // taking your own permanent
    var theftText = ownText.replace(/\bfor as long as you control [^.,]*|\bthe number of [^.,]*?\byou control\b/g, "");
    // cycle 91: read one sentence at a time, so giving away your own permanent in one sentence doesn't hide a theft in
    // another (Infernal Denizen)
    if (theftText.split(/\n|\.\s/).some(function (s) {
      return ((/\bgain control of (target|all|each|up to (one|two|x)( other)?( target)?|another target)\b[^.]*\b(an opponent controls|you don't control|your opponents control|target opponent controls|nonland permanents|permanents?|creatures?|artifacts?|lands?|enchantments?|planeswalkers?)\b/.test(s) || /\buntap target [^.]*\band gain control of it\b|\bgain control of (it|that creature|that artifact|that permanent) until end of turn\b/.test(s) || THEFT_WIDE.test(s)) &&
        !/\bgain control of [^.]*\byou control\b(?! but)/.test(s.replace(/you don't control/g, ""))) || THEFT_SWAP.test(s);
    })) gives.theft = true;
    // cycle 43 (Toski): "~ attacks each combat if able" (or your creatures do) is a drawback, not keeping attackers away
    if (gives.deter) {
      var dt = ownText.replace(/(^|[^a-z])(~|(other )?([a-z]+ )*creatures? you control|[a-z]+s you control) attacks? each combat if able\b/g, "$1");
      // cycle 91: gear that pumps the creature it's on and takes your damage onto it (With Great Power) protects that
      // creature's owner as a voltron piece; it doesn't keep attackers off you
      if (/\b(enchanted|equipped) creature gets \+/.test(dt)) dt = dt.replace(/\bdamage that would be dealt to you\b[^.]*\bis dealt to (enchanted|equipped) creature instead\b/g, "");
      if (!DETER_GIVES.test(dt)) delete gives.deter;
    }
    // cycle 43 (Sauron, the Dark Lord): amass grows one Army token (counters); it doesn't go wide
    if (/\bamass\b/.test(ownText) && !/\bcreates?\b[^.]*\bcreature tokens?\b/.test(ownText) &&
      !/\b(myriad|mobilize|squad|populate|incubate|afterlife|fabricate|embalm|eternalize|encore)\b/.test(ownText)) {
      delete gives.bodies;
      if (!/\b(persist|undying|escape)\b|\bwhen ~ dies\b/.test(ownText)) delete gives.fodder;
      gives.counters = true;
    }
    // cycle 16: "untap / destroy target attacking creature" (Maze of Ith) is defense, not an attack payoff
    // cycle 44 (tester run: Scavenging Ooze, Soul-Guide Lantern, Cremate read as using your graveyard): exiling cards
    // from any graveyard, or whole graveyards, is graveyard hate, not a payoff
    var hateFree = text.replace(/\bexile (target|each|all|up to (one|two|three) target) ([a-z]+ )?cards? from (a|any|target player's|an opponent's|each opponent's|target opponent's) graveyards?\b[^.]*\.?|\bexile (each|all|target player's|each opponent's|target opponent's) graveyards?\b[^.]*\.?|\bexile all cards from all graveyards\b[^.]*\.?/g, "");
    var wantText = hateFree.replace(/\b(target|each|all) attacking (or blocking )?creatures?( target player controls)?\b/g, "");
    WANTS.forEach(function (w) {
      if (w[1].test(w[0] === "attacks" ? wantText : hateFree)) wants[w[0]] = true;
    });
    // cycle 91: "with the same name as" in removal and hate (Maelstrom Pulse, Echoing Truth, Surgical Extraction, Reflector
    // Mage, Dual Nature's token clean-up) hits copies of a card; it doesn't pay them off
    if (wants.samename && !SAMENAME_WANT.test(hateFree.replace(/[^.\n]*\bsame name\b[^.\n]*/g, function (s) {
      return /\b(destroy|exile|exiles|can't (cast|play)|get -\d|gets -\d|deals? \d+ damage|owners'? hands?|discards|loses \d+ life|goaded)\b/.test(s) ? "" : s;
    })))
      delete wants.samename;
    var bare = text.replace(/\([^)]*\)/g, "");
    // "whenever you manifest dread" pays off manifesting; it doesn't do it
    var bareGive = bare.replace(/\bwhenever you (manifest|cloak)[^,.]*/g, "").replace(OPP_SIDE, ""); // cycle 91: OPP_SIDE
    BARE_GIVES.forEach(function (g) {
      if (g[1].test(bareGive)) gives[g[0]] = true;
    });
    BARE_WANTS.forEach(function (w) {
      if (w[1].test(bare)) wants[w[0]] = true;
    });
    // cycle 44 (tester run: Primal Amulet // Primal Wellspring counted as a land): the front face decides, except a
    // spell-front modal card whose back is a land (Hagra Mauling // Hagra Broodpit) is still a land
    var faceTypes = types.split("//");
    var isLand = /\bland\b/.test(faceTypes[0].split("\u2014")[0]) ||
      (faceTypes.length > 1 && /\b(instant|sorcery)\b/.test(faceTypes[0]) && /\bland\b/.test(faceTypes[1].split("\u2014")[0]));
    if (isLand && (/\bsacrifice ~[^.]*\bsearch your library\b/.test(bare) || /\b(cycling|channel)\b/.test(bare)))
      gives.landyard = true; // a fetch land or a cycling land ends up in the graveyard
    // cycle 74 (cut thread's Zimone check: Zhalfirin Void read as "Works with Zimone: top of library" at fit 60, in
    // 10 of 9,861 Zimone decks): a one-time "when this enters, scry 1" is not a way to set up the top of the library.
    // The label stays when anything else on the card arranges the top (a bigger scry, a repeatable one, "on top of").
    if (gives.top && !TOP_GIVE_RE.test(bare.replace(/\bwhen ~ enters[^.\n]*\b(scry|surveil) 1\b[^.\n]*\.?/g, ""))) delete gives.top;
    // cycle 74: a land's enter trigger doesn't want blink (Void showed "Has an enter trigger" with "3 cards feed it";
    // blink cards return creatures). Bouncing lands is the lands label's business.
    if (isLand) delete wants.blink;
    // cycle 43 (agent "symmetric": Doran, Rasaad, Arcades, Felothar): toughness matters. Raising toughness more than
    // power, or sparing low-power creatures, gives it; dealing damage by toughness wants it.
    if (/\+0\/\+[1-9x]|\+1\/\+([3-9]|\d\d)|\+2\/\+([4-9]|\d\d)|\+3\/\+([5-9]|\d\d)|\bdouble the toughness\b|\bdestroy all creatures with power greater than\b|\beach creature deals damage to itself equal to its power\b|\bcan't be blocked by creatures with greater power\b|\bskulk\b/.test(bare))
      gives.tough = true;
    if (/\b(assigns?|deals?) (combat )?damage equal to (its|their) toughness\b|\btoughness greater than (its|their) power\b|\bequal to (its|the|that creature's|the sacrificed creature's) toughness\b|\bgreatest toughness\b/.test(bare))
      wants.tough = true;
    // cycle 43 (agent "symmetric": Malfegor's discard cards tied in to nothing): making opponents discard is a pile-on,
    // like stax and milling (each piece empties hands faster)
    if (/\b(each|target) (opponent|player)s? (discards?|reveals? [^.]*discards?)\b|\beach player discards\b|\bthat player discards\b/.test(bare)) {
      gives.oppsac = true;
      wants.oppsac = true;
    }
    // cycle 43 (Ezuri, Kudo, Reverence): pays off or locks out small creatures
    if (/\bcreatures? you control with power \d or less\b|\bcreatures? with power \d or less (you control )?enters?\b|\bcreatures with power \d or less can't (attack|block)\b|\bwith power \d or less can't be blocked\b/.test(bare))
      wants.small = true;
    // cycle 45 (tester run, Ur-Dragon): "whenever a creature with power 4 or greater enters" (Kiora), "greatest power among"
    if (/\bwhenever (a|an|another|one or more)( other)? (non[a-z]+ )?creatures? (you control )?with power [3-9] or greater\b|\bgreatest power among\b|\bif you control a creature with power [3-9] or greater\b/.test(bare))
      wants.bigp = true;
    // cycle 45 (tester run, Hearthhull): sacrificing lands, and its payoffs (Hearthhull, Mayhem Devil)
    if (/\bsacrifice (a|an|x|two|three|any number of|one or more) (untapped |basic )?(lands?|forests?|plains|islands?|swamps?|mountains?)\b/.test(bare)) gives.landsac = true;
    if (/\bwhenever you sacrifice (a|one or more|another) lands?\b|\bwhenever (a player|you) sacrifices? (a|another) permanent\b/.test(bare)) wants.landsac = true;
    if (STAX.test(bare)) {
      gives.stax = true;
      wants.stax = true;
    }
    // cycle 16 (a Nelly Borca deck): forced combat. Goad, attack-if-able
    // effects on opponents' creatures (Grand Melee), and attack-if-able tokens
    // handed to opponents (Goblin Spymaster; the token strip above drops those)
    // cycle 88 (plan review: Hot Pursuit's "that creature is also goaded" was missed; it also takes "all goaded and/or
    // suspected creatures")
    if (/\bgoads?\b|\b(is|are) (also )?goaded\b/.test(bare) || /\b(all|each) creatures? attacks? each combat if able\b|\bcreatures (your opponents control|target opponent controls|each opponent controls) attack each (combat|turn) if able\b/.test(bare) ||
      /\b(that player|each opponent|target opponent|its controller) creates?\b[^.]*"[^"]*\battacks? each combat if able\b/.test(bare))
      gives.forced = true;
    // cycle 90 (plan review: Bident of Thassa, Curse of the Nightly Hunt, Rowan Kenrith, The Brothers' War, Jon Irenicus):
    // forced attacks for more subjects ("creatures enchanted player controls", "each creature that player controls"), for
    // one turn too, and "it's goaded"; payoffs for any creature attacking one of your opponents (Gahiji, Frontier Warmonger)
    if (/\bit's (also )?goaded\b|\bcreatures (your opponents control|target opponent controls|each opponent controls|enchanted player controls|that player controls|target player controls|they control) attack (each combat|each turn|this turn)[^.]{0,40}? if able\b|\beach creature (that player|target player|target opponent|they) controls? attacks\b[^.]{0,40}?\bif able\b/.test(bare))
      gives.forced = true;
    if (/\bwhenever (a|one or more) creatures? attacks? one of your opponents\b/.test(bare)) wants.forced = true;
    if (/\bgoaded (and\/or [a-z]+ )?creatures?\b|\bwhenever a goaded creature\b|\bcreatures? (an opponent controls|your opponents control) deals? combat damage to (one or more of )?your opponents\b|\bwhenever (a|one or more) creatures? (an opponent controls|your opponents control) attacks?\b|\bwhenever (an opponent|a player) attacks (another one of your opponents|one of your opponents|a player other than you)\b/.test(bare))
      wants.forced = true;
    // opponents' things entering tapped (Authority of the Consuls, Kismet, Blind Obedience) slows them
    if (/\byour opponents control enter (the battlefield )?tapped\b|\benter (the battlefield )?under (an opponent's|your opponents') control tapped\b/.test(bare)) {
      gives.stax = true;
      wants.stax = true;
    }
    // attack limits and Maze of Ith keep attackers off you
    if (/\bno more than (one|two|three) creatures? can attack\b|\buntap target attacking creature\b|\bcreatures? can't attack you\b/.test(bare)) gives.deter = true;
    // death-trigger doublers (Teysa Karlov, The Masamune) want cards with death triggers
    if (/\bcreature dying causes\b/.test(bare)) wants.dietrig = true;
    if (/\bwhen(ever)? [^.]{0,60}?\bdies?\b/.test(bare) || /\b(afterlife|persist|undying)\b/.test(text)) gives.dietrig = true;
    // cycle 16 (held-back decks): a creature that sacrifices itself (Sakura-Tribe Elder, Spore Frog) dies
    if (/\bcreature\b/.test(types.split("\u2014")[0]) && /(^|\n|, )sacrifice ~[,:]/.test(bare)) gives.deaths = true;

    // granting undying/persist (Mikaeus) re-buys enter triggers, like blink
    // cycle 91: a tutor that puts a creature card onto the battlefield (Green Sun's Zenith, Natural Order, Birthing Pod)
    // brings in a new creature once; it doesn't re-use an enter trigger, so it isn't blink
    if (/\b(have|has|gains?|gets? [^.]* and (have|has)) [^.]*\b(undying|persist)\b/.test(bare)) gives.blink = true;

    // a creature that returns itself from the graveyard (Reassembling Skeleton) is fodder
    if (/\breturn ~ from your graveyard to the battlefield\b/.test(bare)) gives.fodder = true;
    if (/\bcreature\b/.test(types.split("\u2014")[0]) && /\byou may cast ~ from your graveyard\b/.test(bare)) gives.fodder = true; // cycle 23 (Gravecrawler)
    // Skullclamp-style Equipment and small-creature reanimation want fodder
    if (/\bwhenever equipped creature dies\b/.test(bare) || /\breturn (up to (one|two) )?target creature cards? with (power|mana value) \d or less from your graveyard to the battlefield\b/.test(bare))
      wants.fodder = true;
    // catch-up cards (Land Tax, Knight of the White Orchid) want you behind on lands
    if (/\b(an|each) opponent controls more lands than you\b|\bcontrols (at least )?(two )?more lands than you\b/.test(bare)) wants.lowlands = true;
    if (/\bsacrifice (a|an|another|two) (lands?|forests?|plains|islands?|swamps?|mountains?)\b|\breturn (a|an|target) (land|forest|plains|island|swamp|mountain)( card)? you control to (its|their) owner's hand\b/.test(bare) ||
      (/\bland\b/.test(types.split("\u2014")[0]) && /\bsacrifice ~[^.]*\bsearch your library\b/.test(bare)))
      gives.lowlands = true;
    // an Aura on a land (Utopia Sprawl, Wild Growth) is ramp, not gear
    var landAura = /\baura\b/.test(types) && /\benchant ((basic|nonbasic) )?(land|forest|plains|island|swamp|mountain)\b/.test(text);
    // cycle 44 (tester run: Pacifism and Darksteel Mutation counted as gear): an Aura that shuts down or reshapes the
    // creature it enchants is removal, not gear
    var removalAura = /\baura\b/.test(types) && /\benchanted (creature|permanent) (can't attack|can't block|loses all|doesn't untap|is an?\b|becomes an?\b|has base power and toughness)/.test(text) &&
      !/\benchanted creature (gets|has|gains) \+\d/.test(text);
    if (/\b(equipment|aura)\b/.test(types) && !landAura && !removalAura) {
      gives.gear = true;
      if (!/\benchant (land|artifact|enchantment|player|permanent you don't control|creature you don't control|creature an opponent controls)\b/.test(text))
        wants.protect = true; // the creature wearing it has to survive
    }
    // cycle 45 (tester run, Cloud: Ardenn, Inventory Management, Astor cut): gear enablers (equip-cost reducers, attaching,
    // gear tutors, flash gear) are part of the suit-up plan, so they count as gear makers too
    if (!/\b(equipment|aura)\b/.test(types.split("—")[0]) &&
      /\bequip (abilities|costs?)\b[^.]*\b(cost|costs) \{?\d?\}? ?(less|nothing)|\bequip abilities[^.]*cost[^.]*less\b|\battach (any number of |up to one |each |it |that )?(target )?(auras?|equipment)\b|\bfor each aura and equipment you control, you may attach\b|\bsearch your library for an? (equipment|aura)\b|\b(equipment|auras?)( cards?| spells?)? (you control|you cast) (cost|have|gain)[^.]*\b(less|flash|equip)\b|\bequipment you control (have|gain) (flash|equip)|\bpay \{0\} rather than\b[^.]*equip|\bwhenever an equipment you control enters, you may attach\b/.test(bare.replace(/\bequip abilities you activate that target ~ cost[^.]*/g, "")))
      gives.gear = true;
    // cycle 18 (The Speed Demon, Phyrexian Arena): a card that costs you life every turn wants life gain
    if (/\bat the beginning of [^.]*\byou (draw [^.]*\band (you )?)?lose (x|\d+|that much) life\b/.test(bare)) wants.lifegain = true;
    if (/\b(as long as|if) you control a creature\b/.test(bare)) wants.protect = true;
    else if (/\bequipped creature\b|\bwhenever (an|one or more) (equipment|auras?)\b|\b(equipment|auras?) you control\b|\bfor each (aura|equipment)\b|\bequip abilities\b|\bsearch your library for an? (equipment|aura)\b|\b(equipment|aura)( and vehicle)? spells?\b|\b(enchanted or equipped|equipped or enchanted)\b|\b(equipment|aura) cards?\b|\bas long as ~ is (equipped|enchanted)\b/.test(text))
      wants.gear = true;
    if (/\b(instant|sorcery)\b/.test(types)) gives.spells = true;
    if (/\bwhenever you cast (a|an|your first) noncreature spell\b/.test(bare)) wants.noncreature = true; // cycle 23 (Ovika)
    // cycle 11: what a card is (its card types), for payoffs that count them
    var mainTypes = types
      .split("//")
      .map(function (f) {
        return f.split("\u2014")[0];
      })
      .join(" ");
    var subLine = types
      .split("//")
      .map(function (f) {
        return f.split("\u2014")[1] || "";
      })
      .join(" ");
    var before = Object.assign({}, gives);
    if (/\bartifact\b/.test(mainTypes)) gives.artifacts = true;
    if (/\binstant\b/.test(mainTypes) || /\bflash\b/.test(bare)) gives.instant = true;
    if (/\benchantment\b/.test(mainTypes) && !isLand) gives.enchantments = true;
    // cycle 23 (Ovika): artifacts, enchantments and planeswalkers are noncreature spells too (instants and
    // sorceries already link through "spells", so they don't count twice)
    if (!isLand && !/\b(creature|instant|sorcery)\b/.test(mainTypes)) gives.noncreature = true;
    if (/\bplaneswalker\b/.test(mainTypes)) gives.walkers = true;
    if (/\bcreature\b/.test(mainTypes.split(" ")[0] + " " + mainTypes) && !isLand) gives.etb = true;
    // cycle 42: a creature card is a creature spell (Beast Whisperer); set here, from the type alone, so it's typeOnly
    if (/\bcreature\b/.test(mainTypes) && !isLand) gives.crspell = true;
    // cycle 45 (tester run, Jodah: Heroes' Podium at tie-in 0, the legends cut): legends matter
    if (/\blegendary\b/.test(mainTypes) && !isLand) gives.legend = true;
    if (/\b(legendary|historic) (creatures?|spells?|permanents?|cards?|artifacts?|enchantments?|planeswalkers?)\b|\b(another|each|for each) legendary\b|\blegendary creature spell\b/.test(bare.replace(/\benters tapped unless you control a legendary creature\b|\bcosts \{1\} less to activate for each legendary creature you control\b|\btarget (nonland )?historic permanent\b/g, ""))) wants.legend = true; // stage E: incidental checks
    // cycle 43: a sturdy body (toughness 3+, at least 2 over its power) counts for toughness payoffs; type-only
    if (/\bcreature\b/.test(mainTypes) && !isLand && typeof slim.toughness === "number" && slim.toughness >= 3 && slim.toughness >= (slim.power || 0) + 2) gives.tough = true;
    if (/\bsaga\b/.test(subLine)) gives.sagas = true;
    if (/\bsagas?\b|\blore counters?\b|\bfinal chapter\b|\bproliferate\b/.test(bare.replace(/\bsaga\b[^.]*\benters\b[^.]*\./, ""))) wants.sagas = true;
    if (gives.sagas) delete wants.sagas; // a Saga's own chapters aren't a payoff
    if (/\{x\}/.test(String(slim.manaCost || "").toLowerCase()) && !isLand) gives.xspells = true;
    // cycle 18: a defender (the keyword, or a Wall), and a colorless nonland card
    if (!isLand && (/(^|\n)([a-z]+(, | ))*defender(,|\n| |$)/.test(bare) || /\bwall\b/.test(subLine))) gives.defender = true;
    if (!isLand && slim.colorIdentity && slim.colorIdentity.length === 0 && !/\{[wubrg]/.test(String(slim.manaCost || "").toLowerCase()))
      gives.colorless = true;
    var typeOnly = {};
    Object.keys(gives).forEach(function (l) {
      if (!before[l]) typeOnly[l] = true;
    });
    if (!isLand && /\b(creature|artifact|enchantment|planeswalker)\b/.test(mainTypes)) {
      var pips = {};
      (String(slim.manaCost || "").toLowerCase().match(/\{[wubrg]\}/g) || []).forEach(function (p) {
        pips[p] = (pips[p] || 0) + 1;
      });
      if (Object.keys(pips).some(function (p) {
        return pips[p] >= 2;
      }))
        gives.devotion = true;
    }
    // noncombat damage to opponents (combat damage is the "attacks" label)
    // cycle 90 (plan review: Crackle with Power, Chandra, Hope's Beacon, Screaming Nemesis): "any other target" and "each
    // of up to N targets" can be players too
    // cycle 91: also "deals damage equal to its power to any target" (Fling, Soul's Fire, Terror of the Peaks, Warstorm Surge);
    // not when it hits only creatures (Rabid Bite)
    if (/\bdamage to (each opponent|each player|any target|any other target|each of up to [a-z]+ targets|target player|target opponent|each of your opponents|that player|target player or planeswalker|that source's controller|the source's controller|its controller)\b|\bdamage equal to [^.]*? to (each opponent|each player|any target|any other target|target player|target opponent|each of your opponents|that player|the player|defending player|its controller)\b/.test(text.replace(/\bcombat damage\b/g, "")))
      gives.burn = true;
    // grants ninjutsu to creature cards: big creatures come in without being cast
    if (/\b(has|have) ninjutsu\b/.test(bare)) {
      wants.big = true;
      wants.attacks = true;
    }
    var permanentCard = /\b(creature|artifact|enchantment|planeswalker|battle)\b/.test(types);
    if (!isLand && permanentCard && typeof slim.cmc === "number" && slim.cmc >= BIG_CMC)
      gives.big = true;
    // cycle 44 (tester run: Secrets of the Dead): "whenever you cast a spell from your graveyard" pays off the graveyard
    if (/\bwhenever you cast (an|a|your)[^.]*(instant|sorcery|noncreature)\b|\bprowess\b|\bmagecraft\b|\bwhenever you cast a spell\b(?! with)(?! that)(?! from)|\bwhenever you cast your second spell each turn\b|(?<!their )\bsecond spell (you cast )?each turn\b|\b(instant and sorcery|instant and\/or sorcery|instant or sorcery) cards (are )?in your graveyard\b/.test(text))
      wants.spells = true;
    // cycle 44 (tester run: Dualcaster Mage, Archaeomancer, Baral, Goblin Electromancer offered as cuts in Veyran): a
    // permanent that makes instants and sorceries cheaper, copies them or gets them back is the spells plan too
    if (!/\b(instant|sorcery)\b/.test(mainTypes) && /\b(instant and sorcery|instant or sorcery|instant|sorcery) spells you cast cost \{\d+\} less\b|\bcopy target (instant or sorcery |instant |sorcery )?spell\b|\b(when|whenever) you next cast an? (instant or sorcery|instant|sorcery) spell\b|\breturn (up to (one|two) )?target (instant or sorcery|instant|sorcery) card\b|\b(instant or sorcery|instant|sorcery) card [^.]*\bgains? flashback\b/.test(bare))
      wants.spells = true;
    // cycle 90: a payoff for any player's noncreature spell that grows ~ or helps you (Medusa, Inhuman Queen); not a
    // counter that isn't growth (Charitable Levy) or a punisher aimed at "that player"
    if (/\bwhenever a player casts (a|an) (noncreature|instant or sorcery|instant|sorcery) spell, (put (a|an|one) \+1\/\+1 counters? on ~|you (may )?(draw|create|scry|gain|put|add)\b)/.test(bare))
      wants.spells = true;
    // review of cycle 90: a spell whose artifact sacrifice is optional (kicker, or instead of paying mana: Deadly Precision,
    // Stir Up Trouble, Eject the Warp Core) doesn't need artifacts; a required one (Deadly Dispute, Hellish Sideswipe) does
    var optSac = /\bkicker\W+sacrifice an artifact or creature\b|\bpay \{\d+\} or sacrifice an artifact or creature\b|\bsacrifice an artifact or creature or pay \{\d+\}/;
    if (wants.treasure && /\b(instant|sorcery)\b/.test(mainTypes) && optSac.test(bare) &&
      !/\bsacrifice (a|an|x|one or more|two) (treasures?|artifacts?|clues?|foods?)\b|\bwhenever you sacrifice\b|\btreasures? (tokens? )?you control\b|\bfor each treasure\b|\bnumber of treasures\b|\bmana from a treasure\b/.test(bare.replace(new RegExp(optSac.source, "g"), "")))
      delete wants.treasure;
    // review of cycle 90: a card that gives itself away while it draws for whoever holds it (Humble Defector, Pendant of
    // Prosperity, Yes Man) is a group hug gift; one that gives itself away as a drawback (Akroan Horse, Jinxed Idol) isn't
    if (/\b(target|an) opponent gains control of (~|it\b)|\benters under the control of an opponent\b/.test(bare) && /\{t\}[^:\n]{0,30}: [^\n]*\bdraws?\b/.test(bare))
      gives.hug = true;
    // cycle 91: an offer the other players may take (HUG_OFFER) is group hug; not when it is bait (HUG_BAIT, read in the rest
    // of that ability), not "may have you draw", and not a creature's own enter, cast or echo trigger that hands opponents
    // cards, lands or creatures as a drawback that pays for its size (Hunted Wumpus, Boldwyr Heavyweights), unless you get
    // the same (Tataru Taru)
    if (!gives.hug && bare.split("\n").some(function (line) {
      var ss = line.split(/\.\s/);
      return ss.some(function (s, i) {
        return HUG_OFFER.test(s) && !HUG_BAIT.test(ss.slice(i).join(". ")) &&
          !(/\bcreature\b/.test(mainTypes) && /^\s*when (~|this creature)('s echo cost is paid| enters)\b|^\s*when you cast (~|this spell)(?![a-z])/.test(s) &&
          !/\byou (draw|create|gain|put|search)\b|\bfor each (opponent|player) who\b/.test(s));
      });
    }))
      gives.hug = true;
    // a card only pays off its own label when it says so for others too
    // cycle 42 (Boggart Trawler // Boggart Bog, Glasspool Mimic): a spell whose back face is a land is a land drop
    // when played that way, not ramp; its roles come from the front face
    var roleBare = bare.replace(/\bwhenever (an|each) opponent draws (a|their)[^.]*\.?/g, function (m) { return /\byou (may )?draw\b/.test(m) ? m : ""; }); // cycle 44: Smothering Tithe isn't your card draw
    if (!isLand && slim && slim.oracle != null && slim.text != null && slim.oracle !== slim.text && /\/\/[^\/]*\bland\b/i.test(String(slim.typeLine || "")))
      roleBare = CS.synText({ name: slim.name, typeLine: slim.typeLine, text: slim.oracle }).replace(/\([^)]*\)/g, "").replace(/\bwhenever (an|each) opponent draws (a|their)[^.]*\.?/g, function (m) { return /\byou (may )?draw\b/.test(m) ? m : ""; });
    var drawText = slim._blendSchema === 1 ? roleBare : ownDrawText(roleBare);
    var allRoles = {};
    if (!isLand)
      CS.SYN_ROLES.forEach(function (r) {
        if (r.re.test(r.key === "ramp" ? CS.rampText(roleBare) : r.key === "draw" ? drawText : roleBare)) allRoles[r.key] = true;
      });
    // cycle 19 (Kozilek, Butcher of Truth in Zimone; Leap and Arcane Denial): a role that comes only
    // from a rider is a side job. "Draw a card." on a pump spell or a counterspell is a cantrip. A big
    // card's cast trigger (castRoles) is a side job only in a deck that puts it into play for free
    // (CS.deckProfile and CS.swapSuggestions decide). Side jobs don't count toward role counts, role
    // swaps or "more X than the deck needs".
    var roles = allRoles;
    var sideRoles = {};
    var castRoles = {};
    if (!isLand && Object.keys(allRoles).length) {
      var mainText = roleBare;
      if (permanentCard && typeof slim.cmc === "number" && slim.cmc >= BIG_CMC) {
        var noCast = roleBare.replace(/\bwhen you cast (this spell|~)[^.]*\.?/g, "");
        CS.SYN_ROLES.forEach(function (r) {
          if (allRoles[r.key] && !r.re.test(r.key === "ramp" ? CS.rampText(noCast) : noCast)) castRoles[r.key] = true;
        });
      }
      if (/\b(instant|sorcery)\b/.test(mainTypes)) {
        var noCantrip = mainText.replace(/(^|\n|\. )(you )?draw a card( at the beginning of the next turn's upkeep)?\./g, "$1");
        var other = CS.SYN_ROLES.some(function (r) {
          return r.key !== "draw" && r.re.test(r.key === "ramp" ? CS.rampText(noCantrip) : noCantrip);
        }) || /\btarget ([a-z]+ )?creature\b|\bcreatures you control (get|gain)\b/.test(noCantrip);
        if (other) mainText = noCantrip;
      }
      // cycle 23 (Ovika's 30 rocks read as 24 card draw): a noncreature permanent that makes mana and
      // draws only by sacrificing itself is ramp; the draw is a side job
      if (permanentCard && !/\bcreature\b/.test(mainTypes) && allRoles.ramp && allRoles.draw) {
        var noSacDraw = mainText.replace(/(^|\n)[^\n]*\bsacrifice ~[^\n:]*:[^\n]*/g, "$1");
        var drawRe = CS.SYN_ROLES.filter(function (r) {
          return r.key === "draw";
        })[0].re;
        if (!drawRe.test(noSacDraw)) mainText = noSacDraw;
      }
      // cycle 45 (tester run, Krenko: Goblin Bombardment counted as removal): a permanent whose only "removal" is a pinger
      // fed by sacrificing your own creatures, or a death trigger, is an engine, not spot removal
      if (permanentCard && allRoles.removal) {
        var noPing = mainText.replace(/(^|\n)[^\n]*(\bsacrifice (a|an|another|two|three|x) [^\n:]*:|\bwhenever [^\n,]*\bdies\b)[^\n]*\bdeals? \d+ damage\b[^\n]*/g, "$1");
        var remRe = CS.SYN_ROLES.filter(function (r) {
          return r.key === "removal";
        })[0].re;
        if (!remRe.test(noPing)) mainText = noPing;
      }
      if (mainText !== roleBare) {
        roles = {};
        CS.SYN_ROLES.forEach(function (r) {
          if (allRoles[r.key] && r.re.test(r.key === "ramp" ? CS.rampText(mainText) : mainText)) roles[r.key] = true;
        });
        Object.keys(allRoles).forEach(function (k) {
          if (!roles[k]) sideRoles[k] = true;
        });
      }
    }
    // cycle 45 (tester run, Sauron: "Removal 17" with about 5 real): a creature whose removal fires only when it dies,
    // is cycled or discarded, or at each combat can't be aimed when it's needed; that's a side job
    if (!isLand && /\bcreature\b/.test(mainTypes) && !/\b(instant|sorcery)\b/.test(mainTypes) && (roles.removal || roles.wipes)) {
      var onDemand = roleBare.split("\n").filter(function (l) {
        return !/^(when|whenever) (~|this creature) dies\b|\bwhen(ever)? you (cycle|discard)\b|\bcycle or discard\b|^cycling\b|\bat the beginning of each combat\b/.test(l);
      }).join("\n");
      ["removal", "wipes"].forEach(function (k) {
        var re = (CS.SYN_ROLES.filter(function (r) {
          return r.key === k;
        })[0] || {}).re;
        if (roles[k] && re && !re.test(onDemand)) {
          if (roles === allRoles) {
            roles = {};
            Object.keys(allRoles).forEach(function (x) {
              roles[x] = true;
            });
          }
          delete roles[k];
          sideRoles[k] = true;
        }
      });
    }
    if (allRoles.protection) gives.protect = true;
    // cycle 42 (Aveline de Grandpre): one keyword the deck pays off. A creature with it, or a card that gives it
    // to your creatures, gives "kw<keyword>"; a card that pays off your creatures with it wants it
    var kwOwn = slim.keywords || [];
    // cycle 91: also an emblem an opponent gets, creatures in combat with this one (OPP_SIDE), and a grant to a creature an
    // opponent controls (Kitt Kanto: "target creature that player controls gets +2/+2 and gains trample ... goad that creature")
    var kwText = bare.replace(/\b(its controller|that player|that creature's controller|target opponent|each opponent|its owner) (creates?|puts?)\b[^.]*/g, "").replace(OPP_SIDE, "")
      .replace(/\b(target )?creatures? (that player|an opponent|target opponent|defending player|your opponents|you don't) controls? (gets?|gains?|has|have)\b[^.]*/g, "")
      .replace(/\b(if|unless|whether|as long as|while)( [^,.;:]{1,30}?)? (has|have)\b|\b(that|which) (doesn't |don't |does not |do not )?(has|have)\b/g, "$1$4"); // cycle 90; review: "that doesn't have"
    KW_MATTERS.forEach(function (k) {
      var lab = "kw" + k.replace(/ /g, "");
      if (new RegExp("\\bcreatures? you control with " + k + "\\b|\\b(other )?" + k + " creatures you control\\b").test(bare)) wants[lab] = true;
      var hasKw = /\bcreature\b/.test(mainTypes) && !isLand && kwOwn.indexOf(k) !== -1;
      var grants = new RegExp("\\b(creatures|[a-z]+s) you control (have|gain|get [^.]*and (have|gain)) [^.]*\\b" + k + "\\b|\\b(equipped|enchanted) creature (has|gains|gets [^.]*and (has|gains)) [^.]*\\b" + k + "\\b").test(bare);
      // cycle 90: grants to one creature or to itself, tokens made with it (Hornet Nest) and keyword counters (Gift of the Viper);
      // read without tokens or counters an opponent gets (Swan Song) and without conditions ("if that creature has flying")
      if (!grants && !forOpponents({ text: bare }) && new RegExp("\\b(gains?|have|has)( [a-z]+,?){0,4} " + k + "\\b|\\bcreature tokens? with( [a-z]+,?){0,4} " + k + "\\b|\\b" + k + " counters?\\b").test(kwText)) grants = true;
      if (hasKw || grants) gives[lab] = true;
    });
    // cycle 19 (Rayami): commanders that borrow keywords (Rayami, Odric, Kathril, Majestic Myriarch,
    // Concerted Effort) want creatures with keywords; any creature with a combat keyword gives one
    var KW = "(flying|first strike|double strike|deathtouch|haste|hexproof|indestructible|lifelink|menace|protection|reach|trample|vigilance)";
    if (new RegExp("\\b" + KW + "(, (and )?" + KW + "){3,}").test(bare) &&
      /\bthe same is true for\b|\bamong\b|\bif (a|any) creature\b|\bas long as (an|a|you control a)\b/.test(bare))
      wants.keywords = true;
    var kwHas = (slim.keywords || []).some(function (k) {
      return new RegExp("^" + KW + "$").test(k);
    }) || new RegExp("(^|\\n)" + KW + "( from [a-z ]+)?((, | and )" + KW + "( from [a-z ]+)?)*[ ]*(\\n|$)").test(bare);
    if (/\bcreature\b/.test(mainTypes) && !isLand && kwHas) gives.keywords = true;
    // Rayami exiles dying creatures to borrow their keywords: it wants creatures to die
    if (/\bif (a|another) (nontoken )?creature (an opponent controls )?would die\b/.test(bare)) wants.deaths = true;
    // cycle 19 (Graduation Day in Elsha): heroic. Spells and Auras that target your own creature give it;
    // "whenever you cast a spell that targets a creature" and heroic want it
    // cycle 90: a spell whose back face is a land (Legion Leadership // Legion Stronghold) is still cast as a pump spell
    if ((!isLand || /\b(instant|sorcery)\b/.test(faceTypes[0])) && (/\b(instant|sorcery)\b/.test(mainTypes) || (/\baura\b/.test(types) && /\benchant creature\b/.test(text))) &&
      /\btarget creature( you control)? (gets \+|gains?|has|can't be blocked|becomes)|\bput (a|an|one|two|three|x) \+1\/\+1 counters? on target creature\b|\buntap target creature\b|\benchanted creature (gets \+|has|gains?)|\bdouble (target creature's power|the power( and toughness)? of target creature)\b|\btarget creatures( you control)? each (get \+|gain)/.test(bare)) // cycle 90: Bulk Up, Unleash Fury, Epic Fight
      gives.heroic = true;
    // cycle 48 (the Voltron sweep): "targets ~," never matched \b after the ~ (Zada, Hedron Grinder; heroic legends)
    if (/\bwhenever you cast (a|an) ([a-z]+ )*spells? that targets? (~|a creature|one or more creatures|only ~|a creature you control)(?![a-z])|(^|\n)heroic\b|\bwhenever ~ becomes the target of a spell( or ability)? you control\b/.test(bare))
      wants.heroic = true;
    // cycle 12: a creature with a {T} ability (a mana Elf) taps itself, which
    // "whenever ... becomes tapped" commanders (Dionus) pay off
    if (/\bcreature\b/.test(mainTypes) && !isLand && /\{t\}/.test(bare)) gives.tap = true;
    // a noncreature spell with 4 or more mana spent, for "if at least four mana
    // was spent" payoffs (The Emperor of Palamecia, Tellah); X spells count
    if (!isLand && !/\bcreature\b/.test(mainTypes) && ((typeof slim.cmc === "number" && slim.cmc >= 4) || gives.xspells)) {
      if (!gives.bigspell) typeOnly.bigspell = true;
      gives.bigspell = true;
    }
    if (allRoles.draw) gives.drawing = true; // cycle 11: for "whenever you draw a card" payoffs
    // cycle 15 missed-synergy scan (57 decks): evasive creatures for combat-damage
    // and ninjutsu commanders (Satoru, Gonti); ability copiers (Strionic
    // Resonator, Rings of Brighthearth, Felix Five-Boots); untappers (Dramatic Reversal)
    if (/\bcreature\b/.test(mainTypes) && !isLand &&
      (/(^|\n)[a-z ,]*\b(flying|menace|skulk|shadow|horsemanship|fear|intimidate)\b[a-z ,]*(\n|$)/.test(bare) || /~ (can't block and )?can't be blocked\b/.test(bare)))
      gives.evasion = true;
    // cycle 45 (tester run, Sauron: Rogue's Passage at tie-in 0): a noncreature that makes a creature unblockable is evasion
    if (!/\bcreature\b/.test(mainTypes) && /\btarget creature( you control)? can't be blocked\b|\bcreatures? you control (gain|have) [^.]*\bcan't be blocked\b/.test(bare)) gives.evasion = true;
    // cycle 46 (wording sweep; wave 5 Yuriko: Tetsuko Umezawa, Wingcrafter): making other creatures hard to block, creature or not
    var EV = "(flying|menace|fear|shadow|intimidate|skulk|horsemanship|can't be blocked)";
    if (!isLand && (new RegExp("\\bcreatures you control with (power|toughness|power or toughness) \\d or less (have [^.]*)?can't be blocked\\b|\\b(other )?([a-z]+ )?creatures you control (have|gain) [^.]*\\b" + EV + "|\\b(both creatures|enchanted creature|equipped creature|that creature|target creature( you control)?|another target (attacking )?creature)( gets [^.]* and)? (has|have|gains?|can't be blocked)\\b[^.]*?" + EV + "|\\btarget creature( you control)?( with [^.]{1,30}?)? can't be blocked\\b|\\bput (a|your choice of a) [^.]*\\b(flying|menace) counter").test(bare)))
      gives.evasion = true;
    // cycle 46 (wave 5 Kenrith: Training Grounds at "little fit"): cheaper activated abilities, and the cards that pay for them
    if (!isLand && /\b(activated|[a-z-]+) abilities (of [^.]*?)?(you activate )?cost \{(\d+|x)\} less\b|(?<!(this ability|~|it) )\bcosts? \{(\d+|x)\} less to activate\b|\bhave all activated abilities of\b|\bspend this mana only to activate abilities\b/.test(bare))
      gives.actcost = true;
    var paid = (bare.match(/(^|\n)([^\n:]*\{[^\n:]*):(?! add\b)[^\n]*/g) || []).filter(function (l) {
      return !/\badd \{|\badd (one|two|three|x) mana\b|^\s*(equip|ninjutsu|cycling|[a-z]+cycling|level up|outlast|reconfigure|crew|channel|exhaust|boast|grandeur)\b|\bactivate (each exhaust ability )?only once\b/.test(l) && /\{\d+\}|\{[wubrgcx]\}/.test(l.split(":")[0]);
    }).length;
    if (/\bcreature\b/.test(mainTypes) && paid >= 2) wants.actcost = true;
    if (/\bwhenever you activate an ability\b|\bactivated abilities of creatures you control\b/.test(bare)) wants.actcost = true;
    // cycle 90 (plan review: the TMNT sneak cards): sneak returns an unblocked attacker, as ninjutsu does
    if (/\bninjutsu\b|(^|\n)sneak \{|\bha(s|ve) sneak\b|\bwhenever (a|one or more|another)( other)? creatures?( you control)? deals? combat damage to (a player|an opponent|one of your opponents)\b|\bwhenever (a|an|one or more)( other)? (army|armies) you control deals? combat damage to (a player|an opponent|one of your opponents)\b|\bwhenever a creature deals combat damage to one of your opponents\b/.test(bare))
      wants.evasion = true;
    if (/\bcopy (target|that|it|the) (activated or triggered |triggered |activated )?abilit(y|ies)\b|\bcopy that ability\b|\btriggers? an additional time\b/.test(bare))
      gives.copyab = true;
    if (/\b(number of|for each) lands? you control\b|\bwhere x is the number of lands\b/.test(bare)) wants.landfall = true; // cycle 45: Seismic Sense
    var um = /\buntap (all|each|target|x target|another target|up to (one|two|three|x) target|up to (one|two|three|x) other target)( other)? (nonland )?(permanents?|artifacts?|creatures?|lands?)( and lands)?( you control)?\b/.exec(bare);
    if (um) {
      // cycle 16: an untapper of creatures only (Retreat to Coralhelm) doesn't help a mana rock
      if (!/^creature/.test(um[6])) gives.untap = true;
      if (!/^(artifact|land)/.test(um[6])) gives.untapc = true;
    }
    // (cycle 16: "{T}: Add one mana of any color" is a mana ability too, so Birds of Paradise isn't a tap-ability creature)
    if (!isLand && /\{t\}(?![^:]*: add (\{|one|two|three|x|that much|an amount|[a-z]+ mana))[^:\n]*:/.test(bare)) {
      // a tap ability that isn't only mana
      if (/\bcreature\b/.test(mainTypes)) wants.untapc = true;
      else wants.untap = true;
    }
    // a creature whose mana grows with the board (Priest of Titania, Kami of Whispered Hopes) is worth untapping
    if (!isLand && /\bcreature\b/.test(mainTypes) && /\{t\}[^:\n]*: add [^.\n]*\b(for each|equal to|where x is)\b/.test(bare)) wants.untapc = true;
    if (!isLand && /\}: untap ~/.test(bare)) wants.copyab = true; // Basalt Monolith wants Rings of Brighthearth
    // cycle 26 (Marvin cut as "works with almost nothing else" in a deck of mana Elves): a creature that borrows your
    // creatures' activated abilities taps for their mana and abilities, so untappers and tap-ability creatures feed it
    if (!isLand && /\bcreature\b/.test(mainTypes) && /\b(has|have|gains?) all activated abilities of (all |each )?(other )?(creatures?|permanents?)( cards?)?( you control| in (all )?graveyards?| exiled with ~)?\b/.test(bare)) {
      wants.untapc = true;
      wants.tap = true;
    }
    if (!isLand && /\bartifact\b/.test(mainTypes) && /\{t\}[^:\n]*: add \{/.test(bare)) wants.untap = true; // mana rocks (Dramatic Reversal)
    // creature types: from creature type lines, and from tokens it makes
    var subtypes = {};
    types.split("//").forEach(function (face) {
      var parts = face.split("\u2014");
      if (parts.length > 1 && /\b(creature|kindred|tribal)\b/.test(parts[0])) // cycle 90: Kindred spells (Bitterblossom) too
        parts[1].trim().split(/\s+/).forEach(function (s) {
          if (s && !/^(aura|equipment|vehicle)$/.test(s)) subtypes[s] = true; // cycle 90: not a Kindred Aura's or Equipment's own subtype
        });
    });
    types.split("//").forEach(function (face) {
      var parts = face.split("\u2014");
      if (parts.length > 1 && /\bland\b/.test(parts[0]))
        parts[1].trim().split(/\s+/).forEach(function (s) {
          if (s && !/^(plains|island|swamp|mountain|forest)$/.test(s)) subtypes[s] = true;
        });
    });
    var tokenTypes = {};
    var tm = text.match(/\b\d+\/\d+ [a-z ,]*?\b([a-z]+) creature tokens?\b/g) || [];
    tm.forEach(function (m) {
      var w = /([a-z]+) creature tokens?$/.exec(m);
      if (w) tokenTypes[w[1]] = true;
      // cycle 45 (tester run, Teval): "2/2 black Zombie Druid creature token" is a Zombie and a Druid
      m.replace(/^\d+\/\d+ /, "").replace(/ creature tokens?$/, "").split(/[ ,]+/).forEach(function (tt) {
        if (tt && !/^(white|blue|black|red|green|colorless|and|legendary|artifact|enchantment|snow|a|an|tapped|attacking)$/.test(tt)) tokenTypes[tt] = true;
      });
    });
    if (/\bmobilize\b/.test(text)) tokenTypes.warrior = true;
    // cycle 20: Scryfall Tagger tags fill what the text rules miss (data/card_tags.json, see CS.setCardTags).
    // A tag only adds; it never removes a reading. A role the text reads as a rider (a cantrip) stays a side job.
    var tagJobs = {};
    var preTag = { gstax: !!gives.stax, wstax: !!wants.stax, wattacks: !!wants.attacks }; // review of cycle 90
    var tagCodes = TAG_CARDS ? TAG_CARDS[CS.nameKey(slim && slim.name)] : null;
    if (tagCodes)
      String(tagCodes)
        .split(" ")
        .forEach(function (code) {
          var kind = code.charAt(0);
          var key = TAG_CODE[code.slice(1)] || code.slice(1);
          if (kind === "g") gives[key] = true;
          else if (kind === "w") wants[key] = true;
          // cycle 44 (tester run: Strip Mine and Ghost Quarter counted as removal, then cut as spare removal): a land is a land
          else if (kind === "r" && !sideRoles[key] && !castRoles[key] && !(isLand && key === "removal")) roles[key] = true;
          else if (kind === "j") tagJobs[key] = true;
        });
    // review of cycle 90: the text wins over two Tagger codes, so a rebuilt tag file can't bring them back: a punisher
    // reads drain, not stax (Tagger's draw-hate and hatebear tags); a noncombat or spell damage doubler doesn't want attacks
    if (tagCodes && PUNISHER.test(bare)) {
      if (!preTag.gstax) delete gives.stax;
      if (!preTag.wstax) delete wants.stax;
    }
    if (tagCodes && !preTag.wattacks && DOUBLER_NONCOMBAT.test(bare)) delete wants.attacks;
    if (roles.draw && drawText !== roleBare && !CS.SYN_ROLES.some(function (r) {
      return r.key === "draw" && r.re.test(drawText);
    })) {
      delete roles.draw;
      delete gives.drawing;
    }
    // cycle 43 (cycle 37's goad fix: Nelly read as pillow fort because the deter label matches goad text)
    if ((gives.forced || wants.forced) && (gives.deter || wants.deter)) {
      var notGoad = bare.replace(/\bgoad(s|ed)?\b[^.]*|\battacks? each combat if able\b|\battacks? a player other than you\b|\bwhenever (an opponent|a player) attacks (another one of your opponents|one of your opponents|a player other than you)\b/g, "");
      if (!DETER_GIVES.test(notGoad) && !/\bno more than (one|two|three) creatures? can attack\b|\buntap target attacking creature\b|\bcreatures? can't attack you\b/.test(notGoad)) delete gives.deter;
      if (!/\byou become the monarch\b/.test(notGoad)) delete wants.deter;
    }
    if (/\badditional combat (phases?|steps?)\b/.test(bare)) gives.combats = true; // cycle 43 (37): extra combats
    return {
      tagJobs: tagJobs, // cycle 20: plan jobs from tags ("win": an alternate win, extra turns, poison)
      gives: gives,
      wants: wants,
      roles: roles,
      sideRoles: sideRoles, // cycle 19: roles from a rider (a cantrip; a big card's cast trigger in a deck that cheats it in)
      castRoles: castRoles, // cycle 19: roles that come only from a big card's cast trigger
      subtypes: subtypes,
      tokenTypes: tokenTypes,
      text: text,
      land: isLand,
      typeOnly: typeOnly,
    };
  };

  /**
   * Sums up a deck for scoring: each deck card's traits (commander marked),
   * label counts, creature-type counts, role counts.
   * `deckSlims`: slim cards for the deck (the commander included);
   * `commanderName`: which one is the commander.
   */
  /** Cycle 19: moves a big card's cast-trigger roles to its side jobs when the deck cheats big cards in. */
  CS.applyCastSide = function (traits, cards) {
    var keys = Object.keys((traits && traits.castRoles) || {});
    if (!keys.length) return traits;
    // the commander cheats big cards in, or three or more cards do (one reanimation spell isn't a plan)
    var cheats = (cards || []).some(function (d) {
      return d.commander && d.id !== traits.id && d.wants && d.wants.big;
    }) || (cards || []).filter(function (d) {
      return d.id !== traits.id && d.wants && d.wants.big;
    }).length >= 3;
    if (!cheats) return traits;
    keys.forEach(function (k) {
      if (!traits.roles[k]) return;
      if (traits.roles === traits.sideRoles) return;
      var r = Object.assign({}, traits.roles);
      delete r[k];
      traits.roles = r;
      traits.sideRoles[k] = true;
    });
    return traits;
  };

  /**
   * Cycle 43 (cycle 37's design): the deck's commander as one card. One commander: that card (the same object).
   * Two: a merged team view with both cards' labels, roles, types and text, `team` (names, main first),
   * `teamIds` and `parts`; `id` and `name` stay the main commander's, so anything keyed to it is unchanged.
   */
  var TEAM_MERGE = ["gives", "wants", "roles", "sideRoles", "castRoles", "subtypes", "tokenTypes", "typeOnly", "tagJobs"];
  CS.teamOf = function (cards) {
    var cmds = (cards || []).filter(function (c) {
      return c && c.commander;
    });
    if (cmds.length < 2) return cmds[0] || null;
    var main = cmds.filter(function (c) {
      return c.main;
    })[0] || cmds[0];
    var parts = [main].concat(cmds.filter(function (c) {
      return c !== main;
    }));
    var team = {};
    Object.keys(main).forEach(function (k) {
      team[k] = main[k];
    });
    TEAM_MERGE.forEach(function (k) {
      if (!main[k] || typeof main[k] !== "object") return;
      var o = {};
      parts.forEach(function (c) {
        Object.keys(c[k] || {}).forEach(function (l) {
          if (c[k][l]) o[l] = c[k][l];
        });
      });
      team[k] = o;
    });
    team.text = parts.map(function (c) {
      return c.text || "";
    }).join("\n");
    team.team = parts.map(function (c) {
      return c.name;
    });
    team.teamIds = parts.map(function (c) {
      return c.id;
    });
    team.parts = parts;
    return team;
  };

  /**
   * `answer` (cycle 34, optional): the player's plan answer (CS.cleanPlanAnswer). When it differs from the
   * app's read, the route is the answer's and `route.steer` says which plans were added and turned down.
   */
  CS.deckProfile = function (deckSlims, commanderName, answer) {
    // cycle 43: one name or a list (main commander first): every listed commander is a commander card
    var cmdKeys = (Array.isArray(commanderName) ? commanderName : [commanderName]).map(function (n) {
      return CS.nameKey(n || "");
    }).filter(function (k, i, a) {
      return k !== "" && a.indexOf(k) === i;
    });
    var cmdKey = cmdKeys[0] || "";
    var cards = [];
    var seen = {};
    var hooks = {};
    cmdKeys.forEach(function (key) {
      (deckSlims || []).forEach(function (s) {
        if (!s || CS.nameKey(s.name) !== key) return;
        var h = CS.commanderHooks(s);
        Object.keys(h).forEach(function (k) {
          if (!(k in hooks)) hooks[k] = h[k]; // the main commander's hooks first
        });
      });
    });
    (deckSlims || []).forEach(function (s) {
      if (!s) return;
      // cycle 42 (Marrow-Gnawer's 29 Rat Colony): copies of one card count as that many cards
      var q = typeof s.copies === "number" && s.copies > 1 ? Math.floor(s.copies) : 1;
      if (seen[s.id]) {
        if (seen[s.id] !== true) seen[s.id].copies += q;
        return;
      }
      seen[s.id] = true;
      if (CS.isBasicLand(s.name)) return;
      var t = CS.cardTraits(s);
      seen[s.id] = t;
      t.copies = q;
      t.id = s.id;
      t.name = s.name;
      t.commander = cmdKeys.indexOf(CS.nameKey(s.name)) !== -1;
      if (t.commander && cmdKeys.length > 1) t.main = CS.nameKey(s.name) === cmdKey; // cycle 43
      if (t.commander) {
        Object.keys(t.typeOnly || {}).forEach(function (l) {
          delete t.gives[l];
        });
        if (hooks.castMin) t.wants.cast = true;
        if (hooks.ncMin) { delete t.wants.noncreature; delete t.wants.spells; t.wants["nc" + hooks.ncMin] = true; } // cycle 45: Y'shtola
        if (hooks.permMin) t.wants.animate = true;
        if (hooks.oneTurn) t.wants.oneturn = true;
        if (hooks.level) t.wants.pump = true; // cycle 43 (Kudo)
        if (hooks.level && hooks.level.p <= 3) t.gives.small = true; // cycle 43: every other creature on the table is small
        if (hooks.smallMax != null) t.wants.small = true; // cycle 43 (Ezuri)
        // cycle 15: a commander with a triggered or activated ability wants it copied
        if (/\bwhenever\b|\bat the beginning of\b|(^|\n)[^\n:]*\}[^\n:]*: /.test(t.text.replace(/\([^)]*\)/g, ""))) t.wants.copyab = true;
      } else applyHooks(t, s, hooks);
      cards.push(t);
    });
    // cycle 19: in a deck that puts big cards into play for free (Zimone), their cast triggers are side jobs
    cards.forEach(function (c) {
      CS.applyCastSide(c, cards);
    });
    var typeCount = {};
    // cycle 45 (tester run, Toph: about 30 artifacts read as 11 landfall feeders): a card that makes a type into lands
    // ("nontoken artifacts you control are lands") makes every card of that type a land drop when it enters
    var asLands = {};
    cards.forEach(function (c) {
      var m = /\b(nontoken )?(artifacts|creatures|enchantments) you control are [^.]*\blands?\b/.exec(String(c.text || ""));
      if (m) asLands[m[2].replace(/s$/, "")] = true;
    });
    if (Object.keys(asLands).length) {
      var typeOf = {};
      (deckSlims || []).forEach(function (s) {
        if (s) typeOf[s.id] = String(s.typeLine || s.types || "").toLowerCase().split("//")[0];
      });
      cards.forEach(function (c) {
        var tl = typeOf[c.id] || "";
        if (!c.land && Object.keys(asLands).some(function (k) {
          return new RegExp("\\b" + k + "\\b").test(tl);
        })) c.gives.landfall = true;
      });
    }
    var roleCount = {};
    cards.forEach(function (c) {
      var k = c.copies > 1 ? c.copies : 1; // cycle 42
      var w = c.commander ? 3 : k;
      Object.keys(c.subtypes).forEach(function (s) {
        typeCount[s] = (typeCount[s] || 0) + w;
      });
      Object.keys(c.tokenTypes).forEach(function (s) {
        typeCount[s] = (typeCount[s] || 0) + w;
      });
      Object.keys(c.roles).forEach(function (r) {
        if (c.land && r === "draw") return; // cycle 45 (tester run, Teval: Cephalid Coliseum): a land that draws once is a land
        if (r === "removal" && c.roles.wipes) return; // cycle 45 (tester run, Ur-Dragon): a card counts once, as a wipe
        roleCount[r] = (roleCount[r] || 0) + k;
      });
    });
    var route = CS.deckRoute(cards, deckSlims); // cycle 19: Voltron; cycle 20: every archetype (kind, also, power)
    if (answer && !answer.skipped && (answer.runs.length || (answer.v === 2 ? answer.wins.length || answer.off.length : answer.wins))) route = answerRoute(route, answer, cards, deckSlims); // cycle 34
    var cmdCard = CS.teamOf(cards); // cycle 43: two commanders read as one team
    // cycle 23 (Shroofus: the pump spells were its top cut ideas): when the deck wins by suiting up the
    // commander, spells that target it and gear feed the commander itself
    // cycle 48: not when the commander grows itself (Animar, Korvold, Zimone): that's no suit-up plan
    if (route && route.kind === "voltron" && route.suit !== "self" && cmdCard) {
      (cmdCard.parts || [cmdCard]).concat(cmdCard.parts ? [cmdCard] : []).forEach(function (c) {
        c.wants.heroic = true;
        c.wants.gear = true;
      });
    }
    return {
      cards: cards,
      commander: cmdCard,
      typeCount: typeCount,
      roleCount: roleCount,
      hooks: hooks,
      route: route,
    };
  };

  /** Creature types a card's text names as a group ("Warriors you control"). */
  function namedTypes(text, typeCount, allowCommon) {
    var out = [];
    Object.keys(typeCount).forEach(function (t) {
      // cycle 23 (Winota names Humans): a common type counts when the commander itself names it
      if ((COMMON_TYPES[t] && !allowCommon) || t.length < 3) return;
      var plural = kinPlural(t); // cycle 90
      var re = new RegExp("\\b(" + t + "|" + plural + ")\\b(?! creature tokens?)(?! token)");
      // naming a type only to make tokens of it isn't a payoff
      var stripped = text.replace(/\bcreate\b[^.]*\btokens?\b/g, "");
      if (re.test(stripped)) out.push(t);
    });
    return out;
  }

  var SYN_K = 7; // squash constant: tuned so a typical strong pick lands near 70-85
  var CMD_BONUS = 2; // extra raw score per label shared with the commander (at most two)

  /**
   * Scores one card against a deck profile. Returns
   * {score (0-100), raw, reasons: [string], links: {label: count}}.
   * `skipId` leaves one deck card out (for scoring the deck's own cards).
   */
  CS.fitScore = function (slim, profile, skipId, traits) {
    var me = traits || CS.cardTraits(slim);
    if (!profile.commander || slim.id !== profile.commander.id) applyHooks(me, slim, profile.hooks);
    var links = {};
    var cmdHits = [];
    var cmdBy = {};
    var contrib = [];
    profile.cards.forEach(function (c) {
      var k = c.copies > 1 ? c.copies : 1; // cycle 42: copies count; a card's own other copies count for it
      if (c.id === slim.id || c.id === skipId) {
        if (k < 2) return;
        k -= 1;
      }
      var w = c.commander ? 3 : 1;
      var hit = {};
      Object.keys(me.gives).forEach(function (l) {
        if (c.wants[l]) hit[l] = { g: true };
      });
      Object.keys(me.wants).forEach(function (l) {
        if (c.gives[l]) (hit[l] = hit[l] || {}).w = true;
      });
      Object.keys(hit).forEach(function (l) {
        if (!links[l]) links[l] = { n: 0, w8: 0, g: false, w: false };
        links[l].n += k;
        links[l].w8 += w * k;
        if (hit[l].g) links[l].g = true;
        if (hit[l].w) links[l].w = true;
        if (c.commander) {
          cmdHits.push(l);
          cmdBy[l] = cmdBy[l] || c.name; // cycle 43: which commander it ties in with
        }
      });
    });
    var raw = 0;
    Object.keys(links).forEach(function (l) {
      var v = Math.sqrt(links[l].w8);
      raw += v;
      contrib.push([v, l]);
    });
    // Tying in to the commander itself counts extra (up to two labels): the
    // commander is always there, and an enabler for its own trigger
    // (Burgeoning for a landfall commander) is a core card even when few
    // other cards share the label.
    var cmdLabels = cmdHits.filter(function (l, i) {
      return cmdHits.indexOf(l) === i;
    });
    raw += CMD_BONUS * Math.min(2, cmdLabels.length);
    var cmdTie = null;
    var cmdName = profile.commander ? CS.frontName(profile.commander.name).toLowerCase() : "";
    var teamIds = (profile.commander && profile.commander.teamIds) || (profile.commander ? [profile.commander.id] : []);
    if (cmdName && teamIds.indexOf(slim.id) === -1) {
      // cycle 43: either commander's name
      (profile.commander.team || [profile.commander.name]).some(function (n) {
        var full = CS.frontName(n).toLowerCase();
        var short = full.split(",")[0].trim();
        if (me.text.indexOf(full) !== -1 || (short.length > 3 && me.text.indexOf(short) !== -1)) cmdTie = "Names " + CS.frontName(n).split(",")[0];
        return !!cmdTie;
      });
      if (!cmdTie && /\blieutenant\b|\byou control your commander\b|\byour commander\b|\bcommander creatures you own\b/.test(me.text.replace(/\([^)]*\)/g, "").replace(/\byour commander'?s? (color identity|colors?)\b/g, "").replace(/\bput your commander into your hand from the command zone\b/g, "")))
        cmdTie = "Better with your commander out";
      if (cmdTie) raw += CMD_BONUS;
    }
    // tribal: shares a type the deck cares about, or cares about a type the deck has
    var tribal = null;
    var cares = {};
    // cycle 11: a changeling (or "gains all creature types") is every type the deck has
    // cycle 91: a member by CH_MEMBER (reminder text removed), as in plan reads
    if ((CH_MEMBER.test(String(me.text || "").replace(/\([^)]*\)/g, "")) || /\bgain all creature types\b/.test(me.text)) && /\b(creature|kindred|tribal)\b/i.test(String(slim.typeLine || ""))) // cycle 45: not Black Market Connections
      Object.keys(profile.typeCount).forEach(function (t) {
        me.subtypes[t] = true;
      });
    profile.cards.forEach(function (c) {
      var k = c.copies > 1 ? c.copies : 1; // cycle 42
      if (c.id === slim.id || c.id === skipId) {
        if (k < 2) return;
        k -= 1;
      }
      namedTypes(c.text, me.subtypes, c.commander).forEach(function (t) {
        cares[t] = (cares[t] || 0) + (c.commander ? 3 : k);
      });
    });
    Object.keys(cares).forEach(function (t) {
      var v = Math.sqrt(cares[t]);
      if (!tribal || v > tribal[0]) tribal = [v, t, "deck"];
    });
    namedTypes(me.text, profile.typeCount).forEach(function (t) {
      var n = profile.typeCount[t] - (me.subtypes[t] ? 1 : 0);
      if (n >= 4) {
        var v = Math.sqrt(n) * 0.8;
        if (!tribal || v > tribal[0]) tribal = [v, t, "card"];
      }
    });
    // cycle 11: a card that names whatever type you choose works with the
    // deck's main creature type (at least 8 cards of it)
    if (/\bchooses? a creature type\b|\bshares (at least one|a) creature type\b|\bof the chosen (creature )?type\b/.test(me.text)) { // cycle 42: Patriarch's Bidding (each player chooses a creature type)
      var mainT = null;
      Object.keys(profile.typeCount).forEach(function (t) {
        if (COMMON_TYPES[t] || t.length < 3) return;
        if (!mainT || profile.typeCount[t] > profile.typeCount[mainT]) mainT = t;
      });
      if (mainT && profile.typeCount[mainT] >= 8) {
        var cv = Math.sqrt(profile.typeCount[mainT]) * 0.8;
        if (!tribal || cv > tribal[0]) tribal = [cv, mainT, "card"];
      }
    }
    if (tribal) raw += tribal[0];
    // cycle 44 (tester run: Goblin King 70, Goblin Sledder 65): a lord for the deck's main type is worth more than a member
    if (tribal && profile.typeCount[tribal[1]] >= 8 &&
      new RegExp("\\b(other )?" + tribal[1] + "s? (creatures )?(you control )?(get|have|gain)\\b").test(String(me.text || "").replace(/\([^)]*\)/g, "")))
      raw += 2;
    // roles the deck is short on
    var role = null;
    if (!me.land)
      CS.SYN_ROLES.forEach(function (r) {
        if (!me.roles[r.key]) return;
        var have = (profile.liveRoles || profile.roleCount)[r.key] || 0; // cycle 61: the deck as it stands
        var tgt = CS.roleTarget(profile, r.key); // cycle 44
        var gap = (tgt - have) / tgt;
        if (gap > 0) {
          var v = 2 * gap;
          if (!role || v > role[0]) role = [v, r, have, tgt];
        }
      });
    if (role) raw += role[0];
    var score = Math.round(100 * (1 - Math.exp(-raw / SYN_K)));

    // reasons, biggest first
    contrib.sort(function (a, b) {
      return b[0] - a[0];
    });
    var reasons = [];
    var cmd = profile.commander;
    var planJob = CS.planJobFor(me, slim, profile); // cycle 19
    var planHit = CS.planMatch(me, slim, profile); // cycle 34: the plan the player picked
    if (planHit && planHit.match === 1) reasons.push("Your plan: " + CS.planWord(planHit.kind, profile.route));
    else if (planHit && planHit.match === -1) reasons.push("Mostly " + CS.planWord(planHit.kind, profile.route) + CS.DOT + "not your plan");
    if (cmd && planJob === "voltron")
      reasons.push((me.gives.gear ? "Suits up " : "Pumps ") + CS.frontName(cmd.name).split(",")[0] + CS.DOT + "commander damage");
    else if (cmd && planJob === "win" && CS.isBigBody(me, slim))
      reasons.push("Finisher" + CS.DOT + CS.frontName(cmd.name).split(",")[0] + " puts it in free");
    if (cmd && cmdHits.length) {
      reasons.push(
        "Works with " +
          CS.frontName(cmdBy[cmdHits[0]] || cmd.name).split(",")[0] +
          ": " +
          cmdHits
            .filter(function (l, i) {
              return cmdHits.indexOf(l) === i;
            })
            .slice(0, 2)
            .map(function (l) {
              return CS.SYN_LABELS[l].short;
            })
            .join(", "),
      );
    }
    var rest = contrib.map(function (x) {
      return [x[0], CS.reasonFor(x[1], links[x[1]])];
    });
    if (tribal) {
      var T = tribal[1].charAt(0).toUpperCase() + tribal[1].slice(1);
      // cycle 26: "an Elf", "Elves" (was "a Elf", "Elfs")
      var Ts = /(f|fe)$/.test(T) ? T.replace(/fe?$/, "ves") : T + "s";
      rest.push([
        tribal[0],
        tribal[2] === "deck"
          ? T + CS.DOT + "deck cares about " + Ts
          : "Cares about " + Ts + CS.DOT + profile.typeCount[tribal[1]] + " in deck",
      ]);
    }
    if (cmdTie) rest.push([CMD_BONUS + 0.5, cmdTie]);
    if (role)
      rest.push([
        role[0] + 1, // a real gap is worth saying even when it adds little
        role[1].label + CS.DOT + "deck has " + role[2] + ", ~" + role[3] + " typical",
      ]);
    rest.sort(function (a, b) {
      return b[0] - a[0];
    });
    rest.forEach(function (x) {
      reasons.push(x[1]);
    });
    var linkCounts = {};
    Object.keys(links).forEach(function (l) {
      linkCounts[l] = links[l].n;
    });
    return {
      score: score,
      raw: raw,
      reasons: reasons.slice(0, 3),
      links: linkCounts,
      roles: Object.keys(me.roles),
      plan: planHit ? planHit.match : 0, // cycle 34: 1 serves a plan you added, -1 only one you turned down
      need: fitNeed(slim, profile, skipId), // cycle 56: {score, axis, short, want, have} or null
    };
  };
  // cycle 56: the need match for fitScore; a skipped deck card leaves the haves
  function fitNeed(slim, profile, skipId) {
    if (!profile || !profile.needs) return null;
    var wo = null;
    if (skipId)
      (profile.cards || []).forEach(function (c) {
        if (c.id === skipId) wo = c;
      });
    // a deck card scored on its own: leave it out of the haves too
    if (!wo)
      (profile.cards || []).forEach(function (c) {
        if (c.id === slim.id) wo = c;
      });
    return CS.needScore(slim, profile.needs, wo);
  }

  /**
   * Order for the "Best for your deck" pile (cycle 12). Measured with
   * tools/benchmark/holdout.js on 57 well-liked Moxfield decks: take a card
   * out of the deck and see where each method ranks it among the commander's
   * EDHREC cards. How often decks with this commander run a card (EDHREC
   * inclusion) predicts what good builders play best; EDHREC synergy adds a
   * little; Fit alone ranks real picks barely above chance (it says how a card
   * ties in, not how good it is), so here it only nudges the order.
   * `fit`: 0-100; `rec`: the card's EDHREC numbers, or null when EDHREC
   * doesn't list it; `slim`: the card (its overall EDHREC rank stands in for
   * popularity then). Higher is better.
   */
  CS.REC_FIT_WEIGHT = 0.15;
  CS.REC_STRENGTH_WEIGHT = 0.4; // cycle 15: tuned on half the 57 decks (0.4-0.5 best), checked on the other half
  // cycle 34: `plan` (fitScore's plan, -1/0/1) moves a card this much. Hold-out test with the 73 hand-labeled plans as
  // answers (AUC / top 20): no answer 0.774 / 0.439; weight 0.05: 0.774 / 0.441; 0.1: 0.773 / 0.438; 0.2: 0.769 / 0.438
  CS.PLAN_REC_WEIGHT = 0.05;
  CS.NEED_WEIGHT = 0; // cycle 56: off. The train-deck grid (tools/model/baseline.js --split train) found no gain at any weight
  CS.recScore = function (fit, rec, slim, strength, plan, need) {
    var f = typeof fit === "number" ? Math.max(0, Math.min(100, fit)) / 100 : 0;
    var st = typeof strength === "number" ? strength : CS.strength(slim).score;
    st = Math.max(0, Math.min(100, st)) / 100;
    var pl = plan === 1 || plan === -1 ? CS.PLAN_REC_WEIGHT * plan : 0;
    // cycle 56 (stage 2): the need match, fitScore's `need` (an object or its 0-1 score)
    var nd = need && typeof need === "object" ? need.score : need;
    if (typeof nd === "number" && nd > 0) pl += CS.NEED_WEIGHT * Math.min(1, nd);
    if (rec && rec.onEdhrec)
      return (rec.inclusion || 0) + 0.5 * (rec.synergy || 0) + CS.REC_FIT_WEIGHT * f + CS.REC_STRENGTH_WEIGHT * st + pl;
    // not on the commander's page: below most cards EDHREC lists, ordered by
    // tie-in and strength (which includes how much it's played overall)
    return CS.REC_FIT_WEIGHT * f + 0.1 * st + pl;
  };

  // ---------------------------------------------------------------- strength (cycle 15)

  /**
   * How widely a card is played across all of Commander, 0-1, from its
   * overall EDHREC rank on a log scale (rank 1 = 1, rank 100 = 0.56,
   * rank 1,000 = 0.33, rank 30,000+ = 0). 0 when the rank is unknown.
   */
  CS.popularity = function (slim) {
    var r = slim && typeof slim.edhrecRank === "number" && slim.edhrecRank > 0 ? slim.edhrecRank : null;
    return r ? Math.max(0, Math.min(1, 1 - Math.log(r) / Math.LN10 / 4.5)) : 0;
  };

  // 1 at or under the first mana value, then 0.7, 0.4, and 0.15 above the third
  function costTier(cmc, cuts) {
    if (cmc == null) return 0.4;
    return cmc <= cuts[0] ? 1 : cmc <= cuts[1] ? 0.7 : cmc <= cuts[2] ? 0.4 : 0.15;
  }

  /**
   * Cycle 15 (Fit should blend synergy and strength, as the
   * power-level sites do): how strong a card is, 0-100, whatever deck it's
   * in. Built from what edhpowerlevel, commanderpowermeter and commandersalt
   * score (fast mana, cheap tutors, cheap and instant-speed interaction,
   * one-sided wipes, repeatable card flow, free spells, Game Changers) plus
   * how widely the card is played. 55% popularity, 45% how good it is at
   * its job; a Game Changer adds 12. Strength never hides a card; it only
   * moves it up or down the order.
   * `traits`: CS.cardTraits(slim), if already worked out.
   * Returns {score, reasons: [string]}.
   */
  CS.strength = function (slim, traits) {
    if (!slim) return { score: 0, reasons: [] };
    // cycle 44 (tester run: Fire // Ice at strength 19): a split card is as strong as its better half
    if (slim.faces && slim.faces.length > 1 && !slim._face)
      return slim.faces.map(function (f) {
        return CS.strength(Object.assign({ _face: true }, f));
      }).sort(function (a, b) {
        return b.score - a.score;
      })[0];
    var t = traits || CS.cardTraits(slim);
    var text = CS.synText(slim).replace(/\([^)]*\)/g, "");
    var types = String(slim.frontType || slim.typeLine || "").toLowerCase();
    var cmc = typeof slim.cmc === "number" ? slim.cmc : null;
    var instant = /\binstant\b/.test(types) || /\bflash\b/.test(text);
    var spell = /\b(instant|sorcery)\b/.test(types);
    var q = 0;
    var why = [];
    function take(v, reason) {
      if (v > q) {
        q = v;
        why = reason ? [reason] : [];
      }
    }
    var r = t.roles || {};
    if (!t.land) {
      if (r.ramp) {
        if (/\badd \{|\badd (one|two|three) mana\b/.test(text) && !spell && cmc != null && cmc <= 1) take(1, "Fast mana");
        else take(costTier(cmc, [1, 2, 3]) * 0.9, cmc != null && cmc <= 2 ? "Cheap ramp" : null);
      }
      if (r.removal) {
        var v = costTier(cmc, [1, 2, 3]);
        if (instant) v += 0.15;
        if (/\btarget (nonland )?permanent\b|\bcounter target spell\b/.test(text)) v += 0.1;
        // a creature that removes something when it enters is removal plus a body
        if (/\bcreature\b/.test(types) && /\bwhen ~ enters\b[^.]*\b(destroy|exile|return)\b/.test(text)) v += 0.45;
        v = Math.min(1, v);
        take(v, v >= 0.85 ? "Cheap, flexible interaction" + (instant ? CS.DOT + "instant speed" : "") : null);
      }
      if (r.wipes) {
        var w = costTier(cmc, [3, 4, 5]);
        if (/\b(creatures?|permanents?) (your opponents control|you don't control)\b|\beach creature you don't control\b/.test(text))
          take(Math.min(1, w + 0.25), "One-sided board wipe");
        else take(w, w >= 0.85 ? "Cheap board wipe" : null);
      }
      if (r.draw) {
        var rep = /\bwhenever\b[^.]*\bdraws? (a|an|one|two|\d+) cards?\b|\bat the beginning of\b[^.]*\bdraws?\b|\{t\}(?![^:]*\bsacrifice\b)[^:]*: draw\b|\bdraw a card for each\b/.test(text) ||
          (/\bwhenever\b/.test(text) && /\bdraw\b/.test(text) && !spell);
        var d = Math.min(1, costTier(cmc, [2, 3, 4]) * 0.8 + (rep ? 0.25 : 0));
        take(d, rep && d >= 0.75 ? "Repeatable card draw" : null);
      }
      if (r.tutors) {
        var open = /\bsearch your library for (a|an) card\b/.test(text);
        var tu = costTier(cmc, [1, 2, 3]) * (open ? 1 : 0.75);
        take(tu, tu >= 0.7 ? (open ? "Cheap tutor for any card" : "Cheap tutor") : null);
      }
      if (r.protection) take(Math.min(1, costTier(cmc, [1, 2, 3]) * 0.8 + (instant ? 0.15 : 0)), null);
      if ((r.removal || r.protection || r.draw) &&
        /\bwithout paying (its|their) mana cost\b|\brather than pay (this spell's|~'s) mana cost\b|\bif you control a commander, you may cast this spell without\b/.test(text))
        take(1, "Free to cast");
    }
    var p = CS.popularity(slim);
    var s = 0.55 * p + 0.45 * q + (slim.gameChanger ? 0.12 : 0);
    if (p >= 0.55) why.push("Top ~100 most played"); // overall rank about 105 or better (popularity 0.55)
    if (slim.gameChanger) why.push("Game Changer");
    // cycle 19: quality is how good it is at its job, without popularity (for cards too new to be widely played)
    return { score: Math.round(100 * Math.max(0, Math.min(1, s))), reasons: why, quality: Math.round(100 * q) };
  };

  /**
   * Cycle 15: the Fit shown on a card, 60% tie-in (CS.fitScore) and 40%
   * strength (CS.strength). On the 57-deck hold-out test the blend ranks
   * real picks better than tie-in alone (AUC 0.63 vs 0.59).
   * `fit`: CS.fitScore result; `str`: CS.strength result.
   * Returns the fit result plus {score (blend), tieIn, strength, reasons}.
   */
  CS.FIT_STRENGTH_SHARE = 0.4;

  /**
   * Cycle 21 (cycle 19 pick A: plain readouts instead of a Fit number):
   * how well a card ties into the deck, in words, from its tie-in (0-100).
   * Tie-in is mostly 0 or high (Zurgo's recs: a quarter at 10 or less, half
   * at 70 or more), so three steps cover it. Strength and popularity show as
   * "in X% of <commander> decks" instead.
   */
  CS.FIT_TIERS = { strong: 70, some: 30 };
  /**
   * Cycle 31 (the numbers alone were hard to read): a word for a card's
   * strength (0-100, CS.strength), said next to the fit word so a staple with
   * few ties (Mind Stone in Zurgo) doesn't read as a bad card. Null below 60.
   */
  CS.STRONG_CARD = 60;
  CS.strengthWord = function (strength) {
    return typeof strength === "number" && strength >= CS.STRONG_CARD ? "strong in most decks" : null;
  };
  CS.fitTier = function (tieIn) {
    if (typeof tieIn !== "number" || !isFinite(tieIn)) return null;
    if (tieIn >= CS.FIT_TIERS.strong) return { key: "strong", word: "Strong fit" };
    if (tieIn >= CS.FIT_TIERS.some) return { key: "some", word: "Some fit" };
    return { key: "little", word: "Little fit" };
  };

  /**
   * A commander's name short enough for a one-line stat (cycle 21): the part
   * before a comma, the whole name when it's short or starts with "The",
   * otherwise the first word ("Zurgo Stormrender" -> "Zurgo").
   */
  CS.shortCommander = function (name) {
    var n = String(name || "").split(" // ")[0].trim();
    if (!n) return "";
    n = n.replace(/^(Fire Lord|Lord|King|Queen|Prince|Princess|Captain|General|Sir|Doctor|Admiral)\s+(?=[A-Z])/, ""); // cycle 45
    if (n.indexOf(",") > 0) return n.split(",")[0].trim();
    if (n.length <= 14 || /^the /i.test(n)) return n;
    return n.split(/\s+/)[0];
  };
  // Read strength before commander hooks mutate this one-use trait object.
  CS.rankFit = function (slim, profile) {
    var traits = CS.cardTraits(slim);
    var strength = CS.strength(slim, traits);
    return CS.blendFit(CS.fitScore(slim, profile, null, traits), strength);
  };

  CS.blendFit = function (fit, str) {
    var out = {};
    Object.keys(fit || {}).forEach(function (k) {
      out[k] = fit[k];
    });
    var tie = fit && typeof fit.score === "number" ? fit.score : 0;
    var st = str && typeof str.score === "number" ? str.score : 0;
    out.tieIn = tie;
    out.strength = st;
    out.score = Math.round((1 - CS.FIT_STRENGTH_SHARE) * tie + CS.FIT_STRENGTH_SHARE * st);
    // tie-in reasons first; a strength reason fills a free slot (or the last one)
    var reasons = ((fit && fit.reasons) || []).slice(0, 3);
    var sr = (str && str.reasons && str.reasons[0]) || null;
    if (sr) {
      if (reasons.length >= 3) reasons[2] = sr;
      else reasons.push(sr);
    }
    out.reasons = reasons;
    out.strengthReasons = (str && str.reasons) || [];
    return out;
  };

  /**
   * True when `traits` (a deck card from CS.deckProfile) is a big card and
   * another card in the deck puts cards into play without paying for them
   * (Zimone flipping a face-down card, Omniscience, Sneak Attack, reanimation).
   */
  CS.isCheatPayload = function (traits, profile) {
    if (!traits || !traits.gives || !traits.gives.big) return false;
    return ((profile && profile.cards) || []).some(function (d) {
      return d.id !== traits.id && d.wants && d.wants.big;
    });
  };

  // In these themes the "wants" card is the one that acts: it cheats in, casts, animates or doubles the other side's cards.
  var THEME_DOERS = { big: true, cast: true, animate: true, dietrig: true, oneturn: true };

  /**
   * Whether the Themes panel may say a card makes theme `l` happen. Scoring uses wider labels on purpose: a card that
   * untaps only creatures and a clone each help some of the same decks. Neither untaps a mana rock or blinks anything.
   */
  CS.themeShown = function (c, side, l) {
    if (side !== "gives" || (l !== "untap" && l !== "blink")) return true;
    var text = String(c.text || "").replace(/\([^)]*\)/g, "").toLowerCase();
    if (!text) return true;
    if (l === "blink")
      return /\bexiles?\b[^\n]*\breturns?\b[^.\n]*\bto the battlefield\b|\breturns? [^.\n]*\byou (control|own)\b[^.\n]*\bto (its owner's|their owner's|their owners'|your) hands?\b/.test(text);
    var untaps = text.match(/\buntap (?!step|during|phase|symbol)[^.;\n]*/g) || [];
    return !untaps.length || untaps.some(function (u) {
      var what = u.split(/\band (after|there|if|you|until|that|gain|it)\b|,/)[0];
      return !/\bcreatures?\b/.test(what) || /\b(permanents?|artifacts?|lands?)\b/.test(what);
    });
  };

  /**
   * The deck's own synergy: each nonland card scored against the rest
   * (commander included, not scored itself). Cards that are mostly a role
   * (ramp, draw, removal...) and tie in to little (Fit under 50) are
   * listed as staples and left out of the average, so Sol Ring doesn't
   * count as a weak link.
   * Returns {score (tie-in average), plan: [{label, noun, gives, wants}],
   * weakest: [{name, score}], staples: [name], scored: n, fits: {id: tie-in},
   * strengths: {id: strength}, blend (the deck's Fit with strength, cycle 15)}.
   */
  CS.deckSynergy = function (profile, slims) {
    var byId = {};
    (slims || []).forEach(function (s) {
      if (s) byId[s.id] = s;
    });
    var scored = [];
    var staples = [];
    var fits = {};
    var strengths = {};
    var blends = {};
    var blendSum = 0;
    var blendN = 0;
    profile.cards.forEach(function (c) {
      if (c.commander || c.land || !byId[c.id]) return;
      var gk = CS.gameKinds(c, byId[c.id]); // cycle 18
      var f = CS.fitScore(byId[c.id], profile, c.id);
      fits[c.id] = f.score;
      // cycle 15: the deck's Fit, as shown on cards, blends in strength
      var st = CS.strength(byId[c.id], c);
      strengths[c.id] = st.score;
      var copies = c.copies > 1 ? c.copies : 1; // cycle 42
      blends[c.id] = CS.blendFit(f, st).score; // cycle 61: for the live score (CS.liveScore)
      blendSum += blends[c.id] * copies;
      blendN += copies;
      // a big card the deck cheats into play is a payload: its one job is
      // the commander's plan, so it's judged like a role card
      // cycle 18: a finisher (Nexus of Fate) has a job in the game plan whatever the themes
      var isRole = Object.keys(c.roles).length > 0 || CS.isCheatPayload(c, profile) || gk.win.length > 0;
      if (isRole && f.score < 50) staples.push(c.name);
      else scored.push({ name: c.name, id: c.id, score: f.score, n: copies });
    });
    var sum = scored.reduce(function (a, x) {
      return a + x.score * x.n;
    }, 0);
    var scoredN = scored.reduce(function (a, x) {
      return a + x.n;
    }, 0);
    // `shows` can hold back a label a card's own words don't support.
    var themeList = function (shows) {
      var plan = {};
      profile.cards.forEach(function (c) {
        ["gives", "wants"].forEach(function (side) {
          Object.keys(c[side]).forEach(function (l) {
            if (!shows(c, side, l)) return;
            plan[l] = plan[l] || { gives: 0, wants: 0 };
            plan[l][side] += c.copies > 1 ? c.copies : 1; // cycle 42
          });
        });
      });
      var list = Object.keys(plan)
        .filter(function (l) {
          // copying abilities supports any plan; it isn't one (cycle 15)
          return plan[l].gives > 0 && plan[l].wants > 0 && l !== "copyab";
        })
        .map(function (l) {
          return {
            label: l,
            noun: CS.SYN_LABELS[l].short,
            gives: plan[l].gives,
            wants: plan[l].wants,
          };
        })
        .sort(function (a, b) {
          // cycle 11: the commander's own plan first (Tergrid: opponents
          // sacrificing), then the deck's biggest two-sided plans
          var cw = profile.commander ? profile.commander.wants : {};
          return (cw[b.label] ? 1 : 0) - (cw[a.label] ? 1 : 0) ||
            Math.min(b.gives, b.wants) - Math.min(a.gives, a.wants) ||
            b.gives + b.wants - (a.gives + a.wants);
        });
      // cycle 16 (the panel needs context): two named examples on each side
      // of each plan: the best tie-ins, not the commander (it's in most plans;
      // named only when it's the one card on that side) and, where possible,
      // not a card already named for an earlier plan.
      var named = {};
      list.forEach(function (x) {
        ["gives", "wants"].forEach(function (side) {
          var pool = profile.cards
            .filter(function (c) {
              return c[side][x.label] && !c.land && shows(c, side, x.label);
            })
            .sort(function (a, b) {
              return (a.commander ? 1 : 0) - (b.commander ? 1 : 0) || (named[a.id] ? 1 : 0) - (named[b.id] ? 1 : 0) || (fits[b.id] || 0) - (fits[a.id] || 0);
            });
          pool = pool.filter(function (c) {
            return !c.commander || pool.length === 1;
          }).slice(0, 2);
          pool.forEach(function (c) {
            named[c.id] = true;
          });
          x[side === "gives" ? "giveNames" : "wantNames"] = pool.map(function (c) {
            return CS.frontName(c.name);
          });
        });
      });
      return list;
    };
    scored.sort(function (a, b) {
      return a.score - b.score;
    });
    return {
      score: scoredN ? Math.round(sum / scoredN) : 0,
      plan: themeList(function () { return true; }),
      // for the Themes panel only: every card counted there must do what its bar says
      themes: themeList(CS.themeShown).map(function (x) {
        var words = CS.SYN_LABELS[x.label];
        x.giveWords = words.g;
        x.wantWords = words.w;
        if (!THEME_DOERS[x.label]) return x;
        return { label: x.label, noun: x.noun, gives: x.wants, wants: x.gives, giveNames: x.wantNames, wantNames: x.giveNames, giveWords: words.w, wantWords: words.g };
      }),
      weakest: scored.slice(0, 5),
      staples: staples,
      scored: scored.length,
      roleCount: profile.roleCount,
      fits: fits,
      strengths: strengths,
      blends: blends,
      blend: blendN ? Math.round(blendSum / blendN) : 0, // every nonland card, role cards included
      game: CS.gamePlan(profile, byId, fits), // cycle 18
    };
  };


  /**
   * Cycle 18 (review: the app read themes but not the game plan; many decks
   * take a series of game
   * actions to build an overwhelming advantage, with value and protection).
   * Themes (CS.deckSynergy's plan) say what cards share; the game plan says
   * what each card is for: the engine (permanents that keep making cards,
   * mana or creatures, or double what other cards do), protection that keeps
   * it alive, tutors that find the pieces, and the cards that win.
   * Per card: {engine: [kind], win: [why]}; kinds are cards, mana, creatures, doubling.
   */
  var ENGINE_KINDS = [
    ["cards", /(\bwhenever\b|\bat the beginning of\b|(^|\n)[^\n:]*\{[^}]*\}[^\n:]*:|(^|\n)[+-]?[0-9x]+:)[^.\n]*\bdraws? (a|an|one|two|three|four|five|six|seven|x|that many|\d+|cards equal)\b|(^|\n)[^\n:]*:[^.\n]*\bexile the top card of your library\b[^.]*\.\s*put (that|the exiled) card into your hand\b|\byou may (play|cast) [^.]*\bfrom the top of your library\b|\bplay lands from the top of your library\b|\bwhenever [^.]*\binvestigate\b/], // cycle 19: a cast trigger ("when you cast ~, draw") happens once, so it isn't an engine
    ["mana", /\bwhenever [^.]*\badd (one|two|three|x|\{)|\bwhenever [^.]*\bcreate [^.]*\btreasure\b|\badds? an additional\b|\badds? (one|two) additional mana\b|\{t\}[^:\n]*: add [^.\n]*\b(for each|equal to|where x is)\b|\{t\}[^:\n]*: add \{[wubrgc]\}\{[wubrgc]\}\{[wubrgc]\}|\bcreatures you control have "\{t\}: add|\bwhenever you tap [^.]*\bfor mana\b|\buntap (all|target|another target)( other)? (artifacts?|permanents?|lands?)\b|\}: untap ~/],
    ["creatures", /(\bwhenever\b|\bat the beginning of\b|(^|\n)[^\n:]*\{[^}]*\}[^\n:]*:|(^|\n)[+-]?[0-9x]+:)[^.\n]*\bcreates? [^.\n]*\bcreature tokens?\b|\bcreate a token that'?s a copy of\b|\bwhenever [^\n]*\bif it'?s a creature card, put it onto the battlefield\b/],
    // cycle 45 (tester run: Doubling Season, Hardened Scales and Teferi's Ageless Insight cut; Wayward Swordtooth and
    // Teval and Hearthhull's extra land drops called doublers): real doublers count, and extra land drops are their own kind
    ["doubling", /\benters? as a copy of (any|a|an|another|target) (creature|artifact or creature|creature or planeswalker)\b|\btriggers? an additional time\b|\bcopy (that|target|it|the) (activated or triggered |triggered |activated )?abilit(y|ies)\b|\bwhenever you cast [^.]*\bcopy (it|that spell)\b|\b(creates?|puts?) twice that many\b|\bthat many plus one\b|\bif you would draw a card[^.]*\bdraw two cards instead\b|\bdouble the number of (each kind of )?counters?\b/],
    ["landdrops", /\bplay (an|two|three|up to (two|three)) additional lands?\b|\bplay lands from your graveyard\b/],
  ];
  // cycle 45: repeatable blink (Kefka: Conjurer's Closet, Deadeye Navigator) and a sacrifice-to-ping engine (Goblin Bombardment)
  ENGINE_KINDS.push(["blinking", /(\{[^}\n]*\}[^:\n]*:|\bat the beginning of [^.\n]*,|\bwhenever [^.\n]*,)\s*(you may )?exile (up to \w+ )?(other |another )?(target |this )?[^.\n]*, then return (it|that card|them)\b/]);
  ENGINE_KINDS.push(["sacping", /\bsacrifice (a|an|another) [^:\n]*: [^.\n]*\bdeals? \d+ damage to any target\b/]);
  ENGINE_KINDS.push(["removal", /\bwhenever [^.]*, (each (other player|opponent)|target (player|opponent)|that player) sacrifices (a|an) (creature|nonland permanent|permanent)\b/]); // cycle 23 (Grave Pact)
  var WIN_KINDS = [
    ["wins the game outright", /\byou win the game\b|\beach opponent loses the game\b/],
    ["takes extra turns", /\btake an extra turn\b|\bextra turn after this one\b/],
    ["drains the table", /\beach opponent loses (x|that much|life equal|[1-9]\d life)\b|\bloses x life, where x is\b|\bwhenever [^.]*\beach opponent loses \d+ life\b|\bwhenever (an opponent|a player) loses life, you gain\b|\bwhenever you gain life, (target|each) opponent loses\b/],
    ["pumps your whole team", /\bcreatures you control get \+(x|\d+)\/\+(x|\d+)[^.]*\b(and gain|and have)\b[^.]*\b(haste|trample|double strike)\b|\bcreatures you control (also )?(gain|have|get [^.]*and have) [^.]*\bdouble strike\b|\bcreatures you control get \+x\/\+x\b|\bcreatures you control gain [^.]*\band get \+x\/\+x\b|\bcreatures you control have base power and toughness x\/x\b/],
    ["grows with your board", /\bpower and toughness are each equal to the number of\b|\bpower is equal to the number of\b/],
    ["hits every opponent", /\bdamage to each opponent\b/],
    ["attacks using toughness", /\bassigns combat damage equal to its toughness\b/],
    ["turns spare mana into damage", /\bremove a \+1\/\+1 counter from ~: (it|~) deals \d damage to any target\b/],
    // cycle 32 (Archidekt: owners file Torment of Hailfire 12 times and Crackle with Power 5 as finishers)
    ["turns spare mana into damage", /\brepeat the following process x times\b[^.]*\.[^.]*\b(each opponent|that player)\b|\b(x|twice x|five times x|x times) damage to (each opponent|each of up to x targets|each of any number of target)\b/],
  ];

  CS.gameKinds = function (traits, slim) {
    var out = { engine: [], win: [] };
    if (!traits || traits.land) return out;
    var bare = String(traits.text || "").replace(/\([^)]*\)/g, "");
    var types = String((slim && (slim.typeLine || slim.types)) || "").toLowerCase();
    var permanent = /\b(creature|artifact|enchantment|planeswalker|battle)\b/.test(types.split("//")[0]);
    // cycle 45 (tester run, Vivi: Mind Stone "keeps making cards"): an ability that sacrifices the card itself is one-shot
    var engBare = bare.replace(/(^|\n)[^\n:]*\bsacrifice (~|this [a-z]+\b|it\b)[^\n:]*:[^\n]*/g, "$1");
    if (permanent)
      ENGINE_KINDS.forEach(function (k) {
        if (k[1].test(engBare)) out.engine.push(k[0]);
      });
    // cycle 19: a cast trigger repeats only on a commander (recast from the command zone: Kozilek, the Great Distortion)
    if (permanent && traits.commander && out.engine.indexOf("cards") === -1 && /\bwhen you cast (~|this spell), [^.]*\bdraw\b/.test(bare)) out.engine.push("cards");
    WIN_KINDS.forEach(function (k) {
      if (k[1].test(bare) && !(k[0] === "takes extra turns" && /\byou lose the game\b/.test(bare))) out.win.push(k[0]); // cycle 45: not Final Fortune
    });
    // cycle 20: Tagger marks alternate wins, extra turns and poison the regexes miss
    if (!out.win.length && traits.tagJobs && traits.tagJobs.win) out.win.push("wins another way (an alternate win, extra turns or poison)");
    return out;
  };

  /**
   * The deck's game plan. `profile`: CS.deckProfile; `byId`: slim cards by
   * id; `fits`: tie-in by id (CS.deckSynergy). Returns {engine: [{name, kinds}],
   * engineCount, kinds: {cards: [names]...}, protection: [names],
   * tutors: [names], wins: [{name, why}], ramp, removal, wipes, bigMana,
   * ids: {id: "engine"|"win"}, notes: [text]}.
   */
  /**
   * Cycle 19 (a Rayami deck read without its Voltron plan): how a deck
   * wins when the plan is one creature, the commander, dealing the damage. A creature commander plus
   * 6 or more Equipment and Auras that make it hit harder or get through, or a commander that pays off
   * connecting, wearing gear or borrowing keywords plus 6 or more Equipment, Auras and spells that
   * target your creature. (Zurgo's tools for a tokens deck, Skullclamp and Greaves among them, aren't
   * a Voltron plan.) `cards`: profile cards;
   * `slims`: the deck's slim cards. Returns {kind: "voltron", gear, heroic} or null.
   */
  /**
   * Cycle 25 (outcome check: Ygra, Wolverine, Tifa, Hulk win by commander damage with no gear):
   * a commander that grows itself or hits extra times is a commander-damage threat by itself.
   * `cmd`: the commander's traits. Returns the reason or null.
   */
  CS.selfGrows = function (cmd) {
    if (!cmd) return null;
    var bare = String(cmd.text || "").replace(/\([^)]*\)/g, "");
    // cycle 90 (plan review: Nev, Gorma): a commander that counters itself but pays off the whole team (TEAM_GROW, or
    // "creatures you control ... get / enter with / have") puts its counters to work for the team; read on
    if ((/\bput (a|an|one|two|three|four|x|that many|\d+) \+1\/\+1 counters? on (~|him|her)(?![a-z])/.test(bare) ||
      /(^|[^a-z])~ enters with (x|\d+|that many) \+1\/\+1 counters\b/.test(bare)) &&
      !(TEAM_GROW.test(bare) || /\b(other )?(nontoken )?creatures you control( with [^.]*?)? (get \+(?![^.]*\buntil end of turn\b)|enter with|have (?!total\b))/.test(bare))) return "grows itself with counters"; // cycle 91: not a one-turn pump (Qala)
    if (/(^|[^a-z])~ gets \+(\d+|x)\/\+(\d+|x) for each\b|(^|[^a-z])~ gets \+\d+\/\+0 for each\b|(^|[^a-z])~'s power (and toughness )?(is|are each) equal to\b/.test(bare)) return "grows with the game";
    if (/\bdouble ~'s power\b|\bdouble all (combat )?damage ~ would deal\b/.test(bare)) return "doubles its own damage";
    // cycle 43: a Background's text, read with the creature it's paired with
    var big = /\bcommander creatures you own have base power and toughness ([6-9]|\d\d)\/(\d+)\b/.exec(bare);
    if (big) return "is a " + big[1] + "/" + big[2] + " from its Background";
    if (/\bcommander creatures you own get \+([2-9]|x)\/\+/.test(bare)) return "gets bigger from its Background";
    if (/\badditional combat phases?\b/.test(bare) && /\bwhenever ~ (attacks|becomes blocked|deals combat damage|is dealt damage)\b|\bif (he|she|it)'s attacking\b/.test(bare)) return "takes extra combats";
    return null;
  };

  var VOLTRON_CREATURE_CAP = 28; // cycle 32: tagged voltron decks run 3-27 other creatures, mostly under 25
  // Equipment and Auras (gear), the gear that makes its wearer hit harder or get through (not Greaves,
  // Skullclamp, Blade of Selves), and spells that target your creature (heroic). Cycle 34: its own function.
  // cycle 48 (the Voltron sweep: Killian, Eriette, Nelly Borca and Queen Marchesa read Voltron through the Impetus
  // Auras and Bloodthirsty Blade): gear that goads or holds back the creature wearing it goes on opponents'
  // creatures, so it never suits up one of yours
  function forOpponents(c) {
    var gt = String(c.text || "").replace(/\([^)]*\)/g, "");
    return /\bis (also )?goaded\b|\battacks each combat if able\b|\bcan't attack you\b|\benchant creature (an opponent controls|you don't control)\b/.test(gt);
  }
  function isThreatGear(c) {
    var gt = String(c.text || "").replace(/\([^)]*\)/g, "");
    // cycle 90: gear that grows its wearer by X or sets its base size (Bonehoard, Pact Weapon, Idolized, Belt of Giant
    // Strength) is threat gear too; read on the Equipment or Aura itself, not on a creature that only helps gear
    var worn = /\b(equipped|enchanted) creature\b|(^|\n)(equip|enchant|reconfigure)\b/.test(gt);
    return !!c.gives.gear && !forOpponents(c) && (/\b(gets|get) \+\d+\/\+\d+|\+1\/\+1 counters?\b|\bdouble strike\b|\badditional combat\b|\bcan't be blocked\b|\bhas flying\b|\btrample\b|\bdeals combat damage to a player\b/.test(gt) ||
      worn && /\bgets? \+(\d+|x)\/\+(\d+|x)\b|\bhas base power and toughness\b/.test(gt)) &&
      !/\bwhenever equipped creature dies\b|\bmyriad\b/.test(gt);
  }
  function suitCounts(cards) {
    var gear = 0, threatGear = 0, heroic = 0;
    (cards || []).forEach(function (c) {
      if (c.commander || c.land) return;
      if (c.gives.gear) {
        if (forOpponents(c)) return; // cycle 48
        gear++;
        if (isThreatGear(c)) threatGear++;
      } else if (c.gives.heroic) heroic++;
    });
    return { gear: gear, threatGear: threatGear, heroic: heroic };
  }
  function voltronRoute(cards, slims) {
    var cmd = CS.teamOf(cards); // cycle 43
    if (!cmd) return null;
    var cs = (slims || []).filter(function (s) {
      return s && s.id === cmd.id;
    })[0];
    var ct = String((cs && (cs.frontType || cs.typeLine)) || "").toLowerCase();
    if (!/\bcreature\b/.test(ct.split("//")[0])) return null;
    var suit = suitCounts(cards);
    var gear = suit.gear, threatGear = suit.threatGear, heroic = suit.heroic;
    var bare = String(cmd.text || "").replace(/\([^)]*\)/g, "");
    // cycle 23 (Shroofus: "whenever a Saproling you control deals combat damage to a player, create that
    // many"): when the commander is that type, pumping it is the plan
    var typeHit = /\bwhenever (a|an|another) ([a-z]+) you control deals combat damage to (a player|an opponent)\b/.exec(bare);
    var selfHit = !!(typeHit && typeHit[2] !== "creature" && (cmd.subtypes || {})[typeHit[2]]);
    // cycle 48: Zada copies a spell aimed at it onto every other creature, so its pump spells are the team's (the
    // one commander with that payoff; it read as Voltron once the ~ fix let its heroic payoff read)
    var spreads = /\bcopy that spell for each other creature\b/.test(bare);
    var threat = selfHit || cmd.wants.gear || cmd.wants.keywords || (cmd.wants.heroic && !spreads) ||
      /\bwhenever ~ deals (combat )?damage to (a player|an opponent|one or more players)\b/.test(bare);
    // cycle 32 (Archidekt: Satoru, Morska, Jin, Ezio decks with 28+ creatures read Voltron; owners tagged their
    // ninjas, clues and assassins, and they win by commander damage 1-34% of the time): a deck with that many
    // other creatures spreads its gear, unless the commander itself wants gear or pump spells, or is the type it pumps
    var creatures = cards.filter(function (c) {
      var s = (slims || []).filter(function (x) { return x && x.id === c.id; })[0];
      return !c.commander && !c.land && s && /\bcreature\b/.test(String(s.frontType || s.typeLine || "").toLowerCase().split("//")[0]);
    }).length;
    if (threatGear < 6 && creatures >= VOLTRON_CREATURE_CAP && !selfHit && !cmd.wants.gear && !cmd.wants.heroic) return null; // (6+ damage gear still says Voltron: Eight-and-a-Half-Tails)
    // cycle 48 (the Voltron sweep: Isshin, Urtet, Satoru and Captain America's hero decks read Voltron through 6+
    // Equipment spread over 30-50 creatures; their real commander-damage wins are 1-6%, an average deck's 4%): with
    // that many creatures the gear is the team's, unless the commander has a reason of its own to carry it or keeps
    // one creature alive (Eight-and-a-Half-Tails: "target permanent you control gains protection")
    var shields = /\btarget (creature|permanent) you control gains (protection|hexproof|indestructible|shroud)\b/.test(bare);
    if (creatures >= VOLTRON_CREATURE_CAP && !threat && !shields) return null;
    // cycle 32 (Archidekt tag test: Brago, Gonti, Lathril decks with Swords and protection read Voltron through
    // the commander's combat-damage trigger, a value trigger there): when that trigger is the only sign, the
    // path needs at least 3 pieces of gear that make the wearer hit harder or get through
    // cycle 45 (tester run, Azula: 16 pump pieces and 3 creatures read as plain spells): a mass of suit-up pieces for one
    // attacker is Voltron whatever the commander's own text says
    var mass = gear + heroic >= 15 && creatures < 8 && !!cmd.wants.attacks;
    if (mass) threat = true;
    var hitOnly = !mass && !selfHit && !cmd.wants.gear && !cmd.wants.keywords && !cmd.wants.heroic;
    // cycle 44 (tester run: Sythis read as Voltron through 7 Auras that boost power): a commander that pays off
    // enchantments, in a deck of 25+ enchantments, has Auras as its theme, not a suit-up plan
    if (!threat && cmd.wants.enchantments) {
      var ench = cards.filter(function (c) {
        var s = (slims || []).filter(function (x) { return x && x.id === c.id; })[0];
        return !c.commander && !c.land && s && /\benchantment\b/.test(String(s.frontType || s.typeLine || "").toLowerCase().split("//")[0]);
      }).length;
      if (ench >= 25) return null;
    }
    if (threatGear >= 6 || (threat && gear + heroic >= 6 && (!hitOnly || threatGear >= 3))) return { kind: "voltron", gear: gear, heroic: heroic };
    return null;
  };

  /**
   * Cycle 20: the deck's route by archetype (lessons were applied one card at a time; read the
   * plan the way a deck is built). Each route has labels that point to it; a card counts once per route,
   * the commander counts 12. Kindred needs the commander to share or name the type. Combo is the cEDH
   * shape (tutors + fast mana + free spells, average mana value 2.9 or less) and is the main route only
   * when the deck has no strong theme of its own or is very fast (20+). Voltron keeps cycle 19's rule.
   * Measured on 73 hand-labeled benchmark decks (tools/benchmark/plans.js) and the 56 cEDH Decklist
   * Database lists (combo or spells for 50 of them). Returns {kind, also: [up to 2], scores, power} or null.
   */
  // cycle 88 (plan review): milling as fuel and milling opponents out are two plans. MILL_ANY: a card that mills any
  // library (rad counters too) or names milled cards; MILL_PAY: a payoff that triggers on milling
  // cycle 90: dredge (its mill is only in reminder text) and cards put into a graveyard from a library (Sidisi, Narcomoeba)
  var MILL_ANY = /\bmills?\b|\bmilled\b|\brad counters?\b|\bdredge \d|\b(is|are) put into (your|a) graveyard from (your|a) library\b(?![^.]*\bshuffle your graveyard into your library\b)/; // review: Gaea's Blessing
  var MILL_PAY = /\bwhenever (you|a player|an opponent|one or more (players|opponents)) mills?\b|\bcards? (are|is) milled\b|\bfor each (nonland )?card milled\b/;
  var MILL_OPP_MIN = 4; // cards that empty opponents' libraries before milling them out is the win, unless the commander does
  // review of cycle 88: the commander's own mill aimed at opponents' libraries (Zellix, Sanity Flayer: "target player
  // mills"; Saruman of Many Colors: "each opponent mills"), not at every player alike (The Wise Mothman's rad counters)
  var MILL_AIMED = /\b(target player|target opponent|each opponent|that player)\b[^.]*\bmills?\b/;
  // cycle 88 (plan review): closers that swing with the whole team, finishers when the deck attacks with it: the team
  // gets through (Herald of Secret Streams, Kodama of the West Tree) or grows all at once (Cathars' Crusade); counters on
  // a few targets (Rishkar, Peema Renegade: "each of up to two target creatures") aren't the whole team (review of cycle 88)
  var TEAM_EVADE = /\b(other )?(modified )?(creatures|[a-z]+s) you control( with [^.]*?)? (gain|have|get [^.]*?and (gain|have)) [^.]*?\b(flying|trample|menace|double strike|shadow)\b|\b(creatures|[a-z]+s) you control( with [^.]*?)? can't be blocked\b(?! (by|except))|\bcan't block creatures you control\b/;
  var TEAM_GROW = /\bput (a|an|one|two|three|x|that many) \+1\/\+1 counters? on each (other )?(creature|[a-z]+) you control\b/;
  // cycle 91: damage that counts your creatures and reaches a player (any target, a player, each opponent), in each word
  // order ("damage to any target equal to the number of creatures you control", "damage equal to the number of Dwarves you
  // control to each opponent", "X damage to any target, where X is the number of Dragons you control"); not creature-only
  // damage (Will of the Mardu, Outnumber) and not a count of cards in hand or of an opponent's permanents
  var BOARD_HIT = "(any (other )?target|each (opponent|player|foe)|each of your opponents|(target|that|defending|the|each other) (player|opponent))";
  var BOARD_COUNT = "the number of ((other )?(attacking |equipped |modified |tapped |untapped )?(creatures|creature tokens|" + NOT_A_TYPE + "[a-z]+s)( and [a-z]+s)? you control\\b|permanents you control of the chosen type\\b)";
  var BOARD_DMG = new RegExp("\\bdeals? damage to " + BOARD_HIT + "\\b[^.]*?\\bequal to (twice )?" + BOARD_COUNT + "|\\bdeals? damage equal to (twice )?" + BOARD_COUNT + "[^.]*? to " + BOARD_HIT + "\\b|\\bdeals? x damage to " + BOARD_HIT + "\\b[^.]*?\\bwhere x is (twice )?" + BOARD_COUNT);
  // cycle 90: copying a creature (a clone, a token copy) or doubling enter triggers (copyab) gives blink, but that card
  // isn't a blinker for the blink floor: a blinker exiles and returns, bounces or brings back your own permanents
  var BLINK_COPY = /\bcop(y|ies) of\b/;
  function isBlinker(c) {
    return !!(c && c.gives.blink && !(c.typeOnly && c.typeOnly.blink) && !c.gives.copyab && !BLINK_COPY.test(String(c.text || "").replace(/\([^)]*\)/g, "")));
  }
  var ROUTE_SIG = {
    lands: [["landfall", "landyard", "landhand", "landsac"], ["landfall", "landyard", "landhand", "landsac"]], // cycle 45: landsac (Hearthhull)
    aristocrats: [["deaths", "dietrig"], ["fodder", "deaths", "dietrig"]],
    "go-wide": [["bodies"], ["bodies"]], // cycle 43: defenders moved to toughness
    toughness: [["tough", "defender"], ["tough", "defender"]], // cycle 43 (agent "symmetric")
    spells: [[], ["spells", "instant", "bigspell", "xspells", "nc2", "nc3", "nc4", "nc5"]], // cycle 45: nc (Y'shtola)
    counters: [["counters"], ["counters"]],
    artifacts: [[], ["artifacts", "treasure"]], // cycle 90: Treasure payoffs count; makers alone don't
    enchantments: [[], ["enchantments", "sagas"]],
    graveyard: [["graveyard"], ["graveyard"]],
    blink: [["blink"], ["etb", "blink"]],
    lifegain: [["lifegain"], ["lifegain"]],
    // cycle 91 (deck read): drain is opponents losing life; paying or losing your own life (Toxic Deluge, Necropotence,
    // The One Ring) is a cost, not this plan
    drain: [["drain", "burn"], ["drain", "burn"]],
    mill: [["oppmill"], ["oppmill"]],
    poison: [["poison"], ["poison"]], // cycle 45 (tester run, Atraxa)
    legends: [["legend"], ["legend"]], // cycle 45 (tester run, Jodah)
    theft: [["theft"], ["theft"]], // cycle 43: casting your own cards from exile is its own plan
    exile: [["exile"], ["exile"]], // cycle 43 (agent "sweep": Zuko, Spider-Man 2099, Ognis)
    superfriends: [[], ["walkers"]],
    stax: [["stax"], []],
    pillowfort: [["deter"], []], // cycle 90: wanting attackers kept off you (the monarch) isn't a pillow-fort piece
    "group-hug": [["hug", "oppdraw"], ["hug"]],
    wheels: [["oppdraw"], ["oppdraw"]],
    dungeon: [["dungeon"], ["dungeon"]],
    aggro: [[], ["attacks", "evasion", "oneturn"]], // cycle 43 (37): forced-attack payoffs are goad's
    goad: [["forced"], ["forced"]], // cycle 43 (37)
    pump: [["pump"], ["pump"]], // cycle 43 (Kudo)
    combats: [["combats"], []], // cycle 43 (37)
  };
  CS.ROUTE_WORDS = {
    voltron: "commander damage (one creature as the threat)", lands: "lands and landfall", aristocrats: "aristocrats (sacrificing creatures for death-trigger payoffs)",
    "go-wide": "going wide (many small creatures and tokens for one big attack)", spells: "spells (instants and sorceries)", counters: "+1/+1 counters", artifacts: "artifacts",
    enchantments: "enchantments", graveyard: "the graveyard", blink: "blink (exiling and returning creatures to reuse their enter effects)", lifegain: "life gain and cards that pay it off", drain: "draining and burning opponents",
    mill: "milling opponents", poison: "poison (infect, toxic and proliferate)", legends: "legendary cards (legends matter)", theft: "playing opponents' cards", superfriends: "planeswalkers", stax: "stax (taxing and locking opponents)", pillowfort: "pillow fort (keeping attackers away)",
    "group-hug": "group hug", wheels: "wheels and punishing draws", dungeon: "dungeons and the initiative", aggro: "attacking", kindred: "a creature type", big: "big creatures (6+ mana, or cheated into play)",
    combo: "fast combo (the cEDH shape)",
    goad: "goad (making opponents' creatures attack each other)", combats: "extra combats", fights: "letting opponents knock each other out",
    pump: "pumping your team (anthems, lords and counters)",
    toughness: "high-toughness creatures that deal damage with toughness",
    exile: "casting from exile (impulse draw, foretell, suspend)",
    milling: "mill as fuel (cards that mill, and payoffs for milled cards)", // cycle 88
  };
  var GROW_SKIP = { etb: true, copyab: true, untapc: true, tap: true, targets: true };
  // cycle 91 (deck read): one weight for the commander in every plan its own text touches (gives, pays off, names the
  // tribe, cheats in big creatures or is one, grows itself), counted where the deck backs that plan with CS.CMD_BACK+
  // cards of its own (3, as the lifegain, milling and poison floors). A plan the commander runs on with CS.CMD_NAMED+
  // cards of the deck's own (the commander's weight and its backing) is named, ahead of plans the commander doesn't touch
  CS.CMD_WEIGHT = 12;
  CS.CMD_BACK = 3;
  CS.CMD_NAMED = 15;
  // cycle 91 (deck read): the bar a win plan clears to be named in its own slot: the commander's weight (12) and 3 cards
  // of the deck's own, or 15 cards without the commander
  CS.WIN_BAR = 15;
  // cycle 91 (win bars): a bar per plan where 15 doesn't fit. Attack and pump cards turn up in any creature deck, so
  // aggro needs 20; cards that make opponents lose life are a finisher of their own, so 12 do for drain; voltron is
  // read by the suit-up route (a commander that could carry gear isn't a win plan by itself), never by this slot
  CS.WIN_BARS = { aggro: 20, drain: 12, voltron: Infinity };
  CS.deckRoute = function (cards, slims) {
    var volt = voltronRoute(cards, slims);
    var cmd = CS.teamOf(cards); // cycle 43
    if (!cmd) return volt;
    var byId = {};
    (slims || []).forEach(function (s) {
      if (s) byId[s.id] = s;
    });
    var deck = (cards || []).filter(function (c) {
      return !c.land && !c.commander;
    });
    var typeOf = function (c) {
      var s = byId[c.id];
      return String((s && (s.frontType || s.typeLine)) || "").toLowerCase().split("//")[0];
    };
    var has = function (c, sig) {
      return sig[0].some(function (l) {
        return c.gives[l] && !(c.typeOnly && c.typeOnly[l]);
      }) || sig[1].some(function (l) {
        return c.wants[l];
      });
    };
    // cycle 42: copies of one card count as that many cards
    var copiesIn = function (list) {
      return list.reduce(function (a, c) {
        return a + (c.copies > 1 ? c.copies : 1);
      }, 0);
    };
    var score = {};
    // cycle 91 (deck read): cmdPart keeps the commander's part of each plan's score
    var CMD_W = CS.CMD_WEIGHT;
    var cmdPart = {};
    // cycle 91 (deck read, life upkeep): a commander that costs you life every turn wants life gain to stay alive; that
    // is upkeep, not a plan it runs, unless its own text also pays off gaining life
    var cmdLifeText = String(cmd.text || "").replace(/\([^)]*\)/g, "");
    var cmdLifeUpkeep = !cmd.gives.lifegain && /\bat the beginning of [^.]*\byou (draw [^.]*\band (you )?)?lose (x|\d+|that much) life\b/.test(cmdLifeText) &&
      !/\bwhenever you gain life\b|\bif you gained life\b|\bgained life this turn\b|\bamount of life you gained\b/.test(cmdLifeText);
    Object.keys(ROUTE_SIG).forEach(function (r) {
      cmdPart[r] = has(cmd, ROUTE_SIG[r]) && !(r === "lifegain" && cmdLifeUpkeep) ? CMD_W : 0;
      score[r] = copiesIn(deck.filter(function (c) {
        return has(c, ROUTE_SIG[r]);
      })) + cmdPart[r];
    });
    var count = function (re) {
      return copiesIn(deck.filter(function (c) {
        return re.test(typeOf(c));
      }));
    };
    // cycle 43: an attack trigger that goads serves goad (Nelly Borca), unless the commander pays off attacking otherwise
    if (score.aggro && cmd.gives.forced && !cmd.wants.evasion && !cmd.wants.oneturn) {
      var trig = String(cmd.text || "").replace(/\([^)]*\)/g, "").split("\n").filter(function (s) {
        return /\bwhenever (~|you) attacks?\b|\bwhenever ~ and\b[^,]*\battack\b/.test(s);
      });
      if (trig.length && trig.every(function (s) {
        return /\bgoads?\b/.test(s);
      })) {
        score.aggro -= CMD_W;
        cmdPart.aggro = 0;
      }
    }
    score.spells += Math.max(0, count(/\b(instant|sorcery)\b/) - 18);
    score.artifacts += Math.max(0, count(/\bartifact\b/) - 15);
    score.enchantments += Math.max(0, count(/\benchantment\b/) - 12);
    score.superfriends += 2 * count(/\bplaneswalker\b/);
    // cycle 43: creatures with their own enter triggers aren't a blink plan without cards that blink them
    var blinkers = copiesIn(deck.filter(function (c) {
      // cycle 90: clones, token copies and enter-trigger doublers re-use enter triggers but don't blink (Spark Double,
      // Kiki-Jiki, Panharmonicon): they stay in the blink score, not in the blinker count
      return isBlinker(c);
    }));
    if (blinkers < 4 && !(cmd.parts || [cmd]).some(isBlinker)) score.blink = Math.min(score.blink, 3 * blinkers);
    // cycle 90: proliferate and corrupted pay off poison only next to cards that give it: under 3 cards that give poison
    // (infect, toxic, poison counters) and with a commander that gives none, poison scores 7 at most
    var poisoners = copiesIn(deck.filter(function (c) {
      return c.gives.poison && !(c.typeOnly && c.typeOnly.poison);
    }));
    if (poisoners < 3 && !(cmd.gives.poison && !(cmd.typeOnly && cmd.typeOnly.poison))) score.poison = Math.min(score.poison, 7);
    // cycle 49 (the terminology audit: plan names match their usual definitions): a plan with two sides needs
    // both, as Playgroup defines it, unless the commander is that side; below the floors, 1,047 Archidekt decks'
    // owners agreed with the name 10-33% of the time. Aristocrats is "sacrificing creatures to trigger drains": 6+
    // cards that make creatures die and 5+ that pay off deaths. Lifegain is "turning life gain into cards, counters,
    // or damage": 3+ payoffs. Going wide is "many small creatures and anthem effects for one big attack": 8+ cards
    // that make creatures or tokens. Under the floor the plan scores 7 at most, one short of being named.
    var sideOf = function (fn) {
      return copiesIn(deck.filter(fn));
    };
    var outlets = sideOf(function (c) {
      return c.gives.deaths && !(c.typeOnly && c.typeOnly.deaths);
    });
    var deathPay = sideOf(function (c) {
      return c.wants.deaths || c.wants.dietrig;
    });
    if ((outlets < 6 && !cmd.gives.deaths) || (deathPay < 5 && !cmd.wants.deaths && !cmd.wants.dietrig)) score.aristocrats = Math.min(score.aristocrats, 7);
    var lifePay = sideOf(function (c) {
      return c.wants.lifegain;
    });
    if (lifePay < 3 && !cmd.wants.lifegain) score.lifegain = Math.min(score.lifegain, 7);
    var makers = sideOf(function (c) {
      return c.gives.bodies && !(c.typeOnly && c.typeOnly.bodies);
    });
    if (makers < 8 && !cmd.gives.bodies && !cmd.wants.bodies) score["go-wide"] = Math.min(score["go-wide"], 7);
    // cycle 88 (The Wise Mothman: its engine grows itself and the team with +1/+1 counters from repeated
    // milling; mill was only ever read as a way to win): milling as fuel is a
    // plan the deck runs on. It counts every card that mills any library or pays off milled cards, and like the plans
    // above it needs both sides: 3+ payoffs that trigger on milling, unless the commander is one
    var bareOf = function (c) {
      return String((c && c.text) || "").replace(/\([^)]*\)/g, "");
    };
    var cmdMillPay = MILL_PAY.test(bareOf(cmd));
    cmdPart.milling = servesPlan("milling", cmd, null, null) ? CMD_W : 0;
    score.milling = sideOf(function (c) {
      return servesPlan("milling", c, null, null);
    }) + cmdPart.milling;
    if (!cmdMillPay && sideOf(function (c) {
      return MILL_PAY.test(bareOf(c));
    }) < 3) score.milling = Math.min(score.milling, 7);
    // a commander whose own engine is milling, and that never names the graveyard, fills it as fuel: its own mill and
    // the cards that only mill count for milling, not for the graveyard plan
    if (cmdMillPay && !/\bgraveyards?\b/.test(bareOf(cmd))) {
      score.graveyard -= cmdPart.graveyard;
      cmdPart.graveyard = 0;
      score.graveyard = Math.max(0, score.graveyard - sideOf(function (c) {
        return has(c, ROUTE_SIG.graveyard) && !c.wants.graveyard && MILL_ANY.test(bareOf(c));
      }));
    }
    // milling opponents out is the win only when the deck aims at their libraries: a commander that pays off milling and
    // mills every player alike to trigger itself (The Wise Mothman) is the milling engine, not a mill win; one whose own
    // mill is aimed at opponents (MILL_AIMED: Zellix, Saruman) keeps it. Without a commander that empties opponents'
    // libraries the deck needs MILL_OPP_MIN+ cards that do (a payoff for full graveyards alone isn't a mill plan)
    var cmdSelfFuel = cmdMillPay && !MILL_AIMED.test(bareOf(cmd));
    if (cmdSelfFuel && cmdPart.mill) {
      score.mill = Math.max(0, score.mill - cmdPart.mill);
      cmdPart.mill = 0;
    }
    if ((cmdSelfFuel || !(cmd.gives.oppmill && !(cmd.typeOnly && cmd.typeOnly.oppmill))) && sideOf(function (c) {
      return c.gives.oppmill && !(c.typeOnly && c.typeOnly.oppmill);
    }) < MILL_OPP_MIN) score.mill = Math.min(score.mill, 7);
    // kindred: the deck's most common creature type, when the commander shares or names it
    var tc = {};
    deck.forEach(function (c) {
      Object.keys(c.subtypes || {}).forEach(function (t) {
        if (c.granted === t) return; // cycle 43: a type the commander gives doesn't make a card part of a tribe
        tc[t] = (tc[t] || 0) + (c.copies > 1 ? c.copies : 1); // cycle 42
      });
    });
    var top = Object.keys(tc).sort(function (a, b) {
      return tc[b] - tc[a];
    })[0];
    // cycle 43 (Kudo): under a type grant the tribe is the granted type: its real members plus its payoffs
    var grant = grantOf(cmd.text);
    if (grant) {
      top = grant;
      var gp = kinPlural(grant); // cycle 90
      var namedGrant = new RegExp("\\b(" + grant + "|" + gp + ")\\b");
      tc[grant] = copiesIn(deck.filter(function (c) {
        return ((c.subtypes || {})[grant] && c.granted !== grant) || namedGrant.test(String(c.text || "").replace(/\bcreate\b[^.]*\btokens?\b/g, ""));
      }));
    }
    // cycle 90: changelings (and "creatures you control are every creature type") are members of the top type too
    if (top && !grant) tc[top] += copiesIn(deck.filter(function (c) {
      return !(c.subtypes || {})[top] && CH_MEMBER.test(String(c.text || "").replace(/\([^)]*\)/g, ""));
    }));
    score.kindred = 0;
    if (top) {
      var plural = kinPlural(top); // cycle 90: Mabel's "other Mice you control"
      var named = new RegExp("\\b(" + top + "|" + plural + ")\\b").test(String(cmd.text || ""));
      cmdPart.kindred = named ? CMD_W : 0; // cycle 91 (deck read): was 8
      if (named || (cmd.subtypes || {})[top]) score.kindred = tc[top] + cmdPart.kindred;
    }
    // cycle 43 (agent "sweep": Raphael's Demons, Devils, Imps and Tieflings; Kenessos's sea monsters; Cid's Artificers):
    // every type the commander names counts, together, and changelings are every type
    var cmdBare = String(cmd.text || "").replace(/\([^)]*\)/g, "").replace(/\bcreates?\b[^.]*\btokens?\b/g, "");
    var isCh = function (c) {
      return CH_MEMBER.test(String(c.text || "").replace(/\([^)]*\)/g, "")); // cycle 90
    };
    var plOf = function (t) {
      return kinPlural(t); // cycle 90: irregular plurals too
    };
    var namedT = Object.keys(tc).filter(function (t) {
      return t.length > 2 && !COMMON_TYPES[t] && t !== grant && new RegExp("\\b(" + t + "|" + plOf(t) + ")\\b").test(cmdBare);
    });
    // only where the rule above misses: the commander names 2+ types, or one that isn't the deck's most common
    var topTypes = null;
    if (namedT.length && (namedT.length > 1 || namedT[0] !== top)) {
      var nCount = copiesIn(deck.filter(function (c) {
        return isCh(c) || namedT.some(function (t) {
          return (c.subtypes || {})[t] && c.granted !== t;
        });
      }));
      if (nCount + CMD_W > score.kindred) {
        score.kindred = nCount + CMD_W;
        cmdPart.kindred = CMD_W;
        top = namedT.sort(function (a, b) {
          return tc[b] - tc[a];
        })[0];
        if (namedT.length > 1) topTypes = namedT.slice();
      }
    }
    // cycle 90: kindred support cards (nonland) add to the tribe's score; with 3+ of them and 15+ of the top type, the deck
    // reads kindred even when the commander doesn't share or name the type
    var kinSup = copiesIn(deck.filter(function (c) {
      return isKinSupport(c, top); // review of cycle 90: not hosers
    }));
    if (top && score.kindred > 0) score.kindred += kinSup;
    else if (top && kinSup >= 3 && tc[top] >= 15) score.kindred = tc[top] + kinSup;
    // cycle 91 (deck read): the commander alone isn't a plan. Its weight counts where the deck backs the plan with
    // CS.CMD_BACK+ cards of its own; a plan its text touches in passing (an attack trigger in a deck with nothing else that
    // attacks, a proliferate in a deck with no poison) keeps the deck's own count
    Object.keys(cmdPart).forEach(function (k) {
      if (cmdPart[k] && score[k] >= 8 && score[k] - cmdPart[k] < CS.CMD_BACK) {
        score[k] = Math.max(0, score[k] - cmdPart[k]);
        cmdPart[k] = 0;
      }
    });
    // combo: the cEDH shape
    var tutors = deck.filter(function (c) {
      return c.roles.tutors;
    }).length;
    var fast = deck.filter(function (c) {
      // cycle 23: a land dropper (Sakura-Tribe Scout) is ramp but not fast mana
      return c.roles.ramp && byId[c.id] && byId[c.id].cmc != null && byId[c.id].cmc <= 1 && /\badds?\b/.test(String(c.text || ""));
    }).length;
    var free = deck.filter(function (c) {
      // cycle 44 (tester run: 0 free spells in a cEDH list): card text says "~'s" by now, and "without paying"
      // (a card that casts other spells free, like a theft card, doesn't count: only "cast ~ without paying")
      return /\b(cast|play) ~ without paying (its|their) mana cost\b|\brather than pay (this spell's|~'s|its) mana cost\b/.test(String(c.text || ""));
    }).length;
    var mvs = deck.map(function (c) {
      return (byId[c.id] && byId[c.id].cmc) || 0;
    });
    var avg = mvs.reduce(function (a, b) {
      return a + b;
    }, 0) / Math.max(1, mvs.length);
    var power = { tutors: tutors, fast: fast, free: free, avg: Math.round(avg * 100) / 100, total: tutors + fast + free };
    score.combo = power.total >= 14 && avg <= 2.9 ? power.total * 2 : 0;
    // big: a commander that cheats big things in or costs 7+, or 8+ creatures at 6+ mana
    var big = deck.filter(function (c) {
      return byId[c.id] && byId[c.id].cmc >= 6 && /\bcreature\b/.test(typeOf(c));
    }).length;
    var cmdCmc = (byId[cmd.id] && byId[cmd.id].cmc) || 0;
    // cycle 91 (deck read): one commander weight for big too (it cheats big things in, or costs 7+; was 12 plus mana value
    // x 2), backed by CS.CMD_BACK+ big creatures of the deck's own
    cmdPart.big = (cmd.wants.big || cmdCmc >= 7) && big >= CS.CMD_BACK ? CMD_W : 0;
    score.big = cmdPart.big + (big >= 8 ? big : 0);
    // cycle 25: a creature commander that grows itself wins by commander damage without gear.
    // Cycle 43 (37): checked per commander; a Background's text counts for the creature it's paired with.
    var grows = null;
    var grower = null;
    var isCreature = function (c) {
      return /\bcreature\b/.test(String((byId[c.id] && (byId[c.id].frontType || byId[c.id].typeLine)) || "").toLowerCase().split("//")[0]);
    };
    if (!volt) {
      var others = (cmd.parts || []).filter(function (c) {
        return !isCreature(c);
      });
      (cmd.parts || [cmd]).some(function (c) {
        if (!isCreature(c)) return false;
        var g = CS.selfGrows(others.length ? { text: [c.text].concat(others.map(function (o) {
          return o.text;
        })).join("\n") } : c);
        if (g) {
          grows = g;
          grower = c;
        }
        return !!g;
      });
    }
    if (grows) {
      var suits = deck.filter(function (c) {
        return c.roles.protection || c.gives.gear || c.gives.heroic; // protection, gear and pump spells
      }).length;
      var fed = deck.filter(function (c) {
        // the cards that feed its growth (life gain for Karlov)
        return !(c.roles.protection || c.gives.gear || c.gives.heroic) && Object.keys(c.gives).some(function (l) {
          return cmd.wants[l] && !GROW_SKIP[l];
        });
      }).length;
      if (cmd.wants.spells) fed = 0; // cycle 45 (tester run, Vivi: a spellslinger read as Voltron): spells are the spells theme's
      // the fuel is already counted by the theme it comes from (spells for a spells commander), so it can
      // lift Voltron next to that theme but not past it (cycle 25: a spells deck read Voltron first)
      var topOther = Math.max.apply(null, Object.keys(score).map(function (k) {
        return score[k];
      }));
      cmdPart.voltron = suits + fed >= CS.CMD_BACK ? CMD_W : 0; // cycle 91 (deck read): backed like the other plans
      score.voltron = Math.min(cmdPart.voltron + suits + fed, Math.max(cmdPart.voltron + suits, Math.floor(0.95 * topOther)));
      // cycle 32 (Archidekt: Animar, Helga, Eshki and Sisay decks with 28+ creatures read Voltron first; real
      // commander-damage wins 3-19%): with that many creatures, self-growth is a second plan, not the main one
      var others = deck.filter(function (c) {
        return /\bcreature\b/.test(typeOf(c));
      }).length;
      if (others >= VOLTRON_CREATURE_CAP) score.voltron = Math.min(score.voltron, Math.floor(0.95 * topOther));
    }
    // cycle 43 (37): a tied plan goes to the one the commander does over one it only wants
    var cmdDoes = function (k) {
      var sig = ROUTE_SIG[k];
      if (!sig) return 0;
      return sig[0].some(function (l) {
        return cmd.gives[l] && !(cmd.typeOnly && cmd.typeOnly[l]);
      }) ? 2 : sig[1].some(function (l) {
        return cmd.wants[l];
      }) ? 1 : 0;
    };
    var ranked = Object.keys(score).map(function (k) {
      return [k, score[k]];
    }).sort(function (a, b) {
      return b[1] - a[1] || cmdDoes(b[0]) - cmdDoes(a[0]);
    });
    var theme = ranked.filter(function (x) {
      return x[0] !== "combo";
    })[0];
    if (score.combo && theme && theme[1] >= 30 && power.total < 20) {
      ranked = ranked.map(function (x) {
        return x[0] === "combo" ? ["combo", Math.min(score.combo, theme[1] - 1)] : x;
      }).sort(function (a, b) {
        return b[1] - a[1];
      });
    }
    var out = ranked.filter(function (x) {
      return x[1] >= 8;
    });
    var kind = volt ? "voltron" : out.length ? out[0][0] : null;
    if (!kind) return null;
    var lead = volt ? (out[0] ? out[0][1] : 0) : out[0][1];
    // cycle 91 (deck read): the read starts from the commander. A plan the commander's own text runs on, with
    // CS.CMD_NAMED+ cards of the deck's own behind it, is named even under 0.6 of the lead, and the commander's plans come
    // first (kind too, unless the deck suits up one creature)
    var cmdNamed = function (k) {
      return cmdPart[k] > 0 && score[k] - cmdPart[k] >= CS.CMD_NAMED;
    };
    var band = out.map(function (x) {
      return x[0];
    }).filter(function (k) {
      return k === kind || score[k] >= 0.6 * lead || cmdNamed(k);
    });
    band = band.filter(cmdNamed).concat(band.filter(function (k) {
      return !cmdNamed(k);
    }));
    if (!volt) kind = band[0];
    var also = band.filter(function (k) {
      return k !== kind;
    }).slice(0, 2);
    // cycle 43 (37): a goad deck wins by letting opponents knock each other out, unless another win made the read
    if (kind === "goad" || also.indexOf("goad") !== -1) also = also.concat(["fights"]);
    // cycle 43 (Kudo): a deck that pumps its team wins by attacking with it
    var hasWin = [kind].concat(also).some(function (k) {
      return CS.PLAN_WINS.indexOf(k) !== -1;
    });
    if ((kind === "pump" || also.indexOf("pump") !== -1) && !hasWin) also = also.concat(["aggro"]);
    // cycle 91 (deck read): the win gets its own slot. A tribe or an artifact count that leads the read pushed a win plan
    // under 0.6 of the lead and out of the read; when kind and also name no win plan, the top win plan joins also once
    // its own score clears CS.WIN_BAR (the runs plans stay as they were; CS.planRead takes the first win plan)
    if (![kind].concat(also).some(function (k) {
      return CS.PLAN_WINS.indexOf(k) !== -1;
    })) {
      var winPick = ranked.filter(function (x) {
        return CS.PLAN_WINS.indexOf(x[0]) !== -1 && x[1] >= (Object.prototype.hasOwnProperty.call(CS.WIN_BARS, x[0]) ? CS.WIN_BARS[x[0]] : CS.WIN_BAR);
      })[0];
      if (winPick) also = also.concat([winPick[0]]);
    }
    var res = { kind: kind, also: also, scores: score, power: power };
    var lvl = levelOf(cmd.text);
    if (lvl) res.level = lvl; // cycle 43
    if (top) res.topType = top; // cycle 34: the deck's most common creature type, for a kindred answer
    if (topTypes) res.topTypes = topTypes; // cycle 43: every type the commander names, most common first
    if (grows && (kind === "voltron" || also.indexOf("voltron") !== -1)) {
      res.grows = grows;
      if (cmd.parts) res.grower = grower.name; // cycle 43: which commander grows (Toothy, Rose Tyler)
    }
    if (volt) {
      res.gear = volt.gear;
      res.heroic = volt.heroic;
    }
    // cycle 48 (review: "Voltron" was used much too broadly): how the deck gets to
    // commander damage. Only "gear" is Voltron (Equipment and Auras stacked on one creature, as EDHREC and
    // Playgroup define it); "pump" is spells that target it; "self" is a commander that grows itself
    var suit = suitOf(volt, res.grows, kind === "voltron" || also.indexOf("voltron") !== -1);
    if (suit) res.suit = suit;
    return res;
  };
  function suitOf(volt, grows, isPlan) {
    if (!isPlan) return null;
    if (volt && volt.gear + volt.heroic >= 6) return volt.gear >= volt.heroic ? "gear" : "pump";
    return grows ? "self" : volt ? "gear" : null;
  }

  // ---------------------------------------------------------------- plan answers (cycle 34)

  /**
   * Cycle 34 (a short questionnaire first, so the recs make sense; Later list Next up 1):
   * the player confirms or corrects the app's read of the plan in two parts: what the deck runs on (up to 2)
   * and how it wins (one, or not sure). Saved per commander under cs:plan:<commander slug>. Saying yes to the
   * app's read changes nothing; a plan the player adds moves its cards up (recs, keeps), and a plan the player
   * turns down stops protecting cards that only serve it.
   */
  /**
   * Cycle 48 (the Voltron sweep): a plan's words with the deck's route in view, so "Voltron" means what long-time
   * players mean by it (Equipment and Auras stacked on one creature) and other commander-damage plans say what they
   * are. `long`: the route form ("Plan: ..."); otherwise the short form (the plan check's chips, reasons).
   */
  CS.planWord = function (k, route, long) {
    if (k === "voltron") {
      var s = route && route.suit;
      if (long)
        return s === "gear" ? "Voltron (one creature suited up with Equipment and Auras)" : s === "pump" ? "one creature pumped by spells that target it, for commander damage" : s === "self" ? "a commander that grows itself, for commander damage" : CS.ROUTE_WORDS.voltron;
      return s === "gear" ? "commander damage (Voltron)" : s === "pump" ? "commander damage (pump spells)" : s === "self" ? "commander damage (it grows itself)" : CS.PLAN_WORDS.voltron;
    }
    return (long ? CS.ROUTE_WORDS[k] || CS.PLAN_WORDS[k] : CS.PLAN_WORDS[k] || CS.ROUTE_WORDS[k]) || k;
  };
  CS.PLAN_WINS = ["aggro", "voltron", "drain", "combo", "big", "mill", "fights", "poison"]; // cycle 45: poison // cycle 43: fights (37)
  CS.PLAN_RUNS = ["go-wide", "aristocrats", "spells", "counters", "artifacts", "enchantments", "lands", "graveyard", "blink", "lifegain", "kindred", "superfriends", "theft", "wheels", "stax", "pillowfort", "group-hug", "dungeon", "goad", "combats", "pump", "toughness", "exile", "legends", "milling"]; // cycle 45: legends; cycle 43: goad, combats (37), pump, toughness, exile; cycle 69: milling
  CS.PLAN_WORDS = {
    aggro: "attacking with the team", voltron: "commander damage", drain: "draining the table", combo: "a combo", big: "big creatures", mill: "milling", poison: "poison counters", legends: "legendary cards",
    "go-wide": "going wide", aristocrats: "sacrificing creatures", spells: "instants and sorceries", counters: "+1/+1 counters", artifacts: "artifacts",
    enchantments: "enchantments", lands: "lands and landfall", graveyard: "the graveyard", blink: "blink", lifegain: "life gain", kindred: "a creature type",
    superfriends: "planeswalkers", theft: "opponents' cards", wheels: "wheels", stax: "stax", pillowfort: "pillow fort", "group-hug": "group hug", dungeon: "dungeons",
    goad: "goad", combats: "extra combats", fights: "letting opponents attack each other", pump: "pumping your team", toughness: "high toughness", exile: "casting from exile", // cycle 43
    // cycle 69 (The Wise Mothman: mill was missing from the game plans, and it isn't the win there): milling
    // was only offered as a way to win; a deck can run on it (Mothman grows its team off every milled card)
    milling: "mill as fuel",
  };
  CS.PLAN_COMMON = ["go-wide", "aristocrats", "spells", "counters", "artifacts", "lands", "graveyard", "blink"]; // shown as chips; the rest in a list

  /** "a", "a and b", "a, b and c". */
  CS.listWords = function (list) {
    var l = (list || []).slice();
    if (l.length < 2) return l.join("");
    return l.slice(0, -1).join(", ") + " and " + l[l.length - 1];
  };

  /** Storage key (without "cs:") of a commander's plan answer. */
  CS.planKey = function (commanderName) {
    return "plan:" + CS.commanderSlug(commanderName);
  };

  /** The app's read as an answer: {runs: [up to 2], wins: kind or null}. `route`: CS.deckRoute's result. */
  CS.planRead = function (route) {
    // an answered route keeps the app's own read in `read`
    var ks = route && route.read ? route.read.slice() : route && route.kind ? [route.kind].concat(route.also || []) : [];
    return {
      runs: ks.filter(function (k) {
        return CS.PLAN_RUNS.indexOf(k) !== -1;
      }).slice(0, 2),
      wins: ks.filter(function (k) {
        return CS.PLAN_WINS.indexOf(k) !== -1;
      })[0] || null,
    };
  };

  /** Everything the app reads in the deck, uncapped: {runs: [...], wins: [...]}. CS.planRead keeps its two themes and one win. */
  CS.planReadAll = function (route) {
    var ks = route && route.read ? route.read : route && route.kind ? [route.kind].concat(route.also || []) : [];
    return {
      runs: CS.PLAN_RUNS.filter(function (k) { return ks.indexOf(k) !== -1; }),
      wins: CS.PLAN_WINS.filter(function (k) { return ks.indexOf(k) !== -1; }),
    };
  };

  /** Known keys once each, in the app's own order, so the order a player tapped them in never matters. */
  function planKeys(all, list) {
    var l = Array.isArray(list) ? list : [];
    return all.filter(function (k) { return l.indexOf(k) !== -1; });
  }

  /**
   * A version 2 plan answer: any number of themes and ways to win, and `off`, the plans the player said are not theirs.
   * A plan in neither list is left as the app read it: leaving a suggestion unpicked never turns it down.
   */
  function cleanPlanAnswer2(saved) {
    var skipped = saved.skipped === true;
    var out = {
      v: 2,
      runs: skipped ? [] : planKeys(CS.PLAN_RUNS, saved.runs),
      wins: skipped ? [] : planKeys(CS.PLAN_WINS, saved.wins),
      off: [],
      skipped: skipped,
      updated: typeof saved.updated === "number" ? saved.updated : 0,
    };
    if (skipped) return out;
    out.off = planKeys(CS.PLAN_RUNS.concat(CS.PLAN_WINS), saved.off).filter(function (k) {
      return out.runs.indexOf(k) === -1 && out.wins.indexOf(k) === -1;
    });
    var r = saved.read;
    if (r && typeof r === "object" && !Array.isArray(r))
      out.read = { runs: planKeys(CS.PLAN_RUNS, r.runs), wins: planKeys(CS.PLAN_WINS, r.wins) };
    return out;
  }

  /**
   * Checks a saved plan answer. Returns {v: 1, runs, wins, skipped, updated, read?: {runs, wins}},
   * {v: 2, runs, wins: [...], off, skipped, updated, read?} or null.
   */
  CS.cleanPlanAnswer = function (saved) {
    if (saved && typeof saved === "object" && !Array.isArray(saved) && saved.v === 2) return cleanPlanAnswer2(saved);
    if (!saved || typeof saved !== "object" || Array.isArray(saved) || saved.v !== 1) return null;
    var runs = Array.isArray(saved.runs)
      ? saved.runs.filter(function (k, i, a) {
          return typeof k === "string" && CS.PLAN_RUNS.indexOf(k) !== -1 && a.indexOf(k) === i;
        }).slice(0, 2)
      : [];
    var wins = typeof saved.wins === "string" && CS.PLAN_WINS.indexOf(saved.wins) !== -1 ? saved.wins : null;
    var skipped = saved.skipped === true;
    var out = { v: 1, runs: skipped ? [] : runs, wins: skipped ? null : wins, skipped: skipped, updated: typeof saved.updated === "number" ? saved.updated : 0 };
    // the app's read the player saw when answering (review Must 1)
    var r = saved.read;
    if (!skipped && r && typeof r === "object" && !Array.isArray(r))
      out.read = {
        runs: Array.isArray(r.runs) ? r.runs.filter(function (k, i, a) {
          return typeof k === "string" && CS.PLAN_RUNS.indexOf(k) !== -1 && a.indexOf(k) === i;
        }).slice(0, 2) : [],
        wins: typeof r.wins === "string" && CS.PLAN_WINS.indexOf(r.wins) !== -1 ? r.wins : null,
      };
    return out;
  };

  /** Same plan (the order of `runs` doesn't matter). */
  CS.samePlan = function (a, b) {
    if (!a || !b) return false;
    var ra = (a.runs || []).slice().sort().join(","), rb = (b.runs || []).slice().sort().join(",");
    var wa = [].concat(a.wins || []).sort().join(","), wb = [].concat(b.wins || []).sort().join(",");
    return ra === rb && wa === wb;
  };

  function routeHas(c, sig) {
    return sig[0].some(function (l) {
      return c.gives[l] && !(c.typeOnly && c.typeOnly[l]);
    }) || sig[1].some(function (l) {
      return c.wants[l];
    });
  }

  /** True when card `c` (traits) serves plan `k`; `slim` for its type and mana value; `topType` for kindred. */
  function servesPlan(k, c, slim, topType) {
    if (ROUTE_SIG[k]) return routeHas(c, ROUTE_SIG[k]);
    var types = String((slim && (slim.frontType || slim.typeLine)) || "").toLowerCase().split("//")[0];
    if (k === "voltron") return !!(c.gives.heroic || isThreatGear(c)); // review Should 7: not Greaves or Skullclamp
    // cycle 90: kindred support (Herald's Horn: "choose a creature type") serves the deck's tribe
    if (k === "kindred" && topType && !c.land && [].concat(topType).some(function (t) { return isKinSupport(c, t); })) return true; // review of cycle 90
    if (k === "kindred" && topType && !c.land && CH_MEMBER.test(String(c.text || "").replace(/\([^)]*\)/g, ""))) return true; // cycle 90: changelings
    if (k === "kindred") // cycle 43: one type or several
      return !!(topType && c.subtypes && (Array.isArray(topType) ? topType.some(function (t) {
        return c.subtypes[t];
      }) : c.subtypes[topType]));
    if (k === "big") return !!(c.gives.big || (/\bcreature\b/.test(types) && slim && typeof slim.cmc === "number" && slim.cmc >= 6));
    if (k === "combo") return !!(c.roles && c.roles.tutors);
    if (k === "fights") return routeHas(c, ROUTE_SIG.goad); // cycle 43
    // cycle 69: milling as what the deck runs on (any library), not the win; cycle 88: CS.deckRoute scores it too
    if (k === "milling") return !!(routeHas(c, ROUTE_SIG.mill) || MILL_ANY.test(String(c.text || "").replace(/\([^)]*\)/g, "")));
    return false;
  }

  // Local coverage is limited to strategies with an existing shared reading.
  // EDHREC can supply additional, differently scoped themes.
  CS.BROWSE_THEMES = [
    { slug: "tokens", label: "Tokens", role: "tokens", localLabel: "Local token makers" },
    { slug: "aristocrats", label: "Aristocrats", role: "sac" },
    { slug: "aggro", label: "Aggro", role: "anthems" },
    { slug: "burn", label: "Burn" },
    { slug: "sacrifice", label: "Sacrifice", role: "sac", localLabel: "Local sacrifice fodder" },
    { slug: "go-wide", label: "Go Wide", role: "tokens" },
    { slug: "mill", label: "Mill" },
    { slug: "plus-1-plus-1-counters", label: "+1/+1 Counters" },
    { slug: "graveyard", label: "Graveyard", role: "recursion" },
    { slug: "lifegain", label: "Lifegain" },
  ];

  CS.matchesBrowseTheme = function (slug, slim) {
    if (!slim || !slim.rulesTextKnown) return false;
    var traits = CS.cardTraits(slim);
    // The shared go-wide label also counts generic creature-count payoffs.
    // In Tokens use its maker side, which specifically provides bodies.
    if (slug === "tokens") return routeHas(traits, [["bodies"], []]);
    if (slug === "aristocrats") return routeHas(traits, [[], ["deaths", "dietrig"]]);
    if (slug === "sacrifice") return routeHas(traits, [["fodder"], []]);
    if (slug === "burn") return routeHas(traits, [["burn"], ["burn"]]);
    if (slug === "plus-1-plus-1-counters") return servesPlan("counters", traits, slim);
    return CS.BROWSE_THEMES.some(function (theme) { return theme.slug === slug; }) &&
      servesPlan(slug, traits, slim);
  };

  /**
   * Cycle 69: the "runs on" plans the commander's own text does or pays off, so the plan check always offers them as
   * chips (The Wise Mothman: +1/+1 counters, the graveyard, mill as fuel), whatever the deck's read is.
   */
  CS.commanderPlans = function (profile) {
    var cmd = profile && profile.commander;
    if (!cmd) return [];
    return CS.PLAN_RUNS.filter(function (k) {
      return k !== "kindred" && servesPlan(k, cmd, null, null);
    });
  };

  /** The win plan the app's read follows: its first one, or none. */
  function readWins(ks) {
    return ks.filter(function (k) {
      return CS.PLAN_WINS.indexOf(k) !== -1;
    }).slice(0, 1);
  }

  /**
   * Version 2: which plans in the route the player picked (the rest are only the app's read), for display: `chosen` and
   * `chosenWins`. `followWins` is what finds closers: the picked wins, then the win the read follows (`kept`: the read
   * without the plans the player said no to), so picking one win never drops another the player left alone.
   */
  function markChosen(route, answer, kinds, kept) {
    var inPlay = function (k) {
      return kinds.indexOf(k) !== -1;
    };
    route.chosen = answer.runs.concat(answer.wins).filter(inPlay);
    route.chosenWins = answer.wins.filter(inPlay);
    route.followWins = route.chosenWins.concat(readWins(kept).filter(function (k) {
      return route.chosenWins.indexOf(k) === -1;
    }));
  }

  /** The ways to win a route follows when finding closers. Not for display: see CS.planShort for what the player picked. */
  function routeWins(route) {
    if (!route) return [];
    return route.followWins || readWins([route.kind].concat(route.also || []));
  }

  function answerRoute(route, answer, cards, slims) {
    var cur = route && route.kind ? [route.kind].concat(route.also || []) : [];
    // review Must 1: an answer is kept per commander, but the read is worked out per deck (and can change with an
    // edit, new tags or a later cycle). Steer only by what the player changed from the read they saw, on top of
    // this deck's read now: a "Looks right" never adds a plan the deck no longer reads.
    var v2 = answer.v === 2;
    var seen = answer.read || (v2 ? CS.planReadAll(route) : CS.planRead(route));
    var seenKs = seen.runs.concat(seen.wins || []);
    var picked = answer.runs.concat(answer.wins || []);
    var added = picked.filter(function (k) {
      return seenKs.indexOf(k) === -1 && cur.indexOf(k) === -1;
    });
    var dropped = v2 ? answer.off.slice() : seenKs.filter(function (k) {
      if (picked.indexOf(k) !== -1 || cur.indexOf(k) === -1) return false;
      return !(answer.wins == null && CS.PLAN_WINS.indexOf(k) !== -1); // review Must 2: "not sure" keeps the read's win plan
    });
    if (!added.length && !dropped.length) {
      if (!route) return route;
      var same = {};
      Object.keys(route).forEach(function (k) {
        same[k] = route[k];
      });
      same.answered = true;
      if (v2) markChosen(same, answer, cur, cur);
      return same;
    }
    var kinds = cur.filter(function (k) {
      return dropped.indexOf(k) === -1;
    }).concat(added);
    var sc0 = (route && route.scores) || {};
    var inPlay = picked.filter(function (k) {
      return kinds.indexOf(k) !== -1;
    });
    // version 2: the main plan is the picked one the deck supports most, never the one tapped first. Commander damage
    // leads only when it is the one way to win picked
    if (v2) inPlay.sort(function (a, b) {
      return (sc0[b] || 0) - (sc0[a] || 0);
    });
    var onlyVoltron = v2 ? answer.wins.length === 1 && answer.wins[0] === "voltron" && kinds.indexOf("voltron") !== -1 : answer.wins === "voltron";
    var kind = onlyVoltron ? "voltron" : inPlay[0] || kinds[0] || null;
    var out = {
      kind: kind,
      also: kinds.filter(function (k) {
        return k !== kind;
      }),
      scores: (route && route.scores) || {},
      power: (route && route.power) || null,
      answered: true,
      read: cur,
      steer: { added: added, dropped: dropped, picked: kinds },
    };
    if (v2) markChosen(out, answer, kinds, cur.filter(function (k) {
      return dropped.indexOf(k) === -1;
    }));
    if (route && route.topTypes) out.topTypes = route.topTypes; // cycle 43
    if (route && route.topType) out.topType = route.topType;
    else {
      var tc = {};
      cards.forEach(function (c) {
        if (c.commander || c.land) return;
        Object.keys(c.subtypes || {}).forEach(function (t) {
          tc[t] = (tc[t] || 0) + 1;
        });
      });
      var top = Object.keys(tc).sort(function (a, b) {
        return tc[b] - tc[a];
      })[0];
      if (top) out.topType = top;
    }
    if (picked.indexOf("voltron") !== -1) {
      var sc = suitCounts(cards);
      out.gear = sc.gear;
      out.heroic = sc.heroic;
      var cmd = CS.teamOf(cards); // cycle 43
      var grows = null;
      (cmd && cmd.parts ? cmd.parts : cmd ? [cmd] : []).some(function (c) {
        grows = CS.selfGrows(c);
        if (grows && cmd.parts) out.grower = c.name;
        return !!grows;
      });
      if (grows) out.grows = grows;
      var suit = suitOf(sc, grows, true); // cycle 48
      if (suit) out.suit = suit;
    }
    return out;
  }

  /**
   * Cycle 34: how a card sits with the plan the player picked. Returns null when there's no answer or it
   * matches the app's read; otherwise {match: 1, kind} for a card that serves a plan the player added,
   * {match: -1, kind} for a card with no role that serves only a plan the player turned down, or {match: 0}.
   */
  CS.planMatch = function (traits, slim, profile) {
    var route = profile && profile.route;
    var st = route && route.steer;
    if (!st || !traits || traits.land || (traits.commander)) return null;
    var top = route.topTypes || route.topType || null; // cycle 43
    var on = st.added.filter(function (k) {
      return servesPlan(k, traits, slim, top);
    })[0];
    if (on) return { match: 1, kind: on };
    if (Object.keys(traits.roles || {}).length) return { match: 0 };
    var cmd = profile.commander;
    if (cmd && Object.keys(traits.gives || {}).some(function (l) {
      return cmd.wants[l] && !(traits.typeOnly && traits.typeOnly[l]);
    }))
      return { match: 0 }; // review Should 1: feeds the commander's own ability (Zurgo wants deaths)
    var off = st.dropped.filter(function (k) {
      return servesPlan(k, traits, slim, top);
    })[0];
    if (off && !st.picked.some(function (k) {
      return servesPlan(k, traits, slim, top);
    }))
      return { match: -1, kind: off };
    return { match: 0 };
  };

  // cycle 91: the trigger a finisher reason names leads to the damage or life loss: both in one ability (one line, with
  // its modes: Blood Artist, Mayhem Devil, Goblin Bombardment's sacrifice cost, a Devil token's "when this token dies",
  // Guttersnipe, Sphinx-Bone Wand), or the trigger feeds the card and another ability spends that on damage (Goblin
  // Sharpshooter's untap, Deathbringer Thoctar's counters, Dynavolt Tower's energy, Aetherflux Reservoir's and South Wind
  // Avatar's life, Niv-Mizzet, Parun's draws). Not a one-shot "when ~ dies" (Juri), an end-step or attack trigger (Syrix,
  // Tetsuo), an emblem (Lukka) or a spell's own damage next to an unrelated death or spell payoff (Kolaghan's Command)
  var ROUTE_HURT = /\bdeals? [^.]*\bdamage\b|(?<!\byou )\bloses? (\d+|x|that much|half|life)\b/;
  var DIES_TRIGGER = /\bwhenever\b[^.]*\b(dies|die|sacrifices?|(is|are) put into (a|an opponent's|your|their owners'?) graveyards? from the battlefield|leaves? the battlefield)\b|\bwhen this token dies\b|\bsacrifice (a|an|another|x|two|three|one or more|any number of)\b[^:.]*:|\b(died|sacrificed) this turn\b/;
  var CAST_TRIGGER = /\bwhenever (you|a player|an opponent|each opponent|another player|target opponent|enchanted player)( [a-z]+)? (casts?|copy|copies)\b|\bmagecraft\b|\bspells? (is|are) cast\b|\b(spells?|instants?|sorcer(y|ies))\b[^.]*\b(you've|you have) cast this turn\b/;
  var ROUTE_FEEDS = [
    [/\buntap ~/, /\{t\}[^:\n]*: [^\n]*\b(deals?|loses?)\b/],
    [/\bput (a|an|one|two|three|x|that many) [^.\n]*\bcounters? on ~/, /\bremove\b[^:\n]*\bcounters?\b[^:\n]*: [^\n]*\b(deals?|loses?)\b/],
    [/\byou get \{e\}/, /\bpay \{e\}[^:\n]*: [^\n]*\b(deals?|loses?)\b/],
    [/\byou gain\b[^.\n]*\blife\b/, /\bwhenever you gain life\b[^\n]*\b(deals?|loses?)\b|\bpay (\d+|x) life: [^\n]*\bdeals?\b/],
    [/\byou draw\b|\bdraw (a|an|one|two|three|x) cards?\b/, /\bwhenever you draw\b[^\n]*\b(deals?|loses?)\b/],
  ];
  function hurtsOnTrigger(bare, trig) {
    var lines = bare.replace(/\n(?=[^\x00-\x7f])/g, " ").split("\n");
    return lines.some(function (line, i) {
      if (!trig.test(line)) return false;
      if (ROUTE_HURT.test(line)) return true;
      return ROUTE_FEEDS.some(function (f) {
        return f[0].test(line) && lines.some(function (o, j) {
          return j !== i && f[1].test(o);
        });
      });
    });
  }

  /**
   * Cycle 20: a card that closes the game for the deck's route, though its text isn't a finisher by itself:
   * death drains in an aristocrats deck, team pumps in a wide deck, spell burn in a spells deck, life-gain
   * drains, milling, land-drop damage. Returns the reason or null.
   */
  CS.routeWin = function (traits, slim, route) {
    if (!traits || traits.land || !route) return null;
    var r = {};
    var ks = [route.kind].concat(route.also || []);
    ks.forEach(function (k) {
      r[k] = true;
    });
    var millWin = routeWins(route).indexOf("mill") !== -1; // cycle 88: the read's win plan, or one the player picked
    var g = traits.gives, w = traits.wants;
    var bare = String(traits.text || "").replace(/\([^)]*\)/g, "");
    var hurts = g.drain || g.burn;
    if ((r.aristocrats || r["go-wide"] || r.kindred) && hurts && w.deaths && hurtsOnTrigger(bare, DIES_TRIGGER)) return "drains the table as creatures die"; // cycle 91: tied
    if ((r.lifegain || r.drain) && hurts && w.lifegain) return "turns life gain into lost life";
    if ((r.spells || r.drain) && hurts && w.spells && (hurtsOnTrigger(bare, CAST_TRIGGER) || /\b(extort|storm)\b/.test(bare))) return "deals damage as you cast spells"; // cycle 91: tied (extort and storm hurt per spell)
    if ((r.drain || r.wheels) && hurts && w.oppdraw) return "punishes opponents for drawing";
    // cycle 45 (tester run, Krenko: Goblin War Strike and Massive Raid dealt as weak): damage equal to your board
    if ((r["go-wide"] || r.kindred || r.aggro) && BOARD_DMG.test(bare)) return "turns your board into damage"; // cycle 91: reaches a player
    if (r.lands && w.landfall && (hurts || g.bodies)) return "turns land drops into damage or an army";
    if ((r.drain || r.lands || r.artifacts || r["go-wide"]) && /\bdeals? \d+ damage to each opponent\b|\beach opponent loses \d+ life\b/.test(bare) && /\bwhenever\b/.test(bare)) return "hits every opponent again and again";
    // cycle 88: only when milling opponents out is how the deck wins (The Wise Mothman mills to fuel itself)
    if (millWin && g.oppmill) return "mills opponents out";
    // cycle 32 (Archidekt: owners file Aurelia, Aggravated Assault, Karlach and Relentless Assault as finishers)
    if ((r.aggro || r["go-wide"] || r.kindred || r.voltron || r.counters || r.big) && /\badditional combat phases?\b/.test(bare)) return "gives an extra combat";
    // cycle 32 (Archidekt: Kaldra Compleat, Colossus Hammer): gear that makes the commander lethal in a few hits
    if (r.voltron && g.gear && /\b(equipped|enchanted) creature gets \+([4-9]|\d\d)\/|\b(equipped|enchanted) creature (has|gains) [^.]*\bdouble strike\b/.test(bare)) return "makes your commander lethal";
    // cycle 32 (Archidekt: Cyberdrive Awakener, filed as a finisher 13 times): artifacts that become an army
    if (r.artifacts && /\beach noncreature artifact you control becomes\b|\bnoncreature artifacts you control (are|become) [^.]*\bcreatures?\b/.test(bare)) return "turns your artifacts into an army";
    if ((r["go-wide"] || r.kindred || r.aggro || r.counters || r.pump) && /\b(other )?(creatures|[a-z]+s) you control get \+(\d+|x)\/\+(\d+|x)\b/.test(bare)) return "pumps the team";
    // cycle 88 (plan review: finishers came only from the main route's branches, so goad, fights and commander-damage decks
    // listed none: Nelly Borca, Sisters of Stone Death): how the deck closes when that isn't its main plan.
    // Goad: payoffs for goaded or forced attacks, and making the whole table attack (Hot Pursuit, Vengeful Ancestor, Taunt from the Rampart)
    if ((r.goad || r.fights) && ((w.forced && /\bgoaded\b/.test(bare)) || /\bgoad all creatures\b|\bcreatures your opponents control attack each combat if able\b|\bcreatures? (an opponent controls|your opponents control) deals? combat damage to (one or more of )?your opponents\b/.test(bare))) return "makes forced attacks pay off";
    // combat decks: damage doublers (Fiendish Duo, The Sound of Drums, Torbran)
    if ((r.goad || r.fights || r.aggro || r["go-wide"] || r.kindred || r.voltron) && /\bwould deal (combat )?damage to (an opponent|a player|a permanent or player|an opponent or a permanent an opponent controls)\b[^.]*\b(double that damage|that much damage plus \d+)\b/.test(bare)) return "doubles the damage that gets through";
    // a team swing: counters on the whole team (Cathars' Crusade), the team gets through (Herald of Secret Streams, Kodama of the West Tree, Champion of Lambholt)
    if ((r.aggro || r["go-wide"] || r.kindred || r.counters || r.pump) && TEAM_GROW.test(bare)) return "grows the whole team";
    if ((r.aggro || r["go-wide"] || r.kindred || r.counters || r.pump) && TEAM_EVADE.test(bare)) return "gets the team through";
    // commander damage: gear and spells that get the threat through or make one hit enough (Power Fist, Whispersilk Cloak, Vorpal Sword)
    // review of cycle 88: plain trample on gear isn't enough (Shadowspear, The Reaver Cleaver were listed in every voltron deck)
    if (r.voltron && (g.gear || g.heroic) && /\b(equipped|enchanted|target) creature (gets [^.]*and )?(has|gains?) [^.]*\b(double strike|infect|can't be blocked(?! (by|except)))\b|\b(equipped|enchanted|target) creature can't be blocked\b(?! (by|except))|\bthat player loses the game\b/.test(bare)) return "gets your commander through";
    // cycle 43 (Kudo + Elesh Norn): with every creature leveled, -N/-N to opponents' creatures wipes their board
    var shrink = /\bcreatures your opponents control get -(\d+)\/-(\d+)\b/.exec(bare);
    if (route.level && shrink && parseInt(shrink[2], 10) >= route.level.t) return "wipes opponents' creatures (yours stay bigger)";
    if (r.big && /\bcreature\b/.test(String(slim.frontType || slim.typeLine || "").toLowerCase()) && typeof slim.power === "number" && slim.power >= 6 && /\b(flying|trample)\b/.test(bare)) return "a huge flier or trampler";
    return null;
  };

  /** Cycle 19: a creature that wins by itself once it's on the battlefield (annihilator, 10+ power, big infect). */
  CS.isBigBody = function (traits, slim) {
    if (!traits || traits.land || !slim) return false;
    var types = String(slim.frontType || slim.typeLine || "").toLowerCase().split("//")[0];
    if (!/\bcreature\b/.test(types)) return false;
    var bare = String(traits.text || "").replace(/\([^)]*\)/g, "");
    var pw = typeof slim.power === "number" ? slim.power : null;
    return /\bannihilator\b/.test(bare) || (pw != null && pw >= 10) || (pw != null && pw >= 6 && /\binfect\b/.test(bare));
  };

  /**
   * Cycle 19: a card's job in the deck's game plan, when it has one beyond its role:
   * "win" (a finisher, or a big body the deck puts into play for free), "voltron" (Equipment, an
   * Aura or a spell that suits up the commander, when the deck wins that way), "fuel" (makes the
   * commander's own ability go: extra land drops for Zimone, keyword donors for Rayami), or null.
   */
  CS.planJobFor = function (traits, slim, profile) {
    if (!traits || traits.land || !profile) return null;
    var g = CS.gameKinds(traits, slim);
    if (g.win.length || (CS.isBigBody(traits, slim) && CS.isCheatPayload(traits, profile))) return "win";
    var cmd = profile.commander;
    if (profile.route && profile.route.kind === "voltron" && profile.route.suit !== "self" && (traits.gives.gear || traits.gives.heroic)) return "voltron"; // cycle 48: not for a self-grower
    if (cmd && cmd.id !== traits.id && Object.keys(traits.gives).some(function (l) {
      // cycle 20: a card's type counts when the commander pays off that type (Sagas for Tom Bombadil,
      // Auras for Light-Paws); measured on the plan labels, fuel found 42% -> 49%
      return cmd.wants[l] && l !== "etb";
    }))
      return "fuel";
    return null;
  };

  var DRAIN_ROUTES = { drain: true, aristocrats: true, lifegain: true, spells: true, wheels: true };
  var SMALL_DRAIN_WHY = { "drains the table": true, "hits every opponent": true, "turns spare mana into damage": true };
  var DRAIN_SCALES = /\brepeat the following process x times\b|\btimes x damage\b|\b(loses|deals) x\b|\bx (life|damage)\b|\bthat much\b|\b(life|damage) equal to\b|\bfor each\b|\bwhere x is\b|\bhalf (their|his or her)\b/;
  var DRAIN_STACK = 4; // cycle 25: this many small drains add up to a finisher (outcome check: 3, 4 and 5 keep 95%, 94% and 94% of real drain decks)
  // review of cycle 88 (TOPUP TUNE, the owners' own finisher calls): route closers owners rarely file as finishers are
  // backup. Team-wide counters 4 of 97, forced-attack payoffs 0 of 13, evasion gear 1 of 19; a reason under 13% (half
  // the finisher F1 of 26%) lowers F1, and the other new ones clear it (the team gets through 14%, damage doublers 15%)
  var BACKUP_WHY = { "grows the whole team": true, "makes forced attacks pay off": true, "gets your commander through": true };
  CS.gamePlan = function (profile, byId, fits) {
    var engine = [];
    var wins = [];
    var protection = [];
    var tutors = [];
    var kinds = { cards: [], mana: [], creatures: [], removal: [], doubling: [], landdrops: [], blinking: [], sacping: [], fuel: [] };
    var ids = {};
    var manaCards = 0; // mana engines whether or not they tie in: what the deck was built to do with mana
    var byFit = function (a, b) {
      return (b.commander ? 1 : 0) - (a.commander ? 1 : 0) || (fits[b.id] || 0) - (fits[a.id] || 0);
    };
    var cards = profile.cards.filter(function (c) {
      return !c.land;
    }).slice().sort(byFit);
    // cycle 91 (engine list): a draw engine that fires only on spells of a creature type the deck barely runs (a Wizard
    // engine with no Wizards) can't fire here
    var typeGatedOff = function (c) {
      var m = /\bwhenever you cast an? ([a-z]+) spell\b/.exec(String(c.text || ""));
      if (!m || /^(creature|noncreature|instant|sorcery|artifact|nonartifact|enchantment|planeswalker|battle|legendary|historic|multicolored|monocolored|colorless|white|blue|black|red|green|kicked|modal|permanent|nonland|aura|equipment|vehicle|saga|adventure|outlaw|tribal|kindred)$/.test(m[1])) return false;
      return ((profile.typeCount || {})[m[1]] || 0) < 3;
    };
    cards.forEach(function (c) {
      var g = CS.gameKinds(c, byId[c.id]);
      if (g.engine.indexOf("mana") !== -1) manaCards++;
      // an engine piece is part of this deck's engine only when it ties in (an off-plan engine is just a card)
      if (g.engine.length && (c.commander || (fits[c.id] || 0) >= 40 || ((fits[c.id] || 0) >= 15 && profile.route && profile.route.kind === "combo" && g.engine.indexOf("cards") !== -1 && !typeGatedOff(c)))) { // cycle 45 (Mothman: Rhystic Study, Mystic Remora)
        engine.push({ name: c.name, id: c.id, kinds: g.engine, commander: !!c.commander });
        g.engine.forEach(function (k) {
          kinds[k].push(CS.frontName(c.name));
        });
        ids[c.id] = "engine";
      }
      if (g.win.length) {
        wins.push({ name: c.name, id: c.id, why: g.win[0], commander: !!c.commander });
        ids[c.id] = ids[c.id] || "win";
      } else if (!c.commander && profile.route && (fits[c.id] || 0) >= 20 && CS.routeWin(c, byId[c.id], profile.route)) {
        // cycle 20: a finisher for this deck's route (Blood Artist in aristocrats, an anthem in a wide deck)
        wins.push({ name: c.name, id: c.id, why: CS.routeWin(c, byId[c.id], profile.route), commander: false });
        ids[c.id] = ids[c.id] || "win";
      } else if (!c.commander && CS.isBigBody(c, byId[c.id]) && CS.isCheatPayload(c, profile)) {
        // cycle 19 (Kozilek, Butcher of Truth in Zimone): a huge creature the deck puts into play for free
        wins.push({ name: c.name, id: c.id, why: "a huge body, put into play for free", commander: false });
        ids[c.id] = ids[c.id] || "win";
      }
      if (!c.commander && !ids[c.id]) {
        var job = CS.planJobFor(c, byId[c.id], profile);
        if (job === "voltron") ids[c.id] = "voltron";
        else if (job === "fuel" && (fits[c.id] || 0) >= 40) {
          ids[c.id] = "fuel";
          kinds.fuel.push(CS.frontName(c.name));
        }
      }
      if (!c.commander && c.roles.protection) protection.push(CS.frontName(c.name));
      if (!c.commander && c.roles.tutors) tutors.push(CS.frontName(c.name));
    });
    // cycle 33 (UI review: the game plan said 1 tutor, Roles said 2): a land that finds a card or protects
    // (Urza's Saga, a land that gives hexproof) does that job too, so both lists count it, as Roles does
    profile.cards.forEach(function (c) {
      if (!c.land || c.commander) return;
      if (c.roles.tutors) tutors.push(CS.frontName(c.name));
      if (c.roles.protection) protection.push(CS.frontName(c.name));
    });
    var rc = profile.roleCount || {};
    var cmd = profile.commander;
    var cmdSlim = cmd ? byId[cmd.id] : null;
    var cmdCmc = cmdSlim && typeof cmdSlim.cmc === "number" ? cmdSlim.cmc : 0;
    // built to make a lot of mana: many sources on purpose, or mana engines, or a huge commander
    var manaRamp = profile.cards.filter(function (c) {
      return !c.land && c.roles.ramp && /\badds?\b/.test(String(c.text || "")); // cycle 23: a land dropper is ramp, not a mana maker
    }).length;
    var bigMana = manaRamp >= 18 || manaCards >= 3 || cmdCmc >= 7;
    var notes = [];
    var cmdEngine = engine.some(function (e) {
      return e.commander;
    });
    var selfProtect = !!(cmd && cmd.roles && cmd.roles.protection);
    if (protection.length + (selfProtect ? 1 : 0) < 3)
      notes.push(
        "Engine protection: " + protection.length + (cmdEngine ? " (commander is in the engine)" : "") +
          CS.DOT + "engine decks run 3+ (counterspells, hexproof, phasing)",
      );
    if (engine.length < 4)
      notes.push("Few repeat engines: " + engine.length + CS.DOT + "mostly one-time cards");
    var route = profile.route || null;
    // cycle 25 (outcome check: 952 of 1,497 decks got a drain finisher, most from one ping card such as Impact
    // Tremors in an artifacts deck): a small repeat drain or ping closes games only when the deck is built to
    // drain (its route) or runs several that add up. One that scales (X, "that much") or the commander still
    // counts. The others stay finishers (they can close a game, and the cut ideas keep them) but as backup:
    // listed after the main ones, so the plan reads "wins in combat, with Sanctum Seeker as backup".
    // cycle 26 (Tyvar: Bloodthirsty Conqueror "drains the table"): "whenever an opponent loses life, you gain that
    // much" is half of a loop (Exquisite Blood + Sanguine Bond). Alone it only gains life, so it's a finisher only
    // when the deck has the other half ("whenever you gain life, an opponent loses that much").
    var cardText = function (w) {
      return String((byId[w.id] && byId[w.id].text) || "").toLowerCase().replace(/\([^)]*\)/g, "");
    };
    var LOSS_TO_GAIN = /\bwhenever (an opponent|a player) loses life, you gain\b/;
    var GAIN_TO_LOSS = /\bwhenever you gain life, (target|each|that) (opponent|player)s? loses?\b/;
    var gainToLoss = profile.cards.some(function (c) {
      return !c.land && GAIN_TO_LOSS.test(String(c.text || "").replace(/\([^)]*\)/g, ""));
    });
    if (!gainToLoss) {
      var halves = wins.filter(function (w) {
        var t = cardText(w);
        return w.why === "drains the table" && LOSS_TO_GAIN.test(t) && !/\beach opponent loses\b|\btarget (opponent|player) loses\b/.test(t);
      });
      wins = wins.filter(function (w) {
        return halves.indexOf(w) === -1;
      });
      halves.forEach(function (w) {
        if (ids[w.id] === "win") delete ids[w.id];
      });
    }
    var drainRoute = route && [route.kind].concat(route.also || []).some(function (k) {
      return DRAIN_ROUTES[k];
    });
    if (!drainRoute) {
      var pings = wins.filter(function (w) {
        return !w.commander && SMALL_DRAIN_WHY[w.why] && !DRAIN_SCALES.test(String((byId[w.id] && byId[w.id].text) || "").toLowerCase().replace(/\([^)]*\)/g, ""));
      });
      if (pings.length < DRAIN_STACK) {
        pings.forEach(function (w) {
          w.backup = true;
        });
        wins = wins.filter(function (w) {
          return !w.backup;
        }).concat(pings);
      }
    }
    // review of cycle 88: closers owners rarely call finishers (BACKUP_WHY) are listed after the main ones and don't count
    // toward CS.WIN_MIN, so a deck they'd fill still reads short on ways to win
    var late = wins.filter(function (w) {
      return !w.commander && BACKUP_WHY[w.why];
    });
    late.forEach(function (w) {
      w.backup = true;
    });
    wins = wins.filter(function (w) {
      return late.indexOf(w) === -1;
    }).concat(late);
    if (route && route.kind === "voltron" && cmd) {
      var suit = route.gear + " Equipment and Auras" + (route.heroic ? " and " + route.heroic + " spells that target it" : "");
      // cycle 48: a deck carried by pump spells says so first
      if (route.suit === "pump") suit = route.heroic + " spells that target it" + (route.gear ? " and " + route.gear + " Equipment and Auras" : "");
      wins.unshift({ name: cmd.name, id: cmd.id, why: route.grows && !route.gear ? "commander damage, it " + route.grows : route.gear || route.heroic ? "commander damage, " + (route.suit === "pump" ? "pumped by " : "suited up by ") + suit : "commander damage", commander: true });
    } else if (route && route.grows && cmd) {
      wins.unshift({ name: route.grower || cmd.name, id: cmd.id, why: "commander damage, it " + route.grows, commander: true });
    }
    return {
      engine: engine,
      engineCount: engine.length,
      kinds: kinds,
      protection: protection,
      tutors: tutors,
      route: route,
      wins: wins,
      ramp: rc.ramp || 0,
      removal: rc.removal || 0,
      wipes: rc.wipes || 0,
      bigMana: bigMana,
      ids: ids,
      notes: notes,
    };
  };

  var KIND_WORDS = { cards: "cards", mana: "mana", creatures: "creatures", removal: "opponents sacrifice", doubling: "double what other cards do", landdrops: "give extra land drops", blinking: "blink your creatures", sacping: "turn creatures into damage" };

  /** The game plan as short lines for the Your deck panel and run.js; `combos`: complete combos in the deck. */
  CS.gamePlanLines = function (g, combos) {
    if (!g) return [];
    var short = function (n) {
      return String(n).split(",")[0];
    };
    var two = function (list) {
      return list.slice(0, 2).map(short).join(" and ");
    };
    var lines = [];
    // cycle 20: the route first
    if (g.route && g.route.kind) {
      var rw = function (k) {
        return CS.planWord(k, g.route, true); // cycle 48
      };
      var pw = g.route.power;
      // cycle 51: tags, no closing period
      // version 2 answers: only what the player picked is "Your plan"; plans they left alone stay under "my read"
      var inRoute = [g.route.kind].concat(g.route.also || []);
      var chosen = g.route.chosen && g.route.chosen.length ? inRoute.filter(function (k) {
        return g.route.chosen.indexOf(k) !== -1;
      }) : null;
      var named = chosen || inRoute;
      // an answer with only a "not my plan" picks nothing, so what is left is still the app's read
      var mine = g.route.answered && !(g.route.chosen && !g.route.chosen.length);
      var plan = (mine ? "Your plan: " : "Plan: ") + rw(named[0]) + (named.length > 1 ? CS.DOT + "also " + named.slice(1).map(rw).join(", ") : "");
      // cycle 34: when the player's answer differs from the app's read, say what the app read
      var readKs = g.route.read || (chosen && chosen.length < inRoute.length ? inRoute : null);
      if (readKs && readKs.length) plan += CS.DOT + "my read: " + CS.listWords(readKs.map(function (k) {
        return CS.planWord(k, g.route);
      }));
      else if (g.route.steer) plan += CS.DOT + "no plan read";
      if (g.route.kind === "combo" && pw) plan += CS.DOT + pw.tutors + " tutors, " + pw.fast + " fast mana, " + pw.free + " free spells, average mana value " + pw.avg;
      lines.push(plan);
    }
    var parts = [];
    ["cards", "mana", "creatures", "removal"].forEach(function (k) {
      if ((g.kinds[k] || []).length) parts.push(KIND_WORDS[k] + " (" + two(g.kinds[k]) + ")");
    });
    var eng = "Engine: " + g.engineCount + (g.engineCount === 1 ? " card" : " cards") + (parts.length ? CS.DOT + "making " + parts.join(", ") : "");
    if (g.kinds.doubling.length) eng += CS.DOT + g.kinds.doubling.length + (g.kinds.doubling.length === 1 ? " copier or doubler (" : " copiers or doublers (") + two(g.kinds.doubling) + ")";
    // cycle 19: cards that make the commander's own ability go (Exploration for Zimone)
    if (g.kinds.fuel && g.kinds.fuel.length) eng += CS.DOT + g.kinds.fuel.length + " feed the commander (" + two(g.kinds.fuel) + ")";
    lines.push(eng);
    var some = function (list) {
      return list.length ? " (" + list.slice(0, 3).map(short).join(", ") + (list.length > 3 ? " +" + (list.length - 3) + " more" : "") + ")" : "";
    };
    lines.push("Protection: " + g.protection.length + some(g.protection));
    lines.push("Tutors: " + g.tutors.length + some(g.tutors));
    lines.push("Mana: " + g.ramp + " sources" + (g.ramp >= 18 && g.bigMana !== false ? CS.DOT + "built for big mana" : g.kinds.mana.length >= 3 ? CS.DOT + g.kinds.mana.length + " mana engines" : "") +
      CS.DOT + "removal " + g.removal + CS.DOT + "wipes " + g.wipes);
    var main = g.wins.filter(function (x) {
      return !x.backup;
    });
    var backup = g.wins.filter(function (x) {
      return x.backup;
    });
    var w = main.slice(0, 3).map(function (x) {
      return short(x.name) + " (" + x.why + ")";
    });
    // cycle 44 (tester run: Avenger and Craterhoof hidden): say when there are more finishers than the three named
    if (main.length > 3) w.push("+" + (main.length - 3) + " more");
    // cycle 25: a lone ping or drain outside a drain plan is a backup finisher
    if (backup.length && main.length < 3) w.push("backup " + two(backup.map(function (x) { return x.name; })) + (backup.length > 2 ? " +" + (backup.length - 2) + " more" : ""));
    var comboWords = combos === 1 ? "the 1 combo" : "1 of " + combos + " combos";
    var win = "Wins with: " + (w.length ? w.join(CS.DOT) + (combos ? CS.DOT + "or " + comboWords : "") : combos ? comboWords : "no clear finisher" + CS.DOT + "combat or engine value");
    lines.push(win);
    return lines;
  };

  /**
   * Cycle 16 ("Your deck" needs context): where a deck's Fit sits next
   * to 57 well-liked Moxfield decks (cycles 10-12 benchmark, scored by the
   * cycle 16 core.js): lowest 31, middle half 45-51, highest 56. Cycle 18's core.js: 32, 45-52, 56.
   */
  CS.DECK_FIT_BENCH = { n: 57, min: 32, low: 45, high: 52, max: 56 }; // cycle 18 rescore (was 31, 45, 51, 56)

  /**
   * Cycle 85 (from the Deck tab review, cycle 81's helpers): the card type a deck list files a card under, the way
   * Moxfield and Archidekt group a list. A land is a land whatever else it is; then creature, planeswalker, battle,
   * artifact, enchantment, instant, sorcery. `typeLine`: the front face's type line.
   */
  CS.CARD_GROUPS = ["Creatures", "Planeswalkers", "Battles", "Artifacts", "Enchantments", "Instants", "Sorceries", "Lands", "Other"];
  CS.cardGroup = function (typeLine) {
    var t = String(typeLine || "").split("//")[0].toLowerCase();
    var dash = t.search(/\s[^\sa-z]+\s/); // the dash before the subtypes, whatever dash it is
    if (dash !== -1) t = t.slice(0, dash);
    var has = function (w) {
      return new RegExp("\\b" + w + "\\b").test(t);
    };
    if (has("land")) return "Lands";
    if (has("creature")) return "Creatures";
    if (has("planeswalker")) return "Planeswalkers";
    if (has("battle")) return "Battles";
    if (has("artifact")) return "Artifacts";
    if (has("enchantment")) return "Enchantments";
    if (has("instant")) return "Instants";
    if (has("sorcery")) return "Sorceries";
    return "Other";
  };

  /**
   * Cycle 85: a deck list in type groups, in CS.CARD_GROUPS' order, empty groups left out. `rows`: [{name, qty,
   * typeLine}] (anything else on a row is kept). Returns [{group, count, rows}], rows by name; count adds up qty.
   */
  CS.groupDeckRows = function (rows) {
    var by = {};
    (rows || []).forEach(function (r) {
      var g = CS.cardGroup(r.typeLine);
      (by[g] = by[g] || []).push(r);
    });
    return CS.CARD_GROUPS.filter(function (g) {
      return by[g];
    }).map(function (g) {
      var list = by[g].slice().sort(function (a, b) {
        var x = String(a.name).toLowerCase(), y = String(b.name).toLowerCase();
        return x < y ? -1 : x > y ? 1 : 0;
      });
      return {
        group: g,
        count: list.reduce(function (n, r) {
          return n + (r.qty || 1);
        }, 0),
        rows: list,
      };
    });
  };
  CS.deckFitWords = function (score) {
    var b = CS.DECK_FIT_BENCH;
    // cycle 33 (UI review: "higher than all 57" read as "your deck is done"): where it sits, plainly
    var where = score > b.high ? "above" : score >= b.low ? "in" : "below";
    return where + " the " + b.low + "-" + b.high + " range most well-liked decks score";
  };

  /** Cycle 33: the deck's score as one plain line for the top of the Your deck panel. */
  CS.deckScoreLine = function (score) {
    return "Deck score " + score + "/100" + CS.DOT + "tie-in and strength" + CS.DOT + CS.deckFitWords(score);
  };

  /**
   * Cycle 33 (UI review: "heavy" and "light" don't say good or bad): a role count in words with what to do.
   * Returns {word, advice}: "fewer than most" with "consider 1-2 more", "more than most" with "fine, unless
   * you need room", or "about right".
   */
  CS.roleAdvice = function (have, target) {
    var w = CS.roleWord(have, target);
    var gap = target - have; // cycle 85: one short says 1, not 1-2
    if (w === "light") return { word: "fewer than most", advice: "consider " + (gap >= 3 ? "2-3" : gap > 1 ? "1-2" : "1") + " more" };
    if (w === "heavy") return { word: "more than most", advice: "fine, unless you need room" };
    return { word: "about right", advice: "" };
  };

  /**
   * Cycle 33 (UI review: the panel was about 600 words): the deck in 3-4 short lines, for the top of the panel.
   * `roleCount`: CS.deckProfile's; `plan`: the game plan's first line ("Plan: ..."); `combos`: {inDeck, oneAway}
   * counts or null; `cuts`: how many cut ideas. Returns an array of strings.
   */
  CS.deckSummary = function (score, roleCount, plan, combos, cuts, targets) {
    // cycle 37 (the reasons ran long): each line is a short verdict; `why`, when
    // there is one, is the longer reason the page shows behind a tap. Returns [{text, why}].
    var b = CS.DECK_FIT_BENCH;
    var where = score > b.high ? "above most popular decks" : score >= b.low ? "about the same as most popular decks" : "below most popular decks";
    var lines = [{
      text: "Deck score " + score + "/100 \u00b7 " + where,
      why: "Tie-in and card strength" + CS.DOT + "well-liked decks: " + b.low + "-" + b.high,
    }];
    if (plan) lines.push({ text: plan, why: null });
    var more = [], fewer = [], typical = [];
    CS.SYN_ROLES.forEach(function (r) {
      var have = (roleCount || {})[r.key] || 0;
      var tgt = targets && typeof targets[r.key] === "number" ? targets[r.key] : r.target; // cycle 44
      var a = CS.roleAdvice(have, tgt);
      var name = r.label.toLowerCase();
      if (a.word === "more than most") more.push(name + " " + have);
      if (a.word === "fewer than most") fewer.push(name + " " + have);
      if (a.word !== "about right") typical.push(tgt + " " + name);
    });
    var roles = [];
    if (fewer.length) roles.push("Short on: " + fewer.join(", "));
    if (more.length) roles.push("Plenty of: " + more.join(", "));
    lines.push(roles.length
      ? { text: roles.join(CS.DOT), why: (targets ? "This commander's decks: ~" : "Most decks: ~") + typical.join(", ~") }
      : { text: "Roles: all typical", why: "Ramp, card draw, removal, board wipes, tutors, protection" });
    var tail = [];
    if (combos) tail.push("Combos: " + combos.inDeck + " in the deck, " + combos.oneAway + " cards would finish one");
    if (typeof cuts === "number") tail.push(cuts ? cuts + (cuts === 1 ? " cut idea" : " cut ideas") : "no clear cuts");
    if (tail.length) lines.push({ text: tail.join(" \u00b7 "), why: null });
    return lines;
  };

  /**
   * Cycle 80 (a strength read like playmanafold's; strength lab 1 picked the port over learned weights):
   * a deck's strength the way playmanafold.com reads it, ported from its page code (forgesim/manafold.py on the
   * sims branch, checked on Manafold's 185 precons: power exact on 150, within 1 point on 172).
   * power 0-100 = 26 + 3.2 fast mana + 4.6 Game Changers + 2 tutors + 0.5 ramp + 0.55 draw
   *   + 0.45 (removal + counterspells) + 0.8 wipes + 5 (3.5 - average mana value of nonlands).
   * A card allowed in multiples (basics, "any number of cards named") counts once. Band: 7+ Game Changers or power
   * 84+ is 5; 4+ or 70+ is 4; 1+ or 52+ is 3; else 2. A two-card combo lifts to 3 (4 when Spellbook tags it
   * Ruthless); Manafold's land-denial list lifts to 4. Level is where power sits in the band (thirds).
   * ten: band 2 -> 1-4 (power 20-52 in quarters), 3 -> 5-7 (its level), 4 -> 8-9 (halves), 5 -> 10.
   * The band is kept for the math only; the page never shows it (the page's Bracket row is CS.deckBracket, Wizards' own rules).
   * `slims`: the deck's slim cards (commanders included), each with `copies` when more than 1.
   * `combos`: CS.deckCombos(...).inDeck, or null. Returns {power, band, level, ten, counts, gcCards, fastCards,
   * landDenial, combos, avgMv}.
   */
  CS.MF_FAST = ["Sol Ring", "Mana Crypt", "Mana Vault", "Grim Monolith", "Jeweled Lotus", "Chrome Mox", "Mox Diamond", "Mox Opal", "Mox Amber", "Mox Jasper", "Lotus Petal", "Dark Ritual", "Cabal Ritual", "Rite of Flame", "Pyretic Ritual", "Desperate Ritual", "Simian Spirit Guide", "Elvish Spirit Guide", "Ancient Tomb", "City of Traitors", "Gaea's Cradle", "Serra's Sanctum", "Carpet of Flowers"];
  CS.MF_LAND_DENIAL = ["Blood Moon", "Magus of the Moon", "Back to Basics", "Armageddon", "Ravages of War", "Catastrophe", "Jokulhaups", "Obliterate", "Ruination", "Winter Orb", "Static Orb", "Rising Waters", "Hokori, Dust Drinker", "Contamination", "Sunder", "Impending Disaster"];
  var MF_RE = {
    counter: /counter target (?:\w+\s+)*spell|counter that spell/i,
    wipe: /(?:destroy|exile) all [\w\s-]*(?:creature|permanent|artifact|enchantment)|deals? (?:\d+|x) damage to each creature|(?:each|all) creatures? gets? -\d+\/-\d+/i,
    removal: /(?:destroy|exile) target|deals? (?:\d+|x) damage to (?:any target|target )|target creature gets -\d+\/-\d+|return target (?:creature|nonland permanent|permanent|artifact|enchantment) to its owner's hand|target permanent shuffles it into|target creature's owner shuffles/i,
    search: /search your library for/i,
    landSearch: /search your library for (?:a|an|up to \w+|\w+)? ?(?:basic )?(?:land|lands|plains|island|swamp|mountain|forest)/i,
    sacLand: /(?<!cycling\u2014)\bsacrifice (?:a|an|one) (?:basic )?land\b/i,
    multiLandSearch: /search your library for (?:up to )?(?:two|three|four|five|x|that many)\b/i,
    draw: /draw (?:a card|\w+ cards|that many cards)/i,
    addMana: /\{t\}[^:]{0,24}: ?add|add \{[wubrgc]|add (?:one|two|three|x) mana|adds an additional (?:\{[wubrgc]|one mana)/i,
    others: /(?:each|target) (?:opponent|other player|player)s? draws?[^.]*\.?/gi,
    exileNamed: /exile [^.]*\bcards? named [^.]*from your graveyard\.? If you do, search your library[^.]*\./gi,
    many: /a deck can have (?:any number of|up to \w+) cards named/i,
  };
  function mfKey(n) {
    return String(n || "").toLowerCase().replace(/\u2019/g, "'").trim();
  }
  var MF_FAST_K = {};
  CS.MF_FAST.forEach(function (n) {
    MF_FAST_K[mfKey(n)] = true;
  });
  var MF_LD_K = {};
  CS.MF_LAND_DENIAL.forEach(function (n) {
    MF_LD_K[mfKey(n)] = true;
  });
  var MF_SUPER = ["creature", "planeswalker", "instant", "sorcery", "artifact", "enchantment", "land", "battle"];

  /** One card's part of the power reading (per copy unless it counts once). Exposed for the Power up pile's reasons. */
  CS.mfCard = function (s) {
    var text = String((s && (s.text != null ? s.text : s.oracle)) || "");
    var tl = String((s && (s.typeLine || s.types)) || "").split("//")[0].toLowerCase();
    var sup = null;
    for (var i = 0; i < MF_SUPER.length; i++)
      if (tl.indexOf(MF_SUPER[i]) !== -1) {
        sup = MF_SUPER[i];
        break;
      }
    var land = sup === "land";
    var name = String((s && s.name) || "");
    var keys = [mfKey(name), mfKey(CS.frontName(name))];
    var j = text.replace(/\([^)]*\)/g, " ");
    var n = j.replace(MF_RE.exileNamed, " ");
    var o = { land: land, mv: typeof s.cmc === "number" ? s.cmc : 0, counters: 0, wipes: 0, removal: 0, draw: 0, ramp: 0, tutors: 0, fastMana: 0,
      gc: s.gameChanger === true, landDenial: !!(MF_LD_K[keys[0]] || MF_LD_K[keys[1]]), once: CS.isBasicLand(name) || MF_RE.many.test(text) };
    if (MF_RE.counter.test(j)) o.counters = 1;
    if (MF_RE.wipe.test(j)) o.wipes = 1;
    else if (MF_RE.removal.test(j)) o.removal = 1;
    if (MF_RE.draw.test(j.replace(MF_RE.others, " "))) o.draw = 1;
    if (!land) {
      if (MF_RE.search.test(n)) {
        if (MF_RE.landSearch.test(n)) {
          // as Manafold: a land search is ramp unless it sacrifices a land for just one (Manafold's own grouping)
          if (!(MF_RE.sacLand.test(text.replace(/\([^)]*\)/g, "")) && !MF_RE.multiLandSearch.test(j))) o.ramp += 1;
        } else o.tutors = 1;
      }
      if (MF_RE.addMana.test(j)) o.ramp += 1;
    }
    if (MF_FAST_K[keys[0]] || MF_FAST_K[keys[1]]) o.fastMana = 1;
    return o;
  };

  CS.deckPower = function (slims, combos) {
    var counts = { fastMana: 0, gc: 0, tutors: 0, ramp: 0, draw: 0, removal: 0, counters: 0, wipes: 0 };
    var seen = {};
    var gcCards = [], fastCards = [], ld = [];
    var mvSum = 0, nonland = 0;
    (slims || []).forEach(function (s) {
      if (!s || !s.name) return;
      var k = mfKey(s.name);
      var q = typeof s.copies === "number" && s.copies > 1 ? s.copies : 1;
      var c = CS.mfCard(s);
      if (!c.land) {
        nonland += q;
        mvSum += c.mv * q;
      }
      var m = c.once ? (seen[k] ? 0 : 1) : q;
      seen[k] = true;
      ["fastMana", "tutors", "ramp", "draw", "removal", "counters", "wipes"].forEach(function (f) {
        counts[f] += c[f] * m;
      });
      if (c.gc && gcCards.indexOf(s.name) === -1) gcCards.push(s.name);
      if (c.fastMana) fastCards.push(s.name);
      if (c.landDenial && ld.indexOf(s.name) === -1) ld.push(s.name);
    });
    counts.gc = gcCards.length;
    var avg = nonland ? Math.round((mvSum / nonland) * 10) / 10 : 0;
    var p = 26 + counts.fastMana * 3.2 + counts.gc * 4.6 + counts.tutors * 2 + counts.ramp * 0.5 + counts.draw * 0.55 +
      (counts.removal + counts.counters) * 0.45 + counts.wipes * 0.8 + (3.5 - avg) * 5;
    var power = Math.max(0, Math.min(100, Math.floor(p + 0.5)));
    var two = (combos || []).filter(function (c) {
      return c && Array.isArray(c.cards) && c.cards.length <= 2;
    });
    var early = two.some(function (c) {
      return c.bracket === "R";
    });
    var g = counts.gc;
    var band = g >= 7 || power >= 84 ? 5 : g >= 4 || power >= 70 ? 4 : g >= 1 || power >= 52 ? 3 : 2;
    if (two.length && early && band < 4) band = 4;
    else if (two.length && band < 3) band = 3;
    if (ld.length && band < 4) band = 4;
    var level = "High";
    var ten = 10;
    if (band < 5) {
      var lohi = { 2: [20, 52], 3: [52, 70], 4: [70, 84] }[band];
      var at = (power - lohi[0]) / Math.max(1, lohi[1] - lohi[0]);
      level = at < 0.34 ? "Low" : at < 0.7 ? "Mid" : "High";
      if (band === 2) ten = 1 + Math.max(0, Math.min(3, Math.floor(at * 4)));
      else if (band === 3) ten = level === "Low" ? 5 : level === "Mid" ? 6 : 7;
      else ten = at < 0.5 ? 8 : 9;
    }
    return { power: power, band: band, level: level, ten: ten, counts: counts, gcCards: gcCards, fastCards: fastCards,
      landDenial: ld, combos: two.length, earlyCombo: early, avgMv: avg };
  };

  /**
   * Cycle 80: the deck's strength as short tags for the deck summary (no sentences, no percentages, no bracket):
   * "Strength 6/10", the level, then what moves it most: Game Changers, fast mana, tutors, a two-card combo,
   * land denial, a fast or slow curve. Returns {text, why}.
   */
  CS.deckPowerLine = function (dp) {
    if (!dp) return null;
    var tags = ["Strength " + dp.ten + "/10", dp.level];
    var c = dp.counts;
    var plural = function (n, one, many) {
      return n + " " + (n === 1 ? one : many);
    };
    if (c.gc) tags.push(plural(c.gc, "Game Changer", "Game Changers"));
    if (c.fastMana) tags.push(c.fastMana + " fast mana");
    if (c.tutors) tags.push(plural(c.tutors, "tutor", "tutors"));
    if (dp.combos) tags.push(dp.earlyCombo ? "fast combo" : plural(dp.combos, "two-card combo", "two-card combos"));
    if (dp.landDenial.length) tags.push("land denial");
    if (dp.avgMv >= 3.6) tags.push("slow curve");
    else if (dp.avgMv && dp.avgMv <= 2.6) tags.push("fast curve");
    var why = ["Power " + dp.power + "/100, read as playmanafold.com reads decks", "average mana value " + dp.avgMv];
    if (dp.gcCards.length) why.push("Game Changers: " + dp.gcCards.slice(0, 6).map(CS.frontName).join(", ") + (dp.gcCards.length > 6 ? " +" + (dp.gcCards.length - 6) : ""));
    return { text: tags.join(CS.DOT), why: why.join(CS.DOT) };
  };

  /**
   * Cycle 80: where the Power up pile's numbers live (commander-swipe-data, p/<slug>.json: the cards this
   * commander's stronger decks run more often than the rest, from the Aug 2025 EDHREC deck snapshot).
   */
  CS.POWER_BASE = "https://iconick42.github.io/commander-swipe-data/p/";
  CS.powerUrl = function (slug) {
    return slug ? CS.POWER_BASE + slug + ".json" : null;
  };
  /** A power file's cards, checked: [{name, score 0-1}], or null when the file is missing or malformed. */
  CS.powerRead = function (j) {
    if (!j || j.v !== 1 || !Array.isArray(j.cards)) return null;
    var out = [];
    j.cards.forEach(function (x) {
      if (Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "number" && x[1] > 0) out.push({ name: x[0], score: x[1] / 1000 });
    });
    return out.length ? out : null;
  };

  /**
   * Cycle 80: a Power up card's reason as short tags: what the card does (its roles), then what it adds to the
   * deck's strength (Game Changer, fast mana, tutor, land denial). `slim`: the card; `traits`: CS.cardTraits.
   */
  CS.powerReason = function (slim, profile, plan) {
    var t = CS.cardTraits(slim);
    // cycle 80 on 78: what the card does here, in the same words as every other pile (CS.cardFunctions), at most two
    var tags = CS.cardFunctions(slim, profile || null, plan || null).slice(0, 2).map(function (f) {
      return f.word;
    });
    var m = CS.mfCard(slim);
    // what Manafold's reading counts that the job words may not name (Swan Song: a counterspell)
    if (m.counters || /\bcounter target\b[^.]*\bspell\b/i.test(String(slim.text || ""))) tags.push("counterspell");
    if (!tags.length && m.removal) tags.push("removal");
    if (!tags.length && m.draw) tags.push("card draw");
    if (t && t.gives && t.gives.stax) tags.push("slows opponents");
    if (!tags.length && t && t.land) tags.push("land");
    var adds = [];
    if (m.gc) adds.push("Game Changer");
    if (m.fastMana) adds.push("fast mana");
    if (m.tutors && tags.indexOf("tutor") === -1) adds.push("tutor");
    if (m.landDenial) adds.push("land denial");
    return tags.concat(adds).filter(function (x, i, a) {
      return a.indexOf(x) === i;
    }).join(CS.DOT) || "played in stronger builds";
  };

  /**
   * Cycle 80: the Power up pile from a power file and the cards Scryfall found for its names. Cards already in
   * the deck (and basics) are left out; the file's order (biggest gap first) is kept. Returns {key, label, cards}.
   */
  CS.buildPowerPile = function (list, scryCards, edhrecMap, deckNames) {
    var byName = {};
    (scryCards || []).forEach(function (sc) {
      if (sc && sc.name) {
        byName[CS.nameKey(sc.name)] = sc;
      }
    });
    var cards = [];
    var seen = {};
    (list || []).forEach(function (x) {
      var k = CS.nameKey(x.name);
      if (seen[k]) return;
      var sc = byName[k];
      if (!sc || skipCard(sc.name, deckNames || {})) return;
      seen[k] = true;
      var rec = edhrecMap && edhrecMap[sc.id];
      cards.push(rec ? Object.assign({}, rec, { section: "power", power: x.score }) : {
        id: sc.id, name: sc.name, synergy: 0, inclusion: 0, numDecks: 0, potentialDecks: 0, section: "power", onEdhrec: false, power: x.score,
      });
    });
    return { key: "power", label: "Power up", cards: cards };
  };

  /**
   * Cycle 37: a plan in a few words, from the plan check's own words: "going wide + sacrificing creatures;
   * wins by attacking with the team". `route`: CS.deckRoute's result.
   */
  CS.planShort = function (route) {
    if (!route || !route.kind) return "";
    var ks = [route.kind].concat(route.also || []);
    var w = function (k) {
      return CS.planWord(k, route); // cycle 48
    };
    var runs = ks.filter(function (k) {
      return CS.PLAN_WINS.indexOf(k) === -1;
    }).map(w);
    if (route.chosen && route.chosen.length) runs = ks.filter(function (k) {
      return CS.PLAN_WINS.indexOf(k) === -1 && route.chosen.indexOf(k) !== -1;
    }).map(w);
    // under "Your plan", only the wins the player picked; a win the app reads is never worded as theirs
    var wins = (route.chosen && route.chosen.length ? route.chosenWins : readWins(ks)).map(w);
    return runs.join(" + ") + (wins.length ? (runs.length ? "; wins by " : "wins by ") + CS.listWords(wins) : "");
  };

  /**
   * Cycle 37: the game plan as a short head per line, with CS.gamePlanLines' full line kept as the reason
   * behind a tap (so nothing the app knows is lost). Returns [{key, head, why}] in the same order.
   * Cycle 89: with `check` (CS.closingCheck's result), a last line {key: "close", ...} from CS.closeItem.
   */
  CS.gamePlanItems = function (g, combos, check) {
    if (!g) return [];
    var lines = CS.gamePlanLines(g, combos);
    var short = function (n) {
      return String(n).split(",")[0];
    };
    var items = [];
    var i = 0;
    if (g.route && g.route.kind) items.push({ key: "plan", head: (g.route.answered && !(g.route.chosen && !g.route.chosen.length) ? "Your plan: " : "Plan: ") + CS.planShort(g.route), why: lines[i++] });
    var eng = ["Engine: " + g.engineCount + (g.engineCount === 1 ? " card" : " cards")];
    if (g.kinds.fuel && g.kinds.fuel.length) eng.push(g.kinds.fuel.length + " feed the commander");
    if (g.kinds.doubling.length) eng.push(g.kinds.doubling.length + (g.kinds.doubling.length === 1 ? " copier or doubler" : " copiers or doublers"));
    items.push({ key: "engine", head: eng.join(" \u00b7 "), why: lines[i++] });
    items.push({ key: "protection", head: "Protection: " + g.protection.length, why: g.protection.length ? lines[i] : null });
    i++;
    items.push({ key: "tutors", head: "Tutors: " + g.tutors.length, why: g.tutors.length ? lines[i] : null });
    i++;
    items.push({ key: "mana", head: "Mana: " + g.ramp + " \u00b7 removal " + g.removal + " \u00b7 wipes " + g.wipes, why: lines[i++] });
    var main = g.wins.filter(function (x) {
      return !x.backup;
    });
    var pool = main.length ? main : g.wins;
    var names = pool.slice(0, 3).map(function (x) {
      return short(x.name);
    });
    var wh = names.length ? "Wins with: " + CS.listWords(names) + (combos ? ", or a combo" : "") : combos ? "Wins with: a combo" : "Wins with: no clear finisher";
    items.push({ key: "wins", head: wh, why: lines[i++] });
    var close = check ? CS.closeItem(check) : null; // cycle 89: how it closes, after Wins with
    if (close) items.push(close);
    return items;
  };

  /**
   * Cycle 33 (UI review: "persist", "ETB/LTB", "bracket 1, Exhibition" were jargon): Commander Spellbook's
   * words, plain. comboWords: what a combo makes ("Infinite creature ETB" -> "infinite creatures entering").
   * comboNeedWords: a kind of card a combo needs ("Persist Creature" -> "a creature with persist (it comes back
   * when it dies)"). comboBracketWords: the table it suits.
   */
  CS.comboWords = function (produces) {
    var list = (produces || []).map(function (t) {
      return String(t)
        .replace(/\b(creature|artifact|land|permanent|token|nontoken creature|enchantment) (ETB|LTB)\b/gi, function (m, k, w) {
          var noun = k.toLowerCase() === "nontoken creature" ? "nontoken creatures" : k.toLowerCase() + "s";
          return noun + (w.toUpperCase() === "ETB" ? " entering" : " leaving");
        })
        .replace(/\bETB\b/g, "entering")
        .replace(/\bLTB\b/g, "leaving")
        .replace(/^Lock$/, "a lock (opponents can't do much)")
        .replace(/\bstorm count\b/, "storm count (spells cast this turn)");
    });
    if (!list.length) return "";
    // "Infinite death triggers, creatures entering and creatures leaving": say "Infinite" once
    list = list.map(function (t, i) {
      return i && /^infinite /i.test(t) && /^infinite /i.test(list[0]) ? t.replace(/^infinite /i, "") : t;
    });
    var shown = list.slice(0, 3).join(", ");
    if (list.length > 3) shown += ", and " + (list.length - 3) + " more";
    return shown.charAt(0).toUpperCase() + shown.slice(1);
  };
  CS.comboNeedWords = function (need) {
    var n = String(need || "");
    var back = " (it comes back when it dies)";
    if (/^persist creature$/i.test(n)) return "a creature with persist" + back;
    if (/^(undying creature|creature with undying)$/i.test(n)) return "a creature with undying" + back;
    if (/^creature with persist or undying$/i.test(n)) return "a creature with persist or undying" + back;
    if (/^haste enabler$/i.test(n)) return "a card that gives haste";
    if (/^mana dork or mana dork creator$/i.test(n)) return "a creature that taps for mana (or makes one)";
    return "a " + n.charAt(0).toLowerCase() + n.slice(1);
  };
  // Group nested versions by their common named pieces. Shared pieces are
  // not proof of a shared outcome. Keep each record's conditions and link.
  CS.comboFamilies = function (rows) {
    var groups = [], byCard = Object.create(null);
    (rows || []).slice().sort(function (a,b) {return a.cards.length-b.cards.length;}).forEach(function (row) {
      var keys = row.cards.map(CS.nameKey).sort();
      var candidates = [];
      keys.forEach(function (k) {
        (byCard[k] || []).forEach(function (g) {
          if (g.keys.every(function (part) { return keys.indexOf(part)!==-1; }) &&
              g.setup===JSON.stringify([row.needs || [],row.commanderOnly || []]) &&
              (g.keys.length===keys.length || (!g.setupNeeded && g.keys.length>=2))) candidates.push(g);
        });
      });
      var g=candidates.sort(function (a,b) {return b.keys.length-a.keys.length;})[0];
      if (!g) {
        g={keys:keys,rows:[],setup:JSON.stringify([row.needs || [],row.commanderOnly || []]),
          setupNeeded: CS.noteNeedsCard(row.note) || !!(row.needs || []).length};
        groups.push(g);
        (byCard[keys[0]] || (byCard[keys[0]]=[])).push(g);
      }
      g.rows.push(row);
    });
    return groups;
  };

  // A narrow, text-verified witness for tap / pay / untap loops. Require the
  // whole mana ability, equipment, and optional bonus. Never extrapolate
  // conditional production, variable amounts, extra costs or an outlet.
  CS.untapLoop = function (row, byName) {
    if (!row || ![2,3].includes(row.cards.length) || (row.needs || []).length ||
        (row.commanderOnly || []).length || row.bracket==="B") return null;
    var tap, gear, bonus, counters=false, produced=0;
    for (var name of row.cards) {
      var card=byName.get(CS.nameKey(name));
      if (!card || CS.nameKey(card.name)!==CS.nameKey(name)) return null;
      var type=card.frontType || card.typeLine || "";
      var lines=String(card.oracle || card.text || "").replace(/ \([^()\n]*\)/g,"").split("\n");
      var mana=lines.find(function (line) {return /^\{T\}: Add (?:\{G\}){3,}\.$/.test(line);});
      if (mana && /\bCreature\b/.test(type) &&
          lines.every(function (line) {return line===mana || /^Forestcycling \{\d+\}$/.test(line);})) {
        tap=card;
        produced=mana.match(/\{G\}/g).length;
      } else if (/\bCreature\b/.test(type) && lines.length===2 && lines[0]==="Evolve" &&
          lines[1]==="{T}: Add {G} for each +1/+1 counter on this creature.") {
        tap=card;
        counters=true;
      } else if (/\bEquipment\b/.test(type) && lines.length===2 &&
          lines[0]==='Equipped creature has "{3}, {Q}: This creature gets +2/+2 until end of turn."' && lines[1]==="Equip {0}") {
        gear=card;
      } else if (/\bEnchantment\b/.test(type) &&
          lines.includes("Whenever you tap a creature for mana, add an additional {G}.") &&
          lines.every(function (line) {return /^(?:If this card is in your opening hand, you may begin the game with it on the battlefield\.|Whenever you tap a creature for mana, add an additional \{G\}\.|\{6\}\{G\}\{G\}: Put a \+1\/\+1 counter on each creature you control\.)$/.test(line);})) {
        bonus=card;
      } else return null;
    }
    if (!tap || !gear || !!bonus!==(row.cards.length===3)) return null;
    var net=counters ? null : produced+(bonus?1:0)-3;
    var out={creature:tap.name, equipment:gear.name, bonus:bonus && bonus.name,
      produced:counters ? null : produced, cost:3, net:net, counters:counters};
    out.setup="Attach "+gear.name+" to "+tap.name+" (equip for 0). "+
      (bonus?"Control "+bonus.name+" too. ":"")+"The creature must be untapped and able to tap and untap. Use haste or control it since your turn began.";
    out.play="Tap for "+(counters?"1 green per +1/+1 counter":produced+" green")+
      (bonus?". "+bonus.name+" adds 1 green":"")+
      ". Pay 3 and untap for +2/+2 this turn. Repeat as many times as you choose.";
    var even=bonus?2:3;
    out.limit=counters ? "With "+even+" counters you break even. With "+(even+1)+" or more, you gain mana. The boost adds no counters." :
      "Only the equipped creature untaps. You still need a way to win.";
    return out;
  };

  // One named result by default. These labels describe a snapshot, not a
  // board state. Additional results may require separate steps or targets.
  CS.comboResult = function (row) {
    var result=(row.produces || [])[0];
    if (!result) return "Check the outcome on Spellbook";
    return CS.comboWords([result])
      .replace(/^Infinitely large creature until end of turn$/i,"Repeatable boost this turn")
      .replace(/^Infinite /i,"Repeatable ")
      .replace(/^Win the game$/i,"Possible win with setup")
      .replace(/^Each opponent loses the game$/i,"Possible win with setup");
  };

  // cycle 92: the Dec 14 2026 bracket names (Battlecruiser, Clash, High-Power, Unlimited)
  CS.comboBracketWords = function (n) {
    if (!n) return "No bracket assigned";
    if (n <= 2) return "fine at casual tables (bracket " + n + ")";
    if (n === 3) return "for Clash tables and up (bracket 3)";
    if (n === 4) return "High-Power tables and up (bracket 4)";
    return "Unlimited tables only (bracket " + n + ")";
  };

  /**
   * Cycle 44: how many cards in a role are more than a deck needs: a quarter over the usual count, and at least 2 over
   * (with the commander's own counts some are small: Sythis decks run about 1 board wipe, and a quarter of 1 is no card).
   */
  CS.roleOver = function (target) {
    return Math.max(target * 1.25, target + 2);
  };

  /**
   * "light", "about right" or "heavy" for a role count against its rough target. Cycle 85 (the Deck tab review: the
   * strip's meter turned amber under the usual count while the Roles words said "about right" down to 75% of it):
   * light is under the usual count, the same rule the strip and Best's gap cards (CS.gapQueue) use.
   */
  CS.roleWord = function (have, target) {
    if (have < target) return "light";
    if (have > CS.roleOver(target)) return "heavy";
    return "about right";
  };

  /**
   * Cycle 16: combos that make the same thing and need the same kind of card,
   * and differ in one named card, as one line ("Cathars' Crusade + a persist
   * creature + any one of: Ashnod's Altar, Viscera Seer, ..."). Each group:
   * {common, oneOf, needs, produces, bracketN, bracketLabel, ids}.
   */
  CS.groupCombos = function (list) {
    var groups = [];
    (list || []).forEach(function (c) {
      var key = (c.produces || []).slice().sort().join("|") + "#" + (c.needs || []).slice().sort().join("|");
      var cards = c.others || c.cards || [];
      var g = null;
      for (var i = 0; i < groups.length && !g; i++) {
        var h = groups[i];
        if (h.key !== key || h.size !== cards.length) continue;
        var shared = h.common.filter(function (n) {
          return cards.indexOf(n) !== -1;
        });
        if (shared.length >= h.size - 1 && shared.length >= 1) g = h;
      }
      if (!g) {
        groups.push({ key: key, size: cards.length, common: cards.slice(), oneOf: [], needs: c.needs || [], produces: c.produces || [], bracketN: c.bracketN, bracketLabel: c.bracketLabel, ids: [c.id], first: c });
        return;
      }
      var common = g.common.filter(function (n) {
        return cards.indexOf(n) !== -1;
      });
      g.common.concat(cards).forEach(function (n) {
        if (common.indexOf(n) === -1 && g.oneOf.indexOf(n) === -1) g.oneOf.push(n);
      });
      g.common = common;
      g.ids.push(c.id);
      if (c.bracketN > g.bracketN) {
        g.bracketN = c.bracketN;
        g.bracketLabel = c.bracketLabel;
      }
    });
    return groups;
  };

  // ---------------------------------------------------------------- cut suggestions

  // Roles a deck shouldn't drop below (taxonomy: ramp, card advantage,
  // targeted and mass disruption). A card that keeps one of these at or
  // under its typical count isn't suggested as a cut, unless the card being
  // added does the same job.
  var KEEP_ROLES = { ramp: true, draw: true, removal: true, wipes: true };
  var BASIC_COLOR = { plains: "W", island: "U", swamp: "B", mountain: "R", forest: "G", wastes: "C" };

  function basicColor(name) {
    var m = /(plains|island|swamp|mountain|forest|wastes)\s*$/i.exec(CS.frontName(name || ""));
    return m ? BASIC_COLOR[m[1].toLowerCase()] : null;
  }

  /**
   * Cycle 15: what a land does for a deck, from its text.
   * Returns {tapped: "always" | "sometimes" | null, colors: {W: true...},
   * any: bool (any color), utility: bool (does something besides mana)}.
   */
  CS.landInfo = function (slim) {
    var t = CS.synText(slim).replace(/\([^)]*\)/g, "");
    var types = String((slim && (slim.typeLine || slim.types)) || "").toLowerCase();
    var tapped = null;
    var m = /(^|\n|\. )~ enters (the battlefield )?tapped([^.\n]*)/.exec(t);
    if (m) tapped = /\bunless\b|\bif you\b/.test(m[3]) ? "sometimes" : "always";
    if (/\bif you don't, (it|~) enters tapped\b/.test(t)) tapped = "sometimes"; // shock lands
    var colors = {};
    var any = /\bmana of any (one )?color\b|\bany color in your commander\b|\bmana of any type\b/.test(t);
    var add = t.match(/\badd [^.\n]*/g) || [];
    add.forEach(function (a) {
      (a.match(/\{([wubrgc])\}/g) || []).forEach(function (x) {
        colors[x.charAt(1).toUpperCase()] = true;
      });
    });
    Object.keys(BASIC_COLOR).forEach(function (b) {
      if (new RegExp("\\b" + b + "\\b").test(types)) colors[BASIC_COLOR[b]] = true;
    });
    // fetch lands: the colors of the land types they find
    var f = /\bsearch your library for [^.]*/.exec(t);
    if (f) {
      // cycle 73 (the PC sweep: Blighted Woodland told "Colorless mana only" in Tannuk): "up to two basic land cards" too
      if (/\bbasic land cards?\b|\bland cards?\b/.test(f[0]) && !/\b(plains|island|swamp|mountain|forest)\b/.test(f[0])) any = true;
      Object.keys(BASIC_COLOR).forEach(function (b) {
        if (new RegExp("\\b" + b + "\\b").test(f[0])) colors[BASIC_COLOR[b]] = true;
      });
    }
    // anything left once mana and entering tapped are taken out is a utility
    var rest = t
      .replace(/(^|\n)\{t\}: add [^\n]*/g, "")
      .replace(/(^|\n|\. )~ enters (the battlefield )?tapped[^.\n]*\.?/g, "")
      .replace(/\bas ~ enters, you may pay \d+ life\. if you don't, it enters tapped\./g, "")
      .replace(/\{t\}, pay 1 life: add [^\n]*/g, "")
      .replace(/[^.\n]*\bsearch your library for [^\n]*/g, "")
      .replace(/\bwhen ~ enters, (you gain 1 life|scry 1|surveil 1)\./g, "") // gain lands and scry lands are plain mana
      .replace(/[\s.]+/g, "");
    // cycle 45 (tester run, Hearthhull: Mountain Valley and Rocky Tar Pit cut for entering tapped): a land that sacrifices
    // itself to put another land into play is a second land drop; its tapped entry is paid back
    var selfFetch = /\bsacrifice (this land|~)[^:\n]*: search your library for [^.\n]*\bonto the battlefield/.test(t);
    return { tapped: tapped, colors: colors, any: any, utility: rest.length > 0 || (selfFetch && tapped === "always"), selfFetch: selfFetch };
  };

  /** Colored mana symbols across the deck's nonland cards: {W: n, ...} (hybrid counts half). */
  function deckPips(slims, draftCopies) {
    var pips = {};
    (slims || []).forEach(function (s) {
      if (!s || /\bland\b/i.test(String(s.frontType || "").split("//")[0])) return;
      (String(s.manaCost || "").match(/\{[^}]+\}/g) || []).forEach(function (sym) {
        var cs = sym.replace(/[{}]/g, "").split("/").filter(function (c) {
          return /^[WUBRG]$/.test(c);
        });
        cs.forEach(function (c) {
          pips[c] = (pips[c] || 0) + (draftCopies && s.copies > 1 ? s.copies : 1) / cs.length;
        });
      });
    });
    return pips;
  }

  /**
   * Cycle 15: the deck's land count and roughly how many it wants. Fitted to
   * the 57 benchmark decks: they run 36 lands on average (most within 2-3 of
   * that), a little more with a higher curve (34 + 0.6 x the average mana
   * value of the spells); the ramp count made no difference. Counts basics
   * from the export lines (with copies) and nonbasic lands from the profile;
   * cards already cut drop out. Returns {count, target}.
   */
  function landTarget(avg, cheap) {
    return Math.max(31, Math.min(42, Math.round(31.42 + 3.13 * avg - 0.28 * cheap)));
  }
  CS.landCount = function (profile, deckCards, cuts, slims) {
    var landNames = {};
    ((profile && profile.cards) || []).forEach(function (c) {
      if (c.land) landNames[CS.nameKey(c.name)] = true;
    });
    var cutBy = {};
    Object.keys(cuts || {}).forEach(function (n) {
      cutBy[CS.nameKey(n)] = (cutBy[CS.nameKey(n)] || 0) + cuts[n];
    });
    var count = 0;
    var seen = {};
    (deckCards || []).forEach(function (c) {
      var k = CS.nameKey(c.name);
      if (!CS.isBasicLand(c.name) && !landNames[k]) return;
      count += c.qty || 1;
      if (!seen[k]) {
        seen[k] = true;
        count -= Math.min(cutBy[k] || 0, c.qty || 1);
      }
    });
    var sum = 0;
    var n = 0;
    var cheapById = {};
    (slims || []).forEach(function (s) {
      if (!s || typeof s.cmc !== "number" || landNames[CS.nameKey(s.name)] || CS.isBasicLand(s.name)) return;
      sum += s.cmc;
      n++;
      if (s.cmc <= 2) cheapById[s.id] = true;
    });
    // cycle 26 (land cuts should weigh the deck's mana value, ramp and lands): Frank Karsten's 99-card
    // regression (ChannelFireball, 2022), lands = 31.42 + 3.13 x average mana value - 0.28 x cheap ramp and
    // card draw (mana value 2 or less). It was 34.2 + 0.6 x average, which ignored ramp. Casual guides run more
    // (Playgroup: 38-42, ramp on top), so it's kept between 31 and 42.
    var cheap = ((profile && profile.cards) || []).filter(function (c) {
      return !c.land && !c.commander && cheapById[c.id] && (c.roles.ramp || c.roles.draw);
    }).length;
    var target = landTarget(n ? sum / n : 3, cheap);
    return { count: count, target: target, cheap: cheap, avg: n ? Math.round((sum / n) * 100) / 100 : null };
  };

  /**
   * Cycle 15: every card in the deck as a possible cut, with how much the
   * deck wants to keep it. One model for Cut ideas, the prompt after an Add
   * and the back-to-100 list:
   *   keep = 45% tie-in (Fit's synergy part) + 30% strength + 25% how often
   *   decks with this commander run it (EDHREC inclusion, full marks at 40%).
   * Without EDHREC numbers: 60% tie-in + 40% strength. Lands are judged on
   * what they do (enters tapped every time, colorless only, a utility that
   * ties in). Then the cut score adds a role the deck has too many of, a
   * 6+ drop that isn't part of the plan, and a card that alone holds the deck above Clash (cycle 92: a Game
   * Changer, fast mana, land denial or an extra-turn card whose cut takes the deck to bracket 3 or lower).
   * Never a candidate: the commander, protected combo pieces, cards already
   * cut, basic lands (they're handled from the export lines).
   * `syn`: CS.deckSynergy result; `slims`: the deck's slim cards;
   * opts: {protect: {nameKey: true}, cuts: {name: n}, edhrec: {nameKey: {inclusion}}, deckCards, combos
   * (two-card combos, for the deck's bracket; one counts while both its cards are in the deck), deckNow (the deck as it
   * stands, picks in and cuts out, for the deck's bracket; else the deck's own cards less its cuts)}.
   * Returns [{id, name, cut (higher = better cut), keep, tie, strength, inc,
   * reasons, roles, cmc, land, landInfo, locked (a role at or under its
   * typical count), staple}] in deck order.
   */
  CS.CUT_WEIGHTS = { tie: 0.5, str: 0.2, inc: 0.3, offPage: 0.15, noEdhTie: 0.65, noEdhStr: 0.35 };
  CS.PLAN_CUT_WEIGHT = 0.15; // cycle 34: a card only for a plan the player turned down (like offCurve)
  // cycle 19: a card in its first year has little play history yet (EDHREC pages, popularity)
  CS.NEW_CARD_DAYS = 365;
  function dayNum(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ""));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : null;
  }
  function newestRelease(slims) {
    var best = null;
    (slims || []).forEach(function (s) {
      if (s && s.released && (!best || s.released > best)) best = s.released;
    });
    return best;
  }
  function isNewCard(slim, today) {
    var a = dayNum(slim && slim.released);
    var b = dayNum(today);
    return a != null && b != null && b - a <= CS.NEW_CARD_DAYS && b >= a;
  }
  CS.isNewCard = isNewCard;
  /** Cycle 45 (EDHREC tester run: "Only 6% of this commander's EDHREC decks run it" as the only reason in 19 of 21
   * commanders): the notes that never make a card a cut on their own. */
  CS.CUT_NOTE_RE = /^(Game Changer|Land denial|Extra turn)( \u00b7 fast mana)? \u00b7 (deck has \d+|1 of \d+ cuts to bracket \d)$|^Not on this commander's EDHREC page|^Only in \d+% of this commander|^Few of this commander's decks play it|^Uncommon with this commander/; // cycle 51 wording; cycle 73: the off-page note; cycle 78: no percentage; cycle 92: bracket notes
  // cycle 70: cards that deal with opponents' graveyards (Scavenging Ooze, Soul-Guide Lantern, Rest in Peace)
  CS.GY_HATE_RE = /\bexile (up to \w+ |any number of )?(target|all|each) [^.]*?\bcards? (from|in) (a|all|each|target player's|target opponent's|each opponent's|an opponent's|a single|that player's|their) graveyards?\b|\bexile (target player's|target opponent's|each opponent's|each player's|all) graveyards?\b|\bexiles? (all cards from )?(all|their) graveyards?\b|\bwould be put into (a|an opponent's) graveyard from anywhere[^.]*\bexile (it|that card) instead\b/;
  /**
   * Cycle 70 (Scavenging Ooze is there to answer opponents' graveyards; Roil Elemental
   * a cut idea in Zimone while it steals a creature each land drop): a card's interaction job, for the cut model. Before,
   * "has a job" meant only the six text roles (ramp, draw, removal, wipes, tutors, protection), while the axis reader
   * (data/axes.json, cycles 53-56: the meter and Fit's need match) already knew Roil Elemental answers creatures. The
   * cut side now reads it too, plus graveyard hate, which neither reader had. Returns "answers", "protection",
   * "recursion", "graveyard hate" or null. `c`: card traits; `route`: CS.deckRoute's result.
   */
  CS.cardJob = function (c, route) {
    if (!c || c.land) return null;
    var rows = CS.interactionRows(CS.cardAxes(c.name), route);
    if (rows.answers) return "answers";
    if (rows.protection) return "protection";
    if (rows.recursion) return "recursion";
    if (CS.GY_HATE_RE.test(String(c.text || "").replace(/\([^)]*\)/g, ""))) return "graveyard hate";
    return null;
  };

  /**
   * Cycle 78 (Dec 10: the functions a card serves, not percentages;
   * swaps match function for function, not slot for slot): what a card does in this deck, as
   * short tags, from the readers the app already has: the six text roles (with Scryfall Tagger's tags), the axis
   * reader's answers, protection and recursion (data/axes.json), graveyard hate, the game-plan job (finisher, suits
   * up or feeds the commander), and the deck's main themes. `slim`: the card; `profile`: CS.deckProfile; `plan`: the
   * deck's plan labels (CS.deckSynergy's .plan), optional. Returns [{key, word}], most important first: plan job,
   * then interaction and roles, then one theme. Keys are what swaps match on (CS.sharedFunction).
   */
  CS.FUNCTION_WORDS = {
    win: "finisher",
    voltron: "suits up your commander",
    pump: "pumps your commander",
    fuel: "works with your commander",
    removal: "removal",
    wipes: "board wipe",
    counter: "counterspell",
    ramp: "ramp",
    draw: "card draw",
    tutors: "tutor",
    protection: "protection",
    recursion: "recursion",
    gyhate: "graveyard hate",
  };
  var FN_NOT_A_JOB_G = /^(A|An|Is|Can|Has|Equipment|Instant|Poison|Big|High|Costs|Does|Triggers)\b/;
  var FN_NOT_A_JOB_W = /^(A|An|Has|Wants|Needs|Gives creatures|Better|Cares|Counts|Deals damage with)\b/;
  CS.cardFunctions = function (slim, profile, plan) {
    var out = [];
    if (!slim) return out;
    var t = CS.cardTraits(slim);
    var seen = {};
    var add = function (key, word) {
      if (seen[key]) return;
      seen[key] = true;
      out.push({ key: key, word: word || CS.FUNCTION_WORDS[key] || key });
    };
    var route = profile && profile.route;
    var cmdName = profile && profile.commander && profile.commander.name ? CS.shortCommander(profile.commander.name) : null;
    var job = profile && !t.land ? CS.planJobFor(t, slim, profile) : null;
    if (job === "win") add("win");
    else if (job === "voltron") add(t.gives.gear ? "voltron" : "pump", (t.gives.gear ? "suits up " : "pumps ") + (cmdName || "your commander"));
    var fuelLabels = [];
    if (job === "fuel") {
      var cw = profile.commander.wants || {};
      fuelLabels = Object.keys(t.gives).filter(function (l) {
        return cw[l] && l !== "etb" && CS.SYN_LABELS[l];
      });
      add("fuel", "works with " + (cmdName || "your commander") + (fuelLabels.length ? ": " + fuelLabels.slice(0, 1).map(function (l) {
        return CS.SYN_LABELS[l].short;
      }).join(", ") : ""));
    }
    var ax = CS.cardAxes(slim.name);
    var rows = CS.interactionRows(ax, route);
    var counter = !!(ax && ax.answers >= CS.AXIS_ON && ax.reach.indexOf("stack") !== -1 && !ax.reach.some(function (r) {
      return r !== "stack" && r !== "graveyard";
    }));
    var roles = t.roles || {};
    if (roles.wipes || (rows.answers === "board" && ax && (ax.scope === "all" || ax.scope === "one-sided all"))) add("wipes");
    if (!seen.wipes && (roles.removal || rows.answers === "board")) add("removal");
    if (counter) add("counter");
    if (roles.ramp) add("ramp");
    if (roles.draw) add("draw");
    if (roles.tutors) add("tutors");
    // a counterspell is protection only when the deck keeps counters to guard its plan (CS.interactionRows)
    if (!counter && (roles.protection || (ax && ax.protection >= CS.AXIS_ON))) add("protection");
    if (rows.recursion) add("recursion");
    if (!t.land && CS.GY_HATE_RE.test(String(t.text || "").replace(/\([^)]*\)/g, ""))) add("gyhate");
    // one theme the deck is built around (its top plan labels), when no job above already says it
    var labels = (plan || []).slice(0, 4).map(function (p) {
      return p.label;
    });
    for (var i = 0; i < labels.length; i++) {
      var l = labels[i];
      var lab = CS.SYN_LABELS[l];
      if (!lab || fuelLabels.indexOf(l) !== -1) continue;
      if (l === "protect" && seen.protection) continue;
      // only a side that says what the card does ("Makes creature tokens", "Pays off going wide"), not what it is ("A creature")
      var g = t.gives[l] && !FN_NOT_A_JOB_G.test(lab.g);
      var wn = t.wants[l] && !FN_NOT_A_JOB_W.test(lab.w);
      if (!g && !wn) continue;
      var w = g && wn ? lab.b : g ? lab.g : lab.w;
      add("theme:" + l, w.charAt(0).toLowerCase() + w.slice(1));
      break;
    }
    if (t.land && !out.length) add("land", "land");
    return out;
  };

  /** Browse a function from the same evidence used by the deck reader. */
  CS.matchesBrowseRole = function (key, slim, functions) {
    if (!slim || !slim.rulesTextKnown) return false;
    if (key === "sac" || key === "tokens" || key === "anthems" || key === "combats") {
      var traits = CS.cardTraits(slim);
      // The sacrifice-outlet source supplies candidates. Require the shared
      // reading to see a use for sacrifice fodder too.
      if (key === "sac") return !!traits.wants.fodder && !traits.roles.wipes;
      var label = { tokens: "bodies", anthems: "pump", combats: "combats" }[key];
      return !!traits.gives[label] && !(traits.typeOnly && traits.typeOnly[label]);
    }
    return functions.some(function (fn) { return fn.key === key; });
  };
  /** Cycle 78: the function words as one tag line ("removal, card draw" joined by CS.DOT), at most `n` (3), or "" for none. */
  CS.functionLine = function (fns, n) {
    return (fns || []).slice(0, n || 3).map(function (f) {
      return f.word;
    }).join(CS.DOT);
  };
  /**
   * Cycle 78: the first function an added card shares with a cut candidate, in the added card's order (its plan job
   * first), as {key, word}, or null. Matched key for key (a board wipe is its own job, not removal's).
   */
  CS.sharedFunction = function (mine, theirs) {
    var keys = {};
    (theirs || []).forEach(function (f) {
      keys[f.key] = true;
    });
    return (mine || []).filter(function (f) {
      return keys[f.key] && f.key !== "land";
    })[0] || null;
  };

  // Selection replaces a draw. It can feed a land-in-hand commander without
  // being an additional card. A compulsory gift has the opposite direction.
  function landSelection(text) {
    return /\b(?:you may (?:instead )?)?choose (?:land or nonland|nonland or land)\b[^.\n]*\byour library\b(?:[^.\n]*\. )?(?:[^.\n]*)\bput (?:it|that card|the chosen card) into your hand\b/.test(text);
  }
  function freeOpponentDraw(text) {
    return /(?:^|\n)at the beginning of your upkeep, each (?:opponent|other player) draws? (?:a card|two cards|three cards)\.(?:$|\n)/.test(text);
  }

  CS.cutCandidates = function (profile, syn, slims, opts) {
    var W = CS.CUT_WEIGHTS;
    var o = opts || {};
    var protect = o.protect || {};
    var edh = o.edhrec || null;
    var cutKeys = {};
    Object.keys(o.cuts || {}).forEach(function (n) {
      cutKeys[CS.nameKey(n)] = true;
    });
    var kept = o.kept || {}; // cycle 62: cards the player kept in cut mode or put back (name keys), not offered again
    var byId = {};
    (slims || []).forEach(function (s) {
      if (s) byId[s.id] = s;
    });
    // cycle 70: the deck's answers as the meter counts them (cuts out, commanders not counted), when the page passes the target
    var cmdIds = {};
    (profile.cards || []).forEach(function (c) {
      if (c.commander) cmdIds[c.id] = true;
    });
    var axHave = o.axisTargets ? CS.interactionCounts((slims || []).filter(function (s) {
      return s && !cutKeys[CS.nameKey(s.name)];
    }), profile.route, function (s) {
      return !!cmdIds[s.id];
    }) : null;
    // cycle 45 (tester run, Kaalia: cutting the 5 "more card draw" cards still said 11): the deck without its cuts
    // cycle 61: profile.liveRoles is the deck as it stands (cuts out, picks in) already
    var roleCount = {};
    Object.keys(profile.liveRoles || profile.roleCount || {}).forEach(function (k) {
      roleCount[k] = (profile.liveRoles || profile.roleCount)[k];
    });
    (profile.cards || []).forEach(function (c) {
      if (profile.liveRoles || c.commander || !cutKeys[CS.nameKey(c.name)]) return;
      Object.keys(c.roles || {}).forEach(function (r) {
        if (r === "removal" && c.roles.wipes) return;
        if (roleCount[r]) roleCount[r] = Math.max(0, roleCount[r] - (c.copies > 1 ? c.copies : 1));
      });
    });
    var roleInfo = {};
    CS.SYN_ROLES.forEach(function (r) {
      roleInfo[r.key] = r;
    });
    var planLabels = ((syn && syn.plan) || []).map(function (p) {
      return p.label;
    });
    var cmd = profile.commander || null;
    var cmdTypes = cmd ? namedTypes(cmd.text, profile.typeCount, true) : [];
    var protectPlan = !!(cmd && (cmd.gives.protect || cmd.wants.protect || cmd.wants.gear));
    var cmdCmc = cmd && byId[cmd.id] && typeof byId[cmd.id].cmc === "number" ? byId[cmd.id].cmc : 0;
    // cycle 92: the deck's bracket as it stands (cuts out), by Wizards' Dec 14 2026 rules, and what brings it down
    var cmdKeys = {};
    var brSlims = [];
    var brSeen = {};
    profile.cards.forEach(function (c) {
      if (c.commander) cmdKeys[CS.nameKey(c.name)] = true;
      if (!byId[c.id] || brSeen[c.id] || cutKeys[CS.nameKey(c.name)]) return;
      brSeen[c.id] = true;
      brSlims.push(byId[c.id]);
    });
    var deckBr = CS.deckBracket(o.deckNow || brSlims, o.combos || null, cmdKeys); // review: picks count, as on the Bracket row
    var colorCount = cmd && byId[cmd.id] ? (byId[cmd.id].colorIdentity || []).length : 0;
    // cycle 18: the game plan (engine pieces and finishers are the deck's job; a deck built for lots of mana isn't over on ramp)
    var game = (syn && syn.game) || null;
    // cycle 19 (Graduation Day in Elsha): EDHREC's numbers say how popular a card is, not how well it fits.
    // A card new to Magic has no EDHREC history yet, and a card that ties in at or above the deck's
    // average isn't marked down for being missing from the commander's page.
    var avgTie = syn && typeof syn.score === "number" ? syn.score : 50;
    var today = o.today || newestRelease(slims);
    var gameIds = (game && game.ids) || {};
    // cycle 44 (tester run: Burgeoning, Oracle of Mul Daya and the land ramp called surplus in Lord Windgrace): in a
    // lands deck, cards that put lands into play or give land drops are the plan, not spare ramp
    var landsPlan = !!(profile.route && [profile.route.kind].concat(profile.route.also || []).indexOf("lands") !== -1);
    // cycle 44 (tester run: Snuff Out, cantrips and Tainted Pact offered as cuts in a cEDH list): in a fast combo deck,
    // cheap and free interaction and card flow is the deck's shape, not spare
    var fastCombo = !!(profile.route && [profile.route.kind].concat(profile.route.also || []).indexOf("combo") !== -1 && profile.route.power && profile.route.power.total >= 14);
    function tiesToCommander(c) {
      if (!cmd) return false;
      return Object.keys(c.gives).some(function (l) {
        return cmd.wants[l];
      }) || Object.keys(c.wants).some(function (l) {
        return cmd.gives[l];
      });
    }
    // cycle 84: the commander's table (CS.tableRead), when the page has it: the share of this commander's decks that
    // run each card, down to 0.2%
    var tab = o.table && o.table.share ? o.table : null;
    var rewardsDraw = (profile.cards || []).some(function (card) {
      return !cutKeys[CS.nameKey(card.name)] && card.wants && card.wants.oppdraw;
    });
    var out = [];
    var listed = {};
    profile.cards.forEach(function (c) {
      if (c.commander) return;
      var key = CS.nameKey(c.name);
      if (protect[key] || cutKeys[key] || listed[key] || kept[key]) return;
      listed[key] = true;
      var slim = byId[c.id] || { id: c.id, name: c.name };
      var fit = syn && syn.fits && typeof syn.fits[c.id] === "number" ? syn.fits[c.id] : null;
      if (fit == null) fit = CS.fitScore(slim, profile, c.id).score; // lands aren't in the deck score
      var str = CS.strength(slim, c).score;
      var inc = edh ? (edh[key] && typeof edh[key].inclusion === "number" ? edh[key].inclusion : 0) : null;
      // cycle 84: the share of this commander's decks that run the card. A card first printed around or after the
      // table's snapshot has no settled share there (null, not zero); EDHREC's page is newer than the table, so where
      // the page shows more decks running a card, the page's number stands
      var share = null;
      if (tab) {
        var sv = tab.share[CS.tableKey(c.name)];
        // (the PC sweep: Masked Meower and Spectacular Spider-Man, first printed after the snapshot, came as reprints
        // with no first date and read as "almost no decks"): a card the table doesn't list counts as zero only when
        // the printing in hand is older than the table; otherwise it may be a new card, and its share isn't known
        var older = !!(slim.released ? slim.released < CS.CUT_SHARE_FROM : slim.printed && slim.printed < CS.CUT_SHARE_FROM);
        share = slim.released && !older ? null : typeof sv === "number" ? sv : older ? 0 : null;
        if (inc && (share == null || inc > share)) share = inc;
      }
      var roles = Object.keys(c.roles);
      var job = roles.length ? null : CS.cardJob(c, profile.route); // cycle 70: only where no role speaks for the card
      // cycle 70 (the PC's labeled cut test: a job alone hid off-plan recursion and answers cards planted from other
      // decks, Creeping Renaissance, Knowledge Pool, Protection Magic): the job keeps a card when the card is also part
      // of what the deck does (it serves one of the deck's plans); an off-plan job card is a flex slot like any other
      var routeKs = profile.route && profile.route.kind ? [profile.route.kind].concat(profile.route.also || []) : [];
      var routeTop = profile.route ? profile.route.topTypes || profile.route.topType || null : null;
      var onRoute = !c.land && routeKs.some(function (k) {
        return servesPlan(k, c, slim, routeTop);
      });
      // Graveyard hate is kept either way: it is there for opponents' decks, not this one's plan (Scavenging Ooze).
      // Measured on the PC, Dec 9 (73 labeled decks): a job that always keeps cost 14 off-plan and 6 weak-role plants
      // in the top 10; this form loses none and keeps all 11 ledger rows.
      var jobKeeps = !!job && (onRoute || job === "graveyard hate");
      if (!c.land && cmd && cmd.wants.landhand && landSelection(c.text || "")) {
        job = job || "land selection";
        jobKeeps = true;
      }
      var cmc = typeof slim.cmc === "number" ? slim.cmc : null;
      var payload = CS.isCheatPayload(c, profile);
      // cycle 44 (tester run: Viscera Seer and the Altars offered as cuts in Muldrotha): for a commander that plays
      // from the graveyard, a permanent that sacrifices itself or has a sacrifice cost fills it (cut model only:
      // as a card trait it moved 34 plan reads and the Fit stand-in)
      var feeds = cmd && (Object.keys(c.gives).some(function (l) {
        return cmd.wants[l];
      }) || (cmd.wants.graveyard && !c.land && /(^|\n|, )sacrifice ~[,:]|(^|\n)(\{[^}\n]*\}[^:\n]*, )?sacrifice (a|an|another) [^:\n]*:/.test(String(c.text || "").replace(/\([^)]*\)/g, ""))));
      var kinNamed = cmdTypes.length ? namedTypes(c.text, profile.typeCount, true) : [];
      var kin = cmdTypes.some(function (t) {
        // a Dragon in a Dragon commander's deck is the plan; cycle 42: so is a card that finds or pays off that type (Ratcatcher)
        return (c.subtypes[t] && c.granted !== t) || kinNamed.indexOf(t) !== -1 || (c.tokenTypes || {})[t] || CH_MEMBER.test(String(c.text || "").replace(/\([^)]*\)/g, "")); // cycle 43; cycle 91: CH_MEMBER
      });
      var planHit = CS.planMatch(c, slim, profile); // cycle 34: the plan the player picked
      var offPlan = !!(planHit && planHit.match === -1);
      var inPlan = !offPlan && (kin || (planHit && planHit.match === 1) || planLabels.some(function (l) {
        return c.gives[l] || c.wants[l];
      }));
      var reasons = [];
      // ---- how much the deck wants to keep it, 0-1
      var tie = fit / 100;
      // cycle 69 (The Wise Mothman: Squirming Emergence and The Ozolith dealt as "weak fit here"): the link runs
      // both ways. A card that pays off what the commander makes (graveyard cards, +1/+1 counters) is its engine too;
      // before, only a card that fed the commander counted, so a payoff read as a plain card
      var uses = !!(cmd && !c.land && Object.keys(c.wants).some(function (l) {
        return cmd.gives[l] && !(cmd.typeOnly && cmd.typeOnly[l]) && !CS.BROAD_LABELS[l] && !/^kw/.test(l);
      }));
      if (feeds || kin || payload || uses) tie = Math.min(1, tie + 0.15); // part of the commander's own engine
      // cycle 70: a link to the commander through something specific (not just a shared card type)
      var TYPE_LINK = { spells: true, bigspell: true, xspells: true };
      var ownLink = !!(cmd && !c.land && Object.keys(c.gives).concat(Object.keys(c.wants)).some(function (l) {
        if (CS.BROAD_LABELS[l] || TYPE_LINK[l] || /^nc\d/.test(l)) return false;
        // (a keyword counts when the commander asks for it, not when it only has it: Aveline wants deathtouch creatures)
        return (c.gives[l] && cmd.wants[l] && !(c.typeOnly && c.typeOnly[l])) || (c.wants[l] && cmd.gives[l] && !/^kw/.test(l) && !(cmd.typeOnly && cmd.typeOnly[l]));
      }));
      if (planHit && planHit.match === 1) tie = Math.min(1, tie + 0.15); // cycle 34: serves a plan the player added
      // a role card does its job whatever the theme (taxonomy "staple damping"),
      // so a low tie-in counts for less
      if (roles.length || jobKeeps) tie = Math.max(tie, 0.5); // cycle 70: an interaction job on plan counts the same
      var planJob = gameIds[c.id] || null; // cycle 18: "engine" (ties in, so it's this deck's engine) or "win"; cycle 19: "voltron", "fuel"
      if (planJob === "win" || planJob === "voltron") tie = Math.max(tie, 0.4); // a finisher has a job, even when it ties in to little
      var isNew = !c.land && isNewCard(slim, today) && !(inc != null && inc >= 0.05) && CS.popularity(slim) < 0.4; // cycle 62 (Demonic Tutor)
      var fuel = !c.land && CS.planJobFor(c, slim, profile) === "fuel"; // makes the commander's own ability go
      var li = null;
      var keepBase;
      // a spell that can be played as a land (Hagra Mauling // Hagra Broodpit): a flexible land
      var mdfc = c.land && /\/\//.test(slim.name || "") && !/\bland\b/i.test(String(slim.frontType || "").split("\u2014")[0]);
      // cycle 42 (Boggart Trawler // Boggart Bog): a creature or other spell whose back face is a land is also a land drop
      var landBack = !c.land && /\/\/[^\/]*\bland\b/i.test(String(slim.typeLine || ""));
      if (c.land && !mdfc) {
        li = CS.landInfo(slim);
        var widely = CS.popularity(slim) >= 0.4; // Ancient Tomb, Gaea's Cradle
        var q = 0.6;
        var produced = Object.keys(li.colors).filter(function (x) {
          return x !== "C";
        }).length;
        if (li.tapped === "always") q -= li.utility ? 0.15 : 0.3;
        else if (li.tapped === "sometimes") q -= 0.05;
        if (!li.any && !produced && colorCount >= 2 && !li.utility && !widely) q -= 0.25;
        if (li.any || produced >= 2) q += 0.1;
        if (li.utility && fit >= 40) q += 0.15;
        if (feeds && fit >= 40 && li.tapped === "always") q += 0.3; // cycle 43 (Undercity Sewers for Mirko)
        keepBase = { q: Math.max(0, Math.min(1, q)) };
        // cycle 44 (tester run: Field of the Dead, bounce lands in a landfall deck): a utility land that ties in well
        // earns its tapped entry
        if (li.utility && li.tapped === "always" && fit >= 60) q = Math.min(1, q + 0.15);
        keepBase = { q: Math.max(0, Math.min(1, q)) };
        if (li.tapped === "always" && !(feeds && fit >= 40) && !(li.utility && fit >= 60) && !li.selfFetch /* cycle 45 */) reasons.push(li.utility ? "Always enters tapped" + CS.DOT + "has another use" : "Always enters tapped");
        if (!li.any && !produced && colorCount >= 2 && !li.utility && !widely) reasons.push("Colorless mana only" + CS.DOT + colorCount + "-color deck");
      } else if (mdfc) {
        keepBase = { q: 0.7 };
      }
      var keep;
      // EDHREC lists few lands, so its numbers can vouch for a land but not count against one
      if (c.land) {
        keep = 0.65 * keepBase.q + 0.35 * (str / 100);
        if (inc) keep = Math.max(keep, 0.5 * keepBase.q + 0.25 * (str / 100) + 0.25 * Math.min(1, inc / 0.4));
      }
      else if (inc != null && isNew)
        keep = W.tie * tie + W.str * (Math.max(str, 30) / 100) + W.inc * tie; // a new card: its own fit stands in for EDHREC, and its low popularity isn't held against it
      else if (inc != null)
        keep = W.tie * tie + W.str * (str / 100) + W.inc * (inc > 0 ? Math.min(1, inc / 0.4) : (fit >= avgTie && fit >= 40) || (fastCombo && cmc != null && cmc <= 3 && (str >= 60 || roles.indexOf("tutors") !== -1)) ? tie : W.offPage); // cycle 45: fast combo
      else keep = W.noEdhTie * tie + W.noEdhStr * ((isNew ? Math.max(str, 30) : str) / 100);
      if (landBack) keep = Math.max(keep, 0.65 * 0.7 + 0.35 * (str / 100)); // cycle 42: kept like a spell-or-land card
      // ---- concrete reasons it could go
      var surplus = 0;
      var surplusRole = null;
      roles.forEach(function (r) {
        if (!KEEP_ROLES[r] && !(r === "protection" && !protectPlan)) return;
        if (planJob === "win" || planJob === "voltron" || payload) return; // cycle 42: a finisher's job is the plan, not the role
        if (cmd && r === "draw" && (cmd.wants.drawing || cmd.wants.oppdraw)) return; // Sheoldred, Nekusar
        if (cmd && r === "removal" && cmd.wants.oppsac) return; // Tergrid
        // cycle 45 (EDHREC tester run): not spare either
        if (c.land && r === "draw") return; // a land that draws once (Cephalid Coliseum)
        if (r === "removal" && roles.indexOf("wipes") !== -1) return; // a wipe counts as a wipe
        if (fit >= 70) return; // a card that ties in this well is the plan (Jodah's legends, Kefka's punishers)
        if (kin && /\bcreature\b/.test(String(slim.typeLine || ""))) return; // a body of the commander's type (Wojek Investigator for Giada)
        if (r === "ramp" && /\bspells? (you cast )?of the chosen type cost \{\d+\} less\b|\bcreature spells you cast of the chosen type\b/.test(String(c.text || ""))) return; // Urza's Incubator, Herald's Horn
        if (/\bcommander creatures you own have\b/.test(String(c.text || ""))) return; // Folk Hero extends the commander
        if (r === "draw" && planJob === "engine" && (planLabels.indexOf("oppdraw") !== -1 || planLabels.indexOf("drawing") !== -1)) return; // Kefka's punishers
        var t = CS.roleTarget(profile, r); // cycle 44: the commander's own decks' count when EDHREC is in
        if (r === "ramp" && cmdCmc >= 6 && !profile.roleTargets) t += cmdCmc - 4; // Gishath, Sauron (their decks' count already has it)
        if (r === "ramp" && game && game.bigMana) return; // cycle 18: Kozilek, Kinnan, a lands deck: mana is the plan
        if (r === "ramp" && landsPlan && (c.gives.landfall || c.gives.landhand)) return; // cycle 44: land ramp in a lands deck
        if (fastCombo && cmc != null && (cmc <= 3 || /\b(cast|play) ~ without paying (its|their) mana cost\b|\brather than pay (this spell's|~'s|its) mana cost\b/.test(String(c.text || "")))) return; // cycle 44
        if (r === "ramp" && fuel) return; // cycle 19: Exploration and Farseek in Zimone feed landfall, not spare ramp
        // an engine that ties in (Lotus Cobra in a landfall deck) is the plan; cycle 23: any role, when it ties in
        // well and works with the commander (Grave Pact in Wilhelt); a weak or off-plan engine can still be spare (cut test)
        if (planJob === "engine" && (r === "ramp" || (tiesToCommander(c) && fit >= Math.min(avgTie, 60) - 10))) return; // cycle 45: - 10
        // cycle 70 (the sweep: Rishkar called spare ramp in The Wise Mothman, Oblivion Ring and Banishing Light spare removal
        // in Sythis, Brainsurge spare draw in Yennett): a card in the commander's own engine (it feeds the commander or uses
        // what it makes) that fits near the deck's average is the plan, whatever role it also fills. The link has to be a
        // specific one: sharing only a card type (any sorcery in a spells deck, any enchantment in an enchantress deck)
        // would leave the deck's best role cards as the only ones called spare (Archmage Emeritus over Divination in Veyran)
        if (ownLink && !offPlan && fit >= Math.min(avgTie, 60) - 10) return;
        var x = Math.min(1, Math.max(0, ((roleCount[r] || 0) - CS.roleOver(t)) / Math.max(t, 4))); // a quarter over (cycle 44: and 2 cards)
        if (x > surplus) {
          surplus = x;
          surplusRole = r;
        }
      });
      // cycle 18 (Reprieve: draw and protection): protection keeps the engine alive, so a protection card
      // (or a tutor) is never "more X than the deck needs", whatever else it does
      // cycle 70: answers can be spare like a role can (the meter's count against its target); protection, recursion
      // and graveyard hate are never "more than the deck needs" on their own
      var spareAnswers = 0;
      // cycle 73 (the PC's page-like build: Roil Elemental, the landfall answer in Zimone, came back as "Surplus answers"):
      // only no-role cards reach this line, so the one on-plan answer was called the spare one. A card that serves the
      // deck's plan keeps its job (jobKeeps above); the spare answer is one off the plan
      if (job === "answers" && !onRoute && axHave && o.axisTargets && typeof o.axisTargets.answers === "number" && fit < 70 && !planJob && !payload) {
        var at = o.axisTargets.answers;
        spareAnswers = Math.min(1, Math.max(0, (axHave.answers - CS.roleOver(at)) / Math.max(at, 4)));
        if (spareAnswers > surplus) surplus = spareAnswers;
        else spareAnswers = 0;
      }
      if (roles.indexOf("protection") !== -1 || roles.indexOf("tutors") !== -1) {
        surplus = 0;
        surplusRole = null;
      }
      var offCurve = !c.land && cmc != null && cmc >= 6 && fit < 60 && !payload && !inPlan && !planJob ? 1 : 0;
      // cycle 92: what the card means for the deck's bracket (CS.deckBracket): its cut alone takes the deck from 4 or 5
      // to Clash or lower (bPush), or it is one of the cuts that bring the deck down a bracket
      var bf = CS.bracketFlags(slim);
      var bKind = bf.gc ? "Game Changer" + (bf.fast ? CS.DOT + "fast mana" : "") : bf.mld ? "Land denial" : bf.extra ? "Extra turn" : null;
      var bDrop = bKind && deckBr.drop[key] != null && deckBr.n >= 4 && deckBr.drop[key] <= 3 ? deckBr.drop[key] : null;
      var bPush = bDrop != null && planJob !== "engine" && planJob !== "win";
      var locked = roles.some(function (r) {
        return ((KEEP_ROLES[r] || r === "protection" || r === "tutors") && (roleCount[r] || 0) <= CS.roleTarget(profile, r)) || (fastCombo && r === "tutors"); // cycle 45
      });
      var staple = roles.length > 0 && str >= 70;
      // cycle 44 (tester run: 23 Game Changers in a cEDH list): only when one cut brings the deck to bracket 3 (cycle 92:
      // Clash or lower, by the Dec 14 2026 rules)
      var cut = 1 - keep + 0.25 * surplus * (1 - keep) + 0.15 * offCurve + (offPlan ? CS.PLAN_CUT_WEIGHT : 0) + (bPush ? 0.1 : 0); // cycle 45: not an engine piece
      if (offPlan) reasons.push("Mostly " + CS.planWord(planHit.kind, profile.route) + CS.DOT + "not your plan");
      // cycle 43 (agent "sweep": Exsanguinate, Overrun, Approach of the Second Sun offered as cuts): a finisher ties in
      // to little by nature, so that isn't a reason to cut it
      if (!c.land && fit < 40 && !roles.length && !payload && planJob === "win") {
        // no reason
      } else if (!c.land && fit < 40 && !roles.length && !payload && planJob === "voltron")
        reasons.push("Suits up your commander only" + CS.DOT + "weak fit here"); // cycle 60: plain tags, no bare scores
      else if (!c.land && fit < 40 && !roles.length && !jobKeeps && !payload && !landBack && !kin && !(fastCombo && cmc != null && cmc <= 3)) // cycle 43: not the commander's own type; cycle 44: nor a cheap card in fast combo
        reasons.push(
          // cycle 16 (explanations need context): plain words, the number second
          (tiesToCommander(c) ? "Works with your commander only" + CS.DOT + "weak fit here" : "Ties in to little here"), // cycle 60: no bare score
        );
      var note = null; // informational: shown, but not a reason on its own
      if (inc != null && inc < 0.1 && fit < 60 && (fit < avgTie || fit < 40) && !isNew && !c.land && !(planJob === "engine" && fit >= 45) && !(fastCombo && cmc != null && cmc <= 3)) { // cycle 45
        // cycle 78 (Dec 10: no percentages; "popular with this commander", then deviations as needed)
        if (inc > 0) reasons.push("Uncommon with this commander");
        // cycle 73 (Zimone: Wonder, in 7.5% of Zimone decks, called rare): EDHREC's page lists are capped (the
        // Creatures list holds 50 cards and stopped at 11% for Zimone), so off the page isn't rare. Say what was checked
        else note = "Not on this commander's EDHREC page";
      }
      // cycle 19: not for a finisher or a piece that suits up the commander (its job is the plan, not the role)
      // (nor for an engine piece that ties in at or above the deck's average: Electro for Elsha)
      var landDrops = landsPlan && roles.indexOf("ramp") !== -1 &&
        /\bplay (an|up to (two|three)|two|three|any number of) additional lands?\b|\bplay lands from (your graveyard|the top of your library)\b|\bplay lands from among\b/.test(String(c.text || "")); // cycle 44
      if (!c.land && roles.length && !payload && !landDrops && planJob !== "win" && planJob !== "voltron" && !(planJob === "engine" && fit >= Math.min(avgTie, 60) - 10) && !kin) { // cycle 45: - 10
        if (isNew && CS.strength(slim, c).quality < 45) reasons.push("Better options for its job" + CS.DOT + "new, so little play data");
        // cycle 70 (the sweep: Vow of Duty at fit 64 in a deck averaging 58): strength is mostly how widely a card is played,
        // and that isn't held against a card at or above the deck's average fit (cycle 19's rule, now for role cards too)
        else if (!isNew && str < 30 && fit < avgTie) reasons.push("Weak for its job" + CS.DOT + "weaker card"); // cycle 60: no bare score
      }
      if (spareAnswers > 0) reasons.push("Surplus answers" + CS.DOT + axHave.answers + " vs ~" + o.axisTargets.answers);
      if (surplusRole && surplus > 0)
        reasons.push(
          "Surplus " + roleInfo[surplusRole].label.toLowerCase() + CS.DOT + roleCount[surplusRole] + " vs ~" + CS.roleTarget(profile, surplusRole) +
            (profile.roleTargets ? " for this commander" : " typical"),
        );
      if (!c.land && !rewardsDraw && !planJob && !inPlan && !roles.length &&
          routeKs.indexOf("group-hug") < 0 && routeKs.indexOf("wheels") < 0 && freeOpponentDraw(c.text || ""))
        reasons.push("Gives opponents free cards on your upkeep");
      if (offCurve) reasons.push("Costs " + cmc + CS.DOT + "off-plan");
      // cycle 92: a reason when its cut alone takes the deck to Clash or lower; otherwise a note (CS.CUT_NOTE_RE), never
      // a cut's reason on its own. An engine piece or finisher that alone holds the deck there gets no tag (cycle 45,
      // Edgar: Bolas's Citadel)
      var bDown = deckBr.down;
      if (bPush) reasons.push(bKind + CS.DOT + "bracket " + bDrop + " without it");
      else if (bKind && deckBr.n >= 4 && bDown && bDown.count > 1 && bDown.keys[key])
        reasons.push(bKind + CS.DOT + "1 of " + bDown.count + " cuts to bracket " + bDown.n);
      else if (bf.gc && bDrop == null) reasons.push(bKind + CS.DOT + "deck has " + deckBr.gc.length);
      if (note) reasons.push(note);
      var fnList = CS.cardFunctions(slim || c, profile, syn && syn.plan);
      out.push({
        id: c.id,
        name: c.name,
        cut: Math.round(cut * 1000) / 1000,
        keep: Math.round(keep * 1000) / 1000,
        tie: fit,
        strength: str,
        inc: inc,
        fit: fit,
        reasons: reasons,
        roles: roles,
        cmc: cmc,
        land: !!c.land,
        landInfo: li,
        offPlan: offPlan, // cycle 34: serves only a plan the player turned down
        locked: locked,
        surplus: surplus, // cycle 62: how far over its target its role is (0-1)
        surplusRole: surplusRole,
        job: jobKeeps ? job : null, // cycle 70: answers, protection, recursion or graveyard hate, for a card with no role that serves the deck's plan
        staple: staple,
        engine: !!(feeds || kin || payload || uses), // feeds the commander, uses what it makes (cycle 69), is its creature type, or a payload
        pop: Math.round(CS.popularity(slim) * 100) / 100, // cycle 73: how widely the card is played, 0-1 (0.25 is about rank 2,400)
        share: share, // cycle 84: share of this commander's decks that run it (0 under 0.2%; null without a table or for a card newer than it)
        fnList: fnList, // cycle 78: what the card does here (CS.cardFunctions), for job-for-job swaps
        fns: CS.functionLine(fnList, 2),
        avgTie: avgTie, // cycle 69: the deck's average fit, for CS.cutOfferable in the swaps
        planJob: planJob,
        fast: !!(fastCombo && !c.land && cmc != null && cmc <= 3), // cycle 45: a cheap card in the fast-combo shape
        subtypes: c.subtypes,
        gives: c.gives,
        wants: c.wants,
      });
    });
    CS.cutOrderFill(out, !!tab);
    return out;
  };

  /**
   * Cycle 84 (labs 68-71, the scoring work): which card goes first. Today's cut score finds a card planted from
   * another deck 43% of the time in the first cuts; with the share of the commander's own decks that run the card it
   * is 57%, and an owner's staple almost never leads (test split, 699 deck-seeds). The share counts on a log scale:
   * 0 at 0.1% of decks or less, 1 at every deck. Higher goes first.
   */
  CS.CUT_ORDER = { cut: 0.15, share: 0.4 };
  // A card's share is settled when it was first printed before this day, about three months ahead of the table's
  // snapshot (the PC sweep: Mog, Moogle Warrior, printed two months before it, read as "almost no decks")
  CS.CUT_SHARE_FROM = "2025-05-01";
  /**
   * A card the deck clearly wants (cycle 44, cut mode: tie-in 75+ or keep 0.7+, an engine piece, a finisher, a Voltron
   * piece, fuel, a cheap card in fast combo): it isn't one of "the weakest others"; it comes only to get back to 100.
   */
  CS.cutWanted = function (x) {
    // cycle 84: nor a card kept for its interaction job (cycle 70: Roil Elemental, Scavenging Ooze), which the cut
    // list already holds back
    return x.tie >= 75 || x.keep >= 0.7 || x.planJob === "engine" || x.planJob === "win" || x.planJob === "voltron" || x.planJob === "fuel" || !!x.fast || !!x.job;
  };
  CS.shareTerm = function (share) {
    return Math.max(0, 1 + Math.log10(Math.max(share || 0, 0.001)) / 3); // (Math.log10: exactly 0 at 0.1%, as the lab scored it)
  };
  CS.cutOrder = function (cut, share) {
    return CS.CUT_ORDER.cut * cut - CS.CUT_ORDER.share * CS.shareTerm(share);
  };
  /**
   * Sets `order` on CS.cutCandidates entries. Without a table it is the cut score, so today's order stands. A card
   * newer than the table has no share: it takes the middle share of the deck's other spells, so only its cut score
   * places it (the lab's test had no such cards; ranking them as "nobody plays it" would cut every new card first).
   */
  CS.cutOrderFill = function (cands, hasTable) {
    var terms = [];
    if (hasTable)
      (cands || []).forEach(function (x) {
        if (!x.land && typeof x.share === "number") terms.push(CS.shareTerm(x.share));
      });
    terms.sort(function (a, b) {
      return a - b;
    });
    var mid = terms.length ? terms[Math.floor(terms.length / 2)] : 0;
    (cands || []).forEach(function (x) {
      x.order = !hasTable ? x.cut : CS.CUT_ORDER.cut * x.cut - CS.CUT_ORDER.share * (typeof x.share === "number" ? CS.shareTerm(x.share) : mid);
    });
    return cands;
  };
  /**
   * Cycle 84: how a card stands with its commander's decks, as a short label, or null where there is nothing to
   * say. Dec 10: no percentages; "popular with this commander" and the deviations from it. Under 1% of the
   * commander's decks is "rare", under 10% "uncommon", 25% and up "popular" (left out with `lowOnly`): the words
   * the cut note and "why it might stay" use (cycle 78). It is
   * a label, not a reason: it follows the reason, never leads.
   */
  CS.shareTag = function (share, lowOnly) {
    if (typeof share !== "number") return null;
    if (share < 0.01) return "rare with this commander";
    if (share < 0.1) return "uncommon with this commander";
    return share >= 0.25 && !lowOnly ? "popular with this commander" : null;
  };
  /** Cycle 84: the cut note that says the same thing as the label (its words through the cycles), so a line doesn't say it twice. */
  CS.SHARE_NOTE_RE = /^(Rare|Uncommon) with this commander|^Few of this commander's decks play it|^Only in \d+% of this commander/;
  CS.shareReason = function (share, lowOnly) {
    var t = CS.shareTag(share, lowOnly);
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : null;
  };

  /**
   * Cut ideas for the deck as a whole, best idea first (cycle 15: from
   * CS.cutCandidates). Left out: lands while the deck has no more than it
   * wants, role keepers (ramp, draw, removal, wipes at or under the typical
   * count), strong role cards (strength 70+), tie-in 75+, and cards the deck
   * clearly wants (keep 0.7+).
   * A card needs a concrete reason, or a cut score of 0.55 or more.
   * Returns [{id, name, score (0-100), fit, reasons, roles, cmc, ...}].
   */
  /** Labels too broad to tie a card to its commander on their own (cycle 69). */
  CS.BROAD_LABELS = { etb: true, copyab: true, untapc: true, tap: true, targets: true, keywords: true, evasion: true, crspell: true, noncreature: true, legend: true, colorless: true, artifacts: true, enchantments: true, instant: true };

  /**
   * Cycle 69 (The Wise Mothman: The Ozolith, Devoted Druid, Incubation Druid, Scavenging Ooze and Squirming
   * Emergence offered as "weak fit here"): may a card with no concrete reason to go be offered as a cut? The cut list
   * (CS.cutSuggestions) has had this gate since cycles 18-44; the swaps (the Swap out row and the back-to-100 list)
   * read the raw pool and skipped it, so a role card, an engine piece or a card at the deck's average fit could be
   * offered there with a made-up reason. Both use this now. `x`: a CS.cutCandidates entry; `syn`: CS.deckSynergy.
   */
  CS.cutOfferable = function (x, syn, fastCombo) {
    if (!x || x.land) return true; // lands have their own rules
    if (x.job) return false; // cycle 70: an interaction job (answers, protection, recursion, graveyard hate) is a job too
    if ((x.roles || []).length || x.engine) return false; // a role card goes for a concrete reason (surplus, weak for its job)
    if (x.planJob === "engine" || x.planJob === "win") return false; // cycle 69: the deck's engine (doublers: tester M7) and finishers
    if (x.planJob === "voltron" && x.tie >= 50) return false; // cycle 18: a finisher that ties in (Assault Formation for walls)
    var avg = syn && typeof syn.score === "number" ? syn.score : x.avgTie;
    if (typeof avg === "number" && x.tie >= avg) return false; // cycle 19 (Graduation Day): at or above the deck's average fit
    if (x.fast || (fastCombo && x.cmc != null && x.cmc <= 3)) return false; // cycle 44: a cheap card in fast combo
    return x.cut >= 0.55;
  };

  CS.cutSuggestions = function (profile, syn, slims, opts) {
    var o = opts || {};
    var cands = CS.cutCandidates(profile, syn, slims, o);
    var fastCombo = !!(profile && profile.route && [profile.route.kind].concat(profile.route.also || []).indexOf("combo") !== -1 && profile.route.power && profile.route.power.total >= 14); // cycle 44
    var lands = o.deckCards ? CS.landCount(profile, o.deckCards, o.cuts, slims) : null;
    var spareLands = lands ? lands.count - lands.target : 0;
    var out = cands.filter(function (x) {
      if (x.land && spareLands < 1) return false;
      // strong tie-ins stay (as before cycle 15); cycle 34: even when they serve only a plan the player turned down
      // (dropping that guard for them pushed more of a deck's own hand-labeled plan cards into the cut test's top 10)
      if (x.locked || x.staple || x.keep >= 0.7 || x.tie >= 75) return false;
      var concrete = x.reasons.some(function (r) {
        return !CS.CUT_NOTE_RE.test(r);
      });
      if (concrete) return true;
      // no concrete reason: only a plain card (no role, not the commander's engine) that ties in less than the
      // deck's average (cycle 69: the gate is CS.cutOfferable, shared with the swaps)
      if (x.land) return false;
      return CS.cutOfferable(x, syn, fastCombo);
    });
    out.forEach(function (x) {
      x.score = Math.round(Math.min(1, x.cut) * 100);
      // cycle 19: a note (few decks run it, a Game Changer under 4) is never the reason on its own
      var hasConcrete = x.reasons.some(function (r) {
        return !CS.CUT_NOTE_RE.test(r);
      });
      // cycle 26 (Mirri's Guile and Roil Elemental called weak in Zimone): for a card with no role, strength
      // is only how widely it's played, so say that instead of calling it weak
      if (!hasConcrete)
        x.reasons.unshift(
          x.roles.length || x.land
            ? "Weaker fit and weaker card: lower than most of the deck" // cycle 60: no bare scores
            // cycle 73 (Zimone: Wonder; the sweep found Eternal Witness, rank 122, with the same words): the second
            // half was said of every card that reached this line, played widely or not. Now only when it is true
            : "Ties in less than most of the deck" + (x.pop < 0.25 && !(x.inc >= 0.1) ? ", and few decks play it" : ""),
        );
    });
    out.sort(function (a, b) {
      return b.order - a.order || b.cut - a.cut || a.fit - b.fit || (a.name < b.name ? -1 : 1); // cycle 84: order (the cut score without a table)
    });
    return out;
  };

  /**
   * Cycle 14: enough cut ideas to bring the deck back to 100. When
   * CS.cutSuggestions has fewer than `need`, adds the cards with the lowest
   * Fit left (non-role cards first, then role cards). Never the commander,
   * a land, a protected combo piece or a card already cut.
   * `ideas`: CS.cutSuggestions result; `opts` as for CS.cutSuggestions.
   * Returns ideas plus fillers [{id, name, score: 0, fit, reasons, roles, cmc, filler: true}].
   */
  CS.fillCuts = function (ideas, profile, syn, slims, opts, need) {
    var out = (ideas || []).slice();
    if (!need || out.length >= need) return out;
    var o = opts || {};
    var protect = o.protect || {};
    var skip = {};
    out.forEach(function (x) {
      skip[CS.nameKey(x.name)] = true;
    });
    Object.keys(o.cuts || {}).forEach(function (n) {
      skip[CS.nameKey(n)] = true;
    });
    Object.keys(o.kept || {}).forEach(function (k) {
      skip[k] = true; // cycle 62: kept or put back
    });
    var cmcById = {};
    (slims || []).forEach(function (s) {
      if (s) cmcById[s.id] = typeof s.cmc === "number" ? s.cmc : null;
    });
    var rest = [];
    profile.cards.forEach(function (c) {
      if (c.commander || c.land) return;
      var key = CS.nameKey(c.name);
      if (protect[key] || skip[key]) return;
      skip[key] = true;
      var fit = syn && syn.fits && typeof syn.fits[c.id] === "number" ? syn.fits[c.id] : null;
      rest.push({ c: c, fit: fit, roles: Object.keys(c.roles) });
    });
    // cycle 84: with the commander's table the fill follows the cut order (what the lab measured: the back-to-100
    // list); without one, the lowest Fit first as before
    var orderById = null;
    if (o.table && o.table.share) {
      orderById = {};
      CS.cutCandidates(profile, syn, slims, o).forEach(function (x) {
        orderById[x.id] = x;
      });
      rest.forEach(function (r) {
        var x = orderById[r.c.id];
        r.order = x ? x.order : -Infinity;
        r.share = x ? x.share : null;
        // the same tiers cut mode deals in (the PC sweep: the order alone filled with a role card the deck is short
        // on in 47 of 64 decks, Darkblast in The Wise Mothman, Demonic Consultation in a fast combo list): the
        // weakest others first, then cards the deck clearly wants, then role cards it is short on and strong ones
        r.tier = !x ? 3 : x.locked || x.staple ? 2 : CS.cutWanted(x) ? 1 : 0;
      });
    }
    rest.sort(function (a, b) {
      // (measured on the PC, train split: these tiers find a planted card in the first cuts .368 of the time against
      // .313 for the old fill; the order alone reached .439 but filled with a role card the deck is short on in 47 of 64 decks)
      if (orderById && a.tier !== b.tier) return a.tier - b.tier;
      if (orderById && a.order !== b.order) return b.order - a.order;
      var ra = a.roles.length ? 1 : 0;
      var rb = b.roles.length ? 1 : 0;
      var fa = a.fit == null ? 101 : a.fit;
      var fb = b.fit == null ? 101 : b.fit;
      return ra - rb || fa - fb || (a.c.name < b.c.name ? -1 : 1);
    });
    for (var i = 0; i < rest.length && out.length < need; i++) {
      var r = rest[i];
      out.push({
        id: r.c.id,
        name: r.c.name,
        score: 0,
        fit: r.fit,
        reasons: [
          // cycle 84: the table's label follows the reason (one line: the list shows only the first)
          orderById && CS.shareTag(r.share, true)
            ? "One of the weakest cards left" + CS.DOT + CS.shareTag(r.share, true) + (r.roles.length ? CS.DOT + "fills a role, so check it" : "")
            : "One of the weakest cards left in the deck" + // cycle 21: no Fit number in the reason
              (r.roles.length ? " (it fills a role, so check it)" : ""),
        ],
        roles: r.roles,
        cmc: cmcById[r.c.id] != null ? cmcById[r.c.id] : null,
        filler: true,
      });
    }
    return out;
  };

  /**
   * Cycle 86: would cutting this card for the pick lose something the deck's plan runs on? True when the cut card
   * serves one of the deck's themes the pick doesn't touch (and fits at 40 or more); has a job in the plan (works
   * with the commander, a finisher, an engine piece that fits at least as well as the deck's average) while the
   * pick has none; or ties in strongly (75 and up, the line cycle 45 drew) while the pick doesn't. `theirFns`: the
   * cut card's CS.cardFunctions; `y`: its CS.cutCandidates row; `me`: the pick's CS.cardTraits; `myJob`: the
   * pick's CS.planJobFor; `myTie`: the pick's fit here.
   */
  CS.swapLosesPlan = function (theirFns, y, me, myJob, myTie) {
    var gives = (me && me.gives) || {};
    var wants = (me && me.wants) || {};
    var tie = y && typeof y.tie === "number" ? y.tie : null;
    var lost = (theirFns || []).some(function (f) {
      if (f.key.indexOf("theme:") === 0) {
        // (a card under 40 is a "weak fit here": its theme word alone doesn't make it part of the plan)
        if (tie != null && tie < 40) return false;
        var l = f.key.slice(6);
        return !(gives[l] || wants[l]);
      }
      if (f.key === "fuel" || f.key === "win" || f.key === "voltron" || f.key === "pump") return !myJob;
      return false;
    });
    if (lost || !y) return lost;
    var enginePiece = !!y.planJob || (!!y.engine && tie != null && typeof y.avgTie === "number" && tie >= y.avgTie);
    if (enginePiece && !myJob) return true;
    return tie != null && tie >= 75 && !(typeof myTie === "number" && myTie >= 75);
  };

  // Mana exchanged across a land drop is not a same-job replacement. Only
  // match complete, unconditional one-mana abilities. The scry rider changes
  // what happens after spending the mana, not which spells it can pay for.
  CS.simpleMana = function (card) {
    if (!card || card.layout === "modal_dfc" || !card.frontType) return null;
    var land = isLandSlim(card), line = String(card.oracle || "");
    var rock = card.frontType === "Artifact" && /^\{\d+\}$/.test(card.manaCost || "") &&
      Number.isInteger(card.cmc) && card.cmc >= 1 && card.manaCost === "{" + card.cmc + "}";
    if (!land && !rock) return null;
    var tapped = /^This land enters tapped\.\n/.test(line);
    if (tapped && !land) return null;
    if (tapped) line = line.slice(line.indexOf("\n") + 1);
    var m = /^\{T\}: Add (one mana of any color( in your commander's color identity)?|\{[WUBRGC]\}(?:, \{[WUBRGC]\})*(?:,? or \{[WUBRGC]\})?)\.( When that mana is spent to cast a creature spell that shares a creature type with your commander, scry 1\.(?: \(Look at the top card of your library\. You may put that card on the bottom\.\))?)?$/.exec(line);
    if (!m || (m[3] && !land)) return null;
    return {land:land, rock:rock, tapped:tapped, scry:!!m[3], identity:!!m[2],
      colors:m[1][0] === "{" ? m[1].match(/[WUBRGC]/g) : null};
  };

  // Work from the actual library, including earlier accepted swaps. Tune has
  // 100 cards. After Add, remove only the one pending 101st card under review.
  // Multiple unresolved picks, modal land backs and incomplete reads abstain.
  CS.exchangeBase = function (profile, live, basics, pending) {
    if (!live || !profile || !profile.cards) return null;
    var roles = new Map(profile.cards.map(function (c) { return [c.id, c]; }));
    var cards = live.slice(), total = 0, lands = 0, leaders = 0, colors = [];
    var seen = new Map(), copies = new Map(), simple = [], ramp = 0, cheap = 0, sum = 0, spells = 0;
    var zone = profile.cards.filter(function (c) { return c.commander; });
    if (zone.length !== 1) return null;
    Object.keys(basics || {}).forEach(function (name) {
      if (basics[name]) cards.push({name:name, frontType:"Basic Land", copies:basics[name]});
    });
    var removed = false;
    for (var i = 0; i < cards.length; i++) {
      var s = cards[i];
      if (!s || !s.name || !s.frontType) return null;
      var n = s.copies == null ? 1 : s.copies;
      if (!Number.isInteger(n) || n < 1) return null;
      if (pending && pending.id && s.id === pending.id) {
        if (removed || n !== 1) return null;
        removed = true;
        continue;
      }
      total += n;
      var key = CS.nameKey(s.name);
      if (seen.has(key) && !CS.isBasicLand(s.name)) return null;
      seen.set(key, s);
      copies.set(key, (copies.get(key) || 0) + n);
      if (s.layout === "modal_dfc" && /\bland\b/i.test(s.typeLine || s.frontType)) return null;
      if (isLandSlim(s)) { lands += n; continue; }
      if (!Number.isFinite(s.cmc)) return null;
      var t = roles.get(s.id) || CS.cardTraits(s);
      if (t.commander) {
        if (n !== 1) return null;
        leaders++;
        colors = s.colorIdentity || [];
      } else {
        if (t.roles.ramp) ramp += n;
        if (s.cmc <= 2 && (t.roles.ramp || t.roles.draw)) cheap++;
        var source = CS.simpleMana(s);
        // A printed one-mana tap rock, or an unqualified tap ability on
        // a small mana creature. Don't count Treasure, reducers or rituals.
        if (!source && /^Creature\b/.test(s.frontType) && s.cmc > 0 && s.cmc <= 2 &&
            /^\{T\}: Add (?:\{[WUBRG]\}|one mana of any color)\.$/.test(s.oracle))
          source = {colors:s.oracle.includes("any color") ? null : [s.oracle.match(/\{([WUBRG])\}/)[1]]};
        if (source && s.cmc <= 3 && n === 1) simple.push({card:s, source:source});
      }
      sum += n * s.cmc;
      spells += n;
    }
    if (total !== 100 || leaders !== 1 || !colors.length) return null;
    var route = profile.route || {};
    if ([route.kind].concat(route.also || []).some(function (x) { return /^(lands|artifacts|combo)$/.test(x); })) return null;
    var target = landTarget(sum / spells, cheap);
    var mana = simple.filter(function (p) {
      return !p.source.colors || p.source.colors.some(function (k) { return colors.includes(k); });
    });
    return {lands:lands, target:target, colors:colors, cards:seen, copies:copies, mana:mana, ramp:ramp, pending:removed};
  };

  function colorSet(source, base) {
    return source.colors || base.colors;
  }

  // Narrow safety limits for suggesting a change in land count. The curve
  // estimate alone never authorizes one. Quotes are about draws, not castability.
  function exchangeReason(base, add, x, y) {
    if (!base || base.cards.has(CS.nameKey(add.name))) return "";
    var out = base.cards.get(CS.nameKey(x.name)), into = CS.simpleMana(add);
    if (!out || !into || into.tapped || into.land === x.land || isLandSlim(out) !== x.land) return "";
    var before = base.lands, after = before + (into.land ? 1 : -1);
    var chances = function (n) { return openingChance(99, n, 10, 3, 10); };
    var start = chances(before), end = chances(after);
    var colors = colorSet(into, base);
    if (!colors.some(function (k) { return base.colors.includes(k); })) return "";
    var reason = "";
    if (into.land) {
      if (before > base.target - 5 || start >= 0.7 || y.locked || y.job || y.engine || y.planJob || y.fast) return "";
      var rock = CS.simpleMana(out);
      if (rock && rock.rock) {
        if (out.cmc < 2 || out.cmc > 3 || (y.roles || []).some(function (r) { return r !== "ramp"; })) return "";
        if (!colorSet(rock,base).every(function (k) { return colors.includes(k); })) return "";
        var others = base.mana.filter(function (p) { return p.card.id !== out.id; });
        if (others.length < 10 || others.filter(function (p) { return p.card.cmc <= 2; }).length < 6) return "";
        // Never spend a cheaper rock if a slower one supplies the same colors.
        if (others.some(function (p) {
          return p.source.rock && p.card.cmc > out.cmc && colorSet(rock,base).every(function (k) {
            return colorSet(p.source,base).includes(k);
          });
        })) return "";
        reason = "Keep " + others.length + " other repeatable mana sources outside land drops. Lose one extra mana per tap.";
      } else {
        if (!y.offPlan || y.staple || (y.roles || []).length || !CS.cutOfferable(y,null,false) ||
            /\b(?:mana|land|treasure|add|costs? less)\b/i.test(out.text || out.oracle || "")) return "";
        reason = "The spell supports a plan you passed on.";
      }
      reason = "An untapped land helps you hit land drops. " + reason;
    } else {
      // Trade only a plentiful ordinary basic, never a utility land, a
      // scarce color, or a colorless source for a colored rock.
      var k = basicColor(x.name), left = base.copies.get(CS.nameKey(x.name));
      if (!x.basic || !CS.isBasicLand(x.name) || /^Snow-/i.test(x.name) || !base.colors.includes(k) ||
          !colors.includes(k) || add.cmc !== 2 || before < base.target + 4 || end < 0.85 ||
          base.ramp >= 6 || base.mana.length >= 6 || left < 2 ||
          openingChance(99, left - 1, 10, 1, 10) < 0.9) return "";
      reason = "With " + (left - 1) + " copies of " + x.name + " left, trade a land drop for extra mana after paying 2. The rock cannot help cast itself.";
    }
    return before + " → " + after + " lands. " + reason + " Chance of 3+ lands in your first 10 cards without mulligans: " +
      Math.round(100 * start) + "% → " + Math.round(100 * end) + "%.";
  }

  /**
   * What to cut for a card just added (cycle 15: one model for every kind of
   * card). Each candidate starts from its cut score (CS.cutCandidates), then:
   * - like for like: a land pairs with a land and a nonland with a nonland,
   *   unless the land count says otherwise (a land added to a deck short on
   *   lands takes a spell's place; ramp added to a deck with lands to spare
   *   can take a land's place);
   * - a card doing the same job (removal for removal) pairs best, more so
   *   when the new one is cheaper or stronger; a shared theme and a similar
   *   mana value help a little;
   * - a role keeper or a strong role card is only offered for a card that
   *   does its job.
   * Basic lands come from the export lines: the one the deck has the most
   * of compared with what its spells' colors need, and one of a color the
   * new land makes when that's close.
   * `added`: slim card; `cands`: CS.cutCandidates result (cut ideas from
   * CS.cutSuggestions also work); `deckCards`: parsed export lines; `cuts`:
   * current cuts; `opts.slims`: the deck's slim cards (for colors and the land target).
   * Returns up to 3 [{name, id (null for a basic), why}].
   */
  CS.swapSuggestions = function (added, cands, profile, deckCards, cuts, opts) {
    if (!added) return [];
    var o = opts || {};
    var me = CS.cardTraits(added);
    var myRoles = Object.keys(me.roles); // cycle 19: main roles only (Kozilek's cast-trigger draw is a side job)
    CS.applyCastSide(me, profile.cards);
    myRoles = Object.keys(me.roles);
    var myJob = CS.planJobFor(me, added, profile);
    var jobWords = { win: "finisher", voltron: me.gives.gear ? "suits up your commander" : "pumps your commander", fuel: "feeds your commander" };
    var myLabels = Object.keys(me.gives).concat(Object.keys(me.wants));
    var myStr = CS.strength(added, me).score;
    var myTie = CS.fitScore(added, profile).score; // cycle 19
    var cmc = typeof added.cmc === "number" ? added.cmc : null;
    var roleLabel = {};
    CS.SYN_ROLES.forEach(function (r) {
      roleLabel[r.key] = r.label.toLowerCase();
    });
    var base = o.exchangeBase !== undefined ? o.exchangeBase : CS.exchangeBase(profile, o.deckNow, o.basics, added);
    var short = base && base.lands < base.target - 4;
    var meLand = !!me.land;
    var myColors = meLand ? CS.landInfo(added) : null;
    var list = [];
    // basics, from the export lines
    var cutLeft = cuts || {};
    var basics = {};
    (deckCards || []).forEach(function (c) {
      if (!CS.isBasicLand(c.name)) return;
      var cutN = 0;
      Object.keys(cutLeft).forEach(function (n) {
        if (CS.nameKey(n) === CS.nameKey(c.name)) cutN += cutLeft[n];
      });
      var b = basics[c.name] || (basics[c.name] = { name: c.name, have: 0, cut: cutN });
      b.have += c.qty || 1;
    });
    var pips = deckPips(o.slims);
    var pipTotal = 0;
    Object.keys(pips).forEach(function (c) {
      pipTotal += pips[c];
    });
    var basicTotal = 0;
    Object.keys(basics).forEach(function (n) {
      basicTotal += Math.max(0, basics[n].have - basics[n].cut);
    });
    Object.keys(basics).forEach(function (n) {
      var b = basics[n];
      var left = b.have - b.cut;
      if (left <= 0) return;
      var col = basicColor(n);
      var share = basicTotal ? left / basicTotal : 0;
      var need = pipTotal && col && pips[col] ? pips[col] / pipTotal : col === "C" ? 0 : 0.1;
      var over = share - need; // more of this basic than its color's share of the spells
      var makes = myColors && col && (myColors.any || myColors.colors[col]);
      var cut = 0.45 + 0.6 * over + (makes ? 0.08 : 0) + (left === 1 ? -0.1 : 0);
      var why = over > 0.05 && left >= 2
        ? "a basic " + CS.frontName(n).replace(/^Snow-Covered /, "") + CS.DOT + left + " in deck, over its color's share"
        : makes
          ? "a basic" + CS.DOT + added.name + " makes its color too"
          : "a basic, for a land";
      list.push({ name: b.name, id: null, land: true, basic: true, cut: cut, why: why, roles: [], reasons: [] });
    });
    (cands || []).forEach(function (y) {
      var isLand = typeof y.land === "boolean" ? y.land : false;
      list.push({
        name: y.name,
        id: y.id,
        land: isLand,
        basic: false,
        cut: typeof y.cut === "number" ? y.cut : (y.score || 0) / 100,
        y: y,
        roles: y.roles || [],
        reasons: y.reasons || [],
      });
    });
    // cycle 78 (function for function, not slot for slot): what each card does in this deck
    // (CS.cardFunctions: roles, the axis reader's answers, protection and recursion, graveyard hate), matched job for job
    var slimById = {};
    (o.slims || []).forEach(function (s) {
      if (s) slimById[s.id] = s;
    });
    var myFns = CS.cardFunctions(added, profile, o.plan);
    var JOB_KEYS = { removal: 1, wipes: 1, counter: 1, ramp: 1, draw: 1, tutors: 1, protection: 1, recursion: 1, gyhate: 1 };
    var myJobs = myFns.filter(function (f) {
      return JOB_KEYS[f.key];
    });
    var out = [];
    list.forEach(function (x) {
      var y = x.y || {};
      var pair = x.cut;
      var why = x.why || null;
      var theirFns = x.basic ? [] : y.fnList || CS.cardFunctions(slimById[x.id] || null, profile, o.plan);
      var shared = CS.sharedFunction(myJobs, theirFns);
      // cycle 86 (Roil Elemental, a landfall payoff, offered first for any removal pick in Zimone): job for job is
      // like for like only when the pick also does what the cut card does for the deck's plan. Otherwise the deck
      // would lose that, so the card is judged like any other cut (the gates below), not as a same-job swap
      if (shared && !x.basic && CS.swapLosesPlan(theirFns, y, me, myJob, myTie)) shared = null;
      var sameRole = shared ? shared.key : null;
      var exchange = "";
      if (meLand !== x.land) {
        if (o.bigMana || CS.swapLosesPlan(theirFns, y, me, myJob, myTie)) return;
        exchange = exchangeReason(base, added, x, y);
        if (!exchange) return;
        why = exchange;
        if (meLand) pair += 0.2;
      } else if (meLand) {
        if (o.landPair && !o.landPair(added, x.name)) return;
        pair += short ? -0.3 : 0.5;
        if (x.land && !x.basic && !why)
          why =
            y.reasons && y.reasons[0]
              ? /^(Game Changer|Land denial|Extra turn)/.test(y.reasons[0])
                ? y.reasons[0] // cycle 92: a bracket reason keeps its capitals, as on spell swaps
                : y.reasons[0].charAt(0).toLowerCase() + y.reasons[0].slice(1)
              : "a weaker land here";
      } else {
        if (!x.land) {
          if ((y.locked || y.staple) && !sameRole) return; // a role the deck needs, and the new card doesn't do it
          // cycle 62 (UI panel Must 2: "same job (removal)" offered while removal was short): with the deck's live count,
          // a card whose role is at or under its target isn't offered, even for a pick that does the same job
          if (profile.liveRoles && y.locked) {
            // The automatic recommendation stays blocked. For a separate,
            // player-controlled comparison, expose only a nonessential card
            // whose indicated role matched before this protection gate.
            if (Array.isArray(o.lockedReview) && sameRole && !y.planJob && !y.engine && !y.job &&
                !y.staple && !CS.cutWanted(y) && !x.land && !x.basic)
              o.lockedReview.push({id:x.id,name:x.name,role:sameRole});
            return;
          }
          if (profile.liveRoles && y.surplus > 0 && y.surplusRole) {
            pair += 0.2 + 0.3 * y.surplus; // a role over its target can spare one (draw at 12 of ~8)
            why = "surplus " + roleLabel[y.surplusRole] + CS.DOT + (profile.liveRoles[y.surplusRole] || 0) + " vs ~" + CS.roleTarget(profile, y.surplusRole);
          }
          // cycle 19 (They Came from the Pipes offered Kozilek as "the same job (card draw)"): a finisher or a
          // piece that suits up the commander goes only for a card that does the same job in the plan
          var samePlan = !!(myJob && myJob !== "fuel" && y.planJob === myJob);
          if ((y.planJob === "win" || y.planJob === "voltron") && !samePlan) return;
          if (!sameRole && !samePlan && (y.planJob === "engine" || (typeof y.tie === "number" && y.tie >= 75))) return; // cycle 45
          if (samePlan && !sameRole) {
            pair += 0.15;
            why = "same plan job (" + jobWords[myJob] + ")" + (myStr >= (y.strength || 0) + 10 ? CS.DOT + added.name + " is stronger" : "");
          }
          var cheaper = cmc != null && y.cmc != null && cmc < y.cmc;
          var stronger = myStr >= (y.strength || 0) + 10;
          var fitsBetter = myTie >= (typeof y.tie === "number" ? y.tie : 0) + 10;
          var notWeaker = myStr >= (y.strength || 0) - 15;
          // cycle 19 (They Came from the Pipes offered Aesi and Rhystic Study as the same job): like for like
          // still holds (cycle 15), but a strong staple or a piece of the game plan goes only for a pick that
          // does the job better: stronger, or a better fit (or cheaper, for a staple) and not much weaker
          var keeper = !!(y.staple || y.planJob);
          // (an engine piece or the commander's fuel goes only for a stronger card: Aesi feeds Zimone and draws)
          var better = stronger || (!y.planJob && notWeaker && (fitsBetter || cheaper));
          if (sameRole && keeper && !better) return; // keep the staple; the new card doesn't do its job better
          if (sameRole && (!keeper || better)) {
            pair += 0.6; // cycle 78: a card that does the same job comes first (was 0.2, under a spare role's 0.2-0.5)
            if (cheaper || stronger) pair += 0.15;
            why = "same job: " + shared.word + CS.DOT +
              (keeper && stronger ? added.name + " is stronger" : keeper && fitsBetter && !cheaper ? added.name + " fits better" :
                cheaper ? added.name + " costs less" : stronger ? added.name + " is stronger" : "ties in less here");
          }
          var sameTheme = myLabels.some(function (l) {
            return (y.gives && y.gives[l]) || (y.wants && y.wants[l]);
          });
          if (sameTheme) pair += 0.15;
          if (cmc != null && y.cmc != null) pair += 0.05 * (1 - Math.min(Math.abs(cmc - y.cmc), 4) / 4);
        }
      }
      // cycle 19: a note (few decks run it, a Game Changer count) is never the swap's reason on its own
      var firm = x.reasons.filter(function (r) {
        return !CS.CUT_NOTE_RE.test(r);
      })[0];
      // A spell with no reason of its own must pass the cut list's gate first.
      if (!why && !firm && !x.land && x.y && !meLand && !CS.cutOfferable(y, null, false)) return;
      if (!why) why = firm ? (/^(Game Changer|Land denial|Extra turn)/.test(firm) ? firm : firm.charAt(0).toLowerCase() + firm.slice(1)) :
        typeof y.tie === "number" ? (y.tie < 40 ? "weak fit here" : "fits less than most here") : "one of the weaker cards"; // cycle 60; cycle 69: "weak" only when it is
      out.push({ name: x.name, id: x.id, why: why, exchange: exchange, pair: pair, shared: !!(sameRole && /^same job: /.test(why)), fns: x.basic ? "" : CS.functionLine(theirFns, 2) });
    });
    out.sort(function (a, b) {
      return b.pair - a.pair || (a.name < b.name ? -1 : 1);
    });
    // cycle 78: same-job cuts lead, but the best cut that doesn't share a job (the deck's weakest or spare card) stays
    // in the first three, so job for job doesn't push the plainly weak card out of sight (PC bench, planted weak card)
    var matched = out.filter(function (x) {
      return x.shared;
    });
    if (matched.length >= 3) {
      var other = out.filter(function (x) {
        return !x.shared;
      })[0];
      if (other) out = matched.slice(0, 2).concat([other], out.filter(function (x) {
        return x !== other && matched.indexOf(x) > 1;
      }), out.filter(function (x) {
        return x !== other && !x.shared;
      }));
    }
    return out.slice(0, 5).map(function (x) { // cycle 16: 5, so the prompt has other options
      return { name: x.name, id: x.id, why: x.why, exchange: x.exchange, fns: x.fns }; // cycle 78: fns, what the cut card does
    });
  };

  /**
   * Cycle 15: the back-to-100 list. Each pick still waiting for a cut gets
   * its own best swap (lands for lands, the same job for the same job),
   * newest pick first, each cut used once; then, if the deck is over 100
   * for other reasons, the best cut ideas fill the rest.
   * `picks`: slim cards; `need`: how many cuts get the deck to 100.
   * Returns [{name, id, why, forName, forId}].
   */
  CS.cutsForPicks = function (picks, cands, profile, deckCards, cuts, need, opts) {
    var o = opts || {};
    var taken = {};
    Object.keys(cuts || {}).forEach(function (n) {
      taken[n] = cuts[n];
    });
    var out = [];
    var used = {};
    var list = (picks || []).slice().reverse();
    for (var i = 0; i < list.length && out.length < need; i++) {
      var left = (cands || []).filter(function (y) {
        return !used[CS.nameKey(y.name)];
      });
      var s = CS.swapSuggestions(list[i], left, profile, deckCards, taken, o)[0];
      if (!s) continue;
      out.push({ name: s.name, id: s.id, why: s.why, exchange: s.exchange, fns: s.fns, forName: list[i].name, forId: list[i].id });
      if (s.id) used[CS.nameKey(s.name)] = true;
      taken[s.name] = (taken[s.name] || 0) + 1; // a basic: one fewer left
    }
    if (out.length < need && (!list.length || !o.deckNow)) {
      var ideas = (o.ideas || []).filter(function (y) {
        return !used[CS.nameKey(y.name)];
      });
      for (var j = 0; j < ideas.length && out.length < need; j++) {
        var y = ideas[j];
        used[CS.nameKey(y.name)] = true;
        out.push({ name: y.name, id: y.id, why: y.reasons[0] || "", fns: y.fns, forName: null, forId: null });
      }
    }
    return out;
  };

  /**
   * Cycle 16 (more cut options than just the ones over 100): other
   * cuts to choose from instead of the ones already listed (`chosen`, by
   * name). Each pick's next like-for-like options first, then cut ideas,
   * then the deck's other easiest cuts. Returns up to n {name, id, why, forName, forId}.
   */
  CS.cutAlternates = function (picks, cands, profile, deckCards, cuts, chosen, n, opts) {
    var o = opts || {};
    var used = {};
    (chosen || []).forEach(function (nm) {
      used[CS.nameKey(nm)] = true;
    });
    var out = [];
    var add = function (x, forName, forId) {
      if (out.length >= n || !x || !x.name || used[CS.nameKey(x.name)]) return;
      used[CS.nameKey(x.name)] = true;
      out.push({ name: x.name, id: x.id, why: x.why || (x.reasons && x.reasons[0]) || "", fns: x.fns, exchange: x.exchange, forName: forName || null, forId: forId || null });
    };
    (picks || []).slice().reverse().forEach(function (p) {
      CS.swapSuggestions(p, cands, profile, deckCards, cuts, o)
        .slice(0, 3)
        .forEach(function (x) {
          add(x, p.name, p.id);
        });
    });
    // Don’t reintroduce a rejected exchange as an unpaired fallback for this pick.
    if (o.deckNow && picks && picks.length) return out;
    (o.ideas || []).forEach(function (x) {
      add(x);
    });
    // cycle 26 (Imp's Mischief offered as "one of the weaker ties to its plan", though its job is
    // protection; Craterhoof and Green Sun's Zenith got the same line): the deck's other easy cuts, each with a
    // reason that's true of it. A card with a concrete reason uses it. Otherwise only a plain card (no role,
    // no finisher's job) that ties in below the deck's average. A role card is judged by its role, so it's
    // offered only when the cut ideas give it a reason (more of that role than the deck needs).
    var avg = o.avgTie != null ? o.avgTie : null;
    (cands || [])
      .filter(function (c) {
        if (c.locked || c.engine || c.land) return false;
        if ((c.reasons || []).some(function (r) {
          return !CS.CUT_NOTE_RE.test(r);
        })) return true;
        return CS.cutOfferable(c, avg != null ? { score: avg } : null, false); // cycle 69: the shared gate
      })
      .sort(function (a, b) {
        return (typeof b.order === "number" ? b.order : b.cut) - (typeof a.order === "number" ? a.order : a.cut); // cycle 84
      })
      .forEach(function (c) {
        add({ name: c.name, id: c.id, why: c.reasons[0] || "Ties in less than most of the deck", fns: c.fns }); // cycle 60
      });
    return out;
  };

  // ---------------------------------------------------------------- filters

  CS.TYPES = [
    "creature",
    "instant",
    "sorcery",
    "artifact",
    "enchantment",
    "planeswalker",
    "land",
    "battle",
  ];

  CS.defaultSettings = function () {
    return { v: 1, hideGameChangers: true, maxPrice: null, types: [] };
  };

  // The saved type set is the only type filter. Every selected type is
  // equivalent to All, and unknown/duplicate legacy values cannot hide cards.
  CS.normalizeTypes = function (types) {
    var chosen=CS.TYPES.filter(function(t){return Array.isArray(types)&&types.includes(t);});
    return chosen.length===CS.TYPES.length?[]:chosen;
  };

  // Visibility only. Scryfall cmc is mana value outside the stack; X counts
  // as zero. A null maximum is genuinely unbounded, including future cards.
  CS.manaValueRange = function (min,max) {
    var low=Number.isInteger(min)&&min>=0?min:0;
    var high=Number.isInteger(max)&&max>=0?max:null;
    return high!==null&&high<low?{min:0,max:null}:{min:low,max:high};
  };
  CS.passesManaValue = function (slim,min,max) {
    var r=CS.manaValueRange(min,max);
    if(!r.min&&r.max===null)return true;
    return !!slim && typeof slim.cmc==="number" && Number.isFinite(slim.cmc) &&
      slim.cmc>=r.min && (r.max===null||slim.cmc<=r.max);
  };

  /** Card types on the front face: "Artifact Creature — Golem" -> ['artifact','creature']. */
  CS.cardTypes = function (slim) {
    var main = String(slim.frontType || slim.typeLine || "")
      .split(/—|\s+-\s+|\s+\/\/\s+/)[0]
      .toLowerCase();
    return CS.TYPES.filter(function (t) {
      return new RegExp("\\b" + t + "\\b").test(main);
    });
  };

  CS.BROWSE_TYPES = CS.TYPES.concat("kindred");

  /** Oracle card types as they apply in the library (CR 709.4, 712.6a, 716.4). */
  CS.browseCardTypes = function (slim) {
    var split = slim.layout === "split" || slim.layout === "aftermath";
    var lines = split ? String(slim.typeLine || "").split(/\s*\/\/\s*/) : [slim.frontType || slim.typeLine || ""];
    var words = lines.flatMap(function (line) {
      return line.split(/—|\s+-\s+|\s+\/\/\s+/)[0].toLowerCase().split(/\s+/);
    });
    return CS.BROWSE_TYPES.filter(function (type) { return words.includes(type); });
  };

  // Empty identity on a slim alone can also mean missing data. Require every
  // commander in the resolved import, including a partner, before ruling out mana.
  CS.offerIdentity = function (cmd, matched) {
    var identity = cmd && cmd.colorIdentity;
    var filter = { deckColors: identity };
    if (!Array.isArray(identity) || identity.length || !Array.isArray(matched)) return filter;
    var team = cmd.partner ? [cmd.base, cmd.partner] : [cmd];
    filter.noCommanderColors = team.every(function (leader) {
      if (!leader || !leader.id) return false;
      return matched.some(function (m) {
        var c = m && m.card;
        return c && c.id === leader.id && !(m.line && m.line.side) &&
          Array.isArray(c.color_identity) && !c.color_identity.length &&
          typeof c.oracle_text === "string" && c.oracle_text.trim() !== "" &&
          !/choose a color before the game/i.test(c.oracle_text);
      });
    });
    return filter;
  };

  /**
   * Whether a card passes the filters. An empty type list means every type.
   * Cycle 29: price never filters. `maxPrice` stays in the settings format
   * (read as before, written as null by the page), so `v` is unchanged.
   */
  CS.passesFilters = function (slim, settings) {
    var s = settings || CS.defaultSettings();
    if (!slim) return false;
    // Shared feeds and cached piles can contain cards for a different commander.
    // Check the resolved identity at draw time, including both partners' colors.
    if (Array.isArray(s.deckColors) && Array.isArray(slim.colorIdentity) &&
        !slim.colorIdentity.every(function (c) { return s.deckColors.includes(c); })) return false;
    // A colorless identity offers no color to choose. Only withhold the
    // standalone mana job. Keep cards with other abilities available.
    if (s.noCommanderColors && Array.isArray(s.deckColors) && !s.deckColors.length &&
        slim.layout === "normal" && (slim.frontType === "Artifact" || slim.frontType === "Land") &&
        (CS.simpleMana(slim) || {}).identity) return false;
    if (s.hideGameChangers && CS.gameChangerFlag(slim)) return false;
    // cycle 47: a build's bracket (CS.buildFilters; never saved)
    if (s.hideMld || s.hideExtraTurns || s.hideFastMana) {
      var bf = CS.bracketFlags(slim);
      if ((s.hideMld && bf.mld) || (s.hideExtraTurns && bf.extra) || (s.hideFastMana && bf.fast)) return false; // cycle 92: fast mana
    }
    var selected=CS.normalizeTypes(s.types);
    if (selected.length || s.excludeLands) {
      var types = CS.cardTypes(slim);
      if (s.excludeLands && types.includes("land")) return false;
      if (selected.length && !types.some(function (type) { return selected.includes(type); })) return false;
    }
    return CS.passesManaValue(slim,s.manaMin,s.manaMax);
  };

  /**
   * The next `n` cards to show from a pile: not yet decided, details
   * loaded (cardInfo[id]), and passing the filters. Filters apply as cards
   * are drawn, so changing one never loses swipes.
   */
  CS.nextCards = function (pile, state, settings, cardInfo, n) {
    var out = [];
    var decided = (state && state.decisions) || {};
    var cards = (pile && pile.cards) || [];
    for (var i = 0; i < cards.length && out.length < (n || 1); i++) {
      var c = cards[i];
      if (decided[c.id]) continue;
      var info = cardInfo && cardInfo[c.id];
      if (!info || !CS.passesFilters(info, settings)) continue;
      out.push(c);
    }
    return out;
  };

  /**
   * Sort orders for the open pile (cycle 17). "rec" keeps the pile's own
   * order. Each other order says which way is best first; a card without the
   * number (not on EDHREC, details not loaded) goes last. Cycle 29: no
   * Cheapest order (price never counts; cards are proxied).
   */
  // cycle 65: names from a fresh-eyes panel (Recommended was hard to tell from
  // Fits your deck). {who} is the commander's short name; {who} decks reads
  // "decks for this commander" when the name is too long (CS.sortLabel/sortHint).
  CS.SORTS = [
    { key: "rec", label: "Best overall", hint: "Strong picks for this commander and your list" },
    { key: "fit", label: "Fits your list", dir: -1, hint: "Ties into your plan and themes, popularity ignored" }, // cycle 21: the page sorts by tie-in, then Fit
    { key: "played", label: "Popular with {who}", dir: -1, hint: "What most {who} decks run" },
    { key: "synergy", label: "Signature cards", dir: -1, hint: "Far more common in {who} decks than elsewhere" },
    { key: "cmc", label: "Lowest mana cost", dir: 1, hint: "Lowest mana value first" },
  ];

  /** The commander as the sort names say it (cycle 65): short name, no leading "The"; null when longer than 14 letters or none. */
  CS.sortWho = function (name) {
    var s = CS.shortCommander(name).replace(/^the\s+/i, "");
    return s && s.length <= 14 ? s : null;
  };
  var sortText = function (key, name, field) {
    var spec = CS.SORTS.filter(function (x) {
      return x.key === key;
    })[0];
    if (!spec) return "";
    var who = CS.sortWho(name);
    var t = spec[field];
    if (!who) t = t.replace("{who} decks", "decks for this commander");
    return t.replace("{who}", who || "this commander");
  };
  /** A sort's menu name for this commander ("Popular with Zurgo"). */
  CS.sortLabel = function (key, name) {
    return sortText(key, name, "label");
  };
  /** What a sort does, one line for this commander ("What most Zurgo decks run"). */
  CS.sortHint = function (key, name) {
    return sortText(key, name, "hint");
  };

  /**
   * The number a sort uses for one card, or null when the card has none.
   * `rec` is the pile entry (EDHREC numbers when onEdhrec), `info` the slim
   * card, `fit` the card's Fit score.
   */
  CS.sortValue = function (key, rec, info, fit) {
    var num = function (x) {
      return typeof x === "number" && isFinite(x) ? x : null;
    };
    var edh = rec && rec.onEdhrec ? rec : null;
    if (key === "fit") return num(fit);
    if (key === "played") return edh ? num(edh.inclusion) : null;
    if (key === "synergy") return edh ? num(edh.synergy) : null;
    if (key === "cmc") return info ? num(info.cmc) : null;
    return null;
  };

  /**
   * A pile's cards in another order, as a new array (the pile is untouched,
   * so swipes and counts don't change). `lookup(card)` returns
   * { rec, info, fit } for the card. Ties and cards without the number keep
   * the pile's own order.
   */
  CS.sortCards = function (cards, key, lookup) {
    var list = (cards || []).slice();
    var spec = CS.SORTS.filter(function (x) {
      return x.key === key;
    })[0];
    if (!spec || !spec.dir) return list;
    var rows = list.map(function (c, i) {
      var l = (lookup && lookup(c)) || {};
      return { c: c, i: i, v: CS.sortValue(key, l.rec || c, l.info, l.fit) };
    });
    rows.sort(function (a, b) {
      if (a.v == null || b.v == null) {
        if (a.v == null && b.v == null) return a.i - b.i;
        return a.v == null ? 1 : -1;
      }
      return (a.v - b.v) * spec.dir || a.i - b.i;
    });
    return rows.map(function (r) {
      return r.c;
    });
  };

  // ---------------------------------------------------------------- swipes

  CS.CHOICES = ["add", "skip", "maybe"];

  /** Short stable hash (FNV-1a, 32-bit) as 8 hex digits. */
  CS.hash = function (s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ("0000000" + h.toString(16)).slice(-8);
  };

  /**
   * Deck id: commander slug + hash of the sorted card names, so pasting the
   * same deck again picks up where you left off.
   */
  CS.deckId = function (commanderName, cards) {
    var names = Array.from(new Set(cards.map(function (c) { return storageKey(c.name); }))).sort();
    return CS.commanderSlug(commanderName) + "-" + CS.hash(names.join("\n"));
  };

  /**
   * Saved swipes for one deck. Format v2 (cycle 8) adds `cards` (the deck's
   * sorted name keys, so an edited version of the deck can find this save),
   * `cuts` ({card name as in the export: copies to cut}) and `removed`
   * (name keys of cards that left the deck in an edit, so a pick that was
   * added and later cut doesn't come back as a pick). v2 saves are kept
   * under `cs:deck2:<id>`; v1 saves stay under `cs:deck:<id>` untouched.
   * Cycle 56 (swipe log part 2) adds an optional `ctx` to v2: {card id:
   * {pile, pos, shown, sort}}, where the card was last swiped on the swipe
   * screen: the pile's key, its rank in the sorted pile (1 = first; decided
   * and filtered-out cards counted), its place among the cards still to
   * swipe with the filters on (1 = the card on top) and the sort order. It
   * stays v2 on purpose: a tab still open from cycle 55 reads a v2 save and
   * only drops `ctx` when it writes, where a v3 save would look broken to it
   * and its next swipe would write over every swipe (cycle 8's Must 1).
   * A v1 save, or a v2 save without it, reads with an empty `ctx`.
   */
  CS.DECK_V = 2;
  CS.newDeckState = function (commanderName, now, cards) {
    return {
      v: CS.DECK_V,
      ctx: {},
      commander: commanderName,
      cards: Array.isArray(cards) ? cards.slice() : null,
      decisions: {},
      history: [],
      cuts: {},
      removed: [],
      updated: now || 0,
    };
  };

  /** Storage key (without "cs:") of a deck's v2 save, and of its v1 save. */
  CS.deckKey = function (deckId) {
    return "deck2:" + deckId;
  };
  CS.oldDeckKey = function (deckId) {
    return "deck:" + deckId;
  };

  /** The deck's names as sorted keys (what a v2 save keeps in `cards`). */
  CS.deckKeys = function (cards) {
    return Object.keys(CS.deckNameSet(cards || [])).sort();
  };

  function cleanCuts(src) {
    var out = {};
    if (!src || typeof src !== "object" || Array.isArray(src)) return out;
    Object.keys(src).forEach(function (name) {
      var n = src[name];
      if (
        typeof name === "string" &&
        name.trim() &&
        typeof n === "number" &&
        n >= 1 &&
        n <= 99 &&
        Math.floor(n) === n
      )
        out[name] = n;
    });
    return out;
  }

  // cycle 56: where a swipe was made; null when the entry can't be used
  function cleanCtx1(c) {
    if (!c || typeof c !== "object" || Array.isArray(c)) return null;
    if (typeof c.pile !== "string" || !c.pile || c.pile.length > 80) return null;
    if (typeof c.pos !== "number" || !isFinite(c.pos) || Math.floor(c.pos) !== c.pos || c.pos < 1 || c.pos > 100000) return null;
    var out = { pile: c.pile, pos: c.pos };
    var sh = c.shown;
    if (typeof sh === "number" && isFinite(sh) && Math.floor(sh) === sh && sh >= 1 && sh <= 100000) out.shown = sh;
    if (typeof c.sort === "string" && c.sort && c.sort.length <= 20) out.sort = c.sort;
    return out;
  }
  function cleanCtx(src, decisions) {
    var out = {};
    if (!src || typeof src !== "object" || Array.isArray(src)) return out;
    Object.keys(src).forEach(function (id) {
      if (!Object.prototype.hasOwnProperty.call(decisions, id)) return;
      var c = cleanCtx1(src[id]);
      if (c) out[id] = c;
    });
    return out;
  }

  /**
   * Checks a saved deck state. Returns a clean v2 state, or null if it
   * can't be used (then the page starts fresh for that deck). When the
   * format changes, convert older versions here: v1 saves, and v2 saves
   * from before cycle 56, read with no `ctx`.
   */
  CS.migrateDeckState = function (saved) {
    if (
      !saved ||
      typeof saved !== "object" ||
      (saved.v !== 1 && saved.v !== 2)
    )
      return null;
    var decisions = {};
    var src =
      saved.decisions && typeof saved.decisions === "object"
        ? saved.decisions
        : {};
    Object.keys(src).forEach(function (id) {
      if (CS.CHOICES.indexOf(src[id]) !== -1) decisions[id] = src[id];
    });
    var history = Array.isArray(saved.history)
      ? saved.history.filter(function (id) {
          return (
            typeof id === "string" &&
            Object.prototype.hasOwnProperty.call(decisions, id)
          );
        })
      : [];
    // v1 saves (before cycle 8) have no card list and no cuts.
    var cards =
      saved.v >= 2 && Array.isArray(saved.cards)
        ? saved.cards.filter(function (k) {
            return typeof k === "string";
          }).map(CS.nameKey)
        : null;
    var removed =
      saved.v >= 2 && Array.isArray(saved.removed)
        ? saved.removed.filter(function (k) {
            return typeof k === "string";
          }).map(CS.nameKey)
        : [];
    return {
      v: CS.DECK_V,
      ctx: saved.v === 2 ? cleanCtx(saved.ctx, decisions) : {},
      commander: typeof saved.commander === "string" ? saved.commander : "",
      cards: cards,
      decisions: decisions,
      history: history,
      cuts: saved.v >= 2 ? cleanCuts(saved.cuts) : {},
      removed: removed,
      updated: typeof saved.updated === "number" ? saved.updated : 0,
    };
  };

  function copyState(state) {
    return {
      v: CS.DECK_V,
      ctx: Object.assign({}, state.ctx || {}),
      commander: state.commander,
      cards: state.cards ? state.cards.slice() : null,
      decisions: Object.assign({}, state.decisions),
      history: state.history.slice(),
      cuts: Object.assign({}, state.cuts || {}),
      removed: (state.removed || []).slice(),
      updated: state.updated,
    };
  }

  /**
   * Records a swipe. Returns a new state; the old one is unchanged.
   * `where` (cycle 56, optional): {pile, pos, shown, sort}, where the swipe
   * was made. Without it (Fill, a list's Add, Filled for you) the card keeps
   * the place of its last swipe on the swipe screen, if any.
   */
  CS.decide = function (state, id, choice, now, where) {
    if (CS.CHOICES.indexOf(choice) === -1)
      throw new Error("Unknown choice: " + choice);
    var s = copyState(state);
    s.history = s.history.filter(function (x) {
      return x !== id;
    });
    s.decisions[id] = choice;
    var w = cleanCtx1(where);
    if (w) s.ctx[id] = w;
    s.history.push(id);
    s.updated = now || s.updated;
    return s;
  };

  /** Undoes the last swipe. Returns {state, id} (id null if nothing to undo). */
  CS.undo = function (state, now) {
    var s = copyState(state);
    var id = s.history.pop() || null;
    if (id) {
      delete s.decisions[id];
      delete s.ctx[id];
      s.updated = now || s.updated;
    }
    return { state: s, id: id };
  };

  /** Takes a card off the Added or Maybe list (it can come back in its pile). */
  CS.clearDecision = function (state, id, now) {
    var s = copyState(state);
    delete s.decisions[id];
    delete s.ctx[id];
    s.history = s.history.filter(function (x) {
      return x !== id;
    });
    s.updated = now || s.updated;
    return s;
  };

  /**
   * Cycle 93: puts one card's earlier swipe back where it was. Used when a list's Add moved a Maybe or a Skip to
   * Added and that Add is undone: CS.undo drops the card's choice and ctx, and CS.decide had moved it to the end of
   * history. `saved`: {choice, ctx, index} taken before the move (the choice, its ctx entry or null, and its place
   * in history). The card goes back to that place (clamped to the history's length); any other copy of it in history
   * is taken out first. An unknown choice changes nothing. Returns a new state; the old one is unchanged.
   */
  CS.restoreDecision = function (state, id, saved, now) {
    var s = copyState(state);
    if (!id || !saved || CS.CHOICES.indexOf(saved.choice) === -1) return s;
    s.history = s.history.filter(function (x) {
      return x !== id;
    });
    s.decisions[id] = saved.choice;
    var c = cleanCtx1(saved.ctx);
    if (c) s.ctx[id] = c;
    else delete s.ctx[id];
    var at = typeof saved.index === "number" && isFinite(saved.index) ? Math.floor(saved.index) : s.history.length;
    at = Math.max(0, Math.min(at, s.history.length));
    s.history.splice(at, 0, id);
    s.updated = now || s.updated;
    return s;
  };

  /** Ids with a given choice, in the order they were swiped. */
  CS.idsWith = function (state, choice) {
    return state.history.filter(function (id) {
      return state.decisions[id] === choice;
    });
  };

  /**
   * "Copy picks" text: one "1 Card Name" per line, nothing else.
   * Takes card names (Scryfall's full names, "Front // Back" for
   * double-faced cards).
   */
  CS.copyOutText = function (names) {
    return names
      .map(function (n) {
        return "1 " + String(n).trim();
      })
      .join("\n");
  };

  // ---------------------------------------------------------------- edited decks

  var CARRY_MIN = 0.6; // share of cards two versions of a deck must have in common

  /**
   * Finds the save to carry over when a deck is pasted again after edits
   * (picks added, cards cut), so the swipes aren't lost.
   * `entries`: [{key: "deck2:<id>", state: migrated state}] from storage;
   * `slug`: the commander's slug; `newKeys`: CS.deckKeys of the new paste.
   * Only saves for the same commander that know their cards count (v1
   * saves don't, so they're never carried), and they must share at least
   * 60% of their cards. Most shared wins, then the most recent. Empty
   * saves are ignored. Returns {key, state, overlap (0-1)} or null.
   */
  CS.findCarrySource = function (entries, slug, newKeys, minOverlap) {
    var min = typeof minOverlap === "number" ? minOverlap : CARRY_MIN;
    var prefix = CS.deckKey(slug + "-");
    var newSet = {};
    (newKeys || []).forEach(function (k) {
      newSet[k] = true;
    });
    var best = null;
    (entries || []).forEach(function (e) {
      if (!e || !e.state || typeof e.key !== "string") return;
      if (e.key.indexOf(prefix) !== 0) return;
      if (!/^[0-9a-f]{8}$/.test(e.key.slice(prefix.length))) return; // another commander whose slug starts the same
      var s = e.state;
      if (!Object.keys(s.decisions).length && !Object.keys(s.cuts || {}).length)
        return;
      if (!s.cards) return;
      var shared = s.cards.filter(function (k) {
        return newSet[k];
      }).length;
      var size = Math.max(s.cards.length, (newKeys || []).length);
      var overlap = size ? shared / size : 0;
      if (overlap < min) return;
      var cand = { key: e.key, state: s, overlap: overlap };
      if (
        !best ||
        overlap > best.overlap ||
        (overlap === best.overlap && (s.updated || 0) > (best.state.updated || 0))
      )
        best = cand;
    });
    return best;
  };

  /**
   * Cuts still to make: drops cuts for cards no longer in the deck (done in
   * Moxfield) and caps each at the copies the deck has.
   * `cards`: parsed export lines.
   */
  CS.liveCuts = function (cuts, cards) {
    var have = {};
    var label = {};
    (cards || []).forEach(function (c) {
      if (c.side) return;
      var k = CS.nameKey(c.name);
      have[k] = (have[k] || 0) + (c.qty || 1);
      if (!label[k]) label[k] = c.name;
    });
    var out = {};
    Object.keys(cuts || {}).forEach(function (name) {
      var k = CS.nameKey(name);
      if (!have[k]) return;
      var n = Math.min(cuts[name], have[k]);
      if (n >= 1) out[label[k]] = (out[label[k]] || 0) + n;
    });
    Object.keys(out).forEach(function (n) {
      out[n] = Math.min(out[n], have[CS.nameKey(n)]);
    });
    return out;
  };

  /**
   * A carried-over save made fit for the new paste: the new card list, cuts
   * trimmed to what's still in the deck, and the cards that left the deck
   * added to `removed` (cards back in the deck come off it). Swipes stay
   * as they were.
   */
  CS.carryOver = function (state, newKeys, cards, now) {
    var s = copyState(state);
    var keys = (newKeys || []).slice();
    var inNew = {};
    keys.forEach(function (k) {
      inNew[k] = true;
    });
    var removed = {};
    s.removed.forEach(function (k) {
      if (!inNew[k]) removed[k] = true;
    });
    (s.cards || []).forEach(function (k) {
      if (!inNew[k]) removed[k] = true;
    });
    s.removed = Object.keys(removed).sort();
    s.cards = keys;
    s.cuts = CS.liveCuts(s.cuts, cards);
    s.updated = now || s.updated;
    return s;
  };

  /** Cuts one more copy of a deck card (up to `max` copies). Returns a new state. */
  CS.cutOne = function (state, name, max, now) {
    var s = copyState(state);
    var cur = Object.prototype.hasOwnProperty.call(s.cuts, name) ? s.cuts[name] : 0;
    var cap = typeof max === "number" && max >= 1 ? max : 1;
    if (cur < cap) s.cuts[name] = cur + 1;
    s.updated = now || s.updated;
    return s;
  };

  /** Takes back one cut copy. Returns a new state. */
  CS.uncutOne = function (state, name, now) {
    var s = copyState(state);
    if (Object.prototype.hasOwnProperty.call(s.cuts, name)) {
      if (s.cuts[name] > 1) s.cuts[name] -= 1;
      else delete s.cuts[name];
    }
    s.updated = now || s.updated;
    return s;
  };

  /** Number of cut copies in all. */
  CS.cutCount = function (cuts) {
    return Object.keys(cuts || {}).reduce(function (a, n) {
      return a + cuts[n];
    }, 0);
  };

  /**
   * Splits Added cards into picks still to add, picks already in the deck
   * (added in Moxfield and pasted back), and picks that were in the deck and
   * were cut from it since (`removed`: name keys from the save).
   * `nameOf(id)` gives a card's name or null while it loads; unknown names
   * count as still to add.
   */
  CS.splitAdded = function (ids, nameOf, deckNames, removed) {
    var gone = {};
    (removed || []).forEach(function (k) {
      gone[k] = true;
    });
    var out = { pending: [], inDeck: [], gone: [] };
    (ids || []).forEach(function (id) {
      var n = nameOf(id);
      var k = n ? CS.nameKey(n) : null;
      if (k && deckNames[k] === true) out.inDeck.push(id);
      else if (k && gone[k]) out.gone.push(id);
      else out.pending.push(id);
    });
    return out;
  };

  /** Copies in the deck: every card line's count added up (sideboard and the like left out). */
  CS.deckSize = function (cards) {
    return (cards || []).reduce(function (a, c) {
      return c.side ? a : a + (c.qty || 1);
    }, 0);
  };

  /**
   * The whole deck with the changes made, for Moxfield's Bulk Edit (which
   * replaces the list): the export's own lines kept as they are (printings,
   * foil marks, section headers), cut copies taken off the main list, and
   * one "1 Card Name" line per pick right after the main list's last card
   * (before a sideboard or maybeboard section, if there is one).
   * Cycle 47: `basics` ({name: n}, a build's basic lands from Fill) follow the picks as "N Name" lines, so the
   * export's own lines stay as they are.
   * `byName`: line numbers whose set and number are some other card (CS.matchCollection's `other`). Those lines are
   * copied by name only, so the next app can't load the wrong card.
   */
  CS.updatedDeckText = function (exportText, cuts, pickNames, basics, byName) {
    var more = {};
    Object.keys(basics || {}).forEach(function (n) {
      if (basics[n] > 0 && CS.isBasicLand(n)) more[CS.nameKey(n)] = { name: n, n: Math.floor(basics[n]) };
    });
    var left = {};
    Object.keys(cuts || {}).forEach(function (n) {
      var k = CS.nameKey(n);
      left[k] = (left[k] || 0) + cuts[n];
    });
    var lines = [];
    var side = false;
    var lastMain = -1; // index in `lines` of the main list's last card line
    String(exportText || "")
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/)
      .forEach(function (raw, i) {
        var line = raw.replace(MARKERS, "").trim();
        var m = line && line.indexOf("//") !== 0 ? CARD_LINE.exec(line) : null;
        if (m && m[3] && (byName || []).indexOf(i + 1) !== -1) {
          var from = raw.lastIndexOf("(" + m[3] + ")");
          var to = raw.indexOf(m[4], from + m[3].length + 2) + m[4].length;
          raw = raw.slice(0, from).replace(/\s+$/, "") + raw.slice(to);
        }
        if (!m) {
          var bare = line.replace(/:$/, "").trim();
          if (line && (/:$/.test(line) || SECTION_WORDS.test(bare)))
            side = SIDE_WORDS.test(bare);
          lines.push(raw);
          return;
        }
        if (side) {
          lines.push(raw);
          return;
        }
        var k = CS.nameKey(m[2]);
        var qty = parseInt(m[1], 10);
        var take = Math.min(left[k] || 0, qty);
        if (take) left[k] -= take;
        if (qty - take > 0) {
          lines.push(take ? raw.replace(/^(\s*)\d+/, "$1" + (qty - take)) : raw);
          lastMain = lines.length - 1;
        }
      });
    var picks = CS.copyOutText(pickNames || []);
    var extra = Object.keys(more).map(function (k) {
      return more[k].n + " " + more[k].name;
    });
    if (extra.length) picks = (picks ? picks + "\n" : "") + extra.join("\n");
    if (picks) {
      var at = lastMain + 1;
      if (lastMain === -1) {
        at = lines.length; // no main card left: after everything
        while (at > 0 && !lines[at - 1].trim()) at--;
      }
      lines = lines.slice(0, at).concat(picks.split("\n"), lines.slice(at));
    }
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return lines.join("\n");
  };

  /**
   * The same deck text with its commander, or both partners, on the first lines, so a pasted copy says who leads.
   * It adds no heading, because a deck site may not accept one. A Commander heading already in the text keeps its
   * place and gets these names. Every line stays as written; only the order changes.
   */
  CS.commanderFirst = function (text, names) {
    var lines = String(text || "").split(/\r?\n/);
    var main = CS.parseExport(text).cards.filter(function (c) { return !c.side; });
    var team = (names || []).map(function (n) {
      return main.filter(function (c) { return CS.nameKey(c.name) === CS.nameKey(n); })[0];
    });
    if (!team.length || team.some(function (c) { return !c; })) return String(text || "");
    var headed = main.filter(function (c) { return c.cmdSection; });
    // With no later heading every card reads as headed. Then only the first lines name the commander.
    var out = headed.length > 2 ? [] : headed.filter(function (c) { return team.indexOf(c) === -1; });
    var start = (headed[0] || main[0]).lineNo - 1;
    var rest = main.filter(function (c) { return headed.indexOf(c) === -1; });
    var end = (rest.length ? rest : main).slice(-1)[0].lineNo - 1;
    var text1 = function (c) { return lines[c.lineNo - 1]; };
    var moved = team.concat(out).map(function (c) { return c.lineNo - 1; });
    var result = [];
    lines.forEach(function (line, i) {
      if (i === start) result = result.concat(team.map(text1));
      if (moved.indexOf(i) === -1) result.push(line);
      if (i === end) result = result.concat(out.map(text1));
    });
    return result.join("\n");
  };

  /** True when two lists hold the same lines in the same sections. Order and a Commander heading don't matter. */
  CS.sameList = function (a, b) {
    function lines(text) {
      var raw = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/), read = CS.parseExport(text);
      return read.cards.map(function (c) { return (c.side ? "side " : "main ") + raw[c.lineNo - 1].trim(); })
        .concat(read.unread.map(function (u) { return "unread " + u.text.trim(); })).sort().join("\n");
    }
    return lines(a) === lines(b);
  };

  // ---------------------------------------------------------------- cycle 93: places, counts and lists

  /**
   * Cycle 93: the deck's next step, from a count shaped like the page's deckTotals() ({total, picks, cuts, basics}).
   * Returns {over, label, action}; `over` is total - 100 (negative under 100). Over 100: "Cut N" and "cut". Under
   * 100: "Add N" and "add". At 100: "Done" once anything changed (picks, cuts or a build's basic lands), "At 100" for
   * a pasted list left as it is; both copy the whole deck ("copy").
   */
  CS.deckStep = function (t) {
    var total = t && typeof t.total === "number" && isFinite(t.total) ? Math.round(t.total) : 0;
    var over = total - 100;
    if (over > 0) return { over: over, label: "Cut " + over, action: "cut" };
    if (over < 0) return { over: over, label: "Add " + (100 - total), action: "add" };
    var changed = !!t && ((t.picks || 0) > 0 || (t.cuts || 0) > 0 || (t.basics || 0) > 0);
    return { over: 0, label: changed ? "Done" : "At 100", action: "copy" };
  };

  /**
   * Cycle 93: the Cut Cards title. `over`: cards over 100 (CS.deckStep's `over`). Cut Cards only cuts back to
   * 100, so at or under 100 it says so: "At 100", or "N under 100", then "nothing to cut".
   */
  CS.cutTitle = function (over) {
    var n = typeof over === "number" && isFinite(over) ? Math.round(over) : 0;
    if (n > 0) return "Cut to 100" + CS.DOT + n + " to go";
    return (n === 0 ? "At 100" : -n + " under 100") + CS.DOT + "nothing to cut";
  };

  /** Browse taxonomy shared by the list sheet and the desktop list rail. */
  CS.LIST_GROUP_HEADS = ["Best for Your Deck", "Card Role", "Card Type", "Theme", "Discovery"];
  CS.listGroups = function (piles, bestKey) {
    var best = typeof bestKey === "function" ? bestKey() : bestKey;
    var have = {};
    var order = [];
    (piles || []).forEach(function (p) {
      var k = p && typeof p === "object" ? p.key : p;
      if (typeof k !== "string" || !k || have[k] || (p && p.group === "internal")) return;
      have[k] = p && typeof p === "object" ? p : { key: k };
      order.push(k);
    });
    var placed = {};
    var take = function (keys) {
      var out = [];
      keys.forEach(function (k) {
        if (have[k] && !placed[k]) {
          placed[k] = true;
          out.push(k);
        }
      });
      return out;
    };
    var heads = CS.LIST_GROUP_HEADS;
    var roles = CS.ROLES.filter(function (role) { return role.key !== "haste"; })
      .map(function (role) { return "role:" + role.key; });
    var groups = [
      { id: "ideas", head: heads[0], keys: take([best || "fit", "fills", "fit", "build"]) },
      { id: "role", head: heads[1], keys: take(roles.concat(["closers"])) },
      { id: "type", head: heads[2], keys: take(CS.BROWSE_TYPES.map(function (type) { return "type:" + type; })) },
      { id: "theme", head: heads[3], keys: take(order.filter(function (k) { return k !== "theme:combo" && k.startsWith("theme:"); })) },
      { id: "discovery", head: heads[4], keys: take(["best", "any", "radar", "other", "combos", "theme:combo", "power", "role:haste"]) },
    ];
    order.forEach(function (k) {
      if (placed[k]) return;
      placed[k] = true;
      var g = have[k].group;
      groups[g === "role" || k.startsWith("role:") ? 1 : g === "type" ? 2 : g === "theme" ? 3 : 4].keys.push(k);
    });
    return groups.filter(function (g) {
      return g.keys.length > 0;
    });
  };

  /**
   * Cycle 93: the number on the Filters button: the card types picked, plus one for Hide Game Changers outside a
   * build (in a build the bracket decides that, so it isn't a filter there). `settings`: the cs:settings shape.
   */
  CS.filterCount = function (settings, isBuild) {
    var s = settings || {};
    var n = Array.isArray(s.types) ? s.types.length : 0;
    return n + (s.hideGameChangers && !isBuild ? 1 : 0);
  };

  /**
   * Cycle 93: the deck's names as it stands, for what the page shows (live combos): a copy of the pasted list's name
   * set (`deckNames`: CS.deckNameSet or CS.matchedNameSet, {name key: true}) less every export line whose copies
   * are all cut, plus each pick still to add. `exportNames`: the export's lines ([{name, qty, side, alt}], as
   * CS.parseExport gives them; a bare name is one copy; `alt` is the other spelling of the same card, Scryfall's
   * name for a flavor-name printing, dropped with it). Sideboard lines are skipped. `cuts`: {name: copies} as
   * saved; a cut under either spelling, full name or front face, counts. `pendingNames`: the picks' names. Nothing
   * passed in is changed. Returns {name key: true}.
   */
  CS.liveNameSet = function (deckNames, exportNames, cuts, pendingNames) {
    var out = {};
    Object.keys(deckNames || {}).forEach(function (k) {
      if (deckNames[k] === true) out[k] = true;
    });
    var cutN = {};
    Object.keys(cuts || {}).forEach(function (n) {
      var c = cuts[n];
      if (typeof c !== "number" || !(c > 0)) return;
      var k = CS.nameKey(n);
      cutN[k] = (cutN[k] || 0) + c;
    });
    var copies = {};
    var also = {};
    (exportNames || []).forEach(function (l) {
      var line = typeof l === "string" ? { name: l } : l;
      if (!line || typeof line.name !== "string" || !line.name.trim() || line.side) return;
      var k = CS.nameKey(line.name);
      copies[k] = (copies[k] || 0) + (typeof line.qty === "number" && line.qty > 0 ? line.qty : 1);
      if (typeof line.alt === "string" && line.alt.trim()) {
        var a = CS.nameKey(line.alt);
        if (a !== k) (also[k] = also[k] || {})[a] = true;
      }
    });
    Object.keys(copies).forEach(function (k) {
      var alts = Object.keys(also[k] || {});
      var cut = (cutN[k] || 0) + alts.reduce(function (n, a) {
        return n + (cutN[a] || 0);
      }, 0);
      if (cut < copies[k]) return;
      delete out[k];
      alts.forEach(function (a) {
        delete out[a];
      });
    });
    (pendingNames || []).forEach(function (n) {
      if (typeof n === "string" && n.trim()) out[CS.nameKey(n)] = true;
    });
    return out;
  };

  // ---------------------------------------------------------------- storage

  var PREFIX = "cs:";

  /**
   * Saved data, under "cs:" keys only. Every read and write is wrapped, so
   * the page keeps working when storage is missing, full or blocked.
   * Pass a storage object (tests), or leave it out to use localStorage.
   * `ok` says whether saving is working, so the page can say so.
   */
  CS.makeStore = function (backend) {
    var s = backend;
    if (s === undefined) {
      try {
        s = root.localStorage;
      } catch (e) {
        s = null;
      }
    }
    var store = { ok: !!s };
    store.get = function (key, fallback) {
      if (!s) return fallback;
      try {
        var raw = s.getItem(PREFIX + key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    };
    store.set = function (key, value) {
      if (!s) return false;
      try {
        s.setItem(PREFIX + key, JSON.stringify(value));
        store.ok = true;
        return true;
      } catch (e) {
        store.ok = false;
        return false;
      }
    };
    /** Every cs: key in storage, without the prefix ([] if storage can't be listed). */
    store.keys = function () {
      if (!s) return [];
      try {
        var out = [];
        for (var i = 0; i < s.length; i++) {
          var k = s.key(i);
          if (typeof k === "string" && k.indexOf(PREFIX) === 0)
            out.push(k.slice(PREFIX.length));
        }
        return out;
      } catch (e) {
        return [];
      }
    };
    store.remove = function (key) {
      if (!s) return false;
      try {
        s.removeItem(PREFIX + key);
        return true;
      } catch (e) {
        return false;
      }
    };
    return store;
  };

  /** A deck's v2 save, or null. */
  CS.readDeckState = function (store, deckId) {
    return CS.migrateDeckState(store.get(CS.deckKey(deckId), null));
  };

  /**
   * Loads a deck's saved swipes: its v2 save, else its v1 save converted
   * (the v1 save is left where it is), else a fresh state.
   */
  CS.loadDeckState = function (store, deckId, commanderName) {
    return (
      CS.readDeckState(store, deckId) ||
      CS.migrateDeckState(store.get(CS.oldDeckKey(deckId), null)) ||
      CS.newDeckState(commanderName)
    );
  };

  CS.saveDeckState = function (store, deckId, state) {
    return store.set(CS.deckKey(deckId), state);
  };

  /** Saved v2 decks for one commander: [{key, state}] (unreadable saves left out). */
  CS.savedDecksFor = function (store, slug) {
    var prefix = CS.deckKey(slug + "-");
    return store
      .keys()
      .filter(function (k) {
        return k.indexOf(prefix) === 0;
      })
      .map(function (k) {
        return { key: k, state: CS.migrateDeckState(store.get(k, null)) };
      })
      .filter(function (e) {
        return e.state;
      });
  };

  // ---------------------------------------------------------- cut mode (cycle 35)

  /**
   * Cycle 35: swipe through the deck's own cards
   * to cut. Cards kept on purpose are saved per commander under
   * cs:keep:<commander slug> as {v: 1, kept: {name key: {name, why, idea, at}},
   * updated}, so a kept card stays kept after the list is edited in Moxfield.
   */
  CS.KEEP_MAX = 500;
  CS.KEEP_WHYS = ["combo", "table", "pet", "better"];
  CS.KEEP_WHY_WORDS = {
    combo: "Combo piece",
    table: "For my table",
    pet: "Pet card",
    better: "Better than it looks",
  };
  CS.DEAL_EXTRAS = 15;

  CS.keepKey = function (commanderName) {
    return "keep:" + CS.commanderSlug(commanderName);
  };

  CS.emptyKeep = function () {
    return { v: 1, kept: {}, updated: 0 };
  };

  /**
   * Checks a keep save. A bad save comes back null (read as empty). A save
   * from a newer version comes back {v, newer: true, kept: {}}: the page
   * leaves it alone and never writes over it.
   */
  CS.cleanKeep = function (saved) {
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return null;
    if (typeof saved.v === "number" && saved.v > 1)
      return { v: saved.v, newer: true, kept: {}, updated: 0 };
    if (saved.v !== 1 || !saved.kept || typeof saved.kept !== "object" || Array.isArray(saved.kept))
      return null;
    var out = CS.emptyKeep();
    Object.keys(saved.kept).forEach(function (k) {
      var e = saved.kept[k];
      if (!e || typeof e !== "object" || typeof e.name !== "string" || !e.name) return;
      var key = CS.nameKey(e.name);
      if (key !== k && storageKey(e.name) !== k) return;
      if (out.kept[key] && out.kept[key].at > (e.at || 0)) return;
      out.kept[key] = {
        name: e.name,
        why: CS.KEEP_WHYS.indexOf(e.why) !== -1 ? e.why : null,
        idea: e.idea === true,
        at: typeof e.at === "number" ? e.at : 0,
      };
    });
    out.updated = typeof saved.updated === "number" ? saved.updated : 0;
    var keys = Object.keys(out.kept);
    if (keys.length > CS.KEEP_MAX) {
      // review N4: an oversize save keeps its newest cards
      keys.sort(function (a, b) {
        return out.kept[b].at - out.kept[a].at || (a < b ? -1 : 1);
      });
      keys.slice(CS.KEEP_MAX).forEach(function (x) {
        delete out.kept[x];
      });
    }
    return out;
  };

  function copyKeep(keep) {
    var src = keep && !keep.newer ? keep : CS.emptyKeep();
    var out = { v: 1, kept: {}, updated: src.updated || 0 };
    Object.keys(src.kept || {}).forEach(function (k) {
      var e = src.kept[k];
      out.kept[k] = { name: e.name, why: e.why || null, idea: !!e.idea, at: e.at || 0 };
    });
    return out;
  }

  /** Marks a deck card as kept. Only the newest CS.KEEP_MAX cards are kept. */
  CS.keepCard = function (keep, name, idea, now) {
    var out = copyKeep(keep);
    var k = CS.nameKey(name);
    var old = out.kept[k];
    out.kept[k] = { name: name, why: old ? old.why : null, idea: !!idea, at: now || 0 };
    var keys = Object.keys(out.kept);
    if (keys.length > CS.KEEP_MAX) {
      keys.sort(function (a, b) {
        return out.kept[b].at - out.kept[a].at || (a < b ? -1 : 1);
      });
      keys.slice(CS.KEEP_MAX).forEach(function (x) {
        delete out.kept[x];
      });
    }
    out.updated = now || out.updated;
    return out;
  };

  CS.unkeepCard = function (keep, name, now) {
    var out = copyKeep(keep);
    delete out.kept[CS.nameKey(name)];
    out.updated = now || out.updated;
    return out;
  };

  /** Sets (or clears, with null) why a kept card stays. */
  CS.keepWhy = function (keep, name, why, now) {
    var out = copyKeep(keep);
    var e = out.kept[CS.nameKey(name)];
    if (!e) return out;
    e.why = CS.KEEP_WHYS.indexOf(why) !== -1 ? why : null;
    out.updated = now || out.updated;
    return out;
  };

  /**
   * The cut deal: the deck's own cards, one at a time. The app's cut ideas
   * first (in their order), then the CS.DEAL_EXTRAS weakest other cards.
   * Left out of the extras: lands, role cards the deck is short on (locked),
   * strong role cards (staple), and the cut ideas.
   * `ideas`: CS.cutSuggestions result. `pool`: CS.cutCandidates worked out
   * WITHOUT the cuts, so cutting a card doesn't deal a new weak card in its
   * place (review Should 4). `o`: {cuts, kept (keep.kept), later (name keys
   * sent to the back this visit, in order), extras, over}.
   * Cycle 43: `over` (how many cards the deck is over 100): while it's over, every weak card is dealt, then the rest
   * of the deck (role cards it's short on, staples, lands), weakest first, so cut mode can get it back to 100.
   * Returns [{id, name, kind: "idea" | "weak", reasons, stays, x}].
   */
  CS.cutDeal = function (ideas, pool, o) {
    o = o || {};
    var cuts = o.cuts || {};
    var kept = o.kept || {};
    var cutKeys = {};
    Object.keys(cuts).forEach(function (n) {
      if (cuts[n] > 0) cutKeys[CS.nameKey(n)] = true;
    });
    var seen = {};
    var out = [];
    (ideas || []).forEach(function (x) {
      var k = CS.nameKey(x.name);
      seen[k] = true;
      if (cutKeys[k] || kept[k]) return;
      out.push({ id: x.id, name: x.name, kind: "idea", reasons: x.reasons || [], stays: CS.whyStay(x), x: x });
    });
    var over = typeof o.over === "number" && o.over > 0;
    var weakFirst = function (a, b) {
      // cycle 84: the cut order (the cut score itself without the commander's table)
      return (typeof b.order === "number" ? b.order : b.cut) - (typeof a.order === "number" ? a.order : a.cut) || b.cut - a.cut || (a.name < b.name ? -1 : 1);
    };
    var dealN = typeof o.extras === "number" ? o.extras : CS.DEAL_EXTRAS;
    // cycle 44 (tester run: Goblin Rabblemaster, tie-in 92, dealt as "among the lowest in the deck"): a card the deck
    // clearly wants (the bar cut ideas use: tie-in 75+ or keep 0.7+), an engine piece or a finisher isn't one of the
    // weakest others; it comes only to get back to 100
    // cycle 45 (EDHREC tester run): nor a Voltron piece (Azula), fuel (Teval: Entomb) or a cheap card in fast combo
    var wanted = CS.cutWanted; // cycle 84: shared with the back-to-100 fill
    var plain = (pool || []).filter(function (x) {
      return !x.land && !x.locked && !x.staple && !seen[CS.nameKey(x.name)];
    });
    var weak = plain.filter(function (x) {
      return !wanted(x);
    }).sort(weakFirst);
    var normalN = Math.min(weak.length, dealN);
    var extras = over ? weak : weak.slice(0, dealN);
    if (over)
      // cycle 43: still over 100, so the rest of the deck too, weakest first (cycle 44: the cards it wants, then role cards and lands)
      extras = extras.concat(
        plain.filter(wanted).sort(weakFirst),
        (pool || [])
          .filter(function (x) {
            return !seen[CS.nameKey(x.name)] && plain.indexOf(x) === -1;
          })
          .sort(weakFirst),
      );
    extras.forEach(function (x, i) {
      var k = CS.nameKey(x.name);
      if (cutKeys[k] || kept[k] || seen[k]) return;
      seen[k] = true;
      var deep = i >= normalN; // cycle 43: dealt only to get back to 100
      out.push({
        id: x.id,
        name: x.name,
        kind: "weak",
        deep: deep,
        reasons: (x.reasons || []).some(function (r) { return !CS.CUT_NOTE_RE.test(r); }) ? x.reasons : [(deep ? "Over 100" + CS.DOT + "next weakest" : "Among the weakest") + CS.DOT + (x.tie < 40 ? "weak fit here" : "weaker card") + (CS.shareTag(x.share, true) ? CS.DOT + CS.shareTag(x.share, true) : "")].concat((x.reasons || []).filter(function (r) { return !(CS.shareTag(x.share, true) && CS.SHARE_NOTE_RE.test(r)); })), // cycle 60: plain tags // cycle 45: a note isn't the reason // cycle 84: what the table says, where it says it
        stays: CS.whyStay(x),
        x: x,
      });
    });
    var later = o.later || [];
    if (!later.length) return out;
    var now = [], back = [];
    out.forEach(function (d) {
      var i = later.indexOf(CS.nameKey(d.name));
      if (i === -1) now.push(d);
      else back.push({ i: i, d: d });
    });
    back.sort(function (a, b) {
      return a.i - b.i;
    });
    return now.concat(
      back.map(function (b) {
        return b.d;
      }),
    );
  };

  /** Up to 3 reasons a cut candidate might stay (CS.cutCandidates fields). */
  CS.whyStay = function (x) {
    var out = [];
    if (!x) return out;
    // cycle 84: with the commander's table, its share of the commander's decks (the page's number where that is higher)
    var played = typeof x.share === "number" ? x.share : x.inc;
    // cycle 78 (say the card's functions, not percentages): what it does here first, as one tag line
    if (x.fnList && x.fnList.length) {
      var line = CS.functionLine(x.fnList, 3);
      out.push(line.charAt(0).toUpperCase() + line.slice(1));
      if (x.engine && x.planJob !== "fuel" && !x.fnList.some(function (f) {
        return f.key === "fuel";
      })) out.push("Works with your commander");
      if (typeof x.tie === "number" && x.tie >= 50) out.push("Tie-in " + x.tie);
      if (typeof x.strength === "number" && x.strength >= 60) out.push("Strength " + x.strength);
      if (CS.shareTag(played) === "popular with this commander") out.push("Popular with this commander"); // cycle 78: no number
      return out.slice(0, 3);
    }
    if (x.planJob === "win") out.push("Finisher");
    else if (x.planJob === "voltron") out.push("Suits up or pumps your commander"); // cycle 48
    else if (x.planJob === "fuel") out.push("Feeds your commander");
    if (x.engine && x.planJob !== "fuel") out.push("Works with your commander");
    if (x.roles && x.roles.length) {
      var words = x.roles.map(function (r) {
        var found = CS.SYN_ROLES.filter(function (s) {
          return s.key === r;
        })[0];
        return found ? found.label.toLowerCase() : r;
      });
      out.push("Role: " + words.join(", "));
    }
    if (typeof x.tie === "number" && x.tie >= 50) out.push("Tie-in " + x.tie);
    if (typeof x.strength === "number" && x.strength >= 60) out.push("Strength " + x.strength);
    if (CS.shareTag(played) === "popular with this commander") out.push("Popular with this commander"); // cycle 78: was "In X% of ..."
    return out.slice(0, 3);
  };

  /** Keep notes to paste to Claude: the cut ideas kept, with the reasons given. */
  CS.keepNotes = function (keep, commanderName) {
    var k = keep && !keep.newer ? keep.kept : {};
    var lines = Object.keys(k)
      .filter(function (n) {
        return k[n].idea;
      })
      .sort(function (a, b) {
        return k[a].at - k[b].at || (a < b ? -1 : 1);
      })
      .map(function (n) {
        var e = k[n];
        return "- " + e.name + ": " + (e.why ? CS.KEEP_WHY_WORDS[e.why] : "no reason given");
      });
    if (!lines.length) return "";
    return ["Command Craft keep notes for " + commanderName + " (cut ideas I kept):"].concat(lines).join("\n");
  };

  // ---------------------------------------------------------- start over (cycle 30)

  /**
   * What Start over would clear for the deck on screen (picks 3A and
   * 6A): this deck's save (v2, and its v1 save if it has one) plus every
   * other save for the same commander that would carry into this list
   * (the carry-over rule: 60%+ of cards shared, not empty). Another deck
   * with the same commander shares less than that and is left alone.
   * `keys`: CS.deckKeys of the deck on screen; `state`: its swipes now.
   * Returns {deckId, keys: [storage keys], counts: {add, maybe, skip, cuts}}.
   */
  CS.startOverPlan = function (store, slug, deckId, keys, state) {
    var out = [];
    var own = [CS.deckKey(deckId), CS.oldDeckKey(deckId)];
    own.forEach(function (k) {
      if (store.get(k, null) != null) out.push(k);
    });
    var newSet = {};
    (keys || []).forEach(function (k) {
      newSet[k] = true;
    });
    var prefix = CS.deckKey(slug + "-");
    // cycle 47 (review M1): a build from the commander search has no earlier versions; its Start over clears its own save only
    if (!/^build-/.test(String(deckId)))
    CS.savedDecksFor(store, slug).forEach(function (e) {
      if (out.indexOf(e.key) !== -1) return;
      if (!/^[0-9a-f]{8}$/.test(e.key.slice(prefix.length))) return; // another commander's slug
      var s = e.state;
      if (!s.cards) return; // v1: never carried
      if (!Object.keys(s.decisions).length && !Object.keys(s.cuts || {}).length)
        return;
      var shared = s.cards.filter(function (k) {
        return newSet[k];
      }).length;
      var size = Math.max(s.cards.length, (keys || []).length);
      if (size && shared / size >= CARRY_MIN) out.push(e.key);
    });
    var counts = { add: 0, maybe: 0, skip: 0, cuts: 0 };
    var d = (state && state.decisions) || {};
    Object.keys(d).forEach(function (id) {
      if (counts[d[id]] != null) counts[d[id]]++;
    });
    var cuts = (state && state.cuts) || {};
    Object.keys(cuts).forEach(function (n) {
      counts.cuts += cuts[n] || 0;
    });
    return { deckId: String(deckId), keys: out, counts: counts };
  };

  /**
   * Clears the saves in `plan` and returns the copy needed to undo it:
   * {v: 1, deckId, at, saves: {key: saved value}, failed: [keys not removed]}.
   * Nothing is lost until that copy is dropped (the page keeps it for the
   * tab's life). `older`: an undo copy from an earlier Start over on the
   * same deck that wasn't undone; its values win, so one Undo goes all the
   * way back (review Should 1).
   */
  CS.startOver = function (store, plan, deckId, now, older) {
    var prev = CS.checkStartOverBackup(older, deckId);
    var backup = {
      v: 1,
      deckId: String(deckId),
      at: prev ? prev.at : now || 0,
      last: now || 0, // Dec 1 2026: the latest Start over, which the undo window counts from
      saves: {},
      failed: [],
    };
    plan.keys.forEach(function (k) {
      var v = store.get(k, null);
      if (v != null) backup.saves[k] = v;
    });
    Object.keys(backup.saves).forEach(function (k) {
      if (!store.remove(k)) backup.failed.push(k);
    });
    if (prev) {
      Object.keys(prev.saves).forEach(function (k) {
        backup.saves[k] = prev.saves[k];
      });
      if (prev.state) backup.state = prev.state;
    }
    return backup;
  };

  /**
   * Dec 1 2026 (the "You started over" note never went away, since a phone
   * tab is never closed): the note and its Undo last this long after the latest
   * Start over. After that, or after Dismiss, the undo copy is dropped, so a later
   * Start over begins a fresh one.
   */
  CS.START_OVER_UNDO_MS = 30 * 60 * 1000;

  /** Milliseconds left to undo a Start over (0 when it's past or the copy is odd). Copies
   * saved before Dec 1 have no `last`, so their first Start over (`at`) counts. */
  CS.startOverUndoLeft = function (b, now) {
    if (!b || typeof b !== "object") return 0;
    var from = typeof b.last === "number" ? b.last : b.at;
    if (typeof from !== "number" || !isFinite(from)) return 0;
    var left = from + CS.START_OVER_UNDO_MS - (Number(now) || 0);
    if (left <= 0) return 0;
    return Math.min(left, CS.START_OVER_UNDO_MS); // a clock set back can't stretch it
  };

  /** Checks an undo copy from tab storage; null if it can't be used. */
  CS.checkStartOverBackup = function (b, deckId) {
    if (!b || typeof b !== "object" || b.v !== 1) return null;
    if (deckId != null && b.deckId !== String(deckId)) return null;
    if (!b.saves || typeof b.saves !== "object" || Array.isArray(b.saves))
      return null;
    var ok = Object.keys(b.saves).every(function (k) {
      return /^deck2?:/.test(k);
    });
    return ok ? b : null;
  };

  /**
   * Puts the cleared saves back. Swipes made since the start over on this
   * deck are replaced by the old ones. Returns true if every save went back.
   */
  CS.undoStartOver = function (store, backup) {
    var b = CS.checkStartOverBackup(backup, null);
    if (!b) return false;
    var all = true;
    Object.keys(b.saves).forEach(function (k) {
      if (!store.set(k, b.saves[k])) all = false;
    });
    return all;
  };

  /** Loads the filters, falling back to defaults for anything missing or odd. */
  CS.loadSettings = function (store) {
    var d = CS.defaultSettings();
    var s = store.get("settings", null);
    if (!s || typeof s !== "object" || s.v !== 1) return d;
    return {
      v: 1,
      hideGameChangers:
        typeof s.hideGameChangers === "boolean"
          ? s.hideGameChangers
          : d.hideGameChangers,
      maxPrice:
        typeof s.maxPrice === "number" && s.maxPrice >= 0 ? s.maxPrice : null,
      types: CS.normalizeTypes(s.types),
    };
  };

  CS.saveSettings = function (store, settings) {
    return store.set("settings", settings);
  };

  // ---------------------------------------------------------------- deck builder (cycle 47)

  /*
   * Cycle 47 (Nov 29 and Dec 4: deck building from a commander, not just tuning a
   * finished deck). A pasted list under 90 cards, or one started from the commander search, is a build: its picks
   * count as part of the deck when it's read, a meter shows what it's short on, a "For your build" pile follows the
   * biggest gap, and Fill the rest can finish it inside a chosen bracket. Each build keeps a small record under
   * cs:build:<deck id> (CS.cleanBuild).
   */
  CS.BUILD_UNDER = 90;
  CS.BUILD_SIZE = 100;

  /** True when a parsed export's cards (CS.parseExport().cards) are few enough to be a build, not a deck to tune. */
  CS.isBuildList = function (cards) {
    return CS.deckSize(cards) < CS.BUILD_UNDER;
  };

  /**
   * Wizards' Commander Brackets (beta) as of the Dec 14 2026 update (cycle 92), as the builder and the deck's Bracket
   * row keep to them: Game Changers allowed (gc), how many of them may be Permanent Fast Mana (fast, CS.GC_FAST),
   * whether mass land denial is in (mld), how many extra-turn cards (extra: brackets 1-3 say no intent to take more
   * than one, so one card), and whether two-card combos are in (combo2: out of brackets 1-3 at any turn). setup: the
   * turns of setup Wizards expects (0: no expectation). Brackets 1 and 2 have the same card limits; Exhibition is
   * about the deck's intent. Tutors have no limit. Old 4 (Optimized) and 5 (cEDH) are 5 (Unlimited) now; High-Power
   * is new, from the top of old 3.
   */
  CS.BRACKETS = [
    { n: 1, name: "Exhibition", gc: 0, fast: 0, mld: false, extra: 1, combo2: false, setup: 9 },
    { n: 2, name: "Battlecruiser", gc: 0, fast: 0, mld: false, extra: 1, combo2: false, setup: 8 },
    { n: 3, name: "Clash", gc: 3, fast: 0, mld: false, extra: 1, combo2: false, setup: 7 },
    { n: 4, name: "High-Power", gc: 6, fast: 3, mld: false, extra: 99, combo2: true, setup: 5 },
    { n: 5, name: "Unlimited", gc: 99, fast: 99, mld: true, extra: 99, combo2: true, setup: 0 },
  ];
  CS.BUILD_BRACKET = 3; // Clash: where most LGS tables sit (the synergy research's "lgs-friendly" preset)
  /**
   * Cycle 92: Wizards' Permanent Fast Mana Game Changers (Dec 14 2026): none in Clash, three at most in High-Power.
   * Scryfall flags Game Changers (slim.gameChanger) but not this group, so it is named here.
   */
  CS.GC_FAST = [
    "Ancient Tomb",
    "Chrome Mox",
    "Gaea's Cradle",
    "Gemstone Caverns",
    "Grim Monolith",
    "Lion's Eye Diamond",
    "Mana Vault",
    "Mishra's Workshop",
    "Mox Amber",
    "Mox Diamond",
    "Mox Opal",
    "Serra's Sanctum",
  ];
  // Wizards, Commander Brackets beta update, Dec 14 2026. Some saved
  // Scryfall records predate the additions and four removals. Reconcile
  // bracket checks, badges and filters without rewriting saved card data.
  CS.GC_GROUPS = {
    "Disruption": [
      "Aura Shards",
      "Braids, Cabal Minion",
      "Cyclonic Rift",
      "Drannith Magistrate",
      "Farewell",
      "Fierce Guardianship",
      "Force of Will",
      "Glacial Chasm",
      "Grand Arbiter Augustin IV",
      "Humility",
      "Narset, Parter of Veils",
      "Notion Thief",
      "Opposition Agent",
      "Orcish Bowmasters",
      "Teferi's Protection",
      "Tergrid, God of Fright",
      "The Tabernacle at Pendrell Vale"
    ],
    "Tutors": [
      "Crop Rotation",
      "Demonic Consultation",
      "Demonic Tutor",
      "Enlightened Tutor",
      "Entomb",
      "Gamble",
      "Gifts Ungiven",
      "Imperial Seal",
      "Intuition",
      "Mystical Tutor",
      "Natural Order",
      "Survival of the Fittest",
      "Tainted Pact",
      "Vampiric Tutor",
      "Worldly Tutor"
    ],
    "Resource Advantage": [
      "Bolas's Citadel",
      "Field of the Dead",
      "Griselbrand",
      "Jeska's Will",
      "Mana Drain",
      "Necropotence",
      "Rhystic Study",
      "Seedborn Muse",
      "Smothering Tithe",
      "Sylvan Primordial",
      "The One Ring"
    ],
    "Permanent Fast Mana": CS.GC_FAST,
    "Combo Pieces": [
      "Ad Nauseam",
      "Displacer Kitten",
      "Thassa's Oracle",
      "Underworld Breach"
    ]
  };
  var GC_K=Object.create(null);
  Object.keys(CS.GC_GROUPS).forEach(function (g) {
    CS.GC_GROUPS[g].forEach(function (name) {GC_K[CS.nameKey(name)]=true;});
  });
  ["Biorhythm","Coalition Victory","Consecrated Sphinx","Panoptic Mirror"].forEach(function (name) {
    GC_K[CS.nameKey(name)]=false;
  });
  CS.gameChangerFlag = function (card) {
    var key=CS.nameKey(card.name || "");
    return GC_K[key]==null ? card.gameChanger===true : GC_K[key];
  };
  var FAST_K = {};
  CS.GC_FAST.forEach(function (n) {
    FAST_K[CS.nameKey(n)] = true;
  });
  CS.bracketRules = function (n) {
    var k = parseInt(n, 10);
    if (!(k >= 1 && k <= 5)) k = CS.BUILD_BRACKET;
    return CS.BRACKETS[k - 1];
  };

  // mass land denial: Armageddon, Jokulhaups, Decree of Annihilation, Sunder, Wildfire, Cataclysm, Blood Moon,
  // Back to Basics, Rising Waters, Winter Orb, Static Orb, Stasis
  var MLD_RE =
    /\b(destroy|exile) all (other )?(nonbasic )?lands\b|\b(destroy|exile) all [a-z, ]*\band (nonbasic )?lands\b|\b(destroy|exile) all permanents\b|\breturn all lands\b|\beach player sacrifices (all|half|x|two|three|four|five|six|seven|\d+) (of the )?lands\b|\bsacrifices all other permanents\b|\bnonbasic lands are (plains|islands|swamps|mountains|forests)\b|(^|\n|\. )(nonbasic )?lands don't untap\b|\bplayers can't untap more than\b|\bplayers skip their untap steps\b/;
  var EXTRA_TURN_RE = /\btakes? an extra turn\b|\bextra turn after this one\b/;
  var FLAG_CACHE = {};
  /**
   * Cycle 47: what a card means for a bracket: {gc: a Game Changer, fast: one of the fast-mana Game Changers (cycle
   * 92, CS.GC_FAST; a Game Changer too), mld: mass land denial, extra: an extra-turn
   * card}. Reads every face's text, reminder text left out.
   */
  CS.bracketFlags = function (slim) {
    if (!slim) return { gc: false, fast: false, mld: false, extra: false };
    var key = slim.id ? slim.id + "|" + (slim.name || "") + "|" + (slim.gameChanger === true ? 1 : 0) : null; // cycle 92: the flag too
    if (key && FLAG_CACHE[key]) return FLAG_CACHE[key];
    var t = String((slim.text != null ? slim.text : slim.oracle) || "")
      .toLowerCase()
      .replace(/\([^)]*\)/g, "");
    var fast = !!FAST_K[CS.nameKey(slim.name || "")];
    var out = {
      gc: CS.gameChangerFlag(slim),
      fast: fast,
      mld: MLD_RE.test(t),
      extra: EXTRA_TURN_RE.test(t),
    };
    if (key) FLAG_CACHE[key] = out;
    return out;
  };

  /**
   * Cycle 92: the bracket a deck's cards put it in, by Wizards' Dec 14 2026 rules (CS.BRACKETS), and the fewest cuts
   * that bring it down one. `slims`: the deck as it stands (commanders included); `combos`: CS.deckCombos(...).inDeck
   * or null (a two-card combo counts while both its cards are in `slims`); `cmdKeys`: {nameKey: true} for the
   * commanders, never a cut. Cards can't tell bracket 1 from 2 (the same card limits; Exhibition is the deck's
   * intent), so the lowest it says is 2. Returns {n, name, gc, fast, mld, extra: [names], combos: [[name, name]],
   * drop: {nameKey: the bracket without that one card} for each card whose cut alone lowers it, down: {n, name, count,
   * keys: {nameKey: true} for the cards that count toward it, groups: [{k, of: [names], what}] (cut k of `of`)} or
   * null (at 2, or a commander holds the deck where it is)}.
   */
  CS.deckBracket = function (slims, combos, cmdKeys) {
    var cmd = cmdKeys || {};
    var names = {};
    var flags = {};
    var st = { gc: [], fast: [], mld: [], extra: [], combos: [] };
    (slims || []).forEach(function (s) {
      if (!s || !s.name) return;
      var k = CS.nameKey(s.name);
      if (names[k]) return;
      names[k] = s.name;
      var f = CS.bracketFlags(s);
      flags[k] = f;
      ["gc", "fast", "mld", "extra"].forEach(function (x) {
        if (f[x]) st[x].push(k);
      });
    });
    var pairSeen = {};
    (combos || []).forEach(function (c) {
      if (!CS.isTwoCardCombo(c)) return;
      var ks = c.cards.map(CS.nameKey);
      var sig = ks.slice().sort().join("|");
      if (pairSeen[sig] || !ks.every(function (k) { return names[k]; })) return;
      pairSeen[sig] = true;
      st.combos.push(ks);
    });
    var level = function (cut) {
      var left = function (list) {
        return list.filter(function (k) { return !cut[k]; }).length;
      };
      var combo = st.combos.some(function (ks) {
        return !ks.some(function (k) { return cut[k]; });
      });
      for (var i = 1; i < CS.BRACKETS.length; i++) {
        var r = CS.BRACKETS[i];
        if (left(st.gc) <= r.gc && left(st.fast) <= r.fast && (r.mld || !left(st.mld)) && left(st.extra) <= r.extra && (r.combo2 || !combo)) return r.n;
      }
      return CS.BRACKETS.length;
    };
    // the fewest cuts (greedy) that keep the deck to `r`: two-card combos first (the card in most of them), then land
    // denial, fast mana, Game Changers and extra turns over the limits; null when a commander holds it there
    var cutsTo = function (r) {
      var cut = {};
      var groups = [];
      var count = 0;
      var take = function (k) {
        if (!cut[k]) count++;
        cut[k] = true;
      };
      if (!r.combo2) {
        var open = st.combos.slice();
        while (open.length) {
          var tally = {};
          open.forEach(function (ks) {
            ks.forEach(function (k) {
              if (!cmd[k]) tally[k] = (tally[k] || 0) + 1;
            });
          });
          var best = null;
          Object.keys(tally).forEach(function (k) {
            // most combos broken, then a card that raises the bracket on its own too, then name order
            var sc = tally[k] * 10 + (flags[k].gc || flags[k].mld || flags[k].extra ? 1 : 0);
            if (!best || sc > best.sc || (sc === best.sc && k < best.k)) best = { k: k, sc: sc };
          });
          if (!best) return null; // both pieces are commanders
          var hit = open.filter(function (ks) { return ks.indexOf(best.k) !== -1; });
          take(best.k);
          // the other piece is a choice only when it also does what this cut does for the other limits (review: a Game
          // Changer piece also brings the count down, a plain one doesn't)
          var same = function (k) {
            return ["gc", "fast", "mld", "extra"].every(function (x) {
              return !flags[best.k][x] || flags[k][x];
            });
          };
          groups.push({ k: 1, of: [best.k].concat(hit.length === 1 ? hit[0].filter(function (k) { return k !== best.k && !cmd[k] && !cut[k] && same(k); }) : []), what: "combo" });
          open = open.filter(function (ks) { return ks.indexOf(best.k) === -1; });
        }
      }
      var over = function (list, cap, what) {
        var live = list.filter(function (k) { return !cut[k]; });
        var n = live.length - cap;
        if (n <= 0) return true;
        var free = live.filter(function (k) { return !cmd[k]; });
        if (free.length < n) return false;
        if (n === free.length)
          free.forEach(function (k) {
            take(k);
            groups.push({ k: 1, of: [k], what: what });
          });
        else {
          free.slice(0, n).forEach(take);
          groups.push({ k: n, of: free, what: what });
        }
        return true;
      };
      if (!over(st.mld, r.mld ? 99 : 0, "mld") || !over(st.fast, r.fast, "fast") || !over(st.gc, r.gc, "gc") || !over(st.extra, r.extra, "extra")) return null;
      var keys = {};
      groups.forEach(function (g) {
        g.of.forEach(function (k) {
          keys[k] = true;
        });
        g.of = g.of.map(function (k) {
          return names[k];
        });
      });
      return { n: r.n, name: r.name, count: count, keys: keys, groups: groups };
    };
    var n = level({});
    var drop = {};
    var cands = {};
    st.gc.concat(st.fast, st.mld, st.extra).forEach(function (k) {
      cands[k] = true;
    });
    st.combos.forEach(function (ks) {
      ks.forEach(function (k) {
        cands[k] = true;
      });
    });
    Object.keys(cands).forEach(function (k) {
      if (cmd[k]) return;
      var one = {};
      one[k] = true;
      var m = level(one);
      if (m < n) drop[k] = m;
    });
    var nm = function (list) {
      return list.map(function (k) {
        return names[k];
      });
    };
    return {
      n: n,
      name: CS.bracketRules(n).name,
      gc: nm(st.gc),
      fast: nm(st.fast),
      mld: nm(st.mld),
      extra: nm(st.extra),
      combos: st.combos.map(nm),
      drop: drop,
      down: n > 2 ? cutsTo(CS.bracketRules(n - 1)) : null,
    };
  };

  /**
   * Cycle 92: the deck's bracket as tags joined by CS.DOT. text: the bracket and what puts it there (4 High-Power,
   * 4 Game Changers, fast mana); why: the cuts that bring it down one (Clash with 2 cuts, Gaea's Cradle, Brine
   * Elemental or Vesuvan Shapeshifter), or why nothing does.
   */
  CS.deckBracketLine = function (br) {
    if (!br) return null;
    var lower = br.n > 2 ? CS.bracketRules(br.n - 1) : null;
    var many = function (n, w) {
      return n + " " + w + (n === 1 ? "" : "s");
    };
    var tags = [];
    if (br.gc.length) tags.push(many(br.gc.length, "Game Changer"));
    if (lower && br.fast.length > lower.fast) tags.push(br.fast.length === 1 ? "fast mana: " + br.fast[0] : br.fast.length + " of them fast mana");
    if (lower && br.combos.length && !lower.combo2) tags.push(many(br.combos.length, "two-card combo"));
    if (lower && br.mld.length && !lower.mld) tags.push("land denial");
    if (lower && br.extra.length > lower.extra) tags.push(br.extra.length + " extra-turn cards");
    if (!tags.length) tags.push("no Game Changers or pairs found");
    var d = br.down;
    var why = "";
    if (d) {
      var parts = d.groups.map(function (g) {
        if (g.k === 1 && g.of.length <= 2) return g.of.join(" or ");
        return g.k + " of " + g.of.length + " " + (g.what === "fast" ? "fast mana" : g.what === "extra" ? "extra-turn cards" : g.what === "mld" ? "land denial cards" : "Game Changers");
      });
      if (parts.length > 5) parts = parts.slice(0, 4).concat([parts.length - 4 + " more"]);
      why = d.name + " with " + many(d.count, "cut") + CS.DOT + parts.join(CS.DOT);
    } else if (br.n > 2) why = "A commander holds it here";
    else why = "Brackets 1 and 2 share card limits" + CS.DOT + "Exhibition is about the deck's theme";
    return { text: br.n + " " + br.name + CS.DOT + tags.join(CS.DOT), why: why };
  };

  /**
   * Cycle 47: the filters a build's piles use: the saved filters with the bracket's limits on top. Game Changers
   * show while the build has room for one (cycle 92: none in brackets 1-2, three in Clash, six in High-Power, any in
   * Unlimited), fast-mana Game Changers while it has room for one of those (none up to Clash, three in High-Power);
   * mass land denial hides below bracket 5; extra-turn cards hide once the build has as many as its bracket allows.
   * Never saved. `have`: {gc, fast, extra}, what the build holds now.
   */
  CS.buildFilters = function (settings, bracket, have) {
    var s = settings || CS.defaultSettings();
    var r = CS.bracketRules(bracket);
    var h = have || {};
    return {
      v: s.v,
      hideGameChangers: (h.gc || 0) >= r.gc,
      hideFastMana: (h.fast || 0) >= r.fast, // cycle 92
      maxPrice: s.maxPrice,
      types: s.types || [],
      hideMld: !r.mld,
      hideExtraTurns: (h.extra || 0) >= r.extra,
      bracket: r.n,
    };
  };

  function isLandSlim(s) {
    return /\bland\b/i.test(
      String((s && (s.frontType || s.typeLine)) || "").split("//")[0],
    );
  }

  /** A card's roles the way the deck's own count takes them (a wipe isn't removal too). */
  function rolesOf(slim) {
    var t = CS.cardTraits(slim);
    var out = {};
    Object.keys(t.roles || {}).forEach(function (r) {
      if (r === "removal" && t.roles.wipes) return;
      out[r] = true;
    });
    return out;
  }
  CS.buildRoles = rolesOf;

  /**
   * The roles a card's printed words show, for a line that names its job beside the card. A community tag alone
   * isn't enough (an Aura that only keeps a creature off you), and one mana for one paid is fixing, not ramp.
   */
  CS.printedRoles = function (slim) {
    var roles = rolesOf(slim), text = CS.synText(slim).replace(/\([^)]*\)/g, "");
    var ramp = CS.rampText(text).replace(/(^|\n)[^\n:]*\{([1-9]\d*|[wubrgc])\}[^\n:]*: add (one mana|\{[wubrgc]\}(?!\{|,| or)|\{[wubrgc]\} or \{[wubrgc]\}(?! or|,))[^\n]*/g, "$1");
    return CS.SYN_ROLES.filter(function (r) { return roles[r.key] && r.re.test(r.key === "ramp" ? ramp : text); });
  };

  /**
   * Cycle 62 (UI panel Must 3: the meters showed removal 3/6 but Best for your deck never offered removal): the
   * swipe pile's order with a card for a short role in every `every`th place (from `offset`), taken in the
   * ranked order. Roles are short while `roles[k]` (the deck's live count) is under `targets[k]`; the most short
   * (by share) goes first, then the next, in turn. With no role short it's the ranked order. Lands keep their
   * places. This is a layer on the swipe pile only: the ranking itself (recScore, the benchmark) is untouched.
   * `ranked`: [{id, slim}]; `o`: {roles, targets, keys (role keys), every (3), offset (1), rolesOf}. Returns ids.
   */
  CS.gapQueue = function (ranked, o) {
    var opts = o || {};
    var rf = opts.rolesOf || rolesOf;
    var every = opts.every > 1 ? opts.every : 3;
    var offset = typeof opts.offset === "number" ? opts.offset : 1;
    var keys = (opts.keys || ["removal", "ramp", "draw", "wipes"]).filter(function (k) {
      var t = (opts.targets || {})[k];
      return typeof t === "number" && t > 0 && ((opts.roles || {})[k] || 0) < t;
    });
    keys.sort(function (a, b) {
      var sa = ((opts.roles || {})[a] || 0) / opts.targets[a];
      var sb = ((opts.roles || {})[b] || 0) / opts.targets[b];
      return sa - sb || (a < b ? -1 : 1);
    });
    var list = (ranked || []).filter(function (c) {
      return c && c.id;
    });
    if (!keys.length) return list.map(function (c) {
      return c.id;
    });
    var roleOf = {};
    var pool = {};
    keys.forEach(function (k) {
      pool[k] = [];
    });
    list.forEach(function (c) {
      if (!c.slim || isLandSlim(c.slim)) return;
      var r = (roleOf[c.id] = rf(c.slim) || {});
      keys.forEach(function (k) {
        if (r[k]) pool[k].push(c.id);
      });
    });
    var used = {};
    var out = [];
    var turn = 0;
    var bi = 0;
    var takeGap = function () {
      for (var n = 0; n < keys.length; n++) {
        var k = keys[(turn + n) % keys.length];
        var p = pool[k];
        while (p.length && used[p[0]]) p.shift();
        if (p.length) {
          turn = (turn + n + 1) % keys.length;
          return p.shift();
        }
      }
      return null;
    };
    while (out.length < list.length) {
      var id = null;
      if (out.length % every === offset % every) id = takeGap();
      if (!id) {
        while (bi < list.length && used[list[bi].id]) bi++;
        if (bi >= list.length) break;
        id = list[bi].id;
      }
      used[id] = true;
      out.push(id);
    }
    return out;
  };

  /**
   * Cycle 61 (UI panel Must 1: the Deck tab stayed at the pasted deck): each card of the read deck with the copies
   * left once `cuts` ({exportName: n}) are taken out; cards in `drop` (ids: picks read since taken back) are left out.
   */
  function eachLeft(profile, cuts, drop, fn) {
    var left = {};
    Object.keys(cuts || {}).forEach(function (n) {
      var k = CS.nameKey(n);
      left[k] = (left[k] || 0) + (cuts[n] > 0 ? cuts[n] : 0);
    });
    ((profile && profile.cards) || []).forEach(function (c) {
      if ((drop || {})[c.id]) return;
      var k = c.copies > 1 ? c.copies : 1;
      if (!c.commander) {
        var key = CS.nameKey(c.name);
        var x = Math.min(k, left[key] || 0);
        if (x) {
          left[key] -= x;
          k -= x;
        }
      }
      if (k > 0) fn(c, k);
    });
  }

  /**
   * Cycle 61: the deck's role counts as it stands, counted as CS.deckProfile counts them (a land that draws isn't
   * draw; a wipe isn't removal too): the read deck less its cuts and `drop`, plus `extra` (slims of picks the
   * profile hasn't read). The page keeps it on profile.liveRoles; card captions and cut ideas read that.
   * The optional onCount(role, card, copies) records the contributors to those same counts.
   */
  CS.liveRoles = function (profile, cuts, extra, drop, onCount) {
    var out = {};
    function add(card, roles, land, k) {
      Object.keys(roles || {}).forEach(function (r) {
        if (land && r === "draw") return;
        if (r === "removal" && roles.wipes) return;
        out[r] = (out[r] || 0) + k;
        if (onCount) onCount(r, card, k);
      });
    }
    eachLeft(profile, cuts, drop, function (c, k) {
      add(c, c.roles, c.land, k);
    });
    (extra || []).forEach(function (s) {
      if (s) add(s, CS.cardTraits(s).roles, isLandSlim(s), 1);
    });
    return out;
  };

  // Facts-only one-for-one review. This is NOT an automatic offer or role
  // equivalence claim: the same engine role count can hide different conditions.
  CS.lockedRoleReview = function (live, out, inc, commanders, answer, role) {
    var rule = CS.SYN_ROLES.find(function(r){return r.key === role;});
    if (!rule || !Array.isArray(live) || !out || !inc || !out.oracleId || !inc.oracleId ||
        out.oracleId === inc.oracleId || !out.rulesTextKnown || !inc.rulesTextKnown ||
        !out.identityKnown || !inc.identityKnown || isLandSlim(out) || isLandSlim(inc) ||
        (out.faces || []).length > 1 || (inc.faces || []).length > 1 ||
        live.some(function(c){return !c || !c.rulesTextKnown || !c.oracleId;}) ||
        live.reduce(function(n,c){return n+(c.copies||1);},0)!==100 ||
        live.some(function(c){return c.oracleId===inc.oracleId;}) ||
        [].concat(commanders||[]).some(function(n){return CS.nameKey(n)===CS.nameKey(out.name);})) return null;
    // The narrow fallback never asks to remove a repeatable/conditional
    // permanent engine just because a broad role count stays flat. For
    // draw, only a plain immediate draw spell is an outgoing review option.
    // Other roles accept one-shot effects or a recognized simple mana rock.
    var spell=/\b(?:Instant|Sorcery)\b/.test(out.frontType||"");
    if(role==="draw" && (!spell || !/^Draw (?:a|an|one|two|three|four|five|six|seven|\d+) cards?\.$/i.test(String(out.oracle||"").trim())))return null;
    if(role!=="draw" && !spell && !(role==="ramp" && (CS.simpleMana(out)||{}).rock))return null;
    function evidence(c) {
      // Do not present exile/play, investigate or a replacement effect as
      // literal draw just because the broad card-access role includes them.
      var re=role==="draw" ? /\bdraw (?:a|an|one|two|three|four|five|six|seven|x|that many|\d+) cards?\b|\bdraw cards equal\b/i : rule.re;
      return String(c.oracle||"").split("\n").filter(function(line){
        return re.test(role==="draw"?line:line.toLowerCase());
      }).slice(0,2);
    }
    var beforeText=evidence(out),afterText=evidence(inc);
    if(!beforeText.length || !afterText.length)return null;
    var removed=false,remain=[];
    live.forEach(function(c){
      if(!removed&&c.oracleId===out.oracleId){removed=true;if((c.copies||1)>1)remain.push(Object.assign({},c,{copies:c.copies-1}));}
      else remain.push(c);
    });
    if(!removed)return null;
    var beforeProfile=CS.deckProfile(live,commanders,answer), afterProfile=CS.deckProfile(remain.concat([Object.assign({},inc,{copies:1})]),commanders,answer);
    var old=beforeProfile.cards.find(function(c){return c.id===out.id;}),
        fresh=afterProfile.cards.find(function(c){return c.id===inc.id;});
    if(!old || !fresh || !old.roles[role] || !fresh.roles[role])return null;
    var before=CS.liveRoles(beforeProfile),after=CS.liveRoles(afterProfile);
    if(Object.keys(before).some(function(k){return (after[k]||0)<before[k];}))return null;
    return {role:role,label:rule.label,before:before[role]||0,after:after[role]||0,
      beforeText:beforeText,afterText:afterText};
  };

  /**
   * Cycle 61: the deck score as it stands: CS.deckSynergy's blend over the cards left after cuts and `drop`, with
   * `extraScores` (the blended Fit of each pick not read yet) in too. `syn`: CS.deckSynergy's result.
   */
  CS.liveScore = function (profile, syn, cuts, extraScores, drop) {
    var sum = 0;
    var n = 0;
    var blends = (syn && syn.blends) || {};
    eachLeft(profile, cuts, drop, function (c, k) {
      if (c.commander || c.land || typeof blends[c.id] !== "number") return;
      sum += blends[c.id] * k;
      n += k;
    });
    (extraScores || []).forEach(function (v) {
      if (typeof v !== "number") return;
      sum += v;
      n++;
    });
    return n ? Math.round(sum / n) : 0;
  };

  /** `n` split by `weights`, whole numbers that add up to `n` (largest remainder). */
  function spread(weights, n) {
    var sum = weights.reduce(function (a, b) {
      return a + b;
    }, 0);
    if (!(sum > 0) || !(n > 0))
      return weights.map(function () {
        return 0;
      });
    var raw = weights.map(function (w) {
      return (w / sum) * n;
    });
    var out = raw.map(Math.floor);
    var left =
      n -
      out.reduce(function (a, b) {
        return a + b;
      }, 0);
    raw
      .map(function (x, i) {
        return { i: i, f: x - Math.floor(x) };
      })
      .sort(function (a, b) {
        return b.f - a.f || a.i - b.i;
      })
      .slice(0, left)
      .forEach(function (o) {
        out[o.i]++;
      });
    return out;
  }

  /** Cycle 47: the meter's curve columns: mana value 0-1, 2, 3, 4, 5, and 6 or more. */
  CS.CURVE_LABELS = ["0-1", "2", "3", "4", "5", "6+"];
  CS.curveBucket = function (cmc) {
    var v = typeof cmc === "number" && isFinite(cmc) ? Math.floor(cmc) : 0;
    return Math.max(0, Math.min(5, v - 1));
  };

  /**
   * Cycle 47: the curve decks with this commander run, for `slots` spells: the EDHREC page's mana curve panel (the
   * average deck's spells by mana value) scaled to the slots. Without it (EDHREC down, a thin page) the synergy
   * research's starting curve stands in (9/18/15/10/5/5 for 62 spells).
   * Returns {counts: [6 numbers], avg (average mana value), from: "edhrec" or "default"}.
   */
  CS.curveTargets = function (page, slots) {
    var raw = page && page.panels && page.panels.mana_curve;
    var w = [0, 0, 0, 0, 0, 0];
    var sum = 0;
    var mv = 0;
    if (raw && typeof raw === "object")
      Object.keys(raw).forEach(function (k) {
        var m = parseInt(k, 10);
        var v = Number(raw[k]);
        if (isNaN(m) || !(v > 0)) return;
        w[CS.curveBucket(m)] += v;
        sum += v;
        mv += m * v;
      });
    var from = "edhrec";
    if (sum < 20) {
      w = [9, 18, 15, 10, 5, 5];
      sum = 62;
      mv = 9 + 36 + 45 + 40 + 25 + 33;
      from = "default";
    }
    return {
      counts: spread(w, slots > 0 ? Math.round(slots) : Math.round(sum)),
      avg: Math.round((mv / sum) * 100) / 100,
      from: from,
    };
  };

  /**
   * Cycle 47: what a build holds, for the meter. `slims`: the deck as read (pasted cards and picks, commanders
   * included, `copies` counted); `profile`: CS.deckProfile of them (for which cards are commanders and the role
   * counts); `basics`: {name: n} from the build record; `tie`: {id: tie-in} for the cards that tie in to the plan.
   * Returns {total, lands, basics, nonland, curve: [6], avg (spells' average mana value), roles: {key: n}, plan,
   * gc, fast, extra, mld} (cycle 92: lands count for the bracket too: Gaea's Cradle, Ancient Tomb).
   */
  CS.buildCounts = function (slims, profile, basics, tie) {
    var out = {
      total: 0,
      lands: 0,
      basics: 0,
      nonland: 0,
      curve: [0, 0, 0, 0, 0, 0],
      avg: null,
      roles: {},
      plan: 0,
      gc: 0,
      fast: 0,
      extra: 0,
      mld: 0,
    };
    var cmd = {};
    ((profile && profile.cards) || []).forEach(function (c) {
      if (c.commander) cmd[c.id] = true;
    });
    var mvSum = 0;
    var mvN = 0;
    (slims || []).forEach(function (s) {
      if (!s) return;
      var k = s.copies > 1 ? s.copies : 1;
      out.total += k;
      var f = CS.bracketFlags(s);
      if (f.gc) out.gc++;
      if (f.fast) out.fast++;
      if (f.extra) out.extra++;
      if (f.mld) out.mld++;
      if (isLandSlim(s)) {
        out.lands += k;
        return;
      }
      out.nonland += k;
      if (cmd[s.id]) return;
      out.curve[CS.curveBucket(s.cmc)] += k;
      if (typeof s.cmc === "number") {
        mvSum += s.cmc * k;
        mvN += k;
      }
      if (tie && tie[s.id] >= CS.FIT_TIERS.some) out.plan += k;
    });
    Object.keys(basics || {}).forEach(function (n) {
      var v = basics[n] > 0 ? Math.floor(basics[n]) : 0;
      out.basics += v;
      out.lands += v;
      out.total += v;
    });
    Object.keys((profile && profile.roleCount) || {}).forEach(function (r) {
      out.roles[r] = profile.roleCount[r];
    });
    out.avg = mvN ? Math.round((mvSum / mvN) * 100) / 100 : null;
    return out;
  };

  /**
   * Cycle 47: the "For your build" pile's order. Alternates a card for the role the build is furthest short of (by
   * share of its target) with the next card in Best for your deck's order, so plan cards keep coming. Lands go last:
   * the mana base has its own button. `ranked`: [{id, slim}] in Best order; `o`: {roles: {key: have}, targets:
   * {key: n}, skip: function (id) true for a card not to deal, rolesOf: function (slim) (optional, cached)}.
   * Returns ids.
   */
  CS.buildQueue = function (ranked, o) {
    var opts = o || {};
    var skip =
      opts.skip ||
      function () {
        return false;
      };
    var rf = opts.rolesOf || rolesOf;
    var targets = {};
    var need = {};
    CS.SYN_ROLES.forEach(function (r) {
      targets[r.key] = (opts.targets && opts.targets[r.key]) || r.target;
      need[r.key] = Math.max(
        0,
        targets[r.key] - ((opts.roles && opts.roles[r.key]) || 0),
      );
    });
    // cycle 47 (the game plan): the plan's own needs join the gaps, [{key, target, have}] (an engine, ways to win)
    (opts.extra || []).forEach(function (x) {
      targets[x.key] = x.target;
      need[x.key] = Math.max(0, x.target - (x.have || 0));
    });
    var spells = [];
    var lands = [];
    (ranked || []).forEach(function (c) {
      if (!c || !c.slim || skip(c.id)) return;
      (isLandSlim(c.slim) ? lands : spells).push(c);
    });
    var roleOf = {};
    spells.forEach(function (c) {
      roleOf[c.id] = rf(c.slim) || {};
    });
    var used = {};
    var out = [];
    var ptr = {};
    var bi = 0;
    var takeRole = function () {
      var keys = Object.keys(need)
        .filter(function (k) {
          return need[k] > 0;
        })
        .sort(function (a, b) {
          return need[b] / targets[b] - need[a] / targets[a];
        });
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var j = ptr[k] || 0;
        while (
          j < spells.length &&
          (used[spells[j].id] || !roleOf[spells[j].id][k])
        )
          j++;
        ptr[k] = j;
        if (j < spells.length) return spells[j];
        need[k] = 0; // nothing left for it
      }
      return null;
    };
    var count = function (c) {
      used[c.id] = true;
      out.push(c.id);
      Object.keys(roleOf[c.id]).forEach(function (r) {
        if (need[r] > 0) need[r]--;
      });
    };
    for (;;) {
      var r = takeRole();
      if (r) count(r);
      while (bi < spells.length && used[spells[bi].id]) bi++;
      if (bi < spells.length) count(spells[bi]);
      else if (!r) break;
    }
    lands.forEach(function (c) {
      out.push(c.id);
    });
    return out;
  };

  /**
   * Cycle 47: how good a nonbasic land is for a build in `colors` (the commanders' identity), for the mana base Fill
   * builds. Price never counts (cards are proxied), so the best duals win over the cheap ones. Untapped lands that make
   * two or more of the colors (or any color) come first; then lands whose utility ties in (`tie`, 0-100) or that
   * decks with the commander run (`inc`, 0-1). Colorless-only lands and lands that always enter tapped lose ground
   * in decks of two or more colors. Worth a slot at CS.LAND_BAR or more.
   */
  CS.LAND_BAR = 20;
  CS.landValue = function (slim, colors, tie, inc) {
    var li = CS.landInfo(slim);
    var cols = colors || [];
    var useful = li.any
      ? cols.length
      : cols.filter(function (c) {
          return li.colors[c];
        }).length;
    var off =
      !li.any &&
      Object.keys(li.colors).some(function (c) {
        return c !== "C" && cols.indexOf(c) === -1;
      });
    var v = 0;
    if (cols.length >= 2) {
      if (useful >= 2) v += 45;
      else if (useful === 1) v += li.utility ? 5 : -10;
      else v -= 25; // colorless only
    } else if (useful >= 1 || li.any) v += 5; // one color or none: a basic does the colored job, so a land earns its slot by what else it does
    if (li.tapped === "always") v -= li.selfFetch ? 5 : 25;
    else if (li.tapped === "sometimes") v -= 3;
    if (li.utility) v += 0.4 * Math.max(0, Math.min(100, tie || 0));
    v += 40 * Math.max(0, Math.min(1, inc || 0));
    if (off) v -= 30;
    return Math.round(v);
  };

  var BASIC_OF = {
    W: "Plains",
    U: "Island",
    B: "Swamp",
    R: "Mountain",
    G: "Forest",
  };
  // For an explicit quantity update with the same card names, accept an unchanged
  // base quantity or one that fully absorbs the generated copies. Other deltas are ambiguous.
  CS.remainingBasics = function (oldText, cards, basics) {
    var old = CS.parseExport(oldText).cards, remaining = {};
    function count(list, name) {
      return list.reduce(function (n, c) {
        return !c.side && CS.nameKey(c.name) === CS.nameKey(name) ? n + c.qty : n;
      }, 0);
    }
    var valid = Object.keys(basics || {}).every(function (name) {
      var change = count(cards, name) - count(old, name);
      if (!change) remaining[name] = basics[name];
      return change === 0 || change === basics[name];
    });
    return valid ? remaining : null;
  };

  // The draft models printed sources in isolation. An untapped land can
  // have several modes, but can contribute at most one source per color.
  // Other permanents, spell timing and draw order are not inferred.
  function printedLand(s) {
    var front = String(s.frontType || s.typeLine || "").split("//")[0].toLowerCase();
    var kind = front.split(" — "), types = (kind[1] || "").trim().split(/\s+/).filter(Boolean);
    var basic = /\bbasic\b/.test(kind[0]) || CS.isBasicLand(s.name);
    if (!types.length && basic && CS.isBasicLand(s.name) && basicColor(s.name) !== "C")
      types = [CS.nameKey(s.name).replace(/^snow-covered /, "")];
    return {land:/\bland\b/.test(kind[0]), basic:basic, snow:/\bsnow\b/.test(kind[0]) || /^snow-covered /.test(CS.nameKey(s.name)), types:types};
  }

  function manaOptions(raw, colors) {
    // Alternatives preserve the distinction between producing two mana
    // and choosing one of two colors. Keep colorless separate from generic.
    var symbols = raw.match(/(?:\{[wubrgc]\})+/g);
    if (symbols && /^(?:\{[wubrgc]\}| |,|or)+$/.test(raw))
      return symbols.map(function (s) { return s.replace(/[{}]/g,"").toUpperCase(); });
    var any = /^(one|two|three|four|five|\d+) mana of any (?:one )?(color|type)( in your commander's color identity)?$/.exec(raw);
    if (!any) return null;
    var n = Number(any[1]) || ["","one","two","three","four","five"].indexOf(any[1]);
    if (!(n > 0 && n <= 20)) return null;
    var choices = any[3] ? (colors || []) : "WUBRG".split("");
    if (any[2] === "type") choices = choices.concat("C");
    return choices.map(function (c) { return c.repeat(n); });
  }

  function manaMode(cost, output, rider, colors, tapRisk) {
    var options = manaOptions(output, colors);
    var kind = "direct";
    if (/\b(spend|can be spent|can't be spent|use this mana|can be used)\b/.test(rider)) kind = "restricted";
    else if (/\{[wubrgc0-9x/]+\}/.test(cost)) kind = "filter";
    else if (tapRisk || /\b(?:pay \d+ life|lose \d+ life|damage to you)\b/.test(cost + " " + rider)) kind = "paid";
    else if (cost !== "{t}" || /activate|instead|only if|^if |unless|as long as/.test(rider)) kind = "conditional";
    else if (!options && /among|produces?|could produce|for each|chosen|that (?:a|an) |of a color/.test(output)) kind = "conditional";
    else if (!options) kind = "unknown";
    else if (rider) {
      // Additional effects can occur later without changing this tap.
      var delayed = /^(?:when |whenever |at the |during your next )/.test(rider);
      var effect = /^(?:put (?:a|an|one|two) [a-z -]+ counters? on this land|(?:each|an|target) opponent gains (?:\d+ life|control of this land at the beginning of [^.]+))\.$/.test(rider);
      if ((!delayed && !effect) || /[.]\s+\w/.test(rider)) kind = "unknown";
    }
    return {kind:kind, cost:cost, output:output, options:options, rider:rider};
  }

  CS.manaProfile = function (card, colors) {
    var info = printedLand(card), text = String(card.oracle != null ? card.oracle : card.text || "");
    var result = {name:card.name, printed:info, cast:card.manaCost || "", requirements:text, modes:[], direct:{}, unknown:[]};
    if (card.oracle == null && card.text == null && !info.basic) result.unknown.push("missing rules");
    var types = info.types.slice();
    var lines = text.toLowerCase().replace(/’/g, "'").split("\n");
    var tapRisk = lines.some(function (s) {
      return /(?:becomes tapped|tap .* for mana)/.test(s) && /damage to you|you lose .*life/.test(s);
    });
    function record(mode) {
      if (!info.land && mode.kind === "direct") mode.kind = "permanent";
      result.modes.push(mode);
      if (mode.kind === "unknown") result.unknown.push(mode.output);
      if (info.land && mode.kind === "direct")
        mode.options.join("").split("").forEach(function (c) { result.direct[c] = true; });
    }
    lines.forEach(function (line) {
      if (/^\s*\(/.test(line)) return; // intrinsic tap reminder
      var s = line.replace(/ \([^()]*\)$/,"").trim();
      var addition = /^(?:each land|all lands|lands you control) (?:is|are) (?:a |an )?(forest|island|plains|mountain|swamp) in addition to/.exec(s);
      if (addition && info.land) types.push(addition[1]); // in play, never in the library
      var m = /^([^:]+): add ([^.]+)\.(.*)$/.exec(s);
      if (/^.*\b(?:activate (?:this ability )?only|rather than)\b/.test(s) && !m && /\badd /.test(s))
        record({kind:"conditional",cost:null,output:s,options:null,rider:""});
      else if (m) record(manaMode(m[1], m[2], m[3].trim(), colors, tapRisk));
      else if (/\badd (?:\{|[^.]*\bmana\b)/.test(s)) {
        var when = /^(when(?:ever)? [^,]+), add ([^.]+)\.(.*)$/.exec(s);
        if (/^\{t\}: choose a color (?:of|among)|^\{t\}: choose a color\. add [^.]* unless /.test(s))
          record({kind:"conditional", cost:"{t}", output:s, options:null, rider:""});
        else if (/^add [^.]+\./.test(s) && /\b(?:instant|sorcery)\b/i.test(card.frontType || card.typeLine)) {
          var spell = /^add ([^.]+)\.(.*)$/.exec(s);
          record(manaMode("spell", spell[1], spell[2].trim(), colors, false));
        }
        else if (when) record(manaMode(when[1], when[2], when[3].trim(), colors, tapRisk));
        else if (/^(?:as long as|if |during |whenever ).*\b(?:have|gain|add)\b/.test(s))
          record({kind:"conditional", cost:null, output:s, options:null, rider:""});
        else result.unknown.push(s);
      }
    });
    if (info.land) {
      types.forEach(function (t) {
        if (Object.prototype.hasOwnProperty.call(BASIC_COLOR,t) && BASIC_COLOR[t] !== "C")
          record(manaMode("{t}", "{"+BASIC_COLOR[t].toLowerCase()+"}", "", colors, tapRisk));
      });
      if (info.basic && basicColor(card.name) === "C" && !result.modes.length)
        record(manaMode("{t}","{c}","",colors,tapRisk));
      // A land on either face is still one card. Never treat the back
      // as a separate fetch target, or a transformed back as a land drop.
      if (card.layout === "modal_dfc" && /\/\/[^/]*\bland\b/i.test(card.typeLine || "") &&
          card.text && card.text.startsWith(text+"\n")) {
        var back = CS.manaProfile({name:"",typeLine:card.typeLine.split("//")[1],oracle:card.text.slice(text.length+1)},colors);
        back.modes.forEach(record);
        if (back.unknown.length) result.unknown.push("back face");
      }
    }
    return result;
  };



  // A search matches the printed front face in the library. Preserve
  // costs and conditions. It never becomes a direct source of mana.
  function landSelector(line) {
    var cycling = /^(basic land|forest|island|swamp|mountain|plains)cycling ((?:\{[^}]+\})+)/i.exec(line);
    if (cycling && line.slice(cycling[0].length).trim().replace(/^\([^()]*\)$/,"")) return null;
    if (cycling) return {alternatives:[cycling[1].toLowerCase().split(" ")],zone:"hand",max:1,arrival:null,
      cycling:cycling[2]+", Discard this card",clause:line};
    var s = line.replace(/\s*\([^()]*\)/g,"").toLowerCase().replace(/’/g, "'");
    var ask = /\b(?:search your|each player searches (?:their|his or her)) library for (.+?)\b(cards?)\b(.*)/.exec(s);
    if (!ask) return /search(?:es)? (?:your|their) library.*\b(land|forest|mountain|swamp|plains|island)\b/.test(s) ? null : false;
    if (/^(?:an?|up to one) $/.test(ask[1]) && !/^ (?:that|with)/.test(ask[3])) return false;
    var spec = ask[1].trim(), rest = ask[3];
    var typed = "(?:plains|island|swamp|mountain|forest)";
    // Other tutors can mention lands in unrelated effects. Require
    // explicit land terms in the selector before putting one in the list.
    if (!new RegExp("\\b(?:land|"+typed+")\\b").test(spec))
      return /\b(?:gate|desert|locus|cave|lair|town|sphere|land)\b/.test(spec+" "+rest.split(/,|\./)[0]) ? null : false;
    // Reject additional slots and object-dependent qualifications unless
    // their complete constraints are represented below.
    if (!/^(?:, (?:put|reveal|where )|\. (?:put|reveal)| and (?:an? \w+ card, |put |reveal )| that share a land type, )/.test(rest)) return null;
    if (/\b(?:other|different names|with |without |except |named |mana value|reveal any number|shares? a color)\b/.test(spec+" "+rest.split(/,|\.| then /)[0])) return null;
    var max = /\btwo\b/.test(spec) ? 2 : /\bthree\b/.test(spec) ? 3 : ask[2] === "card" ? 1 : null;
    var oneEach = /^ and an? (\w+) card\b/.exec(rest);
    if (oneEach) {
      if (!new RegExp("^an? "+typed+"$").test(spec)) return null;
      if (!new RegExp("^"+typed+"$").test(oneEach[1])) return null;
      spec += " or "+oneEach[1]; max = 2;
    }
    var shared = /that share a land type/.test(rest);
    if (/^ (?:that|with|and|of|from)\b/.test(rest) && !shared && !oneEach &&
        !/^ and (?:put|reveal|place) /.test(rest)) return null;
    var clean = spec.replace(/^(?:up to )?(?:an?|one|two|three|x|any number of) /,"");
    var alternatives = clean.replace(/, or | or |, /g,"|").split("|").map(function (part) {
      return part.trim().replace(/^an? /,"").split(/\s+/);
    });
    if (alternatives.some(function (part) {
      return part.some(function (w) { return !/^(basic|nonbasic|snow|land|forest|island|plains|swamp|mountain|desert|gate|locus|cave)$/.test(w); });
    })) return null;
    if (/^basic /.test(clean) && !oneEach) alternatives.forEach(function (a) { if (!a.includes('basic')) a.unshift('basic'); });
    var zone = /onto the battlefield/.test(rest) ? "battlefield" : /into your hand|into their hand/.test(rest) ? "hand" : "";
    if (!zone || /^ or /.test(rest) || /\bsearch\b/.test(rest)) return null;
    if (zone==="battlefield" && /into your hand/.test(rest)) {
      if (!/put one (?:of them )?onto the battlefield(?: tapped)? and the other into your hand/.test(rest)) return null;
      zone="split";
    }
    return {alternatives:alternatives,zone:zone,shared:shared,oneEach:!!oneEach,max:max,
      arrival:zone==="hand" ? null : /battlefield tapped/.test(rest) ? (/untap/.test(rest)?"conditional":"tapped") : "as printed",
      clause:line};
  }
  function eligibleLand(rule, info) {
    return info.land && (!rule.shared || info.types.length>0) && rule.alternatives.some(function (terms) {
      return terms.every(function (t) {
        return t==="land" || (t==="nonbasic" ? !info.basic :
          t==="basic" ? info.basic : t==="snow" ? info.snow : info.types.includes(t));
      });
    });
  }
  CS.searchInventory = function (source, library, colors) {
    var raw = source.oracle != null ? source.oracle : source.text;
    var unknown = {zone:null,targets:null,status:"unknown"};
    if (raw == null || !Array.isArray(library)) return unknown;
    var searches = String(raw).split("\n").filter(function (s) {
      return /\b(?:search(?:es)?|(?:basic land|forest|island|swamp|mountain|plains)cycling)\b/i.test(s) && !/^\s*\(/.test(s);
    }).map(landSelector).filter(function (r) {return r !== false;});
    if (!searches.length && /\b(?:basic land|plains|swamp|island|forest|mountain)cycling\b/i.test(raw)) return unknown;
    if (!searches.length) return {zone:"none",targets:[],status:"none"};
    if (searches.length!==1 || !searches[0]) return unknown;
    var rule=searches[0], targets=[];
    var trigger = rule.clause.split(/, |: /)[0];
    var timing = rule.cycling ? "cycling" : /\b(when|whenever|at) /i.test(trigger) ? "trigger" : rule.clause.includes(": ") ? "activation" : "spell";
    for (var i=0;i<library.length;i++) {
      var c=library[i];
      if (!c || !(c.frontType || c.typeLine)) return unknown;
      var info=printedLand(c);
      if (!eligibleLand(rule,info)) continue;
      for (var k=0;k<(c.copies || 1);k++) {
        targets.push({name:c.name,index:i,copy:k,types:info.types,colors:Object.keys(CS.manaProfile(c,colors).direct)});
      }
    }
    // Each target is a physical copy. Two slots may have distinct
    // type requirements, or require a shared land type.
    var capacity=rule.max ? Math.min(rule.max,targets.length) : null;
    if (capacity===2 && (rule.shared || rule.oneEach)) {
      var pair=targets.some(function (a) {
        return targets.some(function (b) {
          if (a===b) return false;
          if (rule.shared) return a.types.some(function (t) { return b.types.includes(t); });
          return a.types.includes(rule.alternatives[0][0]) && b.types.includes(rule.alternatives[1][0]);
        });
      });
      if (!pair) capacity=1;
    }
    return {zone:rule.zone === "split" && capacity === 1 ? "battlefield" : rule.zone,
      targets:targets, maxPhysicalTargets:capacity,
      timing:timing, printedCost:source.manaCost || "", requirements:raw,
      activation:rule.cycling || (timing==="activation" ? rule.clause.split(": ")[0] : null), rule:rule,
      status:targets.length?"present":"absent"};
  };


  // Inventory only. Each row uses the same pool of possible targets. Never
  // add their sizes, a converted color or a search to the direct counts.
  CS.buildSearches = function (deck, basics, colors) {
    var library = deck.slice(), rows = [];
    Object.keys(basics || {}).forEach(function (name) {
      if (basics[name] > 0 && CS.isBasicLand(name))
        library.push({name:name,typeLine:"Basic Land",oracle:"",copies:basics[name]});
    });
    deck.forEach(function (s) {
      if (!/\b(?:search(?:es)?|\w+cycling)\b/i.test(s.oracle || s.text || "")) return;
      var r = CS.searchInventory(s, library.filter(function (t) { return t !== s; }), colors);
      if (r.status !== "none") rows.push({name:s.name, search:r});
    });
    return rows;
  };

  // Only a plain colored symbol requires that color. Hybrid and Phyrexian
  // symbols still influence the mix, but cannot displace a required basic.
  function missingBasics(slims, basics, cols) {
    var required = {}, locked = {};
    (slims || []).forEach(function (s) {
      if (!s) return;
      if (isLandSlim(s)) {
        if (CS.isBasicLand(s.name)) locked[basicColor(s.name)] = true;
        return;
      }
      (String(s.manaCost || "").match(/\{[WUBRG]\}/g) || []).forEach(function (sym) {
        required[sym[1]] = true;
      });
    });
    Object.keys(basics || {}).forEach(function (name) {
      if (basics[name] >= 1 && CS.isBasicLand(name)) locked[basicColor(name)] = true;
    });
    return cols.filter(function (c) { return required[c] && !locked[c]; });
  }

  /** Additional basics only. Cover required colors if space allows, respecting existing basics. */
  CS.basicsFor = function (slims, colors, n, basics) {
    var out = {};
    if (!(n > 0)) return out;
    var cols = (colors || []).filter(function (c) {
      return BASIC_OF[c];
    });
    if (!cols.length) {
      out.Wastes = n;
      return out;
    }
    var pips = deckPips(slims, true);
    var missing = missingBasics(slims, basics, cols);
    // Reserve basic targets before balancing the remaining slots against direct sources.
    var src = CS.colorSources(slims, basics, cols);
    if (src.lands > 0) {
      var total = cols.reduce(function (a, c) {
        return a + (pips[c] || 0);
      }, 0);
      if (total > 0) {
        var landsAll = src.lands + n;
        var have = {};
        cols.forEach(function (c) {
          have[c] = src.sources[c] || 0;
        });
        var reserved = missing.length <= n ? missing : [];
        if (missing.length > n) {
          reserved = missing.filter(function (c) { return !have[c]; })
            .sort(function (a, b) { return pips[b] - pips[a]; }).slice(0, n);
        }
        reserved.forEach(function (c) {
          out[BASIC_OF[c]] = 1;
          have[c]++;
        });
        for (var k = reserved.length; k < n; k++) {
          var pick = null;
          var gap = -Infinity;
          cols.forEach(function (c) {
            if (!(pips[c] > 0)) return;
            var want = (landsAll * pips[c]) / total;
            var g = (want - have[c]) / want;
            if (g > gap) {
              gap = g;
              pick = c;
            }
          });
          have[pick]++;
          out[BASIC_OF[pick]] = (out[BASIC_OF[pick]] || 0) + 1;
        }
        return out;
      }
    }
    var w = cols.map(function (c) {
      return pips[c] || 0;
    });
    if (
      !w.some(function (x) {
        return x > 0;
      })
    )
      w = cols.map(function () {
        return 1;
      });
    var counts = spread(w, n);
    if (missing.length <= n) missing.forEach(function (c) {
      var i = cols.indexOf(c);
      if (counts[i]) return;
      var spare = counts.map(function (v, j) { return v - (missing.indexOf(cols[j]) >= 0 ? 1 : 0); });
      var donor = spare.indexOf(Math.max.apply(null, spare));
      counts[donor]--;
      counts[i]++;
    });
    cols.forEach(function (c, i) {
      if (counts[i] > 0) out[BASIC_OF[c]] = counts[i];
    });
    return out;
  };

  /**
   * Direct colored mana after untapping, including basic land types. Count
   * each land once per color. No fetch, payment, filter or conditional credit.
   * This is not the chance of producing the color on a particular turn.
   * Returns {sources: {W: n...}, share: {W: 0-1...}, lands: n}.
   */
  CS.colorSources = function (slims, basics, colors) {
    var cols = colors || [];
    var sources = {}, conditional = {}, uncertain = 0;
    var lands = 0;
    (slims || []).forEach(function (s) {
      if (!s || !isLandSlim(s)) return;
      var k = s.copies > 1 ? s.copies : 1;
      lands += k;
      var profile = CS.manaProfile(s, cols);
      if (profile.unknown.length) uncertain += k;
      cols.forEach(function (c) {
        if (profile.direct[c]) sources[c] = (sources[c] || 0) + k;
        else if (profile.modes.some(function (m) {
          return m.kind !== "unknown" && m.options && m.options.join("").includes(c);
        })) conditional[c] = (conditional[c] || 0) + k;
      });
    });
    Object.keys(basics || {}).forEach(function (n) {
      var v = basics[n] > 0 ? Math.floor(basics[n]) : 0;
      lands += v;
      var c = BASIC_COLOR[CS.nameKey(n).replace(/^snow-covered /, "")];
      if (c && cols.indexOf(c) !== -1) sources[c] = (sources[c] || 0) + v;
    });
    var pips = deckPips(slims, true);
    var total = cols.reduce(function (a, c) {
      return a + (pips[c] || 0);
    }, 0);
    var share = {};
    cols.forEach(function (c) {
      share[c] = total ? (pips[c] || 0) / total : 0;
    });
    return { sources: sources, conditional: conditional, uncertain: uncertain, share: share, lands: lands };
  };

  /**
   * Cycle 47 (fundamentals: "How do I win?" comes first, EDHREC's How to Build a Commander Deck; a main plan and a
   * believable backup): a card that would close games for this deck: a finisher by its own text (CS.gameKinds) or
   * by the deck's route (CS.routeWin).
   */
  CS.WIN_MIN = 2;
  // cycle 47, from the build test on 83 benchmark decks (tools/benchmark/buildtest.js): real decks run 11 engine pieces
  // (median) and at least 7 three times in four, and 4 ways to win (median), at least 2 three times in four; Fill
  // reaches 10+ engine pieces on its own in three builds of four, so these floors catch the thin cases
  CS.ENGINE_MIN = 7;
  // more weight on tying in to the plan in Fill's order: real-deck cards picked 42.2% (none) / 42.1% (0.1) / 42.0%
  // (0.2) / 41.8% (0.5), while engine pieces rise (median 13 to 14): cohesion at about no cost
  CS.FILL_PLAN_WEIGHT = 0.2;
  CS.isFinisher = function (slim, profile) {
    if (!slim || isLandSlim(slim)) return false;
    var t = CS.cardTraits(slim);
    return CS.gameKinds(t, slim).win.length > 0 || !!CS.routeWin(t, slim, profile && profile.route);
  };

  /**
   * Cycle 47: how many lands a build wants. Until it has 20 spells, the average of the commander's EDHREC decks
   * (when the page says, 30 to 42); then Frank Karsten's regression on the build's own curve, ramp and draw
   * (CS.landCount), the number the cuts already use.
   */
  CS.buildLandTarget = function (slims, profile, pageLand) {
    var all = (slims || []).filter(Boolean);
    var spells = all.filter(function (s) {
      return !isLandSlim(s);
    }).length;
    if (spells < 21 && pageLand >= 30 && pageLand <= 42) return Math.round(pageLand);
    var lines = all.map(function (s) {
      return { name: s.name, qty: s.copies > 1 ? s.copies : 1 };
    });
    return CS.landCount(profile, lines, {}, all).target;
  };

  // nonbasic lands for a mana base when the EDHREC page doesn't say (by number of colors)
  var NONBASIC_GUESS = [6, 6, 14, 18, 20, 22];

  function makeFiller(o) {
    var size = CS.BUILD_SIZE;
    var rules = CS.bracketRules(o.bracket);
    var colors = o.colors || [];
    var deck = (o.deck || []).filter(Boolean);
    var page = o.page || {};
    var rf = o.rolesOf || rolesOf;
    var planW = typeof o.planWeight === "number" ? o.planWeight : CS.FILL_PLAN_WEIGHT;
    var engineMin = typeof o.engineMin === "number" ? o.engineMin : CS.ENGINE_MIN;
    var inDeck = {};
    deck.forEach(function (s) {
      inDeck[CS.nameKey(s.name)] = true;
    });
    var adds = [];
    var added = [];
    var short = [];
    var reads = 0;
    var basics = {};
    var pool = [];
    var seenName = {};
    (o.pool || []).forEach(function (p) {
      if (!p || !p.slim) return;
      var k = CS.nameKey(p.slim.name);
      if (
        inDeck[k] ||
        seenName[k] ||
        CS.isBasicLand(p.slim.name) ||
        CS.offColorJob(p.slim, colors)
      )
        return;
      seenName[k] = true;
      pool.push({
        id: p.id || p.slim.id,
        slim: p.slim,
        rec: p.rec || null,
        land: isLandSlim(p.slim),
        roles: null,
        score: 0,
        tie: 0,
      });
    });
    var gc = 0;
    var fast = 0;
    var extra = 0;
    deck.forEach(function (s) {
      var f = CS.bracketFlags(s);
      if (f.gc) gc++;
      if (f.fast) fast++;
      if (f.extra) extra++;
    });
    // cycle 92: two-card combos below bracket 4 (Wizards' Dec 14 2026 rules), by piece: a card that would complete one
    // stays out (Spellbook's own bracket tag no longer limits Fill)
    var comboBy = {};
    (o.combos || []).forEach(function (c) {
      if (rules.combo2 || !CS.isTwoCardCombo(c)) return;
      var keys = c.cards.map(CS.nameKey);
      keys.forEach(function (k) {
        (comboBy[k] = comboBy[k] || []).push(keys);
      });
    });
    var cmdCount = 0;
    var profile = null;
    var have = null;
    var recount = function () {
      var h = {
        roles: {},
        nonland: 0,
        lands: Object.values(o.basics || {}).reduce(function (n, v) { return n + v; }, 0),
        nonbasic: 0,
        curve: [0, 0, 0, 0, 0, 0],
      };
      Object.keys(profile.roleCount || {}).forEach(function (r) {
        h.roles[r] = profile.roleCount[r];
      });
      var cmd = {};
      profile.cards.forEach(function (c) {
        if (c.commander) cmd[c.id] = true;
      });
      cmdCount = Object.keys(cmd).length;
      deck.concat(added).forEach(function (s) {
        var k = s.copies > 1 ? s.copies : 1;
        if (isLandSlim(s)) {
          h.lands += k;
          if (!CS.isBasicLand(s.name)) h.nonbasic += k;
        } else {
          h.nonland += k;
          if (!cmd[s.id]) h.curve[CS.curveBucket(s.cmc)] += k;
        }
      });
      return h;
    };
    var read = function () {
      profile = CS.deckProfile(deck.concat(added), o.commander, o.answer);
      if (o.roleTargets) profile.roleTargets = o.roleTargets;
      reads++;
      pool.forEach(function (p) {
        if (p.taken) return;
        var f = CS.blendFit(CS.fitScore(p.slim, profile), CS.strength(p.slim));
        p.tie = f.tieIn;
        p.win = null; // repeat review note 5: a finisher can depend on the plan's route, which this read can change
        // cycle 47 (a build needs a game plan to cohere): Best for your deck's order, with
        // more weight on tying in to the plan, since a build has only its commander and picks to cohere around
        p.score =
          CS.recScore(f.tieIn, p.rec && p.rec.onEdhrec ? p.rec : null, p.slim, f.strength, f.plan) +
          planW * (f.tieIn / 100);
      });
      pool.sort(function (a, b) {
        return b.score - a.score;
      });
      have = recount();
    };
    var ok = function (p) {
      if (p.taken) return false;
      var f = CS.bracketFlags(p.slim);
      if (
        (f.gc && gc >= rules.gc) ||
        (f.fast && fast >= rules.fast) ||
        (f.mld && !rules.mld) ||
        (f.extra && extra >= rules.extra)
      )
        return false;
      var me = CS.nameKey(p.slim.name);
      var cs = comboBy[me];
      return !(
        cs &&
        cs.some(function (pieces) {
          return pieces.every(function (k) {
            return k === me || inDeck[k];
          });
        })
      );
    };
    var rolesFor = function (p) {
      if (!p.roles) p.roles = p.land ? {} : rf(p.slim) || {};
      return p.roles;
    };
    var take = function (p, job) {
      p.taken = true;
      added.push(p.slim);
      adds.push({ id: p.id, job: job });
      inDeck[CS.nameKey(p.slim.name)] = true;
      var f = CS.bracketFlags(p.slim);
      if (f.gc) gc++;
      if (f.fast) fast++;
      if (f.extra) extra++;
      if (p.land) {
        have.lands++;
        have.nonbasic++;
        return;
      }
      have.nonland++;
      have.curve[CS.curveBucket(p.slim.cmc)]++;
      Object.keys(rolesFor(p)).forEach(function (r) {
        have.roles[r] = (have.roles[r] || 0) + 1;
      });
    };
    // cycle 47: takes back the last card added for the plan (when the finished curve wants one more land)
    var untakePlan = function () {
      for (var i = adds.length - 1; i >= 0; i--) {
        if (adds[i].job !== "plan") continue;
        var id = adds.splice(i, 1)[0].id;
        for (var j = added.length - 1; j >= 0; j--) if (added[j].id === id) added.splice(j, 1);
        var p = null;
        pool.forEach(function (q) {
          if (q.id === id) p = q;
        });
        if (!p) return true;
        p.taken = false;
        delete inDeck[CS.nameKey(p.slim.name)];
        var f = CS.bracketFlags(p.slim);
        if (f.gc) gc--;
        if (f.fast) fast--;
        if (f.extra) extra--;
        have.nonland--;
        have.curve[CS.curveBucket(p.slim.cmc)]--;
        Object.keys(rolesFor(p)).forEach(function (r) {
          have.roles[r] = Math.max(0, (have.roles[r] || 0) - 1);
        });
        return true;
      }
      return false;
    };
    // the best card `pred` allows, keeping under the curve's caps when one is (else the best over them)
    var best = function (pred, caps) {
      var over = null;
      for (var i = 0; i < pool.length; i++) {
        var p = pool[i];
        if (!pred(p) || !ok(p)) continue;
        if (
          caps &&
          !p.land &&
          have.curve[CS.curveBucket(p.slim.cmc)] >=
            caps[CS.curveBucket(p.slim.cmc)]
        ) {
          if (!over) over = p;
          continue;
        }
        return p;
      }
      return over;
    };
    var landTarget = function () {
      // Existing lands already occupy slots, even when the curve calls for fewer.
      return Math.max(have ? have.lands : 0, CS.buildLandTarget(deck.concat(added), profile, page.land));
    };
    var capsFor = function (lt) {
      return CS.curveTargets(
        page.curve ? { panels: { mana_curve: page.curve } } : null,
        size - lt - cmdCount,
      ).counts;
    };
    var bestLand = function () {
      var top = null;
      var topV = CS.LAND_BAR - 1;
      pool.forEach(function (p) {
        if (!p.land || !ok(p)) return;
        var v = CS.landValue(
          p.slim,
          colors,
          p.tie,
          p.rec && p.rec.onEdhrec ? p.rec.inclusion : 0,
        );
        if (v > topV) {
          top = p;
          topV = v;
        }
      });
      return top;
    };
    var F = {};
    F.roles = function () {
      if (!profile) read();
      var lt = landTarget();
      var caps = capsFor(lt);
      CS.SYN_ROLES.map(function (r) {
        var t = CS.roleTarget(profile, r.key);
        return {
          key: r.key,
          t: t,
          gap: (t - (have.roles[r.key] || 0)) / Math.max(1, t),
        };
      })
        .filter(function (x) {
          return x.gap > 0;
        })
        .sort(function (a, b) {
          return b.gap - a.gap;
        })
        .forEach(function (r) {
          var n = 0;
          while ((have.roles[r.key] || 0) < r.t && have.nonland < size - lt) {
            var p = best(function (q) {
              return !q.land && rolesFor(q)[r.key];
            }, caps);
            if (!p) {
              short.push(r.key);
              break;
            }
            take(p, r.key);
            n++;
          }
          if (n) read(); // the deck read again before the next role
        });
    };
    F.plan = function () {
      if (!profile) read();
      var lt = landTarget();
      var caps = capsFor(lt);
      var since = 0;
      while (have.nonland < size - lt) {
        var p = best(function (q) {
          return !q.land;
        }, caps);
        if (!p) {
          short.push("plan");
          break;
        }
        take(p, "plan");
        if (++since >= 12) {
          since = 0;
          read();
        }
      }
      if (since) read();
    };
    // cycle 47 (fundamentals): at least CS.WIN_MIN ways to win (the commander counts when it's the threat) before
    // the plan cards, the best-ranked finishers first
    F.wins = function () {
      if (!profile) read();
      var all = deck.concat(added);
      var byId = {};
      all.forEach(function (s) {
        byId[s.id] = s;
      });
      var syn = CS.deckSynergy(profile, all);
      var wins = syn.game
        ? syn.game.wins.filter(function (w) {
            return !w.backup;
          }).length
        : 0;
      var lt = landTarget();
      var n = 0;
      while (wins + n < CS.WIN_MIN && F.room(lt) > 0) {
        var p = best(function (q) {
          if (q.land) return false;
          if (q.win == null) q.win = CS.isFinisher(q.slim, profile);
          return q.win;
        }, capsFor(lt));
        if (!p) break;
        take(p, "win");
        n++;
      }
      if (n) read();
      F.winsHad = wins;
    };
    // cycle 47 (the game plan): an engine of cards that tie in and keep paying off (CS.gamePlan's engine), at
    // least CS.ENGINE_MIN pieces before the plan cards, the best-ranked first
    F.engine = function () {
      if (!profile) read();
      var all = deck.concat(added);
      var syn = CS.deckSynergy(profile, all);
      var had = syn.game ? syn.game.engineCount : 0;
      var lt = landTarget();
      var n = 0;
      while (had + n < engineMin && F.room(lt) > 0) {
        var p = best(function (q) {
          if (q.land || q.tie < 40) return false;
          if (q.eng == null) q.eng = CS.gameKinds(CS.cardTraits(q.slim), q.slim).engine.length > 0;
          return q.eng;
        }, capsFor(lt));
        if (!p) break;
        take(p, "engine");
        n++;
      }
      if (n) read();
      F.engineHad = had;
    };
    F.room = function (lt) {
      return size - lt - (have ? have.nonland : 0);
    };
    F.lands = function () {
      if (!profile) read();
      // the land count is worked out on the finished spells: a plan card makes room when it wants one more land
      if (o.only !== "lands") for (var t = 0; t < 4 && landTarget() > size - have.nonland && untakePlan(); t++);
      var lt = o.only === "lands" ? landTarget() : size - have.nonland;
      var need = Math.max(0, Math.min(lt, size - have.nonland) - have.lands);
      var nb =
        page.nonbasic >= 0 && page.nonbasic <= 40
          ? Math.round(page.nonbasic)
          : NONBASIC_GUESS[Math.min(5, colors.length)];
      // Keep a basic slot for each missing hard color before ranking
      // nonbasics. When slots are scarce, prioritize colors with no
      // direct source. The player can still choose any land manually.
      var current = deck.concat(added);
      var reserve = missingBasics(current, o.basics, colors);
      var room = Math.max(0, Math.min(need - reserve.length, nb - have.nonbasic));
      while (room > 0) {
        var p = bestLand();
        if (!p) break;
        take(p, "land");
        need--;
        room--;
      }
      // Keep basics the player chose earlier, including when the remaining slots are all spells.
      basics = CS.basicsFor(deck.concat(added), colors, need, o.basics);
      Object.keys(o.basics || {}).forEach(function (name) {
        basics[name] = (basics[name] || 0) + o.basics[name];
      });
      F.lt = lt;
    };
    F.one = function (job) {
      read();
      var lt = landTarget();
      var caps = capsFor(lt);
      var p = null;
      if (job === "land") p = bestLand();
      else {
        if (job === "win")
          p = best(function (q) {
            return !q.land && CS.isFinisher(q.slim, profile);
          }, caps);
        else if (job === "engine")
          // repeat review note 5: an engine piece for an engine piece
          p = best(function (q) {
            return !q.land && q.tie >= 40 && CS.gameKinds(CS.cardTraits(q.slim), q.slim).engine.length > 0;
          }, caps);
        else if (job !== "plan")
          p = best(function (q) {
            return !q.land && rolesFor(q)[job];
          }, caps);
        if (!p) {
          p = best(function (q) {
            return !q.land;
          }, caps);
          job = "plan";
        }
      }
      return p ? { id: p.id, job: job } : null;
    };
    F.result = function () {
      return {
        adds: adds,
        basics: basics,
        landTarget: F.lt || null,
        short: short,
        reads: reads,
      };
    };
    return F;
  }

  /**
   * Cycle 47: Fill the rest (the Nov 29 plan): each role up to its usual count from the best-ranked cards that do
   * it, reading the deck again after each role; then cards for the plan in Best for your deck's order (CS.recScore),
   * keeping near the curve decks with this commander run; then the mana base: the best nonbasic lands
   * (CS.landValue) with basic slots reserved for hard colors. The bracket checks depend on known combinations.
   * o: {deck: slims of the build so far (commanders included), commander: name or [names], answer: the plan answer,
   *   roleTargets: {key: n} or null, pool: [{id, slim, rec}] cards that could go in (`rec`: EDHREC numbers or null),
   *   colors: the commanders' identity, bracket: 1-5, combos: [{cards: [names], needs}] (two-card ones count below 4),
   *   page: {land, nonbasic, curve} from the EDHREC page (any may be missing), only: "lands" for the mana base
   *   alone, basics: existing generated basics (outside deck), rolesOf: function (slim) (optional, cached)}.
   * Returns {adds: [{id, job}], basics: {name: n} (the build's whole basic count), landTarget, short: [jobs nothing
   * was left for], reads: n}.
   */
  CS.fillBuild = function (o) {
    var F = makeFiller(o || {});
    if (!o || o.only !== "lands") {
      F.roles();
      F.engine();
      F.wins();
      F.plan();
    }
    F.lands();
    return F.result();
  };

  /** Cycle 47: one card in place of a fill that was turned down, for the same job (a role key, "plan" or "land"). Returns {id, job} or null. */
  CS.refillBuild = function (o, job) {
    return makeFiller(o || {}).one(job);
  };

  /** Cycle 47: a build started from the commander search gets its own id, so two builds of one commander don't share a save. */
  CS.newBuildId = function (commanderName, now) {
    return (
      "build-" +
      (CS.commanderSlug(commanderName) || "deck") +
      "-" +
      Math.max(0, Math.floor(now || 0)).toString(36)
    );
  };
  CS.buildKey = function (deckId) {
    return "build:" + deckId;
  };
  CS.BUILD_V = 2; // cycle 92: the Dec 14 2026 brackets (a v1 record's 4 reads as 5)
  CS.BUILD_LIST_MAX = 200;
  /**
   * Cycle 47: a build's record, saved as cs:build:<deck id>: {v: 2 (cycle 92), commander, partner, text (the list it started
   * from, so it can be opened again), search (started from the commander search), bracket (1-5), basics ({name: n}
   * added by Fill), filled ([{id, job}] the cards Fill added, oldest first), seen ([id] fills already checked),
   * created, updated}.
   */
  CS.newBuild = function (o, now) {
    var x = o || {};
    return {
      v: CS.BUILD_V,
      commander: String(x.commander || ""),
      partner: String(x.partner || ""),
      text: String(x.text || ""),
      search: x.search === true,
      bracket: CS.bracketRules(x.bracket).n,
      basics: {},
      filled: [],
      seen: [],
      names: [],
      created: now || 0,
      updated: now || 0,
    };
  };
  /** Cycle 47: a build record as read back: checked field by field; null when unusable; {newer: true} from a newer page. */
  CS.cleanBuild = function (raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    if (typeof raw.v === "number" && raw.v > CS.BUILD_V) return { newer: true };
    if (raw.v !== 1 && raw.v !== 2) return null;
    var str = function (x, max) {
      return typeof x === "string" ? x.slice(0, max) : "";
    };
    var num = function (x) {
      return typeof x === "number" && isFinite(x) && x >= 0 ? x : 0;
    };
    var basics = {};
    var b =
      raw.basics && typeof raw.basics === "object" && !Array.isArray(raw.basics)
        ? raw.basics
        : {};
    Object.keys(b).forEach(function (n) {
      if (
        CS.isBasicLand(n) &&
        typeof b[n] === "number" &&
        b[n] >= 1 &&
        b[n] <= 99
      )
        basics[n] = Math.floor(b[n]);
    });
    // cycle 92 (Wizards' Dec 14 2026 update): a v1 record's brackets are the earlier ones. Its 4 (Optimized, no card
    // limits) is 5 (Unlimited) now; 1-3 keep their numbers (Core is Battlecruiser, Upgraded is Clash), and 5 stays 5
    var bracket = CS.bracketRules(raw.bracket).n;
    if (raw.v === 1 && bracket === 4) bracket = 5;
    return {
      v: CS.BUILD_V,
      commander: str(raw.commander, 300),
      partner: str(raw.partner, 300),
      text: str(raw.text, 200000),
      search: raw.search === true,
      bracket: bracket,
      basics: basics,
      filled: (Array.isArray(raw.filled) ? raw.filled : [])
        .filter(function (f) {
          return (
            f &&
            typeof f.id === "string" &&
            f.id &&
            typeof f.job === "string" &&
            f.job
          );
        })
        .map(function (f) {
          return { id: f.id.slice(0, 80), job: f.job.slice(0, 20) };
        })
        .slice(-CS.BUILD_LIST_MAX),
      seen: (Array.isArray(raw.seen) ? raw.seen : [])
        .filter(function (x) {
          return typeof x === "string" && x;
        })
        .slice(-CS.BUILD_LIST_MAX),
      names: (Array.isArray(raw.names) ? raw.names : [])
        .filter(function (x) {
          return typeof x === "string" && x;
        })
        .map(function (x) {
          return x.slice(0, 200);
        })
        .slice(-CS.BUILD_LIST_MAX),
      created: num(raw.created),
      updated: num(raw.updated),
    };
  };
  /**
   * Cycle 47 (review S2): a build of this commander that a pasted list grew from (the build copied to Moxfield and
   * pasted back): its starting list plus its picks (`names`) share at least 60% of the new list's cards, as for any
   * edited deck. Returns {key: its cs:deck2 key, id, state, overlap} or null.
   */
  CS.BUILD_SOURCE_MIN = 10; // picks a build needs before a pasted deck can be it coming back
  CS.findBuildSource = function (store, commanderName, newKeys) {
    var newSet = {};
    (newKeys || []).forEach(function (k) {
      newSet[k] = true;
    });
    var best = null;
    store
      .keys()
      .filter(function (k) {
        return k.indexOf("build:") === 0;
      })
      .forEach(function (k) {
        var id = k.slice(6);
        var rec = CS.cleanBuild(store.get(k, null));
        if (!rec || rec.newer || CS.nameKey(rec.commander) !== CS.nameKey(commanderName)) return;
        // repeat review note 1: a build with only a few picks (a one-card paste matched an empty one) isn't a
        // finished deck coming back
        if (rec.names.length < CS.BUILD_SOURCE_MIN) return;
        var state = CS.readDeckState(store, id);
        if (!state || !Object.keys(state.decisions).length) return;
        var have = {};
        CS.parseExport(rec.text).cards.forEach(function (c) {
          if (!c.side) have[CS.nameKey(c.name)] = true;
        });
        rec.names.forEach(function (n) {
          have[n] = true;
        });
        var keys = Object.keys(have);
        var shared = keys.filter(function (x) {
          return newSet[x];
        }).length;
        var size = Math.max(keys.length, (newKeys || []).length);
        var overlap = size ? shared / size : 0;
        if (overlap < CARRY_MIN) return;
        if (!best || overlap > best.overlap || (overlap === best.overlap && (state.updated || 0) > (best.state.updated || 0)))
          best = { key: CS.deckKey(id), id: id, state: state, overlap: overlap };
      });
    return best;
  };

  /** Cycle 47: the builds that can be opened again (those with a list), newest first: [{id, rec}]. */
  CS.savedBuilds = function (store) {
    return store
      .keys()
      .filter(function (k) {
        return k.indexOf("build:") === 0;
      })
      .map(function (k) {
        return { id: k.slice(6), rec: CS.cleanBuild(store.get(k, null)) };
      })
      .filter(function (e) {
        return e.rec && !e.rec.newer && e.rec.text.trim();
      })
      .sort(function (a, b) {
        return (b.rec.updated || 0) - (a.rec.updated || 0);
      });
  };

  // ---------------------------------------------------------------- your decks (cycle 52)

  /** Storage key (without "cs:") of a pasted deck on the first screen's Your decks list. */
  CS.recentKey = function (deckId) {
    return "recent:" + deckId;
  };
  CS.RECENT_V = 1;
  CS.RECENT_MAX = 10; // the list keeps the ten decks opened last
  CS.RECENT_TEXT_MAX = 30000; // review note 2: a 100-card export is under about 10,000 characters; storage is shared
  /**
   * Cycle 52 (pasting a list on a phone felt disjointed): a pasted deck kept so it opens again with one tap,
   * saved as cs:recent:<deck id>: {v: 1, commander (the main commander's name), partner (the second's name, "none"
   * or ""), text (the pasted list), size (its card count), opened (when it was last loaded)}. Builds have their own
   * list (cs:build).
   */
  CS.newRecent = function (o, now) {
    var x = o || {};
    return {
      v: 1,
      commander: String(x.commander || ""),
      partner: String(x.partner || ""),
      text: String(x.text || ""),
      size: typeof x.size === "number" && isFinite(x.size) && x.size >= 0 ? Math.floor(x.size) : 0,
      opened: now || 0,
    };
  };
  /** Cycle 52: a Your decks entry as read back: checked field by field; null when unusable; {newer: true} from a newer page. */
  CS.cleanRecent = function (raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    if (typeof raw.v === "number" && raw.v > CS.RECENT_V) return { newer: true };
    if (raw.v !== 1) return null;
    if (typeof raw.commander !== "string" || !raw.commander.trim() || raw.commander.length > 300) return null;
    if (typeof raw.text !== "string" || !raw.text.trim() || raw.text.length > CS.RECENT_TEXT_MAX) return null;
    var num = function (x) {
      return typeof x === "number" && isFinite(x) && x >= 0 ? x : 0;
    };
    return {
      v: 1,
      commander: raw.commander,
      partner: typeof raw.partner === "string" ? raw.partner.slice(0, 300) : "",
      text: raw.text,
      size: Math.floor(num(raw.size)),
      opened: num(raw.opened),
    };
  };
  /** Cycle 52: the Your decks entries, opened last first: [{id, rec}] (unusable and newer-page entries left out). */
  CS.savedRecents = function (store) {
    return store
      .keys()
      .filter(function (k) {
        return k.indexOf("recent:") === 0;
      })
      .map(function (k) {
        return { id: k.slice(7), rec: CS.cleanRecent(store.get(k, null)) };
      })
      .filter(function (e) {
        return e.id && e.rec && !e.rec.newer;
      })
      .sort(function (a, b) {
        return (b.rec.opened || 0) - (a.rec.opened || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      });
  };
  function sameList(a, b) {
    var norm = function (t) {
      return String(t).replace(/\r\n?/g, "\n").trim();
    };
    return norm(a) === norm(b);
  }
  CS.RECENT_VERSION_MIN = 0.9; // cards shared for an unswiped entry to count as an earlier version of this list
  /**
   * Cycle 52: puts a deck on Your decks and tidies the list. Entries it replaces go: the same list read with another
   * commander, and an earlier version that was never swiped (same commander, 90% of cards shared, no swipes or cuts
   * of its own: a deck edited in Moxfield before its first swipe). Review M1: a deck with swipes stays, since two
   * decks for one commander often share 60-70% of their cards (a precon and its upgrade); the version a deck's
   * swipes were carried from goes only once the carry is final (the page's noteChange, review M2). The oldest past
   * RECENT_MAX go, and so do unusable entries. A newer page's entry is never changed or removed. When storage is
   * full, the entries that would go anyway (and the oldest) go first, then the save is tried once more (review
   * note 2). Returns false when nothing was saved.
   */
  CS.rememberDeck = function (store, deckId, rec) {
    if (!deckId || !rec || !rec.commander || !rec.text || !String(rec.text).trim() || rec.text.length > CS.RECENT_TEXT_MAX)
      return false;
    var had = CS.cleanRecent(store.get(CS.recentKey(deckId), null));
    if (had && had.newer) return false;
    var newKeys = CS.deckKeys(CS.parseExport(rec.text).cards);
    var unswipedVersion = function (e) {
      if (CS.nameKey(e.rec.commander) !== CS.nameKey(rec.commander)) return false;
      var st = CS.readDeckState(store, e.id);
      if (st && (Object.keys(st.decisions || {}).length || Object.keys(st.cuts || {}).length)) return false;
      var have = {};
      var keys = CS.deckKeys(CS.parseExport(e.rec.text).cards);
      keys.forEach(function (k) {
        have[k] = true;
      });
      var shared = newKeys.filter(function (k) {
        return have[k];
      }).length;
      var size = Math.max(keys.length, newKeys.length);
      return size > 0 && shared / size >= CS.RECENT_VERSION_MIN;
    };
    var tidy = function (room) {
      store.keys().forEach(function (k) {
        // unusable entries (never a newer page's)
        if (k.indexOf("recent:") === 0 && k.length > 7 && CS.cleanRecent(store.get(k, null)) === null) store.remove(k);
      });
      var kept = 0;
      CS.savedRecents(store).forEach(function (e) {
        if (e.id === deckId) return;
        if (sameList(e.rec.text, rec.text) || unswipedVersion(e) || kept >= room) store.remove(CS.recentKey(e.id));
        else kept++;
      });
    };
    if (!store.set(CS.recentKey(deckId), rec)) {
      tidy(CS.RECENT_MAX - 2);
      if (!store.set(CS.recentKey(deckId), rec)) return false;
    }
    tidy(CS.RECENT_MAX - 1);
    return true;
  };
  /** Cycle 52: takes a deck off Your decks (its swipes stay saved). An entry from a newer page stays. */
  CS.forgetDeck = function (store, deckId) {
    var had = CS.cleanRecent(store.get(CS.recentKey(deckId), null));
    if (had && had.newer) return false;
    return store.remove(CS.recentKey(deckId));
  };

  // ---------------------------------------------------------------- decks like yours (cycle 75, labs 68-69)

  /**
   * Cycle 75: Best for your deck learns from real decklists. For each commander a small derived file (a "table")
   * holds its most-played cards and, for every pair of them, how much having one pulls the other in (EASE, Steck
   * 2019, fitted offline on a published snapshot of EDHREC's decks; no deck lists ship, only these weights and
   * play shares). A card's pull is the sum over the cards already in the deck. A small net blends the pull with
   * today's terms. Lands keep the places today's order gives them, and a new card takes the better of today's
   * place and the blend's. With no table for a commander, today's order stands.
   * Cycle 76: so does a card that fills a role the deck is clearly short on (its need match above the model's
   * `needMin`); on fresh decks the blend alone ranked mana picks for a deck short on mana too low.
   * CS.TABLE_BASE is the one place that says where the files live.
   */
  CS.TABLE_BASE = "https://iconick42.github.io/commander-swipe-data/t/";
  CS.BLEND_URL = "data/blend.json";
  CS.NEW_CARD_FROM = "2025-07-01"; // cards first printed on or after this day are newer than the snapshot
  CS.tableKey = function (name) {
    return String(name == null ? "" : name)
      .split(" // ")[0]
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  };
  CS.tableUrl = function (slug) {
    return slug ? CS.TABLE_BASE + slug + ".json" : null;
  };
  /**
   * Reads a table file's JSON. Null when it isn't one (the page then keeps today's order). The weights are half of
   * a symmetric table as text, row by row above the diagonal: a letter a-z is a run of 1-26 zeros, any other
   * character is one whole number, its code minus 63. weight[j][i] = r[j][i] * s * d[j] / d[i].
   */
  CS.tableRead = function (j) {
    if (!j || j.v !== 2 || !Array.isArray(j.cards) || !Array.isArray(j.sh) || !Array.isArray(j.d) || typeof j.t !== "string") return null;
    var V = j.cards.length;
    if (V < 2 || j.sh.length !== V || j.d.length !== V || !(j.s > 0)) return null;
    var q = new Int8Array(V * V),
      t = j.t,
      r = 0,
      c = 1,
      left = (V * (V - 1)) / 2;
    for (var p = 0; p < t.length; p++) {
      var code = t.charCodeAt(p),
        run = code >= 97 ? code - 96 : 1,
        val = code >= 97 ? 0 : code - 63;
      if (code > 122 || val < -127 || val > 127 || run > left) return null;
      left -= run;
      if (val) {
        q[r * V + c] = val;
        q[c * V + r] = val;
      }
      c += run;
      while (c >= V && r < V - 1) {
        r++;
        c = c - V + r + 1;
      }
    }
    if (left !== 0) return null;
    var d = new Float64Array(V);
    for (var x = 0; x < V; x++) {
      d[x] = +j.d[x];
      if (!(d[x] > 0)) return null;
    }
    var idx = {},
      share = {};
    Object.keys(j.a || {}).forEach(function (nm) {
      share[CS.tableKey(nm)] = j.a[nm] / 1000;
    });
    for (var i = 0; i < V; i++) {
      var k = CS.tableKey(j.cards[i]);
      if (idx[k] == null) idx[k] = i;
      share[k] = j.sh[i] / 1000;
    }
    return { n: j.n || 0, V: V, cards: j.cards, idx: idx, share: share, q: q, d: d, s: j.s };
  };
  /**
   * The pull of every table card from the deck as it stands. `deckNames`: every card in the deck, commanders and
   * lands included. Returns { e: pull per table card, kept: how many deck cards the table knows }.
   */
  CS.tableScores = function (tab, deckNames) {
    var V = tab.V,
      seen = {},
      rows = [];
    (deckNames || []).forEach(function (nm) {
      var j = tab.idx[CS.tableKey(nm)];
      if (j != null && !seen[j]) {
        seen[j] = true;
        rows.push(j);
      }
    });
    var sum = new Float64Array(V);
    for (var r = 0; r < rows.length; r++) {
      var o = rows[r] * V,
        dj = tab.d[rows[r]];
      for (var i = 0; i < V; i++) sum[i] += tab.q[o + i] * dj;
    }
    for (var x = 0; x < V; x++) sum[x] *= tab.s / tab.d[x];
    return { e: sum, kept: rows.length };
  };
  /** One card's blend inputs by name. `it`: { name, rec, on, inc, syn, fit, str, plan, pop, isNew }; `tv`: its table values. */
  function blendValue(name, it, tv) {
    var on = it.on ? 1 : 0;
    var f = Math.max(0, Math.min(100, it.fit || 0)) / 100;
    var st = Math.max(0, Math.min(100, it.str || 0)) / 100;
    switch (name) {
      case "rec":
        return it.rec || 0;
      case "inc":
        return on ? it.inc || 0 : 0;
      case "inc2":
        return on ? (it.inc || 0) * (it.inc || 0) : 0;
      case "syn":
        return on ? it.syn || 0 : 0;
      case "fit":
        return f;
      case "str":
        return st;
      case "plan":
        return it.plan === 1 || it.plan === -1 ? it.plan : 0;
      case "offpage":
        return on ? 0 : 1;
      case "pop":
        return it.pop || 0;
      case "offfit":
        return on ? 0 : f;
      case "offstr":
        return on ? 0 : st;
      case "offpop":
        return on ? 0 : it.pop || 0;
      case "new":
        return it.isNew ? 1 : 0;
      case "newfit":
        return it.isNew ? f : 0;
      case "t_e":
        return tv.e;
      case "t_in":
        return tv.inT;
      case "t_kept":
        return tv.kept;
      case "t_sh":
        return tv.sh;
    }
    return 0;
  }
  /** A land for the blend: a land on its front face and nothing else (an artifact land or a land creature is a spell here). */
  CS.blendLand = function (slim) {
    var t = String((slim && (slim.frontType || slim.typeLine)) || "").split("//")[0];
    return /\bLand\b/.test(t) && !/Creature|Artifact|Enchantment|Instant|Sorcery|Planeswalker|Battle/.test(t);
  };
  /**
   * One pool card as CS.blendScores takes it. `rec`: its EDHREC numbers when the commander's page lists it, else
   * null; `fit` (tie-in), `strength`, `plan` as CS.recScore takes them; `today`: its CS.recScore; `need`: fitScore's
   * need match (an object or its 0-1 score), cycle 76.
   */
  // The shipped v1 network was trained before draw sources and payoffs were separated.
  // Use its frozen feature definitions only at inference, never for display, list fit or cuts.
  CS.blendV1Card = function (s) {
    if (!s || !/draw/i.test(s.text || s.oracle || "")) return s;
    var v = Object.assign({}, s, { _blendSchema:1 });
    if (s.faces) v.faces = s.faces.map(CS.blendV1Card);
    return v;
  };

  CS.blendItem = function (slim, rec, fit, strength, plan, today, need) {
    var on = !!(rec && rec.onEdhrec);
    return {
      name: slim.name,
      rec: today,
      on: on,
      inc: on ? rec.inclusion || 0 : 0,
      syn: on ? rec.synergy || 0 : 0,
      fit: typeof fit === "number" ? fit : 0,
      str: typeof strength === "number" ? strength : CS.strength(slim).score,
      plan: plan,
      pop: CS.popularity(slim),
      isNew: !!(slim.released && slim.released >= CS.NEW_CARD_FROM),
      land: CS.blendLand(slim),
      need: need && typeof need === "object" ? +need.score || 0 : typeof need === "number" ? need : 0,
    };
  };
  function blendNet(model, x) {
    var h = x.map(function (v, k) {
      return (v - model.mu[k]) / model.sd[k];
    });
    for (var l = 0; l < model.layers.length; l++) {
      var W = model.layers[l].w,
        b = model.layers[l].b,
        o = new Array(W.length);
      for (var r = 0; r < W.length; r++) {
        var s = b[r],
          w = W[r];
        for (var k = 0; k < w.length; k++) s += w[k] * h[k];
        o[r] = l < model.layers.length - 1 && s < 0 ? 0 : s;
      }
      h = o;
    }
    return h[0];
  }
  /**
   * Scores for Best for your deck from the blend. `items`: one per pool card, { name, rec (today's CS.recScore),
   * on, inc, syn, fit (tie-in 0-100), str (0-100), plan, pop, isNew, land }. `tab` from CS.tableRead, `deckNames`
   * the deck as it stands. Returns one score per item (higher first; ties go by today's score, then name), or null
   * when the model or the table is missing.
   */
  CS.blendScores = function (items, model, tab, deckNames) {
    if (!model || !tab || !Array.isArray(model.feats) || !Array.isArray(model.layers) || !items || !items.length) return null;
    var n = items.length;
    var ts = CS.tableScores(tab, deckNames);
    var tvs = items.map(function (it) {
      var k = CS.tableKey(it.name),
        j = tab.idx[k];
      return { e: j == null ? 0 : ts.e[j], inT: j == null ? 0 : 1, kept: ts.kept / 100, sh: tab.share[k] || 0 };
    });
    var byRec = function (a, b) {
      return (items[b].rec || 0) - (items[a].rec || 0) || (items[a].name < items[b].name ? -1 : items[a].name > items[b].name ? 1 : 0);
    };
    var all = items.map(function (x, i) {
      return i;
    });
    // candidates: the top cards by each of a few strong columns; the rest keep today's order below them
    var cand = new Array(n);
    var K = Math.min(model.topk || 150, n - 1);
    (model.cand || ["rec"]).forEach(function (cn) {
      var v = items.map(function (it, i) {
        return blendValue(cn, it, tvs[i]);
      });
      all
        .slice()
        .sort(function (a, b) {
          return v[b] - v[a] || byRec(a, b);
        })
        .slice(0, K)
        .forEach(function (i) {
          cand[i] = true;
        });
    });
    var out = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      if (cand[i] && !items[i].land) {
        var x = model.feats.map(function (fn) {
          return blendValue(fn, items[i], tvs[i]);
        });
        out[i] = Math.max(-1e4, Math.min(1e4, blendNet(model, x)));
      } else out[i] = -1e6 + (items[i].rec || 0);
    }
    // lands keep today's places; a new card takes the better of today's place and the blend's
    var ref = all.slice().sort(byRec);
    var pos = new Array(n);
    ref.forEach(function (i, p) {
      pos[i] = p;
    });
    var needMin = typeof model.needMin === "number" ? model.needMin : null;
    var needy = function (i) {
      return needMin != null && !items[i].land && (items[i].need || 0) > needMin;
    };
    var held = ref.filter(function (i) {
      return items[i].land || (model.newRule && items[i].isNew) || needy(i);
    });
    if (held.length && held.length < n) {
      var isHeld = {};
      held.forEach(function (i) {
        isHeld[i] = true;
      });
      var nl = [];
      for (var q = 0; q < n; q++) if (!isHeld[q]) nl.push(out[q]);
      nl.sort(function (a, b) {
        return b - a;
      });
      held.forEach(function (i, j) {
        var k = pos[i] - j;
        if (!items[i].land && ((model.newRule === "best" && items[i].isNew) || needy(i))) {
          var lo = 0,
            hi = nl.length;
          while (lo < hi) {
            var mid = (lo + hi) >> 1;
            if (nl[mid] > out[i]) lo = mid + 1;
            else hi = mid;
          }
          if (lo < k) k = lo;
        }
        out[i] = k <= 0 ? nl[0] + 1 + (held.length - j) * 1e-9 : k >= nl.length ? nl[nl.length - 1] - 1 - j * 1e-9 : (nl[k - 1] + nl[k]) / 2;
      });
    }
    return out;
  };

  // ---------------------------------------------------------------- how it closes (cycle 89)

  /**
   * Cycle 89 (plan review Dec 11, step 2: help decks close out games; many decks win by combat or by
   * grinding an edge, rarely by one named finisher): the closing check and the Closers pile. A closer is a card the
   * finisher rules list (CS.gamePlan's wins, main or backup; CS.isFinisher for cards outside the deck), a card owners
   * file as a finisher often enough (data/closers.json: the owner-finisher propensity, fitted offline on the plan
   * test's TUNE-half commanders only), or a card Scryfall Tagger marks as a closer the text rules miss (overrun, extra
   * combat, mass can't-block, mass theft, damage to each opponent, damage multipliers, alternate wins, extra turns,
   * poison, forced attacks, milling opponents; never Tagger's "alternate loss condition", which means ways for YOU to
   * lose). The commander counts when it closes.
   * data/closers.json: {v: 1, codes: {letter: Tagger tag}, cards: {name key: "NN" + letters}}: NN is the propensity in
   * percent (left out when owners file the card too rarely to say), each letter one Tagger closer tag. The file is
   * optional: without it the finisher rules work alone.
   */
  var CLOSER_CARDS = null;
  var CLOSER_CODES = {};
  CS.CLOSER_URL = "data/closers.json";
  CS.setClosers = function (data) {
    CLOSER_CARDS =
      data &&
      data.v === 1 &&
      data.cards &&
      typeof data.cards === "object" &&
      !Array.isArray(data.cards)
        ? data.cards
        : null;
    CLOSER_CODES =
      CLOSER_CARDS && data.codes && typeof data.codes === "object"
        ? data.codes
        : {};
    return !!CLOSER_CARDS;
  };
  CS.hasClosers = function () {
    return !!CLOSER_CARDS;
  };
  /** One card's closer data by name: {p: 0-1 or null, tags: [Tagger tag]}, or null. */
  CS.closerInfo = function (name) {
    var s = CLOSER_CARDS && name ? CLOSER_CARDS[CS.nameKey(name)] : null;
    if (typeof s !== "string" || !s) return null;
    var m = /^(\d{1,2})?([a-z]*)$/.exec(s);
    if (!m) return null;
    return {
      p: m[1] ? parseInt(m[1], 10) / 100 : null,
      tags: m[2]
        .split("")
        .map(function (ch) {
          return CLOSER_CODES[ch] || "";
        })
        .filter(Boolean),
    };
  };

  // closer types, in the order the check lists them
  CS.CLOSER_TYPES = {
    swing: "team swing",
    cmdr: "commander damage",
    drain: "drain",
    burn: "burn",
    combo: "combo",
    big: "big threat",
    alt: "alt win",
    turns: "extra turns",
    mill: "mill",
    poison: "poison",
    goad: "forced attacks",
    other: "closer",
  };
  // owner-finisher propensity at which a card is a closer by itself (and a backup closer counts as main); tuned on TUNE
  CS.CLOSER_PROP = 0.15;
  // the propensity a closer gets in the pile's order when owners file it too rarely to say
  CS.CLOSER_PRIOR = 0.05;
  // cards seen by turn 8: a 7-card hand and 8 draws (on the draw); no mulligans
  CS.CLOSE_SEEN = 15;
  // the finisher reasons (CS.gameKinds, CS.routeWin, CS.gamePlan) as closer types
  var WHY_TYPE = {
    "wins the game outright": "alt",
    "takes extra turns": "turns",
    "drains the table": "drain",
    "pumps your whole team": "swing",
    "grows with your board": "big",
    "hits every opponent": "burn",
    "attacks using toughness": "swing",
    "turns spare mana into damage": "burn",
    "wins another way (an alternate win, extra turns or poison)": "alt",
    "drains the table as creatures die": "drain",
    "turns life gain into lost life": "drain",
    "deals damage as you cast spells": "burn",
    "punishes opponents for drawing": "drain",
    "turns your board into damage": "burn",
    "turns land drops into damage or an army": "burn",
    "hits every opponent again and again": "drain",
    "mills opponents out": "mill",
    "gives an extra combat": "swing",
    "makes your commander lethal": "cmdr",
    "turns your artifacts into an army": "swing",
    "pumps the team": "swing",
    "makes forced attacks pay off": "goad",
    "doubles the damage that gets through": "swing",
    "grows the whole team": "swing",
    "gets the team through": "swing",
    "gets your commander through": "cmdr",
    "wipes opponents' creatures (yours stay bigger)": "swing",
    "a huge flier or trampler": "big",
    "a huge body, put into play for free": "big",
  };
  // Tagger closer tags: [type, reason, main]. Team-swing tags count only in a creature deck (combat: 20+ creatures and
  // token makers); a forced attack or a mill tag is backup, as owners rarely file those as finishers (cycle 88)
  var CLOSER_TAG = {
    overrun: ["swing", "pumps the team for a swing", true, true],
    "extra-combat-phase": ["swing", "gives an extra combat", true, true],
    "prevent-mass-blockers": ["swing", "stops blockers", true, true],
    "theft-mass": ["swing", "steals creatures to swing", true, true],
    "alternate-win-condition": ["alt", "wins another way", true],
    "extra-turn": ["turns", "takes extra turns", true],
    "poison-opponents": ["poison", "poisons every opponent", true],
    "burn-player-each": ["burn", "hits every opponent", false],
    "damage-multiplier": ["burn", "doubles damage", false],
    "force-attacker": ["goad", "makes creatures attack", false],
    "synergy-goad": ["goad", "pays off goad", false],
    "mill-opponent": ["mill", "mills opponents", false],
    "mill-each": ["mill", "mills every player", false],
  };
  CS.closerTypeOf = function (why) {
    if (!why) return null;
    if (/^commander damage\b/.test(why)) return "cmdr";
    return WHY_TYPE[why] || "other";
  };
  // a card's closing type from its text alone, for a card owners file as a finisher that no rule reads (as wins-by's kinds).
  // c89-fix (review S2): a body that wins by itself (CS.isBigBody: annihilator, 10+ power) is a big threat before its mill
  // (Ulamog, the Defiler). Review M1: with `millOut` false (the deck doesn't win by milling opponents out) milling is the
  // last resort, so a card that also drains or burns reads that way, and "mill" means milling is all it does to close
  function closerKindByText(t, slim, millOut) {
    var bare = String(t.text || "").replace(/\([^)]*\)/g, "");
    if (
      /\byou win the game\b|\b(each|target) opponent loses the game\b/.test(bare)
    )
      return "alt";
    if (/\binfect\b|\btoxic \d|\bpoison counters?\b/.test(bare)) return "poison";
    if (/\bextra turn\b/.test(bare)) return "turns";
    if (CS.isBigBody(t, slim)) return "big";
    var mills =
      /\b(target player|target opponent|each opponent|that player)( \w+)? mills?\b/.test(
        bare,
      ) || !!(t.gives && t.gives.oppmill && !(t.typeOnly && t.typeOnly.oppmill));
    if (mills && millOut) return "mill";
    if (
      /\b(each|target) opponent loses\b|\bloses (x|\d+|that much) life\b/.test(
        bare,
      )
    )
      return "drain";
    if (
      /\bdeals? (x|\d+|that much) damage to (each opponent|any target|target player|target opponent)|\bdamage to each opponent\b/.test(
        bare,
      )
    )
      return "burn";
    if (
      /\b(equipped|enchanted) creature (gets \+|has double strike|gains double strike)/.test(
        bare,
      ) &&
      (t.gives.gear || t.gives.heroic)
    )
      return "cmdr";
    if (
      /\bcreatures you control (get|gain|have)\b|\badditional combat\b/.test(bare)
    )
      return "swing";
    var ty = String(
      (slim && (slim.frontType || slim.typeLine)) || "",
    ).toLowerCase();
    if (
      /\bcreature\b/.test(ty) &&
      typeof slim.power === "number" &&
      slim.power >= 5
    )
      return "big";
    return mills ? "mill" : null;
  }
  /**
   * c89-fix (review S5): the plan the closers follow, read as CS.routeWin reads it: the player's answer when there is one
   * (route.kind and also). CS.planRead gives the app's own read for an answered route (route.read), which the answer
   * replaced.
   */
  function closeRead(route) {
    return CS.planRead(
      route && route.answered
        ? { kind: route.kind, also: route.also || [] }
        : route,
    );
  }
  // c89-fix (review S4): with a commander that closes by commander damage (CS.commanderCloses' "cmdr"), a card that gets a
  // creature through or makes one hit count closes with it in any deck (the finisher list keeps this to voltron reads):
  // routeWin's "gets your commander through" text on gear, a spell or a land (Rogue's Passage), gear that makes it lethal
  // (+4 power, double strike) or that grants evasion the commander lacks (flying, menace, shadow; trample only with
  // growth, as Power Fist: plain trample gear was cycle 88's Shadowspear noise)
  var CMDR_THROUGH =
    /\b(equipped|enchanted|target) creature (gets [^.]*and )?(has|gains?) [^.]*\b(double strike|infect|can't be blocked(?! (by|except)))\b|\b(equipped|enchanted|target) creature can't be blocked\b(?! (by|except))|\b(equipped|enchanted) creature gets \+([4-9]|\d\d)\//;
  var CMDR_TRAMPLE = /\b(equipped|enchanted) creature (gets [^.]*and )?(has|gains?) [^.]*\btrample\b/;
  var CMDR_GROW =
    /\+1\/\+1 counters? on (it|equipped creature|enchanted creature)\b|\b(equipped|enchanted) creature gets \+([2-9]|\d\d)\//;
  function cmdrThrough(t, land, cmdText) {
    if (!t || !(land || (t.gives && (t.gives.gear || t.gives.heroic))))
      return false;
    var bare = String(t.text || "").replace(/\([^)]*\)/g, "");
    if (CMDR_THROUGH.test(bare)) return true;
    if (land) return false;
    var own = String(cmdText || "").replace(/\([^)]*\)/g, "");
    var evade = ["flying", "menace", "shadow", "horsemanship"].filter(
      function (k) {
        // a keyword line of the commander's own ("flying", "flying, first strike")
        return !new RegExp("(^|\\n)([a-z ]+, )*" + k + "\\b").test(own);
      },
    );
    return (
      (evade.length > 0 &&
        new RegExp(
          "\\b(equipped|enchanted) creature (gets [^.]*and )?(has|gains?) [^.]*\\b(" +
            evade.join("|") +
            ")\\b",
        ).test(bare)) ||
      (CMDR_TRAMPLE.test(bare) && CMDR_GROW.test(bare))
    );
  }
  /** A forced attack helps close only when it can catch several creatures or keeps coming. One goad, once, doesn't. */
  function forcesOnce(t) {
    var lines = String(t.text || "").replace(/\([^)]*\)/g, "").toLowerCase().split("\n").filter(function (s) {
      return /\bgoad(s|ed)?\b|\battacks?\b[^.]*\bif able\b/.test(s);
    });
    return lines.length > 0 && lines.every(function (s) {
      return !/\b(whenever|at the beginning|all|each|every|creatures|any number)\b|\b(equipped|enchanted) (creature|player)\b/.test(s.replace(/\beach (combat|turn)\b/g, ""));
    });
  }
  /** Cycle 89: a deck that wins in combat with its team: 20+ creatures and token makers (Tagger's team-swing tags count there). */
  CS.closeCombat = function (profile, slims) {
    var byId = {};
    (slims || []).forEach(function (s) {
      if (s) byId[s.id] = s;
    });
    var n = 0;
    ((profile && profile.cards) || []).forEach(function (c) {
      if (c.land || c.commander) return;
      var s = byId[c.id];
      // without the slim cards, a creature type stands in for the type line
      var creature = s ? /\bcreature\b/i.test(String(s.frontType || s.typeLine || "").split("//")[0]) : Object.keys(c.subtypes || {}).length > 0;
      if (creature || (c.gives && c.gives.bodies)) n += c.copies > 1 ? c.copies : 1;
    });
    return n >= 20;
  };
  /**
   * Cycle 89: whether one card closes games for this deck. Returns {type, why, main, p} or null. `opts`: {traits,
   * combat (CS.closeCombat), rulesDone (the finisher rules were already applied, as for the deck's own cards, which
   * CS.gamePlan reads)}. Sources in order: the finisher rules, Tagger closer tags, then the owner propensity: a card at
   * CS.CLOSER_PROP or more is a closer, and a main one even when a rule alone calls it backup (why is null when only
   * the propensity says so: its type is then the whole reason).
   * c89-fix: a mill closer (a rule, a Tagger tag or its text) counts only when milling opponents out is the deck's win
   * (review M1, cycle 88's rule; closeRead, as CS.routeWin); a card the propensity makes main takes its type from its
   * own text before a Tagger tag's (review S2); with opts.cmdType "cmdr" (the commander closes by commander damage),
   * gear and lands that get it through are backup closers (review S4).
   */
  CS.closerOf = function (slim, profile, opts) {
    if (!slim) return null;
    opts = opts || {};
    var t = opts.traits || CS.cardTraits(slim);
    var info = CS.closerInfo(slim.name);
    var p = info ? info.p : null;
    var land = isLandSlim(slim);
    var route = profile && profile.route;
    var millOut = routeWins(route).indexOf("mill") !== -1;
    var hit = null;
    if (!opts.rulesDone && !land) {
      var why = CS.gameKinds(t, slim).win[0] || CS.routeWin(t, slim, route);
      if (why) {
        var small =
          SMALL_DRAIN_WHY[why] &&
          !(
            route &&
            [route.kind].concat(route.also || []).some(function (k) {
              return DRAIN_ROUTES[k];
            })
          ) &&
          !DRAIN_SCALES.test(String(t.text || "").replace(/\([^)]*\)/g, ""));
        hit = {
          type: CS.closerTypeOf(why),
          why: why,
          main: !BACKUP_WHY[why] && !small,
        };
      } else if (
        profile &&
        CS.isBigBody(t, slim) &&
        CS.isCheatPayload(t, profile)
      )
        hit = {
          type: "big",
          why: "a huge body, put into play for free",
          main: true,
        };
    }
    if (!hit && info && !land) {
      var combat = opts.combat != null ? opts.combat : CS.closeCombat(profile);
      info.tags.some(function (tag) {
        var d = CLOSER_TAG[tag];
        if (!d || (d[3] && !combat) || (d[0] === "mill" && !millOut) || (tag === "force-attacker" && forcesOnce(t))) return false;
        hit = { type: d[0], why: d[1], main: d[2], tag: true };
        return true;
      });
    }
    if (
      !hit &&
      opts.cmdType === "cmdr" &&
      cmdrThrough(t, land, profile && profile.commander && profile.commander.text)
    )
      hit = { type: "cmdr", why: "gets your commander through", main: false };
    if (p != null && p >= CS.CLOSER_PROP) {
      // owners finish with it: its own text says how (no "a finisher" filler: the type is the reason), else a Tagger
      // tag's type; a card whose only closing text (or only tag) is milling closes only a deck that mills opponents out
      var kind = closerKindByText(t, slim, millOut);
      var offMill =
        !millOut &&
        (kind === "mill" ||
          (!kind &&
            !!info &&
            info.tags.some(function (tag) {
              return CLOSER_TAG[tag] && CLOSER_TAG[tag][0] === "mill";
            })));
      if (!hit) {
        if (offMill) return null;
        hit = { type: kind || "other", why: null, main: true };
      } else {
        if (hit.tag && kind && !offMill && kind !== hit.type) {
          hit.type = kind;
          hit.why = null;
        }
        hit.main = true;
      }
    }
    if (!hit) return null;
    return { type: hit.type, why: hit.why, main: hit.main, p: p };
  };
  // a creature that gets through (the commander as a closer)
  var EVADES =
    /\b(flying|trample|menace|shadow|horsemanship|can't be blocked|double strike|infect)\b/;
  /**
   * Cycle 89: how the commander closes, or null. The finisher list's commander entry (commander damage by its gear or
   * its own growth, a drain like Zurgo's), a Tagger closer tag, or a creature commander that gets through and grows
   * (counters on itself or on target creatures, as The Wise Mothman does) or hits hard (power 5+).
   */
  CS.commanderCloses = function (profile, slims, game) {
    var cmd = profile && profile.commander;
    if (!cmd) return null;
    var hit = null;
    ((game && game.wins) || []).some(function (w) {
      if (!w.commander) return false;
      hit = { type: CS.closerTypeOf(w.why), why: w.why };
      return true;
    });
    if (hit) return hit;
    var byId = {};
    (slims || []).forEach(function (s) {
      if (s) byId[s.id] = s;
    });
    (cmd.parts || [cmd]).some(function (c) {
      var s = byId[c.id];
      if (!s) return false;
      var info = CS.closerInfo(s.name);
      (info ? info.tags : []).some(function (tag) {
        var d = CLOSER_TAG[tag];
        if (!d || !d[2]) return false;
        hit = { type: d[0], why: d[1] };
        return true;
      });
      if (hit) return true;
      var ty = String(s.frontType || s.typeLine || "").toLowerCase();
      var bare = String(c.text || "").replace(/\([^)]*\)/g, "");
      // a repeat drain on the commander closes: it is always there (Zurgo Stormrender's "otherwise, each opponent loses 1 life")
      var drain = /\b(whenever|at the beginning of)\b[^\n]*\b(each opponent loses \d+ life|deals? \d+ damage to each opponent)\b/.exec(bare);
      if (drain) {
        hit = { type: /damage/.test(drain[2]) ? "burn" : "drain", why: "drains the table" };
        return true;
      }
      if (
        !/\bcreature\b/.test(ty) ||
        !EVADES.test(bare.replace(/\bcan't be blocked by\b[^.]*/g, ""))
      )
        return false;
      var grows =
        CS.selfGrows(c) ||
        (/\bput (a|an|one|two|x|that many|\d+) \+1\/\+1 counters? on (each of )?(up to (one|two|x|\w+) )?(other )?target creatures?\b/.test(
          bare,
        )
          ? "grows itself with counters"
          : null);
      if (grows || (typeof s.power === "number" && s.power >= 5))
        hit = {
          type: "cmdr",
          why: "commander damage" + (grows ? ", it " + grows : ""),
        };
      return !!hit;
    });
    return hit;
  };
  /**
   * Cycle 89: what a tutor can find: ["any"] or card types ("creature", "equipment" ...); null when it isn't one.
   * c89-fix (review S1): a search with no card type finds any card only when nothing else limits it. A land search
   * finds ["land"], never a closer (Tempt with Discovery, Expedition Map); a creature type reads as itself, so the
   * closer's type line must carry it (Elvish Harbinger's Elf card; re-check of the fix round); quantity words are filler
   * ("up to that many land cards", "exactly two cards": Scapeshift, Burning-Rune Demon), and a second "or a ... card"
   * counts too (Starfield Shepherd); a noncreature subtype reads as itself (a Vehicle card); a "permanent card" is any nonland
   * permanent; "and/or graveyard" searches read too (Finale of Devastation); a stated mana value limit is kept as
   * `mv` ([low, high]: Urza's Saga's "mana cost {0} or {1}" can't find a 3-mana card).
   */
  var TUTOR_TYPES = ["creature", "artifact", "enchantment", "instant", "sorcery", "planeswalker", "battle", "equipment", "aura"];
  var TUTOR_LAND = /^(lands?|basic|plains|islands?|swamps?|mountains?|forests?|gates?|deserts?|locus|lairs?|caves?|towns?|spheres?|urza's)$/;
  var TUTOR_SUB = /^(vehicles?|sagas?|curses?|shrines?|class|case|rooms?|backgrounds?|food|treasures?|clues?|cartouches?|runes?|roles?|fortifications?|attractions?|contraptions?|arcane|traps?|lessons?|adventures?)$/;
  var TUTOR_WORDS = /^(a|an|the|or|and|and\/or|other|another|different|legendary|nonlegendary|historic|snow|world|tribal|kindred|permanent|permanents|colorless|multicolored|monocolored|white|blue|black|red|green|x|\d+|up|to|that|many|exactly|any|number|of|one|two|three|four|five|six|seven|eight|nine|ten|half|all|those|each|more|fewer|less|than)$/;
  function tutorMv(s) {
    var m = /\bmana cost \{(\d+)\}(?:,? or \{(\d+)\})?/.exec(s);
    if (m) return [Math.min(+m[1], m[2] ? +m[2] : +m[1]), Math.max(+m[1], m[2] ? +m[2] : +m[1])];
    if ((m = /\bmana value (\d+) or less\b/.exec(s))) return [0, +m[1]];
    if ((m = /\bmana value less than (\d+)\b/.exec(s))) return [0, +m[1] - 1];
    if ((m = /\bmana value (\d+) or (greater|more)\b/.exec(s))) return [+m[1], 99];
    if ((m = /\bmana value (\d+)\b/.exec(s))) return [+m[1], +m[1]];
    return null;
  }
  CS.tutorFinds = function (traits) {
    if (!traits || !traits.roles || !traits.roles.tutors) return null;
    var m =
      /\bsearch your library(?: and\/or (?:your )?graveyard)? for (?:(?:a|an|up to (?:one|two|three|four|five|x|\d+)|any number of|one|two|three|x|\d+) )?([^.]*?)\bcards?\b([^.]*)/.exec(
        String(traits.text || ""),
      );
    var what = m ? m[1] : "";
    var more = m ? /^\s*(?:,\s*)?(?:or|and\/or) (?:a|an) ([^.]*?)\bcards?\b/.exec(m[2]) : null;
    if (more) what += " " + more[1];
    var out = TUTOR_TYPES.filter(function (w) {
      return (
        new RegExp("(^|[^a-z])" + w + "\\b").test(what) &&
        !new RegExp("\\bnon-?" + w + "\\b").test(what)
      );
    });
    var land = false;
    what.split(/[\s,]+/).forEach(function (w) {
      if (!w || /^non-?/.test(w) || TUTOR_WORDS.test(w) || TUTOR_TYPES.indexOf(w) !== -1) return;
      if (TUTOR_LAND.test(w)) land = true;
      else if (TUTOR_SUB.test(w)) out.push(w.replace(/s$/, ""));
      else if (out.indexOf(w) === -1) out.push(w); // a creature type: an Elf card finds an Elf
    });
    if (!out.length && /(^|[^a-z-])permanents?\b/.test(what))
      out = ["creature", "artifact", "enchantment", "planeswalker", "battle"];
    if (!out.length) out = land ? ["land"] : ["any"];
    var mv = m ? tutorMv(m[2] + " " + what) : null;
    if (mv) out.mv = mv;
    return out;
  };
  function tutorCanFind(finds, slim) {
    if (!finds) return false;
    var mv = slim && typeof slim.cmc === "number" ? slim.cmc : null;
    if (finds.mv && mv != null && (mv < finds.mv[0] || mv > finds.mv[1])) return false;
    if (finds.indexOf("any") !== -1) return true;
    var ty = String(
      (slim && (slim.typeLine || slim.frontType)) || "",
    ).toLowerCase();
    return finds.some(function (w) {
      return w !== "land" && ty.indexOf(w) !== -1; // a land search never finds a closer
    });
  }
  /** Cycle 89: the chance to see at least one of `k` copies (fractional: a tutor is half) in `seen` cards of `size`. */
  CS.drawChance = function (k, seen, size) {
    if (!(k > 0)) return 0;
    if (size <= seen || k >= size - seen + 1) return 1;
    var q = 1;
    for (var i = 0; i < seen; i++) q *= Math.max(0, size - k - i) / (size - i);
    return 1 - q;
  };
  /** Cycle 89: a Spellbook combo that wins the game (not one that only makes mana or a lock). */
  CS.comboWins = function (combo) {
    return ((combo && combo.produces) || []).some(function (r) {
      return /\bwin the game\b|\bloses? the game\b|^(near-)?infinite (combat )?damage\b|^(near-)?infinite lifeloss\b|\binfinite combat phases\b|\binfinite turns\b|^(near-)?infinite mill\b|\bpoison\b|\binfinite creature tokens with haste\b/i.test(
        String(r),
      );
    });
  };
  // the closer types a plan closes with: the read's wins plan, else its runs plans' natural closers (cycle 89)
  var PLAN_CLOSE = {
    aggro: ["swing"],
    voltron: ["cmdr"],
    drain: ["drain", "burn"],
    combo: ["combo", "alt", "turns"],
    big: ["big", "swing"],
    mill: ["mill", "alt"],
    fights: ["goad", "swing", "drain", "burn"],
    poison: ["poison", "swing"],
    "go-wide": ["swing", "drain"],
    aristocrats: ["drain", "burn"],
    spells: ["burn", "drain", "turns"],
    counters: ["swing", "cmdr"],
    artifacts: ["swing", "burn", "drain"],
    enchantments: ["drain", "swing"],
    lands: ["burn", "swing"],
    graveyard: ["big", "drain"],
    blink: ["drain", "swing"],
    lifegain: ["drain"],
    kindred: ["swing", "drain"],
    superfriends: ["alt", "swing"],
    theft: ["big", "swing"],
    wheels: ["drain", "burn"],
    stax: ["alt", "drain"],
    pillowfort: ["alt", "drain", "burn"],
    "group-hug": ["alt", "drain", "burn"],
    dungeon: ["swing", "drain"],
    goad: ["goad", "swing", "drain", "burn"],
    combats: ["swing"],
    pump: ["swing", "cmdr"],
    toughness: ["swing"],
    exile: ["drain", "big"],
    legends: ["swing", "big"],
    milling: ["swing", "cmdr"],
  };
  /** Cycle 89: the closer types this deck closes with (its wins plan, else its runs plans; the commander's own type too). */
  CS.CLOSER_HELD = 1; // the main closer types a deck already holds count as its own (1) or not (0); tuned on TUNE
  CS.closeTypesFor = function (route, cmdType, held) {
    var read = closeRead(route); // c89-fix (review S5): the player's answer, as CS.routeWin reads it
    var ways = routeWins(route);
    var plans = ways.length ? ways : read.runs;
    var out = [];
    var add = function (k) {
      if (k && k !== "other" && out.indexOf(k) === -1) out.push(k);
    };
    add(cmdType);
    plans.forEach(function (k) {
      (PLAN_CLOSE[k] || []).forEach(add);
    });
    if (CS.CLOSER_HELD) (held || []).forEach(add);
    if (!out.length) ["swing", "drain"].forEach(add);
    return out;
  };
  /**
   * Cycle 89: the closing check. `profile`: CS.deckProfile; `slims`: the deck's cards; `opts`: {game (CS.deckSynergy's
   * game, worked out when left out), combos (CS.deckCombos' result, for win combos in the deck and one card away)}.
   * Returns {closers: [{name, id, type, why, main, commander, p, copies}], byType: [{type, label, main, backup}],
   * main (closers that count toward CS.WIN_MIN, the commander and win combos included), backup, cmd ({type, why} or
   * null), library (cards in the 99), seen, copies (closer copies in the 99 plus half a copy per tutor that finds one),
   * tutors ([names]), chance (at least one closer from the 99 by turn 8), chanceMain (main closers only), low (fewer than
   * CS.WIN_MIN main closers or chance under 50%), types (the closer types the deck closes with, for the Closers pile),
   * combosIn (win combos in the deck), combosAway ([card names] that would finish a win combo: the Combos pile has
   * them), tags (short tags for the check's line)}.
   */
  CS.closingCheck = function (profile, slims, opts) {
    opts = opts || {};
    var byId = {};
    var size = 0;
    var cmdIds = {};
    var cmd = profile.commander;
    (cmd ? cmd.parts || [cmd] : []).forEach(function (c) {
      cmdIds[c.id] = true;
    });
    if (cmd) cmdIds[cmd.id] = true;
    (slims || []).forEach(function (s) {
      if (!s || byId[s.id]) return;
      byId[s.id] = s;
      if (!cmdIds[s.id])
        size +=
          typeof s.copies === "number" && s.copies > 1 ? Math.floor(s.copies) : 1;
    });
    var game = opts.game || CS.deckSynergy(profile, slims).game || { wins: [] };
    var combat = CS.closeCombat(profile, slims);
    var copiesOf = {};
    profile.cards.forEach(function (c) {
      copiesOf[c.id] = c.copies > 1 ? c.copies : 1;
    });
    var list = [];
    var seen = {};
    (game.wins || []).forEach(function (w) {
      if (seen[w.id]) return; // a commander listed twice (Old Stickfingers) counts once
      seen[w.id] = true;
      var info = CS.closerInfo(w.name);
      var p = info ? info.p : null;
      list.push({
        name: w.name,
        id: w.id,
        type: CS.closerTypeOf(w.why),
        why: w.why,
        main: !w.backup || (p != null && p >= CS.CLOSER_PROP),
        commander: !!w.commander,
        p: p,
        copies: w.commander ? 0 : copiesOf[w.id] || 1,
      });
    });
    var cmdHit = CS.commanderCloses(profile, slims, game); // c89-fix: before the 99, for commander damage gear (review S4)
    profile.cards.forEach(function (c) {
      if (seen[c.id] || c.commander || cmdIds[c.id] || !byId[c.id]) return;
      var h = CS.closerOf(byId[c.id], profile, {
        traits: c,
        combat: combat,
        rulesDone: true,
        cmdType: cmdHit ? cmdHit.type : null,
      });
      if (!h) return;
      seen[c.id] = true;
      list.push({
        name: c.name,
        id: c.id,
        type: h.type,
        why: h.why,
        main: h.main,
        commander: false,
        p: h.p,
        copies: copiesOf[c.id] || 1,
      });
    });
    if (
      cmdHit &&
      cmd &&
      !list.some(function (x) {
        return x.commander;
      })
    )
      list.unshift({
        name: cmd.name,
        id: cmd.id,
        type: cmdHit.type,
        why: cmdHit.why,
        main: true,
        commander: true,
        p: null,
        copies: 0,
      });
    list.sort(function (a, b) {
      return (
        (b.commander ? 1 : 0) - (a.commander ? 1 : 0) ||
        (b.main ? 1 : 0) - (a.main ? 1 : 0)
      );
    });
    var combos = opts.combos || { inDeck: [], oneAway: [] };
    var combosIn = (combos.inDeck || []).filter(CS.comboWins).length;
    var combosAway = (combos.oneAway || [])
      .filter(function (g) {
        return (g.combos || []).some(CS.comboWins);
      })
      .map(function (g) {
        return g.name;
      });
    var order = Object.keys(CS.CLOSER_TYPES);
    var by = {};
    list.forEach(function (x) {
      var b = (by[x.type] = by[x.type] || {
        type: x.type,
        label: CS.CLOSER_TYPES[x.type] || x.type,
        main: 0,
        backup: 0,
      });
      if (x.main) b.main++;
      else b.backup++;
    });
    if (combosIn)
      by.combo = {
        type: "combo",
        label: CS.CLOSER_TYPES.combo,
        main: (by.combo ? by.combo.main : 0) + combosIn,
        backup: by.combo ? by.combo.backup : 0,
      };
    var byType = order
      .filter(function (k) {
        return by[k];
      })
      .map(function (k) {
        return by[k];
      });
    var mainN =
      list.filter(function (x) {
        return x.main;
      }).length + combosIn;
    var backupN =
      list.length -
      list.filter(function (x) {
        return x.main;
      }).length;
    // from the 99: closer copies, plus half a copy per tutor that can find one of them (at most one per closer copy)
    var drawn = list.filter(function (x) {
      return !x.commander && x.copies > 0;
    });
    var k = 0,
      kMain = 0;
    drawn.forEach(function (x) {
      k += x.copies;
      if (x.main) kMain += x.copies;
    });
    var tutors = [],
      tMain = 0;
    profile.cards.forEach(function (c) {
      if (c.commander || cmdIds[c.id] || seen[c.id] || !byId[c.id]) return;
      var finds = CS.tutorFinds(c);
      if (!finds) return;
      var any = drawn.some(function (x) {
        return tutorCanFind(finds, byId[x.id]);
      });
      if (!any) return;
      tutors.push(CS.frontName(c.name));
      if (
        drawn.some(function (x) {
          return x.main && tutorCanFind(finds, byId[x.id]);
        })
      )
        tMain++;
    });
    var tk = Math.min(k, 0.5 * tutors.length),
      tkMain = Math.min(kMain, 0.5 * tMain);
    var seenN = CS.CLOSE_SEEN;
    var chance = CS.drawChance(k + tk, seenN, size);
    var chanceMain = CS.drawChance(kMain + tkMain, seenN, size);
    var low = mainN < CS.WIN_MIN || chance < 0.5;
    var pct = function (x) {
      return Math.round(100 * x) + "%";
    };
    var tags = [mainN + (mainN === 1 ? " main closer" : " main closers")];
    if (backupN) tags.push(backupN + " backup");
    tags.push(pct(chance) + " by turn 8");
    if (cmdHit) tags.push("commander closes");
    if (low)
      tags.push(
        mainN < CS.WIN_MIN ? "aim for " + CS.WIN_MIN + "+" : "few to draw",
      );
    return {
      closers: list,
      byType: byType,
      main: mainN,
      backup: backupN,
      cmd: cmdHit,
      library: size,
      seen: seenN,
      copies: Math.round((k + tk) * 10) / 10,
      tutors: tutors,
      chance: chance,
      chanceMain: chanceMain,
      low: low,
      types: CS.closeTypesFor(profile.route, cmdHit ? cmdHit.type : null, list.filter(function (x) {
        return x.main && !x.commander;
      }).map(function (x) {
        return x.type;
      })),
      combat: combat,
      combosIn: combosIn,
      combosAway: combosAway,
      tags: tags,
    };
  };
  /**
   * Cycle 89: the Closers pile. Cards the page already has (`cands`: slim cards: the commander's EDHREC page and the
   * other piles' cards) that are not in the deck, are inside the commander's colors and close games, best first by
   * owner-finisher propensity times fit; a closer of another type than the deck's own (`check.types`) counts at
   * CS.CLOSER_OFFTYPE. `opts`: {deckNames (CS.nameKey -> true),
   * colors (the commanders' color identity), best (CS.nameKey -> place in Best for your deck, 0 first; when left out,
   * Fit is used), fits (CS.nameKey -> Fit 0-100)}. Each card's reason is its closer type and what it does, never how
   * many decks run it. Returns [{slim, name, id, type, label, why, main, p, score, tags}].
   */
  // c89-fix (review S6): a pile reason is a short tag (cycle 51): no parenthesis, about 40 characters at most (cut at a
  // comma), and left out when it only repeats the closer type ("drain . drains the table", "mill . mills opponents")
  var PILE_FILL = { the: 1, a: 1, an: 1, every: 1, each: 1, all: 1, your: 1, their: 1, opponent: 1, opponents: 1, player: 1, players: 1, table: 1, out: 1, game: 1, outright: 1, takes: 1, makes: 1, gets: 1, gives: 1, to: 1, for: 1, of: 1 };
  CS.PILE_TAG_MAX = 40;
  CS.pileWhy = function (why, label) {
    if (!why) return null;
    var w = String(why).replace(/\s*\([^)]*\)/g, "").trim();
    if (w.length > CS.PILE_TAG_MAX && w.indexOf(",") > 0) w = w.slice(0, w.indexOf(",")).trim();
    if (w.length > CS.PILE_TAG_MAX) w = w.slice(0, CS.PILE_TAG_MAX).replace(/\s+\S*$/, "");
    var stem = function (x) {
      return x.replace(/s$/, "");
    };
    var own = {};
    String(label || "")
      .split(/\s+/)
      .forEach(function (x) {
        if (x) own[stem(x)] = true;
      });
    var adds = w.split(/[\s,]+/).some(function (x) {
      return x && !PILE_FILL[x] && !own[stem(x)];
    });
    return adds ? w : null;
  };
  CS.CLOSER_BEST_R = 10; // a card's fit from its place in Best for your deck: 1 / (1 + place / R); tuned on TUNE
  CS.CLOSER_OFFTYPE = 0.5; // weight of a closer of another type than the deck's (0: left out); tuned on TUNE (0 lost)
  CS.CLOSER_P_EXP = 1; // the order is propensity ^ CLOSER_P_EXP x fit; tuned on TUNE
  CS.closerPile = function (check, profile, cands, opts) {
    opts = opts || {};
    var want = {};
    ((check && check.types) || []).forEach(function (k) {
      want[k] = true;
    });
    var deckNames = opts.deckNames || {};
    var colors = (opts.colors || []).map(function (c) {
      return String(c).toUpperCase();
    });
    var combat = check && check.combat != null ? check.combat : CS.closeCombat(profile);
    var out = [];
    var seen = {};
    (cands || []).forEach(function (s) {
      if (!s || !s.name) return;
      var key = CS.nameKey(s.name);
      if (seen[key] || deckNames[key] || CS.isBasicLand(s.name)) return;
      seen[key] = true;
      if (!CS.identityFits((s.colorIdentity || []).join(""), colors)) return;
      var h = CS.closerOf(s, profile, {
        combat: combat,
        cmdType: check && check.cmd ? check.cmd.type : null,
      });
      var w = h && want[h.type] ? 1 : CS.CLOSER_OFFTYPE;
      if (!h || !(w > 0)) return;
      var fit;
      if (opts.best && opts.best[key] != null)
        fit = 1 / (1 + opts.best[key] / CS.CLOSER_BEST_R);
      else
        fit =
          Math.max(
            1,
            opts.fits && opts.fits[key] != null
              ? opts.fits[key]
              : CS.fitScore(s, profile).score,
          ) / 100;
      var p = h.p != null ? h.p : CS.CLOSER_PRIOR;
      var label = CS.CLOSER_TYPES[h.type] || h.type;
      var short = CS.pileWhy(h.why, label);
      out.push({
        slim: s,
        name: s.name,
        id: s.id,
        type: h.type,
        label: label,
        why: h.why,
        main: h.main,
        p: h.p,
        score: Math.pow(p, CS.CLOSER_P_EXP) * fit * w,
        tags: [label].concat(short ? [short] : [], h.main ? [] : ["backup"]),
      });
    });
    out.sort(function (a, b) {
      return (
        b.score - a.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
      );
    });
    return out;
  };

  /**
   * Cycle 89 (page stage): the closing check as one game plan line, for Your Deck's Game Plan and Your Build. Short
   * tags (cycle 51); the closer types are labels, so title case (cycle 83). Returns {key: "close", head ("Closers: 6
   * main" + backups, the chance by turn 8, "commander closes"), why (the closers by type: "Main: Drain 5, Big Threat 1"
   * then "Backup: ..."), low (CS.closingCheck's flag), flag ("aim for 2+", "few to draw" or "")}, or null.
   */
  CS.closeItem = function (check) {
    if (!check || !Array.isArray(check.byType)) return null;
    var head = [check.main + " main"];
    if (check.backup) head.push(check.backup + " backup");
    head.push(Math.round(100 * (check.chance || 0)) + "% by turn 8");
    if (check.cmd) head.push("commander closes");
    var label = function (t) {
      return CS.titleCase(t.type === "other" ? "other" : t.label || t.type);
    };
    var part = function (field) {
      return check.byType
        .filter(function (t) {
          return t[field] > 0;
        })
        .map(function (t) {
          return label(t) + " " + t[field];
        })
        .join(", ");
    };
    var why = [];
    if (part("main")) why.push("Main: " + part("main"));
    if (part("backup")) why.push("Backup: " + part("backup"));
    return {
      key: "close",
      head: "Closers: " + head.join(CS.DOT),
      why: why.join(CS.DOT) || "no closer found",
      low: !!check.low,
      flag: check.low ? (check.main < CS.WIN_MIN ? "aim for " + CS.WIN_MIN + "+" : "few to draw") : "",
    };
  };

  // ---------------------------------------------------------------- export


  // Hypergeometric draws without replacement. Here n <= 100 and draws <= 10.
  function openingChoose(n, k) {
    if (k < 0 || k > n) return 0;
    var count = 1;
    for (var i = 1; i <= k; i++) count = (count * (n - i + 1)) / i;
    return count;
  }

  function openingChance(size, hits, draws, min, max) {
    var ways = 0;
    for (var h = min; h <= max; h++) ways += openingChoose(hits, h) * openingChoose(size - hits, draws - h);
    return ways / openingChoose(size, draws);
  }

  // First ten cards: three or more lands, including a distinct direct source for
  // each fixed symbol. Count hands, not the ways to assign a flexible land.
  function openingCoverage(library, lands, sources, commander) {
    var cost = commander.manaCost || "";
    if (!/^(?:\{\d+\})?(?:\{[WUBRGC]\}){1,3}$/.test(cost)) return null;
    var pips = cost.match(/[WUBRGC]/g);
    var full = (1 << pips.length) - 1;
    // A state is a set of reachable subsets of the cost (at most eight bits).
    // Start with just the empty subset. Extend only the OLD subsets for this land.
    function extend(state, mask) {
      var next = state;
      for (var subset = 0; subset < full; subset++) {
        if (!(state & (1 << subset))) continue;
        for (var bit = 1; bit <= full; bit *= 2)
          if ((bit & mask) && !(bit & subset)) next |= 1 << (subset | bit);
      }
      return next;
    }
    var ways = Array.from({ length: 11 }, function () { return new Map(); });
    ways[0].set(1, 1);
    sources.forEach(function (source) {
      var mask = 0;
      pips.forEach(function (color, i) { if (source.colors[color]) mask |= 1 << i; });
      for (var copy = 0; copy < source.count; copy++) {
        for (var k = 10; k > 0; k--) {
          ways[k - 1].forEach(function (n, state) {
            var next = extend(state, mask);
            ways[k].set(next, (ways[k].get(next) || 0) + n);
          });
        }
      }
    });
    var hits = 0;
    for (var k = 3; k <= 10; k++) {
      var rest = openingChoose(library - lands, 10 - k);
      ways[k].forEach(function (n, state) {
        if (state & (1 << full)) hits += n * rest;
      });
    }
    return { name: commander.name, pips: pips, chance: hits / openingChoose(library, 10) };
  }

  // Direct printed mana only. A land can enter tapped and still count as a source drawn.
  // Gate conditional text per ability so a restricted second ability cannot erase the first.
  CS.directLandColors = function (card, colors) {
    return openingSources(card, card.frontType || "", colors);
  };
  function openingSources(card, front, colors) {
    var direct = {};
    var subtypes = front.toLowerCase().match(/\b(plains|island|swamp|mountain|forest)\b/g) || [];
    subtypes.forEach(function (name) { direct[BASIC_COLOR[name]] = true; });
    if (CS.isBasicLand(card.name)) direct[basicColor(card.name)] = true;
    var oracle = card.oracle != null ? card.oracle : card.text || "";
    // A land/land modal card can be played on either face. The slim text contains
    // both faces. Transform backs and spell fronts are not additional land drops.
    if (card.layout === "modal_dfc" && /\/\/[^/]*\bland\b/i.test(card.typeLine || "") && card.text)
      oracle = card.text;
    String(oracle).split("\n").forEach(function (line) {
      var match = /^\{T\}: Add ([^.]+)\.(.*)$/i.exec(line.trim());
      if (!match || /\b(activate only|spend|can be used only|can't be spent)\b/i.test(match[2])) return;
      // An "instead" clause can change the color, not just the amount.
      var replacement = /\badd ((?:\{[WUBRGC]\})+) instead\b/i.exec(match[2]);
      if (replacement && (match[1].match(/\{[WUBRGC]\}/g) || []).some(function (symbol) {
        return replacement[1].indexOf(symbol) < 0;
      })) return;
      if (/^one mana of any color( in your commander's color identity)?$/i.test(match[1])) {
        colors.forEach(function (color) { if (color !== "C") direct[color] = true; });
      } else if (/^(?:\{[WUBRGC]\}|,| |or)+$/.test(match[1])) {
        (match[1].match(/\{[WUBRGC]\}/g) || []).forEach(function (symbol) { direct[symbol[1]] = true; });
      }
    });
    return direct;
  }

  /** Descriptive library facts only: do not feed this display into recommendation or scoring. */
  CS.deckManaVisuals = function (slims, opts) {
    opts=opts||{};
    var zone=[].concat(opts.commanders||[]).map(CS.nameKey), colors=[].concat(opts.colors||[]);
    var all=(slims||[]).slice(), rows=["W","U","B","R","G","C"].map(function(color){return {color:color,printed:0,choice:0,sources:0,otherSources:0};});
    var byColor=Object.create(null); rows.forEach(function(r){byColor[r.color]=r;});
    var manaContext={variable:0,alternateLayout:0,mechanics:0,limited:0,examples:[]};
    var curve=[0,0,0,0,0,0,0,0], leaders=[], libraryCards=[], reductions=[], commanderReductions=[], directNonland=[], lands=0, modal=0, library=0, unknownMv=0, unknownTypes=0, unknownCosts=0, mvN=0, mvSum=0, otherLands=0;
    var seen=Object.create(null), invalid=zone.length<1||zone.length>2||new Set(zone).size!==zone.length;
    // The narrow existing source reader bounds both kinds of "any color" by commander identity for opening-odds use.
    // For this descriptive panel, unrestricted printed "any color" really offers all five colors; identity-limited text does not.
    function visualColors(c,nonland){
      var safe=nonland?Object.assign({},c,{frontType:"",layout:""}):c;
      var found=CS.directLandColors(safe,colors), text=safe.oracle!=null?safe.oracle:safe.text||"";
      if(safe.layout==="modal_dfc"&&/\/\/[^/]*\bland\b/i.test(safe.typeLine||"")&&safe.text)text=safe.text;
      String(text).split("\n").forEach(function(line){
        if(!/^\{T\}: Add one mana of any color\./i.test(line.trim()))return;
        var direct=CS.directLandColors({name:"",frontType:"",oracle:line},["W","U","B","R","G"]);
        Object.keys(direct).forEach(function(color){found[color]=true;});
      });
      return found;
    }
    Object.keys(opts.basics||{}).forEach(function(name){
      var k=opts.basics[name];
      if(!CS.isBasicLand(name)||!Number.isInteger(k)||k<0){invalid=true;return;}
      if(k)all.push({name:name,id:"basic-"+name,copies:k,typeLine:"Basic Land",frontType:"Basic Land",cmc:0,manaCost:"",oracle:"",text:"",colorIdentity:[basicColor(name)]});
    });
    all.forEach(function(c){
      if(!c||!c.name){invalid=true;return;}
      var k=c.copies==null?1:c.copies;
      if(!Number.isInteger(k)||k<1){invalid=true;return;}
      var key=CS.nameKey(c.name);
      // Literal Oracle evidence only; not a verdict about cost payable, recipients, or applicability.
      var reducer=/\bcosts?\s+(?:\{[^}]+\}\s*)+less to cast\b/i.test(c.oracle||"");
      if(zone.indexOf(key)!==-1){if(k!==1||seen[key])invalid=true;seen[key]=true;leaders.push(c);if(reducer)commanderReductions.push(c.name);return;}
      if(reducer)reductions.push({name:c.name,copies:k});
      var front=String(c.frontType||c.typeLine||"").split("//")[0].trim(), land=/\bland\b/i.test(front);
      library+=k;libraryCards.push({card:c,copies:k,land:land});
      if(!front){unknownTypes+=k;return;}
      if(land){
        lands+=k;
        var sources=visualColors(c,false), known=false;
        rows.forEach(function(r){if(sources[r.color]){r.sources+=k;known=true;}});
        if(!known)otherLands+=k;
        return;
      }
      if(c.layout==="modal_dfc"&&/\/\/[^/]*\bland\b/i.test(c.typeLine||""))modal+=k;
      var context=CS.cardManaFacts(c);
      if(context.variable)manaContext.variable+=k;
      if(context.alternateLayout)manaContext.alternateLayout+=k;
      if(context.mechanics.length)manaContext.mechanics+=k;
      if(context.limited)manaContext.limited+=k;
      if((context.variable||context.alternateLayout||context.mechanics.length)&&manaContext.examples.length<3)
        manaContext.examples.push(c.name);
      // Reuse the direct, unconditional tap-ability reader only for the main nonland face. No token or game-state inference.
      var directOther=visualColors(c,true);
      rows.forEach(function(r){if(directOther[r.color])r.otherSources+=k;});
      // Same narrow reader, listed per card for display: a printed {T}: Add ability on the main nonland face.
      if(Object.keys(directOther).length)directNonland.push({card:c,copies:k});
      if(Number.isInteger(c.cmc)&&c.cmc>=0){curve[Math.min(7,c.cmc)]+=k;mvN+=k;mvSum+=c.cmc*k;}else unknownMv+=k;
      if(typeof c.manaCost!=="string"){unknownCosts+=k;return;}
      // Split/aftermath halves are distinct printed options, not a combined casting bill.
      // On other multiface layouts, count the front/main printed cost only.
      var cost=(c.layout==="split"||c.layout==="aftermath")&&Array.isArray(c.faces)&&c.faces.length ?
        c.faces.map(function(f){return f.manaCost||"";}).join(" // ") :
        c.layout==="split"||c.layout==="aftermath" ? c.manaCost : c.manaCost.split("//")[0];
      (cost.match(/\{[^}]+\}/g)||[]).forEach(function(symbol){
        var raw=symbol.slice(1,-1).toUpperCase(), parts=raw.split("/");
        if(parts.length===1){if(byColor[raw])byColor[raw].printed+=k;return;}
        // One alternative symbol can appear in multiple color rows; never split it fractionally or claim required mana.
        Array.from(new Set(parts)).forEach(function(p){if(byColor[p])byColor[p].choice+=k;});
      });
    });
    var total=library+leaders.length, missingZone=zone.some(function(k){return !seen[k];});
    return {ok:!invalid&&!missingZone&&zone.length>=1&&zone.length<=2,complete:!invalid&&!missingZone&&!unknownTypes&&!opts.incomplete&&total===100&&(!opts.total||opts.total===total),library:library,leaders:leaders,lands:lands,modal:modal,otherLands:otherLands,
      manaContext:manaContext,unknownMv:unknownMv,unknownTypes:unknownTypes,unknownCosts:unknownCosts,curve:curve,spells:mvN,average:mvN?mvSum/mvN:null,reductions:reductions,commanderReductions:commanderReductions,directNonland:directNonland,
      rows:rows.filter(function(r){return colors.indexOf(r.color)!==-1||r.printed||r.choice||r.sources||r.otherSources;}),libraryCards:libraryCards};
  };
  /** One-copy comparison facts only, no recommendation/availability estimate. */
  CS.whatOutManaTradeoffs=function(slims,out,inc,opts){
    opts=opts||{};
    var colors=["W","U","B","R","G","C"],team=Array.isArray(opts.colors)?opts.colors:[],
      affected=colors.filter(function(c){return c==="C"||team.indexOf(c)!==-1;}),
      commanders=[].concat(opts.commanders||[]).filter(function(n){return typeof n==="string"&&n.trim();});
    function frontLand(c){
      var type=String(c&&(c.frontType||c.typeLine)||"").split("//")[0].trim().split(/\s+[—–-]\s+/)[0];
      if(!/\b(land|artifact|creature|enchantment|instant|sorcery|planeswalker|battle|kindred|tribal)\b/i.test(type))return null;
      return /\bland\b/i.test(type);
    }
    function printedPips(c){
      if(frontLand(c)===null)return null;
      var facts=CS.cardManaFacts(c),m=facts.modes[0];
      // Split/Adventure/modal spell choices and variable/hybrid payments are
      // not one comparable fixed printed cost. No effective-cost inference.
      if(facts.alternateLayout||facts.limited||facts.variable||!m||m.kind==="unknown"||m.kind==="transformed")return null;
      var counts=Object.fromEntries(colors.map(function(k){return [k,0];}));
      if(m.costStatus==="no_cost")return frontLand(c)?counts:null;
      if(m.costStatus!=="printed"||m.kind==="land")return null;
      var tokens=m.cost.match(/\{[^{}]+\}/g)||[];
      if(tokens.join("")!==m.cost||tokens.some(function(v){return !/^\{(?:[WUBRGC]|\d+)\}$/.test(v);}))return null;
      tokens.forEach(function(v){var k=v.slice(1,-1);if(Object.prototype.hasOwnProperty.call(counts,k))counts[k]++;});
      return counts;
    }
    var a=printedPips(out),b=printedPips(inc);
    var facts={landCards:null,landStatus:"unknown",sourceStatus:"none",sources:[],
      pipStatus:a&&b?"known":"unknown",pips:a&&b?colors.filter(function(c){return a[c]!==b[c];}).map(function(c){return {color:c,before:a[c],after:b[c]};}):[]};
    var fOut=frontLand(out),fIn=frontLand(inc);
    if(fOut!==null&&fOut===fIn)facts.landStatus="known";
    if(fOut!==false||fIn!==false)facts.sourceStatus="unknown";
    // Current compare operates only on a resolved imported deck. Reject
    // ambiguous/missing outgoing identity, duplicates, or wrong total.
    if(!Array.isArray(slims)||!out||!inc||!out.name||!inc.name||opts.incomplete||
      opts.total!==100||!commanders.length)return facts;
    var key=CS.nameKey(out.name),inKey=CS.nameKey(inc.name),
      candidates=slims.filter(function(c){return c&&CS.nameKey(c.name)===key;});
    if(candidates.length!==1||!out.id||candidates[0].id!==out.id||inKey===key||
      slims.some(function(c){return c&&CS.nameKey(c.name)===inKey;})||
      commanders.some(function(n){return CS.nameKey(n)===key;})||
      slims.some(function(c){return !c||frontLand(c)===null;}))return facts;
    if(fOut===null||fIn===null)return facts;
    var chosen=candidates[0],qty=chosen.copies==null?1:chosen.copies;
    if(!Number.isInteger(qty)||qty<1)return facts;
    var projected=slims.flatMap(function(c){return c!==chosen?[c]:qty>1?[Object.assign({},c,{copies:qty-1})]:[];}).concat([Object.assign({},inc,{copies:1})]);
    var before=CS.deckManaVisuals(slims,opts),after=CS.deckManaVisuals(projected,opts);
    if(!before.complete||!after.complete||before.library!==after.library)return facts;
    // Cross-check the existing curve's front-land classification against
    // the actual type-line prefix before trusting its whole-library count.
    function verifiedLandCount(v){
      return v.libraryCards.reduce(function(n,e){return n+(frontLand(e.card)===true?e.copies:0);},0);
    }
    if(verifiedLandCount(before)!==before.lands||verifiedLandCount(after)!==after.lands)return facts;
    facts.landStatus="known";
    if(before.lands!==after.lands)facts.landCards={before:before.lands,after:after.lands};
    if(fOut===false&&fIn===false)return facts;
    // The source reader is deliberately narrow: direct recognized tap-mana
    // cards, not mana available or all possible sources. Missing text on a
    // land makes the comparative whole-library count unavailable.
    function completeLandText(v){return v.libraryCards.every(function(e){return !e.land||e.card.rulesTextKnown===true;});}
    if(!completeLandText(before)||!completeLandText(after))return facts;
    var from=Object.fromEntries(before.rows.map(function(r){return [r.color,r.sources];})),
      to=Object.fromEntries(after.rows.map(function(r){return [r.color,r.sources];}));
    facts.sourceStatus="known";
    facts.sources=affected.filter(function(c){return (from[c]||0)!==(to[c]||0);}).map(function(c){
      return {color:c,before:from[c]||0,after:to[c]||0};
    });
    return facts;
  };
  /** Local sample, no replacement except actual additional copies; no saved edits or prediction. */
  CS.sampleLibrarySeven = function (visual, rng) {
    if(!visual||!visual.ok||!visual.complete||visual.library<7)return [];
    rng=rng||Math.random;
    var pool=[];visual.libraryCards.forEach(function(entry){for(var i=0;i<entry.copies;i++)pool.push({card:entry.card,land:entry.land});});
    for(var i=0;i<7;i++){
      var j=i+Math.floor(Math.max(0,Math.min(0.9999999999999999,rng()))*(pool.length-i));
      var tmp=pool[i];pool[i]=pool[j];pool[j]=tmp;
    }
    return pool.slice(0,7);
  };
  /**
   * Display order for an already drawn sample: lands first, then the deck's usual type groups, then name.
   * Presentation only. It never draws, removes or adds a card, so the random seven stay exactly the same.
   */
  CS.sampleHandDisplay = function (hand) {
    var order=CS.CARD_GROUPS;
    function rank(x){return x.land?-1:order.indexOf(CS.cardGroup(x.card&&(x.card.frontType||x.card.typeLine)));}
    return (hand||[]).map(function(x,i){return {x:x,i:i};}).sort(function(a,b){
      var d=rank(a.x)-rank(b.x);if(d)return d;
      var p=String(a.x.card&&a.x.card.name||"").toLowerCase(),q=String(b.x.card&&b.x.card.name||"").toLowerCase();
      return p<q?-1:p>q?1:a.i-b.i;
    }).map(function(e){return e.x;});
  };

  /**
   * Estimates for a resolved 100-card deck including commanders. Pass the live slim cards,
   * commander name(s), deck total, and Fill's extra basics outside the slim list.
   * Seven opening cards and three multiplayer draws, without mulligans, ramp or filtering.
   * Probabilities describe cards drawn, not the ability to cast spells on curve.
   */
  CS.openingEstimate = function (slims, options) {
    var opts = options || {};
    function unavailable(reason) { return { ok: false, reason: reason }; }
    if (opts.total != null && opts.total !== 100) return unavailable("Available at 100 cards.");
    var names = Array.isArray(opts.commanders) ? opts.commanders : [opts.commanders];
    var zone = names.map(CS.nameKey);
    if (!zone.length || zone.length > 2 || !zone[0] || (zone.length === 2 && (!zone[1] || zone[0] === zone[1])))
      return unavailable("Choose the commander or pair first.");
    var basics = opts.basics || {};
    var library = 0, lands = 0, modal = 0;
    var leaders = [], sources = [];
    var seen = Object.create(null);
    var direct = [];
    var identity = [];
    var cards = (slims || []).slice();
    var extra = Object.keys(basics);
    for (var i = 0; i < extra.length; i++) {
      var name = extra[i];
      if (!CS.isBasicLand(name) || !Number.isInteger(basics[name]) || basics[name] < 0)
        return unavailable("Check the basic land counts.");
      if (basics[name]) cards.push({ name: name, typeLine: "Basic Land", copies: basics[name] });
    }
    for (var j = 0; j < cards.length; j++) {
      var card = cards[j];
      if (!card || !card.name) return unavailable("Waiting for all card details.");
      var count = card.copies == null ? 1 : card.copies;
      var front = String(card.frontType || card.typeLine || "").split("//")[0].trim();
      if (!front || !Number.isInteger(count) || count < 1) return unavailable("Check card details and quantities.");
      var key = CS.nameKey(card.name);
      if (zone.indexOf(key) !== -1) {
        if (count !== 1 || seen[key]) return unavailable("Check the command zone for duplicates.");
        seen[key] = true;
        leaders.push(card);
        identity = identity.concat(card.colorIdentity || []);
        continue;
      }
      library += count;
      if (/\bland\b/i.test(front)) {
        lands += count;
        direct.push({ card: card, front: front, count: count });
      } else if (card.layout === "modal_dfc" && /\/\/[^/]*\bland\b/i.test(card.typeLine || "")) {
        modal += count;
      }
    }
    if (zone.some(function (key) { return !seen[key]; })) return unavailable("Check the command zone.");
    if (library + zone.length !== 100) return unavailable("Resolve all 100 cards for this estimate.");
    var colors = ["W", "U", "B", "R", "G"].filter(function (color) {
      return (opts.colors || identity).indexOf(color) !== -1;
    });
    if (!colors.length) colors.push("C");
    var other = 0;
    var counts = {};
    direct.forEach(function (entry) {
      var found = openingSources(entry.card, entry.front, colors);
      sources.push({ colors: found, count: entry.count });
      var known = false;
      colors.forEach(function (color) {
        if (found[color]) {
          known = true;
          counts[color] = (counts[color] || 0) + entry.count;
        }
      });
      if (!known) other += entry.count;
    });
    return {
      ok: true, library: library, lands: lands, modalLands: modal, otherLands: other,
      coverage: leaders.map(function (leader) {
        return openingCoverage(library, lands, sources, leader);
      }).filter(Boolean),
      opening: openingChance(library, lands, 7, 2, 4),
      turnThree: openingChance(library, lands, 10, 3, 10),
      openingWithModal: openingChance(library, lands + modal, 7, 2, 4),
      turnThreeWithModal: openingChance(library, lands + modal, 10, 3, 10),
      sources: colors.map(function (color) {
        var count = counts[color] || 0;
        return { color: color, count: count, byTurnThree: openingChance(library, count, 10, 1, 10) };
      })
    };
  };

  // A narrow, auditable signal while overall power is uncalibrated. For
  // each job count ten-card hands with >=3 front lands AND >=1 low-MV card
  // for that job. The two events are dependent. Subtract hands missing the
  // job at each land count. Never multiply the marginal probabilities.
  function earlyStrength(draw, groups) {
    var n=draw.library, lands=draw.lands, total=openingChoose(n,10), sum=0;
    var rows=Object.keys(groups).map(function (k) {
      var g=groups[k], hits=0;
      for (var i=3;i<=9;i++) {
        hits+=openingChoose(lands,i)*(openingChoose(n-lands,10-i)-openingChoose(n-lands-g.count,10-i));
      }
      var chance=hits/total;
      sum+=chance;
      return {key:k,label:g.label,count:g.count,names:g.names,chance:chance};
    });
    return {ten:Math.round(100*sum/rows.length)/10,rows:rows};
  }

  // Do not count impossible fixed costs (two different lands are required
  // for two pips even if one land can produce either color). This is only
  // a list eligibility check; the strength units describe draws, not casts.
  function fixedSources(s, sources) {
    var cost=s.manaCost || "";
    if (!/^(?:\{\d+\})?(?:\{[WUBRGC]\}){0,3}$/.test(cost) || !cost) return false;
    var pips=cost.match(/[WUBRGC]/g) || [], full=(1<<pips.length)-1;
    var reachable=1;
    for (var i=0;i<sources.length && !(reachable&(1<<full));i++) {
      var prev=reachable;
      for (var subset=0;subset<full;subset++) {
        if (!(prev&(1<<subset))) continue;
        for (var bit=0;bit<pips.length;bit++)
          if (sources[i].colors[pips[bit]]) reachable |= 1<<(subset|(1<<bit));
      }
    }
    return !!(reachable&(1<<full));
  }

  // Full-list assessment for Analysis and Tune. The checklist measures
  // explicit targets. It is independent of Fit, rank, card prices and history.
  // Bracket limits never set a floor or ceiling on the draw-based signal.
  CS.assessDeck = function (slims, opts) {
    opts = opts || {};
    function unavailable() { return { ok:false, reason:"Resolve all 100 cards and choose your commander to compare scores." }; }
    if (opts.incomplete || !Array.isArray(slims) || !opts.commanders ||
        (opts.total != null && opts.total !== 100)) return unavailable();
    var commanders = [].concat(opts.commanders), zone = Object.create(null);
    commanders.forEach(function (name) { zone[CS.nameKey(name)] = true; });
    var cards = slims.slice(), basics = opts.basics || {};
    Object.keys(basics).forEach(function (name) {
      if (basics[name] === 0) return;
      if (!CS.isBasicLand(name)) { cards.push(null); return; }
      cards.push({name:name, id:"basic-" + name, copies:basics[name], cmc:0, frontType:"Basic Land", typeLine:"Basic Land",
        manaCost:"", oracle:"", text:"", colorIdentity:[basicColor(name)]});
    });
    if (cards.some(function (s) { return !s || !s.name || !(s.frontType || s.typeLine) ||
        (!isLandSlim(s) && (!s.id || !Number.isFinite(s.cmc))); })) return unavailable();
    cards.sort(function (a,b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
    var draw = CS.openingEstimate(cards, {commanders:commanders, colors:opts.colors, total:100});
    if (!draw.ok) return unavailable();
    var colors = opts.colors || cards.reduce(function (all,s) {
      return zone[CS.nameKey(s.name)] ? all.concat(s.colorIdentity || []) : all;
    }, []);
    var plan = CS.cleanPlanAnswer(opts.plan), selected = plan && !plan.skipped ? plan.runs : [];
    var source = opts.source || {}, combos = CS.comboEvidence(source.own,source.pool,cards,commanders,colors);
    var two = combos.inDeck.filter(CS.isTwoCardCombo);
    var profile = CS.deckProfile(cards, commanders, plan), route = profile.route || {};
    var byId = new Map(cards.map(function (s) { return [s.id,s]; }));
    var counts = {ramp:0, draw:0, removal:0, wipes:0, protection:0};
    var sources=[];
    cards.forEach(function (s) {
      if (!isLandSlim(s) || zone[CS.nameKey(s.name)]) return;
      var colorsHere=CS.directLandColors(s,colors);
      for (var i=0;i<(s.copies || 1);i++) sources.push({colors:colorsHere,count:1});
    });
    var groups={
      ramp:{label:"Ramp",count:0,names:[]},
      draw:{label:"Draw",count:0,names:[]},
      interaction:{label:"Removal or protection",count:0,names:[]}
    };
    function early(k,c) {
      groups[k].count+=c.copies || 1;
      groups[k].names.push(c.name);
    }
    var lists = Object.create(null);
    selected.forEach(function (k) { counts["plan-"+k] = 0; });
    function count(k, c) {
      counts[k] += c.copies || 1;
      (lists[k] || (lists[k]=[])).push(c.name);
    }
    profile.cards.forEach(function (c) {
      if (c.land || c.commander) return;
      var slim = byId.get(c.id), roles = c.roles;
      ["ramp","draw","removal","wipes","protection"].forEach(function (k) {
        if (!roles[k] || (k === "removal" && roles.wipes)) return;
        if (k === "ramp" && /\bsearch your library\b[^.]*\bland card\b[^.]*\b(?:your hand|into hand)\b/i.test(slim.oracle) &&
            !/\b(?:battlefield|add|additional land)\b/i.test(slim.oracle)) return;
        count(k,c);
      });
      if (slim.cmc>=1 && slim.cmc<=3 && fixedSources(slim,sources)) {
        if (roles.draw) early("draw",c);
        if (roles.removal || roles.wipes || roles.protection) early("interaction",c);
        if (roles.ramp && lists.ramp && lists.ramp.includes(c.name) &&
            (!/^(Instant|Sorcery)$/.test(slim.frontType || "") || /\bbattlefield\b/i.test(slim.oracle)) &&
            (colors.length || !(CS.simpleMana(slim) || {}).identity)) early("ramp",c);
      }
      selected.forEach(function (k) {
        if (servesPlan(k,c,slim,route.topTypes || route.topType)) count("plan-"+k,c);
      });
    });

    var parts = [], quality = 0;
    function part(key,label,have,target,max) {
      var points = Math.min(max, Math.floor(max * have / target + 1e-8));
      parts.push({key:key,label:label,have:have,target:target,points:points,max:max,names:lists[key] || []});
      quality += points;
    }
    // Both opening targets can be met together. They concern draws only.
    part("opening","2–4 lands in seven",100*draw.opening,68,10);
    part("third","3+ lands in ten",100*draw.turnThree,80,10);
    part("ramp","Ramp",counts.ramp,10,20);
    part("draw","Draw",counts.draw,10,20);
    part("removal","Spot removal",counts.removal,8,16);
    part("wipes","Board wipes",counts.wipes,2,4);
    // The same cards always score the same: a picked theme is counted next to the checklist, never scored in it
    part("protection","Protection",counts.protection,5,20);
    var themes = selected.map(function (k) {
      return {key:k,label:CS.planWord(k,route),have:counts["plan-"+k],names:lists["plan-"+k] || []};
    });
    return {
      ok:true,quality:quality,parts:parts,themes:themes,counts:counts,draw:draw,selected:selected.slice(),
      power:earlyStrength(draw,groups),sources:sources,bracket:CS.deckBracket(cards,two,zone),
      comboReady:!!(source.pool && source.pool.v===1 && Array.isArray(source.pool.combos)),
      combos:combos.inDeck.map(function (c) { return c.id; }),cards:cards,profile:profile
    };
  };

  CS.swapImpact = function (before,after) {
    if (!before || !before.ok || !after || !after.ok) return null;
    var changes = after.parts.map(function (x,i) {
      var old = before.parts[i];
      return old && old.key===x.key ? {key:x.key,label:x.label,delta:x.points-old.points,from:old.have,to:x.have} : null;
    });
    if (before.parts.length!==changes.length || changes.some(function (x) { return !x; })) return null;
    // unscored: how many cards serve each picked theme, before and after
    var themes = (after.themes || []).map(function (x) {
      var old = (before.themes || []).find(function (y) { return y.key===x.key; });
      return old ? {key:x.key,label:x.label,from:old.have,to:x.have} : null;
    });
    if ((before.themes || []).length!==themes.length || themes.some(function (x) { return !x; })) return null;
    return {themes:themes,quality:after.quality-before.quality,power:Math.round((after.power.ten-before.power.ten)*10)/10,
      bracket:after.bracket.n-before.bracket.n,changes:changes};
  };

  // This is an eligibility check for a player-selected goal, not a rank
  // bonus. Accept only bounded, direct effects with their printed costs.
  CS.strengthRole = function (s) {
    if (!s || !s.oracle || !Number.isFinite(s.cmc) || s.cmc < 1 || s.cmc > 3 ||
        s.gameChanger || /\{X\}|\/\//.test(s.manaCost || "") || isLandSlim(s)) return "";
    var text=s.oracle;
    if (/^(Instant|Sorcery)$/.test(s.frontType)) {
      if (/^(?:Draw (two|three) cards|You draw two cards and lose 2 life)\.$/.test(text)) return "draw";
      if (/^(?:Counter target (?:noncreature )?spell|Permanents you control gain hexproof and indestructible until end of turn)\.$/.test(text)) return "protection";
      if (/^Exile target creature\. Its controller gains life equal to its power\.$/.test(text) ||
          /^Destroy target (?:permanent|creature)\. (?:It can't be regenerated\. )?Its controller creates a 3\/3 green [A-Za-z]+ creature token\.$/.test(text)) return "removal";
      if (/^(?:Destroy|Exile) target (?:creature|artifact|enchantment|permanent|nonland permanent|artifact or enchantment)\.$/.test(text)) return "removal";
      if (/^Destroy all creatures\.(?: They can't be regenerated\.)?$/.test(text)) return "wipes";
    }
    var mana=CS.simpleMana(s);
    return mana && mana.rock && s.cmc===2 && !mana.colors ? "ramp" : "";
  };

  // More Consistent Starts predates the fixed displayed checklist. Keep its
  // established eligibility rules until independent recommendation validation.
  // The legacy theme targets are private to this gate, never UI score or fit.
  function strengthGateParts(a) {
    if (!a.selected.length) return a.parts;
    return a.parts.filter(function(p){return p.key!=="protection";}).concat(a.selected.map(function(k,i){
      var have=a.counts["plan-"+k],max=Math.floor(20/a.selected.length)+(i<20%a.selected.length?1:0);
      return {key:"plan-"+k,have:have,points:Math.min(max,Math.floor(max*have/10+1e-8)),max:max};
    }));
  }

  // Cheap preflight and recheck at acceptance. Avoid evaluating a whole
  // replacement deck for a land, known engine piece or irreplaceable role.
  CS.strengthCandidate = function (before,added,out) {
    var role=CS.strengthRole(added);
    if (!role || !out || !before || !before.ok || !before.comboReady || isLandSlim(out) ||
        added.cmc>out.cmc || !strengthGateParts(before).some(function(p){ return p.key===role && p.points<p.max; })) return false;
    var prev=before.profile.cards.find(function(c){ return c.id===out.id; });
    if (!prev || prev.commander || Object.keys(prev.roles).length || !fixedSources(added,before.sources)) return false;
    var cmd=before.profile.commander, route=before.profile.route || {};
    if (cmd && Object.keys(prev.gives).some(function (k) { return cmd.wants[k]; })) return false;
    var types=route.topTypes || route.topType;
    if ([route.kind].concat(route.also || []).concat(before.selected).some(function (k) {
      if (k==="kindred" && types && [].concat(types).some(function(t) {
        var words=String(out.oracle || "").toLowerCase().split(/[^a-z'-]+/);
        return words.includes(t) || words.includes(kinPlural(t));
      })) return true;
      return k && servesPlan(k,prev,out,types);
    })) return false;
    // For a colored addition require a majority of first tens to contain
    // three lands including distinct sources for every printed colored pip.
    if (/[WUBRGC]/.test(added.manaCost)) {
      var access=openingCoverage(before.draw.library,before.draw.lands,before.sources,added);
      if (!access || access.chance<0.5) return false;
    }
    if (before.draw.turnThree<0.5 || !cmd) return false;
    if ((CS.simpleMana(added)||{}).identity && !before.cards.some(function(s){
      return s.colorIdentity && s.colorIdentity.length && before.profile.cards.some(function(c){ return c.commander && c.id===s.id; });
    })) return false;
    return true;
  };

  CS.supportsStrength = function (before,after,added,out,cap) {
    if (!CS.strengthCandidate(before,added,out)) return false;
    var change=CS.swapImpact(before,after), role=CS.strengthRole(added);
    if (!change || !after.comboReady || change.power<=0 || change.bracket>0 ||
        (cap && after.bracket.n>Math.max(2,cap))) return false;
    if (before.combos.some(function(id){ return !after.combos.includes(id); })) return false;
    var previous=strengthGateParts(before), projected=strengthGateParts(after);
    if (previous.length!==projected.length || projected.some(function(p,i){return p.key!==previous[i].key || p.have<previous[i].have;})) return false;
    if (projected.reduce(function(sum,p,i){return sum+p.points-previous[i].points;},0)<=0 ||
        !projected.some(function(p,i){return p.key===role && p.points>previous[i].points;})) return false;
    var group=role==="removal" || role==="wipes" || role==="protection" ? "interaction" : role;
    return after.power.rows.some(function(row,i){
      return row.key===group && row.chance>before.power.rows[i].chance && row.names.includes(added.name);
    });
  };

  // Card facts describe a possible event, never a guarantee that it resolves.
  // Match the front face only. A token can enter, but was never cast.
  var factCache = new WeakMap(); // Slim cards are immutable for one load.
  var factTypes = /^(artifact|creature|enchantment|planeswalker|battle|instant|sorcery|land)$/;
  var factTokens = /^(treasure|clue|food|blood|map|powerstone|gold|incubator)$/;
  function singularFact(w) {
    if (/^(elves|dwarves|wolves)$/.test(w)) return w.slice(0, -3) + "f";
    if (/^(allies|faeries|zombies)$/.test(w)) return w === "allies" ? "ally" : w.slice(0, -1);
    if (/^(witches|foxes|sphinxes)$/.test(w)) return w.slice(0, -2);
    return w.replace(/([^siu])s$/, "$1");
  }

  CS.effectRecord = function (s) {
    var cached = factCache.get(s);
    if (cached) return cached;
    var type = (s.frontType || s.typeLine || "").split("//")[0].toLowerCase();
    var t = CS.synText({name:s.name, typeLine:type, text:s.oracle != null ? s.oracle : s.text, loyalty:s.loyalty})
      .replace(/\([^)]*\)/g, "").replace(/\bthis (creature|artifact|enchantment|permanent|spell|vehicle|land)\b/g, "~");
    var events = Object.create(null), rewards = Object.create(null);
    var types = (type.match(/[a-z-]+/g) || []).filter(function (v) { return !/^(legendary|snow|basic|world|kindred|-)$/.test(v); });
    var land = types.indexOf("land") >= 0;
    var body = types.indexOf("creature") >= 0;
    var permanent = !/\b(instant|sorcery)\b/.test(type);
    var terms = Object.create(null);
    function give(key) { events[key] = true; }
    function want(key) { rewards[key] = true; }
    types.forEach(function (v) {
      if (!land) give("cast:" + v);
      if (permanent) { give("enter:" + v); give("card:" + v); }
      if (!factTypes.test(v)) terms[v] = true;
    });
    if (!land && !body) give("cast:noncreature");
    if (/\b(instant|sorcery)\b/.test(type)) give("cast:spellpair");
    if (/\blegendary\b/.test(type) && !land) give("cast:legendary");
    if (body && /\bwhen ~ enters,/.test(t)) give("trigger:entry");
    if (body && /\bwhen ~ dies\b/.test(t)) give("trigger:death");
    if (body && /\bwhen(ever)? ~ attacks\b/.test(t)) give("trigger:attack");
    var own = t.replace(/\b(its controller|its owner|that player|that opponent|target opponent|each opponent|an opponent|(?:your )?opponents each|each other player|they) (may )?(creates?|investigates?|gains?|draws?|sacrifices?|discards?|mills?)\b[^.\n]*/g, "");
    // A condition can reward an event without producing it. Keep the effect after the comma.
    var action = own.replace(/\b(?:whenever|when|if|each time) you (?:would )?(?:gain life|discard (?:a card|one or more cards)|sacrifice [^,\n.]+|create [^,\n.]+|cast a spell from exile|play a card from exile|put [^,\n.]+ counters? on [^,\n.]+)(?=,| |$)/g, "");
    function makesToken(v) {
      give("enter:" + v);
      give("token:" + v);
      give("event:token");
      if (factTokens.test(v)) { give("enter:artifact"); give("token:artifact"); }
    }
    if (/\binvestigate\b/.test(action)) makesToken("clue");
    if (/\bincubate \d/.test(action)) makesToken("incubator");
    if (/\b(?:amass (?:[a-z]+ )?|fabricate )\d/.test(action)) makesToken("creature");
    action.replace(/\bcreate(?:s)? ([^.,\n;]{0,140}?)\btokens?\b/g, function (_, spec) {
      give("event:token");
      if (/\b(role|shard)\b/.test(spec)) makesToken("enchantment");
      var v = spec.split(/\b(?:white|blue|black|red|green|colorless|and)\b/).pop();
      (v.match(/[a-z-]+/g) || []).forEach(function (w) {
        if (factTokens.test(w) || factTypes.test(w) || (/\bcreature\b/.test(v) && !/^(a|an|one|two|three|that|many|x|legendary|for|each|of|tapped|attacking|snow)$/.test(w))) makesToken(w);
      });
      return _;
    });
    if (/(?:^|you (?:may )?|, |: |\. )gain (?:\d+|x|that much) life\b/m.test(action) || /(?:^|, )lifelink(?:, |$)/m.test(action)) give("event:life");
    // An instruction to each player includes you. A trigger observing a draw
    // and an instruction to each other player do not supply a card.
    if (/(?:^|[,:.] |you (?:may )?|then )draw (?:a|two|three|four|x|that many) cards?\b|\bdraw cards equal to\b|(?:^|[,:.] )each player draws (?:a|two|three|four|x|that many) cards?\b/m.test(ownDrawText(t))) give("event:draw");
    if (/\bdiscard (?:a card|two cards|one or more cards|your hand)\b/.test(action)) give("event:discard");
    if (/(?:\byou |^|, |: )(?:mill (?:\d+|x|that many)|surveil \d+)\b/m.test(action)) give("event:mill");
    if (/\bput [^.\n]*?\+1\/\+1 counters? on (?!target creature an opponent controls)/.test(action) || /\benters with [^.\n]*?\+1\/\+1 counters?/.test(action)) give("event:growth");
    if (/\bproliferate\b/.test(action)) want("event:growth");
    if (/\b(?:create|put) [^.\n]*?energy counters?|\bget \{e\}/.test(action)) give("event:energy");
    if (/\bpay \{e\}/.test(action)) want("event:energy");
    // A multi-permanent activation can supply a sacrifice event. No claim
    // that a single token pays the cost or the activation is affordable.
    if (/(?:\byou may |^|, |: )sacrifice (?:(?:another |an? )?(?:creature|artifact|permanent|~|token|land|food)\b|(?:two|three|four|five) (?:creatures|artifacts|permanents|tokens|lands|foods):)/m.test(action)) give("event:sacrifice");
    if (/(?:^|: |, |\. |\byou (?:may )?)sacrifice (?:another |an? )?(creature|artifact|food|treasure|clue|token)\b/im.test(action)) {
      action.replace(/\bsacrifice (?:another |an? )?(creature|artifact|food|treasure|clue|token)\b/g, function (_, v) {
        want(v === "token" ? "event:token" : "token:" + v);
        if (v === "creature" && /sacrifice (another |a )?creature:/.test(action)) want("trigger:death");
        return _;
      });
    }
    if (/\bexile (?:another |up to one )?target [^.\n]*?creature [^.\n]*?you control[^.\n]*(?:\. |, )?(?:then )?return (?:it|that card|them) to the battlefield/.test(action)) want("trigger:entry");
    if (/\b(?:an additional combat|additional combat phase)\b/.test(action)) want("trigger:attack");
    if (/\byou (?:may|can) (?:play|cast) [^.\n]*?(?:exiled|from exile)|\b(?:cascade|discover \d|foretell|suspend \d|impulse draw)\b/.test(action) ||
        /\bexile [^.\n]*?top [^.\n]*?your library[^.\n]*\. [^.\n]*?you may (?:play|cast)/.test(action)) give("event:exile");
    if (/\b(?:whenever|when) you (?:play a card|cast a spell) from exile\b/.test(own)) want("event:exile");
    if (/\bwhenever you gain life\b/.test(own)) want("event:life");
    if (/\bwhenever you (?:draw a card|draw your second card)\b/.test(own)) want("event:draw");
    if (/\bwhenever you discard (?:a card|one or more cards)\b/.test(own)) want("event:discard");
    if (/\b(?:return|put) target creature card from your graveyard (?:to|onto) the battlefield|\b(?:flashback|escape|delve|dredge|unearth|threshold|delirium)\b/.test(own)) want("event:mill");
    // Creature tokens can die. A nontoken-only or exile trigger cannot use their deaths.
    if (/\bwhenever (?:another |one or more |a )?creatures? you control (?:die|dies),/.test(own)) want("token:creature");
    if (/\bwhenever you sacrifice (?:an? permanent|one or more permanents)\b/.test(own)) want("event:sacrifice");
    if (/\b(?:whenever|if) (?:one or more |a )?\+1\/\+1 counters? (?:are|is|would be) put on/.test(own)) want("event:growth");
    if (/\b(?:if|whenever) (?:you (?:would )?create (?:a token|one or more tokens)|one or more tokens enter)/.test(own)) want("event:token");
    if (/\bcreature tokens you control (?:get|have)/.test(own)) want("token:creature");
    else if (/(?:^|, |\. )tokens you control (?:get|have)/m.test(own)) want("event:token");
    // Stop at a boundary. "from your graveyard", "with mana value ...",
    // "other than the first" and similar qualifications are not unconditional hooks.
    own.replace(/\bwhenever you cast (?:an? )?(instant or sorcery|[a-z-]+)(?: spells?)?,/g, function (_, v) {
      if (v !== "spell" && v !== "your") want("cast:" + (v === "instant or sorcery" ? "spellpair" : v));
      return _;
    });
    own.replace(/\bwhenever (?:another |one or more |an? )?(nontoken |token )?([a-z-]+)(?: creatures?)? (?:enters?|enter the battlefield|enters the battlefield) under your control,/g, function (_, token, v) {
      if (v === "token" || v === "tokens") want("event:token");
      else want((token === "nontoken " ? "card:" : token ? "token:" : "enter:") + singularFact(v));
      return _;
    });
    // Both word orders occur in Oracle. The payoff may specify physical cards or tokens.
    own.replace(/\bwhenever (?:another |one or more |an? )?(nontoken |token )?([a-z-]+)(?: creatures?)? you control (?:enter|enters),/g, function (_, token, v) {
      want((token === "nontoken " ? "card:" : token ? "token:" : "enter:") + singularFact(v));
      return _;
    });
    if (/\blandfall\b/.test(own)) want("enter:land");
    own.replace(/\b([a-z-]+)(?: creatures?)? you control (?:get \+|have |gain )/g, function (_, v) {
      v = singularFact(v);
      if (!/^(permanent|other|another|creature|token|commander|all|tapped|attacking|equipped|enchanted|modified|legendary|nonland|nontoken|colorless|white|blue|black|red|green)$/.test(v)) want("enter:" + v);
      return _;
    });
    // Text affinity is weak evidence only. No cost, price, set, art or deck-list labels.
    (t.replace(/\{e\}/g, " energy ").replace(/\+1\/\+1 counter/g, " pluscounter").replace(/\{[^}]*\}/g, "").match(/[a-z]{3,}/g) || []).forEach(function (v) {
      terms[singularFact(v)] = true;
    });
    (s.keywords || []).forEach(function (v) { terms["k:" + v] = true; });
    var facts = { name:s.name, library:/onto the battlefield/i.test(s.oracle || s.text || '') ? libraryRule(s) : null, land:land, events:Object.keys(events), rewards:Object.keys(rewards), terms:Object.keys(terms) };
    factCache.set(s, facts);
    return facts;
  };

  // Presence per 10,000 distinct paper Commander nonlands, Oracle 2026-12-22.
  // Rates are label-free. The default covers rare and newly released mechanics.
  var termRates = {"abilitie":109,"ability":210,"able":89,"activate":352,"activated":52,"add":371,"addition":106,"additional":221,"advisor":62,"affinity":27,"after":36,"alien":16,"all":534,"ally":78,"alone":24,"also":19,"amass":22,"among":306,"amount":57,"and":2149,"angel":105,"another":522,"any":704,"anywhere":42,"ape":14,"arcane":51,"archer":37,"are":271,"aren":11,"artifact":749,"artificer":99,"assassin":56,"assign":21,"attach":75,"attached":65,"attack":773,"attacked":51,"attacker":16,"attacking":245,"attraction":15,"aura":443,"avatar":54,"back":12,"banding":10,"barbarian":14,"bard":25,"base":77,"basic":156,"bat":22,"battle":19,"battlefield":872,"bear":25,"beast":192,"become":394,"been":22,"before":17,"beginning":791,"berserker":54,"bestow":14,"bird":163,"black":244,"block":266,"blocked":272,"blocking":69,"blood":15,"blue":157,"boar":22,"book":16,"borg":16,"both":38,"bottom":187,"bushido":12,"but":12,"can":649,"card":3162,"cascade":17,"cast":1146,"cat":117,"cause":20,"centaur":28,"chandra":10,"change":14,"changeling":23,"channel":11,"charge":43,"choice":187,"choose":666,"chosen":126,"citizen":49,"clash":10,"class":11,"cleric":217,"clue":23,"coin":23,"color":251,"colorless":161,"combat":576,"combination":12,"command":16,"commander":62,"connive":16,"constellation":11,"construct":90,"control":3033,"controlled":27,"controller":297,"convoke":37,"copie":24,"copy":224,"cost":505,"could":12,"counter":633,"countered":48,"crab":16,"create":1085,"created":10,"creature":5260,"crew":67,"crocodile":12,"cumulative":21,"curse":15,"cycle":29,"cycling":84,"cyclops":11,"damage":1467,"daybound":11,"deal":1266,"dealt":238,"deathtouch":179,"deck":11,"declare":10,"declared":12,"defender":117,"defending":73,"delirium":24,"demon":82,"desert":10,"destroy":537,"destroyed":20,"detective":32,"devil":22,"devoid":43,"devotion":20,"didn":41,"die":447,"died":38,"different":35,"dinosaur":84,"discard":529,"discarded":28,"disguise":14,"distribute":13,"divided":25,"djinn":22,"doctor":19,"doe":22,"doesn":96,"dog":53,"domain":18,"don":148,"double":141,"down":59,"dragon":179,"drake":35,"draw":1154,"drawn":13,"dread":10,"drone":24,"druid":128,"dryad":19,"dungeon":17,"during":254,"dwarf":58,"each":1710,"earthbend":11,"echo":16,"effect":18,"eight":26,"elder":21,"eldrazi":70,"elemental":236,"elephant":32,"elf":232,"elk":14,"emblem":18,"empower":11,"enchant":396,"enchanted":423,"enchantment":270,"end":1973,"energy":46,"engine":13,"enter":2082,"entered":33,"entwine":10,"equal":510,"equip":208,"equipment":271,"equipped":226,"escape":12,"evoke":12,"exactly":14,"exalted":13,"except":88,"excess":11,"exchange":15,"exert":11,"exhaust":12,"exile":850,"exiled":186,"explore":15,"extra":16,"face":99,"faerie":63,"fear":24,"fewer":16,"fight":46,"finality":14,"firebending":10,"first":331,"fish":24,"five":101,"flash":227,"flashback":78,"flip":28,"flying":1393,"food":64,"for":1029,"forest":49,"forestwalk":14,"foretell":19,"four":186,"fox":18,"fractal":11,"frog":31,"from":1494,"fungus":23,"gain":1388,"gained":30,"game":63,"gargoyle":12,"gate":10,"get":1644,"giant":83,"gnome":12,"goad":19,"goaded":11,"goblin":193,"god":35,"golem":59,"gorgon":11,"graveyard":1148,"greater":156,"greatest":55,"green":284,"griffin":18,"ha":642,"had":53,"half":26,"halfling":19,"hand":1168,"hasn":12,"haste":438,"have":502,"her":11,"hero":111,"heroic":15,"hexproof":105,"him":16,"historic":18,"homunculus":11,"horror":115,"horse":18,"human":1507,"hydra":21,"iii":72,"illusion":43,"imp":14,"incubate":10,"indestructible":159,"infect":17,"insect":100,"instant":239,"instead":302,"intimidate":12,"into":538,"investigate":41,"island":39,"islandwalk":16,"isn":55,"it":935,"jace":19,"k:affinity":25,"k:amass":23,"k:basic landcycling":13,"k:bestow":14,"k:bushido":12,"k:cascade":12,"k:changeling":20,"k:channel":10,"k:choose a background":10,"k:connive":16,"k:constellation":11,"k:convoke":34,"k:crew":59,"k:cumulative upkeep":19,"k:cycling":113,"k:daybound":11,"k:deathtouch":109,"k:defender":96,"k:delirium":24,"k:devoid":43,"k:disguise":14,"k:domain":18,"k:double strike":40,"k:double":44,"k:earthbend":11,"k:echo":15,"k:empower jace":11,"k:enchant":391,"k:entwine":10,"k:equip":198,"k:escape":10,"k:evoke":11,"k:exalted":11,"k:exert":11,"k:exhaust":12,"k:explore":18,"k:fear":12,"k:fight":47,"k:first strike":117,"k:flash":202,"k:flashback":70,"k:flying":1016,"k:food":49,"k:foretell":17,"k:goad":28,"k:haste":209,"k:heal":10,"k:heroic":14,"k:hexproof":30,"k:incubate":11,"k:indestructible":33,"k:infect":13,"k:investigate":43,"k:islandwalk":11,"k:kicker":75,"k:landcycling":31,"k:landfall":67,"k:landwalk":39,"k:lifelink":121,"k:madness":20,"k:manifest":19,"k:max speed":10,"k:megamorph":10,"k:menace":130,"k:metalcraft":10,"k:mill":187,"k:monstrosity":12,"k:morph":50,"k:mutate":11,"k:nightbound":11,"k:ninjutsu":11,"k:partner with":17,"k:partner":42,"k:plot":13,"k:power-up":12,"k:prepared":23,"k:proliferate":31,"k:protection":58,"k:prowess":31,"k:raid":15,"k:reach":140,"k:rebound":11,"k:regenerate":79,"k:role token":12,"k:scry":130,"k:shroud":11,"k:start your engines!":12,"k:station":20,"k:storm":10,"k:surveil":79,"k:suspend":23,"k:swampwalk":13,"k:threshold":31,"k:toxic":12,"k:trample":324,"k:transform":138,"k:treasure":115,"k:typecycling":32,"k:unearth":18,"k:venture into the dungeon":12,"k:vigilance":242,"k:ward":65,"k:warp":10,"kavu":20,"kicked":86,"kicker":76,"kind":16,"kithkin":31,"klingon":18,"knight":172,"kor":30,"kraken":13,"land":668,"landcycling":13,"landfall":67,"last":24,"least":32,"leave":126,"left":22,"legendary":95,"less":456,"lesser":11,"lesson":33,"level":20,"leviathan":11,"library":865,"life":960,"lifelink":218,"lizard":60,"long":345,"look":197,"lord":12,"lose":456,"lost":30,"loyalty":30,"madness":21,"main":43,"mana":775,"manifest":19,"many":128,"max":11,"maximum":18,"may":1494,"megamorph":10,"menace":199,"mercenary":37,"merfolk":114,"metalcraft":10,"mill":174,"milled":20,"minion":14,"minotaur":36,"mode":11,"modified":15,"monarch":21,"monk":50,"monstrosity":12,"more":595,"morph":51,"most":10,"mount":20,"mountain":30,"mouse":10,"move":10,"much":73,"multicolored":21,"must":18,"mutant":77,"mutate":12,"myr":18,"myriad":11,"name":80,"named":112,"new":69,"next":341,"nightmare":33,"ninja":42,"ninjutsu":12,"noble":76,"non":62,"nonartifact":16,"nonbasic":20,"nonblack":26,"noncombat":13,"noncreature":128,"nonland":256,"nonlegendary":14,"nontoken":107,"not":32,"number":611,"octopus":19,"officer":25,"ogre":44,"oil":15,"once":119,"one":943,"only":418,"onto":324,"ooze":22,"opponent":1135,"orc":47,"order":153,"other":577,"otherwise":46,"otter":10,"out":23,"own":82,"owner":474,"paid":26,"party":14,"pay":412,"paying":113,"peasant":18,"performer":11,"permanent":654,"persist":10,"phase":85,"phoenix":11,"phyrexian":153,"pile":12,"pilot":23,"pirate":62,"plain":34,"planeswalker":258,"plant":36,"play":148,"player":1252,"plot":11,"plus":63,"pluscounter":848,"poison":20,"power":579,"powerstone":11,"prepared":23,"prevent":143,"prevented":21,"process":12,"proliferate":31,"protection":109,"prowess":35,"put":1770,"putting":17,"quest":12,"rabbit":14,"raid":15,"random":152,"ranger":22,"rat":46,"rather":60,"reach":181,"rebel":29,"rebound":12,"red":215,"regenerate":78,"regenerated":43,"remain":47,"remove":169,"removed":18,"repeat":12,"rest":176,"result":15,"return":783,"reveal":395,"revealed":72,"rhino":24,"ring":19,"robot":58,"rogue":207,"role":11,"roll":37,"room":17,"rounded":23,"sacrifice":945,"sacrificed":58,"saddle":14,"saddled":11,"saga":79,"same":67,"samurai":29,"saproling":28,"satyr":13,"scarecrow":17,"scientist":29,"scout":100,"scry":132,"search":290,"second":77,"serpent":20,"seven":88,"shade":11,"shadow":13,"shaman":158,"shapeshifter":56,"share":38,"shield":10,"shroud":33,"shuffle":360,"siege":12,"single":20,"six":44,"size":18,"skeleton":30,"skip":16,"sliver":36,"snake":62,"snow":21,"soldier":387,"sorcerer":22,"sorcery":378,"source":74,"spacecraft":30,"spawn":13,"speed":13,"spell":1001,"spellshaper":18,"spend":61,"spent":77,"sphinx":30,"spider":53,"spirit":274,"squirrel":21,"start":19,"starting":26,"station":21,"step":464,"sticker":13,"stickers":16,"still":31,"storm":12,"strike":329,"stun":32,"surveil":73,"suspend":28,"swamp":32,"swampwalk":16,"take":23,"tap":315,"tapped":387,"target":3792,"tempt":18,"ten":16,"than":264,"that":1844,"the":2978,"their":506,"them":316,"then":861,"there":148,"they":252,"third":14,"this":1403,"thopter":23,"those":233,"though":79,"three":415,"threshold":32,"tied":15,"time":168,"token":1125,"top":514,"total":75,"toughness":210,"toxic":19,"trample":503,"transform":67,"transformed":25,"treasure":121,"treefolk":41,"trigger":60,"triggered":27,"troll":20,"turn":2681,"turned":42,"turtle":33,"twice":46,"two":832,"type":274,"tyranid":12,"under":215,"unearth":20,"unicorn":11,"unless":188,"unlock":13,"untap":311,"untapped":117,"until":1781,"upkeep":365,"value":373,"vampire":156,"vedalken":24,"vehicle":102,"venture":12,"vigilance":357,"villain":72,"vote":12,"wa":247,"wall":73,"ward":78,"warlock":69,"warp":12,"warrior":451,"wasn":13,"way":332,"were":54,"werewolf":33,"when":1961,"whenever":2240,"where":365,"while":36,"white":307,"who":51,"win":40,"with":1479,"wither":12,"without":144,"wizard":404,"wolf":50,"would":305,"wurm":38,"you":4782,"your":2516,"zombie":252,"zone":16};
  function factWeight(k) {
    if (/^(enter|card):creature$|^event:draw$/.test(k)) return 0.22;
    if (/^(enter|card):land$/.test(k)) return 0.12;
    if (/^(enter|card|token):artifact$|^cast:noncreature$|^event:token$/.test(k)) return 0.65;
    return 1;
  }
  function factLabel(k) {
    var v = k.split(":")[1], kind = k.split(":")[0];
    if (kind === "event" || kind === "trigger") return {
      life:"life gain", growth:"+1/+1 counters", draw:"card draw", discard:"discard",
      sacrifice:"sacrificing permanents", token:"token creation", energy:"energy",
      mill:"stocking the graveyard", exile:"playing from exile", entry:"enters trigger", death:"dies trigger", attack:"attack trigger"
    }[v] || v;
    if (kind === "cast") return v === "spellpair" ? "instant or sorcery cast" : v + " spell cast";
    if (kind === "card") return "nontoken " + v + " enters";
    if (kind === "token") return v + " token";
    return v + " enters";
  }
  // Compile once per pile, index both directions and exclude self from each lookup.
  CS.deckContext = function (slims, names) {
    var zone = [].concat(names || []).map(CS.nameKey);
    var supply = Object.create(null), demand = Object.create(null), terms = Object.create(null);
    var known = Object.create(null), n = 0, sources = [], targets = [];
    (slims || []).forEach(function (s) {
      if (!s || !s.name || CS.isBasicLand(s.name)) return;
      var key = CS.nameKey(s.name);
      if (known[key]) return;
      known[key] = true;
      var f = CS.effectRecord(s);
      var cmd = zone.indexOf(key) !== -1;
      if (f.library && !f.library.loyalty && f.library.limit !== "x") sources.push({ name:s.name, rule:f.library, commander:cmd });
      if ((s.cmc >= 6 || f.events.indexOf("trigger:entry") !== -1) && !cmd && !f.land) targets.push(s);
      function index(map, field) {
        f[field].forEach(function (v) {
          var row = map[v] || (map[v] = {count:0, sample:s.name});
          if (row.count === 1) row.second = s.name;
          row.count++;
          if (cmd) row.commander = s.name;
        });
      }
      index(supply, "events");
      index(demand, "rewards");
      if (!f.land || cmd) {
        index(terms, "terms");
        n++;
      }
    });
    return {sources:sources, targets:targets, terms:terms, supply:supply, demand:demand, n:n, known:known};
  };

  CS.contextEvidence = function (s, ctx, inList) {
    var out = {bonus:0, affinity:0, interaction:0, links:[]};
    if (!s || !ctx || !ctx.n || (!inList && ctx.known[CS.nameKey(s.name)])) return out;
    var f = CS.effectRecord(s);
    if (f.land) return out;
    // A cut compares one card with the remaining list. Remove its own votes.
    var exclude = inList && ctx.known[CS.nameKey(s.name)] ? 1 : 0;
    function remaining(row, field, v) {
      if (!exclude || !row || f[field].indexOf(v) < 0) return row;
      if (row.count < 2) return null;
      return {count:row.count - 1, commander:row.commander === s.name ? null : row.commander,
        sample:row.sample === s.name ? row.second : row.sample};
    }
    var signals = [];
    f.terms.forEach(function (v) {
      var hit = remaining(ctx.terms[v], 'terms', v);
      if (!hit || (!hit.commander && hit.count < 2)) return;
      var rate = (termRates[v] || 7) / 10000;
      if (rate >= 0.14) return;
      var expected = (ctx.n - exclude) * rate;
      // Two observations are weak unless the commander also names the mechanic.
      var extra = hit.count - expected + (hit.commander ? 1.8 : 0);
      if (extra <= 0) return;
      var strength = Math.log(1 + extra / (1.8 + expected)) * Math.min(1, extra / 3);
      if (strength > 0) signals.push(strength);
    });
    signals.sort(function (a,b) { return b-a; });
    // Take only the strongest few. Repeating a keyword or having a long text box isn't a payoff.
    var sum = (signals[0] || 0) + 0.45*(signals[1] || 0) + 0.2*(signals[2] || 0);
    out.affinity = 1 - Math.exp(-sum);
    function match(keys, map, feeds) {
      keys.forEach(function (key) {
        var r = remaining(map[key], feeds ? 'rewards' : 'events', key);
        if (!r) return;
        var strength = factWeight(key) * (1 - Math.exp(-(r.count + (r.commander ? 5 : 0)) / (feeds ? 3 : 6)));
        out.links.push({ key:key, kind:factLabel(key), other:r.commander || r.sample,
          commander:!!r.commander, feeds:feeds, count:r.count, strength:strength });
      });
    }
    match(f.events, ctx.demand, true);
    match(f.rewards, ctx.supply, false);
    // Library hits are possibilities, weighted below deterministic events.
    function possible(other, feeds, cmd, count) {
      out.links.push({key:"hit", kind:"possible library hit", other:other, commander:cmd,
        feeds:feeds, count:count, strength:cmd ? 0.46 : Math.min(0.33, 0.11*count)});
    }
    if (s.cmc >= 6 || f.events.indexOf("trigger:entry") !== -1) {
      ctx.sources.forEach(function (src) {
        if (src.name !== s.name && CS.libraryTarget(src.rule, s)) possible(src.name, true, src.commander, 1);
      });
    }
    if (f.library) {
      var hits = ctx.targets.filter(function (card) { return card.name !== s.name && CS.libraryTarget(f.library, card); });
      if (hits.length) possible(hits[0].name, false, false, hits.length);
    }
    out.links.sort(function (a,b) { return b.strength-a.strength; });
    if (out.links.length) out.interaction = out.links[0].strength;
    out.bonus = 0.095 * out.affinity + 0.055 * out.interaction;
    return out;
  };

  // Never add a raw fit delta to a neural logit. The independent list sort
  // remains available whether or not the trained model is present.
  CS.contextOrder = function (slims, names, cards, trained) {
    if (trained) return cards.map(function () { return 0; });
    var ctx = CS.deckContext(slims, names);
    return cards.map(function (s) { return CS.contextEvidence(s, ctx).bonus; });
  };
  CS.contextFit = function (fit, card, ctx) {
    var tie = fit.tieIn != null ? fit.tieIn : fit.score;
    return tie + 500 * CS.contextEvidence(card, ctx).bonus;
  };

  // Remove the event, not its consequence. A trigger that also draws still supplies cards.
  // "That player" can be you in group draw, and a double draw still gives an extra card.
  function ownDrawText(t) {
    return t.split("\n").map(function (line) {
      if (/\b(?:the first time |if )you would draw a card[^.]*instead look at\b|\bif a player would draw a card[^.]*discards? a card instead/.test(line)) return "";
      if (/\b(?:an opponent|target opponent|opponent controls|opponent's graveyard)\b/.test(line))
        line = line.replace(/\bthat player (?:shuffles, then )?draws\b/g, "");
      if (/\btarget (?:nonland permanent|noncreature spell|creature you don't control|spell|artifact|creature or planeswalker)\b/.test(line))
        line = line.replace(/\bits controller draws\b/g, "");
      // A trigger granted to an opponent or driven by any player's spell can draw for you.
      if (/\b(?:whenever a player casts|gains? "when|has "when)\b/.test(line)) return line;
      return line
        .replace(/\b(?:whenever|when|each time) (?:you|an opponent|each opponent|a player) draws?\b/g, "")
        .replace(/\b(?:you|a player|an opponent) would draw\b/g, "")
        .replace(/\b(?:an opponent|each opponent|target opponent|opponents each|each other player|that opponent|target opponent may) draws?\b/g, "")
        .replace(/\bthat player reveals [^.\n]*?, then draws\b/g, "");
    }).join("\n");
  }

  // Only a literal library-to-battlefield instruction. A cascade or suspend cast
  // is not an enter-without-casting event. Unrecognized and qualified forms abstain.
  function libraryRule(s) {
    var t = CS.synText({name:s.name, text:s.oracle != null ? s.oracle : s.text, typeLine:s.frontType || s.typeLine})
      .replace(/\([^)]*\)/g, "");
    var rule = null;
    t.split("\n").some(function (line) {
      if (!/\b(?:your library|their library|(?:you )?mill that many cards|as you cascade)\b/.test(line)) return false;
      if (/\b(?:opponent|from (?:a|your) graveyard|power or less|toughness or less)\b/.test(line.split("onto the battlefield")[0])) return false;
      var hit = /\bput (?:up to one |any number of |one |a |an |all )?(nonland )?(aura or equipment|artifact|creature|permanent|land|gate|planeswalker|enchantment) cards?(?: with (?:total )?mana value (\d+|x) or less)? from among them onto the battlefield\b/.exec(line);
      var reveal = /\buntil you (?:exile|reveal) (?:a |an )(nonland )?(creature or planeswalker|artifact|permanent|creature|land) card\. (?:you may )?put that card onto the battlefield/.exec(line);
      if (/\bas you cascade, you may put a land card from among the exiled cards onto the battlefield/.test(line)) {
        rule = {types:["land"]};
      } else if (hit || reveal) {
        var m = hit || reveal;
        rule = { types:m[2].split(" or "), nonland:!!m[1], limit:m[3] || null };
      } else if (/\bif it's a land card, (?:you may )?put it onto the battlefield/.test(line)) {
        rule = {types:["land"]};
      } else if (/\bput a saga card and\/or a land card from among them onto the battlefield/.test(line)) {
        rule = {types:["saga","land"]};
      } else if (/\bputs all artifact, creature, and land cards revealed this way onto the battlefield, then does the same for enchantment cards/.test(line)) {
        rule = {types:["artifact","creature","land","enchantment"]};
      }
      if (rule && /^-\d+:/.test(line)) rule.loyalty = true;
      return !!rule;
    });
    return rule;
  }

  // Does one card satisfy the printed type / mana value filter? Never guesses X,
  // the revealed set, the total cost of other picks or availability of an ultimate.
  CS.libraryTarget = function (rule, s) {
    if (!rule || !s) return null;
    var type = String(s.frontType || s.typeLine || "").split("//")[0].toLowerCase().split(/\s+/);
    if (!type[0]) return null;
    var ok = rule.types.some(function (v) {
      return v === "permanent" ? type.some(function (w) { return /^(creature|artifact|land|planeswalker|battle|enchantment)$/.test(w); }) : type.indexOf(v) >= 0;
    });
    if (!ok || (rule.nonland && type.indexOf("land") !== -1)) return false;
    if (rule.limit === "x") return null;
    if (rule.limit && typeof s.cmc !== "number") return null;
    if (rule.limit && s.cmc > Number(rule.limit)) return false;
    if (rule.loyalty) return null;
    return true;
  };

  if (typeof module !== "undefined" && module.exports) module.exports = CS;
  else root.CS = CS;
})(typeof globalThis !== "undefined" ? globalThis : this);
