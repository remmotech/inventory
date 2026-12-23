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

    public function test_yom_tov_is_a_day_off_by_itself_and_erev_is_a_normal_day()
    {
        // Nothing saved. 2027: Pesach Thu Apr 22, Erev Pesach Wed Apr 21; Shavuos Tue Jun 11 (2027-06-11 is Fri).
        $this->assertSame(0.0, WorkClock::target($this->day('2027-04-22')));
        $this->assertSame('Pesach', WorkClock::dayOff($this->day('2027-04-22'))?->label);
        $this->assertSame(9.0, WorkClock::target($this->day('2027-04-21')));  // Erev Pesach: a full day
        $this->assertSame(9.0, WorkClock::target($this->day('2027-04-20')));

        $next = WorkClock::upcoming($this->day('2027-04-01'));
        $this->assertSame('2027-04-22', $next[0]['date']);
        $this->assertNotContains('Erev Pesach', array_column($next, 'label'));

        // A saved day on a Yom Tov date wins.
        DayOff::create(['date' => '2027-04-23', 'label' => 'Office closed']);
        $this->assertSame('Office closed', WorkClock::upcoming($this->day('2027-04-01'))[1]['label']);
    }

    public function test_the_days_off_page_is_out_of_the_settings_menu_but_still_works()
    {
        $this->withoutVite();
        $admin = User::factory()->create(['is_admin' => true]);
        $this->actingAs($admin)->get('/admin/days-off')->assertOk();
        $this->assertStringNotContainsString("href: '/admin/days-off'", file_get_contents(resource_path('js/components/settings-nav.ts')));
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
