import { useEffect, useState } from "react";
import "../styles/milestones.css";
import { getUserInfo } from "../lib/lastfm";
import { cachedFetch, getStaleDataSync } from "../lib/cache";

interface Props {
  username: string;
}

const SCROBBLE_TIERS = [
  100, 500, 1_000, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000,
  1_000_000,
];
const ARTIST_TIERS = [10, 50, 100, 500, 1_000, 5_000, 10_000];
const ALBUM_TIERS = [10, 50, 100, 500, 1_000, 5_000];
const TRACK_TIERS = [50, 100, 500, 1_000, 5_000, 10_000, 25_000];

interface Counts {
  scrobbles: number;
  artists: number;
  albums: number;
  tracks: number;
}

function getMilestoneProgress(
  count: number,
  tiers: number[],
): { last: number | null; next: number | null; pct: number } {
  const achieved = tiers.filter((t) => count >= t);
  const last = achieved.length > 0 ? achieved[achieved.length - 1] : null;
  const nextIdx = last === null ? 0 : tiers.indexOf(last) + 1;
  const next = nextIdx < tiers.length ? tiers[nextIdx] : null;
  let pct = 100;
  if (next !== null) {
    const from = last ?? 0;
    pct = Math.min(Math.round(((count - from) / (next - from)) * 100), 99);
  }
  return { last, next, pct };
}

function fmtTier(n: number): string {
  if (n >= 1_000_000) return `${n / 1_000_000}M`;
  if (n >= 1_000) return `${n / 1_000}K`;
  return `${n}`;
}

const ROWS: { key: keyof Counts; label: string; tiers: number[] }[] = [
  { key: "scrobbles", label: "scrobbles", tiers: SCROBBLE_TIERS },
  { key: "artists", label: "artists", tiers: ARTIST_TIERS },
  { key: "albums", label: "albums", tiers: ALBUM_TIERS },
  { key: "tracks", label: "tracks", tiers: TRACK_TIERS },
];

export default function Milestones({ username }: Props) {
  const key = `milestones-${username}`;
  const [counts, setCounts] = useState<Counts | null>(() =>
    getStaleDataSync<Counts>(key),
  );
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const toCounts = (res: any): Counts => {
      const u = res?.user;
      if (!u) throw new Error("no user");
      return {
        scrobbles: parseInt(u.playcount ?? "0") || 0,
        artists: parseInt(u.artist_count ?? "0") || 0,
        albums: parseInt(u.album_count ?? "0") || 0,
        tracks: parseInt(u.track_count ?? "0") || 0,
      };
    };
    setError(false);
    cachedFetch(
      key,
      async () => toCounts(await getUserInfo(username)),
      60 * 1000,
      (fresh) => {
        if (!cancelled) setCounts(fresh);
      },
    )
      .then((c) => {
        if (!cancelled) setCounts(c);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [username, key]);

  const rows = counts
    ? ROWS.map((r) => ({
        ...r,
        count: counts[r.key],
        ...getMilestoneProgress(counts[r.key], r.tiers),
      }))
    : [];
  const reached = rows.reduce(
    (n, r) => n + r.tiers.filter((t) => r.count >= t).length,
    0,
  );
  const totalTiers = ROWS.reduce((n, r) => n + r.tiers.length, 0);

  return (
    <div className="milestones-section">
      <div className="section-header">
        <h2 className="section-title">milestones</h2>
        <p className="section-subtitle">
          your listening milestones and progress to the next one
        </p>
      </div>

      {!counts && error && (
        <p className="milestones-error">couldn't reach last.fm. try again in a moment.</p>
      )}

      {!counts && !error && (
        <div className="milestones-list" aria-busy="true">
          {ROWS.map((r) => (
            <div key={r.key} className="milestones-card milestones-skel" />
          ))}
        </div>
      )}

      {counts && (
        <>
          <p className="milestones-summary">
            {reached} of {totalTiers} milestones reached
          </p>
          <div className="milestones-list">
            {rows.map((r) => (
              <div key={r.key} className="milestones-card">
                <div className="milestones-head">
                  <div>
                    <h3 className="milestones-label">{r.label}</h3>
                    <p className="milestones-count">
                      {r.count.toLocaleString("en-US")}
                    </p>
                  </div>
                  <div className="milestones-side">
                    {r.next === null ? (
                      <span className="milestones-max">max tier</span>
                    ) : (
                      <>
                        <span className="milestones-pct">{r.pct}%</span>
                        <span className="milestones-range">
                          {fmtTier(r.last ?? 0)} → {fmtTier(r.next)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div
                  className="milestones-track"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={r.pct}
                  aria-label={`${r.label} progress`}
                >
                  <div
                    className="milestones-fill"
                    style={{ width: `${r.pct}%` }}
                  />
                </div>
                <p className="milestones-foot">
                  {r.next === null
                    ? "every tier cleared"
                    : `${(r.next - r.count).toLocaleString("en-US")} to go until ${r.next.toLocaleString("en-US")}`}
                </p>
                <div className="milestones-ticks">
                  {r.tiers.map((t) => (
                    <span
                      key={t}
                      className={`milestones-tick${r.count >= t ? " reached" : ""}`}
                    >
                      {fmtTier(t)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="page-based-on">based on your last.fm profile stats</div>
    </div>
  );
}
