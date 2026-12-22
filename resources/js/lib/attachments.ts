/**
 * Voice notes and files in chats, end-to-end encrypted. The device encrypts the file with a
 * new random key; the key (with the name, type and size) goes inside the normal encrypted
 * message, so the server only ever keeps scrambled bytes it can't open.
 *
 * Safety for the people receiving files:
 * - only plain photo types (JPEG, PNG, WebP, GIF) are shown in the chat, as a small preview
 *   the sender's device re-drew (it can't carry anything hidden);
 * - everything else is only ever downloaded, never opened in the app;
 * - programs and scripts (.exe, .apk, .bat, .js, .html, .svg…) can't be sent, and if one
 *   arrives anyway it comes with a warning.
 */
import { xsrf } from '@/lib/e2e';

export type AttachmentPayload = {
    v: 1;
    att: 'voice' | 'file';
    key: string;
    iv: string;
    mime: string;
    size: number;
    name?: string;
    seconds?: number;
    /** Voice notes: loudness bars (0–1). */
    peaks?: number[];
    /** Photos: small JPEG preview (data URL) and the original size. */
    thumb?: string;
    w?: number;
    h?: number;
};

export const MAX_FILE_BYTES = 48 * 1024 * 1024;

/** Photo types shown in the chat. (Not SVG: it can carry scripts.) */
export const SAFE_IMAGES = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
];

/** Video types played in the chat (in the app's own player, never downloaded). */
export const SAFE_VIDEOS = ['video/mp4', 'video/webm', 'video/quicktime'];

/** Programs and scripts: they could harm a colleague's computer or phone. */
const RISKY = new Set([
    'exe',
    'msi',
    'msix',
    'msp',
    'bat',
    'cmd',
    'com',
    'scr',
    'pif',
    'cpl',
    'msc',
    'reg',
    'lnk',
    'inf',
    'ps1',
    'psm1',
    'vbs',
    'vbe',
    'js',
    'jse',
    'wsf',
    'wsh',
    'hta',
    'jar',
    'apk',
    'aab',
    'xapk',
    'dll',
    'sys',
    'sh',
    'bash',
    'zsh',
    'command',
    'app',
    'dmg',
    'pkg',
    'deb',
    'rpm',
    'run',
    'bin',
    'elf',
    'html',
    'htm',
    'xhtml',
    'shtml',
    'svg',
    'svgz',
    'xml',
    'xsl',
    'php',
    'phtml',
    'py',
    'pyw',
    'pl',
    'rb',
    'cgi',
    'docm',
    'xlsm',
    'pptm',
    'dotm',
    'xltm',
    'potm',
    'xlam',
    'ppam',
    'iso',
    'img',
    'vhd',
    'vhdx',
    'url',
    'website',
    'appref-ms',
    'application',
    'gadget',
    'scf',
    'chm',
    'library-ms',
]);

export function extensionOf(name: string): string {
    const m = /\.([a-z0-9-]{1,12})$/i.exec(name.trim());

    return m ? m[1].toLowerCase() : '';
}

export function isRisky(name: string): boolean {
    // Also "invoice.pdf.exe" style names: every extension counts.
    return name
        .toLowerCase()
        .split('.')
        .slice(1)
        .some((part) => RISKY.has(part.trim()));
}

/** A name that's safe to show and save: no folders, control characters or odd lengths. */
export function safeName(name: string | undefined): string {
    const clean = (name ?? 'file')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '') // incl. right-to-left tricks
        .replace(/[\\/:*?"<>|]/g, '_')
        .replace(/^\.+/, '')
        .trim()
        .slice(0, 120);

    return clean || 'file';
}

export function sizeLabel(bytes: number): string {
    if (bytes < 1024) {
        return `${bytes} B`;
    }

    if (bytes < 1024 * 1024) {
        return `${Math.round(bytes / 1024)} KB`;
    }

    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const b64 = (b: ArrayBuffer | Uint8Array) =>
    btoa(
        String.fromCharCode(
            ...new Uint8Array(b instanceof ArrayBuffer ? b : b.buffer),
        ),
    );
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Encrypt a file on this device: the scrambled file, plus its key. */
export async function encryptFile(
    file: Blob,
): Promise<{ blob: Blob; key: string; iv: string }> {
    const key = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt'],
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        await file.arrayBuffer(),
    );

    return {
        blob: new Blob([ct], { type: 'application/octet-stream' }),
        key: b64(await crypto.subtle.exportKey('raw', key)),
        iv: b64(iv),
    };
}

export function parsePayload(
    text: string | null | undefined,
): AttachmentPayload | null {
    if (!text || !text.startsWith('{')) {
        return null;
    }

    try {
        const p = JSON.parse(text) as AttachmentPayload;

        return p &&
            p.v === 1 &&
            (p.att === 'voice' || p.att === 'file') &&
            p.key &&
            p.iv
            ? p
            : null;
    } catch {
        return null;
    }
}

/** What it is, in words (reply previews, copy…). */
export function attachmentLabel(p: AttachmentPayload): string {
    if (p.att === 'voice') {
        return '🎤 Voice message';
    }

    if (p.thumb && SAFE_VIDEOS.includes(p.mime)) {
        return '🎬 Video';
    }

    if (p.thumb && SAFE_IMAGES.includes(p.mime)) {
        return '📷 Photo';
    }

    return `📎 ${safeName(p.name)}`;
}

/** The type a decrypted file is given here: only safe types keep theirs. */
function safeType(p: AttachmentPayload): string {
    if (p.att === 'voice') {
        return /^audio\/[a-z0-9.+-]+(;.*)?$/i.test(p.mime)
            ? p.mime
            : 'audio/webm';
    }

    return SAFE_IMAGES.includes(p.mime) || SAFE_VIDEOS.includes(p.mime)
        ? p.mime
        : 'application/octet-stream';
}

const cache = new Map<string, Promise<Blob>>();

/** Files sent from this device, before the server knew them. */
export function rememberLocal(key: string, blob: Blob) {
    cache.set(key, Promise.resolve(blob));
}

/** Fetch the scrambled file and decrypt it here. */
export function openAttachment(
    conversationId: number,
    messageId: number,
    p: AttachmentPayload,
    localKey?: string | null,
): Promise<Blob> {
    const id = `${conversationId}:${messageId}`;
    const local = localKey ? cache.get(localKey) : undefined;

    if (local) {
        return local;
    }

    let hit = cache.get(id);

    if (!hit) {
        hit = (async () => {
            const res = await fetch(
                `/chat/${conversationId}/attachments/${messageId}`,
                {
                    credentials: 'same-origin',
                },
            );

            if (!res.ok) {
                throw new Error(
                    res.status === 404
                        ? 'This file is no longer available.'
                        : 'Couldn’t load the file.',
                );
            }

            const key = await crypto.subtle.importKey(
                'raw',
                unb64(p.key),
                'AES-GCM',
                false,
                ['decrypt'],
            );
            const plain = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: unb64(p.iv) },
                key,
                await res.arrayBuffer(),
            );

            return new Blob([plain], { type: safeType(p) });
        })();
        cache.set(id, hit);
        hit.catch(() => cache.delete(id));
    }

    return hit;
}

/** Save a file (never opened here: downloaded as plain bytes under its own name). */
type FileSaverApi = {
    save(o: {
        name: string;
        mime: string;
        data: string;
    }): Promise<{ uri: string; name: string }>;
    open(o: { uri: string; mime: string }): Promise<void>;
};

/** The Android app (1.3.2+) saves files to Downloads itself; the WebView can't save blob: links. */
async function nativeSaver(): Promise<{ api: FileSaverApi } | null> {
    try {
        const { Capacitor, registerPlugin } = await import('@capacitor/core');

        return Capacitor.isNativePlatform() &&
            Capacitor.isPluginAvailable('FileSaver')
            ? { api: registerPlugin<FileSaverApi>('FileSaver') }
            : null;
    } catch {
        return null;
    }
}

function toBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () =>
            resolve(
                typeof r.result === 'string'
                    ? (r.result.split(',')[1] ?? '')
                    : '',
            );
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
    });
}

/**
 * Save a decrypted file. In the Android app: into Downloads/Remmo, then offer to open it.
 * In a browser: a normal download.
 */
export async function saveBlob(blob: Blob, name: string, mime?: string) {
    const native = await nativeSaver();

    if (native) {
        const type = mime || blob.type || 'application/octet-stream';
        const saved = await native.api.save({
            name: safeName(name),
            mime: type,
            data: await toBase64(blob),
        });
        const { toast } = await import('sonner');
        toast.success(`Saved to Downloads: ${saved.name}`, {
            action: {
                label: 'Open',
                onClick: () =>
                    void native.api
                        .open({ uri: saved.uri, mime: type })
                        .catch(() =>
                            toast.error('No app on this phone can open it.'),
                        ),
            },
        });

        return;
    }

    const url = URL.createObjectURL(
        new Blob([blob], { type: 'application/octet-stream' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName(name);
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * A photo's small preview, re-drawn on this device (a plain JPEG: anything hidden in the
 * original doesn't survive). Only for real photo types; null if it can't be read.
 */
export async function makeThumb(
    file: File,
): Promise<{ thumb: string; w: number; h: number } | null> {
    if (!SAFE_IMAGES.includes(file.type)) {
        return null;
    }

    try {
        const bmp = await createImageBitmap(file);
        const scale = Math.min(1, 360 / Math.max(bmp.width, bmp.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bmp.width * scale));
        canvas.height = Math.max(1, Math.round(bmp.height * scale));
        canvas
            .getContext('2d')
            ?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
        const out = {
            thumb: canvas.toDataURL('image/jpeg', 0.72),
            w: bmp.width,
            h: bmp.height,
        };
        bmp.close();

        return out;
    } catch {
        return null; // not really a picture
    }
}

/**
 * A video's preview: one frame and its length, taken on this device (a plain JPEG). Null if
 * this device can't play it (then it's sent as a plain file).
 */
export function makeVideoThumb(
    file: File,
): Promise<{ thumb: string; w: number; h: number; seconds: number } | null> {
    if (!SAFE_VIDEOS.includes(file.type)) {
        return Promise.resolve(null);
    }

    return new Promise((resolve) => {
        const url = URL.createObjectURL(file);
        const v = document.createElement('video');
        let done = false;
        let timer = 0;
        const finish = (
            out: {
                thumb: string;
                w: number;
                h: number;
                seconds: number;
            } | null,
        ) => {
            if (done) {
                return;
            }

            done = true;
            window.clearTimeout(timer);
            v.removeAttribute('src');
            v.load();
            URL.revokeObjectURL(url);
            resolve(out);
        };
        timer = window.setTimeout(() => finish(null), 10_000);

        v.muted = true;
        v.playsInline = true;
        v.preload = 'auto';
        v.onerror = () => finish(null);
        v.onloadedmetadata = () => {
            v.currentTime = Math.min(1, (v.duration || 0) / 4);
        };
        v.onseeked = () => {
            try {
                const scale = Math.min(
                    1,
                    360 / Math.max(v.videoWidth, v.videoHeight, 1),
                );
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(v.videoWidth * scale));
                canvas.height = Math.max(1, Math.round(v.videoHeight * scale));
                canvas
                    .getContext('2d')
                    ?.drawImage(v, 0, 0, canvas.width, canvas.height);
                finish({
                    thumb: canvas.toDataURL('image/jpeg', 0.72),
                    w: v.videoWidth,
                    h: v.videoHeight,
                    seconds: Math.round(v.duration || 0),
                });
            } catch {
                finish(null);
            }
        };
        v.src = url;
    });
}

/** Upload the encrypted file with its encrypted message. */
export async function uploadAttachment(
    conversationId: number,
    form: {
        kind: 'voice' | 'file';
        blob: Blob;
        cipher: unknown;
        clientId: string;
        replyToId: number | null;
    },
): Promise<Record<string, unknown>> {
    const fd = new FormData();
    fd.append('kind', form.kind);
    fd.append('blob', form.blob, 'encrypted.bin');
    fd.append('cipher', JSON.stringify(form.cipher));
    fd.append('client_id', form.clientId);

    if (form.replyToId) {
        fd.append('reply_to_id', String(form.replyToId));
    }

    const res = await fetch(`/chat/${conversationId}/attachments`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
            Accept: 'application/json',
            'X-XSRF-TOKEN': xsrf(),
            'X-Requested-With': 'XMLHttpRequest',
        },
        body: fd,
    });

    if (!res.ok) {
        let message = 'Not sent.';

        try {
            const j = (await res.json()) as {
                message?: string;
                errors?: Record<string, string[]>;
            };
            message =
                Object.values(j.errors ?? {})[0]?.[0] ?? j.message ?? message;
        } catch {
            // keep it
        }

        throw new Error(
            res.status === 413
                ? 'That file is too big (48 MB at most).'
                : message,
        );
    }

    return ((await res.json()) as { message: Record<string, unknown> }).message;
}
