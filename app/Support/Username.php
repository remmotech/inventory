<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/** Usernames: 3–30 letters, numbers, dots, dashes or underscores, stored lowercase. */
class Username
{
    public const PATTERN = '/^[a-z0-9](?:[a-z0-9._-]{1,28})[a-z0-9]$/';

    /** @return array<int, mixed> */
    public static function rules(?int $ignoreUserId = null, bool $required = true): array
    {
        return [
            $required ? 'required' : 'nullable',
            'string',
            'min:3',
            'max:30',
            'regex:'.self::PATTERN,
            // One-time invite usernames look like "new-xxxxxx"; people can't pick that shape.
            'not_regex:/^new-[a-z0-9]{6}$/',
            Rule::unique(User::class, 'username')->ignore($ignoreUserId),
        ];
    }

    /** @return array<string, string> */
    public static function messages(string $field = 'username'): array
    {
        return [
            "{$field}.regex" => 'Use 3–30 letters, numbers, dots, dashes or underscores (start and end with a letter or number).',
            "{$field}.not_regex" => 'That looks like a one-time invite username. Please choose your own.',
            "{$field}.unique" => 'That username is taken.',
        ];
    }

    public static function normalize(mixed $value): ?string
    {
        $value = Str::lower(trim((string) $value));

        return $value === '' ? null : $value;
    }

    /** A one-time username for an invite, e.g. "new-k3p9x2". */
    public static function oneTime(): string
    {
        do {
            $name = 'new-'.Str::lower(Str::random(6));
        } while (! preg_match('/^new-[a-z0-9]{6}$/', $name) || User::where('username', $name)->exists());

        return $name;
    }
}
