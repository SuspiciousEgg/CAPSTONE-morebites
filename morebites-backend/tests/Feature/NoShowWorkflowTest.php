<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\InventoryBatch;
use App\Models\InventoryItem;
use App\Models\MenuItem;
use App\Models\Notification;
use App\Models\Order;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class NoShowWorkflowTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;
    private User $driver;
    private User $customerUser;
    private Customer $customer;
    private InventoryItem $dough;
    private MenuItem $pizza;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create([
            'role' => 'super_admin',
            'status' => 'Active',
            'allowed_pages' => ['Dashboard', 'Orders', 'Menu', 'Inventory', 'Dispatch', 'Reports', 'Customers'],
        ]);

        $this->driver = User::factory()->create([
            'name' => 'Rider Juan',
            'role' => 'driver',
            'phone' => '09171112222',
            'status' => 'Active',
        ]);

        $this->customerUser = User::factory()->create([
            'name' => 'NoShow Tester',
            'role' => 'customer',
            'phone' => '09179998888',
            'status' => 'Active',
        ]);

        $this->customer = Customer::create([
            'user_id' => $this->customerUser->id,
            'full_name' => 'NoShow Tester',
            'phone' => '09179998888',
            'delivery_address' => 'Poblacion, Dangcagan',
            'status' => 'ACTIVE',
            'registered_at' => now(),
        ]);

        $this->dough = InventoryItem::create([
            'name' => 'Pizza Dough',
            'category' => 'Ingredients',
            'stock' => 20,
            'unit' => 'pcs',
            'reorder_level' => 2,
        ]);
        InventoryBatch::create([
            'inventory_item_id' => $this->dough->id,
            'batch_no' => 'DOUGH-NS-01',
            'stock' => 20,
            'initial_stock' => 20,
            'date_placed' => now()->toDateString(),
            'expiry_date' => now()->addDays(30)->toDateString(),
            'status' => 'Sufficient',
        ]);

        $this->pizza = MenuItem::create([
            'name' => 'Classic Cheese Pizza',
            'category' => 'Pizza',
            'price' => 300.00,
            'has_sizes' => false,
            'available' => true,
        ]);

        $this->pizza->ingredients()->create([
            'inventory_item_id' => $this->dough->id,
            'qty_per_serving' => 1,
            'unit' => 'pcs',
        ]);
    }

    private function placeCustomerOrder(): Order
    {
        Sanctum::actingAs($this->customerUser);

        $res = $this->postJson('/api/customer/orders', [
            'full_name' => 'NoShow Tester',
            'phone' => '09179998888',
            'delivery_address' => 'Poblacion, Dangcagan',
            'payment_method' => 'COD',
            'latitude' => 7.6110,
            'longitude' => 125.0040,
            'items' => [
                [
                    'menu_item_id' => $this->pizza->id,
                    'name' => 'Classic Cheese Pizza',
                    'qty' => 1,
                    'unit_price' => 300.00,
                ],
            ],
        ]);

        $res->assertStatus(201);

        return Order::query()->findOrFail($res->json('data.db_id'));
    }

    public function test_driver_reports_no_show_with_photo_and_staff_can_resume_delivery(): void
    {
        Storage::fake('public');

        $order = $this->placeCustomerOrder();
        $order->update([
            'driver_id' => $this->driver->id,
            'status' => 'Out for Delivery',
            'assigned_at' => now(),
        ]);

        // Driver reports No-Show with gate photo proof (1x1 valid PNG, no GD extension required)
        Sanctum::actingAs($this->driver);
        $tinyPng = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
        $photo = UploadedFile::fake()->createWithContent('gate-proof.png', $tinyPng);

        $reportRes = $this->post('/api/driver/orders/'.$order->id.'/no-show', [
            'notes' => 'Waited 15 mins at gate, phone unreachable.',
            'no_show_proof' => $photo,
        ], ['Accept' => 'application/json']);

        $reportRes->assertStatus(200);
        $reportRes->assertJsonPath('data.status', 'No-Show Pending');
        $this->assertNotEmpty($reportRes->json('data.no_show_proof'));

        $order->refresh();
        $this->assertSame('No-Show Pending', $order->status);
        $this->assertNotNull($order->no_show_reported_at);
        $this->assertSame($this->driver->id, $order->no_show_reported_by);

        // Staff notification created for No-Show review
        $this->assertTrue(
            Notification::query()
                ->whereNull('user_id')
                ->where('type', 'order_no_show_pending')
                ->exists()
        );

        // Ingredients remain deducted
        $this->dough->refresh();
        $this->assertEquals(19.0, (float) $this->dough->stock);

        // Staff calls customer, reaches them, and resumes delivery
        Sanctum::actingAs($this->owner);
        $resumeRes = $this->postJson('/api/orders/'.$order->id.'/resume-delivery');
        $resumeRes->assertStatus(200);
        $resumeRes->assertJsonPath('data.status', 'Out for Delivery');

        $this->customer->refresh();
        $this->assertSame(0, (int) $this->customer->no_show_count);
    }

    public function test_confirming_no_show_keeps_ingredients_deducted_tracks_loss_and_enforces_three_strike_blocklist(): void
    {
        // Strike 1
        $order1 = $this->placeCustomerOrder();
        $order1->update(['driver_id' => $this->driver->id, 'status' => 'Out for Delivery']);

        Sanctum::actingAs($this->driver);
        $this->postJson('/api/driver/orders/'.$order1->id.'/no-show', [
            'notes' => 'No answer at drop-off.',
        ])->assertStatus(200);

        Sanctum::actingAs($this->owner);
        $confirm1 = $this->postJson('/api/orders/'.$order1->id.'/confirm-no-show', [
            'notes' => 'Store confirmed unreachable after 2 calls.',
        ]);
        $confirm1->assertStatus(200);
        $confirm1->assertJsonPath('data.status', 'No-Show');
        $confirm1->assertJsonPath('auto_blocklisted', false);
        $confirm1->assertJsonPath('customer_no_show_count', 1);

        // Rider's live tracking poll immediately sees confirmed No-Show + staff verification note
        Sanctum::actingAs($this->driver);
        $driverTracking = $this->getJson('/api/driver/orders/'.$order1->id.'/tracking');
        $driverTracking->assertStatus(200);
        $driverTracking->assertJsonPath('data.status', 'No-Show');
        $driverTracking->assertJsonPath('data.raw_status', 'No-Show');
        $driverTracking->assertJsonPath('data.no_show_notes', 'Store confirmed unreachable after 2 calls.');
        $this->assertNotEmpty($driverTracking->json('data.no_show_confirmed_at'));

        Sanctum::actingAs($this->owner);

        // Cooked dough is NOT restocked (20 -> 19)
        $this->dough->refresh();
        $this->assertEquals(19.0, (float) $this->dough->stock);

        // Customer has 1 strike (warning)
        $this->customer->refresh();
        $this->assertSame(1, (int) $this->customer->no_show_count);
        $this->assertSame('warning', $this->customer->noShowRiskLevel());
        $this->assertFalse($this->customer->isBlocklisted());

        // Reports track No-Show Loss separately without inflating Total Sales Today
        $reportRes = $this->getJson('/api/reports');
        $reportRes->assertStatus(200);
        $this->assertEquals(0.0, (float) $reportRes->json('data.stats.total_sales_today'));
        $this->assertSame(1, (int) $reportRes->json('data.no_show_summary.no_show_count'));
        $this->assertEquals((float) $order1->total, (float) $reportRes->json('data.no_show_summary.no_show_loss'));

        // Strike 2 -> high_risk
        $order2 = $this->placeCustomerOrder();
        $order2->update(['driver_id' => $this->driver->id, 'status' => 'Out for Delivery']);

        // Order list surfaces prior no-show risk badge for staff
        Sanctum::actingAs($this->owner);
        $ordersListRes = $this->getJson('/api/orders');
        $order2Payload = collect($ordersListRes->json('data'))->firstWhere('db_id', $order2->id);
        $this->assertSame(1, $order2Payload['customer_no_show_count']);
        $this->assertSame('warning', $order2Payload['customer_no_show_risk']);

        $this->postJson('/api/orders/'.$order2->id.'/confirm-no-show', [
            'notes' => 'Second no-show.',
        ])->assertStatus(200)->assertJsonPath('auto_blocklisted', false);

        $this->customer->refresh();
        $this->assertSame(2, (int) $this->customer->no_show_count);
        $this->assertSame('high_risk', $this->customer->noShowRiskLevel());

        // Strike 3 -> automatic blocklist
        $order3 = $this->placeCustomerOrder();
        $order3->update(['driver_id' => $this->driver->id, 'status' => 'Out for Delivery']);

        Sanctum::actingAs($this->owner);
        $confirm3 = $this->postJson('/api/orders/'.$order3->id.'/confirm-no-show', [
            'notes' => 'Third no-show.',
        ]);
        $confirm3->assertStatus(200);
        $confirm3->assertJsonPath('auto_blocklisted', true);
        $confirm3->assertJsonPath('customer_no_show_count', 3);

        $this->customer->refresh();
        $this->assertTrue($this->customer->isBlocklisted());
        $this->assertSame('BLOCKLISTED', $this->customer->status);

        // Stock was deducted for all 3 cooked pizzas and never restocked (20 - 3 = 17)
        $this->dough->refresh();
        $this->assertEquals(17.0, (float) $this->dough->stock);

        // 4th order attempt is blocked with HTTP 403
        Sanctum::actingAs($this->customerUser);
        $blockedRes = $this->postJson('/api/customer/orders', [
            'full_name' => 'NoShow Tester',
            'phone' => '09179998888',
            'delivery_address' => 'Poblacion, Dangcagan',
            'payment_method' => 'COD',
            'latitude' => 7.6110,
            'longitude' => 125.0040,
            'items' => [
                [
                    'menu_item_id' => $this->pizza->id,
                    'name' => 'Classic Cheese Pizza',
                    'qty' => 1,
                    'unit_price' => 300.00,
                ],
            ],
        ]);
        $blockedRes->assertStatus(403);
        $blockedRes->assertJsonPath('code', 'CUSTOMER_BLOCKLISTED');

        // Owner reinstates customer and resets strikes
        Sanctum::actingAs($this->owner);
        $reinstateRes = $this->postJson('/api/customers/'.$this->customer->id.'/reinstate', [
            'reset_strikes' => true,
        ]);
        $reinstateRes->assertStatus(200);
        $reinstateRes->assertJsonPath('data.is_blocklisted', false);
        $reinstateRes->assertJsonPath('data.no_show_count', 0);

        // Customer can place orders again after reinstatement
        $order4 = $this->placeCustomerOrder();
        $this->assertNotNull($order4->id);
    }

    public function test_pre_cook_cancellation_still_restocks_ingredients(): void
    {
        $order = $this->placeCustomerOrder();
        $this->dough->refresh();
        $this->assertEquals(19.0, (float) $this->dough->stock);

        Sanctum::actingAs($this->owner);
        $this->patchJson('/api/orders/'.$order->id.'/status', [
            'status' => 'Cancelled',
            'cancellation_reason' => 'Customer changed mind before cooking',
        ])->assertStatus(200);

        $this->dough->refresh();
        $this->assertEquals(20.0, (float) $this->dough->stock);
    }

    public function test_driver_cannot_complete_or_overwrite_no_show_pending_or_confirmed_order(): void
    {
        $order = $this->placeCustomerOrder();
        $order->update(['driver_id' => $this->driver->id, 'status' => 'Out for Delivery']);

        Sanctum::actingAs($this->driver);
        $this->postJson('/api/driver/orders/'.$order->id.'/no-show', [
            'notes' => 'Customer unreachable at gate.',
        ])->assertStatus(200);

        // Driver cannot bypass No-Show Pending via normal status endpoint
        $this->patchJson('/api/driver/orders/'.$order->id.'/status', [
            'status' => 'Delivered',
        ])->assertStatus(422);

        $order->refresh();
        $this->assertSame('No-Show Pending', $order->status);

        // Staff confirms No-Show -> driver still cannot overwrite to Delivered/Completed
        Sanctum::actingAs($this->owner);
        $this->postJson('/api/orders/'.$order->id.'/confirm-no-show', [
            'notes' => 'Confirmed unreachable.',
        ])->assertStatus(200);

        Sanctum::actingAs($this->driver);
        $this->patchJson('/api/driver/orders/'.$order->id.'/status', [
            'status' => 'Delivered',
        ])->assertStatus(422);

        $order->refresh();
        $this->assertSame('No-Show', $order->status);
    }

    public function test_no_show_pending_stays_on_dispatch_map_and_tracking_timeline_is_valid(): void
    {
        Storage::fake('public');
        $order = $this->placeCustomerOrder();
        $order->update(['driver_id' => $this->driver->id, 'status' => 'Out for Delivery']);

        Sanctum::actingAs($this->driver);
        $tinyPng = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
        $this->post('/api/driver/orders/'.$order->id.'/no-show', [
            'notes' => 'No one at address for 12 mins.',
            'no_show_proof' => UploadedFile::fake()->createWithContent('gate.png', $tinyPng),
        ], ['Accept' => 'application/json'])->assertStatus(200);

        // Dispatch monitoring & fleet map still include No-Show Pending
        Sanctum::actingAs($this->owner);
        $dispatchRes = $this->getJson('/api/dispatch')->assertStatus(200);
        $monRow = collect($dispatchRes->json('data.monitoring'))->firstWhere('db_id', $order->id);
        $this->assertNotNull($monRow);
        $this->assertSame('No-Show Pending', $monRow['status']);

        $fleetRes = $this->getJson('/api/dispatch/fleet')->assertStatus(200);
        $fleetRow = collect($fleetRes->json('data.deliveries'))->firstWhere('db_id', $order->id);
        $this->assertNotNull($fleetRow);
        $this->assertSame('No-Show Pending', $fleetRow['status']);

        // Customer tracking returns no-show notes/proof and preserves completed earlier steps
        Sanctum::actingAs($this->customerUser);
        $trackPending = $this->getJson('/api/customer/orders/'.$order->id.'/tracking')->assertStatus(200);
        $trackPending->assertJsonPath('data.status', 'No-Show Pending');
        $trackPending->assertJsonPath('data.no_show_notes', 'No one at address for 12 mins.');
        $this->assertNotEmpty($trackPending->json('data.no_show_proof'));
        $this->assertSame('complete', $trackPending->json('data.timeline.0.state'));
        $this->assertSame('complete', $trackPending->json('data.timeline.1.state'));
        $this->assertSame('active', $trackPending->json('data.timeline.2.state'));

        // Resume clears stale no_show_notes and no_show_proof
        Sanctum::actingAs($this->owner);
        $this->postJson('/api/orders/'.$order->id.'/resume-delivery')->assertStatus(200);
        $order->refresh();
        $this->assertSame('Out for Delivery', $order->status);
        $this->assertNull($order->no_show_notes);
        $this->assertNull($order->no_show_proof);
        $this->assertNull($order->no_show_reported_at);
        $this->assertNull($order->no_show_reported_by);

        // Confirming No-Show moves order into Driver's Delivered/History query and updates customer timeline
        $this->postJson('/api/orders/'.$order->id.'/confirm-no-show', [
            'notes' => 'Confirmed no-show on final attempt.',
        ])->assertStatus(200);

        Sanctum::actingAs($this->customerUser);
        $trackConfirmed = $this->getJson('/api/customer/orders/'.$order->id.'/tracking')->assertStatus(200);
        $trackConfirmed->assertJsonPath('data.status', 'No-Show');
        $trackConfirmed->assertJsonPath('data.timeline.3.key', 'No-Show');
        $trackConfirmed->assertJsonPath('data.timeline.3.state', 'active');

        Sanctum::actingAs($this->driver);
        $historyRes = $this->getJson('/api/driver/orders?status=Delivered')->assertStatus(200);
        $found = collect($historyRes->json('data'))->firstWhere('db_id', $order->id);
        $this->assertNotNull($found);
        $this->assertSame('No-Show', $found['status']);
    }

    public function test_confirm_no_show_rejects_walk_in_and_undispatched_orders(): void
    {
        // Pending (undispatched) Online Order cannot be marked No-Show
        $pendingOrder = $this->placeCustomerOrder();
        Sanctum::actingAs($this->owner);
        $this->postJson('/api/orders/'.$pendingOrder->id.'/confirm-no-show', [
            'notes' => 'Should fail',
        ])->assertStatus(422);

        // Walk-in (Dine-in) order cannot be marked No-Show
        $posRes = $this->postJson('/api/orders', [
            'customer_name' => 'Walk-in Guest',
            'order_type' => 'Dine-in',
            'items' => [
                [
                    'menu_item_id' => $this->pizza->id,
                    'name' => 'Classic Cheese Pizza',
                    'qty' => 1,
                    'unit_price' => 300.00,
                ],
            ],
        ])->assertStatus(201);

        $walkInId = $posRes->json('data.db_id');
        $this->postJson('/api/orders/'.$walkInId.'/confirm-no-show', [
            'notes' => 'Should fail for walk-in',
        ])->assertStatus(422);
    }
}
