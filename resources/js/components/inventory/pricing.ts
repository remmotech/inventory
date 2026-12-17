/**
 * Same math as app/Support/SalePricing.php (and the Remmo Calculator).
 * Bought tax-exempt → invoice = cost + markup, TAXABLE invoice (tax added on top).
 * Tax charged by seller → real cost = price + tax, + markup, NON-TAXABLE invoice.
 */
export type PriceResult = {
    invoiceTaxable: boolean;
    unitInvoice: number;
    unitCustomer: number;
    totalInvoice: number;
    totalCustomer: number;
    totalProfit: number;
    lines: { label: string; note: string; amount: number }[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const pct = (n: number) => `${+n.toFixed(3)}%`;

export function salePrice(
    sellerPrice: number,
    exempt: boolean,
    markupPct: number,
    taxPct: number,
    qty: number,
): PriceResult | null {
    if (!Number.isFinite(sellerPrice) || sellerPrice <= 0) {
        return null;
    }

    const p = sellerPrice;
    const mk = (markupPct || 0) / 100;
    const tx = (taxPct || 0) / 100;
    const q = Math.max(1, Math.floor(qty) || 1);

    if (exempt) {
        const invoice = p * (1 + mk);
        const tax = invoice * tx;

        return {
            invoiceTaxable: true,
            unitInvoice: r2(invoice),
            unitCustomer: r2(invoice + tax),
            totalInvoice: r2(invoice * q),
            totalCustomer: r2((invoice + tax) * q),
            totalProfit: r2(p * mk * q),
            lines: [
                {
                    label: 'Item cost',
                    note: 'What you pay — no tax',
                    amount: r2(p),
                },
                {
                    label: `Your profit · ${pct(markupPct)}`,
                    note: 'Markup on your cost',
                    amount: r2(p * mk),
                },
                {
                    label: 'Invoice price',
                    note: 'Cost + markup',
                    amount: r2(invoice),
                },
                {
                    label: `Sales tax · ${pct(taxPct)}`,
                    note: 'The invoice adds this on its own',
                    amount: r2(tax),
                },
            ],
        };
    }

    const cost = p * (1 + tx);
    const customer = cost * (1 + mk);

    return {
        invoiceTaxable: false,
        unitInvoice: r2(customer),
        unitCustomer: r2(customer),
        totalInvoice: r2(customer * q),
        totalCustomer: r2(customer * q),
        totalProfit: r2(cost * mk * q),
        lines: [
            {
                label: 'Item price',
                note: "Seller's listed price",
                amount: r2(p),
            },
            {
                label: `Tax you pay · ${pct(taxPct)}`,
                note: 'Charged at checkout',
                amount: r2(p * tx),
            },
            { label: 'Your real cost', note: 'Price + tax', amount: r2(cost) },
            {
                label: `Your profit · ${pct(markupPct)}`,
                note: 'Markup on your real cost',
                amount: r2(cost * mk),
            },
        ],
    };
}
