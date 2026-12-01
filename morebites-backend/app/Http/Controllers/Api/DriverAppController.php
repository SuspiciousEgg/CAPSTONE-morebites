<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Notification;
use App\Models\Order;
use App\Models\User;
use App\Support\Media;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class DriverAppController extends Controller
{
    public const DRIVER_STATUSES = [
        'Assigned',
        'Picked Up',
        'Out for Delivery',
        'Completed',
        'Delivered',
    ];

    public function login(Request $request)
    {
        $credentials = $request->validate([
            'phone' => ['required', 'string', 'regex:/^09\d{9}$/'],
            'password' => ['required', 'string'],
        ], [
            'phone.regex' => 'Enter a valid 11-digit Philippine mobile number starting with 09.',
        ]);

        $phone = $this->normalizePhone($credentials['phone']);

        $user = User::query()
            ->where(function ($query) use ($phone, $credentials) {
                $query->where('phone', $credentials['phone'])
                    ->orWhere('phone', $phone)
                    ->orWhereRaw("REPLACE(REPLACE(phone, ' ', ''), '-', '') = ?", [$phone]);
            })
            ->get()
            ->first(fn (User $u) => $u->hasRoleAccess('driver') || $u->role === 'driver');

        if (! $user || ! Hash::check($credentials['password'], $user->password)) {
            throw ValidationException::withMessages([
                'phone' => ['Incorrect phone number or password.'],
            ]);
        }

        $isBlacklisted = $user->archived_at !== null
            || in_array($user->status, ['Blacklisted', 'Blocklisted'], true)
            || \App\Models\DriverBlacklist::query()->where('driver_id', $user->id)->exists();

        if ($isBlacklisted) {
            throw ValidationException::withMessages([
                'phone' => ['Your account has been blocklisted. Contact the administrator.'],
            ]);
        }

        if ($user->status !== 'Active') {
            throw ValidationException::withMessages([
                'phone' => ['Your account is inactive. Contact the admin.'],
            ]);
        }

        $token = $user->createToken('driver-app')->plainTextToken;

        return response()->json([
            'token' => $token,
            'user' => $this->userPayload($user),
        ]);
    }

    public function me(Request $request)
    {
        $user = $this->driverUser($request);

        return response()->json(['user' => $this->userPayload($user)]);
    }

    public function orders(Request $request)
    {
        $user = $this->driverUser($request);

        $query = Order::query()
            ->with(['items', 'customer'])
            ->where('driver_id', $user->id)
            ->latest();

        if ($status = $request->query('status')) {
            if ($status !== 'All') {
                if ($status === 'Delivered') {
                    $query->whereIn('status', ['Completed', 'Delivered', 'No-Show']);
                } else {
                    $query->where('status', $status);
                }
            }
        }

        $orders = $query->get()->map(fn (Order $o) => $this->orderPayload($o));

        return response()->json(['data' => $orders]);
    }

    public function showOrder(Request $request, Order $order)
    {
        $user = $this->driverUser($request);
        abort_unless((int) $order->driver_id === (int) $user->id, 403);

        return response()->json([
            'data' => $this->orderPayload($order->load(['items', 'customer'])),
        ]);
    }

    public function updateOrderStatus(Request $request, Order $order)
    {
        $user = $this->driverUser($request);
        abort_unless((int) $order->driver_id === (int) $user->id, 403);

        if ($request->input('status') === 'Cancelled') {
            return response()->json([
                'message' => 'Only staff can cancel orders.',
                'errors' => ['status' => ['Only staff can cancel orders.']],
            ], 403);
        }

        abort_if($order->status === 'Completed', 422, 'Customer rating cannot be modified after the order is completed.');
        abort_if($order->status === 'Cancelled', 422, 'Cancelled orders cannot be updated.');
        abort_if($order->status === 'No-Show', 422, 'Confirmed no-show orders are closed and cannot be updated.');
        abort_if($order->status === 'No-Show Pending', 422, 'This order is awaiting staff no-show review and cannot be updated until staff resumes delivery.');
        abort_if($order->status === 'No-Show', 422, 'Confirmed no-show orders cannot be updated.');
        abort_if($order->status === 'No-Show Pending', 422, 'This order is awaiting staff no-show review.');

        $data = $request->validate([
            'status' => ['required', 'string', Rule::in(self::DRIVER_STATUSES)],
            'proof_of_delivery' => ['nullable', 'image', 'max:8192'],
            'customer_rating' => ['nullable', 'integer', 'min:1', 'max:5'],
        ]);

        if ($request->filled('customer_rating')) {
            abort_if($data['status'] !== 'Delivered', 422, 'Customer rating can only be set when marking the order as Delivered.');
            abort_if($order->order_type !== 'Online Order', 422, 'Walk-in orders do not support rider ratings.');
        }

        $status = $data['status'] === 'Delivered' ? 'Completed' : $data['status'];

        $payload = ['status' => $status];
        if ($status === 'Completed') {
            $deliveredAt = now();
            $payload['delivered_at'] = $deliveredAt;
            $payload['payment_status'] = 'Paid';
            $payload = array_merge($payload, $order->calculateLateDeliveryPayload($deliveredAt));
            if ($request->hasFile('proof_of_delivery')) {
                $path = $request->file('proof_of_delivery')->store('proofs', 'public');
                $payload['proof_of_delivery'] = '/storage/'.$path;
            }
            if ($request->filled('customer_rating')) {
                $payload['customer_rating'] = (int) $data['customer_rating'];
            }
        }

        $order->update($payload);

        if (in_array($status, ['Picked Up', 'Out for Delivery'], true)) {
            app(\App\Services\TrackingService::class)->ensureRoute($order->fresh()->load('driver'));
        }

        ActivityLog::query()->create([
            'actor' => $user->name,
            'action' => 'Driver marked '.$order->order_code.' as '.$status,
        ]);

        if ($status === 'Completed') {
            $user->increment('completed_orders');
            app(\App\Services\LoyaltyService::class)->creditForOrder($order->fresh());
        }

        Notification::createOrderNotification($order->fresh());

        return response()->json([
            'data' => $this->orderPayload($order->fresh()->load(['items', 'customer'])),
        ]);
    }

    public function updateProfile(Request $request)
    {
        $user = $this->driverUser($request);

        $data = $request->validate([
            'first_name' => ['sometimes', 'string'],
            'last_name' => ['sometimes', 'string'],
            'email' => ['sometimes', 'email'],
            'phone' => ['sometimes', 'string', 'regex:/^09\d{9}$/'],
            'photo' => ['nullable'],
        ], [
            'phone.regex' => 'Enter a valid 11-digit Philippine mobile number starting with 09.',
        ]);

        if (isset($data['phone'])) {
            $normalizedPhone = $this->normalizePhone($data['phone']);
            $phoneTaken = User::query()
                ->where('id', '!=', $user->id)
                ->where(function ($q) use ($normalizedPhone, $data) {
                    $q->where('phone', $data['phone'])
                        ->orWhere('phone', $normalizedPhone)
                        ->orWhereRaw("REPLACE(REPLACE(phone, ' ', ''), '-', '') = ?", [$normalizedPhone]);
                })
                ->exists();

            if ($phoneTaken) {
                throw ValidationException::withMessages([
                    'phone' => ['Phone number is already registered to another account.'],
                ]);
            }

            $data['phone'] = $normalizedPhone;
        }

        if (isset($data['first_name']) || isset($data['last_name'])) {
            $first = $data['first_name'] ?? $user->first_name;
            $last = $data['last_name'] ?? $user->last_name;
            $data['name'] = trim($first.' '.$last);
        }

        if ($request->hasFile('photo')) {
            $path = $request->file('photo')->store('avatars', 'public');
            $data['photo'] = '/storage/'.$path;
        } elseif ($request->has('photo')) {
            $rawPhoto = $request->input('photo');
            if (is_string($rawPhoto) && preg_match('/^data:image\/(\w+);base64,/', $rawPhoto, $type)) {
                $raw = substr($rawPhoto, strpos($rawPhoto, ',') + 1);
                $decoded = base64_decode($raw);
                if ($decoded !== false) {
                    $ext = strtolower($type[1]);
                    if ($ext === 'jpeg') {
                        $ext = 'jpg';
                    }
                    $filename = 'avatars/avatar_'.$user->id.'_'.time().'.'.$ext;
                    Storage::disk('public')->put($filename, $decoded);
                    $data['photo'] = '/storage/'.$filename;
                } else {
                    $data['photo'] = $rawPhoto;
                }
            } elseif ($rawPhoto === null || $rawPhoto === '') {
                $data['photo'] = null;
            } elseif (is_string($rawPhoto)) {
                $data['photo'] = $rawPhoto;
            }
        }

        $user->update($data);

        return response()->json(['user' => $this->userPayload($user->fresh())]);
    }

    public function changePassword(Request $request)
    {
        $user = $this->driverUser($request);

        $data = $request->validate([
            'current_password' => ['required', 'string'],
            'password' => ['required', 'string', 'min:6', 'confirmed'],
        ]);

        if (! Hash::check($data['current_password'], $user->password)) {
            throw ValidationException::withMessages([
                'current_password' => ['Current password is incorrect.'],
            ]);
        }

        $user->update(['password' => $data['password']]);

        return response()->json(['message' => 'Password updated']);
    }

    public function updateLocation(Request $request)
    {
        $user = $this->driverUser($request);

        $data = $request->validate([
            'latitude' => ['required', 'numeric', 'between:-90,90'],
            'longitude' => ['required', 'numeric', 'between:-180,180'],
        ]);

        $user->update([
            'current_lat' => $data['latitude'],
            'current_lng' => $data['longitude'],
            'location_updated_at' => now(),
        ]);

        $active = Order::query()
            ->where('driver_id', $user->id)
            ->whereIn('status', ['Picked Up', 'Out for Delivery'])
            ->latest()
            ->first();

        if ($active) {
            app(\App\Services\TrackingService::class)->updateLivePosition(
                $active,
                (float) $data['latitude'],
                (float) $data['longitude']
            );
        }

        return response()->json([
            'message' => 'Location updated',
            'data' => [
                'latitude' => (float) $user->current_lat,
                'longitude' => (float) $user->current_lng,
                'updated_at' => $user->location_updated_at?->toIso8601String(),
            ],
        ]);
    }

    public function reportIssue(Request $request, Order $order)
    {
        $user = $this->driverUser($request);
        abort_unless((int) $order->driver_id === (int) $user->id, 403);

        $data = $request->validate([
            'issue' => ['required', 'string', 'max:255'],
            'notes' => ['required', 'string', 'max:1000'],
        ]);

        ActivityLog::query()->create([
            'actor' => $user->name,
            'action' => 'Driver reported '.$data['issue'].' on '.$order->order_code.($data['notes'] ? ': '.$data['notes'] : ''),
        ]);

        Notification::createRiderIssueNotification(
            $order,
            $user,
            $data['issue'],
            $data['notes'] ?? null
        );

        $issues = $order->reportedIssues();

        return response()->json([
            'message' => 'Issue reported',
            'has_reported_issue' => count($issues) > 0,
            'reported_issues' => $issues,
        ]);
    }

    public function reportNoShow(Request $request, Order $order)
    {
        $user = $this->driverUser($request);
        abort_unless((int) $order->driver_id === (int) $user->id, 403);

        abort_if(in_array($order->status, ['Completed', 'Delivered'], true), 422, 'Completed orders cannot be marked as no-show.');
        abort_if($order->status === 'Cancelled', 422, 'Cancelled orders cannot be marked as no-show.');
        abort_if($order->status === 'No-Show', 422, 'This order is already confirmed as a no-show.');
        abort_if($order->status === 'No-Show Pending', 422, 'A no-show report is already pending staff review for this order.');
        abort_unless(
            in_array($order->status, ['Assigned', 'Picked Up', 'Out for Delivery'], true),
            422,
            'No-show can only be reported for active dispatched deliveries.'
        );

        $data = $request->validate([
            'notes' => ['required', 'string', 'max:1000'],
            'no_show_proof' => ['nullable', 'image', 'max:8192'],
        ]);

        $payload = [
            'status' => 'No-Show Pending',
            'no_show_reported_at' => now(),
            'no_show_reported_by' => $user->id,
            'no_show_notes' => trim((string) $data['notes']),
        ];

        if ($request->hasFile('no_show_proof')) {
            $path = $request->file('no_show_proof')->store('proofs', 'public');
            $payload['no_show_proof'] = '/storage/'.$path;
        }

        $order->update($payload);

        ActivityLog::query()->create([
            'actor' => $user->name,
            'action' => 'Driver reported customer No-Show on '.$order->order_code.': '.$payload['no_show_notes'],
        ]);

        Notification::createNoShowReportedNotification(
            $order->fresh()->load('customer'),
            $user,
            $payload['no_show_notes']
        );

        return response()->json([
            'message' => 'No-show report submitted. Store staff has been notified to verify.',
            'data' => $this->orderPayload($order->fresh()->load(['items', 'customer'])),
        ]);
    }

    private function driverUser(Request $request): User
    {
        $user = $request->user();
        abort_unless($user && ($user->hasRoleAccess('driver') || $user->role === 'driver'), 403);

        $isBlacklisted = $user->archived_at !== null
            || in_array($user->status, ['Blacklisted', 'Blocklisted'], true);

        if ($isBlacklisted) {
            abort(403, 'Your account has been blocklisted. Please contact the shop.');
        }

        if ($user->status !== 'Active') {
            abort(403, 'Your account is suspended. Please contact the shop.');
        }

        return $user;
    }

    private function normalizePhone(string $phone): string
    {
        return preg_replace('/\D+/', '', $phone) ?? $phone;
    }

    private function userPayload(User $user): array
    {
        return [
            'id' => $user->id,
            'db_id' => $user->id,
            'driver_code' => $user->driverDisplayId(),
            'fullName' => $user->name,
            'first_name' => $user->first_name,
            'last_name' => $user->last_name,
            'email' => $user->email,
            'phone' => $user->phone,
            'photo' => $user->photo ? Media::url($user->photo) : null,
            'role' => $user->role,
            'status' => $user->status,
            'rating' => (float) $user->rating,
            'completed_orders' => (int) $user->completed_orders,
            'vehicle_type' => $user->vehicle_type,
            'plate_no' => $user->plate_no,
        ];
    }

    /**
     * DELIVERY DISTANCE DIAGNOSTIC REPORT (Driver App Order Cards):
     *
     * 1. What coordinates were actually being used to calculate the 103.0km / 103.7km distance?
     *    - Store shared origin coordinate (`TrackingService::storePoint()`):
     *      `(7.6094, 124.9883)` in Poblacion, Dangcagan, Bukidnon.
     *    - Customer destination coordinates (`orders.dest_lat`, `orders.dest_lng`):
     *      Correct and matching their saved Dangcagan addresses! For example:
     *        * `#ORD-00109` ("Purok 5, Poblacion, Dangcagan"): `(7.6144235, 125.0067635)` -> 2.11 km from store.
     *        * `#ORD-00107` ("MAIN ENTRANCE LUCKY 9, Poblacion, Dangcagan"): `(7.6146, 124.9896)` -> 0.60 km from store.
     *        * `#ORD-00111` ("Poblacion, Dangcagan, Bukidnon"): `(7.6159, 124.9923)` -> 0.85 km from store.
     *    - Why did `orders.delivery_distance_km` become ~103.0km–103.7km?
     *      The origin was unintentionally substituted! When an order was assigned (`DispatchController::assign()`)
     *      or polled (`TrackingService::activeDeliveriesPayload()`), `TrackingService::ensureRoute()` called
     *      `$from ??= $this->riderPoint($order) ?? $this->storePoint()`. Because the driver account (`users.id = 2`)
     *      had a stale GPS coordinate saved on `users.current_lat = 8.4770629, users.current_lng = 124.6487255`
     *      (Cagayan de Oro City, ~103 km north of Dangcagan, captured from a dev PC/emulator), `ensureRoute()`
     *      substituted the rider's stale CDO coordinate as the origin instead of `storePoint()`, and overwrote
     *      `orders.delivery_distance_km` with the 103+ km CDO-to-Dangcagan distance!
     *
     * 2. Did the Driver app reuse the verified Checkout distance calculation?
     *    - At Checkout (`CustomerAppController::placeOrder` & `DeliveryRateService::quoteForCoordinates`),
     *      distance is calculated strictly from `storePoint()` to the customer's destination via
     *      `TrackingService::haversineKm($tracking->storePoint(), $dest)` (enforcing the 10km max radius).
     *    - However, `TrackingService::ensureRoute()` and `DriverAppController::orderPayload()` did NOT reuse
     *      that store-to-customer Haversine calculation; `ensureRoute()` overwrote `delivery_distance_km` using
     *      the rider's unverified `users.current_lat/lng`, and `orderPayload()` blindly read that overwritten column.
     *
     * 3. Fix Applied:
     *    - Reused the verified Checkout distance logic (`TrackingService::storePoint()` -> customer destination
     *      via `TrackingService::haversineKm()`) in `DriverAppController::orderPayload()` and `TrackingService`
     *      so order cards always reflect the true store-to-customer delivery distance in Dangcagan (e.g. 0.6km–2.1km),
     *      and guarded `TrackingService::riderPoint()` against out-of-town (>10km from store) stale GPS coordinates.
     */
    private function orderPayload(Order $o): array
    {
        $displayStatus = $o->status === 'Completed' ? 'Delivered' : $o->status;
        $code = ltrim((string) $o->order_code, '#');
        $shortId = preg_replace('/\D+/', '', $code) ?: (string) $o->id;

        $tracking = app(\App\Services\TrackingService::class);
        $o = $tracking->ensureDestination($o);
        $storeOrigin = $tracking->storePoint();
        $customerDest = [
            'latitude' => (float) $o->dest_lat,
            'longitude' => (float) $o->dest_lng,
        ];

        $distanceKm = ($o->dest_lat && $o->dest_lng)
            ? $tracking->haversineKm($storeOrigin, $customerDest)
            : (float) ($o->delivery_distance_km ?: 2.5);
        $etaMins = max(8, (int) round($distanceKm * 4));

        return [
            'id' => $shortId,
            'db_id' => $o->id,
            'order_code' => $o->order_code,
            'customer' => $o->customer_name,
            'location' => $o->delivery_address ?: 'N/A',
            'address' => $o->delivery_address ?: 'N/A',
            'contact' => $o->customer?->phone ?: '',
            'status' => $displayStatus,
            'cancellation_reason' => $o->cancellation_reason,
            'distance' => number_format((float) $distanceKm, 1).'km',
            'distance_km' => (float) $distanceKm,
            'eta_mins' => (int) $etaMins,
            'amount' => (float) $o->total,
            'payment_method' => $o->payment_method ?: 'COD',
            'payment_status' => $o->payment_status,
            'items' => $o->items->map(fn ($i) => [
                'name' => $i->name,
                'size' => $i->size,
                'removed_ingredients' => $i->removed_ingredients ?? [],
                'special_instructions' => $i->special_instructions ?? null,
                'qty' => (int) $i->qty,
                'unit_price' => (float) $i->unit_price,
                'line_total' => (float) $i->line_total,
                'label' => $i->name.' x'.$i->qty,
            ])->values(),
            'items_label' => $o->items->map(function ($i) {
                $removedNames = collect($i->removed_ingredients ?? [])
                    ->map(fn ($r) => is_array($r) ? ($r['name'] ?? null) : (is_string($r) ? $r : null))
                    ->filter()
                    ->values();
                $removedSuffix = $removedNames->isNotEmpty()
                    ? ' (Without: '.$removedNames->implode(', ').')'
                    : '';
                $noteSuffix = ! empty($i->special_instructions)
                    ? ' [Note: '.$i->special_instructions.']'
                    : '';

                return $i->name.' x'.$i->qty.$removedSuffix.$noteSuffix;
            })->implode(' + '),
            'created_at' => $o->created_at?->toIso8601String(),
            'assigned_at' => $o->assigned_at?->toIso8601String(),
            'delivered_at' => $o->delivered_at?->toIso8601String(),
            'proof_of_delivery' => Media::url($o->proof_of_delivery),
            'no_show_notes' => $o->no_show_notes,
            'no_show_proof' => Media::url($o->no_show_proof),
            'no_show_reported_at' => $o->no_show_reported_at?->toIso8601String(),
            'no_show_reported_at_label' => \App\Support\ManilaTime::format($o->no_show_reported_at, 'M j, Y · g:i A'),
            'no_show_confirmed_at' => $o->no_show_confirmed_at?->toIso8601String(),
            'no_show_confirmed_at_label' => \App\Support\ManilaTime::format($o->no_show_confirmed_at, 'M j, Y · g:i A'),
            'customer_rating' => ($o->rider_rating ?? $o->customer_rating) ? (int) ($o->rider_rating ?? $o->customer_rating) : null,
            'rider_rating' => $o->rider_rating ? (int) $o->rider_rating : null,
            'food_rating' => $o->food_rating ? (int) $o->food_rating : null,
            'reported_issues' => $o->reportedIssues(),
            'has_reported_issue' => count($o->reportedIssues()) > 0,
            'points_used' => (int) ($o->points_used ?? 0),
            'points_discount' => (float) ($o->points_discount ?? 0),
            'estimated_delivery_minutes' => (int) ($o->estimated_delivery_minutes ?: $etaMins),
            'late_minutes' => (int) ($o->late_minutes ?? 0),
            'late_discount_percent' => (int) ($o->late_discount_percent ?? 0),
            'late_discount' => (float) ($o->late_discount ?? 0),
            'dest_lat' => $o->dest_lat ? (float) $o->dest_lat : null,
            'dest_lng' => $o->dest_lng ? (float) $o->dest_lng : null,
            'route' => is_array($o->route_coordinates) ? $o->route_coordinates : [],
        ];
    }
}
