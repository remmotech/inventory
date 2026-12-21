import { Inbox } from 'lucide-react';

/** Shown on a form opened from the Drafts list. */
export function DraftNote({ errors }: { errors?: Record<string, string> }) {
    return (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
            <p className="flex items-center gap-2 font-medium">
                <Inbox className="size-4" /> From your drafts
            </p>
            <p>
                Check it, fix what’s marked, and save. The draft is removed once
                it’s saved.
            </p>
            {errors && Object.keys(errors).length > 0 && (
                <ul className="mt-1 list-disc pl-5">
                    {Object.values(errors).map((e) => (
                        <li key={e}>{e}</li>
                    ))}
                </ul>
            )}
        </div>
    );
}
