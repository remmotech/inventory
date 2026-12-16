<?php

namespace App\Support;

/**
 * Turns long, keyword-stuffed online product titles into short, useful names.
 *
 *   "Brand New Apple AirTag 4 Pack - Bluetooth Tracker for Keys, Wallet, Luggage [2024 Newest]"
 *   → "Apple AirTag 4 Pack"
 *
 * What it keeps: brand, the product itself (the first part of the title),
 * the model number and pack size / capacity (e.g. "4 Pack", "500 ml", "64GB").
 * What it drops: sales words ("Brand New", "Genuine", "Free Shipping"), bracketed
 * tags, "compatible with / for …" lists, and everything after the first separator
 * (" - ", " | ", ",") unless it holds the model number or a size.
 *
 * Plain PHP (no framework), so the rules are easy to test and tweak.
 */
class ProductName
{
    public const MAX_LENGTH = 60;

    /** Sales / filler phrases removed anywhere (whole words, case-insensitive). */
    private const FILLER = [
        'brand new', 'new in box', 'new', 'nib', 'nwt', 'genuine', 'original', 'authentic', 'official', 'oem',
        'factory sealed', 'sealed', 'retail packaging', 'retail package', 'free shipping', 'fast shipping',
        'ships free', 'us seller', 'usa seller', 'ships from usa', 'hot sale', 'best seller', 'bestseller',
        'top rated', 'high quality', 'premium quality', 'latest', 'newest', 'upgraded', 'upgrade',
        'latest model', 'newest model', 'limited edition', 'sale', 'clearance', 'discount', 'deal',
        'cheap', 'wholesale', 'trusted', 'popular', 'durable', 'bundle deal',
        'holiday gift', 'christmas gift', 'gift idea',
    ];

    /** Only removed when they're the last word ("…Facial Tissue Winter"), so "Winter Gloves" survives. */
    private const TRAILING_FILLER = ['winter', 'summer', 'spring', 'autumn', 'fall', 'christmas', 'holiday', 'bulk', 'disposables'];

    /** Words that start a "who/what it fits" tail, cut from there on (once the name is long enough). */
    private const TAIL_STARTERS = [
        'compatible with', 'compatible for', 'works with', 'designed for', 'ideal for', 'perfect for',
        'great for', 'suitable for', 'for use with', 'replacement for', 'fits', 'for',
    ];

    /** Pack size / capacity worth carrying over from later in the title (not ranges like "250 ft"). */
    private const EXTRA = '/\b(\d+(?:[.,]\d+)?\s?(?:-?\s?(?:pack|pk|pcs?|pieces?|ct|count|set|rolls?|pairs?)|(?:ml|l|oz|fl\.?\s?oz|g|kg|lbs?|w|wh|mah|gb|tb)\b))|\b(?:pack|set|box|case)\s+of\s+\d+\b/i';

    /** Pack size / capacity / dimensions worth keeping inside parentheses. */
    private const SIZE = '/\b(\d+(?:[.,]\d+)?\s?(?:-?\s?(?:pack|pk|pcs?|pieces?|ct|count|set|rolls?|pairs?)|(?:ml|l|oz|fl\.?\s?oz|g|kg|lbs?|mm|cm|m|in|inch(?:es)?|ft|"|w|wh|mah|v|gb|tb|mp)\b))|\b(?:pack|set|box|case)\s+of\s+\d+\b/i';

    public static function shorten(?string $title, ?string $brand = null, int $max = self::MAX_LENGTH): ?string
    {
        if ($title === null || trim($title) === '') {
            return null;
        }

        $t = self::clean($title);
        $brand = $brand ? trim($brand) : null;

        // Trailing dot from sentence splits.
        $t = rtrim($t);

        // 1. Drop bracketed tags; keep parentheses only if they hold a size ("(500 ml)").
        $t = preg_replace('/\[[^\]]*\]|\{[^}]*\}/u', ' ', $t) ?? $t;
        $t = preg_replace_callback('/\(([^)]*)\)/u', fn ($m) => preg_match(self::SIZE, $m[1]) ? " {$m[1]} " : ' ', $t) ?? $t;

        // 2. Remove sales words.
        foreach (self::FILLER as $phrase) {
            $t = preg_replace('/(?<![\w-])'.preg_quote($phrase, '/').'(?![\w-])/iu', ' ', $t) ?? $t;
        }
        $t = self::squash($t);
        $t = preg_replace('/(?:\s+(?:'.implode('|', self::TRAILING_FILLER).'))+$/iu', '', $t) ?? $t;

        // 2b. Leading part / item numbers ("825763 Kleenex …", "A2667 Anker …") — they live in other fields.
        $t = preg_replace('/^(?:[A-Za-z0-9-]*\d{4,}[A-Za-z0-9-]*\s+)+(?=\p{L})/u', '', $t) ?? $t;

        // 2c. Keyword stuffing repeats the product ("Facial Tissue … Facial Tissue … Facial Tissue"):
        //     everything from the first repeat on is filler.
        $t = self::cutAtRepeat($t);

        // 3. Split into segments on separators; keep the first, then only useful extras.
        $parts = preg_split('/\s+[-–—|•:]\s+|\s*[|•]\s*|,\s+|;\s*|\.\s+(?=\p{Lu})/u', $t) ?: [$t];
        $parts = array_values(array_filter(array_map('trim', $parts), fn ($p) => $p !== ''));

        if ($parts === []) {
            return self::limit(self::clean($title), $max);
        }

        $name = self::cutTail($parts[0]);

        // A very short first part ("Apple") usually means the real name is in the next part.
        if (self::words($name) < 2 && isset($parts[1])) {
            $name = trim($name.' '.self::cutTail($parts[1]));
            array_splice($parts, 1, 1);
        }

        foreach (array_slice($parts, 1) as $part) {
            $size = preg_match(self::EXTRA, self::cutTail($part), $m) ? trim($m[0]) : null;

            if ($size && stripos($name, $size) === false) {
                $name .= ' '.$size;
            }
        }

        // 4. Make sure the brand is there (it's what people search for).
        //    The model number has its own field, so it isn't added to the name.
        //    Skipped when it would push the name over the limit (e.g. a parent company
        //    like "Kimberly-Clark" when the title already says "Kleenex").
        if ($brand && stripos($name, $brand) === false && mb_strlen($brand.' '.$name) <= $max) {
            $name = $brand.' '.$name;
        }

        // 5. Don't repeat the brand ("Apple Apple AirTag").
        if ($brand) {
            $name = preg_replace('/^('.preg_quote($brand, '/').')\s+\1\b/iu', '$1', $name) ?? $name;
        }

        $name = self::fixCase(self::squash(rtrim($name, '.')));

        // Too long? Drop a "with …" part rather than cutting it mid-way ("Tripod with Twist").
        if (mb_strlen($name) > $max && preg_match('/^(.{8,}?)\s+with\s/iu', $name, $m) && self::words($m[1]) >= 2) {
            $name = $m[1];
        }

        return self::limit($name, $max) ?? self::limit(self::clean($title), $max);
    }

    /** Cut the title where a two-word phrase from earlier appears again. */
    private static function cutAtRepeat(string $t): string
    {
        preg_match_all('/[\p{L}\p{N}][\p{L}\p{N}\'-]*/u', $t, $m, PREG_OFFSET_CAPTURE);
        $words = $m[0];
        $seen = [];

        for ($i = 0; $i < count($words) - 1; $i++) {
            $pair = mb_strtolower($words[$i][0].' '.$words[$i + 1][0]);

            // Only phrases of real words (not "2 Ply" or "10 Pack").
            if (! preg_match('/^\p{L}{3,} \p{L}{3,}$/u', $pair)) {
                continue;
            }

            if (isset($seen[$pair]) && $i >= 3) {
                $cut = rtrim(substr($t, 0, $words[$i][1]));

                return rtrim($cut, " \t,;:-–—|");
            }

            $seen[$pair] = true;
        }

        return $t;
    }

    /** Remove "for iPhone 15 / compatible with …" tails once at least 2 words remain. */
    private static function cutTail(string $part): string
    {
        foreach (self::TAIL_STARTERS as $starter) {
            if (preg_match('/\s'.preg_quote($starter, '/').'\s/iu', $part, $m, PREG_OFFSET_CAPTURE)) {
                $head = trim(substr($part, 0, $m[0][1]));

                if (self::words($head) >= 2) {
                    $part = $head;
                }
            }
        }

        // "Camera with 18-55mm Lens" is useful; "with Free Case and Charger and…" isn't → keep a short "with" only.
        if (preg_match('/\swith\s(.+)$/iu', $part, $m) && self::words($m[1]) > 5) {
            $part = trim(substr($part, 0, -mb_strlen($m[0])));
        }

        return trim($part);
    }

    /** Cut to $max characters on a word boundary, without a dangling "and/with/for". */
    private static function limit(?string $s, int $max): ?string
    {
        if ($s === null || $s === '') {
            return null;
        }

        if (mb_strlen($s) > $max) {
            $s = mb_substr($s, 0, $max + 1);
            $s = preg_replace('/\s+\S*$/u', '', $s) ?? $s;
        }

        do {
            $before = $s;
            $s = preg_replace('/[\s,;:\/&+–—-]+$/u', '', $s) ?? $s;
            $s = preg_replace('/\s+(and|with|for|in|of|the|a|an|or|to|by|w)$/iu', '', $s) ?? $s;
        } while ($s !== $before);

        return $s === '' ? null : $s;
    }

    /** SHOUTING TITLES → Title Case (keeps model-like tokens such as "MX542AM/A" or "USB-C"). */
    private static function fixCase(string $s): string
    {
        $letters = preg_replace('/[^\p{L}]/u', '', $s) ?? '';

        if ($letters === '' || mb_strtoupper($letters) !== $letters || mb_strlen($letters) < 6) {
            return $s;
        }

        return preg_replace_callback('/\b(\p{L}+)\b/u', function ($m) {
            $w = $m[1];

            return mb_strlen($w) <= 3 && ! in_array(mb_strtolower($w), ['and', 'for', 'the', 'with', 'set', 'kit', 'box', 'bag', 'cap', 'pen', 'cup', 'mug', 'fan', 'cam'], true)
                ? $w // short codes like "USB", "HD", "LED" stay uppercase
                : mb_convert_case($w, MB_CASE_TITLE);
        }, $s) ?? $s;
    }

    private static function clean(string $s): string
    {
        $s = html_entity_decode(strip_tags($s), ENT_QUOTES | ENT_HTML5);
        $s = preg_replace('/[®™©]|[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}]/u', '', $s) ?? $s;

        return self::squash($s);
    }

    private static function squash(string $s): string
    {
        $s = preg_replace('/\s+/u', ' ', $s) ?? $s;
        $s = preg_replace('/\s+([,;:)])/u', '$1', $s) ?? $s;
        $s = preg_replace('/^[\s,;:\/&+–—-]+/u', '', $s) ?? $s;

        return trim($s);
    }

    private static function words(string $s): int
    {
        return count(preg_split('/\s+/u', trim($s), -1, PREG_SPLIT_NO_EMPTY) ?: []);
    }
}
