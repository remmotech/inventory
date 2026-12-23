<?php

namespace App\Services\Autotask;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Thin wrapper around the Autotask REST API.
 *
 * Auth: ApiIntegrationCode + UserName + Secret headers on every call.
 * Zone: each Autotask customer lives in a "zone" (webservicesN.autotask.net);
 * we ask zoneInformation once and cache it, unless AUTOTASK_ZONE_URL is set.
 */
class AutotaskClient
{
    private const ZONE_LOOKUP = 'https://webservices.autotask.net/atservicesrest/v1.0/zoneInformation';

    private const MAX_PAGES = 40; // 500 per page → up to 20,000 records

    public function configured(): bool
    {
        return filled(config('services.autotask.username'))
            && filled(config('services.autotask.secret'))
            && filled(config('services.autotask.integration_code'));
    }

    public function chargesConfigured(): bool
    {
        return $this->configured()
            && filled(config('services.autotask.billing_code_taxable'))
            && filled(config('services.autotask.billing_code_nontaxable'));
    }

    /** e.g. https://webservices3.autotask.net/ATServicesRest/V1.0/ */
    public function baseUrl(): string
    {
        $zone = config('services.autotask.zone_url');

        if (! $zone) {
            $user = (string) config('services.autotask.username');
            $zone = Cache::remember('autotask-zone:'.sha1($user), now()->addDay(), function () use ($user) {
                $res = $this->send(fn () => Http::acceptJson()->timeout(15)->get(self::ZONE_LOOKUP, ['user' => $user]));
                $url = $res->json('url');

                if (! $url) {
                    throw new AutotaskException('Autotask could not find a zone for user '.$user.'. Check AUTOTASK_USERNAME.');
                }

                return $url;
            });
        }

        $zone = rtrim((string) $zone, '/');

        return preg_match('#/v1\.0$#i', $zone) ? $zone.'/' : $zone.'/V1.0/';
    }

    private function http(): PendingRequest
    {
        if (! $this->configured()) {
            throw new AutotaskException('Autotask is not set up. Add AUTOTASK_USERNAME, AUTOTASK_SECRET and AUTOTASK_INTEGRATION_CODE to .env.');
        }

        return Http::baseUrl($this->baseUrl())
            ->withHeaders([
                'ApiIntegrationCode' => (string) config('services.autotask.integration_code'),
                'UserName' => (string) config('services.autotask.username'),
                'Secret' => (string) config('services.autotask.secret'),
            ])
            ->acceptJson()
            ->asJson()
            ->timeout(30)
            ->connectTimeout(10);
    }

    /**
     * POST {entity}/query and follow nextPageUrl.
     *
     * @param  array<int, array<string, mixed>>  $filter
     * @param  array<int, string>|null  $fields
     * @return array<int, array<string, mixed>>
     */
    public function query(string $entity, array $filter, ?array $fields = null): array
    {
        $body = ['filter' => $filter];

        if ($fields) {
            $body['IncludeFields'] = $fields;
        }

        $res = $this->send(fn () => $this->http()->post("{$entity}/query", $body));
        $items = $res->json('items') ?? [];
        $next = $res->json('pageDetails.nextPageUrl');
        $pages = 1;

        while ($next && $pages++ < self::MAX_PAGES) {
            $res = $this->send(fn () => $this->http()->get($next));
            $items = array_merge($items, $res->json('items') ?? []);
            $next = $res->json('pageDetails.nextPageUrl');
        }

        return $items;
    }

    /** @return array<int, array<string, mixed>> */
    public function activeCompanies(): array
    {
        return $this->query('Companies', [
            ['op' => 'eq', 'field' => 'isActive', 'value' => true],
        ], ['id', 'companyName', 'phone', 'address1', 'city', 'state', 'postalCode', 'isActive']);
    }

    /** Active contracts for one company. @return array<int, array<string, mixed>> */
    public function contractsFor(int $companyId): array
    {
        return $this->query('Contracts', [
            ['op' => 'eq', 'field' => 'companyID', 'value' => $companyId],
            ['op' => 'eq', 'field' => 'status', 'value' => 1],
        ], ['id', 'contractName', 'contractType', 'isDefaultContract', 'endDate']);
    }

    /** @return array<string, mixed>|null */
    public function findTicket(string $ticketNumber): ?array
    {
        $items = $this->query('Tickets', [
            ['op' => 'eq', 'field' => 'ticketNumber', 'value' => trim($ticketNumber)],
        ], ['id', 'ticketNumber', 'title', 'companyID']);

        return $items[0] ?? null;
    }

    /** @return array<int, array<string, mixed>> */
    public function billingCodes(): array
    {
        return $this->query('BillingCodes', [
            ['op' => 'eq', 'field' => 'isActive', 'value' => true],
        ]);
    }

    /**
     * Picklist values for a field, e.g. ('TicketCharges', 'chargeType').
     *
     * @return array<int, array{value: string, label: string, sortOrder: int}>
     */
    public function picklist(string $entity, string $field): array
    {
        $res = $this->send(fn () => $this->http()->get("{$entity}/entityInformation/fields"));

        foreach ($res->json('fields') ?? [] as $f) {
            if (strcasecmp($f['name'] ?? '', $field) === 0) {
                return array_map(
                    fn ($v) => ['value' => (string) ($v['value'] ?? ''), 'label' => (string) ($v['label'] ?? ''), 'sortOrder' => (int) ($v['sortOrder'] ?? 0)],
                    array_filter($f['picklistValues'] ?? [], fn ($v) => $v['isActive'] ?? true),
                );
            }
        }

        return [];
    }

    /** @param  array<string, mixed>  $charge  @return int new charge id */
    public function createContractCharge(int $contractId, array $charge): int
    {
        return $this->create("Contracts/{$contractId}/Charges", ['contractID' => $contractId] + $charge);
    }

    /** @param  array<string, mixed>  $charge  @return int new charge id */
    public function createTicketCharge(int $ticketId, array $charge): int
    {
        return $this->create("Tickets/{$ticketId}/Charges", ['ticketID' => $ticketId] + $charge);
    }

    /**
     * Open tickets assigned to someone (not in the closed statuses).
     *
     * @param  list<int>  $closed
     * @return array<int, array<string, mixed>>
     */
    public function ticketsFor(int $resourceId, array $closed): array
    {
        $filter = [['op' => 'eq', 'field' => 'assignedResourceID', 'value' => $resourceId]];

        if ($closed) {
            $filter[] = ['op' => 'notIn', 'field' => 'status', 'value' => $closed];
        }

        return $this->query('Tickets', $filter, ['id', 'ticketNumber', 'title', 'description', 'status', 'priority', 'dueDateTime', 'companyID', 'lastActivityDate', 'createDate']);
    }

    /** The role a person logs ticket time under (their default service desk role). */
    public function defaultRole(int $resourceId): ?int
    {
        $roles = $this->query('ResourceServiceDeskRoles', [
            ['op' => 'eq', 'field' => 'resourceID', 'value' => $resourceId],
            ['op' => 'eq', 'field' => 'isActive', 'value' => true],
        ], ['roleID', 'isDefault']);
        $pick = collect($roles)->firstWhere('isDefault', true) ?? ($roles[0] ?? null);

        if ($pick) {
            return (int) $pick['roleID'];
        }

        $any = $this->query('ResourceRoles', [
            ['op' => 'eq', 'field' => 'resourceID', 'value' => $resourceId],
            ['op' => 'eq', 'field' => 'isActive', 'value' => true],
        ], ['roleID']);

        return isset($any[0]['roleID']) ? (int) $any[0]['roleID'] : null;
    }

    /** @param  array<string, mixed>  $entry  @return int new time entry id */
    public function createTimeEntry(array $entry): int
    {
        return $this->create('TimeEntries', $entry);
    }

    /** Change a ticket (e.g. its status). @param  array<string, mixed>  $fields */
    public function updateTicket(int $ticketId, array $fields): void
    {
        $this->send(fn () => $this->http()->patch('Tickets', ['id' => $ticketId] + $fields));
    }

    /** @param  array<string, mixed>  $body */
    private function create(string $path, array $body): int
    {
        $res = $this->send(fn () => $this->http()->post($path, $body));
        $id = $res->json('itemId') ?? $res->json('item.id') ?? $res->json('id');

        if (! $id) {
            throw new AutotaskException('Autotask did not return the new id.');
        }

        return (int) $id;
    }

    /** Run a request and turn Autotask errors into one readable message. */
    private function send(callable $request): Response
    {
        try {
            /** @var Response $res */
            $res = $request();
        } catch (ConnectionException $e) {
            throw new AutotaskException('Could not reach Autotask: '.$e->getMessage(), 0, $e);
        }

        if ($res->successful()) {
            return $res;
        }

        $errors = $res->json('errors');
        $detail = is_array($errors) ? implode(' ', array_map('strval', $errors)) : trim(substr($res->body(), 0, 300));

        $hint = match ($res->status()) {
            401 => 'Autotask rejected the login. Check AUTOTASK_USERNAME, AUTOTASK_SECRET and AUTOTASK_INTEGRATION_CODE.',
            403 => 'The Autotask API user is not allowed to do this. Check its security level.',
            429 => 'Autotask is limiting requests right now. Try again in a minute.',
            default => 'Autotask error '.$res->status().'.',
        };

        throw new AutotaskException(trim($hint.' '.$detail));
    }
}
