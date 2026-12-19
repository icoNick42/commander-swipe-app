/** @OnlyCurrentDoc */
/*
 * Commander Swipe swipe collector (cycle 94): a Google Apps Script web app bound to one private Google Sheet.
 *
 * doPost: the page's anonymous events, JSON text {v: 1, s: the visit's random code, app, ev: [events]}. Each send is
 *   checked (size, shape, known event kinds) and appended as one row: received (UTC, to the minute), visit code, app
 *   version, event count, the send itself. Apps Script never gives a script the sender's IP address, and nothing here
 *   records one. A cap on sends per 6 hours keeps junk from filling the sheet.
 * doGet: the learning loop reads rows after a given row number, with the read key (Script Properties READ_KEY,
 *   copied to the "read key" tab by setup()). Without the key it returns nothing.
 *
 * Setup: Extensions > Apps Script in the sheet, paste this file, run setup() once (allow access to this one sheet),
 * then Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone. The web app address goes into
 * core.js (CS.LEARN.url).
 */

var EVENTS_TAB = "events";
var KEY_TAB = "read key";
var MAX_BODY = 49000; // a sheet cell holds 50,000 characters; the page sends at most 48,000
var MAX_EVENTS = 400;
var WINDOW_CAP = 6000; // sends kept per 6 hours (the cache counter's life); more are dropped
var READ_BYTES = 4000000; // one read returns about this much at most
var KINDS = { deck: 1, swipe: 1, fill: 1, undo: 1, cut: 1, swap: 1, back: 1, drop: 1, late: 1, copy: 1, pile: 1, mode: 1, why: 1 };

function doPost(e) {
  try {
    var body = e && e.postData && e.postData.contents;
    if (!body || body.length > MAX_BODY) return reply_("size");
    var p = JSON.parse(body);
    if (!p || p.v !== 1 || typeof p.s !== "string" || !/^[a-z0-9]{8,16}$/.test(p.s)) return reply_("shape");
    if (!Array.isArray(p.ev) || !p.ev.length || p.ev.length > MAX_EVENTS) return reply_("shape");
    var app = typeof p.app === "string" ? p.app : "";
    if (!/^[a-z0-9.-]{0,16}$/i.test(app)) return reply_("shape"); // no cell can start with "=" (a formula)
    for (var i = 0; i < p.ev.length; i++) {
      var x = p.ev[i];
      if (!x || typeof x !== "object" || !KINDS[x.k]) return reply_("kind");
    }
    var cache = CacheService.getScriptCache();
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      var slot = "sends:" + Math.floor(Date.now() / 21600000); // one counter per 6-hour window
      var n = Number(cache.get(slot) || 0);
      if (n >= WINDOW_CAP) return reply_("full");
      cache.put(slot, String(n + 1), 21600);
      var at = Utilities.formatDate(new Date(), "UTC", "yyyy-MM-dd'T'HH:mm'Z'");
      eventsTab_().appendRow([at, p.s, app, p.ev.length, body]);
    } finally {
      lock.releaseLock();
    }
    return reply_("ok");
  } catch (err) {
    return reply_("error");
  }
}

function doGet(e) {
  var q = (e && e.parameter) || {};
  var key = PropertiesService.getScriptProperties().getProperty("READ_KEY");
  if (!key || q.key !== key) return json_({ error: "key" });
  var tab = eventsTab_();
  var last = tab.getLastRow();
  var from = Math.max(2, parseInt(q.from, 10) || 2);
  var limit = Math.min(5000, Math.max(1, parseInt(q.limit, 10) || 1000));
  if (from > last) return json_({ rows: [], next: from, last: last });
  var n = Math.min(limit, last - from + 1);
  var vals = tab.getRange(from, 1, n, 5).getValues();
  var rows = [];
  var bytes = 0;
  for (var i = 0; i < vals.length; i++) {
    var r = vals[i];
    var at = r[0] instanceof Date ? Utilities.formatDate(r[0], "UTC", "yyyy-MM-dd'T'HH:mm'Z'") : String(r[0]);
    rows.push([from + i, at, String(r[1]), String(r[2]), Number(r[3]) || 0, String(r[4])]);
    bytes += String(r[4]).length + 60;
    if (bytes > READ_BYTES) break;
  }
  return json_({ rows: rows, next: from + rows.length, last: last });
}

/** Run once from the editor: makes the events tab and the read key (also written to the "read key" tab). */
function setup() {
  eventsTab_();
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty("READ_KEY");
  if (!key) {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
    props.setProperty("READ_KEY", key);
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var k = ss.getSheetByName(KEY_TAB) || ss.insertSheet(KEY_TAB);
  k.getRange(1, 1, 2, 1).setValues([["Read key for the learning loop. Keep it private."], [key]]);
}

function eventsTab_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tab = ss.getSheetByName(EVENTS_TAB);
  if (!tab) {
    tab = ss.insertSheet(EVENTS_TAB, 0);
    tab.appendRow(["received (UTC)", "visit", "app", "events", "send"]);
    tab.setFrozenRows(1);
    tab.getRange("B:C").setNumberFormat("@"); // plain text: a visit code of digits stays as sent
    tab.getRange("E:E").setNumberFormat("@");
  }
  return tab;
}

function reply_(s) {
  return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.TEXT);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
