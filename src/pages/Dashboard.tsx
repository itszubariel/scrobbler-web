import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { getUserInfo } from "../lib/lastfm";
import { getStaleDataSync } from "../lib/cache";
import { LEGACY_PATHS, SECTIONS, sectionPath } from "../lib/sections";
import { toggleTheme } from "../lib/theme";
import { clearAuth } from "../lib/auth";
import Overview from "../components/Overview";
import { tabComponents, tabLoaders } from "../components/sectionTabs";
import { Icon, ThemeIcons } from "../components/Icons";
import { ModalProvider, useModal } from "../context/ModalContext";

const loaders = {
  ...tabLoaders,
  modal: () => import("../components/InfoModal"),
  palette: () => import("../components/CommandPalette"),
};

const InfoModal = lazy(loaders.modal);
const CommandPalette = lazy(loaders.palette);

export default function Dashboard() {
  const { username } = useParams<{ username: string }>();
  if (!username) return null;
  return (
    <ModalProvider username={username}>
      <Shell username={username} />
    </ModalProvider>
  );
}

function Shell({ username }: { username: string }) {
  const { section: param, tab: tabParam } = useParams<{
    section?: string;
    tab?: string;
  }>();
  const navigate = useNavigate();
  const { modal, openModal } = useModal();
  const sectionDef = SECTIONS.find((s) => s.id === param) ?? SECTIONS[0]!;
  const section = sectionDef.id;
  const tab = sectionDef.tabs.find((t) => t.id === tabParam)?.id ?? sectionDef.tabs[0]?.id ?? section;
  const [user, setUser] = useState<any>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [palette, setPalette] = useState(false);

  useEffect(() => {
    const cached = getStaleDataSync<any>(`overview-v2-${username}`);
    if (cached?.user) {
      setUser(cached.user);
      return;
    }
    getUserInfo(username).then((data) => setUser(data.user));
  }, [username]);

  useEffect(() => {
    document.title = `${sectionDef.label} · scrobbler web`;
  }, [sectionDef.label]);

  useEffect(() => {
    const idle = (window as any).requestIdleCallback as
      | ((cb: () => void) => number)
      | undefined;
    const run = () =>
      Object.entries(loaders).forEach(([key, load]) => {
        if (key !== "charts/timeline") load();
      });
    if (idle) idle(run);
    else window.setTimeout(run, 1500);
  }, []);

  const legacy = param ? LEGACY_PATHS[param] : undefined;

  const go = useCallback(
    (id: string) => navigate(sectionPath(username, id)),
    [navigate, username],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || palette || modal) return;
      if (e.key === "/") {
        e.preventDefault();
        setPalette(true);
        return;
      }
      if (e.key.toLowerCase() === "t") {
        toggleTheme();
        return;
      }
      const hit = SECTIONS.find((s) => s.key === e.key);
      if (hit) go(hit.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, palette, modal]);

  useEffect(() => {
    if (!profileOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".sidebar-profile-wrapper")) {
        setProfileOpen(false);
        setConfirmOut(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [profileOpen]);

  async function logout() {
    try {
      await fetch("/api/auth-logout", { method: "POST", credentials: "include" });
      clearAuth();
      navigate("/");
    } catch (error) {
      console.error("Logout failed:", error);
    }
  }

  if (legacy) {
    return <Navigate to={`/user/${username}/${legacy}`} replace />;
  }

  return (
    <div className="dashboard-layout">
      <header className="tn">
        <Link className="tn-brand" to={sectionPath(username, "overview")}>
          <img src="/logo.png" alt="" width={30} height={30} />
          <span>scrobbler</span>
        </Link>

        <nav className="tn-links" aria-label="Sections">
          {SECTIONS.map((s) => (
            <Link
              key={s.id}
              to={sectionPath(username, s.id)}
              className={section === s.id ? "tn-link active" : "tn-link"}
              aria-current={section === s.id ? "page" : undefined}
              title={`${s.label} (${s.key})`}
            >
              <Icon name={s.id} className="tn-link-icon" />
              <span>{s.label}</span>
            </Link>
          ))}
        </nav>

        <div className="tn-tools">
          <button className="tn-search" onClick={() => setPalette(true)} aria-label="Jump to…">
            <Icon name="search" width={16} height={16} />
            <kbd>/</kbd>
          </button>
          <button className="icon-btn" onClick={toggleTheme} aria-label="Toggle dark mode">
            <ThemeIcons />
          </button>
            {user ? (
          <div className="sidebar-profile-wrapper">
            <button className="sidebar-profile-btn" onClick={() => setProfileOpen((o) => !o)}>
              <img src={user.image?.[1]?.["#text"]} alt="" className="sidebar-profile-avatar" />
              <div className="sidebar-profile-info">
                <span className="sidebar-profile-name">{user.name}</span>
                <span className="sidebar-profile-scrobbles">
                  {Number(user.playcount).toLocaleString()} scrobbles
                </span>
              </div>
            </button>
            {profileOpen ? (
              <div className="sidebar-profile-dropdown">
                <img src={user.image?.[2]?.["#text"]} alt="" className="profile-dropdown-avatar" />
                <p className="profile-dropdown-name">{user.name}</p>
                <p className="profile-dropdown-scrobbles">
                  {Number(user.playcount).toLocaleString()} scrobbles
                </p>
                {user.country && user.country !== "None" ? (
                  <p className="profile-dropdown-meta">{user.country}</p>
                ) : null}
                <p className="profile-dropdown-meta">
                  since {new Date(Number(user.registered?.unixtime) * 1000).getFullYear()}
                </p>
                <a href={user.url} target="_blank" rel="noopener noreferrer" className="profile-dropdown-link">
                  view on last.fm →
                </a>
                <a href="https://scrobbler.top" target="_blank" rel="noopener noreferrer" className="profile-dropdown-link">
                  the discord bot
                </a>
                <a href="https://scrobbler.top/invite" target="_blank" rel="noopener noreferrer" className="profile-dropdown-link">
                  invite to discord
                </a>
                {confirmOut ? (
                  <div className="profile-dropdown-confirm">
                    <span>log out?</span>
                    <button onClick={logout}>yes</button>
                    <button onClick={() => setConfirmOut(false)}>no</button>
                  </div>
                ) : (
                  <button
                    onClick={() => setConfirmOut(true)}
                    className="profile-dropdown-link profile-dropdown-danger"
                  >
                    log out
                  </button>
                )}
              </div>
            ) : null}
          </div>
          ) : (
            <div className="skeleton-input tn-skel" />
          )}
        </div>
      </header>

      <main className="dashboard-content-area" id="main">
        <div key={`${section}/${tab}`} data-s={section}>
          <div className="sec-sticker" aria-hidden="true">
            <Icon name={section} />
          </div>
          {sectionDef.tabs.length > 1 ? (
            <nav className="sub-tabs" aria-label={`${sectionDef.label} tabs`}>
              {sectionDef.tabs.map((t) => (
                <Link
                  key={t.id}
                  to={sectionPath(username, `${section}/${t.id}`)}
                  className={tab === t.id ? "sub-tab active" : "sub-tab"}
                  aria-current={tab === t.id ? "page" : undefined}
                >
                  {t.label}
                </Link>
              ))}
            </nav>
          ) : null}
          {section === "overview" && tab === "overview" ? (
            <Overview username={username} />
          ) : (
            <Suspense fallback={<div className="skeleton-card" style={{ height: 320 }} />}>
              {(() => {
                const Active =
                  tabComponents[`${section}/${tab}`] ?? tabComponents["wrapped/wrapped"];
                return Active ? <Active key={`${section}/${tab}`} username={username} /> : null;
              })()}
            </Suspense>
          )}
        </div>
      </main>

      <nav className="mobile-tabs" aria-label="Sections">
        {SECTIONS.map((sec) => (
          <Link
            key={sec.id}
            to={sectionPath(username, sec.id)}
            className={section === sec.id ? "mobile-tab active" : "mobile-tab"}
          >
            <Icon name={sec.id} />
            {sec.label}
          </Link>
        ))}
      </nav>

      <Suspense fallback={null}>
        {modal ? <InfoModal /> : null}
        {palette ? (
          <CommandPalette
            onClose={() => setPalette(false)}
            onGo={go}
            onOpen={(type, name) => openModal(type, name)}
          />
        ) : null}
      </Suspense>
    </div>
  );
}
