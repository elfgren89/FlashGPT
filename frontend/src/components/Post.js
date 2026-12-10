import React, { useState } from "react";

export default function Post({ post, showFull = false }) {
  const [expanded, setExpanded] = useState(false);
  const previewLength = 200;
  const parts = post.parts ?? [{
    type: "text",
    text: post.content.replace(/\r\n?/g, "\n").replace(/\n(?:[^\S\n]*\n)+/g, "\n\n").trim(),
  }];
  const long = parts.some(({ text }) => text.length > previewLength);

  return (
    <article className="forum-post">
      <h4>Inlägg {post.postNumber} <span>Sida {post.page}</span></h4>
      {parts.map(({ type, author, text }, index) => {
        const visibleText = text.length > previewLength && !expanded && !showFull
          ? text.slice(0, previewLength).trimEnd() + "…"
          : text;
        if (type === "quote") {
          return (
            <blockquote className="post-quote" key={index}>
              <div className="post-part-label">{author ? <>Citat från <strong>{author}</strong></> : "Citat"}</div>
              <p>{visibleText}</p>
            </blockquote>
          );
        }
        return (
          <div className="post-own-text" key={index}>
            {parts[index - 1]?.type === "quote" && <div className="post-part-label">Svar</div>}
            <p>{visibleText}</p>
          </div>
        );
      })}
      {long && !showFull && (
        <button className="text-button" type="button" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>
          {expanded ? "Visa mindre" : "Visa hela inlägget"}
        </button>
      )}
    </article>
  );
}
