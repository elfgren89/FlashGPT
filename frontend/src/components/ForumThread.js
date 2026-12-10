import React, { useState } from "react";
import Post from "./Post";

const pageSize = 60;

export default function ForumThread({ posts }) {
  const [opened, setOpened] = useState(false);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  return (
    <details className="panel thread-posts disclosure" onToggle={(event) => {
      if (event.currentTarget.open) setOpened(true);
    }}>
      <summary><span className="section-title">Hämtade inlägg</span> <span>{posts.length} inlägg</span></summary>
      {opened && posts.slice(0, visibleCount).map((post, index) => (
        <Post key={`${post.page}-${post.postNumber}-${index}`} post={post} />
      ))}
      {opened && visibleCount < posts.length && (
        <button className="secondary-button" onClick={() => setVisibleCount((count) => count + pageSize)}>
          Visa fler inlägg ({visibleCount} av {posts.length} visas)
        </button>
      )}
    </details>
  );
}
