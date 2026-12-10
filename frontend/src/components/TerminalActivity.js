import React from "react";

const cells = Array.from({ length: 10 }, (_, index) => index);

export default function TerminalActivity({ message, mode = "network" }) {
  return (
    <div className={message ? `terminal-activity terminal-activity--${mode}` : undefined} role="status">
      {message && (
        <>
          <span className="activity-display" aria-hidden="true">
            {cells.map((index) => <span key={index} style={{ "--cell": index }} />)}
          </span>
          <span className="activity-message">{message}</span>
        </>
      )}
    </div>
  );
}
