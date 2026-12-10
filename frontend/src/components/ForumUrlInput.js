import React, { useEffect, useRef, useState } from "react";
import { requestApi } from "../api";
import TerminalActivity from "./TerminalActivity";

export default function ForumUrlInput({ value, onChange, disabled, children }) {
  const [threads, setThreads] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const chooserToggle = useRef(null);

  useEffect(() => {
    if (!open || threads) return;
    const request = new AbortController();
    setError("");
    requestApi("/popular-threads", { signal: request.signal })
      .then(({ threads }) => {
        if (!request.signal.aborted) setThreads(threads);
      })
      .catch((error) => {
        if (!request.signal.aborted) setError(error.message);
      });
    return () => request.abort();
  }, [open, threads, attempt]);

  return (
    <div className="thread-picker">
      <label htmlFor="thread-url">Trådlänk</label>
      <div className="command-row">
        <div className="terminal-input">
          <span aria-hidden="true">&gt;</span>
          <input id="thread-url" type="url" inputMode="url" value={value}
            placeholder="https://www.flashback.org/t1234567" disabled={disabled}
            autoCapitalize="none" spellCheck={false}
            onChange={(event) => onChange(event.target.value)} />
        </div>
        {children}
      </div>
      <button className="text-button" type="button" ref={chooserToggle} aria-expanded={open}
        aria-controls="popular-threads" disabled={disabled} onClick={() => setOpen(!open)}>
        {open ? "Dölj populära trådar" : "Välj en populär tråd"}
      </button>
      <div id="popular-threads" hidden={!open}>
        {open && (error ? (
          <p><span className="error-message" role="alert">{error}</span>{" "}
            <button className="text-button" type="button" disabled={disabled}
              onClick={() => setAttempt((previous) => previous + 1)}>Försök igen</button>
          </p>
        ) : !threads ? <TerminalActivity message="Hämtar populära trådar…" /> : !threads.length ? (
          <p>Det finns inga populära trådar att visa.</p>
        ) : (
          <ul className="popular-thread-list" aria-label="Populära trådar">
            {threads.map(({ url, title, category, replies, views }) => {
              const details = [category, replies != null && `${replies} svar`, views != null && `${views} visningar`]
                .filter(Boolean).join(" · ");
              return (
                <li key={url}>
                  <button type="button" disabled={disabled} onClick={() => {
                    onChange(url);
                    setOpen(false);
                    chooserToggle.current.focus();
                  }}>
                    <span>{title}</span>
                    {details && <small>{details}</small>}
                  </button>
                </li>
              );
            })}
          </ul>
        ))}
      </div>
    </div>
  );
}
