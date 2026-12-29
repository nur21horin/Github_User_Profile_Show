"use client";

import { clearWrappedCache, getWrappedCacheAvailability, loadWrappedData, readWrappedRateLimit, type RateLimitState, type WrappedLoadResult } from "@/lib/github-wrapped";
import { renderWrappedFrame, WRAPPED_DURATION, WRAPPED_SCENES, WRAPPED_SIZES } from "@/lib/wrapped-renderer";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const FPS = 15;

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function freezeSnapshot<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freezeSnapshot);
    Object.freeze(value);
  }
  return value;
}

async function loadAvatar(url: string): Promise<HTMLImageElement | null> {
  try {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = url;
    await image.decode();
    return image;
  } catch { return null; }
}

export function GitHubWrapped({ initialUsername = "" }: { initialUsername?: string }) {
  const currentYear = new Date().getFullYear();
  const defaultYear = Math.max(2008, currentYear - 1);
  const [username, setUsername] = useState(initialUsername);
  const [year, setYear] = useState(defaultYear);
  const [loadResult, setLoadResult] = useState<WrappedLoadResult | null>(null);
  const data = loadResult?.data ?? null;
  const [avatar, setAvatar] = useState<HTMLImageElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [loadingMessage, setLoadingMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sizeIndex, setSizeIndex] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderMessage, setRenderMessage] = useState("");
  const [rateLimit, setRateLimit] = useState<RateLimitState | null>(null);
  const [cacheAvailability, setCacheAvailability] = useState<"indexeddb" | "sessionStorage" | "unavailable" | null>(null);
  const [clockNow, setClockNow] = useState(0);
  const [cacheCleared, setCacheCleared] = useState(false);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number | null>(null);
  const loadingLockRef = useRef(false);
  const size = WRAPPED_SIZES[sizeIndex];
  const activeScene = Math.min(WRAPPED_SCENES.length - 1, Math.floor(elapsed / 3.25));

  useEffect(() => {
    let mounted = true;
    void Promise.all([readWrappedRateLimit(), getWrappedCacheAvailability()]).then(([storedRate, availability]) => {
      if (!mounted) return;
      setRateLimit(storedRate);
      setCacheAvailability(availability);
      setClockNow(Date.now());
    });
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !data) return;
    const previewScale = Math.min(1, 960 / Math.max(size.width, size.height));
    canvas.width = Math.round(size.width * previewScale);
    canvas.height = Math.round(size.height * previewScale);
    if (!playing) {
      renderWrappedFrame(canvas, data, avatar, elapsed);
      return;
    }
    const start = performance.now() - elapsed * 1000;
    let lastStateUpdate = 0;
    const tick = (now: number) => {
      const time = Math.min(WRAPPED_DURATION, Math.max(0, (now - start) / 1000));
      renderWrappedFrame(canvas, data, avatar, time);
      if (now - lastStateUpdate > 80) { setElapsed(time); lastStateUpdate = now; }
      if (time >= WRAPPED_DURATION) { setElapsed(0); setPlaying(false); return; }
      animationRef.current = requestAnimationFrame(tick);
    };
    animationRef.current = requestAnimationFrame(tick);
    return () => { if (animationRef.current !== null) cancelAnimationFrame(animationRef.current); };
  }, [data, avatar, elapsed, playing, size, sizeIndex]);

  const fetchYear = useCallback(async (refresh = false) => {
    if (loadingLockRef.current) return;
    if (!username.trim()) { setError("Enter a GitHub username first."); return; }
    loadingLockRef.current = true;
    if (!refresh) setLoadResult(null);
    setError(null); setElapsed(0); setPlaying(false); setLoading(true); setLoadingProgress(0); setCacheCleared(false);
    try {
      const result = await loadWrappedData(username, year, { refresh, onProgress: (value, message) => { setLoadingProgress(value); setLoadingMessage(message); } });
      setLoadResult(result);
      setUsername(result.data.username);
      setRateLimit(result.rateLimit);
      setCacheAvailability(result.cacheAvailable);
      if (!avatar || avatar.src !== result.data.avatarUrl) setAvatar(await loadAvatar(result.data.avatarUrl));
    } catch (requestError) {
      if (requestError instanceof Error && "rateLimit" in requestError) setRateLimit((requestError as Error & { rateLimit: RateLimitState }).rateLimit);
      setError(requestError instanceof Error ? requestError.message : "Could not load GitHub Wrapped data.");
    } finally { loadingLockRef.current = false; setLoading(false); }
  }, [avatar, username, year]);

  const clearCache = useCallback(async () => {
    if (!window.confirm("Clear cached Wrapped data? Rate-limit status is kept so Refresh respects GitHub's current limit. The loaded story can still be exported until you leave this page.")) return;
    await clearWrappedCache();
    setLoadResult(null);
    setCacheCleared(true);
    setCacheAvailability(await getWrappedCacheAvailability());
  }, []);

  const exportVideo = useCallback(async () => {
    if (!data || !previewRef.current) return;
    const snapshot = freezeSnapshot(structuredClone(data));
    setRendering(true); setRenderProgress(0); setRenderMessage("Preparing browser video encoder…"); setPlaying(false);
    const canvas = document.createElement("canvas");
    canvas.width = size.width; canvas.height = size.height;
    try {
      const mediabunny = await import("mediabunny");
      const format = new mediabunny.Mp4OutputFormat();
      const codec = await mediabunny.getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), { width: size.width, height: size.height, frameRate: FPS });
      if (!codec) throw new Error("The browser cannot encode an MP4 video at this size.");
      const target = new mediabunny.BufferTarget();
      const output = new mediabunny.Output({ format, target });
      const source = new mediabunny.CanvasSource(canvas, { codec, quality: new mediabunny.Quality("medium") });
      output.addVideoTrack(source, { frameRate: FPS });
      output.setMetadataTags({ title: `GitHub Wrapped ${snapshot.year} — ${snapshot.username}`, artist: snapshot.username, date: new Date(`${snapshot.year}-12-31T00:00:00Z`) });
      await output.start();
      const frameCount = Math.ceil(WRAPPED_DURATION * FPS);
      for (let frame = 0; frame < frameCount; frame += 1) {
        const time = frame / FPS;
        renderWrappedFrame(canvas, snapshot, avatar, time);
        await source.add(time, 1 / FPS);
        const progress = (frame + 1) / frameCount;
        setRenderProgress(progress);
        setRenderMessage(`Encoding MP4 · ${Math.round(progress * 100)}%`);
        if (frame % 8 === 0) await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      }
      await output.finalize();
      if (!target.buffer) throw new Error("The MP4 encoder returned an empty video.");
      saveBlob(new Blob([target.buffer], { type: "video/mp4" }), `github-wrapped-${snapshot.username}-${snapshot.year}.mp4`);
      setRenderMessage("MP4 downloaded.");
      setRenderProgress(1);
      return;
    } catch (mp4Error) {
      setRenderMessage("MP4 encoding is unavailable here. Checking the browser recorder…");
      const recorderTypes = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
      const mimeType = recorderTypes.find((type) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type));
      if (!mimeType || !canvas.captureStream || typeof MediaRecorder === "undefined") {
        setError(mp4Error instanceof Error ? `${mp4Error.message} This browser also has no supported MediaRecorder fallback.` : "This browser cannot export a video.");
        setRendering(false);
        return;
      }
      try {
        const stream = canvas.captureStream(FPS);
        const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5_000_000 });
        const chunks: BlobPart[] = [];
        const finished = new Promise<Blob>((resolve, reject) => {
          recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
          recorder.onerror = () => reject(new Error("Browser video recording failed."));
          recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));
        });
        recorder.start();
        const start = performance.now();
        await new Promise<void>((resolve) => {
          const tick = (now: number) => {
            const time = Math.min(WRAPPED_DURATION, Math.max(0, (now - start) / 1000));
            renderWrappedFrame(canvas, snapshot, avatar, time);
            const progress = time / WRAPPED_DURATION;
            setRenderProgress(progress);
            setRenderMessage(`${mimeType.includes("mp4") ? "Recording MP4" : "Recording WebM fallback"} · ${Math.round(progress * 100)}%`);
            if (time >= WRAPPED_DURATION) { recorder.stop(); resolve(); }
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        const blob = await finished;
        stream.getTracks().forEach((track) => track.stop());
        const isMp4 = blob.type.includes("mp4");
        saveBlob(blob, `github-wrapped-${snapshot.username}-${snapshot.year}.${isMp4 ? "mp4" : "webm"}`);
        setRenderProgress(1);
        setRenderMessage(isMp4 ? "MP4 downloaded with the browser recorder." : "This browser does not record MP4; a WebM fallback was downloaded.");
      } catch (fallbackError) {
        setError(fallbackError instanceof Error ? fallbackError.message : "Video export failed.");
      }
    } finally { setRendering(false); }
  }, [avatar, data, size]);

  const coverageLabel = useMemo(() => data ? `Activity observed in ${data.repositoriesScanned} of up to 20 most recently pushed, owned, non-fork public repositories. Commit counts and streaks are based on each repository's default branch and may be lower bounds.` : "", [data]);
  const resetAt = rateLimit?.retryAfterAt ?? rateLimit?.resetAt ?? null;
  const secondsToReset = resetAt == null ? null : Math.max(0, Math.ceil((resetAt - clockNow) / 1000));
  const countdownText = secondsToReset == null ? null : secondsToReset === 0 ? "Reset time has passed; refresh is manual." : `${Math.floor(secondsToReset / 60)}m ${String(secondsToReset % 60).padStart(2, "0")}s`;
  const rateIsLimited = rateLimit?.status === "primary-exhausted" || rateLimit?.status === "secondary-limited" || rateLimit?.status === "http-403" || rateLimit?.status === "http-429" || rateLimit?.remaining === 0;

  return (
    <main className="min-h-screen bg-[#08131d] text-slate-100">
      <header className="border-b border-white/10 bg-[#08131d]/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link href="/" className="text-sm font-semibold text-white hover:text-emerald-300">GitHub Usersearch</Link>
          <span className="text-xs text-slate-400">All data and video rendering stay in this browser</span>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="max-w-3xl"><p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">GitHub Wrapped</p><h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-5xl">Your year in code.</h1><p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-400">Turn observed public GitHub activity into an animated story. Select a year, preview eight scenes, choose a video format, then export locally.</p></div>

        <section className="mt-7 rounded-2xl border border-white/10 bg-white/[0.035] p-4 sm:p-5">
          <form onSubmit={(event) => { event.preventDefault(); void fetchYear(false); }} className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
            <label className="text-xs font-medium text-slate-300">GitHub username<input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="octocat" autoComplete="off" className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#0b1b27] px-3.5 py-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-emerald-400/60 focus:ring-2 focus:ring-emerald-400/20" /></label>
            <label className="text-xs font-medium text-slate-300">Year<select value={year} onChange={(event) => setYear(Number(event.target.value))} className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#0b1b27] px-3.5 py-3 text-sm text-white outline-none focus:border-emerald-400/60">{Array.from({ length: currentYear - 2008 + 1 }, (_, index) => currentYear - index).map((value) => <option key={value} value={value}>{value}{value === currentYear ? " · year to date" : ""}</option>)}</select></label>
            <div className="flex flex-wrap gap-2 sm:col-span-3">
              <button type="submit" disabled={loading || rendering || !username.trim()} className="rounded-xl bg-emerald-400 px-5 py-3 text-sm font-bold text-emerald-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-50">{loading ? "Collecting…" : "Create My Wrapped"}</button>
              <button type="button" onClick={() => void fetchYear(true)} disabled={loading || rendering || !username.trim()} className="rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50">Refresh GitHub Data</button>
              <button type="button" onClick={() => void clearCache()} disabled={loading || rendering} className="rounded-xl border border-rose-300/20 px-4 py-3 text-sm font-medium text-rose-200 hover:bg-rose-400/10 disabled:opacity-50">Clear cache</button>
            </div>
          </form>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-[#0b1b27]/70 p-3 text-xs">
              <p className="font-semibold text-slate-200">Browser cache</p>
              <p className="mt-1 text-slate-400">{loadResult ? `${loadResult.cacheStatus} · ${loadResult.cacheAvailable}` : cacheCleared ? `Cleared · ${cacheAvailability ?? "checking storage"}` : `Available: ${cacheAvailability ?? "checking storage"}`}</p>
              {loadResult && <p className="mt-1 text-slate-500">Snapshot age: {Math.floor(loadResult.cacheAgeMs / 60_000)}m · {loadResult.message}</p>}
              {rateLimit?.lastSuccessfulFetchAt && <p className="mt-1 text-slate-500">Last successful GitHub response: {new Date(rateLimit.lastSuccessfulFetchAt).toLocaleString()}</p>}
              {!loadResult && !cacheCleared && <p className="mt-1 text-slate-500">Profile, repositories, languages, and year-specific activity are cached for one hour.</p>}
            </div>
            <div className={`rounded-xl border p-3 text-xs ${rateIsLimited ? "border-amber-300/30 bg-amber-400/[0.07]" : "border-white/10 bg-[#0b1b27]/70"}`}>
              <p className="font-semibold text-slate-200">GitHub REST rate limit</p>
              <p className="mt-1 text-slate-400">Remaining: {rateLimit?.remaining == null ? "not reported" : `${rateLimit.remaining}${rateLimit.limit == null ? "" : ` / ${rateLimit.limit}`}`} · Status: {rateLimit?.status ?? "not checked"}</p>
              {resetAt && <p className="mt-1 text-slate-500">Estimated reset: {new Date(resetAt).toLocaleString()}{countdownText ? ` · ${countdownText}` : ""}</p>}
              <p className={`mt-1 ${rateIsLimited ? "text-amber-200" : "text-slate-500"}`}>{rateLimit?.message ?? "No rate-limit check is made until GitHub data is requested."}</p>
            </div>
          </div>
          {loading && <div role="status" className="mt-4"><div className="flex justify-between gap-3 text-xs text-slate-400"><span>{loadingMessage}</span><span>{Math.round(loadingProgress * 100)}%</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-emerald-400 transition-[width]" style={{ width: `${loadingProgress * 100}%` }} /></div></div>}
          {error && <p role="alert" className="mt-3 rounded-xl border border-rose-400/20 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
          {data?.partial && <p role="status" className="mt-3 rounded-xl border border-amber-300/25 bg-amber-400/[0.07] p-3 text-xs leading-relaxed text-amber-100">This Wrapped has partial public data. Missing or capped responses are shown as unavailable or lower bounds; no missing activity is filled in.</p>}
        </section>

        {data && <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(280px,.55fr)]">
          <section className="min-w-0 rounded-2xl border border-white/10 bg-white/[0.035] p-3 sm:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">@{data.username} · {data.year}</p><p className="mt-0.5 text-[10px] text-slate-500">Scene {activeScene + 1} of {WRAPPED_SCENES.length}: {WRAPPED_SCENES[activeScene]}</p></div><label className="text-[10px] text-slate-400">Video size<select value={sizeIndex} onChange={(event) => setSizeIndex(Number(event.target.value))} className="ml-2 rounded-lg border border-white/10 bg-[#0b1b27] px-2 py-1.5 text-[10px] text-slate-200">{WRAPPED_SIZES.map((option, index) => <option key={option.label} value={index}>{option.label}</option>)}</select></label></div>
            <canvas ref={previewRef} aria-label={`Animated GitHub Wrapped preview. ${WRAPPED_SCENES[activeScene]} scene.`} className="mx-auto block max-h-[70vh] w-full rounded-xl bg-[#071521] object-contain" style={{ aspectRatio: `${size.width} / ${size.height}`, maxWidth: size.width > size.height ? "100%" : size.width === size.height ? 620 : 480 }} />
            <div className="mt-3 grid gap-3 sm:grid-cols-[auto_1fr_auto] sm:items-center"><div className="flex gap-2"><button type="button" onClick={() => { if (elapsed >= WRAPPED_DURATION) setElapsed(0); setPlaying((value) => !value); }} className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/5">{playing ? "Pause" : "Play story"}</button><button type="button" onClick={() => { setPlaying(false); setElapsed(0); }} className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/5">Replay</button></div><input aria-label="Story timeline" type="range" min="0" max={WRAPPED_DURATION} step="0.05" value={Math.min(elapsed, WRAPPED_DURATION)} onChange={(event) => { setPlaying(false); setElapsed(Number(event.target.value)); }} className="w-full accent-emerald-400" /><span className="text-right text-[10px] tabular-nums text-slate-500">{Math.floor(elapsed)}s / {Math.ceil(WRAPPED_DURATION)}s</span></div>
            <div className="mt-3 flex flex-wrap gap-1.5">{WRAPPED_SCENES.map((scene, index) => <button key={scene} type="button" onClick={() => { setPlaying(false); setElapsed(index * 3.25); }} className={`rounded-full border px-2.5 py-1 text-[10px] transition ${index === activeScene ? "border-emerald-300/50 bg-emerald-300/10 text-emerald-200" : "border-white/10 text-slate-500 hover:text-slate-300"}`}>{index + 1}. {scene}</button>)}</div>
          </section>

          <aside className="space-y-4">
            <section className="rounded-2xl border border-white/10 bg-white/[0.035] p-4"><h2 className="text-sm font-semibold">Your year at a glance</h2><dl className="mt-3 grid grid-cols-2 gap-2">{[["Observed commits", data.commitsFound.toLocaleString()], ["Public repos", data.publicRepositoryCount.toLocaleString()], ["Scanned repos", data.repositoriesScanned.toLocaleString()], ["Longest observed streak", `${data.longestObservedStreak} days`]].map(([label, value]) => <div key={label} className="rounded-xl bg-white/[0.04] p-3"><dt className="text-[10px] text-slate-500">{label}</dt><dd className="mt-1 text-base font-bold tabular-nums text-slate-100">{value}</dd></div>)}</dl><p className="mt-3 text-[10px] leading-relaxed text-slate-500">{coverageLabel}</p>{data.notes.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4 text-[10px] leading-relaxed text-amber-200">{data.notes.map((note) => <li key={note}>{note}</li>)}</ul>}</section>
            <section className="rounded-2xl border border-emerald-300/20 bg-emerald-300/[0.06] p-4"><h2 className="text-sm font-semibold">Render and download</h2><p className="mt-1 text-xs leading-relaxed text-slate-400">MP4 uses Mediabunny and WebCodecs in your browser. If unavailable, the browser recorder is checked for MP4 and then WebM support.</p><button type="button" disabled={rendering} onClick={() => void exportVideo()} className="mt-4 w-full rounded-xl bg-emerald-400 px-4 py-3 text-sm font-bold text-emerald-950 hover:bg-emerald-300 disabled:cursor-wait disabled:opacity-50">{rendering ? "Rendering video…" : "Generate and download video"}</button>{rendering && <div role="status" className="mt-3"><div className="flex justify-between gap-3 text-[10px] text-slate-400"><span>{renderMessage}</span><span>{Math.round(renderProgress * 100)}%</span></div><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-emerald-400 transition-[width]" style={{ width: `${renderProgress * 100}%` }} /></div></div>}{!rendering && renderMessage && <p className="mt-2 text-[10px] text-emerald-200">{renderMessage}</p>}</section>
            <p className="px-1 text-[10px] leading-relaxed text-slate-500">GitHub’s complete contribution calendar includes activity that unauthenticated public REST endpoints may not expose. The heatmap, streak, and activity scenes use only commits actually returned by the browser’s bounded scan of public default branches.</p>
          </aside>
        </div>}
        {!data && !loading && <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{WRAPPED_SCENES.map((scene, index) => <div key={scene} className="rounded-2xl border border-white/10 bg-white/[0.035] p-4"><span className="text-xs font-semibold text-emerald-300">0{index + 1}</span><h2 className="mt-2 text-sm font-semibold">{scene}</h2><p className="mt-1 text-xs leading-relaxed text-slate-500">{["A personal cover with avatar, handle, and selected year.", "Observed commits and activity by month.", "An animated calendar of commits found in scanned repositories.", "Longest consecutive observed commit-day streak.", "Top three languages by measured source bytes.", "Public repository count and star highlights.", "Most active observed month and weekday.", "A closing card with the year’s verified stats."][index]}</p></div>)}</section>}
      </div>
    </main>
  );
}
