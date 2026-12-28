import { useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { Mascot } from "./Icons";
import { checkAuth, clearAuth, peekAuthUser } from "../lib/auth";

interface ProtectedRouteProps {
  children: React.ReactNode;
}

export default function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { username } = useParams<{ username: string }>();
  const devBypass = import.meta.env.VITE_DEV_BYPASS_USER;
  const [allowedUsername, setAllowedUsername] = useState<string | null>(
    () => devBypass || peekAuthUser(),
  );
  const [authState, setAuthState] = useState<"loading" | "authenticated" | "unauthenticated">(
    allowedUsername ? "authenticated" : "loading",
  );

  useEffect(() => {
    if (devBypass) return;
    let alive = true;
    checkAuth()
      .then((data) => {
        if (!alive) return;
        if (data.authenticated && data.lastfmUsername) {
          setAllowedUsername(data.lastfmUsername);
          setAuthState("authenticated");
        } else {
          setAuthState("unauthenticated");
        }
      })
      .catch(() => {
        if (!alive || peekAuthUser()) return;
        clearAuth();
        setAuthState("unauthenticated");
      });
    return () => {
      alive = false;
    };
  }, [devBypass]);

  if (authState === "loading") {
    return (
      <div className="auth-load" role="status" aria-label="Loading">
        <Mascot className="mascot--load" />
      </div>
    );
  }

  if (authState === "unauthenticated") {
    return <Navigate to="/" replace />;
  }

  if (username && allowedUsername && username.toLowerCase() !== allowedUsername.toLowerCase()) {
    return <Navigate to={`/user/${allowedUsername}`} replace />;
  }

  return <>{children}</>;
}
