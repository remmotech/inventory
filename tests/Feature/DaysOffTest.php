<?php

namespace Tests\Feature;

use App\Models\DayOff;
use App\Models\User;
use App\Services\Autotask\WorkClock;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DaysOffTest extends TestCase
{
    use RefreshDatabase;

    private function day(string $d): CarbonImmutable
    {
        return CarbonImmutable::parse($d, 'America/New_York');
    }

    public function test_days_off_and_short_days_change_the_clock()
    {
        $dov = User::factory()->create();
        $sara = User::factory()->create();
        DayOff::create(['date' => '2027-10-02', 'label' => 'Rosh Hashanah']);                          // everyone, Sat anyway
        DayOff::create(['date' => '2027-10-01', 'label' => 'Erev Rosh Hashanah', 'ends_at' => '11:00']); // Fri: 9–11 instead of 9–12
        DayOff::create(['date' => '2027-04-22', 'label' => 'Pesach']);                                 // Thu: off
        DayOff::create(['date' => '2027-04-26', 'label' => 'Vacation', 'user_id' => $dov->id]);       // Mon: Dov only
        DayOff::create(['date' => '2027-04-27', 'label' => 'Erev Shevi’i', 'ends_at' => '20:00']);    // later than 6pm: still 6pm

        $this->assertSame(2.0, WorkClock::target($this->day('2027-10-01')));
        $this->assertSame(0.0, WorkClock::target($this->day('2027-04-22')));
        $this->assertNull(WorkClock::level(9, $this->day('2027-04-22')));
        $this->assertSame(0.0, WorkClock::target($this->day('2027-04-26'), $dov->id));
        $this->assertSame(9.0, WorkClock::target($this->day('2027-04-26'), $sara->id));
        $this->assertSame(9.0, WorkClock::target($this->day('2027-04-27')));
        // 1.8 of 2 hours on the short Friday = 90%: Diamond.
        $this->assertSame('diamond', WorkClock::level(1.8, $this->day('2027-10-01'), $dov->id));
    }

    public function test_admins_add_yom_tov_for_a_year_and_days_off()
    {
        $this->withoutVite();
        $admin = User::factory()->create(['is_admin' => true]);

        $this->actingAs($admin)->post('/admin/days-off/yom-tov', ['year' => 2027, 'erev_ends_at' => '13:00'])->assertRedirect();
        $this->assertSame(20, DayOff::count());
        $this->assertSame('Pesach', DayOff::whereDate('date', '2027-04-22')->value('label'));
        $this->assertSame('13:00', DayOff::whereDate('date', '2027-10-01')->value('ends_at'));
        $this->assertNull(DayOff::whereDate('date', '2027-10-11')->value('ends_at')); // Yom Kippur
        // Again: nothing doubled.
        $this->actingAs($admin)->post('/admin/days-off/yom-tov', ['year' => 2027, 'erev_ends_at' => '13:00']);
        $this->assertSame(20, DayOff::count());

        $this->actingAs($admin)->post('/admin/days-off', ['from' => '2027-04-24', 'to' => '2027-04-26', 'label' => 'Chol Hamoed'])->assertRedirect();
        $this->assertSame(23, DayOff::count());
        $id = DayOff::where('label', 'Chol Hamoed')->value('id');
        $this->actingAs($admin)->delete("/admin/days-off/{$id}")->assertRedirect();
        $this->assertSame(22, DayOff::count());

        $this->actingAs($admin)->get('/admin/days-off')->assertOk()->assertInertia(fn ($page) => $page->component('admin/days-off'));
        $this->actingAs(User::factory()->create())->get('/admin/days-off')->assertForbidden();
    }
}
