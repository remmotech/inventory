/**
 * Rules the scanner uses to decide whether a read can be trusted.
 * Kept separate (no browser APIs) so they can be tested on their own.
 */

/** "ean_13", "EAN13", "EAN-13" → "ean13". */
export function formatKey(format: string): string {
    return format.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** GTIN check digit (EAN-8, UPC-A, EAN-13, ITF-14): weights 3,1,3,1… from the right. */
export function gtinValid(digits: string): boolean {
    if (!/^\d{8,14}$/.test(digits)) {
        return false;
    }

    const body = digits.slice(0, -1);
    let sum = 0;

    for (let i = 0; i < body.length; i++) {
        const d = Number(body[body.length - 1 - i]);
        sum += i % 2 === 0 ? d * 3 : d;
    }

    return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
}

/** UPC-E (8 digits: number system, 6 data, check) → UPC-A (12 digits). */
export function upcEToUpcA(upce: string): string | null {
    if (!/^[01]\d{7}$/.test(upce)) {
        return null;
    }

    const ns = upce[0];
    const d = upce.slice(1, 7);
    const check = upce[7];
    const last = d[5];
    let body: string;

    if ('012'.includes(last)) {
        body = `${d[0]}${d[1]}${last}0000${d[2]}${d[3]}${d[4]}`;
    } else if (last === '3') {
        body = `${d[0]}${d[1]}${d[2]}00000${d[3]}${d[4]}`;
    } else if (last === '4') {
        body = `${d[0]}${d[1]}${d[2]}${d[3]}00000${d[4]}`;
    } else {
        body = `${d.slice(0, 5)}0000${last}`;
    }

    return `${ns}${body}${check}`;
}

/** Is this text a believable value for its barcode type? Rejects wrong lengths and bad check digits. */
export function plausible(text: string, format: string): boolean {
    const f = formatKey(format);

    switch (f) {
        case 'ean13':
            return /^\d{13}$/.test(text) && gtinValid(text);
        case 'upca':
            return /^\d{12}$/.test(text) && gtinValid(text);
        case 'ean8':
            return /^\d{8}$/.test(text) && gtinValid(text);
        case 'upce': {
            const a = upcEToUpcA(text);

            return a !== null && gtinValid(a);
        }
        case 'itf':
            // Retail cartons use ITF-14 (with a check digit); shorter ITF reads are
            // usually a slice of a bigger barcode.
            return /^\d{14}$/.test(text)
                ? gtinValid(text)
                : /^\d{10,}$/.test(text) && text.length % 2 === 0;
        case 'code39':
        case 'code93':
            return text.trim().length >= 4;
        default:
            return text.trim().length > 0;
    }
}

/**
 * How many identical reads in a row (within a couple of seconds) before we accept a code.
 * 2D codes carry heavy error correction; long retail codes need a second look; short and
 * check-digit-free codes need three, because they're the ones a blurry frame can fake.
 */
export function readsNeeded(format: string): number {
    const f = formatKey(format);

    if (f === 'qrcode' || f === 'datamatrix') {
        return 1;
    }

    if (f === 'ean13' || f === 'upca' || f === 'code128') {
        return 2;
    }

    return 3;
}

/** Counts identical reads; a different read or a gap resets that code's count. */
export class ReadConsensus {
    private counts = new Map<string, { n: number; at: number }>();
    private windowMs: number;

    constructor(windowMs = 2000) {
        this.windowMs = windowMs;
    }

    /** Add one read; returns true once this code has been read often enough. */
    add(text: string, format: string, now = Date.now()): boolean {
        for (const [key, v] of this.counts) {
            if (now - v.at > this.windowMs) {
                this.counts.delete(key);
            }
        }

        const key = `${formatKey(format)}:${text}`;
        const entry = this.counts.get(key);
        const n = (entry?.n ?? 0) + 1;
        this.counts.set(key, { n, at: now });

        return n >= readsNeeded(format);
    }

    reset(): void {
        this.counts.clear();
    }
}
