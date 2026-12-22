/**
 * End-to-end encryption for secure chats, done on this device with the browser's own
 * cryptography (WebCrypto). The server only ever stores and passes on encrypted text.
 *
 * - Each phone/computer has its own key pair (ECDH P-256). The private key is made
 *   "non-extractable" and kept in this device's IndexedDB: it can't be read out, even by
 *   this app's own code, and never leaves the device. Only the public key goes to the server.
 * - A message is encrypted once with a fresh random key (AES-256-GCM). That key is then
 *   locked for each of the chat members' devices with a key shared only between the sending
 *   device and that device (ECDH + HKDF-SHA-256 → AES-256-GCM).
 * - The security code is made from both people's public keys: if it's the same on both
 *   phones, nobody has slipped in a key of their own.
 */

export type Cipher = {
    v: 1;
    from: string; // the sending device
    iv: string;
    ct: string;
    /** by: the device that locked this entry, when it isn't "from" (re-shared later). */
    keys: Record<string, { iv: string; k: string; by?: string }>;
};

export type DeviceKey = {
    id: string;
    user_id: number;
    public_key: string;
    /** device: a phone/computer; push: the Android app's notification key (Keystore). */
    kind?: 'device' | 'push' | 'retired';
};

const DB = 'remmo-chat-keys';
const STORE = 'keys';
const ID_KEY = 'chat.device-id';
const INFO = new TextEncoder().encode('remmo-chat-v1');

const b64 = (buf: ArrayBuffer | Uint8Array): string => {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    bytes.forEach((b) => (s += String.fromCharCode(b)));

    return btoa(s);
};

const unb64 = (s: string): Uint8Array<ArrayBuffer> => {
    const bin = atob(s);
    const out = new Uint8Array(new ArrayBuffer(bin.length));

    for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
    }

    return out;
};

export function e2eSupported(): boolean {
    return (
        typeof window !== 'undefined' &&
        !!window.crypto?.subtle &&
        'indexedDB' in window
    );
}

function idb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB failed'));
    });
}

async function idbGet<T>(key: string): Promise<T | undefined> {
    const db = await idb();

    return new Promise((resolve, reject) => {
        const req = db.transaction(STORE).objectStore(STORE).get(key);
        req.onsuccess = () => {
            db.close();
            resolve(req.result as T | undefined);
        };
        req.onerror = () => {
            db.close();
            reject(req.error ?? new Error('IndexedDB failed'));
        };
    });
}

async function idbPut(key: string, value: unknown): Promise<void> {
    const db = await idb();

    return new Promise((resolve, reject) => {
        const t = db.transaction(STORE, 'readwrite');
        t.objectStore(STORE).put(value, key);
        t.oncomplete = () => {
            db.close();
            resolve();
        };
        t.onerror = () => {
            db.close();
            reject(t.error ?? new Error('IndexedDB failed'));
        };
    });
}

type Mine = { id: string; pair: CryptoKeyPair; publicJwk: string };

let mine: Promise<Mine> | null = null;

/**
 * Whose device this is. Each account signed in on this browser gets its own key: two
 * people sharing a computer must never share a key (each could read the other's messages).
 */
let owner: number | null = null;

export function setDeviceOwner(userId: number | null) {
    if (userId === owner) {
        return;
    }

    owner = userId;
    mine = null;
    registered = false;
    keyLists.clear();
    shared.clear();
}

/** This device's id and key pair for the signed-in account (made the first time). */
export function myDevice(): Promise<Mine> {
    if (owner === null) {
        return Promise.reject(new Error('Not signed in.'));
    }

    const idKey = `${ID_KEY}:${owner}`;
    const who = owner;

    mine ??= (async () => {
        let id = localStorage.getItem(idKey);
        let pair = id ? await loadPair(id) : undefined;

        // The key this device had before keys were per account: take it back if the server
        // says it's only this account's (not a retired shared one). Older messages are
        // locked for it. A key made since then stays as an extra, for messages sent to it.
        const legacy = localStorage.getItem(ID_KEY);
        const checked = `chat.legacy-checked:${who}`;

        if (legacy && legacy !== id && !localStorage.getItem(checked)) {
            const old = await loadPair(legacy);
            const registered = await myRegisteredKeys();

            if (registered) {
                const was = registered.find((k) => k.id === legacy);

                if (old && was?.kind === 'device') {
                    if (id && pair) {
                        addExtra(who, id);
                    }

                    id = legacy;
                    pair = old;
                    localStorage.setItem(idKey, legacy);
                } else if (old && was?.kind === 'retired') {
                    // Two accounts once shared it: kept only to read (and pass on) the older
                    // messages of this account's own chats. Nothing new is locked for it.
                    addExtra(who, legacy);
                }

                localStorage.setItem(checked, '1');
            }
        }

        if (!id || !pair) {
            id = crypto.randomUUID();
            pair = (await crypto.subtle.generateKey(
                { name: 'ECDH', namedCurve: 'P-256' },
                false, // the private key can't be exported
                ['deriveBits'],
            )) as CryptoKeyPair;
            await idbPut(`pair:${id}`, pair);
            localStorage.setItem(idKey, id);
        }

        const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);

        return {
            id,
            pair,
            publicJwk: JSON.stringify({
                kty: jwk.kty,
                crv: jwk.crv,
                x: jwk.x,
                y: jwk.y,
            }),
        };
    })();

    return mine;
}

async function loadPair(id: string): Promise<CryptoKeyPair | undefined> {
    return idbGet<CryptoKeyPair>(`pair:${id}`).catch(() => undefined);
}

async function toMine(id: string, pair: CryptoKeyPair): Promise<Mine> {
    const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);

    return {
        id,
        pair,
        publicJwk: JSON.stringify({
            kty: jwk.kty,
            crv: jwk.crv,
            x: jwk.x,
            y: jwk.y,
        }),
    };
}

/** The keys the server has for this account (null if it couldn't be asked). */
async function myRegisteredKeys(): Promise<
    { id: string; kind: string }[] | null
> {
    try {
        const res = await fetch('/chat-keys', {
            credentials: 'same-origin',
            headers: { Accept: 'application/json' },
        });

        return res.ok
            ? ((await res.json()) as { keys: { id: string; kind: string }[] })
                  .keys
            : null;
    } catch {
        return null;
    }
}

const extrasKey = (who: number) => `chat.device-extra:${who}`;

function addExtra(who: number, id: string) {
    try {
        const list = JSON.parse(
            localStorage.getItem(extrasKey(who)) ?? '[]',
        ) as string[];

        if (!list.includes(id)) {
            localStorage.setItem(
                extrasKey(who),
                JSON.stringify([...list, id].slice(-5)),
            );
        }
    } catch {
        localStorage.setItem(extrasKey(who), JSON.stringify([id]));
    }
}

/** This device's other keys for this account (messages sent to them can still be read). */
async function myExtraDevices(): Promise<Mine[]> {
    if (owner === null) {
        return [];
    }

    let ids: string[] = [];

    try {
        ids = JSON.parse(
            localStorage.getItem(extrasKey(owner)) ?? '[]',
        ) as string[];
    } catch {
        ids = [];
    }

    const out: Mine[] = [];

    for (const id of ids) {
        const pair = await loadPair(id);

        if (pair) {
            out.push(await toMine(id, pair));
        }
    }

    return out;
}

export function xsrf(): string {
    const m = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);

    return m ? decodeURIComponent(m[1]) : '';
}

let registered = false;

/** Tell the server this device's public key (so others can write to it). */
export async function registerDevice(): Promise<void> {
    if (registered || !e2eSupported()) {
        return;
    }

    const me = await myDevice();
    const res = await fetch('/chat-keys', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-XSRF-TOKEN': xsrf(),
            'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
            device_id: me.id,
            public_key: me.publicJwk,
            label: /android/i.test(navigator.userAgent)
                ? 'Android'
                : /iphone|ipad/i.test(navigator.userAgent)
                  ? 'iPhone/iPad'
                  : 'Computer',
        }),
    });
    registered = res.ok;
}

const keyLists = new Map<number, { at: number; keys: DeviceKey[] }>();

/** The members' devices for a secure chat (fresh at most every 30 s, or when asked). */
const inFlight = new Map<number, Promise<DeviceKey[]>>();

/**
 * The public keys of a chat's members' devices. Cached for 30 seconds; "fresh" asks again,
 * but never more than once every 5 seconds per chat, and requests at the same moment share
 * one answer (opening a chat used to ask once per message and could hit the server's limit).
 */
export async function chatKeys(
    conversationId: number,
    fresh: boolean | 'force' = false,
): Promise<DeviceKey[]> {
    const hit = keyLists.get(conversationId);
    const age = hit ? Date.now() - hit.at : Infinity;
    // force: a key we need is missing (someone's new device): ask now, unless we just did.
    const maxAge = fresh === 'force' ? 1_500 : fresh ? 5_000 : 30_000;

    if (hit && age < maxAge) {
        return hit.keys;
    }

    const pending = inFlight.get(conversationId);

    if (pending) {
        return pending;
    }

    const load = (async () => {
        for (let attempt = 0; ; attempt++) {
            const res = await fetch(`/chat/${conversationId}/keys`, {
                credentials: 'same-origin',
                headers: { Accept: 'application/json' },
            });

            if (res.ok) {
                const keys = ((await res.json()) as { keys: DeviceKey[] }).keys;
                keyLists.set(conversationId, { at: Date.now(), keys });

                return keys;
            }

            // Too many at once, or a hiccup: wait a moment and try again.
            if (attempt < 2 && (res.status === 429 || res.status >= 500)) {
                const wait = Number(res.headers.get('Retry-After')) || 2;
                await new Promise((r) =>
                    setTimeout(r, Math.min(wait, 5) * 1000),
                );
                continue;
            }

            // An older list is better than none.
            if (hit) {
                return hit.keys;
            }

            throw new Error(
                res.status === 429
                    ? 'Too many requests just now. Try again in a minute.'
                    : `Couldn’t get the chat’s keys (${res.status}).`,
            );
        }
    })().finally(() => inFlight.delete(conversationId));

    inFlight.set(conversationId, load);

    return load;
}

const shared = new Map<string, Promise<CryptoKey>>();

/** The key only this device and that device can make. */
function sharedKey(me: Mine, other: DeviceKey): Promise<CryptoKey> {
    const cacheKey = `${me.id}|${other.id}|${other.public_key}`;
    let key = shared.get(cacheKey);

    if (!key) {
        key = (async () => {
            const theirs = await crypto.subtle.importKey(
                'jwk',
                JSON.parse(other.public_key) as JsonWebKey,
                { name: 'ECDH', namedCurve: 'P-256' },
                false,
                [],
            );
            const bits = await crypto.subtle.deriveBits(
                { name: 'ECDH', public: theirs },
                me.pair.privateKey,
                256,
            );
            const hkdf = await crypto.subtle.importKey(
                'raw',
                bits,
                'HKDF',
                false,
                ['deriveKey'],
            );

            return crypto.subtle.deriveKey(
                {
                    name: 'HKDF',
                    hash: 'SHA-256',
                    salt: new Uint8Array(32),
                    info: INFO,
                },
                hkdf,
                { name: 'AES-GCM', length: 256 },
                false,
                ['encrypt', 'decrypt'],
            );
        })();
        shared.set(cacheKey, key);
    }

    return key;
}

/**
 * Encrypt a message for every device of every member (and, for chats that may show in
 * notifications, the members' notification keys). Members without a device yet get the
 * message later: a device that can read it re-locks it for them (see shareMissingKeys).
 */
export async function encryptFor(
    conversationId: number,
    text: string,
    options: { myUserId: number; notifications: boolean },
): Promise<Cipher> {
    const me = await myDevice();
    // The newest list, so a device added a moment ago gets this message too.
    const keys = (await chatKeys(conversationId, 'force')).filter(
        (k) =>
            (k.kind ?? 'device') === 'device' ||
            (options.notifications && k.user_id !== options.myUserId),
    );

    // Always this device too (even if the server doesn't know its key yet).
    if (!keys.some((k) => k.id === me.id)) {
        keys.push({
            id: me.id,
            user_id: options.myUserId,
            public_key: me.publicJwk,
        });
    }

    const messageKey = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt'],
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        messageKey,
        new TextEncoder().encode(text),
    );
    const raw = await crypto.subtle.exportKey('raw', messageKey);

    return {
        v: 1,
        from: me.id,
        iv: b64(iv),
        ct: b64(ct),
        keys: await lockFor(me, keys, raw),
    };
}

async function lockFor(
    me: Mine,
    devices: DeviceKey[],
    raw: ArrayBuffer,
): Promise<Cipher['keys']> {
    const locked: Cipher['keys'] = {};

    for (const device of devices) {
        try {
            const wrapIv = crypto.getRandomValues(new Uint8Array(12));
            const k = await crypto.subtle.encrypt(
                { name: 'AES-GCM', iv: wrapIv },
                await sharedKey(me, device),
                raw,
            );
            locked[device.id] = { iv: b64(wrapIv), k: b64(k) };
        } catch {
            // A broken key: that device just doesn't get this message.
        }
    }

    return locked;
}

/** Unlock a message's key with this device's entry. */
async function messageKeyRaw(
    conversationId: number,
    entry: { iv: string; k: string },
    lockedBy: string,
    expectUserId: number | null,
    device?: Mine,
): Promise<ArrayBuffer> {
    const me = device ?? (await myDevice());
    let keys = await chatKeys(conversationId);
    // The device AND its account (a device id must belong to the expected person).
    const find = (list: DeviceKey[]) =>
        list.find(
            (k) =>
                k.id === lockedBy &&
                (expectUserId === null || k.user_id === expectUserId),
        ) ?? list.find((k) => k.id === lockedBy);
    let locker = find(keys);

    if (!locker && lockedBy === me.id) {
        locker = {
            id: me.id,
            user_id: expectUserId ?? 0,
            public_key: me.publicJwk,
        };
    }

    if (!locker) {
        keys = await chatKeys(conversationId, 'force');
        locker = find(keys);
    }

    // The locking device must belong to who it should (the sender, for the original lock).
    if (
        !locker ||
        (expectUserId !== null &&
            locker.user_id !== expectUserId &&
            lockedBy !== me.id)
    ) {
        throw new Error('unknown-device');
    }

    return crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: unb64(entry.iv) },
        await sharedKey(me, locker),
        unb64(entry.k),
    );
}

/** Read a message on this device. */
export async function decrypt(
    conversationId: number,
    senderId: number | null,
    cipher: Cipher,
): Promise<string> {
    let me = await myDevice();
    let mine = cipher.keys?.[me.id];

    // Or one of this device's other keys.
    if (!mine) {
        for (const extra of await myExtraDevices()) {
            if (cipher.keys?.[extra.id]) {
                me = extra;
                mine = cipher.keys[extra.id];
                break;
            }
        }
    }

    if (!mine) {
        throw new Error('not-for-this-device');
    }

    // Locked by the sender's device, or re-shared later by a member's device.
    const raw = await messageKeyRaw(
        conversationId,
        mine,
        mine.by ?? cipher.from,
        mine.by ? null : senderId,
        me,
    );
    const messageKey = await crypto.subtle.importKey(
        'raw',
        raw,
        'AES-GCM',
        false,
        ['decrypt'],
    );
    const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: unb64(cipher.iv) },
        messageKey,
        unb64(cipher.ct),
    );

    return new TextDecoder().decode(plain);
}

type Work = {
    id: number;
    conversation_id: number;
    user_id: number | null;
    mine: { iv: string; k: string; by?: string };
    locked_by: string;
    missing: DeviceKey[];
};

let sharing = false;

/**
 * Re-lock messages this device can read for devices that still need them: a new phone or
 * computer, or someone a member shared the history with. Runs quietly in the background.
 */
export async function shareMissingKeys(): Promise<number> {
    if (sharing || !e2eSupported() || !navigator.onLine) {
        return 0;
    }

    sharing = true;
    let total = 0;

    try {
        // Every key this device has can unlock some messages for other devices.
        for (const me of [await myDevice(), ...(await myExtraDevices())])
            for (let round = 0; round < 5; round++) {
                const res = await fetch(`/chat-rewrap?device_id=${me.id}`, {
                    credentials: 'same-origin',
                    headers: { Accept: 'application/json' },
                });

                if (!res.ok) {
                    break;
                }

                const work = ((await res.json()) as { work: Work[] }).work;

                if (!work.length) {
                    break;
                }

                const entries: {
                    message_id: number;
                    device_id: string;
                    iv: string;
                    k: string;
                }[] = [];

                for (const w of work) {
                    try {
                        const raw = await messageKeyRaw(
                            w.conversation_id,
                            w.mine,
                            w.locked_by,
                            w.mine.by ? null : w.user_id,
                            me,
                        );
                        const locked = await lockFor(me, w.missing, raw);

                        for (const [device, entry] of Object.entries(locked)) {
                            entries.push({
                                message_id: w.id,
                                device_id: device,
                                ...entry,
                            });
                        }
                    } catch {
                        // Can't unlock this one here: another device may.
                    }
                }

                if (!entries.length) {
                    break;
                }

                const posted = await fetch('/chat-rewrap', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: 'application/json',
                        'X-XSRF-TOKEN': xsrf(),
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                    body: JSON.stringify({ device_id: me.id, entries }),
                });

                if (!posted.ok) {
                    break;
                }

                const added = ((await posted.json()) as { added: number })
                    .added;
                total += added;

                if (!added) {
                    break;
                }
            }
    } finally {
        sharing = false;
    }

    return total;
}

type PushKeyPlugin = {
    getPublicKey(): Promise<{ available: boolean; jwk?: string }>;
};

/**
 * The Android app's notification key (kept in Android's Keystore, 1.2.7+): senders lock
 * messages for it too, so the phone can show the text in a notification. Tied to this
 * phone's push token.
 */
export async function registerPushKey(pushToken: string): Promise<void> {
    try {
        const { Capacitor, registerPlugin } = await import('@capacitor/core');

        if (!Capacitor.isPluginAvailable('ChatPushKey')) {
            return;
        }

        const plugin = { api: registerPlugin<PushKeyPlugin>('ChatPushKey') };
        const key = await plugin.api.getPublicKey();

        if (!key.available || !key.jwk) {
            return;
        }

        const idKey = `chat.push-key-id:${owner ?? 0}`;
        let id = localStorage.getItem(idKey);

        if (!id) {
            id = crypto.randomUUID();
            localStorage.setItem(idKey, id);
        }

        await fetch('/chat-keys', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-XSRF-TOKEN': xsrf(),
                'X-Requested-With': 'XMLHttpRequest',
            },
            body: JSON.stringify({
                device_id: id,
                public_key: key.jwk,
                kind: 'push',
                push_token: pushToken,
                label: 'Android notifications',
            }),
        });
    } catch {
        // Notifications then just say "New message".
    }
}

/** "12345 67890 …": the same on both phones if nobody is in between. */
export async function securityCode(keys: DeviceKey[]): Promise<string> {
    const material = keys
        .map((k) => `${k.user_id}:${k.public_key}`)
        .sort()
        .join('\n');
    const hash = new Uint8Array(
        await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(material),
        ),
    );
    let digits = '';

    for (let i = 0; digits.length < 30; i += 2) {
        digits += String(((hash[i] << 8) | hash[i + 1]) % 100000).padStart(
            5,
            '0',
        );
    }

    return digits.match(/.{5}/g)?.join(' ') ?? digits;
}
