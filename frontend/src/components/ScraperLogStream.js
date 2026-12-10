import React, { useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "../api";
import TerminalActivity from "./TerminalActivity";

export default function ScraperLogStream({ job, active, onFinish }) {
  const [lines, setLines] = useState([]);
  const logContainerRef = useRef(null);

  useEffect(() => {
    if (!active) return;

    setLines([]);
    const params = new URLSearchParams({ url: job.forumUrl, interval: job.interval, maxPages: job.maxPages });
    const connection = new EventSource(`${API_BASE_URL}/scrape-stream?${params}`);
    let closed = false;
    const finish = (result, error) => {
      if (closed) return;
      closed = true;
      connection.close();
      if (error) setLines((previous) => [...previous, error]);
      onFinish(result, error);
    };

    connection.onmessage = (event) => {
      setLines((previous) => [...previous, event.data]);
    };
    connection.addEventListener("result", (event) => {
      let result;
      try {
        result = JSON.parse(event.data);
      } catch {
        finish(null, "Servern skickade ett oläsligt resultat.");
        return;
      }
      finish(result);
    });
    connection.addEventListener("scrape-error", (event) => {
      let message = "Kunde inte hämta tråden.";
      try {
        message = JSON.parse(event.data).error || message;
      } catch {
        // Use the default message for an invalid response.
      }
      finish(null, message);
    });
    connection.onerror = () => finish(null, "Anslutningen till hämtningen bröts. Försök igen.");
    return () => {
      closed = true;
      connection.close();
    };
  }, [job, active, onFinish]);

  useEffect(() => {
    const container = logContainerRef.current;
    container.scrollTop = container.scrollHeight;
  }, [lines]);

  return (
    <>
      <TerminalActivity message={active ? lines.at(-1) || "Kontaktar Flashback…" : ""} />
      <details className="disclosure scraper-log">
        <summary>Hämtningslogg</summary>
        <div className="scraper-log-content" ref={logContainerRef} tabIndex={0} aria-label="Hämtningslogg">
          {lines.map((line, index) => <div key={index}>{line}</div>)}
        </div>
      </details>
    </>
  );
}
