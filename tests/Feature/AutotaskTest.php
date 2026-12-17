<?php

namespace Tests\Feature;

use App\Models\Charge;
use App\Models\Customer;
use App\Models\Item;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class AutotaskTest extends TestCase
{
    use RefreshDatabase;

    private const ZONE = 'https://webservices99.autotask.net/ATServicesRest/V1.0/';

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create());

        config([
            'services.autotask.username' => 'api@example.com',
            'services.autotask.secret' => 'secret',
            'services.autotask.integration_code' => 'CODE',
            'services.autotask.zone_url' => null,
            'services.autotask.billing_code_taxable' => '3001',
            'services.autotask.billing_code_nontaxable' => '3002',
            'services.autotask.charge_type' => 1,
        ]);
        Http::preventStrayRequests();
    }

    private function fakeAutotask(array $extra = []): void
    {
        Http::fake($extra + [
            'webservices.autotask.net/*zoneInformation*' => Http::response(['url' => self::ZONE]),
            self::ZONE.'Companies/query' => Http::response([
                'items' => [
                    ['id' => 501, 'companyName' => 'Big Client LLC', 'phone' => '555-0101', 'address1' => '1 Main St', 'city' => 'Brooklyn', 'state' => 'NY', 'postalCode' => '11201', 'isActive' => true],
                    ['id' => 502, 'companyName' => 'Other Co', 'isActive' => true],
                ],
                'pageDetails' => ['nextPageUrl' => null],
            ]),
            self::ZONE.'Contracts/query' => Http::response([
                'items' => [['id' => 77, 'contractName' => 'Block hours', 'isDefaultContract' => true]],
                'pageDetails' => ['nextPageUrl' => null],
            ]),
            self::ZONE.'Contracts/77/Charges' => Http::response(['itemId' => 9001]),
            self::ZONE.'Tickets/query' => Http::response([
                'items' => [['id' => 444, 'ticketNumber' => 'T20261216.0042', 'companyID' => 501]],
                'pageDetails' => ['nextPageUrl' => null],
            ]),
            self::ZONE.'Tickets/444/Charges' => Http::response(['itemId' => 9002]),
        ]);
    }

    private function autotaskCustomer(): Customer
    {
        $c = new Customer(['name' => 'Big Client LLC']);
        $c->forceFill(['source' => Customer::SOURCE_AUTOTASK, 'autotask_id' => 501])->save();

        return $c;
    }

    public function test_sync_imports_companies_and_deactivates_missing_ones()
    {
        $this->fakeAutotask();
        $gone = new Customer(['name' => 'Gone Inc']);
        $gone->forceFill(['source' => Customer::SOURCE_AUTOTASK, 'autotask_id' => 999])->save();
        Customer::create(['name' => 'Walk-in']);

        $this->post('/autotask/sync')->assertRedirect();

        $big = Customer::where('autotask_id', 501)->sole();
        $this->assertSame('Big Client LLC', $big->name);
        $this->assertSame(Customer::SOURCE_AUTOTASK, $big->source);
        $this->assertSame('1 Main St, Brooklyn, NY 11201', $big->address);
        $this->assertFalse($gone->fresh()->is_active);
        $this->assertTrue(Customer::where('name', 'Walk-in')->sole()->is_active);

        Http::assertSent(fn (Request $r) => $r->hasHeader('ApiIntegrationCode', 'CODE')
            && $r->hasHeader('UserName', 'api@example.com')
            && str_ends_with($r->url(), 'Companies/query'));
    }

    public function test_sale_to_autotask_customer_posts_a_contract_charge()
    {
        $this->fakeAutotask();
        $customer = $this->autotaskCustomer();
        $item = Item::create(['name' => 'Ubiquiti U7 Pro', 'type' => 'sellable', 'quantity' => 3, 'status' => 'available']);

        $this->post('/sales', [
            'item_id' => $item->id, 'quantity' => 1, 'sold_at' => '2026-12-16',
            'seller_price' => 189, 'bought_tax_exempt' => false, 'markup_percent' => 13, 'tax_percent' => 8.875,
            'customer_id' => $customer->id,
            'send_to_autotask' => true, 'autotask_target' => 'contract', 'autotask_contract_id' => 77,
        ])->assertRedirect();

        $charge = Charge::sole();
        $this->assertSame(Charge::STATUS_POSTED, $charge->status);
        $this->assertSame(9001, (int) $charge->autotask_charge_id);
        $this->assertSame(77, (int) $customer->fresh()->autotask_default_contract_id);

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), 'Contracts/77/Charges')
            && $r['contractID'] === 77
            && $r['billingCodeID'] === 3002 // tax charged → non-taxable invoice
            && $r['unitQuantity'] == 1
            && abs($r['unitPrice'] - 232.52) < 0.01
            && $r['name'] === 'Ubiquiti U7 Pro'
            && $r['datePurchased'] === '2026-12-16T00:00:00Z');
    }

    public function test_ticket_charge_checks_the_ticket_belongs_to_the_customer()
    {
        $this->fakeAutotask();
        $customer = $this->autotaskCustomer();

        $this->post("/customers/{$customer->id}/charges", [
            'name' => 'Cable', 'quantity' => 1, 'unit_price' => 20, 'taxable' => true, 'charged_at' => '2026-12-16',
            'send_to_autotask' => true, 'autotask_target' => 'ticket', 'autotask_ticket_number' => 'T20261216.0042',
        ])->assertRedirect();

        $charge = Charge::sole();
        $this->assertSame(Charge::STATUS_POSTED, $charge->status);
        $this->assertSame(444, (int) $charge->autotask_ticket_id);
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), 'Tickets/444/Charges') && $r['billingCodeID'] === 3001);
    }

    public function test_failed_post_is_kept_here_and_can_be_retried()
    {
        $this->fakeAutotask([
            self::ZONE.'Contracts/77/Charges' => Http::sequence()
                ->push(['errors' => ['BillingCodeID is not a Material Cost Code.']], 500)
                ->push(['itemId' => 9003]),
        ]);
        $customer = $this->autotaskCustomer();

        $this->post("/customers/{$customer->id}/charges", [
            'name' => 'Cable', 'quantity' => 1, 'unit_price' => 20, 'taxable' => true, 'charged_at' => '2026-12-16',
            'send_to_autotask' => true, 'autotask_target' => 'contract', 'autotask_contract_id' => 77,
        ])->assertRedirect();

        $charge = Charge::sole();
        $this->assertSame(Charge::STATUS_FAILED, $charge->status);
        $this->assertStringContainsString('Material Cost Code', $charge->autotask_error);

        $this->post("/charges/{$charge->id}/retry")->assertRedirect();

        $this->assertSame(Charge::STATUS_POSTED, $charge->fresh()->status);
        $this->assertSame(9003, (int) $charge->fresh()->autotask_charge_id);
    }

    public function test_unticking_send_to_autotask_keeps_the_charge_local()
    {
        $this->fakeAutotask();
        $customer = $this->autotaskCustomer();

        $this->post("/customers/{$customer->id}/charges", [
            'name' => 'Cable', 'quantity' => 1, 'unit_price' => 20, 'taxable' => true, 'charged_at' => '2026-12-16',
            'send_to_autotask' => false,
        ])->assertRedirect();

        $this->assertSame(Charge::STATUS_LOCAL, Charge::sole()->status);
        Http::assertNothingSent();
    }

    public function test_contract_choice_is_required_when_sending()
    {
        $this->fakeAutotask();
        $customer = $this->autotaskCustomer();

        $this->post("/customers/{$customer->id}/charges", [
            'name' => 'Cable', 'quantity' => 1, 'unit_price' => 20, 'taxable' => true, 'charged_at' => '2026-12-16',
            'send_to_autotask' => true, 'autotask_target' => 'contract',
        ])->assertSessionHasErrors('autotask_contract_id');
    }

    public function test_contracts_endpoint_and_connection_test()
    {
        $this->fakeAutotask([
            self::ZONE.'BillingCodes/query' => Http::response(['items' => [['id' => 3001, 'name' => 'Hardware (taxable)']], 'pageDetails' => []]),
            self::ZONE.'ContractCharges/entityInformation/fields' => Http::response(['fields' => [['name' => 'chargeType', 'picklistValues' => [['value' => '1', 'label' => 'Operational', 'isActive' => true]]]]]),
            self::ZONE.'TicketCharges/entityInformation/fields' => Http::response(['fields' => [['name' => 'costType', 'picklistValues' => [['value' => '1', 'label' => 'Operational', 'isActive' => true]]]]]),
        ]);
        $customer = $this->autotaskCustomer();

        $this->getJson("/autotask/customers/{$customer->id}/contracts")
            ->assertOk()
            ->assertJsonPath('contracts.0.id', 77)
            ->assertJsonPath('contracts.0.isDefault', true);

        $this->postJson('/settings/autotask/test')
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('billingCodes.0.id', 3001)
            ->assertJsonPath('chargeTypes.0.label', 'Operational');
    }

    public function test_bad_login_gives_a_readable_error()
    {
        Http::fake([
            'webservices.autotask.net/*' => Http::response(['url' => self::ZONE]),
            self::ZONE.'*' => Http::response(['errors' => ['Unauthorized']], 401),
        ]);

        $this->postJson('/settings/autotask/test')
            ->assertStatus(422)
            ->assertJsonPath('ok', false)
            ->assertJson(fn ($json) => $json->where('error', fn ($e) => str_contains($e, 'rejected the login'))->etc());
    }
}
