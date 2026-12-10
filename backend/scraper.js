const axios = require("axios");
const cheerio = require("cheerio");
const { setTimeout: sleep } = require("node:timers/promises");

const FLASHBACK = "https://www.flashback.org";
const threadPath = /^(\/t[1-9]\d*)(?:p(\d+))?\/?$/;
const client = axios.create({
  headers: { "User-Agent": "FlashGPT/1.0", Accept: "text/html" },
  responseType: "arraybuffer",
  timeout: 10000,
  maxContentLength: 4 * 1024 * 1024,
  maxRedirects: 0,
});

let pending = Promise.resolve();
let nextRequestAt = 0;
let pauseUntil = 0;
let pauseReason = "";
let lastPreview;

function flashbackError(status, message, retryAfter) {
  return Object.assign(new Error(message), { status, retryAfter, publicMessage: message });
}

function normalizeThreadUrl(input) {
  const invalid = () => flashbackError(400, "Ange en giltig Flashback-trådlänk, till exempel https://www.flashback.org/t1234567.");
  if (typeof input !== "string") throw invalid();

  let url;
  try {
    url = new URL(input);
  } catch {
    throw invalid();
  }

  const match = url.pathname.match(threadPath);
  if (!match || !["http:", "https:"].includes(url.protocol) ||
      !["flashback.org", "www.flashback.org"].includes(url.hostname) ||
      url.username || url.password || url.port) {
    throw invalid();
  }
  return FLASHBACK + match[1];
}

function fetchFlashbackPage(url, signal, spacing = 1000) {
  const request = pending.then(async () => {
    signal?.throwIfAborted();
    if (pauseUntil > Date.now()) {
      const seconds = Math.ceil((pauseUntil - Date.now()) / 1000);
      throw flashbackError(429, `${pauseReason} Försök igen om tidigast ${seconds} sekunder.`, seconds);
    }

    const wait = nextRequestAt - Date.now();
    if (wait > 0) await sleep(wait, undefined, { signal });
    nextRequestAt = Date.now() + spacing;

    try {
      const timeout = AbortSignal.timeout(10000);
      const response = await client.get(url, {
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      const charset = response.headers["content-type"]?.match(/charset="?([^\s;"]+)/i)?.[1];
      return cheerio.loadBuffer(Buffer.from(response.data), {
        encoding: { transportLayerEncodingLabel: charset },
      });
    } catch (error) {
      signal?.throwIfAborted();
      const status = error.response?.status;
      if ([403, 429, 503].includes(status)) {
        const retryAfter = error.response.headers["retry-after"]?.trim();
        const delay = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
        const seconds = Math.ceil((Number.isFinite(delay) ? Math.max(delay, 1000) : 60000) / 1000);
        pauseUntil = Date.now() + seconds * 1000;
        pauseReason = {
          403: "Flashback nekade åtkomst.",
          429: "Flashback begränsar antalet förfrågningar.",
          503: "Flashback är tillfälligt otillgängligt.",
        }[status];
        throw flashbackError(429, `${pauseReason} Försök igen om tidigast ${seconds} sekunder.`, seconds);
      }
      if (status === 404) throw flashbackError(404, "Sidan finns inte på Flashback.");
      throw flashbackError(502, "Kunde inte hämta sidan från Flashback.");
    }
  });

  // Keep the queue moving when a request fails or is cancelled.
  pending = request.catch(() => {});
  return request;
}

function readThreadInfo($, url) {
  let maxPageCount = 1;
  $(".pagination a[href], a[rel='last'][href]").each((_, link) => {
    const href = $(link).attr("href");
    if (!URL.canParse(href, url)) return;
    const match = new URL(href, url).pathname.match(threadPath);
    if (match && FLASHBACK + match[1] === url) {
      const page = Number(match[2]);
      if (Number.isSafeInteger(page)) maxPageCount = Math.max(maxPageCount, page);
    }
  });
  const pageCountText = $("span.select2-selection__placeholder").first().text();
  const match = pageCountText.match(/av\s+(\d+(?:[ \u00a0]\d{3})*)/i);
  if (match) {
    const page = Number(match[1].replace(/\s/g, ""));
    if (Number.isSafeInteger(page)) maxPageCount = Math.max(maxPageCount, page);
  }

  const threadTitle = $(".page-title h1 a, h1.entry-title").first().text().trim() ||
    $("meta[property='og:title']").attr("content")?.trim() || null;
  return { maxPageCount, threadTitle };
}

function compactPostText(text) {
  return text.replace(/\r\n?/g, "\n").replace(/\n(?:[^\S\n]*\n)+/g, "\n\n").trim();
}

function readPostParts($, message) {
  const parts = [];
  let buffer = "";
  const flushText = () => {
    const text = compactPostText(buffer);
    if (text) parts.push({ type: "text", text });
    buffer = "";
  };
  const visit = (node) => {
    if (node.type === "text") {
      buffer += node.data;
      return;
    }
    if (node.type !== "tag") return;

    const element = $(node);
    if (element.is(".post-bbcode-quote-wrapper")) {
      const quote = element.children(".post-bbcode-quote").first();
      if (quote.length) {
        flushText();
        const attribution = quote.children().first().not(".post-clamped-text").text().trim();
        const author = attribution.match(/^Ursprungligen postat av\s+(.+)/s)?.[1]?.trim();
        let body = quote.children(".post-clamped-text").first();
        if (!body.length) {
          body = quote.clone();
          if (author) body.children().first().remove();
        }
        const text = compactPostText(body.text());
        if (text) parts.push({ type: "quote", text, ...(author && { author }) });
        return;
      }
    }

    const block = ["div", "p", "li", "pre"].includes(node.name);
    if (block) buffer += "\n";
    node.children.forEach(visit);
    if (block) buffer += "\n";
  };
  message.contents().toArray().forEach(visit);
  flushText();
  return parts;
}

function readPosts($, page) {
  const posts = [];
  $("div.post").each((_, element) => {
    const message = $(element).find(".post_message").first();
    message.find("br").replaceWith("\n");
    const parts = readPostParts($, message);
    if (parts.length) {
      const postNumber = $(element).find("a[id^='postcount']").first().text().trim() || "Okänt";
      const quoted = parts.some((part) => part.type === "quote");
      const content = parts.map((part) => part.type === "quote"
        ? `Citat${part.author ? ` från ${part.author}` : ""}:\n${part.text}`
        : part.text).join("\n\n");
      posts.push({ postNumber, content, page, ...(quoted && { parts }) });
    }
  });
  if (!posts.length) throw flashbackError(502, "Flashback-sidan innehöll inga läsbara inlägg.");
  return posts;
}

async function fetchThreadInfo(input, signal) {
  const url = normalizeThreadUrl(input);
  const $ = await fetchFlashbackPage(url, signal);
  const posts = readPosts($, 1);
  const info = readThreadInfo($, url);
  lastPreview = { url, posts, info, expires: Date.now() + 30000 };
  return info;
}

async function scrapeForumThread(input, interval = 1, delay = 1000, maxPages = null, onLog, signal) {
  const url = normalizeThreadUrl(input);
  if (!Number.isSafeInteger(interval) || interval < 1 ||
      (maxPages !== null && (!Number.isSafeInteger(maxPages) || maxPages < 1))) {
    throw flashbackError(400, "Sidintervall och sidgräns måste vara positiva heltal.");
  }

  signal?.throwIfAborted();
  const preview = lastPreview?.url === url && lastPreview.expires > Date.now() ? lastPreview : null;
  if (preview) lastPreview = undefined;

  const firstPage = preview ? null : await fetchFlashbackPage(url, signal, delay);
  const posts = preview?.posts ?? readPosts(firstPage, 1);
  const { maxPageCount, threadTitle } = preview?.info ?? readThreadInfo(firstPage, url);
  const pagesPlanned = Math.min(Math.floor((maxPageCount - 1) / interval) + 1, maxPages ?? Infinity);
  const logMessages = [];
  const log = (message) => {
    logMessages.push(message);
    onLog?.(message);
  };

  log(`Hämtar ${pagesPlanned} av ${maxPageCount} sidor.`);
  if (threadTitle) log(`Trådtitel: ${threadTitle}`);
  log(`Hittade ${posts.length} inlägg på sida 1.`);

  let pagesFetched = 1;
  let warning = null;
  for (let index = 1; index < pagesPlanned; index++) {
    signal?.throwIfAborted();
    const page = 1 + index * interval;
    log(`Hämtar sida ${page}.`);
    try {
      const $ = await fetchFlashbackPage(`${url}p${page}`, signal, delay);
      const pagePosts = readPosts($, page);
      posts.push(...pagePosts);
      pagesFetched++;
      log(`Hittade ${pagePosts.length} inlägg på sida ${page}.`);
    } catch (error) {
      signal?.throwIfAborted();
      warning = `Hämtningen avbröts på sida ${page}. ${error.publicMessage || "Ett fel uppstod."}`;
      log(warning);
      break;
    }
  }
  return { posts, logMessages, pagesFetched, pagesPlanned, threadTitle, warning };
}

module.exports = { FLASHBACK, normalizeThreadUrl, fetchFlashbackPage, scrapeForumThread, fetchThreadInfo };
