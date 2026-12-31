import assert from "node:assert/strict";
import test from "node:test";
import { buildWaSendUrl, isValidWaPhone, normalizeWaPhone } from "./phone.js";

test("normalizeWaPhone converts Vietnamese local phone to 84 prefix", () => {
  assert.equal(normalizeWaPhone("0896915391"), "84896915391");
  assert.equal(normalizeWaPhone("0896 915 391"), "84896915391");
});

test("normalizeWaPhone preserves international format and strips formatting", () => {
  assert.equal(normalizeWaPhone("+84 896-915-391"), "84896915391");
  assert.equal(normalizeWaPhone("0084896915391"), "84896915391");
  assert.equal(normalizeWaPhone("84896915391"), "84896915391");
});

test("normalizeWaPhone and isValidWaPhone handle empty or invalid inputs", () => {
  assert.equal(normalizeWaPhone("   "), "");
  assert.equal(isValidWaPhone(""), false);
  assert.equal(isValidWaPhone("12345"), false);
  assert.equal(isValidWaPhone("84896915391"), true);
});

test("buildWaSendUrl encodes phone and message text", () => {
  const url = buildWaSendUrl("84896915391", "Xin chào test");
  assert.ok(url.startsWith("https://web.whatsapp.com/send?"));
  assert.ok(url.includes("phone=84896915391"));
  assert.ok(url.includes("Xin+ch%C3%A0o+test"));
});
