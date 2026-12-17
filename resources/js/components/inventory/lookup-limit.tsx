import { Clock } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LookupLimit, LookupResult } from '@/types';

const reasonText: Record<LookupLimit['reason'], string> = {
    daily: 'daily lookup limit used up',
    burst: 'too many lookups in a short time',
    busy: 'service busy',
};

function inWords(ms: number): string {
    const min = Math.max(1, Math.ceil(ms / 60000));

    if (min < 60) {
        return `${min} min`;
    }

    const h = Math.floor(min / 60);
    const m = min % 60;

    return m ? `${h} h ${m} min` : `${h} h`;
}

/** "Try again at 7:00 PM (in 2 h 15 min)", in the phone's own time zone. */
export function retryText(l: LookupLimit, now = Date.now()): string {
    if (!l.retry_at) {
        return l.reason === 'daily'
            ? 'Try again tomorrow.'
            : 'Try again in a minute.';
    }

    const at = new Date(l.retry_at);
    const left = at.getTime() - now;

    if (left <= 0) {
        return 'You can try again now.';
    }

    const sameDay = at.toDateString() === new Date(now).toDateString();
    const time = at.toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
    });
    const day = sameDay
        ? ''
        : `${at.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, `;

    return `Try again at ${day}${time} (in ${inWords(left)}).`;
}

/** Plain-text version for places that show one line. */
export function lookupMessage(r: LookupResult, fallback: string): string {
    if (r.limits?.length) {
        return r.limits
            .map(
                (l) =>
                    `${l.source}: ${reasonText[l.reason]} (${l.error}). ${retryText(l)}`,
            )
            .join(' ');
    }

    return r.message ?? fallback;
}

/** Card listing each service that refused, with a live countdown. */
export function LookupLimitNotice({ limits }: { limits: LookupLimit[] }) {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 30_000);

        return () => clearInterval(t);
    }, []);

    return (
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
            <p className="font-medium">Online lookup is limited right now</p>
            <ul className="space-y-2">
                {limits.map((l) => (
                    <li key={l.source} className="flex items-start gap-2">
                        <Clock className="mt-0.5 size-4 shrink-0" />
                        <span>
                            <b>{l.source}</b> — {reasonText[l.reason]}
                            {l.source === 'UPCitemdb' &&
                                l.reason === 'daily' &&
                                ' (100 free a day)'}
                            .{' '}
                            <span className="font-mono text-xs opacity-80">
                                {l.error}
                            </span>
                            <span className="block">{retryText(l, now)}</span>
                        </span>
                    </li>
                ))}
            </ul>
            <p className="text-xs opacity-80">
                You can still add the item now and fill in the details yourself.
            </p>
        </div>
    );
}
