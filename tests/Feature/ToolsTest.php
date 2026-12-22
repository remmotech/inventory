<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ToolsTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_tools_page_and_the_remmo_calculator_open()
    {
        $this->withoutVite();
        $this->actingAs(User::factory()->create());

        $this->get('/tools')->assertOk()->assertInertia(fn ($page) => $page->component('tools/index'));
        $this->get('/tools/calculator')->assertOk()->assertInertia(fn ($page) => $page->component('tools/calculator'));
        $this->get('/tools/clock')->assertOk()->assertInertia(fn ($page) => $page->component('tools/clock'));
    }

    public function test_tools_need_signing_in()
    {
        $this->get('/tools')->assertRedirect('/login');
    }
}
