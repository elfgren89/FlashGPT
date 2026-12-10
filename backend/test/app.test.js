const assert = require("node:assert/strict");
const { test } = require("node:test");
const { once } = require("node:events");
const axios = require("axios");

const fixture = `
  <meta charset="utf-8">
  <div class="page-title"><h1><a>En tråd om blåbär</a></h1></div>
  <ul class="pagination"><li><a href="/t123p8">8</a></li><li><a href="/t123p2">2</a></li></ul>
  <div class="post"><a id="postcount1">#1</a><div class="post_message">Första raden<br>Andra raden</div></div>
`;
const quotedFixture = fixture.replace("Första raden<br>Andra raden", `
  Kort inledning.
  <div class="post-bbcode-quote-wrapper">
    <small>Citat:</small>
    <div class="post-bbcode-quote">
      <div>Ursprungligen postat av <strong>Testare</strong></div>
      <div class="post-clamped-text">Citerad rad.<br><br><br><br>Andra stycket.</div>
    </div>
  </div>
  <div class="post-bbcode-quote-wrapper">
    <small>Citat:</small>
    <div class="post-bbcode-quote"><div class="post-clamped-text">Citat utan namn.</div></div>
  </div>
  <br><br><br>Själva svaret.<br>Nästa rad.
`);

const requests = [];
axios.defaults.adapter = async (config) => {
  requests.push(config.url);
  if (config.url.endsWith("/t321p2")) {
    throw Object.assign(new Error("Rate limited"), { response: { status: 429, headers: { "retry-after": "120" } } });
  }
  if (config.url.endsWith("/t404")) {
    throw Object.assign(new Error("Missing"), { response: { status: 404, headers: {} } });
  }
  if (config.url.endsWith("/populara-amnen/")) {
    return {
      data: Buffer.from(`<table><tr><td><a class="thread-title" href="/t123">Blåbär</a>
        <a class="thread-forum-title">Mat</a><div class="text-muted">1 234 visningar • 2 läsare • 34 svar</div>
        </td></tr></table>`, "latin1"),
      headers: { "content-type": "text/html; charset=windows-1252" },
    };
  }
  return {
    data: Buffer.from(config.url.endsWith("/t321") ? fixture.replaceAll("/t123", "/t321")
      : config.url.endsWith("/t123p3") ? quotedFixture : fixture),
    headers: {},
  };
};

const app = require("../server");
const { analyzeText } = require("../model");
const { normalizeThreadUrl, scrapeForumThread } = require("../scraper");
const flashback = "https://www.flashback.org";
const request = globalThis.fetch;

test("normalizes Flashback links and rejects other input", () => {
  assert.equal(normalizeThreadUrl("http://flashback.org/t123p8?utm_source=x#post"), flashback + "/t123");
  assert.throws(() => normalizeThreadUrl("https://example.com/t123"), { status: 400 });
  assert.throws(() => normalizeThreadUrl(flashback + "/populara-amnen/"), { status: 400 });
});

test("supports both AI providers and reports upstream errors", async (t) => {
  const keys = ["USE_GEMINI", "OPENAI_API_KEY", "GEMINI_API_KEY", "OPENAI_MODEL", "GEMINI_MODEL"];
  const previous = keys.map((key) => process.env[key]);
  t.after(() => keys.forEach((key, index) => {
    if (previous[index] === undefined) delete process.env[key];
    else process.env[key] = previous[index];
  }));

  process.env.USE_GEMINI = "false";
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(() => analyzeText({ text: "Forumtext" }), { status: 503 });

  process.env.OPENAI_API_KEY = "test-openai";
  process.env.OPENAI_MODEL = "test-model";
  const provider = t.mock.method(globalThis, "fetch", async (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    assert.equal(body.model, "test-model");
    assert.match(body.messages[1].content, /Vilken sort\?\n\nInlägg från tråden:\nForumtext/);
    return Response.json({ choices: [{ message: { content: " Blåbär. " } }] });
  });
  assert.equal(await analyzeText({ text: "Forumtext", question: "Vilken sort?" }), "Blåbär.");

  process.env.USE_GEMINI = "true";
  process.env.GEMINI_API_KEY = "test-gemini";
  process.env.GEMINI_MODEL = "test-gemini-model";
  provider.mock.mockImplementation(async (url, options) => {
    assert.match(url, /\/test-gemini-model:generateContent$/);
    assert.equal(options.headers["x-goog-api-key"], "test-gemini");
    assert.match(JSON.parse(options.body).contents[0].parts[0].text, /Forumtext/);
    return Response.json({ candidates: [{ content: { parts: [{ text: "Svar." }] } }] });
  });
  assert.equal(await analyzeText({ text: "Forumtext" }), "Svar.");
  let attempts = 0;
  provider.mock.mockImplementation(async () => {
    attempts++;
    return attempts === 1
      ? new Response(null, { status: 503 })
      : Response.json({ candidates: [{ content: { parts: [{ text: "Svar efter nytt försök." }] } }] });
  });
  assert.equal(await analyzeText({ text: "Forumtext" }), "Svar efter nytt försök.");
  assert.equal(attempts, 2);

  attempts = 0;
  provider.mock.mockImplementation(async () => {
    attempts++;
    return new Response(null, { status: 503, headers: { "Retry-After": "30" } });
  });
  await assert.rejects(() => analyzeText({ text: "Forumtext" }), { status: 503, message: /tillfälligt otillgängligt/ });
  assert.equal(attempts, 1);

  provider.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  await assert.rejects(() => analyzeText({ text: "Forumtext" }), { status: 503 });
  provider.mock.mockImplementation(async () => new Response(null, { status: 400 }));
  await assert.rejects(() => analyzeText({ text: "Forumtext" }), { status: 502, message: /Gemini.*HTTP 400/ });
});

test("HTTP API validates input, streams posts, and honors Flashback's cooldown", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const get = (route, url, extra = {}) => request(`${base}/${route}?${new URLSearchParams({ url, ...extra })}`);

  assert.match(await (await request(`${base}/health`)).text(), /^OK$/);
  for (const route of ["page-count", "scrape", "scrape-stream"]) {
    assert.equal((await get(route, "https://example.com/t123")).status, 400);
  }
  assert.equal((await get("scrape-stream", flashback + "/t123", { interval: 0 })).status, 400);
  assert.equal((await get("scrape", flashback + "/t123", { maxPages: "2abc" })).status, 400);
  assert.equal(requests.length, 0);

  const info = await (await get("page-count", flashback + "/t123")).json();
  assert.deepEqual(info, { maxPageCount: 8, threadTitle: "En tråd om blåbär", estimatedPosts: 96 });

  const stream = await get("scrape-stream", flashback + "/t123p5", { maxPages: 2, interval: 2 });
  assert.match(stream.headers.get("content-type"), /^text\/event-stream/);
  const events = await stream.text();
  assert.match(events, /data: Hämtar 2 av 8 sidor/);
  const result = JSON.parse(events.match(/event: result\ndata: (.+)/)[1]);
  assert.equal(result.threadTitle, "En tråd om blåbär");
  assert.deepEqual(result.posts.map((post) => post.page), [1, 3]);
  assert.equal(result.posts[0].content, "Första raden\nAndra raden");
  assert.deepEqual(result.posts[1].parts, [
    { type: "text", text: "Kort inledning." },
    { type: "quote", author: "Testare", text: "Citerad rad.\n\nAndra stycket." },
    { type: "quote", text: "Citat utan namn." },
    { type: "text", text: "Själva svaret.\nNästa rad." },
  ]);
  assert.match(result.posts[1].content, /Citat från Testare:\nCiterad rad\.[\s\S]*Själva svaret\./);
  assert.deepEqual(requests, [flashback + "/t123", flashback + "/t123p3"]);

  const popular = await (await request(`${base}/popular-threads`)).json();
  assert.deepEqual(popular.threads[0], {
    title: "Blåbär", url: flashback + "/t123", category: "Mat", views: 1234, replies: 34,
  });

  assert.equal((await get("page-count", flashback + "/t404")).status, 404);
  const failedStream = await get("scrape-stream", flashback + "/t404");
  assert.match(await failedStream.text(), /event: scrape-error\ndata: .*Sidan finns inte/);
  assert.equal((await request(`${base}/analyze`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: 10 }),
  })).status, 400);

  const cancelled = new AbortController();
  cancelled.abort();
  const requestCount = requests.length;
  await assert.rejects(() => scrapeForumThread(flashback + "/t123", 1, 0, null, null, cancelled.signal),
    { name: "AbortError" });
  assert.equal(requests.length, requestCount);

  const partial = await scrapeForumThread(flashback + "/t321", 1, 0, 3);
  assert.equal(partial.pagesFetched, 1);
  assert.equal(partial.pagesPlanned, 3);
  assert.match(partial.warning, /begränsar.*120 sekunder/);
  assert.deepEqual(requests.slice(-2), [flashback + "/t321", flashback + "/t321p2"]);
  const cooldown = await get("page-count", flashback + "/t123");
  assert.equal(cooldown.status, 429);
  assert.ok(Number(cooldown.headers.get("retry-after")) > 100);
  assert.equal(requests.at(-1), flashback + "/t321p2");
});
