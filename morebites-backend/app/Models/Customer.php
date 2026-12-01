<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Customer extends Model
{
    public const NO_SHOW_BLOCKLIST_THRESHOLD = 3;

    protected $fillable = [
        'user_id', 'customer_code', 'full_name', 'phone', 'email', 'password',
        'delivery_address', 'status', 'no_show_count', 'last_no_show_at',
        'is_blocklisted', 'blocklisted_at', 'blocklist_reason', 'registered_at',
        'loyalty_points', 'points_expire_at',
    ];

    protected function casts(): array
    {
        return [
            'registered_at' => 'datetime',
            'loyalty_points' => 'integer',
            'points_expire_at' => 'datetime',
            'no_show_count' => 'integer',
            'last_no_show_at' => 'datetime',
            'is_blocklisted' => 'boolean',
            'blocklisted_at' => 'datetime',
        ];
    }

    public function isBlocklisted(): bool
    {
        return (bool) $this->is_blocklisted || strtoupper((string) $this->status) === 'BLOCKLISTED';
    }

    public function noShowRiskLevel(): string
    {
        if ($this->isBlocklisted()) {
            return 'blocklisted';
        }
        $count = (int) ($this->no_show_count ?? 0);
        if ($count >= 2) {
            return 'high_risk';
        }
        if ($count === 1) {
            return 'warning';
        }

        return 'none';
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function orders(): HasMany
    {
        return $this->hasMany(Order::class);
    }

    public function addresses(): HasMany
    {
        return $this->hasMany(CustomerAddress::class);
    }

    public function loyaltyLedgerEntries(): HasMany
    {
        return $this->hasMany(LoyaltyLedger::class);
    }

    public static function generateCustomerCode(): string
    {
        $max = 0;
        foreach (static::query()->pluck('customer_code') as $code) {
            if (preg_match('/(\d+)$/', (string) $code, $m)) {
                $num = (int) $m[1];
                if ($num > $max) {
                    $max = $num;
                }
            }
        }
        $next = $max + 1;

        do {
            $candidate = sprintf('C-%04d', $next);
            $next++;
        } while (static::query()->where('customer_code', $candidate)->exists());

        return $candidate;
    }

    protected static function booted(): void
    {
        static::creating(function (Customer $customer) {
            if (empty($customer->customer_code)) {
                $customer->customer_code = static::generateCustomerCode();
            }
        });
    }
}
