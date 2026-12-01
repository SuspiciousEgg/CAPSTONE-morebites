<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Notification extends Model
{
    use HasFactory;

    protected $fillable = [
        'user_id',
        'title',
        'message',
        'type',
        'tab',
        'nav',
        'is_read',
        'read_at',
        'data',
    ];

    protected function casts(): array
    {
        return [
            'is_read' => 'boolean',
            'read_at' => 'datetime',
            'data' => 'array',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function reads(): HasMany
    {
        return $this->hasMany(NotificationRead::class);
    }

    public function scopeForUser($query, ?User $user = null)
    {
        if (! $user) {
            return $query->whereNull('user_id');
        }

        if (in_array($user->role, ['super_admin', 'admin', 'cashier'], true)) {
            return $query->where(function ($q) use ($user) {
                $q->whereNull('user_id')->orWhere('user_id', $user->id);
            });
        }

        return $query->where('user_id', $user->id);
    }

    public function scopeUnread($query)
    {
        return $query->where('is_read', false);
    }

    public function scopeUnreadBy($query, User $user)
    {
        return $query->whereDoesntHave('reads', function ($q) use ($user) {
            $q->where('user_id', $user->id);
        });
    }

    public function isReadBy(User $user): bool
    {
        return $this->reads()->where('user_id', $user->id)->exists();
    }

    public function markAsRead(?User $user = null): bool
    {
        if ($user) {
            NotificationRead::query()->updateOrCreate(
                [
                    'notification_id' => $this->id,
                    'user_id' => $user->id,
                ],
                [
                    'read_at' => now(),
                ]
            );

            return true;
        }

        return $this->update([
            'is_read' => true,
            'read_at' => now(),
        ]);
    }

    public static function createOrderNotification(Order $order, ?string $explicitType = null): self
    {
        // Normalize order code so it always has exactly one leading '#'
        $rawCode = (string) $order->order_code;
        $code = str_starts_with($rawCode, '#') ? $rawCode : '#'.$rawCode;

        $hasExistingAdminNotif = self::query()
            ->whereNull('user_id')
            ->where(function ($q) use ($order, $code) {
                $q->where('data->order_id', $order->id)
                    ->orWhere('data->order_id', (string) $order->id)
                    ->orWhere('data->order_code', $code);
            })
            ->exists();

        $isOnline = ($order->order_type === 'Online Order');

        // Determine Admin Title, Message, Tab, Type
        $isDispatch = $isOnline && in_array($order->status, ['Out for Delivery', 'Picked Up', 'Ready', 'Assigned'], true);
        $tab = $isDispatch ? 'Dispatch' : 'Orders';

        if ($explicitType) {
            $type = $explicitType;
        } elseif ($order->status === 'No-Show Pending') {
            $type = 'order_no_show_pending';
        } elseif ($order->status === 'No-Show') {
            $type = 'order_no_show';
        } elseif ($isDispatch) {
            $type = 'dispatch';
        } elseif ($order->status === 'Completed' || $order->status === 'Delivered') {
            $type = 'order_completed';
        } elseif ($order->status === 'Cancelled') {
            $type = 'order_cancelled';
        } elseif (! $hasExistingAdminNotif || $order->status === 'Pending') {
            $type = 'order_new';
        } else {
            $type = 'order_status';
        }

        $readyTitle = $isOnline
            ? "Order {$code} ready for delivery"
            : ($order->order_type === 'Takeout'
                ? "Order {$code} ready for pickup"
                : "Order {$code} ready to serve");

        $title = match ($order->status) {
            'Completed', 'Delivered' => "Order {$code} completed",
            'Out for Delivery', 'Picked Up' => $isOnline ? "Order {$code} out for delivery" : "Order {$code} updated",
            'Ready' => $readyTitle,
            'Assigned' => $isOnline ? "Order {$code} rider assigned" : "Order {$code} updated",
            'Cancelled' => "Order {$code} cancelled",
            'No-Show Pending' => "No-Show reported on {$code}",
            'No-Show' => "Order {$code} marked No-Show",
            'Preparing' => $hasExistingAdminNotif ? "Order {$code} is being prepared" : "New order {$code} received",
            'Pending' => "New order {$code} received",
            default => $hasExistingAdminNotif ? "Order {$code} updated" : "New order {$code} received",
        };

        $readyMessage = $isOnline
            ? "Order {$code} for {$order->customer_name} is packed and ready for dispatch."
            : ($order->order_type === 'Takeout'
                ? "Order {$code} for {$order->customer_name} is packed and ready for pickup."
                : "Order {$code} for {$order->customer_name} is prepared and ready to be served.");

        $message = match ($order->status) {
            'Completed', 'Delivered' => "The order for {$order->customer_name} has been completed.",
            'Out for Delivery', 'Picked Up' => $isOnline ? "Delivery is in progress for {$order->customer_name}." : "Order {$code} for {$order->customer_name} status updated to {$order->status}.",
            'Ready' => $readyMessage,
            'Assigned' => $isOnline ? "Order {$code} has been assigned to a delivery rider." : "Order {$code} for {$order->customer_name} status updated to {$order->status}.",
            'Cancelled' => $order->cancellation_reason
                ? "Order {$code} for {$order->customer_name} has been cancelled ({$order->cancellation_reason})."
                : "Order {$code} for {$order->customer_name} has been cancelled.",
            'No-Show Pending' => $order->no_show_notes
                ? "Rider reported customer no-show on {$code} for {$order->customer_name}: {$order->no_show_notes}"
                : "Rider reported customer no-show on {$code} for {$order->customer_name}. Please verify and confirm.",
            'No-Show' => $order->no_show_notes
                ? "Order {$code} for {$order->customer_name} was confirmed as No-Show ({$order->no_show_notes})."
                : "Order {$code} for {$order->customer_name} was confirmed as No-Show.",
            'Preparing' => $hasExistingAdminNotif ? "Order {$code} for {$order->customer_name} is now being prepared in the kitchen." : "A new order has been placed by {$order->customer_name}.",
            'Pending' => "A new order has been placed by {$order->customer_name}.",
            default => "Order {$code} for {$order->customer_name} status updated to {$order->status}.",
        };

        // Idempotency Guard for Admin Notification
        $existingAdmin = self::query()
            ->whereNull('user_id')
            ->where(function ($q) use ($order, $code) {
                $q->where('data->order_id', $order->id)
                    ->orWhere('data->order_id', (string) $order->id)
                    ->orWhere('data->order_code', $code);
            })
            ->where(function ($q) use ($order, $title) {
                $q->where('data->status', $order->status)
                    ->orWhere('title', $title);
            })
            ->latest('id')
            ->first();

        if ($existingAdmin) {
            $adminNotification = $existingAdmin;
        } else {
            $adminNotification = self::create([
                'user_id' => null,
                'title' => $title,
                'message' => $message,
                'type' => $type,
                'tab' => $tab,
                'nav' => $tab,
                'is_read' => false,
                'data' => [
                    'order_id' => $order->id,
                    'order_code' => $code,
                    'status' => $order->status,
                ],
            ]);
        }

        // Customer Notification Handling
        $customerUserId = $order->customer?->user_id;
        if (! $customerUserId && $order->customer_id) {
            $customerUserId = Customer::query()->where('id', $order->customer_id)->value('user_id');
        }

        if ($customerUserId) {
            $custTitle = match ($order->status) {
                'Out for Delivery', 'Picked Up' => $isOnline ? "Order {$code} out for delivery" : "Order {$code} updated",
                'Ready' => $isOnline ? "Order {$code} is ready" : ($order->order_type === 'Takeout' ? "Order {$code} ready for pickup" : "Order {$code} is ready"),
                'Preparing' => "Order {$code} is being prepared",
                'Assigned' => $isOnline ? "Order {$code} assigned" : "Order {$code} updated",
                'Delivered', 'Completed' => "Order {$code} delivered",
                'Cancelled' => "Order {$code} cancelled",
                'No-Show Pending' => "Delivery attempt for {$code}",
                'No-Show' => "Order {$code} marked as No-Show",
                'Pending' => "Order {$code} placed",
                default => "Order {$code} confirmed",
            };

            $custMessage = match ($order->status) {
                'Out for Delivery', 'Picked Up' => $isOnline ? "Order {$code} is out for delivery. Track your rider live." : "Order {$code} status updated to {$order->status}.",
                'Ready' => $isOnline
                    ? "Your order {$code} is packed and ready for delivery."
                    : ($order->order_type === 'Takeout'
                        ? "Your order {$code} is packed and ready for pickup."
                        : "Your order {$code} is ready to be served."),
                'Preparing' => "Order {$code} is now being prepared by the kitchen.",
                'Assigned' => $isOnline ? "Order {$code} has been assigned to a delivery rider." : "Order {$code} status updated to {$order->status}.",
                'Delivered', 'Completed' => "Order {$code} has been delivered. Enjoy your meal!",
                'Cancelled' => $order->cancellation_reason
                    ? "Order {$code} has been cancelled. Reason: {$order->cancellation_reason}."
                    : "Order {$code} has been cancelled.",
                'No-Show Pending' => "Our rider attempted to deliver Order {$code} but could not reach you. Please answer our store call right away.",
                'No-Show' => "Order {$code} was closed as a customer no-show because delivery could not be completed. Repeated no-shows may restrict your account.",
                'Pending' => "Your order {$code} has been received and is awaiting confirmation.",
                default => "Order {$code} confirmed. Your order is being processed",
            };

            // Idempotency Guard for Customer Notification
            $existingCust = self::query()
                ->where('user_id', $customerUserId)
                ->where(function ($q) use ($order, $code) {
                    $q->where('data->order_id', $order->id)
                        ->orWhere('data->order_id', (string) $order->id)
                        ->orWhere('data->order_code', $code);
                })
                ->where(function ($q) use ($order, $custTitle) {
                    $q->where('data->status', $order->status)
                        ->orWhere('title', $custTitle);
                })
                ->latest('id')
                ->first();

            if (! $existingCust) {
                self::create([
                    'user_id' => $customerUserId,
                    'title' => $custTitle,
                    'message' => $custMessage,
                    'type' => 'customer_order_status',
                    'tab' => 'Orders',
                    'nav' => 'Orders',
                    'is_read' => false,
                    'data' => [
                        'order_id' => $order->id,
                        'order_code' => $code,
                        'status' => $order->status,
                    ],
                ]);
            }
        }

        // Driver Notification Handling
        $driverUserId = $order->driver_id;
        if ($driverUserId) {
            $driverTitle = match ($order->status) {
                'Assigned' => "Order {$code} has been assigned to you!",
                'Ready' => "Order {$code} is ready for pickup!",
                'Preparing' => "Order {$code} is now being prepared by the kitchen. Be ready for pickup!",
                'Picked Up', 'Out for Delivery' => "Order {$code} is out for delivery.",
                'Delivered', 'Completed' => "Order {$code} has been completed.",
                'Cancelled' => "Order {$code} has been cancelled.",
                'No-Show Pending' => "No-Show review pending for {$code}.",
                'No-Show' => "Order {$code} confirmed as No-Show.",
                default => "Order {$code} updated ({$order->status}).",
            };

            $driverMessage = match ($order->status) {
                'Assigned' => "Delivery for {$order->customer_name} (" . ($order->delivery_address ?: 'Online Order') . ") has been assigned to you.",
                'Ready' => "Order {$code} for {$order->customer_name} is packed and ready for pickup at the store.",
                'Preparing' => "Order {$code} for {$order->customer_name} is being prepared in the kitchen.",
                'Picked Up', 'Out for Delivery' => "Deliver Order {$code} to {$order->customer_name}.",
                'Delivered', 'Completed' => "Order {$code} delivery for {$order->customer_name} is marked as completed.",
                'Cancelled' => $order->cancellation_reason
                    ? "Order {$code} for {$order->customer_name} was cancelled ({$order->cancellation_reason})."
                    : "Order {$code} for {$order->customer_name} was cancelled.",
                'No-Show Pending' => "Your no-show report for Order {$code} has been sent to store staff for verification.",
                'No-Show' => "Staff confirmed Order {$code} as a customer no-show. You may return to the store.",
                default => "Order {$code} status is now {$order->status}.",
            };

            $existingDriver = self::query()
                ->where('user_id', $driverUserId)
                ->where(function ($q) use ($order, $code) {
                    $q->where('data->order_id', $order->id)
                        ->orWhere('data->order_id', (string) $order->id)
                        ->orWhere('data->order_code', $code);
                })
                ->where(function ($q) use ($order, $driverTitle) {
                    $q->where('data->status', $order->status)
                        ->orWhere('title', $driverTitle);
                })
                ->latest('id')
                ->first();

            if (! $existingDriver) {
                self::create([
                    'user_id' => $driverUserId,
                    'title' => $driverTitle,
                    'message' => $driverMessage,
                    'type' => 'driver_order_status',
                    'tab' => 'Orders',
                    'nav' => 'Orders',
                    'is_read' => false,
                    'data' => [
                        'order_id' => $order->id,
                        'order_code' => $code,
                        'status' => $order->status,
                    ],
                ]);
            }
        }

        return $adminNotification;
    }

    public static function createRiderIssueNotification(Order $order, User $driver, string $issue, ?string $notes = null): self
    {
        $rawCode = (string) $order->order_code;
        $code = str_starts_with($rawCode, '#') ? $rawCode : '#'.$rawCode;
        $riderName = $driver->name ?: 'Rider';

        $title = "Rider {$riderName} reported issue on {$code}";
        $message = "Rider {$riderName} reported '{$issue}' on Order {$code}".($notes ? ": {$notes}" : '.');

        $existing = self::query()
            ->whereNull('user_id')
            ->where('type', 'rider_issue')
            ->where(function ($q) use ($order, $code) {
                $q->where('data->order_id', $order->id)
                    ->orWhere('data->order_id', (string) $order->id)
                    ->orWhere('data->order_code', $code);
            })
            ->where(function ($q) use ($issue, $title) {
                $q->where('data->issue', $issue)
                    ->orWhere('title', $title);
            })
            ->where('message', $message)
            ->latest('id')
            ->first();

        $adminNotification = $existing ?: self::create([
            'user_id' => null,
            'title' => $title,
            'message' => $message,
            'type' => 'rider_issue',
            'tab' => 'Dispatch',
            'nav' => 'Dispatch',
            'is_read' => false,
            'data' => [
                'order_id' => $order->id,
                'order_code' => $code,
                'driver_id' => $driver->id,
                'driver_name' => $riderName,
                'issue' => $issue,
                'notes' => $notes,
            ],
        ]);

        // Notify the customer with a short, non-alarming update (without exposing internal rider reason/notes)
        $customerUserId = $order->customer?->user_id;
        if (! $customerUserId && $order->customer_id) {
            $customerUserId = Customer::query()->where('id', $order->customer_id)->value('user_id');
        }

        if ($customerUserId && ! $existing) {
            self::create([
                'user_id' => $customerUserId,
                'title' => "Delivery update for Order {$code}",
                'message' => "There’s a delivery update for your order {$code} — our team is looking into it.",
                'type' => 'customer_order_status',
                'tab' => 'Orders',
                'nav' => 'Orders',
                'is_read' => false,
                'data' => [
                    'order_id' => $order->id,
                    'order_code' => $code,
                    'status' => $order->status,
                ],
            ]);
        }

        return $adminNotification;
    }

    public static function createNoShowReportedNotification(Order $order, User $driver, ?string $notes = null): self
    {
        $rawCode = (string) $order->order_code;
        $code = str_starts_with($rawCode, '#') ? $rawCode : '#'.$rawCode;
        $riderName = $driver->name ?: 'Rider';

        $title = "No-Show reported on {$code}";
        $message = "Rider {$riderName} reported customer no-show on Order {$code} ({$order->customer_name})"
            .($notes ? ": {$notes}" : '. Please verify and confirm.');

        $adminNotification = self::create([
            'user_id' => null,
            'title' => $title,
            'message' => $message,
            'type' => 'order_no_show_pending',
            'tab' => 'Orders',
            'nav' => 'Orders',
            'is_read' => false,
            'data' => [
                'order_id' => $order->id,
                'order_code' => $code,
                'status' => 'No-Show Pending',
                'driver_id' => $driver->id,
                'driver_name' => $riderName,
                'notes' => $notes,
            ],
        ]);

        $customerUserId = $order->customer?->user_id;
        if (! $customerUserId && $order->customer_id) {
            $customerUserId = Customer::query()->where('id', $order->customer_id)->value('user_id');
        }

        if ($customerUserId) {
            self::create([
                'user_id' => $customerUserId,
                'title' => "Delivery attempt for {$code}",
                'message' => "Our rider attempted to deliver Order {$code} but could not reach you. Please answer our store call right away.",
                'type' => 'customer_order_status',
                'tab' => 'Orders',
                'nav' => 'Orders',
                'is_read' => false,
                'data' => [
                    'order_id' => $order->id,
                    'order_code' => $code,
                    'status' => 'No-Show Pending',
                ],
            ]);
        }

        return $adminNotification;
    }

    public static function createMenuUnavailableNotification(MenuItem $item, string $ingredientName, ?string $reason = null): self
    {
        $reasonText = match ($reason) {
            'expired' => "expired ingredient stock for {$ingredientName}",
            'missing' => "missing ingredient {$ingredientName}",
            default => "insufficient stock for {$ingredientName}",
        };

        $title = "Menu item unavailable: {$item->name}";
        $message = "{$item->name} was automatically marked unavailable due to {$reasonText}.";

        $existing = self::query()
            ->whereNull('user_id')
            ->where('type', 'menu_unavailable')
            ->where(function ($q) use ($item) {
                $q->where('data->menu_item_id', $item->id)
                    ->orWhere('data->menu_item_id', (string) $item->id);
            })
            ->where('title', $title)
            ->where('created_at', '>=', now()->subMinutes(10))
            ->latest('id')
            ->first();

        if ($existing) {
            return $existing;
        }

        return self::create([
            'user_id' => null,
            'title' => $title,
            'message' => $message,
            'type' => 'menu_unavailable',
            'tab' => 'Menu',
            'nav' => 'Menu',
            'is_read' => false,
            'data' => [
                'menu_item_id' => $item->id,
                'menu_item_name' => $item->name,
                'ingredient_name' => $ingredientName,
                'reason' => $reason,
            ],
        ]);
    }

    public static function notifyIfLowStock(InventoryItem $item): ?self
    {
        if ($item->status === 'Archived' || $item->trashed()) {
            return null;
        }

        if ((float) $item->stock > (float) $item->reorder_level) {
            return null;
        }

        return self::createLowStockNotification($item);
    }

    public static function createLowStockNotification(InventoryItem $item): self
    {
        $hasRecent = self::query()
            ->whereNull('user_id')
            ->where('type', 'low_stock')
            ->where(function ($q) use ($item) {
                $q->where('data->inventory_item_id', $item->id)
                    ->orWhere('data->inventory_item_id', (string) $item->id);
            })
            ->where('created_at', '>=', now()->subHours(12))
            ->latest('id')
            ->first();

        if ($hasRecent) {
            return $hasRecent;
        }

        $stockFormatted = rtrim(rtrim(number_format((float) $item->stock, 4, '.', ''), '0'), '.');
        if ($stockFormatted === '' || $stockFormatted === '-0') {
            $stockFormatted = '0';
        }

        return self::create([
            'user_id' => null,
            'title' => "Low stock alert: {$item->name}",
            'message' => "Only {$stockFormatted} {$item->unit} remaining in stock.",
            'type' => 'low_stock',
            'tab' => 'Inventory',
            'nav' => 'Inventory',
            'is_read' => false,
            'data' => [
                'inventory_item_id' => $item->id,
                'item_name' => $item->name,
                'stock' => (float) $item->stock,
                'reorder_level' => (float) $item->reorder_level,
            ],
        ]);
    }
}
