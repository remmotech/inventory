export type Option = { id: number; name: string };

export type Category = {
    id: number;
    name: string;
    color: string;
    items_count?: number;
};

export type Location = {
    id: number;
    name: string;
    parent_id: number | null;
    description: string | null;
    path?: string;
    items_count?: number;
    children_count?: number;
};

export type ItemStatus = 'available' | 'rented' | 'maintenance' | 'retired';

export type BatteryLevel = 'ok' | 'due_soon' | 'overdue' | 'unknown';

export type Tracker = {
    id: number;
    label: string;
    model: string;
    identifier: string | null;
    item_id: number | null;
    item?: { id: number; name: string } | null;
    battery_type: string;
    battery_opened_at: string | null;
    battery_life_days: number;
    warn_days_before: number;
    notes: string | null;
    battery_due_at: string | null;
    days_left: number | null;
    battery_level: BatteryLevel;
    battery_percent: number | null;
    battery_changes?: BatteryChange[];
};

export type BatteryChange = {
    id: number;
    opened_at: string;
    notes: string | null;
    created_at: string;
    user?: { id: number; name: string } | null;
};

export type Item = {
    id: number;
    name: string;
    sku: string | null;
    barcode: string | null;
    brand: string | null;
    model_number: string | null;
    category_id: number | null;
    location_id: number | null;
    category?: Category | null;
    location?: Location | null;
    quantity: number;
    min_quantity: number | null;
    status: ItemStatus;
    serial_number: string | null;
    purchase_date: string | null;
    purchase_price: string | null;
    photo_url: string | null;
    /** Up to 5; the first is the cover. Loaded on the item page and edit form. */
    photos?: { id: number; url: string }[];
    notes: string | null;
    is_low_stock: boolean;
    trackers_count?: number;
    trackers?: Tracker[];
    created_at: string;
};

export type Paginated<T> = {
    data: T[];
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
    from: number | null;
    to: number | null;
    prev_page_url: string | null;
    next_page_url: string | null;
};

export type AlertLine = {
    kind: 'battery' | 'stock' | 'rental';
    level: 'overdue' | 'due_soon' | 'low_stock';
    title: string;
    detail: string;
    url: string;
};

export type AppNotification = {
    id: string;
    data: { summary: string; lines: AlertLine[] };
    read_at: string | null;
    created_at: string;
};

export type LookupProduct = {
    /** Shortened name (what goes in the Name field). */
    name: string | null;
    /** The full title as the online source had it. */
    full_name: string | null;
    brand: string | null;
    model_number: string | null;
    description: string | null;
    image_url: string | null;
    /** Up to 5 photos the online source has (first = image_url). */
    image_urls: string[];
    category: string | null;
    category_id: number | null;
    link: string | null;
};

export type LookupResult = {
    code: string;
    type: 'barcode' | 'url' | 'text';
    existing: {
        id: number;
        name: string;
        quantity: number;
        url: string;
    } | null;
    found: boolean;
    source: string | null;
    product: LookupProduct;
    message: string | null;
};

export type RentalStatus = 'out' | 'due_soon' | 'overdue' | 'returned';

export type Rental = {
    id: number;
    item_id: number;
    item?: {
        id: number;
        name: string;
        sku: string | null;
        photo_url?: string | null;
    } | null;
    quantity: number;
    customer_name: string;
    customer_phone: string | null;
    customer_email: string | null;
    rented_at: string;
    due_at: string;
    returned_at: string | null;
    price: string | null;
    deposit: string | null;
    notes: string | null;
    status: RentalStatus;
    days_left: number | null;
};

export type RentableItem = {
    id: number;
    name: string;
    sku: string | null;
    barcode: string | null;
    quantity: number;
    /** units currently out on open rentals */
    out: number;
    status: ItemStatus;
};
