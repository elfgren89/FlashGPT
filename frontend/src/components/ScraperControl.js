import React from "react";
import ForumUrlInput from "./ForumUrlInput";

export default function ScraperControl({
  forumUrl, setForumUrl, scrapeInterval, setScrapeInterval, maxPages, setMaxPages,
  summarize, setSummarize, handleScrape, busy, onCancel,
}) {
  return (
    <section className="panel command-panel" aria-labelledby="command-heading">
      <h2 id="command-heading">Hämta en Flashback-tråd</h2>
      <form onSubmit={(event) => {
        event.preventDefault();
        handleScrape();
      }}>
        <ForumUrlInput value={forumUrl} onChange={setForumUrl} disabled={busy}>
          {onCancel ? (
            <button type="button" className="secondary-button cancel-button" onClick={onCancel}>Avbryt hämtningen</button>
          ) : (
            <button className="primary-button" disabled={busy || !forumUrl.trim()}>
              {summarize ? "Hämta och sammanfatta" : "Hämta inlägg"}
            </button>
          )}
        </ForumUrlInput>
        <details className="scrape-settings disclosure">
          <summary>Hämtningsinställningar <span>{maxPages ? `max ${maxPages} sidor` : "alla sidor"}</span></summary>
          <div className="scrape-options">
            <label>
              Max antal sidor
              <select value={maxPages} disabled={busy} onChange={(event) => setMaxPages(event.target.value)}>
                {[1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].map((limit) =>
                  <option key={limit} value={limit}>{limit}</option>)}
                <option value="">Alla</option>
              </select>
            </label>
            <label>
              Sidintervall
              <select value={scrapeInterval} disabled={busy} onChange={(event) => setScrapeInterval(event.target.value)}>
                <option value="1">Varje sida</option>
                <option value="2">Varannan sida</option>
                {[5, 10, 50, 100, 200, 500, 1000].map((interval) =>
                  <option key={interval} value={interval}>Var {interval}:e sida</option>)}
              </select>
            </label>
          </div>
          <label className="check-option">
            <input type="checkbox" checked={summarize} disabled={busy}
              onChange={(event) => setSummarize(event.target.checked)} />
            Sammanfatta automatiskt
          </label>
        </details>
      </form>
    </section>
  );
}
