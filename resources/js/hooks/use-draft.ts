import { usePage } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { getDraft } from '@/lib/drafts';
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
