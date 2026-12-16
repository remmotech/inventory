<?php

namespace App\Services;

use Carbon\CarbonImmutable;
use RuntimeException;

/**
 * A lookup service said "too many requests" (daily or per-minute limit).
 * Carries what to tell the user: which service, why, the error code and when to try again.
 */
class LookupLimitReached extends RuntimeException
{
    public const DAILY = 'daily';

    public const BURST = 'burst';

    public const BUSY = 'busy';

    public function __construct(
        public readonly string $source,
        public readonly string $reason,
        public readonly ?CarbonImmutable $retryAt = null,
        public readonly ?string $errorCode = null,
        public readonly int $httpStatus = 429,
    ) {
        parent::__construct("{$source}: {$reason} limit ({$httpStatus} {$errorCode})");
    }

    /** @return array{source: string, reason: string, error: string, retry_at: ?string, message: string} */
    public function toArray(): array
    {
        $what = match ($this->reason) {
            self::DAILY => $this->source === 'UPCitemdb'
                ? 'the daily lookup limit is used up (100 a day on the free plan)'
                : 'the daily lookup limit is used up',
            self::BURST => 'too many lookups in a short time',
            default => 'the service is busy right now',
        };

        $when = match (true) {
            $this->retryAt !== null => 'Try again after '.$this->retryAt->setTimezone(config('app.timezone'))->format('M j, g:i A T').'.',
            $this->reason === self::DAILY => 'Try again tomorrow.',
            default => 'Try again in a minute.',
        };

        return [
            'source' => $this->source,
            'reason' => $this->reason,
            'error' => trim("HTTP {$this->httpStatus} ".($this->errorCode ?? '')),
            'retry_at' => $this->retryAt?->toIso8601String(),
            'message' => "{$this->source}: {$what}. {$when}",
        ];
    }

    /** @param  array{source: string, reason: string, error: string, retry_at: ?string}  $a */
    public static function fromArray(array $a): self
    {
        preg_match('/^HTTP (\d+)\s*(.*)$/', $a['error'] ?? '', $m);

        return new self(
            $a['source'],
            $a['reason'],
            $a['retry_at'] ? CarbonImmutable::parse($a['retry_at']) : null,
            ($m[2] ?? '') !== '' ? $m[2] : null,
            (int) ($m[1] ?? 429),
        );
    }
}
