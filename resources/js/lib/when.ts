/**
 * "today at 11:48 AM", "yesterday at 3:05 PM", "Mon at 9:10 AM" (this week),
 * "Dec 12 at 9:10 AM", or "Dec 12, 2025 at 9:10 AM" for other years. In the viewer's own time zone.
 */
export function lastSeen(iso: string | null): string {
    if (!iso) {
        return 'never';
    }

    const date = new Date(iso);
    const time = date.toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
    });
    const startOfDay = (d: Date) =>
        new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round(
        (startOfDay(new Date()) - startOfDay(date)) / 86_400_000,
    );

    if (days <= 0) {
        return `today at ${time}`;
    }

    if (days === 1) {
        return `yesterday at ${time}`;
    }

    if (days < 7) {
        return `${date.toLocaleDateString(undefined, { weekday: 'short' })} at ${time}`;
    }

    const sameYear = date.getFullYear() === new Date().getFullYear();

    return `${date.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        ...(sameYear ? {} : { year: 'numeric' }),
    })} at ${time}`;
}
