import { usePage } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import {
    DRAFTS_CHANGED,
    draftText,
    draftsSupported,
    getDraft,
    listDrafts,
} from '@/lib/drafts';
import type { Draft } from '@/lib/drafts';

/**
 * For a form that can be saved as an offline draft: the signed-in person's id, and — when
 * the page was opened from the Drafts list (?draft=…) — that draft, to fill the form again.
 */
export function useDraft(onOpen: (fields: Record<string, unknown>) => void): {
    userId: number;
    draftId: string | null;
    reopened: Draft | null;
} {
    const userId =
        (usePage().props as { auth?: { user?: { id: number } } }).auth?.user
            ?.id ?? 0;
    const [reopened, setReopened] = useState<Draft | null>(null);
    const draftId =
        typeof window !== 'undefined'
            ? new URLSearchParams(window.location.search).get('draft')
            : null;

    useEffect(() => {
        if (!draftId) {
            return;
        }

        void getDraft(draftId)
            .then((d) => {
                if (d && d.userId === userId) {
                    setReopened(d);
                    onOpen(d.form);
                }
            })
            .catch(() => undefined);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [draftId]);

    return { userId, draftId: reopened ? draftId : null, reopened };
}

/** This person's drafts on this device, kept up to date. */
export function useDraftList(userId: number): Draft[] {
    const [drafts, setDrafts] = useState<Draft[]>([]);

    useEffect(() => {
        if (!userId || !draftsSupported()) {
            return;
        }

        const load = () =>
            void listDrafts(userId)
                .then(setDrafts)
                .catch(() => undefined);
        load();
        window.addEventListener(DRAFTS_CHANGED, load);

        return () => window.removeEventListener(DRAFTS_CHANGED, load);
    }, [userId]);

    return drafts;
}

/** Units of an item already in waiting sale or rental drafts (not yet sent). */
export function unitsInDrafts(
    drafts: Draft[],
    kind: 'sale' | 'rental',
    itemId: string | number,
    exceptDraftId?: string | null,
): { units: number; titles: string[] } {
    const mine = drafts.filter(
        (d) =>
            d.kind === kind &&
            d.id !== exceptDraftId &&
            draftText(d.payload.item_id) === String(itemId),
    );

    return {
        units: mine.reduce((n, d) => n + (Number(d.payload.quantity) || 0), 0),
        titles: mine.map((d) => d.title),
    };
}
