<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Something we billed a customer for. Always kept here; for Autotask customers
 * it's also sent to Autotask as a contract or ticket charge.
 */
class Charge extends Model
{
    public const STATUS_LOCAL = 'local';

    public const STATUS_PENDING = 'pending';

    public const STATUS_POSTED = 'posted';

    public const STATUS_FAILED = 'failed';

    protected $guarded = ['id'];

    protected $appends = ['total'];

    protected function casts(): array
    {
        return [
            'charged_at' => 'date:Y-m-d',
            'quantity' => 'decimal:2',
            'unit_price' => 'decimal:2',
            'unit_cost' => 'decimal:2',
            'taxable' => 'boolean',
            'posted_at' => 'datetime',
            'autotask_contract_id' => 'integer',
            'autotask_ticket_id' => 'integer',
            'autotask_charge_id' => 'integer',
        ];
    }

    public function getTotalAttribute(): string
    {
        return number_format((float) $this->quantity * (float) $this->unit_price, 2, '.', '');
    }

    /** @return BelongsTo<Customer, $this> */
    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    /** @return BelongsTo<Sale, $this> */
    public function sale(): BelongsTo
    {
        return $this->belongsTo(Sale::class);
    }

    /** @return BelongsTo<Rental, $this> */
    public function rental(): BelongsTo
    {
        return $this->belongsTo(Rental::class);
    }
}
