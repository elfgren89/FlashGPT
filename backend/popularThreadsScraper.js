const { FLASHBACK, fetchFlashbackPage, normalizeThreadUrl } = require("./scraper");

async function getPopularThreads(signal) {
  const $ = await fetchFlashbackPage(`${FLASHBACK}/populara-amnen/`, signal);
  const threads = [];

  $("a.thread-title").each((_, element) => {
    const link = $(element);
    const href = link.attr("href");
    const title = link.text().trim();
    if (!href || !title) return;

    let url;
    try {
      url = normalizeThreadUrl(new URL(href, FLASHBACK).href);
    } catch {
      return;
    }

    const stats = link.closest("tr").find("div.text-muted").first().text();
    const readCount = (pattern) => {
      const match = stats.match(pattern);
      return match ? Number(match[1].replace(/\s/g, "")) : null;
    };
    threads.push({
      title,
      url,
      category: link.siblings("a.thread-forum-title").first().text().trim(),
      views: readCount(/([\d\s]+)\s*visningar/i),
      replies: readCount(/([\d\s]+)\s*svar/i),
    });
  });
  return threads;
}

module.exports = { getPopularThreads };
