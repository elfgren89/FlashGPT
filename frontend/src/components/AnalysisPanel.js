import React, { useMemo, useRef, useState } from "react";
import Post from "./Post";
import TerminalActivity from "./TerminalActivity";

const postList = /\binlägg(?:en)?(?:[ \t]+nr\.?)?[ \t]+((?:#[ \t]*)?\d+(?:[ \t]*(?:[-–—,;]|och\b|samt\b|&)[ \t]*(?:#[ \t]*)?\d+)*)/gi;
const postRange = /(?:#[ \t]*)?(\d+)(?:[ \t]*[-–—][ \t]*(?:#[ \t]*)?(\d+))?/g;

function clickedBackdrop({ target, currentTarget, clientX, clientY }) {
  if (target !== currentTarget) return false;
  const { top, right, bottom, left } = currentTarget.getBoundingClientRect();
  return clientX < left || clientX >= right || clientY < top || clientY >= bottom;
}

function linkCitations(text, postsByNumber, openCitation) {
  const parts = [];
  let end = 0;
  for (const citation of text.matchAll(postList)) {
    const numbers = citation[1];
    const start = citation.index + citation[0].length - numbers.length;
    parts.push(text.slice(end, start));
    end = start;

    for (const match of numbers.matchAll(postRange)) {
      const offset = start + match.index;
      const first = Number(match[1]);
      const last = Number(match[2] ?? match[1]);
      const posts = first === last
        ? [postsByNumber.get(first)].filter(Boolean)
        : [...postsByNumber].filter(([number, post]) => post && first <= number && number <= last)
          .sort(([a], [b]) => a - b).map(([, post]) => post);
      parts.push(text.slice(end, offset), posts.length ? (
        <button className="citation-link" type="button" key={offset}
          aria-label={first === last ? `Visa inlägg ${first}` : `Visa hämtade inlägg ${first}–${last}`}
          aria-haspopup="dialog" onClick={() => openCitation(posts)}>
          {match[0]}
        </button>
      ) : match[0]);
      end = offset + match[0].length;
    }
  }
  parts.push(text.slice(end));
  return parts;
}

function formatInline(line, postsByNumber, openCitation) {
  const link = (text) => linkCitations(text, postsByNumber, openCitation);
  return line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={index}>{link(part.slice(2, -2))}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={index}>{link(part.slice(1, -1))}</em>;
    }
    return link(part);
  });
}

function AnalysisText({ text, postsByNumber, openCitation }) {
  const format = (line) => formatInline(line, postsByNumber, openCitation);
  return (
    <div className="terminal-output">
      {text.trim().split(/\n\s*\n|\n(?=#{1,6}\s)/).map((paragraph, index) => {
        const heading = paragraph.match(/^#{1,6}\s+([^\n]+)(?:\n([\s\S]+))?$/);
        const lines = paragraph.trim().split(/\r?\n/);
        const style = { "--print-delay": `${Math.min(index, 9) * 80}ms` };
        if (lines.every((line) => /^[-*]\s/.test(line))) {
          return <ul key={index} style={style}>{lines.map((line, lineIndex) =>
            <li key={lineIndex}>{format(line.replace(/^[-*]\s+/, ""))}</li>)}</ul>;
        }
        if (heading) {
          return (
            <div key={index} style={style}>
              <h4>{format(heading[1])}</h4>
              {heading[2] && <p>{format(heading[2])}</p>}
            </div>
          );
        }
        return <p key={index} style={style}>{format(paragraph.trim())}</p>;
      })}
    </div>
  );
}

export default function AnalysisPanel({ onAnalyze, posts, summary, answer, analysisError, pendingAnalysis }) {
  const [question, setQuestion] = useState("");
  const [citedPosts, setCitedPosts] = useState([]);
  const dialog = useRef(null);
  const pointerStartedOnBackdrop = useRef(false);
  const postsByNumber = useMemo(() => {
    const byNumber = new Map();
    for (const post of posts ?? []) {
      const match = String(post.postNumber).trim().match(/^#?[ \t]*(\d+)$/);
      if (match) {
        const number = Number(match[1]);
        byNumber.set(number, byNumber.has(number) ? null : post);
      }
    }
    return byNumber;
  }, [posts]);
  const openCitation = (selectedPosts) => {
    setCitedPosts(selectedPosts);
    dialog.current.showModal();
  };
  const busy = Boolean(pendingAnalysis);

  return (
    <section className="panel analysis-panel" aria-label="Analys av tråden">
      <section className="analysis-result" aria-labelledby="summary-heading">
        <h3 id="summary-heading">Sammanfattning</h3>
        <TerminalActivity mode="analysis" message={pendingAnalysis === "summary" ? "Skapar sammanfattning…" : ""} />
        <p className="visually-hidden" role="status">{summary ? "Sammanfattningen är klar." : ""}</p>
        {summary && <AnalysisText text={summary} postsByNumber={postsByNumber} openCitation={openCitation} />}
        {analysisError?.mode === "summary" && <p className="error-message" role="alert">{analysisError.message}</p>}
        {!summary && pendingAnalysis !== "summary" && (
          <button type="button" className="primary-button" disabled={busy} onClick={() => onAnalyze()}>
            {analysisError?.mode === "summary" ? "Försök sammanfatta igen" : "Sammanfatta tråden"}
          </button>
        )}
      </section>

      <details className="disclosure question-panel">
        <summary>Ställ en fråga om tråden</summary>
        <form onSubmit={(event) => {
          event.preventDefault();
          if (question.trim()) onAnalyze(question.trim());
        }}>
          <label htmlFor="analysis-question">Din fråga</label>
          <textarea id="analysis-question" rows={3} maxLength={2000}
            placeholder="Vad är deltagarna oense om?" value={question}
            disabled={busy} onChange={(event) => setQuestion(event.target.value)} />
          <button className="secondary-button" disabled={busy || !question.trim()}>Ställ frågan</button>
        </form>
        <TerminalActivity mode="analysis" message={pendingAnalysis === "question" ? "Tar fram svar…" : ""} />
        {analysisError?.mode === "question" && <p className="error-message" role="alert">{analysisError.message}</p>}
        {answer && (
          <section className="analysis-result" aria-labelledby="answer-heading">
            <h4 id="answer-heading">{answer.question}</h4>
            <AnalysisText key={answer.text} text={answer.text} postsByNumber={postsByNumber} openCitation={openCitation} />
          </section>
        )}
      </details>

      <dialog className="panel citation-dialog" ref={dialog} aria-labelledby="citation-heading"
        onPointerDown={(event) => {
          pointerStartedOnBackdrop.current = clickedBackdrop(event);
        }}
        onClick={(event) => {
          if (pointerStartedOnBackdrop.current && clickedBackdrop(event)) event.currentTarget.close();
          pointerStartedOnBackdrop.current = false;
        }}
        onClose={() => setCitedPosts([])}>
        <header>
          <h3 id="citation-heading">{citedPosts.length > 1 ? "Hämtade inlägg" : "Hämtat inlägg"}</h3>
          <form method="dialog"><button className="secondary-button">Stäng</button></form>
        </header>
        <div className="citation-posts">
          {citedPosts.map((post) => <Post key={post.postNumber} post={post} showFull />)}
        </div>
      </dialog>
    </section>
  );
}
