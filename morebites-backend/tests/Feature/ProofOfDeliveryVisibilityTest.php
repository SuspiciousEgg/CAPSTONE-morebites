<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\Order;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ProofOfDeliveryVisibilityTest extends TestCase
{
    use RefreshDatabase;

    public function test_admin_and_customer_endpoints_expose_rider_uploaded_proof_of_delivery_photo(): void
    {
        $owner = User::factory()->create(['role' => 'super_admin', 'status' => 'Active']);
        $driver = User::factory()->create(['role' => 'driver', 'name' => 'John Rider', 'status' => 'Active']);
        $customerUser = User::factory()->create(['role' => 'customer', 'name' => 'Ana Buyer', 'status' => 'Active']);
        $customer = Customer::query()->create([
            'user_id' => $customerUser->id,
            'customer_code' => 'CUST-777',
            'full_name' => 'Ana Buyer',
            'email' => $customerUser->email,
            'phone' => '09171234567',
            'delivery_address' => 'Poblacion, Dangcagan, Bukidnon',
            'status' => 'ACTIVE',
            'registered_at' => now(),
        ]);

        $order = Order::query()->create([
            'order_code' => '#ORD-00777',
            'customer_id' => $customer->id,
            'customer_name' => 'Ana Buyer',
            'order_type' => 'Online Order',
            'total' => 450,
            'delivery_fee' => 40,
            'service_fee' => 20,
            'status' => 'Completed',
            'payment_method' => 'COD',
            'payment_status' => 'Paid',
            'delivery_address' => 'Poblacion, Dangcagan, Bukidnon',
            'driver_id' => $driver->id,
            'delivered_at' => now(),
            'proof_of_delivery' => '/storage/proofs/sample_delivery_proof.jpg',
        ]);

        // 1. Admin Orders endpoint exposes proof_of_delivery, driver_name, delivered_at_label
        $adminOrders = $this->actingAs($owner)->getJson('/api/orders');
        $adminOrders->assertOk();
        $row = collect($adminOrders->json('data'))->firstWhere('db_id', $order->id);
        $this->assertNotNull($row);
        $this->assertStringEndsWith('/storage/proofs/sample_delivery_proof.jpg', (string) $row['proof_of_delivery']);
        $this->assertSame('John Rider', $row['driver_name']);
        $this->assertNotEmpty($row['delivered_at_label']);

        // 2. Admin Reports endpoint exposes proof_of_delivery on all_records and delivery_records
        $adminReports = $this->actingAs($owner)->getJson('/api/reports');
        $adminReports->assertOk();
        $delivRow = collect($adminReports->json('data.delivery_records'))->firstWhere('id', '#ORD-00777');
        $this->assertNotNull($delivRow);
        $this->assertStringEndsWith('/storage/proofs/sample_delivery_proof.jpg', (string) $delivRow['proof_of_delivery']);

        // 3. Customer Orders & Tracking endpoints expose proof_of_delivery
        $custOrders = $this->actingAs($customerUser)->getJson('/api/customer/orders');
        $custOrders->assertOk();
        $custRow = collect($custOrders->json('data'))->firstWhere('db_id', $order->id);
        $this->assertNotNull($custRow);
        $this->assertStringEndsWith('/storage/proofs/sample_delivery_proof.jpg', (string) $custRow['proof_of_delivery']);

        $trackingRes = $this->actingAs($customerUser)->getJson("/api/customer/orders/{$order->id}/tracking");
        $trackingRes->assertOk();
        $this->assertStringEndsWith(
            '/storage/proofs/sample_delivery_proof.jpg',
            (string) $trackingRes->json('data.proof_of_delivery')
        );

        $adminTrackingRes = $this->actingAs($owner)->getJson("/api/orders/{$order->id}/tracking");
        $adminTrackingRes->assertOk();
        $this->assertStringEndsWith(
            '/storage/proofs/sample_delivery_proof.jpg',
            (string) $adminTrackingRes->json('data.proof_of_delivery')
        );
    }
}
