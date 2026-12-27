import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractPostKeyFromUrl,
  extractSharedPostUrlFromGraphql,
  fallbackPostKeyFromText,
  isAlreadyLikedButton,
  isComposerStoryCreateResponse,
  normalizeSharePostUrl,
} from "./share_latest.js";

describe("share_latest helpers", () => {
  it("detects already-liked state from aria-pressed or aria-label (EN/VI)", () => {
    assert.equal(isAlreadyLikedButton("true", "Like"), true);
    assert.equal(
      isAlreadyLikedButton(null, "Remove Like from Saigon Trade's post"),
      true,
    );
    assert.equal(isAlreadyLikedButton(undefined, "Bỏ thích bài viết"), true);
    assert.equal(isAlreadyLikedButton("false", "Like"), false);
    assert.equal(isAlreadyLikedButton(null, "Thích"), false);
    assert.equal(isAlreadyLikedButton(null, null), false);
  });

  it("matches ComposerStoryCreateMutation GraphQL responses", () => {
    assert.equal(
      isComposerStoryCreateResponse(
        "https://www.facebook.com/api/graphql/",
        "POST",
        200,
        "fb_api_req_friendly_name=ComposerStoryCreateMutation&variables={}",
      ),
      true,
    );
    assert.equal(
      isComposerStoryCreateResponse(
        "https://www.facebook.com/api/graphql/",
        "GET",
        200,
        "ComposerStoryCreateMutation",
      ),
      false,
    );
    assert.equal(
      isComposerStoryCreateResponse(
        "https://www.facebook.com/api/graphql/",
        "POST",
        500,
        "ComposerStoryCreateMutation",
      ),
      false,
    );
    assert.equal(
      isComposerStoryCreateResponse(
        "https://www.facebook.com/api/graphql/",
        "POST",
        200,
        "OtherMutation",
      ),
      false,
    );
  });

  it("extracts and unescapes sharedPostUrl from GraphQL response body", () => {
    const escapedBody =
      '{"data":{"story_create":{"story":{"url":"https:\\/\\/www.facebook.com\\/permalink.php?story_fbid=pfbid05Z6G78&id=61572485396817"}}}}';
    assert.equal(
      extractSharedPostUrlFromGraphql(escapedBody),
      "https://www.facebook.com/permalink.php?story_fbid=pfbid05Z6G78&id=61572485396817",
    );

    const rawBody =
      '{"url":"https://www.facebook.com/permalink.php?story_fbid=pfbid123&id=999"}';
    assert.equal(
      extractSharedPostUrlFromGraphql(rawBody),
      "https://www.facebook.com/permalink.php?story_fbid=pfbid123&id=999",
    );

    assert.equal(extractSharedPostUrlFromGraphql('{"ok":true}'), null);
  });

  it("normalizes Facebook post URLs by stripping tracking params", () => {
    const raw =
      "https://www.facebook.com/saigontrade/posts/123456789?__cft__[0]=abc&__tn__=%2CO%2CP-R&ref=page";
    assert.equal(
      normalizeSharePostUrl(raw),
      "https://www.facebook.com/saigontrade/posts/123456789",
    );

    const permalink =
      "https://www.facebook.com/permalink.php?story_fbid=999&id=111&__tn__=x";
    assert.equal(
      normalizeSharePostUrl(permalink),
      "https://www.facebook.com/permalink.php?story_fbid=999&id=111",
    );
  });

  it("extracts stable post keys from post URLs", () => {
    assert.equal(
      extractPostKeyFromUrl("https://www.facebook.com/page/posts/pfbid02abc"),
      "fb:posts:pfbid02abc",
    );
    assert.equal(
      extractPostKeyFromUrl(
        "https://www.facebook.com/permalink.php?story_fbid=12345&id=67890",
      ),
      "fb:story:12345",
    );
    assert.equal(
      extractPostKeyFromUrl("https://www.facebook.com/reel/555666"),
      "fb:reel:555666",
    );
  });

  it("produces deterministic fallback hash keys", () => {
    const a = fallbackPostKeyFromText(
      "https://www.facebook.com/saigontrade",
      "Hello   world",
    );
    const b = fallbackPostKeyFromText(
      "https://www.facebook.com/saigontrade",
      "Hello world",
    );
    assert.equal(a, b);
    assert.ok(a.startsWith("fb:hash:"));
  });
});
