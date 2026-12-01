<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\ExportedReport;
use App\Models\GasExpense;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class ReportController extends Controller
{
    /*
     * PROMPT 47 DIAGNOSTIC REPORT — Replace Period Dropdown with From/To Date Range:
     * 1. Previous `Period` Dropdown Values:
     *    - Supported 4 options in `RecordsReports.jsx`: `'Daily'`, `'Weekly'` (default),
     *      `'Monthly'`, and `'Yearly'`.
     * 2. How `Period` and Single `Date` (`reportDate`) Were Previously Used:
     *    - On the frontend (`RecordsReports.jsx`), `reportDate` (`useState(() => new Date().toISOString().slice(0, 10))`)
     *      was bound only to the modal's `<input type="date">` and reset in `handleCancel()` — it was
     *      never read by `getReportData()`, `triggerFileDownload()`, or `generateReport()`, and was
     *      never sent to the backend.
     *    - `period` was only interpolated as a string label into the exported file's header title
     *      (`Sales Summary Report (${periodValue})`) and filename (`${selectedFormat}_${selectedPeriod}.${ext}`).
     *      Neither the frontend nor the backend (`ReportController::index`, `generate`, or `logExport`)
     *      computed a calendar window from `period` + `reportDate` or filtered records by it.
     * 3. Endpoint & Parameter Names on "Generate & Download":
     *    - Previously, `generateReport()` built the file client-side from unfiltered state arrays and
     *      called `POST /api/reports/log-export` (`ReportController::logExport`) with
     *      `{ name, format, size, size_bytes, type, role }`, while `POST /api/reports/generate`
     *      (`ReportController::generate`) expected `{ period, format_type, export_as, size, size_bytes }`.
     *    - Now, `POST /api/reports/generate` (and `GET /api/reports` / `POST /api/reports/log-export`)
     *      accepts `from_date` and `to_date` (`YYYY-MM-DD`), validates `from_date <= to_date` and that
     *      neither date is in the future (`before_or_equal:today`), and filters `all_records`,
     *      `delivery_records`, `customer_records`, and `top_items` across `[from_date 00:00:00, to_date 23:59:59]`.
     */
    private function buildReportDataset(?Carbon $from = null, ?Carbon $to = null, ?string $search = null, ?int $limit = 50, ?string $status = null): array
    {
        $hasRange = $from !== null || $to !== null;

        $allQuery = Order::query()->with(['items', 'customer'])->latest();
        if ($search) {
            $allQuery->where(function ($q) use ($search) {
                $q->where('order_code', 'like', "%{$search}%")
                    ->orWhere('customer_name', 'like', "%{$search}%");
            });
        }
        if ($from) {
            $allQuery->where('created_at', '>=', $from);
        }
        if ($to) {
            $allQuery->where('created_at', '<=', $to);
        }
        if ($status && strtolower($status) !== 'all' && strtolower($status) !== 'all statuses') {
            $allQuery->where('status', $status);
        }
        if ($limit !== null && ! $hasRange) {
            $allQuery->take($limit);
        }

        $allRecords = $allQuery->get()->map(function (Order $o) {
            $itemsSummary = $o->items->map(function ($it) {
                return ($it->qty > 0 ? "{$it->qty}x " : '1x ').$it->name;
            })->implode(', ');

            return [
                'id' => $o->order_code,
                'customer' => $o->customer_name ?: ($o->customer?->full_name ?? 'Customer'),
                'items_sold' => $itemsSummary ?: 'No items listed',
                'datetime' => \App\Support\ManilaTime::format($o->created_at, 'Y-m-d') ?? \App\Support\ManilaTime::todayString(),
                'type' => $o->order_type ?: 'Online Order',
                'amount' => (float) $o->total,
                'payment' => $o->payment_method ?: 'COD',
                'status' => $o->status ?: 'Preparing',
                'cancellation_reason' => $o->cancellation_reason,
                'no_show_notes' => $o->no_show_notes,
                'no_show_proof' => \App\Support\Media::url($o->no_show_proof),
                'proof_of_delivery' => \App\Support\Media::url($o->proof_of_delivery),
            ];
        })->values();

        $deliveryQuery = Order::query()
            ->with(['driver', 'customer', 'items'])
            ->where('order_type', 'Online Order')
            ->latest();
        if ($from) {
            $deliveryQuery->where('created_at', '>=', $from);
        }
        if ($to) {
            $deliveryQuery->where('created_at', '<=', $to);
        }
        if ($status && strtolower($status) !== 'all' && strtolower($status) !== 'all statuses') {
            $deliveryQuery->where('status', $status);
        }
        if ($limit !== null && ! $hasRange) {
            $deliveryQuery->take($limit);
        }

        $delivery = $deliveryQuery
            ->get()
            ->map(function (Order $o) {
                $issues = $o->reportedIssues();
                $incidentText = collect($issues)
                    ->map(function (array $iss) {
                        $label = trim((string) ($iss['issue'] ?? 'Delivery Issue'));
                        $notes = trim((string) ($iss['notes'] ?? ''));
                        if ($notes !== '') {
                            return strtolower($label) === 'other'
                                ? "Other: {$notes}"
                                : "{$label} ({$notes})";
                        }

                        return $label;
                    })
                    ->filter()
                    ->implode('; ');

                if ($o->status === 'Cancelled') {
                    $cancelText = $o->cancellation_reason
                        ? "Cancelled: {$o->cancellation_reason}"
                        : 'Order cancelled';
                    $remarks = $incidentText !== ''
                        ? "{$cancelText}; {$incidentText}"
                        : $cancelText;
                } elseif (in_array($o->status, ['No-Show', 'No-Show Pending'], true)) {
                    $noShowText = $o->no_show_notes
                        ? "{$o->status}: {$o->no_show_notes}"
                        : ($o->status === 'No-Show' ? 'Customer No-Show (Unrecovered Loss)' : 'No-Show reported — pending verification');
                    $remarks = $incidentText !== ''
                        ? "{$noShowText}; {$incidentText}"
                        : $noShowText;
                } else {
                    $remarks = $incidentText !== ''
                        ? $incidentText
                        : 'Delivery completed successfully without any incidents.';
                }

                $deliveryDate = \App\Support\ManilaTime::format($o->delivered_at ?? $o->created_at, 'Y-m-d') ?? \App\Support\ManilaTime::todayString();
                $deliveryTime = $o->delivered_at
                    ? \App\Support\ManilaTime::format($o->delivered_at, 'g:i A')
                    : ($o->delivery_minutes
                        ? $o->delivery_minutes.' mins'
                        : (\App\Support\ManilaTime::format($o->created_at, 'g:i A') ?? '--'));

                $quantity = (int) ($o->items->sum('qty') ?: 1);
                $drNumber = preg_replace('/^#ORD-/', '', (string) $o->order_code);
                if (! $drNumber) {
                    $drNumber = (string) $o->order_code;
                }

                return [
                    'id' => $o->order_code,
                    'dr_number' => $drNumber,
                    'quantity' => $quantity,
                    'customer' => $o->customer_name ?: ($o->customer?->full_name ?? 'Customer'),
                    'address' => $o->delivery_address ?: ($o->customer?->delivery_address ?: 'N/A'),
                    'driver' => $o->driver?->name ?? 'Unassigned',
                    'rider' => $o->driver?->name ?? 'Unassigned',
                    'vehicle_name' => $o->driver?->vehicle_type ?: 'Motorcycle',
                    'plate_number' => $o->driver?->plate_no ?: 'N/A',
                    'datetime' => \App\Support\ManilaTime::format($o->created_at, 'Y-m-d') ?? \App\Support\ManilaTime::todayString(),
                    'delivery_date' => $deliveryDate,
                    'delivery_time' => $deliveryTime,
                    'time' => $o->delivery_minutes ? $o->delivery_minutes.' mins' : '-- mins',
                    'distance' => $o->delivery_distance_km ? $o->delivery_distance_km.' km' : '-- km',
                    'delivery_fee' => (float) ($o->delivery_fee ?? 40.0),
                    'status' => $o->status ?: 'Preparing',
                    'cancellation_reason' => $o->cancellation_reason,
                    'no_show_notes' => $o->no_show_notes,
                    'no_show_proof' => \App\Support\Media::url($o->no_show_proof),
                    'type' => $o->order_type,
                    'order_type' => $o->order_type,
                    'reported_issues' => $issues,
                    'remarks' => $remarks,
                    'proof_of_delivery' => \App\Support\Media::url($o->proof_of_delivery ?: $o->no_show_proof),
                ];
            })->values();

        $orderRangeFilter = function ($q) use ($from, $to) {
            $q->whereIn('status', ['Completed', 'Delivered']);
            if ($from) {
                $q->where('created_at', '>=', $from);
            }
            if ($to) {
                $q->where('created_at', '<=', $to);
            }
        };

        $customerQuery = Customer::query()
            ->withCount(['orders as completed_orders_count' => $orderRangeFilter])
            ->withSum(['orders as completed_orders_sum' => $orderRangeFilter], 'total')
            ->withMax(['orders as last_order_date' => function ($q) use ($from, $to) {
                if ($from) {
                    $q->where('created_at', '>=', $from);
                }
                if ($to) {
                    $q->where('created_at', '<=', $to);
                }
            }], 'created_at')
            ->latest('id');

        if ($hasRange) {
            $customerQuery->whereHas('orders', function ($q) use ($from, $to) {
                if ($from) {
                    $q->where('created_at', '>=', $from);
                }
                if ($to) {
                    $q->where('created_at', '<=', $to);
                }
            });
        } elseif ($limit !== null) {
            $customerQuery->take($limit);
        }

        $customers = $customerQuery
            ->get()
            ->map(function (Customer $c) {
                $count = (int) ($c->completed_orders_count ?? 0);
                $spent = (float) ($c->completed_orders_sum ?? 0);
                $isExpired = $c->points_expire_at !== null && now()->greaterThan($c->points_expire_at);
                $pts = $isExpired ? 0 : (int) ($c->loyalty_points ?? 0);
                $freq = $count >= 15 ? 'Frequent' : ($count >= 5 ? 'Regular' : 'New');
                $lastDate = $c->last_order_date ? \App\Support\ManilaTime::format($c->last_order_date, 'Y-m-d') : '—';

                return [
                    'id' => $c->id,
                    'name' => $c->full_name,
                    'phone' => $c->phone ?? '--',
                    'orders' => $count.' orders',
                    'orders_count' => $count,
                    'spent' => $spent,
                    'points' => $pts.' pts',
                    'last' => $lastDate,
                    'freq' => $freq,
                ];
            })->values();

        /*
         * PROMPT 42 DIAGNOSTIC REPORT — Top Selling Items & Recent Exported Reports:
         * 1. Top Selling Items:
         *    - `TopSellingService::getTopSelling()` compares units sold in the current 30-day
         *      window vs. the previous 30-day window (`subDays(60)` to `subDays(30)`).
         *    - Because all 15 orders in the `orders` table were created within the last 30 days
         *      (`2026-09-02` to `2026-09-24`), the previous 30-day window has 0 orders, which
         *      previously fell back to `'—'`. Now returns `'No prior data'` (with structured
         *      `trend_direction` / `trend_pct`) when no prior-period sales exist, and automatically
         *      computes `↑ X%` / `↓ X%` / `0%` once 30–60 day history exists.
         * 2. Recent Exported Reports:
         *    - Reads from the real `exported_reports` MySQL table (`ExportedReport` model).
         *    - Why 4 of the 5 displayed entries showed `"1.2 MB"`:
         *      Direct DB inspection revealed 6 rows in `exported_reports`: Row #6 (`Full_Report_Weekly.pdf`,
         *      `size: "870.0 B"`, logged via `logExport` with actual `blob.size`), and Rows #1–#5
         *      created earlier via `ReportController::generate()` which had a hardcoded default
         *      `'size' => $data['size'] ?? '1.2 MB'`. Because the widget slices the 5 most recent
         *      rows (#6 plus #5, #4, #3, #2), 4 out of 5 entries displayed the hardcoded `"1.2 MB"`.
         *    - Cleaned up the 5 legacy `'1.2 MB'` placeholder rows from `exported_reports` and removed
         *      all `'1.2 MB'` / `'1.0 MB'` defaults so only genuine byte-calculated file sizes are stored.
         */
        $topItems = app(\App\Services\TopSellingService::class)
            ->getTopSelling(10, $from, $to)
            ->map(fn ($i) => [
                'id' => $i['id'],
                'name' => $i['name'],
                'category' => $i['category'],
                'units' => $i['units'],
                'units_sold' => $i['units_sold'],
                'prior_units' => $i['prior_units'] ?? 0,
                'trend_pct' => $i['trend_pct'] ?? null,
                'trend_direction' => $i['trend_direction'] ?? 'none',
                'price' => $i['price'],
                'image' => $i['image'],
                'change' => $i['change'] ?? 'No prior data',
            ])->values();

        return [
            'all_records' => $allRecords,
            'delivery_records' => $delivery,
            'customer_records' => $customers,
            'top_items' => $topItems,
        ];
    }

    public function index(Request $request)
    {
        $tab = $request->query('tab', 'all');
        $search = $request->query('search');
        $fromDate = $request->query('from_date');
        $toDate = $request->query('to_date');

        $from = null;
        $to = null;
        if ($fromDate || $toDate) {
            $today = \App\Support\ManilaTime::todayString();
            $request->validate([
                'from_date' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:'.$today],
                'to_date' => array_filter([
                    'nullable',
                    'date_format:Y-m-d',
                    'before_or_equal:'.$today,
                    $fromDate ? 'after_or_equal:from_date' : null,
                ]),
            ], [
                'from_date.before_or_equal' => 'The From date cannot be in the future.',
                'to_date.before_or_equal' => 'The To date cannot be in the future.',
                'to_date.after_or_equal' => 'The From date cannot be later than the To date.',
            ]);

            $from = $fromDate ? \App\Support\ManilaTime::startOfDayUtc($fromDate) : null;
            $to = $toDate ? \App\Support\ManilaTime::endOfDayUtc($toDate) : null;
        }

        $manilaNow = Carbon::now('Asia/Manila');
        $todayStartUtc = $manilaNow->copy()->startOfDay()->setTimezone('UTC');
        $todayEndUtc = $manilaNow->copy()->endOfDay()->setTimezone('UTC');

        $todayOrdersQuery = Order::query()
            ->realOrderCodes()
            ->whereBetween('created_at', [$todayStartUtc, $todayEndUtc]);

        $todayDeliveredOrders = (clone $todayOrdersQuery)
            ->where('order_type', 'Online Order')
            ->where('status', 'Completed');

        $todayCompletedDeliveries = (clone $todayDeliveredOrders)->count();
        $todayAvgDeliveryTime = $todayCompletedDeliveries > 0
            ? (int) round((clone $todayDeliveredOrders)->whereNotNull('delivery_minutes')->avg('delivery_minutes') ?: 0)
            : 0;

        $hasDateRange = $from !== null || $to !== null;
        if ($hasDateRange) {
            $scopedOrdersQuery = Order::query()->realOrderCodes();
            if ($from) {
                $scopedOrdersQuery->where('created_at', '>=', $from);
            }
            if ($to) {
                $scopedOrdersQuery->where('created_at', '<=', $to);
            }
            $scopedDeliveredOrders = (clone $scopedOrdersQuery)
                ->where('order_type', 'Online Order')
                ->where('status', 'Completed');
            $scopedCompletedDeliveries = (clone $scopedDeliveredOrders)->count();
            $scopedAvgDeliveryTime = $scopedCompletedDeliveries > 0
                ? (int) round((clone $scopedDeliveredOrders)->whereNotNull('delivery_minutes')->avg('delivery_minutes') ?: 0)
                : 0;
            $scopedTotalOrders = (clone $scopedOrdersQuery)->count();
        }

        $stats = [
            'total_sales_today' => (float) (clone $todayOrdersQuery)->where('status', 'Completed')->sum('total'),
            'completed_deliveries' => $hasDateRange ? $scopedCompletedDeliveries : $todayCompletedDeliveries,
            'avg_delivery_time' => $hasDateRange ? $scopedAvgDeliveryTime : $todayAvgDeliveryTime,
            'total_orders' => $hasDateRange ? $scopedTotalOrders : (clone $todayOrdersQuery)->count(),
        ];

        $status = $request->query('status');
        $dataset = $this->buildReportDataset($from, $to, $search, 50, $status);

        // Delivery finance: Delivery Fees Collected vs Gas Expenses
        $delivFeeQuery = Order::query()
            ->realOrderCodes()
            ->where('order_type', 'Online Order')
            ->where('status', 'Completed');

        $gasExpensesQuery = GasExpense::query()
            ->with(['user:id,name,role', 'driver:id,name'])
            ->latest('expense_date')
            ->latest('id');

        if ($from) {
            $delivFeeQuery->where('created_at', '>=', $from);
        }
        if ($to) {
            $delivFeeQuery->where('created_at', '<=', $to);
        }
        if ($fromDate) {
            $gasExpensesQuery->where('expense_date', '>=', $fromDate);
        }
        if ($toDate) {
            $gasExpensesQuery->where('expense_date', '<=', $toDate);
        }

        $allDelivOrders = $delivFeeQuery->get(['id', 'delivery_fee']);
        $totalDeliveryFees = (float) $allDelivOrders->sum(fn ($o) => (float) ($o->delivery_fee ?? 40.0));

        $gasExpenses = $gasExpensesQuery->get()->map(function (GasExpense $e) {
            return [
                'id' => $e->id,
                'amount' => (float) $e->amount,
                'amount_label' => '₱'.number_format((float) $e->amount, 2),
                'expense_date' => $e->expense_date?->format('Y-m-d') ?: \App\Support\ManilaTime::format($e->created_at, 'Y-m-d'),
                'note' => $e->note ?: 'Fuel / Gas Expense',
                'driver_id' => $e->driver_id,
                'driver_name' => $e->driver?->name ?: null,
                'order_id' => $e->order_id,
                'logged_by_id' => $e->user_id,
                'logged_by_name' => $e->user?->name ?: 'Staff',
                'logged_by_role' => $e->user?->role ?: 'staff',
                'created_at' => $e->created_at?->toISOString(),
            ];
        });

        $totalGasExpense = (float) $gasExpenses->sum('amount');
        $netDeliveryIncome = $totalDeliveryFees - $totalGasExpense;

        $deliveryFinance = [
            'delivery_fees_collected' => $totalDeliveryFees,
            'total_gas_expense' => $totalGasExpense,
            'net_delivery_income' => $netDeliveryIncome,
            'completed_deliveries_count' => $allDelivOrders->count(),
            'gas_expenses' => $gasExpenses,
        ];

        // Dedicated No-Show Loss metrics (kept separate from Completed sales & delivery fees)
        $noShowBaseQuery = Order::query()
            ->realOrderCodes()
            ->with(['driver:id,name', 'customer:id,full_name,no_show_count']);
        if ($from) {
            $noShowBaseQuery->where('created_at', '>=', $from);
        }
        if ($to) {
            $noShowBaseQuery->where('created_at', '<=', $to);
        }

        $confirmedNoShows = (clone $noShowBaseQuery)
            ->where('status', 'No-Show')
            ->latest('no_show_confirmed_at')
            ->latest('id')
            ->get();
        $pendingNoShowsCount = (clone $noShowBaseQuery)
            ->where('status', 'No-Show Pending')
            ->count();

        $noShowSummary = [
            'no_show_count' => $confirmedNoShows->count(),
            'pending_review_count' => $pendingNoShowsCount,
            'no_show_loss' => (float) $confirmedNoShows->sum('total'),
            'recent_no_shows' => $confirmedNoShows->take(10)->map(fn (Order $o) => [
                'id' => $o->order_code,
                'db_id' => $o->id,
                'customer' => $o->customer_name ?: ($o->customer?->full_name ?? 'Customer'),
                'driver' => $o->driver?->name ?? 'Unassigned',
                'amount' => (float) $o->total,
                'notes' => $o->no_show_notes,
                'proof' => \App\Support\Media::url($o->no_show_proof),
                'confirmed_at' => \App\Support\ManilaTime::format($o->no_show_confirmed_at ?? $o->updated_at, 'M d, Y g:i A'),
            ])->values(),
        ];

        $drivers = User::query()
            ->where(function ($q) {
                $q->where('role', 'driver')
                    ->orWhereJsonContains('role_access', 'driver');
            })
            ->whereNull('archived_at')
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(fn ($u) => ['id' => $u->id, 'name' => $u->name]);

        $exports = ExportedReport::query()
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->take(25)
            ->get()
            ->map(fn ($e) => [
                'id' => $e->id,
                'name' => $e->name,
                'date' => \App\Support\ManilaTime::format($e->created_at, 'M d, Y'),
                'size' => $e->size ?: '0 B',
                'format' => $e->format,
                'type' => $e->type ?? $e->format,
                'role' => $e->role ?? 'admin',
                'created_at' => $e->created_at?->toISOString(),
            ]);

        return response()->json([
            'data' => [
                'stats' => $stats,
                'all_records' => $dataset['all_records'],
                'delivery_records' => $dataset['delivery_records'],
                'customer_records' => $dataset['customer_records'],
                'top_items' => $dataset['top_items'],
                'delivery_finance' => $deliveryFinance,
                'no_show_summary' => $noShowSummary,
                'drivers' => $drivers,
                'exports' => $exports,
                'tab' => $tab,
                'from_date' => $fromDate,
                'to_date' => $toDate,
            ],
        ]);
    }

    public function customers(Request $request)
    {
        $perPage = (int) $request->query('per_page', 5);
        $search = trim((string) $request->query('search', ''));
        $statusFilter = trim((string) $request->query('status', ''));

        $query = Customer::query()
            ->withCount(['orders as completed_orders_count' => function ($q) {
                $q->whereIn('status', ['Completed', 'Delivered']);
            }])
            ->withSum(['orders as completed_orders_sum' => function ($q) {
                $q->whereIn('status', ['Completed', 'Delivered']);
            }], 'total')
            ->withMax('orders as last_order_date', 'created_at');

        if ($search !== '') {
            $query->where('full_name', 'like', "%{$search}%");
        }

        if ($statusFilter !== '' && strtolower($statusFilter) !== 'all' && strtolower($statusFilter) !== 'all customers') {
            $norm = strtolower($statusFilter);
            if ($norm === 'frequent') {
                $query->whereHas('orders', function ($q) {
                    $q->whereIn('status', ['Completed', 'Delivered']);
                }, '>=', 15);
            } elseif ($norm === 'regular') {
                $query->whereHas('orders', function ($q) {
                    $q->whereIn('status', ['Completed', 'Delivered']);
                }, '>=', 5)
                ->whereHas('orders', function ($q) {
                    $q->whereIn('status', ['Completed', 'Delivered']);
                }, '<', 15);
            } elseif ($norm === 'new') {
                $query->whereHas('orders', function ($q) {
                    $q->whereIn('status', ['Completed', 'Delivered']);
                }, '<', 5);
            }
        }

        $paginated = $query->latest('id')->paginate($perPage);

        $items = collect($paginated->items())->map(function (Customer $c) {
            $count = (int) ($c->completed_orders_count ?? 0);
            $spent = (float) ($c->completed_orders_sum ?? 0);
            $isExpired = $c->points_expire_at !== null && now()->greaterThan($c->points_expire_at);
            $pts = $isExpired ? 0 : (int) ($c->loyalty_points ?? 0);
            $freq = $count >= 15 ? 'Frequent' : ($count >= 5 ? 'Regular' : 'New');
            $lastDate = $c->last_order_date ? \App\Support\ManilaTime::format($c->last_order_date, 'Y-m-d') : '—';

            return [
                'id' => $c->id,
                'name' => $c->full_name,
                'orders' => $count.' orders',
                'orders_count' => $count,
                'spent' => $spent,
                'points' => $pts.' pts',
                'last' => $lastDate,
                'freq' => $freq,
            ];
        });

        return response()->json([
            'data' => $items,
            'current_page' => $paginated->currentPage(),
            'last_page' => $paginated->lastPage(),
            'per_page' => $paginated->perPage(),
            'total' => $paginated->total(),
        ]);
    }

    private function formatByteSize(?int $bytes, ?string $fallbackSize = null): string
    {
        if ($bytes !== null && $bytes > 0) {
            $units = ['B', 'KB', 'MB', 'GB'];
            $power = min((int) floor(log($bytes, 1024)), count($units) - 1);
            $value = $bytes / (1024 ** $power);

            return round($value, 1).' '.$units[$power];
        }

        if ($fallbackSize && trim($fallbackSize) !== '') {
            return trim($fallbackSize);
        }

        return '0 B';
    }

    public function generate(Request $request)
    {
        $today = \App\Support\ManilaTime::todayString();
        $data = $request->validate([
            'from_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:'.$today],
            'to_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:from_date', 'before_or_equal:'.$today],
            'format_type' => ['required', 'string'],
            'export_as' => ['required', 'string'],
            'status' => ['nullable', 'string'],
            'sections' => ['nullable', 'array'],
            'size' => ['nullable', 'string'],
            'size_bytes' => ['nullable', 'integer', 'min:0'],
            'create_export_record' => ['nullable', 'boolean'],
        ], [
            'from_date.required' => 'Please select a From date.',
            'from_date.date_format' => 'The From date must be in YYYY-MM-DD format.',
            'from_date.before_or_equal' => 'The From date cannot be in the future.',
            'to_date.required' => 'Please select a To date.',
            'to_date.date_format' => 'The To date must be in YYYY-MM-DD format.',
            'to_date.after_or_equal' => 'The From date cannot be later than the To date.',
            'to_date.before_or_equal' => 'The To date cannot be in the future.',
        ]);

        $from = \App\Support\ManilaTime::startOfDayUtc($data['from_date']);
        $to = \App\Support\ManilaTime::endOfDayUtc($data['to_date']);

        $status = $data['status'] ?? null;
        $dataset = $this->buildReportDataset($from, $to, null, null, $status);

        $delivFeeQuery = Order::query()
            ->realOrderCodes()
            ->where('order_type', 'Online Order')
            ->where('status', 'Completed')
            ->where('created_at', '>=', $from)
            ->where('created_at', '<=', $to);

        $gasExpensesQuery = GasExpense::query()
            ->with(['user:id,name,role', 'driver:id,name'])
            ->where('expense_date', '>=', $data['from_date'])
            ->where('expense_date', '<=', $data['to_date'])
            ->latest('expense_date')
            ->latest('id');

        $allDelivOrders = $delivFeeQuery->get(['id', 'delivery_fee']);
        $totalDeliveryFees = (float) $allDelivOrders->sum(fn ($o) => (float) ($o->delivery_fee ?? 40.0));
        $gasExpenses = $gasExpensesQuery->get()->map(function (GasExpense $e) {
            return [
                'id' => $e->id,
                'amount' => (float) $e->amount,
                'amount_label' => '₱'.number_format((float) $e->amount, 2),
                'expense_date' => $e->expense_date?->format('Y-m-d') ?: \App\Support\ManilaTime::format($e->created_at, 'Y-m-d'),
                'note' => $e->note ?: 'Fuel / Gas Expense',
                'driver_id' => $e->driver_id,
                'driver_name' => $e->driver?->name ?: null,
                'order_id' => $e->order_id,
                'logged_by_id' => $e->user_id,
                'logged_by_name' => $e->user?->name ?: 'Staff',
                'logged_by_role' => $e->user?->role ?: 'staff',
                'created_at' => $e->created_at?->toISOString(),
            ];
        });
        $totalGasExpense = (float) $gasExpenses->sum('amount');
        $deliveryFinance = [
            'delivery_fees_collected' => $totalDeliveryFees,
            'total_gas_expense' => $totalGasExpense,
            'net_delivery_income' => $totalDeliveryFees - $totalGasExpense,
            'completed_deliveries_count' => $allDelivOrders->count(),
            'gas_expenses' => $gasExpenses,
        ];

        $ext = match (strtolower($data['export_as'])) {
            'excel', 'xlsx' => 'xlsx',
            'csv' => 'csv',
            default => 'pdf',
        };
        $rangeSlug = $data['from_date'].'_to_'.$data['to_date'];
        $fileName = str_replace(' ', '_', $data['format_type']).'_'.$rangeSlug.'.'.$ext;

        $shouldCreateRecord = $data['create_export_record'] ?? true;
        $reportPayload = null;

        if ($shouldCreateRecord) {
            $computedSize = $this->formatByteSize(
                isset($data['size_bytes']) ? (int) $data['size_bytes'] : null,
                $data['size'] ?? null
            );

            $report = ExportedReport::query()->create([
                'name' => $fileName,
                'format' => strtoupper($data['export_as']),
                'size' => $computedSize,
                'type' => $data['format_type'],
                'role' => $request->user()?->role ?? 'admin',
            ]);

            $reportPayload = [
                'id' => $report->id,
                'name' => $report->name,
                'date' => \App\Support\ManilaTime::format($report->created_at, 'M d, Y'),
                'size' => $report->size,
                'format' => $report->format,
                'type' => $report->type,
                'role' => $report->role,
                'created_at' => $report->created_at?->toISOString(),
            ];
        }

        return response()->json([
            'data' => [
                'id' => $reportPayload['id'] ?? null,
                'name' => $fileName,
                'date' => $reportPayload['date'] ?? \App\Support\ManilaTime::now()->format('M d, Y'),
                'size' => $reportPayload['size'] ?? null,
                'format' => strtoupper($data['export_as']),
                'type' => $data['format_type'],
                'role' => $reportPayload['role'] ?? ($request->user()?->role ?? 'admin'),
                'created_at' => $reportPayload['created_at'] ?? now()->toISOString(),
                'from_date' => $data['from_date'],
                'to_date' => $data['to_date'],
                'delivery_finance' => $deliveryFinance,
                'records' => $dataset,
            ],
        ], $shouldCreateRecord ? 201 : 200);
    }

    public function logExport(Request $request)
    {
        $today = \App\Support\ManilaTime::todayString();
        $data = $request->validate([
            'name' => ['required', 'string'],
            'format' => ['nullable', 'string'],
            'size' => ['nullable', 'string'],
            'size_bytes' => ['nullable', 'integer', 'min:0'],
            'type' => ['nullable', 'string'],
            'role' => ['nullable', 'string'],
            'from_date' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:'.$today],
            'to_date' => array_filter([
                'nullable',
                'date_format:Y-m-d',
                'before_or_equal:'.$today,
                $request->filled('from_date') ? 'after_or_equal:from_date' : null,
            ]),
        ], [
            'from_date.before_or_equal' => 'The From date cannot be in the future.',
            'to_date.before_or_equal' => 'The To date cannot be in the future.',
            'to_date.after_or_equal' => 'The From date cannot be later than the To date.',
        ]);

        $role = $request->user()?->role ?? ($data['role'] ?? 'admin');
        $format = strtoupper($data['format'] ?? pathinfo($data['name'], PATHINFO_EXTENSION) ?: 'PDF');
        $computedSize = $this->formatByteSize(
            isset($data['size_bytes']) ? (int) $data['size_bytes'] : null,
            $data['size'] ?? null
        );

        $report = ExportedReport::query()->create([
            'name' => $data['name'],
            'format' => $format,
            'size' => $computedSize,
            'type' => $data['type'] ?? $format,
            'role' => $role,
        ]);

        return response()->json([
            'message' => 'Export logged successfully',
            'data' => [
                'id' => $report->id,
                'name' => $report->name,
                'date' => \App\Support\ManilaTime::format($report->created_at, 'M d, Y'),
                'size' => $report->size,
                'format' => $report->format,
                'type' => $report->type,
                'role' => $report->role,
                'from_date' => $data['from_date'] ?? null,
                'to_date' => $data['to_date'] ?? null,
                'created_at' => $report->created_at?->toISOString(),
            ],
        ], 201);
    }

    public function destroy(ExportedReport $report)
    {
        $report->delete();

        return response()->json(['message' => 'Report deleted successfully']);
    }
}
