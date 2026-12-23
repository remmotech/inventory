import { cn } from '@/lib/utils';

/** The Remmies coin: pink, with a heart. Sized by className (e.g. "size-4"). */
export function RemmyCoin({ className }: { className?: string }) {
    return (
        <svg
            viewBox="0 0 80 80"
            aria-hidden="true"
            className={cn('inline-block size-4 shrink-0', className)}
        >
            <circle cx="40" cy="40" r="36" fill="#D4537E" />
            <circle
                cx="40"
                cy="40"
                r="27"
                fill="none"
                stroke="#FBEAF0"
                strokeWidth="4"
            />
            <path
                d="M40 57 C25 46 21 39 21 33 C21 26.5 26.5 22 32 22 C36 22 39 25 40 28.5 C41 25 44 22 48 22 C53.5 22 59 26.5 59 33 C59 39 55 46 40 57 Z"
                fill="#FBEAF0"
            />
        </svg>
    );
}

/** "1 Remmy", "5 Remmies". */
export function remmies(n: number) {
    return `${n} ${Math.abs(n) === 1 ? 'Remmy' : 'Remmies'}`;
}
