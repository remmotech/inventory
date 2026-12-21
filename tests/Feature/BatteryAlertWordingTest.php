<?php

namespace Tests\Feature;

use App\Console\Commands\CheckInventoryAlerts;
use App\Models\Tracker;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class BatteryAlertWordingTest extends TestCase
{
    use RefreshDatabase;

    private function tag(array $attributes): Tracker
    {
        return Tracker::forceCreate(array_merge([
            'label' => 'white tag',
            'model' => Tracker::SMARTTAG2,
            'battery_type' => 'CR2032',
            'battery_life_days' => 500,
            'warn_days_before' => 30,
        ], $attributes));
    }

    public function test_a_run_out_date_in_the_past_is_not_called_a_prediction()
    {
        // The real case: the tag said "low" on Nov 3, the alert went out on Dec 19.
        $this->travelTo(Carbon::parse('2026-12-19 08:00'));
        $tag = $this->tag(['synced_battery_level' => 'LOW', 'synced_battery_at' => Carbon::parse('2026-11-03 10:00')]);

        $text = CheckInventoryAlerts::batteryDetail($tag);

        $this->assertStringContainsString('battery probably ran out around Dec 3', $text);
        $this->assertStringContainsString('last reported “low” on Nov 3 and hasn’t reported since', $text);
        $this->assertStringNotContainsString('predicted to run out', $text);
        $this->assertStringNotContainsString('2026-12-03', $text);
    }

    public function test_a_fresh_reading_gives_a_future_estimate()
    {
        $this->travelTo(Carbon::parse('2026-12-19 08:00'));
        $tag = $this->tag(['synced_battery_level' => 'LOW', 'synced_battery_at' => Carbon::parse('2026-12-18 10:00')]);

        $text = CheckInventoryAlerts::batteryDetail($tag);

        $this->assertMatchesRegularExpression('/^battery expected to run out in \d+ days \(around Jan \d+, 2027\)/', $text);
        $this->assertStringContainsString('the tag reported “low” on Dec 18', $text);
        $this->assertStringNotContainsString('hasn’t reported since', $text);
    }

    public function test_a_tracker_without_tag_readings_says_the_change_is_overdue()
    {
        $this->travelTo(Carbon::parse('2026-12-19 08:00'));
        $tag = $this->tag(['model' => 'AirTag', 'battery_life_days' => 365, 'battery_opened_at' => Carbon::parse('2025-12-01')]);

        $this->assertMatchesRegularExpression('/^battery change overdue by \d+ days \(was due (Nov|Dec) \d+\)$/', CheckInventoryAlerts::batteryDetail($tag));
    }
}
