<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Customer;
use App\Support\Media;
use Illuminate\Http\Request;

class CustomerController extends Controller
{
    public function index(Request $request)
    {
        $query = Customer::query()
            ->whereNotNull('user_id')
            ->with('user')
            ->withCount('orders')
            ->withSum('orders', 'total')
            ->withCount(['orders as rider_rating_count' => fn ($q) => $q->whereNotNull('customer_rating')->where('order_type', 'Online Order')])
            ->withAvg(['orders as rider_rating_avg' => fn ($q) => $q->whereNotNull('customer_rating')->where('order_type', 'Online Order')], 'customer_rating')
            ->latest('registered_at');

        if ($status = $request->query('status')) {
            if ($status !== 'All Status') {
                if (strtoupper($status) === 'BLOCKLISTED') {
                    $query->where(function ($q) {
                        $q->where('is_blocklisted', true)->orWhere('status', 'BLOCKLISTED');
                    });
                } else {
                    $query->where('status', $status);
                }
            }
        }
        if ($search = $request->query('search')) {
            $query->where(function ($q) use ($search) {
                $q->where('full_name', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%")
                    ->orWhere('customer_code', 'like', "%{$search}%");
            });
        }

        $customers = $query->get()->map(fn (Customer $c) => $this->transform($c));

        $base = Customer::query()->whereNotNull('user_id');

        return response()->json([
            'data' => $customers,
            'meta' => [
                'stats' => [
                    'total' => (clone $base)->count(),
                    'active' => (clone $base)->where('status', 'ACTIVE')->where('is_blocklisted', false)->count(),
                    'new_month' => (clone $base)->where('registered_at', '>=', \App\Support\ManilaTime::startOfMonthUtc())->count(),
                    'frequent' => (clone $base)->withCount('orders')->get()->filter(fn ($c) => $c->orders_count >= 15)->count(),
                    'flagged' => (clone $base)->where('no_show_count', '>', 0)->count(),
                    'blocklisted' => (clone $base)->where(function ($q) {
                        $q->where('is_blocklisted', true)->orWhere('status', 'BLOCKLISTED');
                    })->count(),
                ],
            ],
        ]);
    }

    public function show(Customer $customer)
    {
        abort_unless($customer->user_id !== null, 404);

        $customer->load(['user', 'orders' => fn ($q) => $q->with('items')->latest()->take(10)]);
        $customer->loadCount('orders');
        $customer->loadSum('orders', 'total');
        $customer->loadCount(['orders as rider_rating_count' => fn ($q) => $q->whereNotNull('customer_rating')->where('order_type', 'Online Order')]);
        $customer->loadAvg(['orders as rider_rating_avg' => fn ($q) => $q->whereNotNull('customer_rating')->where('order_type', 'Online Order')], 'customer_rating');

        $history = $customer->orders->map(fn ($o) => [
            'id' => $o->order_code,
            'datetime' => \App\Support\ManilaTime::format($o->created_at, 'M d, Y h:i A'),
            'items' => $o->items->sum('qty').' items',
            'total' => (float) $o->total,
            'status' => $o->status === 'Completed' ? 'Delivered' : $o->status,
        ]);

        return response()->json([
            'data' => [
                ...$this->transform($customer),
                'order_history' => $history,
            ],
        ]);
    }

    public function blocklist(Request $request, Customer $customer)
    {
        $user = $request->user();
        if (! $user || ! in_array($user->role, ['super_admin', 'admin'], true)) {
            abort(403, 'Only the Owner or Admin can blocklist customer accounts.');
        }

        $data = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $reason = trim((string) ($data['reason'] ?? ''));
        if ($reason === '') {
            $reason = $customer->no_show_count > 0
                ? "Blocklisted due to {$customer->no_show_count} no-show delivery incident(s)."
                : 'Blocklisted by store management.';
        }

        $customer->update([
            'is_blocklisted' => true,
            'status' => 'BLOCKLISTED',
            'blocklisted_at' => now(),
            'blocklist_reason' => $reason,
        ]);

        ActivityLog::query()->create([
            'actor' => $user->name ?: 'Owner',
            'action' => "Blocklisted customer {$customer->full_name} ({$customer->customer_code}): {$reason}",
        ]);

        return response()->json([
            'message' => 'Customer has been blocklisted and can no longer place new orders.',
            'data' => $this->transform($customer->fresh()->load('user')),
        ]);
    }

    public function reinstate(Request $request, Customer $customer)
    {
        $user = $request->user();
        if (! $user || ! in_array($user->role, ['super_admin', 'admin'], true)) {
            abort(403, 'Only the Owner or Admin can reinstate customer accounts.');
        }

        $resetStrikes = (bool) $request->boolean('reset_strikes', false);

        $updates = [
            'is_blocklisted' => false,
            'status' => 'ACTIVE',
            'blocklisted_at' => null,
            'blocklist_reason' => null,
        ];
        if ($resetStrikes) {
            $updates['no_show_count'] = 0;
            $updates['last_no_show_at'] = null;
        }

        $customer->update($updates);

        ActivityLog::query()->create([
            'actor' => $user->name ?: 'Owner',
            'action' => "Reinstated customer {$customer->full_name} ({$customer->customer_code})".($resetStrikes ? ' (strikes reset)' : ''),
        ]);

        return response()->json([
            'message' => 'Customer account has been reinstated.',
            'data' => $this->transform($customer->fresh()->load('user')),
        ]);
    }

    private function transform(Customer $c): array
    {
        $last = $c->relationLoaded('orders')
            ? $c->orders->first()
            : $c->orders()->latest()->first();

        $user = $c->relationLoaded('user') ? $c->user : ($c->user_id ? $c->user()->first() : null);

        $ratingCount = (int) ($c->rider_rating_count ?? $c->orders()->whereNotNull('customer_rating')->where('order_type', 'Online Order')->count());
        $ratingAvg = $c->rider_rating_avg !== null
            ? (float) $c->rider_rating_avg
            : ($ratingCount > 0 ? (float) $c->orders()->whereNotNull('customer_rating')->where('order_type', 'Online Order')->avg('customer_rating') : null);

        $ratingText = $ratingCount > 0 && $ratingAvg !== null
            ? 'Rider rating: '.number_format($ratingAvg, 1).' average from '.$ratingCount.' '.($ratingCount === 1 ? 'delivery' : 'deliveries')
            : 'No ratings yet';

        $isExpired = $c->points_expire_at !== null && now()->greaterThan($c->points_expire_at);
        $points = $isExpired ? 0 : (int) ($c->loyalty_points ?? 0);
        $expiryFormatted = \App\Support\ManilaTime::format($c->points_expire_at, 'M d, Y');

        return [
            'id' => $c->customer_code,
            'db_id' => $c->id,
            'name' => $c->full_name,
            'phone' => $c->phone,
            'email' => $c->email,
            'photo' => $user?->photo ? Media::url($user->photo) : null,
            'address' => $c->delivery_address,
            'registered' => \App\Support\ManilaTime::format($c->registered_at, 'M d, Y'),
            'registeredFull' => \App\Support\ManilaTime::format($c->registered_at, 'M d, Y h:i A'),
            'orders' => $c->orders_count ?? $c->orders()->count(),
            'spent' => (float) ($c->orders_sum_total ?? 0),
            'lastOrder' => \App\Support\ManilaTime::format($last?->created_at, 'M d, Y') ?? '-',
            'status' => $c->isBlocklisted() ? 'BLOCKLISTED' : $c->status,
            'no_show_count' => (int) ($c->no_show_count ?? 0),
            'no_show_risk' => $c->noShowRiskLevel(),
            'last_no_show_at' => \App\Support\ManilaTime::format($c->last_no_show_at, 'M d, Y h:i A'),
            'is_blocklisted' => $c->isBlocklisted(),
            'blocklisted_at' => \App\Support\ManilaTime::format($c->blocklisted_at, 'M d, Y h:i A'),
            'blocklist_reason' => $c->blocklist_reason,
            'rider_rating_avg' => $ratingAvg !== null ? round($ratingAvg, 1) : null,
            'rider_rating_count' => $ratingCount,
            'rider_rating_text' => $ratingText,
            'loyalty_points' => $points,
            'points_expire_at' => $expiryFormatted,
            'points_expire_at_raw' => $c->points_expire_at?->toIso8601String(),
            'points_expired' => $isExpired,
        ];
    }
}
