import { useSyncExternalStore } from 'react';

/**
 * Pop a call out of the page: a small window that stays on top of other windows (Chrome and
 * Edge: Document Picture-in-Picture, with our own buttons). Elsewhere, the other side's
 * video goes picture-in-picture (no buttons), or it says it can't.
 */
type DocPip = {
    requestWindow(opts: { width: number; height: number }): Promise<Window>;
    window: Window | null;
};

let win: Window | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function canPopOut(): boolean {
    return (
        typeof window !== 'undefined' &&
        ('documentPictureInPicture' in window ||
            (typeof document !== 'undefined' &&
                'pictureInPictureEnabled' in document &&
                document.pictureInPictureEnabled))
    );
}

function copyStyles(to: Document) {
    for (const sheet of Array.from(document.styleSheets)) {
        try {
            const style = to.createElement('style');
            style.textContent = Array.from(sheet.cssRules)
                .map((r) => r.cssText)
                .join('\n');
            to.head.appendChild(style);
        } catch {
            if (sheet.href) {
                const link = to.createElement('link');
                link.rel = 'stylesheet';
                link.href = sheet.href;
                to.head.appendChild(link);
            }
        }
    }

    to.documentElement.className = document.documentElement.className;
    to.body.className = 'bg-neutral-950 text-white antialiased';
}

/** Open the pop-out. Returns 'window' (our own), 'video' (the browser's) or 'none'. */
export async function popOut(): Promise<'window' | 'video' | 'none'> {
    const dpip = (window as unknown as { documentPictureInPicture?: DocPip })
        .documentPictureInPicture;

    if (dpip) {
        try {
            const w = await dpip.requestWindow({ width: 340, height: 460 });
            copyStyles(w.document);
            w.document.title = 'Call';
            w.addEventListener('pagehide', () => {
                win = null;
                emit();
            });
            win = w;
            emit();

            return 'window';
        } catch {
            // fall through to the video's own picture-in-picture
        }
    }

    const video = document.querySelector<HTMLVideoElement>(
        'video[data-remote-video]',
    );

    if (video && document.pictureInPictureEnabled && video.srcObject) {
        try {
            await video.requestPictureInPicture();

            return 'video';
        } catch {
            return 'none';
        }
    }

    return 'none';
}

export function closePopOut() {
    win?.close();
    win = null;
    emit();
}

export function usePopOutWindow(): Window | null {
    return useSyncExternalStore(
        (l) => {
            listeners.add(l);

            return () => listeners.delete(l);
        },
        () => win,
        () => null,
    );
}
