<?php

namespace App\Services\Backup;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Just enough of the S3 API for backups (put, list, delete), signed with AWS Signature V4.
 * Works with any S3-compatible storage: Backblaze B2, Linode/Akamai Object Storage, Wasabi, AWS.
 * Path-style URLs: {endpoint}/{bucket}/{key}.
 */
class S3
{
    public function __construct(
        private string $endpoint,
        private string $region,
        private string $bucket,
        private string $key,
        private string $secret,
    ) {
        $endpoint = trim($endpoint);

        // "s3.us-east-005.backblazeb2.com" (no https://) is fine too.
        if (! preg_match('#^https?://#i', $endpoint)) {
            $endpoint = 'https://'.$endpoint;
        }

        $this->endpoint = rtrim($endpoint, '/');
    }

    public static function fromConfig(): ?self
    {
        $c = config('inventory.backup.s3');

        if (blank($c['endpoint'] ?? null) || blank($c['bucket'] ?? null) || blank($c['key'] ?? null) || blank($c['secret'] ?? null)) {
            return null;
        }

        return new self($c['endpoint'], $c['region'] ?: 'us-east-1', $c['bucket'], $c['key'], $c['secret']);
    }

    /** Upload a file (streamed, not read into memory). */
    public function put(string $objectKey, string $file): void
    {
        $stream = fopen($file, 'rb');

        try {
            $res = Http::timeout(3600)
                ->withHeaders($this->sign('PUT', $objectKey) + ['Content-Length' => (string) filesize($file)])
                ->withBody($stream, 'application/octet-stream')
                ->put($this->url($objectKey));
        } finally {
            if (is_resource($stream)) {
                fclose($stream);
            }
        }

        if (! $res->successful()) {
            throw new RuntimeException('Upload failed ('.$res->status().'): '.$this->reason($res->body()));
        }
    }

    /** @return list<array{key: string, at: CarbonImmutable, size: int}> */
    public function list(string $prefix): array
    {
        $out = [];
        $token = null;

        do {
            $query = ['list-type' => '2', 'prefix' => $prefix] + ($token ? ['continuation-token' => $token] : []);
            $res = Http::timeout(60)->withHeaders($this->sign('GET', '', $query))->get($this->url('').'?'.$this->query($query));

            if (! $res->successful()) {
                throw new RuntimeException('Listing failed ('.$res->status().'): '.$this->reason($res->body()));
            }

            $xml = simplexml_load_string($res->body());

            foreach ($xml->Contents ?? [] as $c) {
                $out[] = ['key' => (string) $c->Key, 'at' => CarbonImmutable::parse((string) $c->LastModified), 'size' => (int) $c->Size];
            }

            $token = ((string) ($xml->IsTruncated ?? 'false')) === 'true' ? (string) $xml->NextContinuationToken : null;
        } while ($token);

        return $out;
    }

    public function delete(string $objectKey): void
    {
        $res = Http::timeout(60)->withHeaders($this->sign('DELETE', $objectKey))->delete($this->url($objectKey));

        if (! $res->successful() && $res->status() !== 404) {
            throw new RuntimeException('Delete failed ('.$res->status().')');
        }
    }

    private function url(string $objectKey): string
    {
        return $this->endpoint.$this->path($objectKey);
    }

    private function path(string $objectKey): string
    {
        $segments = array_map('rawurlencode', explode('/', $this->bucket.($objectKey !== '' ? '/'.$objectKey : '')));

        return '/'.implode('/', $segments).($objectKey === '' ? '/' : '');
    }

    private function query(array $q): string
    {
        ksort($q);

        return implode('&', array_map(fn ($k, $v) => rawurlencode($k).'='.rawurlencode((string) $v), array_keys($q), $q));
    }

    /** @return array<string, string> the auth headers (payload unsigned: it streams). */
    private function sign(string $method, string $objectKey, array $query = []): array
    {
        $now = CarbonImmutable::now('UTC');
        $amzDate = $now->format('Ymd\THis\Z');
        $date = $now->format('Ymd');
        $host = parse_url($this->endpoint, PHP_URL_HOST).(($port = parse_url($this->endpoint, PHP_URL_PORT)) ? ":{$port}" : '');
        $payload = 'UNSIGNED-PAYLOAD';
        $headers = ['host' => $host, 'x-amz-content-sha256' => $payload, 'x-amz-date' => $amzDate];
        ksort($headers);
        $canonicalHeaders = implode('', array_map(fn ($k, $v) => "{$k}:{$v}\n", array_keys($headers), $headers));
        $signed = implode(';', array_keys($headers));
        $canonical = implode("\n", [$method, $this->path($objectKey), $this->query($query), $canonicalHeaders, $signed, $payload]);
        $scope = "{$date}/{$this->region}/s3/aws4_request";
        $toSign = "AWS4-HMAC-SHA256\n{$amzDate}\n{$scope}\n".hash('sha256', $canonical);
        $k = hash_hmac('sha256', 'aws4_request', hash_hmac('sha256', 's3', hash_hmac('sha256', $this->region, hash_hmac('sha256', $date, 'AWS4'.$this->secret, true), true), true), true);
        $signature = hash_hmac('sha256', $toSign, $k);

        return [
            'x-amz-content-sha256' => $payload,
            'x-amz-date' => $amzDate,
            'Authorization' => "AWS4-HMAC-SHA256 Credential={$this->key}/{$scope}, SignedHeaders={$signed}, Signature={$signature}",
        ];
    }

    private function reason(string $body): string
    {
        return preg_match('#<Message>(.*?)</Message>#s', $body, $m) ? $m[1] : mb_substr(strip_tags($body), 0, 200);
    }
}
