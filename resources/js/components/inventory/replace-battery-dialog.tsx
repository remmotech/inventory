import { useForm } from '@inertiajs/react';
import { BatteryCharging } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { Tracker } from '@/types';
import { todayISO } from './battery';
import { Field, Textarea } from './fields';

export function ReplaceBatteryDialog({
    tracker,
    size = 'sm',
    variant = 'outline',
}: {
    tracker: Pick<Tracker, 'id' | 'label' | 'battery_type'>;
    size?: 'sm' | 'default';
    variant?: 'outline' | 'default';
}) {
    const [open, setOpen] = useState(false);
    const form = useForm({ opened_at: todayISO(), notes: '' });

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        form.post(`/trackers/${tracker.id}/battery`, {
            preserveScroll: true,
            onSuccess: () => {
                setOpen(false);
                form.reset();
            },
        });
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button size={size} variant={variant}>
                    <BatteryCharging /> New battery
                </Button>
            </DialogTrigger>
            <DialogContent>
                <form onSubmit={submit} className="space-y-5">
                    <DialogHeader>
                        <DialogTitle>
                            New battery for {tracker.label}
                        </DialogTitle>
                        <DialogDescription>
                            Log the date you opened the new{' '}
                            {tracker.battery_type}. The countdown restarts from
                            this date.
                        </DialogDescription>
                    </DialogHeader>

                    <Field
                        label="Battery opened on"
                        htmlFor="opened_at"
                        error={form.errors.opened_at}
                    >
                        <Input
                            id="opened_at"
                            type="date"
                            max={todayISO()}
                            value={form.data.opened_at}
                            onChange={(e) =>
                                form.setData('opened_at', e.target.value)
                            }
                            required
                        />
                    </Field>

                    <Field
                        label="Notes (optional)"
                        htmlFor="battery_notes"
                        error={form.errors.notes}
                    >
                        <Textarea
                            id="battery_notes"
                            className="min-h-16"
                            value={form.data.notes}
                            onChange={(e) =>
                                form.setData('notes', e.target.value)
                            }
                            placeholder="e.g. Duracell, from batch #12"
                        />
                    </Field>

                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setOpen(false)}
                        >
                            Cancel
                        </Button>
                        <Button type="submit" disabled={form.processing}>
                            Save
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
