"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const CS = require("../core");

test("live role membership follows the same copy, cut, drop, land and wipe rules as the totals", () => {
  const card = (name, roles, options) => ({id: name, name, roles, ...options});
  const commander = card("Commander", {draw: true}, {commander: true});
  const repeat = card("Repeated rock", {ramp: true}, {copies: 3});
  const dropped = card("Undone pick", {ramp: true});
  const land = card("Utility land", {draw: true, ramp: true}, {land: true});
  const wipe = card("Conditional sweep", {wipes: true, removal: true});
  const added = CS.slimCard({id: "extra", name: "Unread pick", type_line: "Instant", oracle_text: "Destroy target artifact."});
  const profile = {cards: [commander, repeat, dropped, land, wipe]};
  const cuts = {"COMMANDER": 1, "Repeated rock": 1};
  const changes = [profile, cuts, [null, added], {[dropped.id]: true}];
  const members = [];
  const totals = CS.liveRoles(...changes, (role, member, copies) => members.push([role, member, copies]));
  assert.deepEqual(totals, {draw: 1, ramp: 3, wipes: 1, removal: 1});
  assert.deepEqual(totals, CS.liveRoles(...changes));
  assert.deepEqual(members, [
    ["draw", commander, 1], ["ramp", repeat, 2], ["ramp", land, 1],
    ["wipes", wipe, 1], ["removal", added, 1]
  ]);
});
