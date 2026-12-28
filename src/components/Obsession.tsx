import "../styles/obsession.css";
import { useEffect, useState } from "react";
import { lastfm } from "../lib/lastfm";
import { cachedFetch, getStaleDataSync } from "../lib/cache";
import { getArtistImage } from "../lib/images";
import { useModal } from "../context/ModalContext";

interface Props {
  username: string;
}

interface Item {
  name: string;
  week: number;
  baseline: number;
  spike: number | null;
}

interface ObsessionData {
  items: Item[];
  weekTotal: number;
}

const TTL = 2 * 60 * 1000;

function toList(data: any): { name: string; plays: number }[] {
  const raw = data?.topartists?.artist;
  const arr: any[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return arr.map((a) => ({
    name: String(a.name),
    plays: Number(a.playcount) || 0,
  }));
}

async function load(username: string): Promise<ObsessionData> {
  const [weekData, monthData] = await Promise.all([
    lastfm("user.gettopartists", { user: username, period: "7day", limit: "30" }),
    lastfm("user.gettopartists", {
      user: username,
      period: "1month",
      limit: "200",
    }),
  ]);
  if (weekData?.error || monthData?.error) throw new Error("lastfm error");
  const month = new Map(toList(monthData).map((a) => [a.name, a.plays]));
  const week = toList(weekData);
  const items = week
    .filter((a) => a.plays >= 4)
    .map((a) => {
      const before = Math.max((month.get(a.name) ?? a.plays) - a.plays, 0);
      const baseline = (before * 7) / 23;
      const spike = baseline >= 1 ? a.plays / baseline : null;
      return {
        name: a.name,
        week: a.plays,
        baseline,
        spike,
        excess: a.plays - baseline,
      };
    })
    .filter((a) => a.spike === null || a.spike >= 1.5)
    .sort((a, b) => b.excess - a.excess)
    .slice(0, 5)
    .map(({ excess: _excess, ...rest }) => rest);
  return { items, weekTotal: week.reduce((n, a) => n + a.plays, 0) };
}

function Portrait({ name }: { name: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setSrc(null);
    getArtistImage(name)
      .then((u) => {
        if (alive) setSrc(u);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [name]);
  if (src) {
    return (
      <img className="obs-art" src={src} alt="" loading="lazy" decoding="async" />
    );
  }
  return <div className="obs-art obs-art-ph">{name.charAt(0) || "♪"}</div>;
}

export default function Obsession({ username }: Props) {
  const { openModal } = useModal();
  const key = `obsession-${username}`;
  const [data, setData] = useState<ObsessionData | null>(() =>
    getStaleDataSync<ObsessionData>(key),
  );
  const [loading, setLoading] = useState(!data);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    const stale = getStaleDataSync<ObsessionData>(key);
    setData(stale);
    setLoading(!stale);
    setError(false);
    const run = () =>
      cachedFetch(key, () => load(username), TTL, (fresh) => {
        if (alive) setData(fresh);
      })
        .then((res) => {
          if (!alive) return;
          setData(res);
          setError(false);
          setLoading(false);
        })
        .catch(() => {
          if (!alive) return;
          setLoading(false);
          setData((d) => {
            if (!d) setError(true);
            return d;
          });
        });
    run();
    const id = window.setInterval(() => {
      if (!document.hidden) run();
    }, TTL);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [username, key, retry]);

  const header = (
    <div className="section-header">
      <h2 className="section-title">obsessions</h2>
      <p className="section-subtitle">
        the artists you're playing far more than usual this week
      </p>
    </div>
  );

  if (loading) {
    return (
      <div className="obs-section">
        {header}
        <div className="obs-list">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="obs-row">
              <div className="obs-art skeleton-image" />
              <div className="obs-body">
                <div
                  className="skeleton-text"
                  style={{ width: "40%", height: "16px" }}
                />
                <div
                  className="skeleton-bar"
                  style={{ width: `${90 - i * 20}%`, height: "18px", marginTop: "10px" }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="obs-section">
        {header}
        <div className="obs-empty">
          <p className="obs-empty-title">couldn't reach last.fm</p>
          <p className="obs-empty-text">
            check the username or try again in a moment.
          </p>
          <button className="control-btn" onClick={() => setRetry((n) => n + 1)}>
            retry
          </button>
        </div>
      </div>
    );
  }

  if (data.items.length === 0) {
    return (
      <div className="obs-section">
        {header}
        <div className="obs-empty">
          <p className="obs-empty-title">nothing stands out this week</p>
          <p className="obs-empty-text">
            {data.weekTotal === 0
              ? "no scrobbles in the last 7 days. play something and check back."
              : "listen to an artist a few times (4 plays or more) and they will show up here."}
          </p>
        </div>
      </div>
    );
  }

  const [first] = data.items;
  const max = Math.max(...data.items.map((i) => i.week), 1);
  const tag = (i: Item) => (i.spike ? `${i.spike.toFixed(1)}x` : "new");

  return (
    <div className="obs-section">
      {header}
      <div className="obs-hero">
        <p className="obs-hero-text">
          you're stuck on{" "}
          <button className="obs-hero-link" onClick={() => openModal("artist", first.name)}>
            {first.name}
          </button>
          : {first.week.toLocaleString()} plays this week
          {first.spike
            ? `, ${first.spike.toFixed(1)}x your usual.`
            : ", brand new to you."}
        </p>
      </div>
      <div className="obs-legend">
        <span className="obs-key">
          <i className="obs-swatch obs-swatch-week" /> this week
        </span>
        <span className="obs-key">
          <i className="obs-swatch obs-swatch-usual" /> usual week
        </span>
      </div>
      <div className="obs-list">
        {data.items.map((i, idx) => (
          <div key={i.name} className="obs-row">
            <Portrait name={i.name} />
            <div className="obs-body">
              <div className="obs-head">
                <span className="obs-rank">{idx + 1}</span>
                <button
                  className="obs-name"
                  onClick={() => openModal("artist", i.name)}
                >
                  {i.name}
                </button>
                <span className={`obs-pill${i.spike ? "" : " obs-pill-new"}`}>
                  {tag(i)}
                </span>
              </div>
              <div className="obs-bars">
                <div className="obs-track">
                  <div
                    className="obs-bar obs-bar-week"
                    style={{ width: `${(i.week / max) * 100}%` }}
                  />
                  <span className="obs-val">{i.week} plays</span>
                </div>
                <div className="obs-track obs-track-thin">
                  <div
                    className="obs-bar obs-bar-usual"
                    style={{ width: `${(i.baseline / max) * 100}%` }}
                  />
                  <span className="obs-val obs-val-usual">
                    {i.baseline >= 0.5
                      ? `usual ${Math.round(i.baseline)}`
                      : "usual 0"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="page-based-on">last 7 days compared with the 23 days before</p>
    </div>
  );
}
