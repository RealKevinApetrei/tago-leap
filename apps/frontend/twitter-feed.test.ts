import test from 'node:test';
import assert from 'node:assert/strict';
import { serverEnv } from './src/lib/api-server/env';
import { fetchCryptoTweets } from './src/lib/api-server/clients/twitterClient';

test.beforeEach(() => {
  serverEnv.TWITTER_STREAM_API_KEY = 'legacy';
  serverEnv.TWITTER_FEED_ORIGIN = 'https://feed.example';
  serverEnv.TWITTER_FEED_API_KEY = 'feed-only';
});

test('selects the feed key and stops on a repeated opaque cursor', async t => {
  const urls: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    urls.push(new URL(input));
    assert.equal(new Headers(init.headers).get('x-api-key'), 'feed-only');
    assert.equal(init.redirect, 'error');
    return Response.json({
      tweets: [{ id: String(urls.length), text: 'BTC', createdAt: '2025-01-01' }],
      has_next_page: true, next_cursor: 'abc+/=',
    });
  });
  const result = await fetchCryptoTweets({ accounts: ['alpha', 'beta'] });
  assert.equal(result.length, 2);
  assert.equal(urls.length, 2);
  assert.equal(urls[0].origin, 'https://feed.example');
  assert.equal(urls[0].searchParams.get('query'), '(from:alpha OR from:beta) -filter:replies');
  assert.equal(urls[1].searchParams.get('cursor'), 'abc+/=');
});

test('missing key fails before requesting the feed', async t => {
  serverEnv.TWITTER_FEED_API_KEY = '';
  t.mock.method(globalThis, 'fetch', () => assert.fail());
  await assert.rejects(fetchCryptoTweets(), /together/);
});

test('a later error rejects the refresh instead of caching one page', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => ++calls === 1
    ? Response.json({ tweets: [], has_next_page: true, next_cursor: 'more' })
    : new Response(null, { status: 402 }));
  await assert.rejects(fetchCryptoTweets(), /402/);
  assert.equal(calls, 2);
});

test('legacy configuration still targets the original host', async t => {
  serverEnv.TWITTER_FEED_ORIGIN = serverEnv.TWITTER_FEED_API_KEY = '';
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    assert.equal(new URL(input).hostname, 'api.twitterapi.io');
    assert.equal(new Headers(init.headers).get('x-api-key'), 'legacy');
    return new Response(null, { status: 410 });
  });
  await assert.rejects(fetchCryptoTweets(), /410/);
});
