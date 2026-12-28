import { useCallback, useEffect, useRef, useState } from "react";
import "../styles/guess.css";
import { lastfm } from "../lib/lastfm";
import { cachedFetch, getStaleDataSync } from "../lib/cache";
import { getTrackImage } from "../lib/images";
import { useModal } from "../context/ModalContext";

interface Props {
  username: string;
}

const ROUNDS = 5;

interface Round {
  track: string;
  artist: string;
  plays: number;
  options: string[];
}

interface TrackRow {
  track: string;
  artist: string;
  plays: number;
}

interface Source {
  tracks: TrackRow[];
  artists: string[];
}

function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

function toArray(raw: any): any[] {
  return Array.isArray(raw) ? raw : raw ? [raw] : [];
}

async function loadSource(username: string): Promise<Source> {
  const [tracksData, artistsData] = await Promise.all([
    lastfm("user.gettoptracks", { user: username, period: "12month", limit: "60" }),
    lastfm("user.gettopartists", { user: username, period: "overall", limit: "40" }),
  ]);
  const tracks = toArray(tracksData?.toptracks?.track).map((t) => ({
    track: t.name as string,
    artist: (t.artist?.name ?? "") as string,
    plays: Number(t.playcount) || 0,
  }));
  const artists = [
    ...new Set([
      ...toArray(artistsData?.topartists?.artist).map((a) => a.name as string),
      ...tracks.map((t) => t.artist),
    ]),
  ].filter(Boolean);
  return { tracks, artists };
}

function buildRounds(src: Source): Round[] {
  return shuffle(src.tracks)
    .slice(0, ROUNDS)
    .map((t) => {
      const decoys = shuffle(src.artists.filter((a) => a !== t.artist)).slice(0, 3);
      return { ...t, options: shuffle([t.artist, ...decoys]) };
    });
}

function verdict(score: number) {
  return score === ROUNDS
    ? "A perfect score. You know your library."
    : score >= 3
      ? "Solid. You know what you listen to."
      : score >= 1
        ? "Rough. Maybe pay attention to who's singing."
        : "Zero. Are you sure this is your account?";
}

function playable(src: Source | null) {
  return !!src && src.tracks.length >= ROUNDS && src.artists.length >= 4;
}

export default function Guess({ username }: Props) {
  const key = `guess-source-${username}`;
  const { openModal } = useModal();
  const [source, setSource] = useState<Source | null>(
    () => getStaleDataSync<Source>(key) || null,
  );
  const [error, setError] = useState(false);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);
  const [art, setArt] = useState<string | null>(null);
  const sourceRef = useRef<Source | null>(source);

  const start = useCallback((src: Source) => {
    setRounds(buildRounds(src));
    setIndex(0);
    setPicked(null);
    setScore(0);
    setFinished(false);
    setArt(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    const stale = getStaleDataSync<Source>(key);
    setSource(stale || null);
    sourceRef.current = stale || null;
    if (playable(stale || null)) start(stale as Source);
    else setRounds([]);
    cachedFetch(key, () => loadSource(username), 10 * 60 * 1000, (fresh) => {
      if (cancelled) return;
      sourceRef.current = fresh as Source;
      setSource(fresh as Source);
    })
      .then((d) => {
        if (cancelled) return;
        const src = d as Source;
        const first = !sourceRef.current;
        sourceRef.current = src;
        setSource(src);
        if (first && playable(src)) start(src);
      })
      .catch(() => {
        if (!cancelled && !stale) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [username, key, start]);

  const round = rounds[index];
  const answered = picked !== null;

  const pick = useCallback(
    (i: number) => {
      if (!round || picked !== null || finished) return;
      if (round.options[i] === undefined) return;
      setPicked(i);
      if (round.options[i] === round.artist) setScore((s) => s + 1);
    },
    [round, picked, finished],
  );

  const next = useCallback(() => {
    if (picked === null) return;
    if (index >= ROUNDS - 1) {
      setFinished(true);
      return;
    }
    setIndex((n) => n + 1);
    setPicked(null);
    setArt(null);
  }, [picked, index]);

  const again = useCallback(() => {
    if (sourceRef.current && playable(sourceRef.current)) start(sourceRef.current);
  }, [start]);

  useEffect(() => {
    if (picked === null || !round) return;
    let cancelled = false;
    getTrackImage(round.track, round.artist)
      .then((url) => {
        if (!cancelled) setArt(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [picked, round]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (finished) {
        if (e.key === "Enter") {
          e.preventDefault();
          again();
        }
        return;
      }
      if (e.key >= "1" && e.key <= "4") {
        e.stopPropagation();
        pick(Number(e.key) - 1);
      } else if ((e.key === "Enter" || e.key === " ") && picked !== null) {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pick, next, again, picked, finished]);

  if (error) {
    return (
      <div className="guess-state">
        <p className="guess-state-title">couldn't reach last.fm</p>
        <p className="guess-state-sub">try again in a moment.</p>
      </div>
    );
  }

  if (!source) {
    return (
      <div className="guess-wrap" aria-busy="true">
        <div className="skeleton-text skeleton-text-xl guess-sk-title" />
        <div className="skeleton-text skeleton-text-sm guess-sk-sub" />
        <div className="guess-options">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="guess-sk-opt" />
          ))}
        </div>
      </div>
    );
  }

  if (!playable(source)) {
    return (
      <div className="guess-state">
        <p className="guess-state-title">not enough history to play</p>
        <p className="guess-state-sub">
          you need at least 5 tracks from the last 12 months and 4 different artists. scrobble a few more tracks and try again.
        </p>
      </div>
    );
  }

  if (!round) return null;

  if (finished) {
    return (
      <div className="guess-wrap">
        <div className="section-header">
          <h2 className="section-title">guess the artist</h2>
          <p className="section-subtitle">{username}</p>
        </div>
        <div className="guess-final">
          <span className="guess-sticker">final score</span>
          <div className="guess-final-score">
            {score} / {ROUNDS}
          </div>
          <p className="guess-final-verdict">{verdict(score)}</p>
          <button type="button" className="guess-btn guess-btn-primary" onClick={again}>
            play again
          </button>
          <p className="guess-hint">press enter to go again</p>
        </div>
        <p className="page-based-on">based on your top tracks from the last 12 months</p>
      </div>
    );
  }

  const correctIdx = round.options.indexOf(round.artist);
  const right = picked === correctIdx;
  const last = index >= ROUNDS - 1;

  return (
    <div className="guess-wrap">
      <div className="section-header">
        <h2 className="section-title">guess the artist</h2>
        <p className="section-subtitle">{username}</p>
      </div>
      <div className="guess-meta">
        <span className="guess-pill">
          round {index + 1} of {ROUNDS}
        </span>
        <span className="guess-pill guess-pill-score">score {score}</span>
      </div>
      <div className="guess-card" key={index}>
        {answered && art ? (
          <img className="guess-art" src={art} alt="" />
        ) : (
          <div className="guess-art guess-art-q" aria-hidden="true">
            ?
          </div>
        )}
        <div className="guess-card-body">
          <h3 className="guess-track">{round.track}</h3>
          <p className="guess-plays">
            who is the artist? you've played it {round.plays.toLocaleString("en-US")} time
            {round.plays === 1 ? "" : "s"}
          </p>
        </div>
      </div>
      <div className="guess-options">
        {round.options.map((opt, i) => {
          const cls = ["guess-option"];
          if (answered) {
            if (i === correctIdx) cls.push("guess-correct");
            else if (i === picked) cls.push("guess-wrong");
            else cls.push("guess-dim");
          }
          return (
            <button
              key={i}
              type="button"
              className={cls.join(" ")}
              disabled={answered}
              onClick={() => pick(i)}
            >
              <span className="guess-key">{i + 1}</span>
              <span className="guess-option-label">{opt}</span>
            </button>
          );
        })}
      </div>
      {answered && (
        <div className={`guess-result ${right ? "guess-result-good" : "guess-result-bad"}`} role="status">
          <p className="guess-result-text">
            {right ? "Correct, it's " : "Not quite, it's "}
            <strong>{round.artist}</strong>.
          </p>
          <div className="guess-result-actions">
            <button
              type="button"
              className="guess-btn guess-btn-ghost"
              onClick={() => openModal("track", round.track, round.artist)}
            >
              track info
            </button>
            <button type="button" className="guess-btn guess-btn-primary" onClick={next}>
              {last ? "see result" : "next"}
            </button>
          </div>
        </div>
      )}
      <p className="guess-hint">press 1-4 to pick{answered ? ", enter for next" : ""}</p>
    </div>
  );
}
