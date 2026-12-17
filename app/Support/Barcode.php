<?php

namespace App\Support;

/**
 * Product barcodes that are really the same number.
 *
 * UPC-A (12 digits), EAN-13 and GTIN-14 are the same code padded with leading
 * zeros: 766623561792 = 0766623561792 = 00766623561792. Scanners differ in which
 * one they report, so we compare all of them.
 */
final class Barcode
{
    /** Strip spaces; dashes too when the code is otherwise all digits ("0766-6235 61792"). */
    public static function clean(string $code): string
    {
        $code = preg_replace('/\s+/', '', trim($code)) ?? trim($code);
        $digits = str_replace('-', '', $code);

        return ctype_digit($digits) ? $digits : $code;
    }

    /** @return list<string> the code plus its equivalent UPC-A / EAN-13 / GTIN-14 forms */
    public static function variants(string $code): array
    {
        $code = self::clean($code);

        if ($code === '' || ! ctype_digit($code) || ! in_array(strlen($code), [12, 13, 14], true)) {
            return $code === '' ? [] : [$code];
        }

        $core = ltrim($code, '0');
        $variants = [$code];

        foreach ([12, 13, 14] as $length) {
            if (strlen($core) <= $length) {
                $variants[] = str_pad($core, $length, '0', STR_PAD_LEFT);
            }
        }

        return array_values(array_unique($variants));
    }

    public static function same(?string $a, ?string $b): bool
    {
        if ($a === null || $b === null || trim($a) === '' || trim($b) === '') {
            return false;
        }

        return in_array(self::clean($b), self::variants($a), true);
    }
}
