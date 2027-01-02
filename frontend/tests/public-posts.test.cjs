const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createPostStore } = require("../.next/cache/handbook-tests/tools/hypothesis-maker/publicPosts.js");

const post = { id: "a", name: "Reader", comment: "Hello" };

test("overlapping reads share a request and each board stays fresh for 45 seconds", async t => {
  let now = 100_000;
  t.mock.method(Date, "now", () => now);
  const calls = [];
  t.mock.method(globalThis, "fetch", async url => {
    calls.push(url.split("/").pop());
    return Response.json(url.endsWith("/reviews") ? { reviews: [post] } : { entries: [] });
  });
  const reviews = createPostStore("reviews");
  const guestbook = createPostStore("guestbook");
  await Promise.all([reviews.load(), reviews.load(), guestbook.load()]);
  assert.deepEqual(reviews.getSnapshot().posts, [post]);
  assert.deepEqual(guestbook.getSnapshot().posts, []);
  now += 44_999;
  await Promise.all([reviews.load(), guestbook.load()]);
  assert.deepEqual(calls, ["reviews", "guestbook"]);
  now++;
  await Promise.all([reviews.load(), reviews.load()]);
  await reviews.load(true);
  assert.deepEqual(calls, ["reviews", "guestbook", "reviews", "reviews"]);
});

test("failed reads never suppress a retry", async t => {
  const responses = [new Response(null, { status: 503 }), Response.json({}), Response.json({ entries: [post] })];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  const store = createPostStore("guestbook");
  for (const status of ["failed", "failed", "ready"]) {
    await store.load();
    assert.equal(store.getSnapshot().status, status);
  }
  assert.deepEqual(store.getSnapshot().posts, [post]);
});

test("a late response cannot undo a saved edit or restore a deleted post", async t => {
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ reviews: [post] }));
  const store = createPostStore("reviews");
  await store.load();
  for (const saved of [{ ...post, comment: "Edited" }, undefined]) {
    const pending = store.load(true);
    store.apply(post.id, saved);
    const expected = saved ? [saved] : [];
    assert.deepEqual(store.getSnapshot().posts, expected);
    await pending;
    assert.deepEqual(store.getSnapshot().posts, expected);
  }
  assert.equal(request.mock.callCount(), 3);
  store.apply(post.id, post);
  assert.deepEqual(store.getSnapshot().posts, [post]);
});
