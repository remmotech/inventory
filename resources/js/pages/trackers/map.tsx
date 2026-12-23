import { Head, Link } from '@inertiajs/react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { List, MapPinOff } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { PageHeader, PageShell } from '@/components/inventory/page';
import { Button } from '@/components/ui/button';

type Point = {
    id: number;
    label: string;
    lat: number;
    lng: number;
    accuracy: number | null;
    at: string | null;
    item: { id: number; name: string } | null;
    rented_to: string | null;
    home: { lat: number; lng: number; name: string | null } | null;
};

const esc = (s: string) =>
    s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function ago(iso: string | null) {
    if (!iso) {
        return 'time unknown';
    }

    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);

    if (m < 60) {
        return `${Math.max(1, m)} min ago`;
    }

    if (m < 48 * 60) {
        return `${Math.round(m / 60)} h ago`;
    }

    return `${Math.round(m / 1440)} days ago`;
}

/** A pin: coral when it's out on a rental, dark otherwise; faded when the location is old. */
function pin(p: Point) {
    const old = !p.at || Date.now() - new Date(p.at).getTime() > 7 * 86_400_000;
    const color = p.rented_to ? '#F07569' : '#1f2937';

    return L.divIcon({
        className: '',
        iconSize: [28, 36],
        iconAnchor: [14, 34],
        popupAnchor: [0, -30],
        html: `<svg width="28" height="36" viewBox="0 0 28 36" style="opacity:${old ? 0.55 : 1};filter:drop-shadow(0 2px 2px rgba(0,0,0,.35))"><path d="M14 1C7 1 2 6.2 2 12.6 2 21.5 14 35 14 35s12-13.5 12-22.4C26 6.2 21 1 14 1z" fill="${color}" stroke="#fff" stroke-width="2"/><circle cx="14" cy="13" r="4.5" fill="#fff"/></svg>`,
    });
}

/** Trackers → Map: where everything with a tracker is now. */
export default function TrackersMap({
    points,
    total,
}: {
    points: Point[];
    total: number;
}) {
    const box = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!box.current || !points.length) {
            return;
        }

        const map = L.map(box.current, {
            zoomControl: true,
            attributionControl: true,
        });
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution:
                '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map);

        const bounds = L.latLngBounds([]);

        for (const p of points) {
            const where = L.latLng(p.lat, p.lng);
            bounds.extend(where);

            if (p.accuracy && p.accuracy > 25) {
                L.circle(where, {
                    radius: p.accuracy,
                    color: '#F07569',
                    weight: 1,
                    fillOpacity: 0.08,
                }).addTo(map);
            }

            const lines = [
                `<strong>${esc(p.item?.name ?? p.label)}</strong>`,
                p.item
                    ? `<span style="color:#6b7280">Tracker ${esc(p.label)}</span>`
                    : '',
                p.rented_to
                    ? `Out with <strong>${esc(p.rented_to)}</strong>`
                    : '',
                `<span style="color:#6b7280">Seen ${ago(p.at)}${p.accuracy ? ` · ±${p.accuracy} m` : ''}</span>`,
                `<a href="${p.item ? `/items/${p.item.id}` : `/trackers/${p.id}`}">Open</a> · <a href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}" target="_blank" rel="noopener">Directions</a>`,
            ].filter(Boolean);

            L.marker(where, { icon: pin(p), title: p.item?.name ?? p.label })
                .bindPopup(lines.join('<br>'))
                .addTo(map);
        }

        map.fitBounds(bounds.pad(0.2), { maxZoom: 15 });

        return () => {
            map.remove();
        };
    }, [points]);

    const out = points.filter((p) => p.rented_to).length;

    return (
        <>
            <Head title="Tracker map" />
            <PageShell className="max-w-6xl">
                <PageHeader
                    title="Map"
                    description={`${points.length} of ${total} trackers with a location · ${out} out on rentals (coral). Faded pins haven’t been seen for a week.`}
                    actions={
                        <Button variant="outline" asChild>
                            <Link href="/trackers">
                                <List /> List
                            </Link>
                        </Button>
                    }
                />
                {points.length ? (
                    <div
                        ref={box}
                        className="z-0 h-[calc(100dvh-14rem)] min-h-96 w-full overflow-hidden rounded-xl border"
                        role="region"
                        aria-label="Map of tracker locations"
                    />
                ) : (
                    <div className="flex flex-col items-center gap-2 rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">
                        <MapPinOff className="size-8 opacity-50" />
                        No tracker has a location yet. Locations come from
                        SmartThings Find.
                    </div>
                )}
            </PageShell>
        </>
    );
}

TrackersMap.layout = {
    breadcrumbs: [
        { title: 'Trackers', href: '/trackers' },
        { title: 'Map', href: '/trackers/map' },
    ],
};
