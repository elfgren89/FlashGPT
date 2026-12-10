import React, { useCallback, useEffect, useRef, useState } from "react";
import ForumThread from "./components/ForumThread";
import AnalysisPanel from "./components/AnalysisPanel";
import ScraperLogStream from "./components/ScraperLogStream";
import ScraperControl from "./components/ScraperControl";
import { PUBLIC_BASE, requestApi } from "./api";

function App() {
  const [forumUrl, setForumUrl] = useState("");
  const [scrapeInterval, setScrapeInterval] = useState("1");
  const [maxPages, setMaxPages] = useState("10");
  const [summarize, setSummarize] = useState(true);
  const [job, setJob] = useState(null);
  const [sseActive, setSseActive] = useState(false);
  const [scrapeResult, setScrapeResult] = useState(null);
  const [summary, setSummary] = useState("");
  const [answer, setAnswer] = useState(null);
  const [pendingAnalysis, setPendingAnalysis] = useState("");
  const [analysisError, setAnalysisError] = useState(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const analysisRequest = useRef(null);
  const resultHeading = useRef(null);

  useEffect(() => () => analysisRequest.current?.abort(), []);

  useEffect(() => {
    if (scrapeResult) resultHeading.current?.focus();
  }, [scrapeResult]);

  const analyze = useCallback(async (result, question = "") => {
    if (!result?.posts.length || analysisRequest.current) return;
    const mode = question.trim() ? "question" : "summary";
    const text = result.posts.map((post) =>
      `Inlägg ${post.postNumber}, sida ${post.page}\n${post.content}`).join("\n\n");
    if (text.length > 200000) {
      setAnalysisError({ mode, message: "Trådtexten är för lång. Hämta färre sidor och försök igen." });
      return;
    }
    const request = new AbortController();
    analysisRequest.current = request;
    setPendingAnalysis(mode);
    setAnalysisError(null);
    try {
      const data = await requestApi("/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, question }),
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      if (mode === "question") setAnswer({ question, text: data.result });
      else setSummary(data.result);
    } catch (error) {
      if (!request.signal.aborted) setAnalysisError({ mode, message: error.message });
    } finally {
      if (!request.signal.aborted) {
        analysisRequest.current = null;
        setPendingAnalysis("");
      }
    }
  }, []);

  const handleScrape = () => {
    if (!forumUrl.trim() || sseActive || analysisRequest.current) return;
    setScrapeResult(null);
    setSummary("");
    setAnswer(null);
    setAnalysisError(null);
    setError("");
    setStatus("");
    setJob({ forumUrl: forumUrl.trim(), interval: scrapeInterval, maxPages, summarize });
    setSseActive(true);
  };

  const finishScrape = useCallback((result, error) => {
    setScrapeResult(result);
    setError(error || "");
    setSseActive(false);
    if (result && !result.warning && job?.summarize) analyze(result);
  }, [analyze, job]);

  const registerUrl = (url) => {
    setForumUrl(url);
    setError("");
    setStatus("");
  };

  return (
    <main className="container">
      <header className="masthead">
        <h1 className="app-logo"><img src={`${PUBLIC_BASE}/FlashGPTTransparentLogo.png`} alt="FlashGPT" width="375" height="375" /></h1>
        <p>Trådanalys för flashback.org</p>
      </header>

      <ScraperControl
        forumUrl={forumUrl}
        setForumUrl={registerUrl}
        scrapeInterval={scrapeInterval}
        setScrapeInterval={setScrapeInterval}
        maxPages={maxPages}
        setMaxPages={setMaxPages}
        summarize={summarize}
        setSummarize={setSummarize}
        handleScrape={handleScrape}
        busy={sseActive || Boolean(pendingAnalysis)}
        onCancel={sseActive ? () => {
          setSseActive(false);
          setStatus("Hämtningen avbröts.");
        } : null}
      />
      {error && <p className="error-message notice" role="alert">{error}</p>}
      <p className="live-status" role="status">{status}</p>

      {job && <ScraperLogStream job={job} active={sseActive} onFinish={finishScrape} />}

      {scrapeResult && (
        <section className="thread-workspace" aria-labelledby="thread-heading">
          <header className="thread-heading">
            <h2 id="thread-heading" tabIndex={-1} ref={resultHeading}>
              {scrapeResult.threadTitle || "Hämtad tråd"}
            </h2>
            <p>
              {scrapeResult.posts.length} inlägg från {scrapeResult.pagesFetched} {scrapeResult.pagesFetched === 1 ? "sida" : "sidor"}
              {scrapeResult.pagesFetched < scrapeResult.pagesPlanned && ` av ${scrapeResult.pagesPlanned} valda`}
            </p>
          </header>
          {scrapeResult.warning && <p className="notice warning-message" role="alert">{scrapeResult.warning}</p>}
          <AnalysisPanel
            onAnalyze={(question) => analyze(scrapeResult, question)}
            posts={scrapeResult.posts}
            summary={summary}
            answer={answer}
            analysisError={analysisError}
            pendingAnalysis={pendingAnalysis}
          />
          <ForumThread posts={scrapeResult.posts} />
        </section>
      )}
    </main>
  );
}

export default App;
