"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog } from "@/shared/ui/Dialog";
import { useSession } from "../session";

const HEARTBEAT_MS = 5 * 60 * 1000;
const WARN_BEFORE_MS = 2 * 60 * 1000;
const TICK_MS = 15_000;

export function SessionIdleGuard() {
    const { user, idleExpiresAt, refreshSession } = useSession();
    const [warnOpen, setWarnOpen] = useState(false);
    const [continuing, setContinuing] = useState(false);
    const confirmRef = useRef<HTMLButtonElement | null>(null);
    const refreshing = useRef(false);

    useEffect(() => {
        if (!user) {
            setWarnOpen(false);
            return;
        }

        async function beat() {
            if (document.visibilityState !== "visible") return;
            if (refreshing.current) return;
            refreshing.current = true;
            try {
                const ok = await refreshSession();
                if (!ok) setWarnOpen(false);
            } finally {
                refreshing.current = false;
            }
        }

        // Defer the first beat so it does not race the post-login cookie / me call.
        const first = window.setTimeout(() => void beat(), 2_000);
        const id = window.setInterval(() => void beat(), HEARTBEAT_MS);

        function onVisibility() {
            if (document.visibilityState === "visible") void beat();
        }
        document.addEventListener("visibilitychange", onVisibility);

        return () => {
            window.clearTimeout(first);
            window.clearInterval(id);
            document.removeEventListener("visibilitychange", onVisibility);
        };
    }, [user, refreshSession]);

    useEffect(() => {
        if (!user || !idleExpiresAt) {
            setWarnOpen(false);
            return;
        }

        function checkWarn() {
            const ends = Date.parse(idleExpiresAt!);
            if (!Number.isFinite(ends)) return;
            const msLeft = ends - Date.now();
            if (msLeft <= 0) {
                setWarnOpen(false);
                void refreshSession();
                return;
            }
            if (msLeft <= WARN_BEFORE_MS) setWarnOpen(true);
            else setWarnOpen(false);
        }

        checkWarn();
        const id = window.setInterval(checkWarn, TICK_MS);
        return () => window.clearInterval(id);
    }, [user, idleExpiresAt, refreshSession]);

    async function onContinue() {
        setContinuing(true);
        try {
            const ok = await refreshSession();
            if (ok) setWarnOpen(false);
        } finally {
            setContinuing(false);
        }
    }

    if (!user) return null;

    return warnOpen ? (
        <Dialog
            title="Session ending soon"
            description="You have been inactive. Continue to stay signed in, or you will be signed out in about two minutes."
            onClose={() => setWarnOpen(false)}
            dismissible={!continuing}
            initialFocusRef={confirmRef}
        >
            <div className="mt-5 flex flex-col gap-2">
                <button
                    ref={confirmRef}
                    type="button"
                    className="btn btn-primary btn-sm min-h-11"
                    disabled={continuing}
                    onClick={() => void onContinue()}
                >
                    {continuing ? "Continuing..." : "Continue"}
                </button>
            </div>
        </Dialog>
    ) : null;
}