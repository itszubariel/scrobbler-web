import { useEffect, useState } from "react";
import "../styles/bingo.css";
import {
  lastfm,
  getTopArtists,
  getTopTracks,
  getTopAlbums,
  getUserInfo,
  getArtistInfo,
} from "../lib/lastfm";
import { cachedFetch, getStaleDataSync } from "../lib/cache";
import { mapLimit } from "../lib/http";

interface Props {
  username: string;
}

interface BingoData {
  topArtists: any[];
  topTracks: any[];
  topAlbums: any[];
  topTags: any[];
  artistInfos: any[];
  totalScrobbles: number;
  uniqueArtists: number;
}

interface BingoCell {
  label: string;
  sublabel: string;
  check: (d: BingoData) => boolean;
  stat: (d: BingoData) => string;
}

const topListeners = (d: BingoData) =>
  parseInt(d.artistInfos[0]?.artist?.stats?.listeners ?? "0") || 0;

const CELLS: BingoCell[] = [
  {
    label: "Mainstream",
    sublabel: "Top artist has 1M+ listeners",
    check: (d) => topListeners(d) >= 1_000_000,
    stat: (d) => {
      const l = topListeners(d);
      return l >= 1_000_000
        ? `${(l / 1_000_000).toFixed(1)}M`
        : l >= 1_000
          ? `${(l / 1_000).toFixed(0)}K`
          : `${l}`;
    },
  },
  {
    label: "Genre Hopper",
    sublabel: "5+ genres in top tags",
    check: (d) => d.topTags.length >= 5,
    stat: (d) => `${d.topTags.length}`,
  },
  {
    label: "Obsessed",
    sublabel: "A track played 20+ times",
    check: (d) =>
      d.topTracks.some((t: any) => parseInt(t.playcount ?? "0") >= 20),
    stat: (d) => {
      const top = d.topTracks[0];
      return top ? `${parseInt(top.playcount ?? "0")}` : "0";
    },
  },
  {
    label: "Deep Cuts",
    sublabel: "Top artist under 100K listeners",
    check: (d) => {
      const l = topListeners(d);
      return l > 0 && l < 100_000;
    },
    stat: (d) => {
      const l = topListeners(d);
      return l >= 1_000_000
        ? `${(l / 1_000_000).toFixed(1)}M`
        : l >= 1_000
          ? `${(l / 1_000).toFixed(0)}K`
          : `${l}`;
    },
  },
  {
    label: "Collector",
    sublabel: "50+ unique artists",
    check: (d) => d.uniqueArtists >= 50,
    stat: (d) => `${d.uniqueArtists}`,
  },
  {
    label: "Album Fan",
    sublabel: "An album played 10+ times",
    check: (d) =>
      d.topAlbums.some((a: any) => parseInt(a.playcount ?? "0") >= 10),
    stat: (d) => {
      const top = d.topAlbums[0];
      return top ? `${parseInt(top.playcount ?? "0")}` : "0";
    },
  },
  {
    label: "Scrobble King",
    sublabel: "1,000+ total scrobbles",
    check: (d) => d.totalScrobbles >= 1_000,
    stat: (d) => {
      const s = d.totalScrobbles;
      return s >= 1_000_000
        ? `${(s / 1_000_000).toFixed(1)}M`
        : s >= 1_000
          ? `${(s / 1_000).toFixed(0)}K`
          : `${s}`;
    },
  },
  {
    label: "Loyal Fan",
    sublabel: "An artist played 50+ times",
    check: (d) =>
      d.topArtists.some((a: any) => parseInt(a.playcount ?? "0") >= 50),
    stat: (d) => {
      const top = d.topArtists[0];
      return top ? `${parseInt(top.playcount ?? "0")}` : "0";
    },
  },
  {
    label: "Variety Pack",
    sublabel: "10+ albums in top albums",
    check: (d) => d.topAlbums.length >= 10,
    stat: (d) => `${d.topAlbums.length}`,
  },
];

const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

interface Result {
  cells: { label: string; sublabel: string; stat: string; done: boolean }[];
}

const asArray = (v: any): any[] => (Array.isArray(v) ? v : v ? [v] : []);

async function fetchBingo(username: string): Promise<Result | null> {
  const [artistsRes, tracksRes, albumsRes, tagsRes, infoRes] =
    await Promise.all([
      getTopArtists(username, "overall", "50").catch(() => null),
      getTopTracks(username, "overall", "50").catch(() => null),
      getTopAlbums(username, "overall", "50").catch(() => null),
      lastfm("user.gettoptags", { user: username }).catch(() => null),
      getUserInfo(username).catch(() => null),
    ]);
  if (!artistsRes && !tracksRes && !albumsRes && !infoRes) {
    throw new Error("unreachable");
  }
  const topArtists = asArray(artistsRes?.topartists?.artist);
  const totalScrobbles = parseInt(infoRes?.user?.playcount ?? "0") || 0;
  const uniqueArtists = parseInt(infoRes?.user?.artist_count ?? "0") || 0;
  if (topArtists.length === 0 && totalScrobbles === 0) return null;

  const artistInfos = await mapLimit(topArtists.slice(0, 20), 10, (a: any) =>
    getArtistInfo(a.name).catch(() => null),
  );

  const data: BingoData = {
    topArtists,
    topTracks: asArray(tracksRes?.toptracks?.track),
    topAlbums: asArray(albumsRes?.topalbums?.album),
    topTags: asArray(tagsRes?.toptags?.tag),
    artistInfos,
    totalScrobbles,
    uniqueArtists,
  };
  return {
    cells: CELLS.map((c) => ({
      label: c.label,
      sublabel: c.sublabel,
      stat: c.stat(data),
      done: c.check(data),
    })),
  };
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
}

function drawCard(cells: Result["cells"], username: string): HTMLCanvasElement {
  const S = 1080;
  const PAD = 40;
  const HEAD = 160;
  const FOOT = 60;
  const GAP = 14;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = HEAD + S - PAD * 2 + FOOT + PAD;
  const ctx = canvas.getContext("2d")!;
  const paper = cssVar("--paper");
  const paper2 = cssVar("--paper-2");
  const ink = cssVar("--ink");
  const ink2 = cssVar("--ink-2");
  const ink3 = cssVar("--ink-3");
  const accent = cssVar("--accent");
  const accentInk = cssVar("--accent-ink");
  const body = cssVar("--f-body") || "sans-serif";
  const display = cssVar("--f-display") || "serif";
  const mono = cssVar("--f-mono") || "monospace";

  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = ink;
  ctx.font = `600 64px ${display}`;
  ctx.fillText("music bingo", PAD, PAD + 62);
  const done = cells.filter((c) => c.done).length;
  ctx.fillStyle = ink2;
  ctx.font = `400 26px ${mono}`;
  ctx.fillText(
    `${username} • ${done}/${cells.length} squares`,
    PAD,
    PAD + 104,
  );

  const grid = S - PAD * 2;
  const cw = (grid - GAP * 2) / 3;
  const top = HEAD + PAD / 2;
  cells.forEach((c, i) => {
    const x = PAD + (i % 3) * (cw + GAP);
    const y = top + Math.floor(i / 3) * (cw + GAP);
    ctx.fillStyle = ink;
    ctx.fillRect(x + 6, y + 6, cw, cw);
    ctx.fillStyle = c.done ? accent : paper2;
    ctx.fillRect(x, y, cw, cw);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 4;
    ctx.strokeRect(x + 2, y + 2, cw - 4, cw - 4);

    const fg = c.done ? accentInk : ink;
    const fgSoft = c.done ? accentInk : ink3;
    ctx.textAlign = "center";
    ctx.fillStyle = fg;
    ctx.font = `700 26px ${body}`;
    ctx.fillText(c.label.toUpperCase(), x + cw / 2, y + 48, cw - 40);
    ctx.font = `600 ${c.stat.length <= 4 ? 96 : 72}px ${display}`;
    ctx.fillText(c.stat, x + cw / 2, y + cw / 2 + 28, cw - 30);
    ctx.fillStyle = fgSoft;
    ctx.font = `400 20px ${body}`;
    ctx.fillText(c.sublabel, x + cw / 2, y + cw - 24, cw - 24);
    if (c.done) {
      ctx.strokeStyle = accentInk;
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(x + cw - 44, y + 68);
      ctx.lineTo(x + cw - 34, y + 78);
      ctx.lineTo(x + cw - 18, y + 58);
      ctx.stroke();
    }
  });

  ctx.textAlign = "left";
  ctx.fillStyle = ink3;
  ctx.font = `400 20px ${mono}`;
  ctx.fillText(
    "based on all-time listening history",
    PAD,
    canvas.height - PAD / 2 - 6,
  );
  return canvas;
}

export default function Bingo({ username }: Props) {
  const key = `bingo-${username}`;
  const [result, setResult] = useState<Result | null>(() =>
    getStaleDataSync<Result>(key),
  );
  const [state, setState] = useState<"loading" | "ok" | "empty" | "error">(
    () => (getStaleDataSync<Result>(key) ? "ok" : "loading"),
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const stale = getStaleDataSync<Result>(key);
    setResult(stale ?? null);
    setState(stale ? "ok" : "loading");
    cachedFetch(
      key,
      async () => (await fetchBingo(username)) ?? { cells: [] },
      10 * 60 * 1000,
      (fresh) => {
        if (!cancelled && fresh.cells.length) setResult(fresh);
      },
    )
      .then((r) => {
        if (cancelled) return;
        if (r.cells.length === 0) {
          setResult(null);
          setState("empty");
        } else {
          setResult(r);
          setState("ok");
        }
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [username, key]);

  const cells = result?.cells ?? [];
  const doneCount = cells.filter((c) => c.done).length;
  const lines = LINES.filter((l) => l.every((i) => cells[i]?.done)).length;

  const download = () => {
    const canvas = drawCard(cells, username);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `music-bingo-${username}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  };

  const copyText = async () => {
    const text = [
      `music bingo - ${username} (${doneCount}/${cells.length})`,
      ...cells.map(
        (c) => `${c.done ? "[x]" : "[ ]"} ${c.label} (${c.stat}) - ${c.sublabel}`,
      ),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  return (
    <div className="bingo-section">
      <div className="section-header">
        <h2 className="section-title">bingo</h2>
        <p className="section-subtitle">your music taste bingo card</p>
      </div>

      {state === "loading" && (
        <div className="bingo-grid" aria-busy="true">
          {CELLS.map((c) => (
            <div key={c.label} className="bingo-cell bingo-skel" />
          ))}
        </div>
      )}

      {state === "error" && (
        <p className="bingo-error">couldn't reach last.fm. try again in a moment.</p>
      )}

      {state === "empty" && (
        <p className="bingo-empty">
          not enough listening data found for {username}.
        </p>
      )}

      {state === "ok" && result && (
        <>
          <div className="bingo-stats">
            <span className="bingo-count">
              {doneCount === cells.length
                ? "full house!"
                : `${doneCount}/${cells.length} squares completed`}
            </span>
            <span className="bingo-lines">
              {lines} {lines === 1 ? "line" : "lines"} completed
            </span>
          </div>
          <div className="bingo-grid">
            {cells.map((c) => (
              <div
                key={c.label}
                className={`bingo-cell${c.done ? " done" : ""}`}
              >
                <span className="bingo-label">{c.label}</span>
                {c.done && (
                  <span className="bingo-check" aria-label="marked">
                    ✓
                  </span>
                )}
                <span className="bingo-stat">{c.stat}</span>
                <span className="bingo-sub">{c.sublabel}</span>
              </div>
            ))}
          </div>
          <div className="control-group bingo-actions">
            <button className="control-btn active" onClick={download}>
              download card (png)
            </button>
            <button className="control-btn" onClick={copyText}>
              {copied ? "copied" : "copy as text"}
            </button>
          </div>
        </>
      )}

      <div className="page-based-on">based on your all-time listening history</div>
    </div>
  );
}
