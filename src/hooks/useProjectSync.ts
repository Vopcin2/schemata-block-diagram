import { useEffect, useRef } from 'react';
import { diagramStore, parseDocument } from '../engine';

interface ApiDiagramPayload {
  ok: boolean;
  project?: string | null;
  version?: number;
  syncEnabled?: boolean;
  document?: unknown;
}

interface ApiHealthPayload {
  ok: boolean;
  version?: number;
  project?: string | null;
}

/**
 * Connects Schemata to a local server.mjs project instance (/api/diagram) when available.
 * Silently disables itself on pure static deployments (Nginx, Netlify, Vercel, etc.).
 */
export function useProjectSync(onNotify?: (message: string, kind?: 'info' | 'success' | 'error') => void) {
  const versionRef = useRef<number>(0);
  const syncEnabledRef = useRef<boolean>(false);
  const applyingRemoteRef = useRef<boolean>(false);
  const lastSerializedRef = useRef<string>('');
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    let pollId: number | null = null;

    const applyRemote = async (notify: boolean) => {
      try {
        const res = await fetch('/api/doc', { cache: 'no-store' });
        if (!res.ok) return false;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return false;
        const data = (await res.json()) as ApiDiagramPayload;
        if (!data || !data.ok) return false;

        if (data.project) {
          document.title = `${data.project} — Schemata`;
        }
        syncEnabledRef.current = Boolean(data.syncEnabled);
        if (typeof data.version === 'number') {
          versionRef.current = data.version;
        }

        if (data.document && typeof data.document === 'object') {
          const raw = JSON.stringify(data.document);
          if (raw !== lastSerializedRef.current) {
            const parsed = parseDocument(raw);
            if (parsed.ok && !cancelled) {
              applyingRemoteRef.current = true;
              lastSerializedRef.current = raw;
              diagramStore.importDocument(parsed.document);
              window.setTimeout(() => {
                applyingRemoteRef.current = false;
              }, 80);
              if (notify && onNotify) {
                onNotify(`Synced "${parsed.document.name}"`, 'info');
              }
            }
          }
        }
        return true;
      } catch {
        return false;
      }
    };

    const init = async () => {
      const connected = await applyRemote(false);
      if (!connected || cancelled || !syncEnabledRef.current) return;

      pollId = window.setInterval(async () => {
        if (cancelled || applyingRemoteRef.current) return;
        try {
          const res = await fetch('/api/health', { cache: 'no-store' });
          if (!res.ok) return;
          const health = (await res.json()) as ApiHealthPayload;
          if (
            health?.ok &&
            typeof health.version === 'number' &&
            health.version > versionRef.current
          ) {
            await applyRemote(true);
          }
        } catch {
          // ignore transient poll errors
        }
      }, 1500);
    };

    void init();

    const unsubscribe = diagramStore.subscribe(() => {
      if (!syncEnabledRef.current || applyingRemoteRef.current) return;
      const doc = diagramStore.getState().document;
      const serialized = JSON.stringify(doc);
      if (serialized === lastSerializedRef.current) return;

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(async () => {
        if (cancelled || applyingRemoteRef.current) return;
        lastSerializedRef.current = serialized;
        try {
          const res = await fetch('/api/doc', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: serialized,
          });
          if (res.ok) {
            const out = (await res.json()) as { ok?: boolean; version?: number };
            if (out?.ok && typeof out.version === 'number') {
              versionRef.current = out.version;
            }
          }
        } catch {
          // ignore offline write failure; localStorage still persists
        }
      }, 450);
    });

    return () => {
      cancelled = true;
      unsubscribe();
      if (pollId !== null) window.clearInterval(pollId);
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, [onNotify]);
}
