import assert from "node:assert/strict";
import test from "node:test";
import { parseNdjsonLine } from "./ndjson.js";

test("parseNdjsonLine parses valid JSON object lines", () => {
  const res = parseNdjsonLine('  {"cmd":"status","id":"1"}  ');
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.value.cmd, "status");
    assert.equal(res.value.id, "1");
  }
});

test("parseNdjsonLine rejects empty lines, arrays, primitives, and malformed JSON", () => {
  assert.deepEqual(parseNdjsonLine("   "), { ok: false, error: "empty_line" });
  assert.deepEqual(parseNdjsonLine("[1,2,3]"), {
    ok: false,
    error: "not_an_object",
  });
  assert.deepEqual(parseNdjsonLine('"hello"'), {
    ok: false,
    error: "not_an_object",
  });
  const bad = parseNdjsonLine("{bad");
  assert.equal(bad.ok, false);
});
