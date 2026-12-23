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

/** internal = our own gear · rentable = can be rented out · sellable = can be sold */
export type ItemType = 'internal' | 'rentable' | 'sellable';

export type BatteryLevel = 'ok' | 'due_soon' | 'overdue' | 'unknown';

export type Tracker = {
    id: number;
    label: string;
    model: string;
    identifier: string | null;
    item_id: number | null;
    item?: {
        id: number;
        name: string;
        status?: string;
        rentals?: { id: number; customer_name: string; due_at: string }[];
    } | null;
    smartthings_device_id: string | null;
    smartthings_label: string | null;
    synced_battery_level: string | null;
    synced_battery_at: string | null;
    last_seen_at: string | null;
    synced_at: string | null;
    is_synced: boolean;
    battery_source: 'synced' | 'predicted' | 'estimate' | 'none';
    estimated_level: BatteryLevel;
    estimated_due_at: string | null;
    archived_at: string | null;
    is_archived: boolean;
    reading_before_opened: boolean;
    location_lat: number | null;
    location_lng: number | null;
    location_accuracy_m: number | null;
    location_at: string | null;
    location_checked_at: string | null;
    location_source: 'tag' | 'phone' | 'find' | null;
    home_name: string | null;
    room_name: string | null;
    home_lat: number | null;
    home_lng: number | null;
    readings?: { id: number; level: string; reported_at: string }[];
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
    barcodes?: { id: number; code: string }[];
    brand: string | null;
    model_number: string | null;
    category_id: number | null;
    location_id: number | null;
    category?: Category | null;
    location?: Location | null;
    quantity: number;
    min_quantity: number | null;
    status: ItemStatus;
    type: ItemType;
    bought_tax_exempt: boolean;
    serial_number: string | null;
    purchase_date: string | null;
    warranty_until?: string | null;
    purchase_price: string | null;
    photo_url: string | null;
    /** Up to 5; the first is the cover. Loaded on the item page and edit form. */
    photos?: { id: number; url: string }[];
    notes: string | null;
    is_low_stock: boolean;
    trackers_count?: number;
    trackers?: Tracker[];
    created_at: string;
    /** Archived: hidden from lists, selling, renting and alerts. */
    archived_at?: string | null;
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
    kind:
        | 'battery'
        | 'stock'
        | 'rental'
        | 'announcement'
        | 'warranty'
        | 'maintenance';
    level: 'overdue' | 'due_soon' | 'low_stock' | 'info' | 'due' | 'expiring';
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
        type?: ItemType;
        quantity: number;
        url: string;
        archived?: boolean;
    } | null;
    /** One of this app's kit labels. */
    kit?: { id: number; name: string; items: number; url: string } | null;
    found: boolean;
    source: string | null;
    product: LookupProduct;
    message: string | null;
    /** Services that said "too many requests" on this lookup. */
    limits?: LookupLimit[];
};

export type LookupLimit = {
    source: string;
    reason: 'daily' | 'burst' | 'busy';
    error: string;
    retry_at: string | null;
    message: string;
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
    customer_id: number | null;
    customer?: {
        id: number;
        name: string;
        source: 'manual' | 'autotask';
    } | null;
    customer_name: string;
    customer_phone: string | null;
    customer_email: string | null;
    rented_at: string;
    due_at: string;
    returned_at: string | null;
    paid_at?: string | null;
    price: string | null;
    deposit: string | null;
    notes: string | null;
    out_condition?: string | null;
    kit_id?: number | null;
    kit?: { id: number; name: string } | null;
    batch?: string | null;
    in_condition?: string | null;
    photos?: { id: number; stage: 'out' | 'in'; url: string }[];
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

export type CustomerSource = 'manual' | 'autotask';

export type Customer = {
    id: number;
    name: string;
    email: string | null;
    phone: string | null;
    address: string | null;
    notes: string | null;
    source: CustomerSource;
    autotask_id: number | null;
    autotask_default_contract_id: number | null;
    is_active: boolean;
    autotask_synced_at: string | null;
    open_rentals_count?: number;
    failed_charges_count?: number;
};

/** Slim customer for pickers. */
export type CustomerOption = Pick<
    Customer,
    'id' | 'name' | 'source' | 'phone' | 'email'
>;

export type ChargeStatus = 'local' | 'pending' | 'posted' | 'failed';

export type Charge = {
    id: number;
    customer_id: number;
    sale_id: number | null;
    rental_id: number | null;
    name: string;
    description: string | null;
    quantity: string;
    unit_price: string;
    unit_cost: string | null;
    taxable: boolean;
    charged_at: string;
    status: ChargeStatus;
    autotask_target: 'contract' | 'ticket' | null;
    autotask_contract_id: number | null;
    autotask_ticket_number: string | null;
    autotask_charge_id: number | null;
    autotask_error: string | null;
    posted_at: string | null;
    total: string;
};

export type Sale = {
    id: number;
    item_id: number | null;
    item_name: string;
    customer_id: number | null;
    customer?: Pick<Customer, 'id' | 'name' | 'source'> | null;
    quantity: number;
    sold_at: string;
    seller_price: string;
    bought_tax_exempt: boolean;
    markup_percent: string;
    tax_percent: string;
    unit_invoice_price: string;
    unit_customer_total: string;
    invoice_taxable: boolean;
    total_invoice: string;
    total_customer: string;
    total_profit: string;
    notes: string | null;
    charge?: Charge | null;
};

export type SmartThingsStatus = {
    connected: boolean;
    /** oauth = signed in with SmartThings (renews itself); token = pasted 24-hour token. */
    mode: 'oauth' | 'token' | null;
    /** The server has the SmartThings sign-in set up (client ID and secret). */
    oauth_available: boolean;
    expires_at: string | null;
    last_sync: string | null;
    homes: string[];
    linked: number;
    last_error: string | null;
    notSeenDays: number;
    /** SmartThings Find is connected and keeps the tags synced. */
    via_find?: boolean;
};
