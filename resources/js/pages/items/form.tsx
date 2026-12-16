import { Head, Link, router, useForm } from '@inertiajs/react';
import {
    ImageDown,
    ImageIcon,
    Loader2,
    Plus,
    RefreshCw,
    ScanLine,
    Sparkles,
    Trash2,
    TriangleAlert,
    Undo2,
} from 'lucide-react';
import { useState } from 'react';
import { StatusLabel } from '@/components/inventory/badges';
import { Field, NativeSelect, Textarea } from '@/components/inventory/fields';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import { lookupCode, Scanner } from '@/components/inventory/scanner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { Category, Item, LookupProduct, Option } from '@/types';

type Prefill = {
    barcode: string | null;
    source: string | null;
    product: Partial<LookupProduct> | null;
} | null;

type Props = {
    item: Item | null;
    categories: Category[];
    locations: Option[];
    statuses: string[];
    prefill?: Prefill;
};

export default function ItemForm({
    item,
    categories,
    locations,
    statuses,
    prefill = null,
}: Props) {
    const editing = item !== null;
    const p = prefill?.product ?? null;

    const [autoFill, setAutoFill] = useState<{
        source: string | null;
        category: string | null;
    } | null>(
        p
            ? { source: prefill?.source ?? null, category: p.category ?? null }
            : null,
    );
    const [addingCategory, setAddingCategory] = useState(false);
    const [fullName, setFullName] = useState<string | null>(
        p?.full_name ?? null,
    );
    const [remoteImage, setRemoteImage] = useState<string | null>(
        p?.image_url ?? null,
    );
    const [preview, setPreview] = useState<string | null>(
        item?.photo_url ?? p?.image_url ?? null,
    );
    const [scanOpen, setScanOpen] = useState(false);
    const [scanBusy, setScanBusy] = useState(false);
    const [scanNote, setScanNote] = useState<string | null>(null);
    const [refreshBusy, setRefreshBusy] = useState(false);
    const [undo, setUndo] = useState<{
        data: typeof form.data;
        preview: string | null;
        fullName: string | null;
        autoFill: typeof autoFill;
    } | null>(null);

    const form = useForm({
        name: item?.name ?? p?.name ?? '',
        barcode: item?.barcode ?? prefill?.barcode ?? '',
        brand: item?.brand ?? p?.brand ?? '',
        model_number: item?.model_number ?? p?.model_number ?? '',
        sku: item?.sku ?? '',
        category_id: item?.category_id
            ? String(item.category_id)
            : p?.category_id
              ? String(p.category_id)
              : '',
        location_id: item?.location_id ? String(item.location_id) : '',
        quantity: String(item?.quantity ?? 1),
        min_quantity:
            item?.min_quantity != null ? String(item.min_quantity) : '',
        status: item?.status ?? 'available',
        serial_number: item?.serial_number ?? '',
        purchase_date: item?.purchase_date ?? '',
        purchase_price: item?.purchase_price ?? '',
        notes: item?.notes ?? p?.description ?? '',
        photo: null as File | null,
        remove_photo: false,
        import_photo: !editing && !!p?.image_url,
    });

    const submit = (e: React.FormEvent) => {
        e.preventDefault();

        if (editing) {
            // File uploads need POST + _method=PUT.
            form.transform((data) => ({ ...data, _method: 'put' }));
            form.post(`/items/${item.id}`, { forceFormData: true });
        } else {
            form.post('/items', { forceFormData: true });
        }
    };

    const set =
        (key: keyof typeof form.data) =>
        (
            e: React.ChangeEvent<
                HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
            >,
        ) =>
            form.setData(key, e.target.value as never);

    /**
     * Editing: look the barcode up online again and refresh the product info.
     * Name (short by default), brand, model, category and an empty notes field
     * are replaced; quantity, location, status, SKU, serial and prices stay.
     */
    const refreshInfo = async () => {
        const code = form.data.barcode.trim();

        if (!code) {
            return;
        }

        setRefreshBusy(true);
        setScanNote(null);

        try {
            const r = await lookupCode(code, { fresh: true, itemId: item?.id });

            if (r.existing) {
                setScanNote(`“${r.existing.name}” already has this code.`);

                return;
            }

            if (!r.found) {
                setScanNote(r.message ?? 'Nothing found online for this code.');

                return;
            }

            const fill = r.product;
            setUndo({ data: { ...form.data }, preview, fullName, autoFill });

            const takeOnlinePhoto = !preview && !!fill.image_url;

            form.setData((d) => ({
                ...d,
                barcode: r.code,
                name: fill.name || d.name,
                brand: fill.brand || d.brand,
                model_number: fill.model_number || d.model_number,
                category_id: fill.category_id
                    ? String(fill.category_id)
                    : d.category_id,
                notes: d.notes || fill.description || '',
                import_photo: takeOnlinePhoto,
                remove_photo: takeOnlinePhoto ? false : d.remove_photo,
            }));

            setFullName(fill.full_name);
            setRemoteImage(fill.image_url);

            if (takeOnlinePhoto && fill.image_url) {
                setPreview(fill.image_url);
            }

            setAutoFill({ source: r.source, category: fill.category });
        } catch (e) {
            setScanNote(e instanceof Error ? e.message : 'Lookup failed.');
        } finally {
            setRefreshBusy(false);
        }
    };

    const undoRefresh = () => {
        if (!undo) {
            return;
        }

        form.setData(undo.data);
        setPreview(undo.preview);
        setFullName(undo.fullName);
        setAutoFill(undo.autoFill);
        setUndo(null);
    };

    const applyOnlinePhoto = () => {
        if (!remoteImage) {
            return;
        }

        form.setData((d) => ({
            ...d,
            photo: null,
            remove_photo: false,
            import_photo: true,
        }));
        setPreview(remoteImage);
    };

    /**
     * Create the category the online source suggested and select it.
     * If you already have one with that name, it's just selected.
     */
    const addCategory = (name: string) => {
        const pick = (list: Category[]) =>
            list.find(
                (c) =>
                    c.name.trim().toLowerCase() === name.trim().toLowerCase(),
            );

        const existing = pick(categories);

        if (existing) {
            form.setData('category_id', String(existing.id));

            return;
        }

        const palette = [
            'blue',
            'green',
            'violet',
            'teal',
            'orange',
            'pink',
            'indigo',
            'amber',
        ];
        setAddingCategory(true);

        router.post(
            '/categories',
            {
                name: name.slice(0, 100),
                color: palette[Math.floor(Math.random() * palette.length)],
            },
            {
                preserveState: true,
                preserveScroll: true,
                onSuccess: (page) => {
                    const created = pick(
                        (page.props as unknown as { categories: Category[] })
                            .categories ?? [],
                    );

                    if (created) {
                        form.setData('category_id', String(created.id));
                    }
                },
                onFinish: () => setAddingCategory(false),
            },
        );
    };

    /** Scanned from the form: save the code and fill any empty fields from the lookup. */
    const onScanned = async (code: string) => {
        setScanOpen(false);
        setScanBusy(true);
        setScanNote(null);
        form.setData('barcode', code);

        try {
            const r = await lookupCode(code);
            form.setData('barcode', r.code);

            if (r.existing && r.existing.id !== item?.id) {
                setScanNote(`“${r.existing.name}” already has this code.`);

                return;
            }

            if (!r.found) {
                setScanNote(
                    r.message ??
                        'No details found online — fill them in below.',
                );

                return;
            }

            const fill = r.product;
            const takeOnlinePhoto =
                !editing && !form.data.photo && !preview && !!fill.image_url;
            form.setData((d) => ({
                ...d,
                barcode: r.code,
                name: d.name || fill.name || '',
                brand: d.brand || fill.brand || '',
                model_number: d.model_number || fill.model_number || '',
                notes: d.notes || fill.description || '',
                category_id:
                    d.category_id ||
                    (fill.category_id ? String(fill.category_id) : ''),
                import_photo: takeOnlinePhoto,
            }));

            if (takeOnlinePhoto && fill.image_url) {
                setRemoteImage(fill.image_url);
                setPreview(fill.image_url);
            }

            setAutoFill({ source: r.source, category: fill.category });

            if (!form.data.name) {
                setFullName(fill.full_name);
            }
        } catch (e) {
            setScanNote(e instanceof Error ? e.message : 'Lookup failed.');
        } finally {
            setScanBusy(false);
        }
    };

    return (
        <>
            <Head title={editing ? `Edit ${item.name}` : 'Add item'} />
            <PageShell className="max-w-3xl pb-28 md:pb-6">
                <PageHeader
                    title={editing ? 'Edit item' : 'Add item'}
                    description={
                        editing
                            ? item.name
                            : 'Scan the product to fill this in, or type it.'
                    }
                />

                {undo ? (
                    <div className="flex gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100">
                        <RefreshCw className="mt-0.5 size-4 shrink-0" />
                        <div className="min-w-0 flex-1">
                            <p className="font-medium">
                                Info refreshed
                                {autoFill?.source
                                    ? ` from ${autoFill.source}`
                                    : ''}
                                .
                            </p>
                            <p className="opacity-80">
                                Quantity, location, status and your own notes
                                were kept. Check it, then save.
                            </p>
                        </div>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={undoRefresh}
                        >
                            <Undo2 /> Undo
                        </Button>
                    </div>
                ) : (
                    autoFill && (
                        <div className="flex gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100">
                            <Sparkles className="mt-0.5 size-4 shrink-0" />
                            <div>
                                <p className="font-medium">
                                    Filled in automatically
                                    {autoFill.source
                                        ? ` from ${autoFill.source}`
                                        : ''}
                                    .
                                </p>
                                <p className="opacity-80">
                                    Check the details before saving — online
                                    data isn't always right.
                                </p>
                            </div>
                        </div>
                    )
                )}

                <form onSubmit={submit} className="space-y-6">
                    <Panel title="Product">
                        <div className="grid gap-5 p-4 sm:grid-cols-2">
                            <Field
                                label="Barcode / QR code"
                                htmlFor="barcode"
                                error={form.errors.barcode}
                                className="sm:col-span-2"
                                hint={
                                    scanNote ??
                                    'The code on the product. Scanning it later finds this item.'
                                }
                            >
                                <div className="flex gap-2">
                                    <Input
                                        id="barcode"
                                        value={form.data.barcode}
                                        onChange={set('barcode')}
                                        placeholder="Scan or type"
                                        className="h-11 font-mono"
                                    />
                                    <Button
                                        type="button"
                                        className="h-11 shrink-0"
                                        onClick={() => setScanOpen(true)}
                                        disabled={scanBusy}
                                    >
                                        {scanBusy ? (
                                            <Loader2 className="animate-spin" />
                                        ) : (
                                            <ScanLine />
                                        )}
                                        Scan
                                    </Button>
                                </div>
                                {editing && form.data.barcode.trim() !== '' && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="h-11 w-full"
                                        onClick={() => void refreshInfo()}
                                        disabled={refreshBusy}
                                    >
                                        {refreshBusy ? (
                                            <Loader2 className="animate-spin" />
                                        ) : (
                                            <RefreshCw />
                                        )}
                                        Refresh info from online
                                    </Button>
                                )}
                            </Field>
                            <Field
                                label="Name"
                                htmlFor="name"
                                error={form.errors.name}
                                className="sm:col-span-2"
                                hint={
                                    fullName && fullName !== form.data.name ? (
                                        <>
                                            Shortened from the online name.{' '}
                                            <button
                                                type="button"
                                                className="underline"
                                                onClick={() =>
                                                    form.setData(
                                                        'name',
                                                        fullName.slice(0, 255),
                                                    )
                                                }
                                            >
                                                Use full name
                                            </button>
                                            <span className="mt-1 line-clamp-2 block">
                                                “{fullName}”
                                            </span>
                                        </>
                                    ) : undefined
                                }
                            >
                                <Input
                                    id="name"
                                    value={form.data.name}
                                    onChange={set('name')}
                                    required
                                    className="h-11"
                                    placeholder="e.g. Sony A7 IV camera body"
                                />
                            </Field>
                            <Field
                                label="Brand"
                                htmlFor="brand"
                                error={form.errors.brand}
                            >
                                <Input
                                    id="brand"
                                    value={form.data.brand}
                                    onChange={set('brand')}
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Model"
                                htmlFor="model_number"
                                error={form.errors.model_number}
                            >
                                <Input
                                    id="model_number"
                                    value={form.data.model_number}
                                    onChange={set('model_number')}
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Category"
                                htmlFor="category_id"
                                error={form.errors.category_id}
                                hint={
                                    autoFill?.category &&
                                    categories
                                        .find(
                                            (c) =>
                                                String(c.id) ===
                                                form.data.category_id,
                                        )
                                        ?.name.toLowerCase() !==
                                        autoFill.category.toLowerCase() ? (
                                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                            <span>
                                                Online category: “
                                                {autoFill.category}”
                                            </span>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="secondary"
                                                className="h-7"
                                                disabled={addingCategory}
                                                onClick={() =>
                                                    addCategory(
                                                        autoFill.category as string,
                                                    )
                                                }
                                            >
                                                {addingCategory ? (
                                                    <Loader2 className="animate-spin" />
                                                ) : (
                                                    <Plus />
                                                )}
                                                {form.data.category_id
                                                    ? 'Use this category'
                                                    : 'Add as category'}
                                            </Button>
                                        </span>
                                    ) : (
                                        <Link
                                            href="/categories"
                                            className="underline"
                                        >
                                            Manage categories
                                        </Link>
                                    )
                                }
                            >
                                <NativeSelect
                                    id="category_id"
                                    value={form.data.category_id}
                                    onChange={set('category_id')}
                                    className="h-11"
                                >
                                    <option value="">— None —</option>
                                    {categories.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                        </option>
                                    ))}
                                </NativeSelect>
                            </Field>
                            <Field
                                label="Status"
                                htmlFor="status"
                                error={form.errors.status}
                            >
                                <NativeSelect
                                    id="status"
                                    value={form.data.status}
                                    onChange={set('status')}
                                    className="h-11"
                                >
                                    {statuses.map((s) => (
                                        <option key={s} value={s}>
                                            {StatusLabel(s)}
                                        </option>
                                    ))}
                                </NativeSelect>
                            </Field>
                        </div>
                    </Panel>

                    <Panel title="Stock & location">
                        <div className="grid grid-cols-2 gap-5 p-4">
                            <Field
                                label="Quantity"
                                htmlFor="quantity"
                                error={form.errors.quantity}
                            >
                                <Input
                                    id="quantity"
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    value={form.data.quantity}
                                    onChange={set('quantity')}
                                    required
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Low stock alert at"
                                htmlFor="min_quantity"
                                error={form.errors.min_quantity}
                                hint="Empty = no alert."
                            >
                                <Input
                                    id="min_quantity"
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    value={form.data.min_quantity}
                                    onChange={set('min_quantity')}
                                    placeholder="e.g. 5"
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Location"
                                htmlFor="location_id"
                                error={form.errors.location_id}
                                className="col-span-2"
                                hint={
                                    <Link
                                        href="/locations"
                                        className="underline"
                                    >
                                        Manage locations
                                    </Link>
                                }
                            >
                                <NativeSelect
                                    id="location_id"
                                    value={form.data.location_id}
                                    onChange={set('location_id')}
                                    className="h-11"
                                >
                                    <option value="">— None —</option>
                                    {locations.map((l) => (
                                        <option key={l.id} value={l.id}>
                                            {l.name}
                                        </option>
                                    ))}
                                </NativeSelect>
                            </Field>
                        </div>
                    </Panel>

                    <Panel title="Photo">
                        <div className="flex items-center gap-4 p-4">
                            <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white">
                                {preview ? (
                                    <img
                                        src={preview}
                                        alt=""
                                        className="size-full object-contain"
                                    />
                                ) : (
                                    <ImageIcon className="size-6 text-muted-foreground" />
                                )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-2">
                                <Input
                                    id="photo"
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
                                    onChange={(e) => {
                                        const file =
                                            e.target.files?.[0] ?? null;
                                        form.setData((d) => ({
                                            ...d,
                                            photo: file,
                                            remove_photo: false,
                                            import_photo: false,
                                        }));
                                        setPreview(
                                            file
                                                ? URL.createObjectURL(file)
                                                : (item?.photo_url ?? null),
                                        );
                                    }}
                                />
                                {form.data.import_photo &&
                                    remoteImage &&
                                    preview === remoteImage && (
                                        <p className="text-xs text-muted-foreground">
                                            Photo from the online result — it's
                                            saved with the item.
                                        </p>
                                    )}
                                {remoteImage && preview !== remoteImage && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="secondary"
                                        onClick={applyOnlinePhoto}
                                    >
                                        <ImageDown /> Use online photo
                                    </Button>
                                )}
                                {form.errors.photo && (
                                    <p className="text-sm text-red-600">
                                        {form.errors.photo}
                                    </p>
                                )}
                            </div>
                            {preview && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Remove photo"
                                    onClick={() => {
                                        form.setData((d) => ({
                                            ...d,
                                            photo: null,
                                            remove_photo: true,
                                            import_photo: false,
                                        }));
                                        setPreview(null);
                                    }}
                                >
                                    <Trash2 />
                                </Button>
                            )}
                        </div>
                    </Panel>

                    <Panel title="More details">
                        <div className="grid gap-5 p-4 sm:grid-cols-2">
                            <Field
                                label="Your SKU / asset tag"
                                htmlFor="sku"
                                error={form.errors.sku}
                            >
                                <Input
                                    id="sku"
                                    value={form.data.sku}
                                    onChange={set('sku')}
                                    placeholder="e.g. CAM-001"
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Serial number"
                                htmlFor="serial_number"
                                error={form.errors.serial_number}
                            >
                                <Input
                                    id="serial_number"
                                    value={form.data.serial_number}
                                    onChange={set('serial_number')}
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Purchase date"
                                htmlFor="purchase_date"
                                error={form.errors.purchase_date}
                            >
                                <Input
                                    id="purchase_date"
                                    type="date"
                                    value={form.data.purchase_date}
                                    onChange={set('purchase_date')}
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Purchase price"
                                htmlFor="purchase_price"
                                error={form.errors.purchase_price}
                            >
                                <Input
                                    id="purchase_price"
                                    type="number"
                                    inputMode="decimal"
                                    step="0.01"
                                    min={0}
                                    value={form.data.purchase_price}
                                    onChange={set('purchase_price')}
                                    className="h-11"
                                />
                            </Field>
                            <Field
                                label="Notes / description"
                                htmlFor="notes"
                                error={form.errors.notes}
                                className="sm:col-span-2"
                            >
                                <Textarea
                                    id="notes"
                                    value={form.data.notes}
                                    onChange={set('notes')}
                                />
                            </Field>
                        </div>
                    </Panel>

                    {Object.keys(form.errors).length > 0 && (
                        <p className="flex items-center gap-2 text-sm text-red-600">
                            <TriangleAlert className="size-4" /> Please fix the
                            highlighted fields.
                        </p>
                    )}

                    {/* Sticky save bar on phones */}
                    <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t bg-background/95 p-3 backdrop-blur md:static md:justify-end md:border-0 md:bg-transparent md:p-0">
                        <Button
                            variant="outline"
                            className="h-11 flex-1 md:flex-none"
                            asChild
                        >
                            <Link
                                href={editing ? `/items/${item.id}` : '/items'}
                            >
                                Cancel
                            </Link>
                        </Button>
                        <Button
                            type="submit"
                            className="h-11 flex-[2] md:flex-none"
                            disabled={form.processing}
                        >
                            {form.processing && (
                                <Loader2 className="animate-spin" />
                            )}
                            {editing ? 'Save changes' : 'Add item'}
                        </Button>
                    </div>
                </form>
            </PageShell>

            <Dialog open={scanOpen} onOpenChange={setScanOpen}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>Scan product</DialogTitle>
                        <DialogDescription>
                            Empty fields are filled in from what's found online.
                        </DialogDescription>
                    </DialogHeader>
                    {scanOpen && <Scanner onCode={onScanned} />}
                </DialogContent>
            </Dialog>
        </>
    );
}

ItemForm.layout = {
    breadcrumbs: [
        { title: 'Items', href: '/items' },
        { title: 'Item', href: '#' },
    ],
};
