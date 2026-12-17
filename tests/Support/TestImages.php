<?php

namespace Tests\Support;

use Illuminate\Http\UploadedFile;

/**
 * Tiny real images (40×40) for tests, so they don't need PHP's GD extension
 * (UploadedFile::fake()->image() does, and some PHP installs lack it).
 */
final class TestImages
{
    private const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAoACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDOooor5s+4CiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooA//9k=';

    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAAQklEQVR4Xu3QQQ3AIADAQIaayZnsySKYKA/uDDTp83/vOGGeiG7CGaszVmeszlidsTpjdcbqjNUZqzNWZ6zO3Ld6AajOAZBkN7qNAAAAAElFTkSuQmCC';

    public static function jpeg(): string
    {
        return base64_decode(self::JPEG);
    }

    public static function png(): string
    {
        return base64_decode(self::PNG);
    }

    public static function upload(string $name = 'photo.jpg'): UploadedFile
    {
        $bytes = str_ends_with(strtolower($name), '.png') ? self::png() : self::jpeg();

        return UploadedFile::fake()->createWithContent($name, $bytes);
    }
}
