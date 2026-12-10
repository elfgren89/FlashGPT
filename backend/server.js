const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const { normalizeThreadUrl, fetchThreadInfo, scrapeForumThread } = require("./scraper");
const { getPopularThreads } = require("./popularThreadsScraper");
const { countTokensAndCost } = require("./tokenCounter");
const { analyzeText } = require("./model");

const app = express();
const frontendBuild = path.join(__dirname, "../frontend/build");
const allowedOrigins = ["http://localhost:3000", "http://127.0.0.1:3000"];
if (process.env.FRONTEND_URL) allowedOrigins.push(process.env.FRONTEND_URL);

app.use("/api", cors({ origin: allowedOrigins }));
app.get("/api/health", (req, res) => res.type("text").send("OK"));
app.use("/api", rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { error: "För många förfrågningar. Försök igen senare." },
  standardHeaders: true,
  legacyHeaders: false,
}));

function withRequest(handler) {
  return async (req, res, next) => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once("close", abort);
    try {
      await handler(req, res, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) next(error);
    } finally {
      res.off("close", abort);
    }
  };
}

function scrapeOptions(query) {
  const url = normalizeThreadUrl(query.url);
  const interval = query.interval === undefined ? 1 : Number(query.interval);
  const maxPages = query.maxPages === undefined || query.maxPages === "" ? null : Number(query.maxPages);
  const isPositiveInteger = (input, value) =>
    typeof input === "string" && /^\d+$/.test(input) && Number.isSafeInteger(value) && value > 0;
  if ((query.interval !== undefined && !isPositiveInteger(query.interval, interval)) ||
      (maxPages !== null && !isPositiveInteger(query.maxPages, maxPages))) {
    throw Object.assign(new Error("Sidintervall och sidgräns måste vara positiva heltal."), { status: 400 });
  }
  return { url, interval, maxPages };
}

async function scrape(query, signal, onLog) {
  const { url, interval, maxPages } = query;
  const result = await scrapeForumThread(url, interval, 1000, maxPages, onLog, signal);
  const fullText = result.posts.map((post) => post.content).join("\n\n");
  return { ...result, fullText, tokenInfo: countTokensAndCost(fullText) };
}

app.get("/api/scrape", withRequest(async (req, res, signal) => {
  res.json(await scrape(scrapeOptions(req.query), signal));
}));

app.get("/api/scrape-stream", withRequest(async (req, res, signal) => {
  const options = scrapeOptions(req.query);
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
  });
  res.write(": ansluten\n\n");
  const send = (event, data) => {
    if (!signal.aborted) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const result = await scrape(options, signal, (line) => {
      if (!signal.aborted) res.write(line.split(/\r?\n|\r/).map((part) => `data: ${part}\n`).join("") + "\n");
    });
    send("result", result);
  } catch (error) {
    send("scrape-error", { error: error.publicMessage || "Fel vid skrapning." });
  } finally {
    if (!signal.aborted) res.end();
  }
}));

app.get("/api/page-count", withRequest(async (req, res, signal) => {
  const info = await fetchThreadInfo(req.query.url, signal);
  res.json({ ...info, estimatedPosts: info.maxPageCount * 12 });
}));

app.get("/api/popular-threads", withRequest(async (req, res, signal) => {
  res.json({ threads: await getPopularThreads(signal) });
}));

app.post("/api/analyze", express.json({ limit: "2mb" }), withRequest(async (req, res, signal) => {
  const { text, question } = req.body ?? {};
  if (typeof text !== "string" || !text.trim() ||
      (question !== undefined && (typeof question !== "string" || question.length > 2000))) {
    return res.status(400).json({ error: "Ange trådtext och en eventuell fråga på högst 2 000 tecken." });
  }
  if (text.length > 200000) {
    return res.status(413).json({ error: "Trådtexten är för lång. Hämta färre sidor och försök igen." });
  }
  const result = await analyzeText({ text, question, signal });
  res.json({ result, status: "success" });
}));

app.use("/api", (req, res) => res.status(404).json({ error: "API-rutten finns inte." }));
app.use(express.static(frontendBuild));
app.get("*", (req, res) => res.sendFile(path.join(frontendBuild, "index.html")));

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.retryAfter) res.set("Retry-After", String(error.retryAfter));
  const status = error.status || (error.name === "TimeoutError" ? 504 : 500);
  const message = error.publicMessage || {
    400: error.type === "entity.parse.failed" ? "Ogiltig JSON." : error.message,
    404: "Sidan finns inte.",
    413: "Förfrågan är för stor.",
    504: "Tjänsten svarade inte i tid. Försök igen senare.",
  }[status] || "Ett oväntat fel uppstod.";
  if (status === 500) console.error(error.name, error.code || error.cause?.code || "");
  res.status(status).json({ error: message });
});

if (require.main === module) {
  const port = Number(process.env.PORT || 5000);
  app.listen(port, process.env.FLASHGPT_HOST || "127.0.0.1", () => console.log(`FlashGPT lyssnar på port ${port}.`));
}

module.exports = app;
