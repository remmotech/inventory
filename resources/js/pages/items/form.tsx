import { Head, Link, router, useForm } from '@inertiajs/react';
import {
    Loader2,
    Plus,
    RefreshCw,
    ScanLine,
    Sparkles,
    TriangleAlert,
    Undo2,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { StatusLabel } from '@/components/inventory/badges';
import { Field, NativeSelect, Textarea } from '@/components/inventory/fields';
import { DraftNote } from '@/components/inventory/draft-note';
import { PageHeader, PageShell, Panel } from '@/components/inventory/page';
import {
    existingPhoto,
    onlinePhoto,
    PhotoManager,
    photoPayload,
} from '@/components/inventory/photo-manager';
import type { PhotoEntry } from '@/components/inventory/photo-manager';
import { ExistingItemActions } from '@/components/inventory/existing-item-actions';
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
import {
    DuplicateWarning,
    useSimilarItems,
} from '@/components/inventory/duplicates';
import { ItemTypePicker } from '@/components/inventory/item-type';
import { lookupMessage } from '@/components/inventory/lookup-limit';
import { useDraft, useDraftList } from '@/hooks/use-draft';
import { deleteDraft, draftText, sendOrDraft } from '@/lib/drafts';
import type {
    Category,
    Item,
    ItemType,
    LookupProduct,
    LookupResult,
    Option,
} from '@/types';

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
    /** Added from scanning on the Sell / Rent page: preset the type and go back there after saving. */
    returnTo?: 'sale' | 'rental' | null;
    /** Shown inside another page (offline scan): called once it's saved as a draft. */
    onDrafted?: () => void;
};

export default function ItemForm({
    item,
    categories,
    locations,
    statuses,
    prefill = null,
    returnTo = null,
    onDrafted,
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
    // Photos: saved ones when editing; on a new scanned item, the first online photo is pre-picked.
    const [photos, setPhotos] = useState<PhotoEntry[]>(() =>
        item
            ? (item.photos ?? []).map(existingPhoto)
            : p?.image_urls?.length
              ? [onlinePhoto(p.image_urls[0], 0)]
              : [],
    );
    const [onlineImages, setOnlineImages] = useState<string[]>(
        p?.image_urls ?? [],
    );
    const [scanOpen, setScanOpen] = useState(false);
    const [scanBusy, setScanBusy] = useState(false);
    const [scanNote, setScanNote] = useState<string | null>(null);
    // Scanned a code another item already has: offer that item (sell, rent, open).
    const [scannedExisting, setScannedExisting] =
        useState<LookupResult['existing']>(null);
    const [refreshBusy, setRefreshBusy] = useState(false);
    const [undo, setUndo] = useState<{
        data: typeof form.data;
        photos: PhotoEntry[];
        onlineImages: string[];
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
        type: (item?.type ??
            (returnTo === 'sale'
                ? 'sellable'
                : returnTo === 'rental'
                  ? 'rentable'
                  : 'internal')) as ItemType,
        bought_tax_exempt: item?.bought_tax_exempt ?? true,
        serial_number: item?.serial_number ?? '',
        purchase_date: item?.purchase_date ?? '',
        warranty_until: item?.warranty_until ?? '',
        purchase_price: item?.purchase_price ?? '',
        notes: item?.notes ?? p?.description ?? '',
    });
    // Opened from the Drafts list: fill the form (and its new photos) again.
    const { userId, draftId, reopened } = useDraft((fields) => {
        form.setData(fields.data as typeof form.data);
        setOnlineImages((fields.onlineImages as string[]) ?? []);
        setPhotos(
            ((fields.photos as PhotoEntry[]) ?? []).map((ph) =>
                ph.kind === 'n'
                    ? { ...ph, url: URL.createObjectURL(ph.file) }
                    : ph,
            ),
        );
    });

    // New items already waiting in drafts with the same barcode or name.
    const drafts = useDraftList(userId);
    const sameInDrafts = editing
        ? []
        : drafts.filter((d) => {
              if (d.kind !== 'item' || d.id === draftId) {
                  return false;
              }

              const code = String(form.data.barcode ?? '').trim();
              const name = form.data.name.trim().toLowerCase();

              return (
                  (code !== '' &&
                      draftText(d.payload.barcode).trim() === code) ||
                  (name !== '' &&
                      draftText(d.payload.name).trim().toLowerCase() === name)
              );
          });

    const similarItems = useSimilarItems(
        form.data.name,
        item?.id ?? null,
        String(form.data.barcode ?? ''),
    );

    const submit = (e: React.FormEvent) => {
        e.preventDefault();

        const payload = photoPayload(photos);

        if (editing) {
            // File uploads need POST + _method=PUT.
            form.transform((data) => ({ ...data, ...payload, _method: 'put' }));
            form.post(`/items/${item.id}`, { forceFormData: true });
        } else {
            // The same new item is already waiting in a draft: ask first.
            if (
                sameInDrafts.length > 0 &&
                !confirm(
                    `This looks like an item already waiting in your drafts:\n• ${sameInDrafts.map((d) => d.title).join('\n• ')}\n\nAdd it again anyway? (Or cancel, and change the quantity in that draft instead.)`,
                )
            ) {
                return;
            }

            // No connection: kept as a draft (photos too), sent when back online.
            sendOrDraft({
                form: form as never,
                url: '/items',
                payload: {
                    ...form.data,
                    ...payload,
                    ...(returnTo ? { return_to: returnTo } : {}),
                },
                kind: 'item',
                title: `New item: ${form.data.name || 'unnamed'}${Number(form.data.quantity) > 1 ? ` ×${form.data.quantity}` : ''}`,
                userId,
                fields: { data: form.data, photos, onlineImages },
                draftId,
                options: { forceFormData: true },
                onDrafted: () => {
                    toast.success(
                        'No connection: the item is saved as a draft and is added by itself when you’re back online.',
                    );
                    form.reset();
                    setPhotos([]);
                    onDrafted?.();
                },
            });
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
        setScannedExisting(null);

        try {
            const r = await lookupCode(code, { fresh: true, itemId: item?.id });

            if (r.existing) {
                setScanNote(`“${r.existing.name}” already has this code.`);
                setScannedExisting(r.existing);

                return;
            }

            if (!r.found) {
                setScanNote(
                    lookupMessage(r, 'Nothing found online for this code.'),
                );

                return;
            }

            const fill = r.product;
            setUndo({
                data: { ...form.data },
                photos,
                onlineImages,
                fullName,
                autoFill,
            });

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
            }));

            setFullName(fill.full_name);
            // Online photos become suggestions; existing photos are kept. No photos yet? Pre-pick the first.
            setOnlineImages(fill.image_urls);
            setPhotos((current) =>
                current.filter((x) => x.kind !== 'o').length === 0 &&
                fill.image_urls.length
                    ? [onlinePhoto(fill.image_urls[0], 0)]
                    : current.filter((x) => x.kind !== 'o'),
            );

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
        setPhotos(undo.photos);
        setOnlineImages(undo.onlineImages);
        setFullName(undo.fullName);
        setAutoFill(undo.autoFill);
        setUndo(null);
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
                setScannedExisting(r.existing);

                return;
            }

            setScannedExisting(null);

            if (!r.found) {
                setScanNote(
                    lookupMessage(
                        r,
                        'No details found online — fill them in below.',
                    ),
                );

                return;
            }

            const fill = r.product;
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
            }));

            setOnlineImages(fill.image_urls);
            setPhotos((current) => {
                const own = current.filter((x) => x.kind !== 'o');

                return own.length === 0 && fill.image_urls.length
                    ? [onlinePhoto(fill.image_urls[0], 0)]
                    : own;
            });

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
            <PageShell className="max-w-3xl pb-28 lg:pb-6">
                <PageHeader
                    title={editing ? 'Edit item' : 'Add item'}
                    description={
                        editing
                            ? item.name
                            : returnTo
                              ? `Check the details, then save — you’ll go straight back to ${returnTo === 'sale' ? 'selling' : 'renting out'} this item.`
                              : 'Scan the product to fill this in, or type it.'
                    }
                />
                {reopened && <DraftNote errors={reopened.errors} />}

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
                            {scannedExisting && !editing && (
                                <div className="space-y-2 rounded-lg border bg-muted/40 p-3 sm:col-span-2">
                                    <p className="text-sm">
                                        <span className="font-medium">
                                            {scannedExisting.name}
                                        </span>{' '}
                                        is already in inventory (
                                        {scannedExisting.quantity} in stock).
                                    </p>
                                    <ExistingItemActions
                                        item={scannedExisting}
                                    />
                                </div>
                            )}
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
                            <DuplicateWarning
                                items={similarItems}
                                quantity={parseInt(
                                    String(form.data.quantity),
                                    10,
                                )}
                                barcode={String(form.data.barcode ?? '')}
                                editing={editing}
                                onAddedStock={() => {
                                    // Opened from a draft: decided, so the draft is done.
                                    if (draftId) {
                                        void deleteDraft(draftId);
                                    }
                                }}
                            />
                            {sameInDrafts.length > 0 && (
                                <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 sm:col-span-2 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                                    Already in your drafts (not sent yet):{' '}
                                    {sameInDrafts
                                        .map((d) => d.title)
                                        .join(', ')}
                                </p>
                            )}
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

                    <Panel title="Type">
                        <div className="space-y-4 p-4">
                            <ItemTypePicker
                                value={form.data.type}
                                onChange={(v) => form.setData('type', v)}
                            />
                            {(form.errors as Record<string, string>).type && (
                                <p className="text-sm text-red-600">
                                    {
                                        (form.errors as Record<string, string>)
                                            .type
                                    }
                                </p>
                            )}
                            {form.data.type === 'sellable' && (
                                <label className="flex items-start gap-2 text-sm">
                                    <input
                                        type="checkbox"
                                        className="mt-0.5 size-4"
                                        checked={form.data.bought_tax_exempt}
                                        onChange={(e) =>
                                            form.setData(
                                                'bought_tax_exempt',
                                                e.target.checked,
                                            )
                                        }
                                    />
                                    <span>
                                        We buy this tax-exempt
                                        <span className="block text-xs text-muted-foreground">
                                            Untick if the seller charges us tax
                                            — the Sell screen then uses a
                                            non-taxable invoice. Purchase price
                                            is used as the seller price.
                                        </span>
                                    </span>
                                </label>
                            )}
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

                    <Panel title="Photos">
                        <div className="p-4">
                            <PhotoManager
                                value={photos}
                                onChange={setPhotos}
                                suggestions={onlineImages}
                                error={
                                    // Server errors for photos / photos.0 / photo_order aren't form fields.
                                    Object.entries(
                                        form.errors as Record<string, string>,
                                    ).find(([k]) => k.startsWith('photo'))?.[1]
                                }
                            />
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
                                label="Warranty until"
                                htmlFor="warranty_until"
                                error={
                                    (
                                        form.errors as Record<
                                            string,
                                            string | undefined
                                        >
                                    ).warranty_until
                                }
                                hint="You get an alert 30 days before it ends."
                            >
                                <Input
                                    id="warranty_until"
                                    type="date"
                                    value={form.data.warranty_until}
                                    onChange={set('warranty_until')}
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
