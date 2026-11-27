import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSystem, emptyMemory, memoryBlock, parseReflection, parseReply } from "../src/prompt.ts";

test("parseReply splits the hidden state tag from the visible text", () => {
  const r = parseReply('Mii~? A pee-dee-eff? Teach me!\n<state face="curious" activity="tilting her head"/>');
  assert.equal(r.reply, "Mii~? A pee-dee-eff? Teach me!");
  assert.equal(r.face, "curious");
  assert.equal(r.activity, "tilting her head");
});

test("parseReply falls back to calm when the tag is missing or unknown", () => {
  assert.equal(parseReply("Nipah~!").face, "calm");
  assert.equal(parseReply('Hi <state face="angry" activity="x"/>').face, "calm");
  assert.equal(parseReply("").reply, "Mii~?");
});

test("parseReply reads the gesture and the new faces, in any attribute order", () => {
  const r = parseReply('Hello! <state gesture="wave" face="shy" activity="peeking at you"/>');
  assert.equal(r.reply, "Hello!");
  assert.equal(r.face, "shy");
  assert.equal(r.gesture, "wave");
  assert.equal(r.activity, "peeking at you");
  assert.equal(parseReply('Hi <state face="happy" activity="x"/>').gesture, "none");
  assert.equal(parseReply('Hi <state face="happy" gesture="dance" activity="x"/>').gesture, "none");
});

test("memory block lists taught concepts and says when nothing is known", () => {
  const empty = memoryBlock(emptyMemory());
  assert.match(empty, /Nothing yet\. Everything modern is new to you\./);
  const m = { ...emptyMemory(), userName: "Lain", concepts: [{ name: "pdf", explanation: "paper that lives in the phone", level: 2 }] };
  const block = memoryBlock(m);
  assert.match(block, /- pdf \(level 2\): paper that lives in the phone/);
  assert.match(block, /Their name is Lain/);
});

test("the cached bible block stays identical across memories", () => {
  const a = buildSystem(emptyMemory());
  const b = buildSystem({ ...emptyMemory(), facts: ["Likes ramen"] });
  assert.equal(a[0].text, b[0].text);
  assert.ok(a[0].cache_control);
  assert.notEqual(a[1].text, b[1].text);
});

test("parseReflection reads JSON, clamps levels and ignores junk", () => {
  const r = parseReflection(
    'Here: {"userName":"Lain","newFacts":["Likes ramen",""],"concepts":[{"name":"PDF","explanation":"a paper inside the phone","level":9},{"name":"","explanation":"x","level":1}],"interests":{"Computers":0.9,"bad":"x"},"episode":"Lain taught me about PDFs!"}',
  );
  assert.equal(r.userName, "Lain");
  assert.deepEqual(r.newFacts, ["Likes ramen"]);
  assert.equal(r.concepts.length, 1);
  assert.equal(r.concepts[0].name, "pdf");
  assert.equal(r.concepts[0].level, 5);
  assert.deepEqual(r.interests, { computers: 0.9 });
  assert.equal(parseReflection("not json").concepts.length, 0);
});

test("wonders are parsed, capped at two, and shown in the memory block", () => {
  const r = parseReflection('{"wonders":["Is Linux a penguin?","Can PDFs hold pictures?","Third one?", 5]}');
  assert.deepEqual(r.wonders, ["Is Linux a penguin?", "Can PDFs hold pictures?"]);
  const block = memoryBlock({ ...emptyMemory(), wonders: ["Is Linux a penguin?"], justAsked: "Is Linux a penguin?" });
  assert.match(block, /wondering about[\s\S]*Is Linux a penguin\?/);
  assert.match(block, /greeted them and asked/);
  assert.doesNotMatch(memoryBlock(emptyMemory()), /wondering about/);
});
