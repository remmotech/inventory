import { Link } from '@inertiajs/react';
import { Gauge, Trophy } from 'lucide-react';
import { RemmyCoin } from '@/components/points/remmy-coin';

type Person = {
    name: string;
    hours: number;
    billable: number;
    target: number;
    percent: number | null;
    levels: { silver: number; gold: number; diamond: number };
    best: { day: string; percent: number } | null;
    remmies: number;
};
export type ClockWeek = { week: string; people: Person[]; top: string | null };

const bar = (p: number | null) =>
    p === null
        ? 'bg-muted'
        : p >= 90
          ? 'bg-sky-500'
          : p >= 80
            ? 'bg-amber-500'
            : p >= 70
              ? 'bg-slate-400'
              : 'bg-red-400';

/** The Friday "week on the Team clock" card in the team chat. */
export function ClockWeekCard({ meta }: { meta: ClockWeek }) {
    return (
        <div className="mx-auto my-3 w-full max-w-md rounded-2xl border bg-card p-4 text-left shadow-sm">
            <p className="flex items-center gap-2 text-sm font-semibold">
                <Gauge className="size-4 text-[#F07569]" /> The week on the Team
                clock
            </p>
            <p className="text-xs text-muted-foreground">{meta.week}</p>
            {meta.top && (
                <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                    <Trophy className="size-3.5" /> Top of the week: {meta.top}
                </p>
            )}
            <ul className="mt-3 space-y-3">
                {meta.people.map((p) => (
                    <li key={p.name}>
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                            <span className="font-medium">{p.name}</span>
                            <span className="font-mono text-xs tabular-nums">
                                {p.hours.toFixed(1)}/{p.target.toFixed(0)} h ·{' '}
                                <span className="font-semibold">
                                    {p.percent ?? '–'}%
                                </span>
                            </span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                            <div
                                className={`h-full rounded-full ${bar(p.percent)}`}
                                style={{
                                    width: `${Math.min(100, p.percent ?? 0)}%`,
                                }}
                            />
                        </div>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                            {p.levels.diamond > 0 && (
                                <span>💎 {p.levels.diamond}</span>
                            )}
                            {p.levels.gold > 0 && (
                                <span>🥇 {p.levels.gold}</span>
                            )}
                            {p.levels.silver > 0 && (
                                <span>🥈 {p.levels.silver}</span>
                            )}
                            {p.best && (
                                <span>
                                    Best: {p.best.day} {p.best.percent}%
                                </span>
                            )}
                            {p.remmies > 0 && (
                                <span className="flex items-center gap-0.5">
                                    <RemmyCoin className="size-3" /> {p.remmies}
                                </span>
                            )}
                        </p>
                    </li>
                ))}
            </ul>
            <Link
                href="/tools/team-clock"
                className="mt-3 inline-block text-xs text-[#F07569] underline-offset-2 hover:underline"
            >
                Open the Team clock
            </Link>
        </div>
    );
}
