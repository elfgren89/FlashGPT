import React, { act } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import AnalysisPanel from "./components/AnalysisPanel";
import Post from "./components/Post";
import ScraperLogStream from "./components/ScraperLogStream";

let container;
let root;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test("renders formatted analysis without interpreting untrusted HTML", () => {
  act(() => root.render(<AnalysisPanel summary={"**Rubrik**\n\n<b>Forumtext</b>"} />));
  expect(container.querySelector(".analysis-result strong").textContent).toBe("Rubrik");
  expect(container.querySelector(".analysis-result").textContent).toContain("<b>Forumtext</b>");
  expect(container.querySelector(".analysis-result b")).toBeNull();
});

test("keeps a reply visible when a quoted post is long", () => {
  const quote = "Citerad text. ".repeat(24) + "Citatets slut.";
  const post = { postNumber: "#6", page: 1, parts: [
    { type: "quote", author: "Testare", text: quote },
    { type: "text", text: "Själva svaret." },
  ] };
  act(() => root.render(<Post post={post} />));
  expect(container.querySelector("blockquote .post-part-label").textContent).toBe("Citat från Testare");
  expect(container.querySelector("blockquote p").textContent).not.toContain("Citatets slut.");
  expect(container.querySelector(".post-own-text .post-part-label").textContent).toBe("Svar");
  expect(container.querySelector(".post-own-text p").textContent).toBe("Själva svaret.");
  act(() => container.querySelector("button").click());
  expect(container.querySelector("blockquote p").textContent).toBe(quote);
});

test("opens fetched posts from citations and leaves page numbers and missing posts as text", () => {
  const firstPost = "Första inlägget. " + "En lång kommentar. ".repeat(20) + "Textens slut.";
  act(() => root.render(<AnalysisPanel
    summary="Andra håller med (inlägg 11, 18, 99, s. 1–2)."
    answer={{ question: "Vilka?", text: "Se inlägg #11–18." }}
    posts={[
      { postNumber: "#11", page: 1, content: firstPost },
      { postNumber: "18", page: 2, content: "Det andra inlägget." },
    ]}
  />));
  const dialog = container.querySelector("dialog");
  dialog.showModal = jest.fn();
  const links = [...container.querySelectorAll(".citation-link")];
  expect(links.map((button) => button.textContent.trim())).toEqual(["11", "18", "#11–18"]);
  expect(container.querySelector(".terminal-output").textContent).toBe("Andra håller med (inlägg 11, 18, 99, s. 1–2).");
  act(() => links[0].click());
  expect(dialog.showModal).toHaveBeenCalledTimes(1);
  expect(dialog.querySelector("article p").textContent).toBe(firstPost);
  expect(dialog.querySelector("article button")).toBeNull();
  act(() => links[2].click());
  expect([...dialog.querySelectorAll("article p")].map((p) => p.textContent)).toEqual([firstPost, "Det andra inlägget."]);
});

test.each([
  { auto: true, warning: null, requestCount: 1 },
  { auto: false, warning: null, requestCount: 0 },
  { auto: true, warning: "Hämtningen avbröts på sida 2.", requestCount: 0 },
])("fetches with one submit and decides whether to summarize ($auto, $warning)", async ({ auto, warning, requestCount }) => {
  const originalEventSource = globalThis.EventSource;
  const originalFetch = globalThis.fetch;
  const listeners = {};
  const connection = { addEventListener: (name, handler) => { listeners[name] = handler; }, close: jest.fn() };
  globalThis.EventSource = jest.fn(() => connection);
  globalThis.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ result: "En fin sammanfattning." }) }));

  try {
    act(() => root.render(<App />));
    if (!auto) act(() => container.querySelector("input[type=checkbox]").click());
    const url = container.querySelector("#thread-url");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(url, "https://www.flashback.org/t123");
      url.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector(".command-row button").disabled).toBe(false);
    act(() => container.querySelector(".command-panel form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(globalThis.EventSource).toHaveBeenCalledTimes(1);
    expect(globalThis.fetch).not.toHaveBeenCalled();

    await act(async () => listeners.result({ data: JSON.stringify({
      threadTitle: "Testtråd",
      pagesFetched: 1,
      pagesPlanned: warning ? 2 : 1,
      posts: [{ postNumber: "#1", page: 1, content: "Testinlägg" }],
      warning,
    }) }));

    expect(container.querySelector("#thread-heading").textContent).toBe("Testtråd");
    expect(globalThis.fetch).toHaveBeenCalledTimes(requestCount);
    if (requestCount) {
      const [path, options] = globalThis.fetch.mock.calls[0];
      expect(path).toMatch(/\/analyze$/);
      expect(JSON.parse(options.body)).toEqual({ text: "Inlägg #1, sida 1\nTestinlägg", question: "" });
      expect(container.querySelector(".terminal-output").textContent).toBe("En fin sammanfattning.");
    } else {
      expect(container.querySelector(".analysis-panel button.primary-button").textContent).toBe("Sammanfatta tråden");
    }
  } finally {
    globalThis.EventSource = originalEventSource;
    globalThis.fetch = originalFetch;
  }
});

test("closes failed or cancelled streams and notifies the app of failures", () => {
  const original = globalThis.EventSource;
  const connection = { addEventListener: jest.fn(), close: jest.fn() };
  globalThis.EventSource = jest.fn(() => connection);
  const onFinish = jest.fn();
  const job = { forumUrl: "https://www.flashback.org/t123", interval: "2", maxPages: "10" };
  try {
    act(() => root.render(<ScraperLogStream job={job} active onFinish={onFinish} />));
    expect(globalThis.EventSource.mock.calls[0][0]).toContain("interval=2");
    act(() => connection.onerror());
    expect(connection.close).toHaveBeenCalled();
    expect(onFinish).toHaveBeenCalledWith(null, expect.stringContaining("Anslutningen"));

    act(() => root.render(<ScraperLogStream job={job} active={false} onFinish={onFinish} />));
    expect(globalThis.EventSource).toHaveBeenCalledTimes(1);
  } finally {
    globalThis.EventSource = original;
  }
});
