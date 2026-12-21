/**
 * Offline drafts: a sale, rental or new item saved on this phone/computer when there's no
 * connection, and sent by itself once there is. Kept in IndexedDB (photos included).
 *
 * Each draft carries its own id, sent as X-Draft-Id; the server ignores an id it has already
 * accepted, so a draft whose answer got lost on the way is never recorded twice.
 */

export type DraftKind = 'sale' | 'rental' | 'item';

export type DraftStatus = 'waiting' | 'sending' | 'needs_fix' | 'signed_out';

export type Draft = {
    id: string;
    kind: DraftKind;
    title: string;
    url: string; // where it's posted
    payload: Record<string, unknown>; // exactly what the form would have sent (Files allowed)
    form: Record<string, unknown>; // the form's fields, to reopen it
    userId: number;
    createdAt: string;
    status: DraftStatus;
    errors?: Record<string, string>;
    message?: string;
};

const DB = 'remmo-inventory';
const STORE = 'drafts';
export const DRAFTS_CHANGED = 'inventory:drafts-changed';

function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB, 1);
        req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains(STORE)) {
                req.result.createObjectStore(STORE, { keyPath: 'id' });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB failed'));
    });
}

async function tx<T>(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
    const db = await open();

    return new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        t.oncomplete = () => {
            db.close();
            resolve(req.result);
        };
        t.onerror = () => {
            db.close();
            reject(t.error ?? new Error('IndexedDB failed'));
        };
    });
}

function changed() {
    window.dispatchEvent(new Event(DRAFTS_CHANGED));
}

export function draftsSupported(): boolean {
    return typeof window !== 'undefined' && 'indexedDB' in window;
}

export async function listDrafts(userId?: number): Promise<Draft[]> {
    if (!draftsSupported()) {
        return [];
    }

    const all = await tx<Draft[]>(
        'readonly',
        (s) => s.getAll() as IDBRequest<Draft[]>,
    );

    return all
        .filter((d) => userId === undefined || d.userId === userId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getDraft(id: string): Promise<Draft | undefined> {
    return tx<Draft | undefined>(
        'readonly',
        (s) => s.get(id) as IDBRequest<Draft | undefined>,
    );
}

export async function saveDraft(
    draft: Omit<Draft, 'id' | 'createdAt' | 'status'> & { id?: string },
): Promise<Draft> {
    const full: Draft = {
        ...draft,
        id: draft.id ?? crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        status: 'waiting',
    };
    await tx('readwrite', (s) => s.put(full));
    changed();

    return full;
}

async function update(draft: Draft) {
    await tx('readwrite', (s) => s.put(draft));
    changed();
}

export async function deleteDraft(id: string) {
    await tx('readwrite', (s) => s.delete(id));
    changed();
}

/** Like Inertia's FormData: nested keys as a[b][0], booleans as 1/0, files as files. */
export function toFormData(
    data: Record<string, unknown>,
    form = new FormData(),
    prefix = '',
): FormData {
    for (const [key, value] of Object.entries(data)) {
        const name = prefix ? `${prefix}[${key}]` : key;

        if (value === undefined) {
            continue;
        } else if (value === null) {
            form.append(name, '');
        } else if (value instanceof Blob) {
            form.append(name, value);
        } else if (Array.isArray(value)) {
            value.forEach((v, i) =>
                toFormData({ [i]: v } as Record<string, unknown>, form, name),
            );
        } else if (typeof value === 'object') {
            toFormData(value as Record<string, unknown>, form, name);
        } else if (typeof value === 'boolean') {
            form.append(name, value ? '1' : '0');
        } else {
            form.append(name, String(value as string | number));
        }
    }

    return form;
}

function xsrfToken(): string {
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);

    return match ? decodeURIComponent(match[1]) : '';
}

/** Turn Laravel's 422 answer into { field: first message }. */
function firstErrors(json: unknown): Record<string, string> {
    const errors =
        (json as { errors?: Record<string, string[]> })?.errors ?? {};

    return Object.fromEntries(
        Object.entries(errors).map(([k, v]) => [k, v[0] ?? 'Not valid']),
    );
}

let sending = false;

/**
 * Send waiting drafts, oldest first. Stops at the first connection problem (try again
 * later). Returns what was sent, and what the server refused (with why).
 */
export async function sendDrafts(
    userId: number,
): Promise<{ sent: string[]; refused: { title: string; reason: string }[] }> {
    const sent: string[] = [];
    const refused: { title: string; reason: string }[] = [];

    if (sending || !draftsSupported() || !navigator.onLine) {
        return { sent, refused };
    }

    sending = true;

    try {
        const drafts = (await listDrafts(userId)).filter(
            (d) =>
                d.status === 'waiting' ||
                d.status === 'sending' ||
                d.status === 'signed_out',
        );

        for (const draft of drafts) {
            await update({ ...draft, status: 'sending' });
            let res: Response;

            try {
                res = await fetch(draft.url, {
                    method: 'POST',
                    body: toFormData(draft.payload),
                    credentials: 'same-origin',
                    redirect: 'manual', // a redirect = saved; no need to load the next page
                    headers: {
                        Accept: 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                        'X-XSRF-TOKEN': xsrfToken(),
                        'X-Draft-Id': draft.id,
                    },
                });
            } catch {
                await update({ ...draft, status: 'waiting' });
                break; // no connection after all: try again later
            }

            if (res.type === 'opaqueredirect' || res.ok) {
                await deleteDraft(draft.id);
                sent.push(draft.title);
            } else if (res.status === 422) {
                // E.g. someone sold or rented the last one while this was waiting.
                const errors = firstErrors(await res.json().catch(() => null));
                await update({
                    ...draft,
                    status: 'needs_fix',
                    errors,
                    message:
                        'The server didn’t accept it. Open it to change it, or delete it.',
                });
                refused.push({
                    title: draft.title,
                    reason: Object.values(errors)[0] ?? 'Not accepted.',
                });
            } else if (res.status === 401 || res.status === 419) {
                await update({
                    ...draft,
                    status: 'signed_out',
                    message:
                        'Signed out or the page is old. It sends after you reload or sign in again.',
                });
                break;
            } else {
                await update({
                    ...draft,
                    status: 'waiting',
                    message: `The server answered ${res.status}. Trying again later.`,
                });
                break;
            }
        }
    } finally {
        sending = false;
    }

    return { sent, refused };
}

/**
 * The connection dropped while a form was sending: Inertia's own "no connection" toast is
 * skipped because the form saved a draft and says so itself.
 */
let quietUntil = 0;

export function quietNetworkError() {
    quietUntil = Date.now() + 3000;
}

export function networkErrorIsQuiet(): boolean {
    return Date.now() < quietUntil;
}

/** True while a form that can fall back to a draft is sending. */
let draftableVisits = 0;

export function draftableVisitPending(): boolean {
    return draftableVisits > 0;
}

type DraftableForm = {
    transform: (cb: (data: never) => Record<string, unknown>) => void;
    post: (url: string, options?: Record<string, unknown>) => void;
};

/**
 * Send a form, or keep it as a draft when there's no connection (before sending, or if the
 * connection drops while sending). `onDrafted` runs once it's safely saved.
 */
export function sendOrDraft({
    form,
    url,
    payload,
    kind,
    title,
    userId,
    fields,
    draftId,
    options = {},
    onDrafted,
}: {
    form: DraftableForm;
    url: string;
    payload: Record<string, unknown>;
    kind: DraftKind;
    title: string;
    userId: number;
    fields: Record<string, unknown>;
    draftId?: string | null;
    options?: Record<string, unknown> & { onSuccess?: (...a: never[]) => void };
    onDrafted: (draft: Draft) => void;
}) {
    const keep = async () => {
        if (draftId) {
            await deleteDraft(draftId).catch(() => undefined);
        }

        const draft = await saveDraft({
            kind,
            title,
            url,
            payload,
            form: fields,
            userId,
        });
        onDrafted(draft);
    };

    if (draftsSupported() && !navigator.onLine) {
        void keep();

        return;
    }

    draftableVisits++;
    form.transform(() => payload);
    form.post(url, {
        ...options,
        onNetworkError: () => {
            if (draftsSupported()) {
                void keep();

                return false;
            }
        },
        onSuccess: (...args: never[]) => {
            if (draftId) {
                void deleteDraft(draftId).catch(() => undefined);
            }

            options.onSuccess?.(...args);
        },
        onFinish: () => {
            draftableVisits = Math.max(0, draftableVisits - 1);
        },
    });
}

/**
 * Settle a refused draft another way, e.g. add its stock to the item that already has its
 * barcode, or save it without the barcode. The draft is removed once the server accepts it.
 * Returns null when it worked, otherwise why not.
 */
export async function resolveDraft(
    draft: Draft,
    url: string,
    payload: Record<string, unknown>,
): Promise<string | null> {
    let res: Response;

    try {
        res = await fetch(url, {
            method: 'POST',
            body: toFormData(payload),
            credentials: 'same-origin',
            redirect: 'manual',
            headers: {
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
                // A new id: this is a different request from the refused one.
                'X-Draft-Id': crypto.randomUUID(),
            },
        });
    } catch {
        return 'No connection. Try again when you’re online.';
    }

    if (res.type === 'opaqueredirect' || res.ok) {
        await deleteDraft(draft.id);

        return null;
    }

    if (res.status === 422) {
        const errors = firstErrors(await res.json().catch(() => null));
        await update({ ...draft, errors });

        return Object.values(errors)[0] ?? 'Not accepted.';
    }

    return `The server answered ${res.status}.`;
}

/** The item that already has this barcode, if any (for a refused new-item draft). */
export async function itemWithBarcode(
    code: string,
): Promise<{ id: number; name: string; quantity: number } | null> {
    try {
        const res = await fetch(
            `/scan/lookup?local=1&code=${encodeURIComponent(code)}`,
            {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            },
        );
        const json = (await res.json()) as {
            existing?: { id: number; name: string; quantity: number } | null;
        };

        return json.existing ?? null;
    } catch {
        return null;
    }
}

/** A draft field as text ('' if missing). */
export function draftText(value: unknown): string {
    return typeof value === 'string' || typeof value === 'number'
        ? String(value)
        : '';
}
