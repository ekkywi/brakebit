import { apiRequest } from "@/shared/api/client";

export type AuthSessionItem = {
  id: string;
  current: boolean;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  userAgent: string | null;
  approxCity: string | null;
  approxCountry: string | null;
};

export async function fetchAuthSessions(): Promise<AuthSessionItem[]> {
  const body = await apiRequest<{ sessions?: AuthSessionItem[] }>(
    "/auth/sessions",
    { fallbackError: "Failed to load sessions" },
  );
  return Array.isArray(body.sessions) ? body.sessions : [];
}

export async function revokeAuthSession(sessionId: string): Promise<void> {
  await apiRequest<{ ok?: boolean }>(`/auth/sessions/${sessionId}`, {
    method: "DELETE",
    fallbackError: "Failed to revoke session",
  });
}

export async function revokeOtherAuthSessions(): Promise<number> {
  const body = await apiRequest<{ revoked?: number }>(
    "/auth/sessions/revoke-others",
    {
      method: "POST",
      fallbackError: "Failed to sign out other devices",
    },
  );
  return typeof body.revoked === "number" ? body.revoked : 0;
}
