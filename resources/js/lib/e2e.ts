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
    keys: Record<string, { iv: string; k: string }>;
};

export type DeviceKey = { id: string; user_id: number; public_key: string };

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

/** This device's id and key pair (made the first time). */
export function myDevice(): Promise<Mine> {
    mine ??= (async () => {
        let id = localStorage.getItem(ID_KEY);
        let pair = id
            ? await idbGet<CryptoKeyPair>(`pair:${id}`).catch(() => undefined)
            : undefined;

        if (!id || !pair) {
            id = crypto.randomUUID();
            pair = (await crypto.subtle.generateKey(
                { name: 'ECDH', namedCurve: 'P-256' },
                false, // the private key can't be exported
                ['deriveBits'],
            )) as CryptoKeyPair;
            await idbPut(`pair:${id}`, pair);
            localStorage.setItem(ID_KEY, id);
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

function xsrf(): string {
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
export async function chatKeys(
    conversationId: number,
    fresh = false,
): Promise<DeviceKey[]> {
    const hit = keyLists.get(conversationId);

    if (hit && !fresh && Date.now() - hit.at < 30_000) {
        return hit.keys;
    }

    const res = await fetch(`/chat/${conversationId}/keys`, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
        throw new Error('Couldn’t get the chat’s keys.');
    }

    const keys = ((await res.json()) as { keys: DeviceKey[] }).keys;
    keyLists.set(conversationId, { at: Date.now(), keys });

    return keys;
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

export class NoKeysError extends Error {}

/**
 * Encrypt a message for every device of every member. Throws NoKeysError when someone
 * hasn't opened secure chats on any device yet (so they couldn't read it).
 */
export async function encryptFor(
    conversationId: number,
    memberIds: number[],
    text: string,
): Promise<Cipher> {
    const me = await myDevice();
    const keys = await chatKeys(conversationId, true);
    const missing = memberIds.filter(
        (id) => !keys.some((k) => k.user_id === id),
    );

    if (missing.length) {
        throw new NoKeysError(String(missing[0]));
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

    const locked: Cipher['keys'] = {};

    for (const device of keys) {
        const wrapIv = crypto.getRandomValues(new Uint8Array(12));
        const k = await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv: wrapIv },
            await sharedKey(me, device),
            raw,
        );
        locked[device.id] = { iv: b64(wrapIv), k: b64(k) };
    }

    return { v: 1, from: me.id, iv: b64(iv), ct: b64(ct), keys: locked };
}

/** Read a secure message on this device. */
export async function decrypt(
    conversationId: number,
    senderId: number | null,
    cipher: Cipher,
): Promise<string> {
    const me = await myDevice();
    const mineLocked = cipher.keys?.[me.id];

    if (!mineLocked) {
        throw new Error('not-for-this-device');
    }

    let keys = await chatKeys(conversationId);
    let sender = keys.find((k) => k.id === cipher.from);

    if (!sender) {
        keys = await chatKeys(conversationId, true);
        sender = keys.find((k) => k.id === cipher.from);
    }

    // The sending device must belong to the person the message says it's from.
    if (!sender || (senderId !== null && sender.user_id !== senderId)) {
        throw new Error('unknown-sender-device');
    }

    const raw = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: unb64(mineLocked.iv) },
        await sharedKey(me, sender),
        unb64(mineLocked.k),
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
