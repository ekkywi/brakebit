"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  fetchAuthMe,
  type AuthMeResult,
  type AuthUser,
} from "./api";

type SessionValue = {
  user: AuthUser | null;
  loading: boolean;
  idleExpiresAt: string | null;
  sessionExpiresAt: string | null;
  setUser: (user: AuthUser | null) => void;
  refreshSession: () => Promise<boolean>;
};

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [idleExpiresAt, setIdleExpiresAt] = useState<string | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(
    null,
  );

  const applyMe = useCallback((result: AuthMeResult | null) => {
    if (!result) {
      setUserState(null);
      setIdleExpiresAt(null);
      setSessionExpiresAt(null);
      return;
    }
    setUserState(result.user);
    setIdleExpiresAt(result.idleExpiresAt || null);
    setSessionExpiresAt(result.sessionExpiresAt || null);
  }, []);

  const setUser = useCallback((next: AuthUser | null) => {
    setUserState(next);
    if (!next) {
      setIdleExpiresAt(null);
      setSessionExpiresAt(null);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const result = await fetchAuthMe();
      // null means 401 / no session — clear. Keep the user on transient failures.
      if (result === null) {
        applyMe(null);
        return false;
      }
      applyMe(result);
      return true;
    } catch {
      return false;
    }
  }, [applyMe]);

  useEffect(() => {
    let cancelled = false;

    fetchAuthMe()
      .then((result) => {
        if (!cancelled) applyMe(result);
      })
      .catch(() => {
        // Initial load: leave signed out only after a hard failure; do not
        // invent a user. Network errors here still clear the loading gate.
        if (!cancelled) applyMe(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [applyMe]);

  const value = useMemo(
    () => ({
      user,
      loading,
      idleExpiresAt,
      sessionExpiresAt,
      setUser,
      refreshSession,
    }),
    [
      user,
      loading,
      idleExpiresAt,
      sessionExpiresAt,
      setUser,
      refreshSession,
    ],
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error("useSession must be used inside SessionProvider");
  }
  return value;
}