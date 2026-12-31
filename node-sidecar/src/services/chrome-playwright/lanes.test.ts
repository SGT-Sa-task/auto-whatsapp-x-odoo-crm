import assert from "node:assert/strict";
import test from "node:test";
import { isClaimableBlankUrl, resolveOpenManualLane } from "./lanes.js";

test("resolveOpenManualLane respects explicit lane override", () => {
  assert.equal(
    resolveOpenManualLane("crm_lead", "https://www.facebook.com/"),
    "crm_lead",
  );
  assert.equal(
    resolveOpenManualLane("facebook", "https://web.whatsapp.com/"),
    "facebook",
  );
});

test("resolveOpenManualLane routes Facebook URLs to facebook and non-FB URLs to crm_lead", () => {
  assert.equal(resolveOpenManualLane(undefined, undefined), "facebook");
  assert.equal(
    resolveOpenManualLane(undefined, "https://www.facebook.com/groups/123"),
    "facebook",
  );
  assert.equal(
    resolveOpenManualLane(undefined, "https://m.fb.com/post/1"),
    "facebook",
  );
  assert.equal(
    resolveOpenManualLane(undefined, "https://web.whatsapp.com/"),
    "crm_lead",
  );
  assert.equal(
    resolveOpenManualLane(undefined, "https://web.telegram.org/"),
    "crm_lead",
  );
});

test("isClaimableBlankUrl only matches empty, about:blank, and chrome://newtab", () => {
  assert.equal(isClaimableBlankUrl(""), true);
  assert.equal(isClaimableBlankUrl("about:blank"), true);
  assert.equal(isClaimableBlankUrl("chrome://newtab/"), true);
  assert.equal(isClaimableBlankUrl("https://www.facebook.com/"), false);
  assert.equal(isClaimableBlankUrl("https://web.whatsapp.com/"), false);
});
