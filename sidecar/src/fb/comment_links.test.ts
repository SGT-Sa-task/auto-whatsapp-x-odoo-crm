import assert from "node:assert/strict";
import { checkCommentLink, commentId, postIds } from "./comment_links.js";

const gbPost = "https://www.facebook.com/groups/123456/posts/987654321/";
const validComment =
  "https://www.facebook.com/groups/123456/posts/987654321/?comment_id=112233";
const validReply =
  "https://www.facebook.com/groups/123456/?multi_permalinks=987654321&reply_comment_id=445566";
const wrongPost =
  "https://www.facebook.com/groups/123456/posts/111111/?comment_id=112233";
const wrongGroup =
  "https://www.facebook.com/groups/999999/posts/987654321/?comment_id=112233";
const slugGroupComment =
  "https://www.facebook.com/groups/saigontrade/posts/987654321/?comment_id=112233";

assert.equal(postIds(gbPost).postId, "987654321");
assert.equal(postIds(gbPost).groupId, "123456");
assert.equal(commentId(validComment), "112233");
assert.equal(commentId(validReply), "445566");

assert.equal(checkCommentLink(validComment, gbPost), "");
assert.equal(checkCommentLink(validReply, gbPost), "");
assert.equal(checkCommentLink(slugGroupComment, gbPost), "");
assert.notEqual(checkCommentLink(gbPost, gbPost), "");
assert.notEqual(checkCommentLink(wrongPost, gbPost), "");
assert.notEqual(checkCommentLink(wrongGroup, gbPost), "");
assert.notEqual(checkCommentLink("https://google.com/?comment_id=1", gbPost), "");

console.log("comment_links tests passed");
