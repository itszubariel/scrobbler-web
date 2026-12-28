import { useCallback, useEffect, useMemo, useState } from "react";
import "../styles/roast.css";
import { lastfm } from "../lib/lastfm";
import { cachedFetch, getStaleDataSync } from "../lib/cache";

interface Props {
  username: string;
}

interface Facts {
  top: string;
  topShare: number;
  topPlays: number;
  total: number;
  perDay: number;
  years: number;
  topFive: string[];
  tag: string | null;
  distinctInTop: number;
}

interface Line {
  when: (f: Facts) => boolean;
  say: (f: Facts) => string;
}

const LINES: Line[] = [
  {
    when: (f) => f.topShare >= 0.2,
    say: (f) =>
      `**${f.top}** is ${Math.round(f.topShare * 100)}% of everything you've played. That's not a favorite artist, that's a lifestyle with a Last.fm page.`,
  },
  {
    when: (f) => f.topShare >= 0.1 && f.topShare < 0.2,
    say: (f) =>
      `${f.topPlays.toLocaleString()} plays of **${f.top}**. At this point they should be paying you rent.`,
  },
  {
    when: (f) => f.topShare < 0.04,
    say: (f) =>
      `Your top artist, **${f.top}**, is only ${(f.topShare * 100).toFixed(1)}% of your plays. Commitment issues, but make it music.`,
  },
  {
    when: (f) => f.perDay >= 80,
    say: (f) =>
      `${Math.round(f.perDay)} scrobbles a day. Do you ever stop the music, or does it stop you?`,
  },
  {
    when: (f) => f.perDay < 15,
    say: (f) =>
      `${Math.round(f.perDay)} scrobbles a day. Is your music taste really that private, or is the app just closed?`,
  },
  {
    when: (f) => f.total >= 100000,
    say: (f) =>
      `${f.total.toLocaleString()} scrobbles. Touching grass is free, you know.`,
  },
  {
    when: (f) => f.total < 5000,
    say: (f) =>
      `${f.total.toLocaleString()} scrobbles in total. Bold of you to have opinions about music with that sample size.`,
  },
  {
    when: (f) => f.years >= 8,
    say: (f) =>
      `${Math.round(f.years)} years on Last.fm and this is the result. Nobody can say you didn't have time to improve.`,
  },
  {
    when: (f) => f.tag !== null,
    say: (f) =>
      `The top tag on **${f.top}** is "${f.tag}". Yes, that tracks for the rest of your library too.`,
  },
  {
    when: (f) => f.topFive.length >= 5,
    say: (f) =>
      `${f.topFive[0]}, ${f.topFive[1]}, ${f.topFive[2]}, ${f.topFive[3]} and ${f.topFive[4]}. Your playlist reads like a group chat nobody left.`,
  },
  {
    when: (f) => f.distinctInTop >= 9,
    say: () =>
      `Ten top artists and almost no overlap. Either you have range or you just can't pick a lane.`,
  },
  {
    when: () => true,
    say: (f) =>
      `You've played **${f.top}** more than most people have played anything. Respect, and also concern.`,
  },
  {
    when: () => true,
    say: () =>
      `Somewhere there's a person who knows you only through this list and they have questions.`,
  },
];

function pick<T>(items: T[], seed: number, n: number): T[] {
  const pool = [...items];
  const out: T[] = [];
  let s = seed;
  while (out.length < n && pool.length) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out.push(pool.splice(s % pool.length, 1)[0] as T);
  }
  return out;
}

function toArray(raw: any): any[] {
  return Array.isArray(raw) ? raw : raw ? [raw] : [];
}

interface Source {
  facts: Facts | null;
}

async function loadFacts(username: string): Promise<Source> {
  const [topData, info] = await Promise.all([
    lastfm("user.gettopartists", { user: username, period: "overall", limit: "10" }),
    lastfm("user.getinfo", { user: username }),
  ]);
  const artists = toArray(topData?.topartists?.artist);
  if (!info?.user || artists.length === 0) return { facts: null };
  const total = Number(info.user?.playcount) || 0;
  const registered = Number(info.user?.registered?.unixtime) || 0;
  const days = registered
    ? Math.max((Date.now() / 1000 - registered) / 86400, 1)
    : 365;
  const topPlays = Number(artists[0].playcount) || 0;
  let tag: string | null = null;
  try {
    const tagData = await lastfm("artist.gettoptags", { artist: artists[0].name });
    const tagRaw = tagData?.toptags?.tag;
    tag = Array.isArray(tagRaw) ? (tagRaw[0]?.name ?? null) : (tagRaw?.name ?? null);
  } catch {
    tag = null;
  }
  return {
    facts: {
      top: artists[0].name,
      topPlays,
      topShare: total ? topPlays / total : 0,
      total,
      perDay: total / days,
      years: days / 365,
      topFive: artists.slice(0, 5).map((a) => a.name),
      tag,
      distinctInTop: new Set(artists.map((a) => a.name)).size,
    },
  };
}

function renderBold(text: string) {
  return text.split("**").map((part, i) =>
    i % 2 === 1 ? <strong key={i}>{part}</strong> : <span key={i}>{part}</span>,
  );
}

function dailySeed(username: string) {
  const day = Math.floor(Date.now() / 86400000);
  return day + [...username].reduce((n, c) => n + c.charCodeAt(0), 0);
}

const STICKER_COLORS = ["var(--d2)", "var(--d5)", "var(--d4)", "var(--d6)"];
const TILTS = [-1.6, 1.2, -0.8, 1.8];

export default function Roast({ username }: Props) {
  const key = `roast-source-${username}`;
  const [source, setSource] = useState<Source | null>(
    () => getStaleDataSync<Source>(key) || null,
  );
  const [error, setError] = useState(false);
  const [seed, setSeed] = useState(() => dailySeed(username));
  const [rolls, setRolls] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    setSeed(dailySeed(username));
    setRolls(0);
    const stale = getStaleDataSync<Source>(key);
    setSource(stale || null);
    cachedFetch(key, () => loadFacts(username), 10 * 60 * 1000, (fresh) => {
      if (!cancelled) setSource(fresh as Source);
    })
      .then((d) => {
        if (!cancelled) setSource(d as Source);
      })
      .catch(() => {
        if (!cancelled && !stale) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [username, key]);

  const reroll = useCallback(() => {
    setSeed(Math.floor(Math.random() * 2147483647));
    setRolls((n) => n + 1);
  }, []);

  const facts = source?.facts ?? null;

  const chosen = useMemo(() => {
    if (!facts) return [];
    const specific = LINES.filter((l) => l.when(facts)).slice(0, -2);
    const generic = LINES.slice(-2);
    return [...pick(specific, seed, 3), ...pick(generic, seed, 1)];
  }, [facts, seed]);

  if (error) {
    return (
      <div className="roast-state">
        <p className="roast-state-title">couldn't reach last.fm</p>
        <p className="roast-state-sub">try again in a moment.</p>
      </div>
    );
  }

  if (!source) {
    return (
      <div className="roast-wrap" aria-busy="true">
        <div className="skeleton-text skeleton-text-xl roast-sk-head" />
        <div className="skeleton-text skeleton-text-sm roast-sk-sub" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="roast-sk-card" />
        ))}
      </div>
    );
  }

  if (!facts) {
    return (
      <div className="roast-state">
        <p className="roast-state-title">nothing to roast yet</p>
        <p className="roast-state-sub">
          not enough last.fm data on {username}. listen to something first.
        </p>
      </div>
    );
  }

  return (
    <div className="roast-wrap">
      <div className="section-header">
        <h2 className="section-title">roast</h2>
        <p className="section-subtitle">a friendly roast of {username}'s taste</p>
      </div>
      <div className="roast-hero">
        <span className="roast-hero-tag">verdict</span>
        <h3 className="roast-headline">{facts.top} enjoyer</h3>
        <p className="roast-stats">
          {facts.total.toLocaleString("en-US")} scrobbles · {Math.round(facts.perDay)} a day
        </p>
      </div>
      <div className="roast-cards" key={`${seed}-${rolls}`}>
        {chosen.map((l, i) => (
          <article
            key={i}
            className="roast-card"
            style={
              {
                "--roast-tilt": `${TILTS[i % TILTS.length]}deg`,
                "--roast-color": STICKER_COLORS[i % STICKER_COLORS.length],
                "--roast-delay": `${i * 90}ms`,
              } as React.CSSProperties
            }
          >
            <span className="roast-card-num">{i + 1}</span>
            <p className="roast-card-text">{renderBold(l.say(facts))}</p>
          </article>
        ))}
      </div>
      <div className="roast-actions">
        <button type="button" className="roast-again" onClick={reroll}>
          roast me again
        </button>
      </div>
      <p className="page-based-on">
        based on your top artists and playcount · all in good fun
      </p>
    </div>
  );
}
