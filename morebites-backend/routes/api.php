<?php

use App\Http\Controllers\Api\AccountController;
use App\Http\Controllers\Api\ArchiveController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\BlacklistController;
use App\Http\Controllers\Api\CustomerAppController;
use App\Http\Controllers\Api\CustomerController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\DeliveryRateController;
use App\Http\Controllers\Api\DispatchController;
use App\Http\Controllers\Api\ExpiringStockController;
use App\Http\Controllers\Api\DriverAppController;
use App\Http\Controllers\Api\DriverController;
use App\Http\Controllers\Api\GasExpenseController;
use App\Http\Controllers\Api\InventoryController;
use App\Http\Controllers\Api\LoyaltySettingController;
use App\Http\Controllers\Api\MenuController;
use App\Http\Controllers\Api\MobileAuthController;
use App\Http\Controllers\Api\NotificationController;
use App\Http\Controllers\Api\OrderController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\StoreSettingController;
use App\Http\Controllers\Api\TrackingController;
use Illuminate\Support\Facades\Route;

Route::middleware('throttle:login')->group(function () {
    Route::post('/login', [AuthController::class, 'login']);
    Route::post('/mobile/login', [MobileAuthController::class, 'login']);
    Route::post('/driver/login', [DriverAppController::class, 'login']);
    Route::post('/customer/login', [CustomerAppController::class, 'login']);
});

Route::post('/customer/register', [CustomerAppController::class, 'register'])
    ->middleware('throttle:registration');

Route::post('/customer/forgot-password', [CustomerAppController::class, 'requestPasswordResetOtp']);
Route::post('/customer/verify-otp', [CustomerAppController::class, 'verifyPasswordResetOtp']);
Route::post('/customer/reset-password', [CustomerAppController::class, 'resetPasswordWithToken']);

Route::middleware('throttle:api')->group(function () {
    Route::get('/customer/menu', [CustomerAppController::class, 'menu']);
    Route::get('/menu/top-selling', [CustomerAppController::class, 'topSelling']);
    Route::get('/delivery-rates', [DeliveryRateController::class, 'index']);
    Route::get('/delivery-rates/quote', [DeliveryRateController::class, 'quote']);
});

Route::middleware(['auth:sanctum', 'throttle:api'])->group(function () {
    Route::get('/customer/me', [CustomerAppController::class, 'me']);
    Route::patch('/customer/profile', [CustomerAppController::class, 'updateProfile']);
    Route::get('/customer/loyalty', [CustomerAppController::class, 'loyalty']);
    Route::get('/customer/loyalty/history', [CustomerAppController::class, 'loyaltyHistory']);
    Route::get('/customer/addresses', [CustomerAppController::class, 'addresses']);
    Route::post('/customer/addresses', [CustomerAppController::class, 'storeAddress']);
    Route::put('/customer/addresses/{address}', [CustomerAppController::class, 'updateAddress']);
    Route::patch('/customer/addresses/{address}', [CustomerAppController::class, 'updateAddress']);
    Route::patch('/customer/addresses/{address}/default', [CustomerAppController::class, 'setDefaultAddress']);
    Route::delete('/customer/addresses/{address}', [CustomerAppController::class, 'destroyAddress']);
    Route::get('/customer/orders', [CustomerAppController::class, 'orders']);
    Route::get('/customer/orders/by-key/{key}', [CustomerAppController::class, 'showByKey']);
    Route::get('/customer/orders/{order}', [CustomerAppController::class, 'showOrder']);
    Route::post('/customer/orders', [CustomerAppController::class, 'placeOrder']);

    Route::middleware('driver.active')->group(function () {
        Route::get('/driver/me', [DriverAppController::class, 'me']);
        Route::patch('/driver/profile', [DriverAppController::class, 'updateProfile']);
        Route::post('/driver/change-password', [DriverAppController::class, 'changePassword']);
        Route::patch('/driver/location', [DriverAppController::class, 'updateLocation']);
        Route::get('/driver/orders', [DriverAppController::class, 'orders']);
        Route::get('/driver/orders/{order}', [DriverAppController::class, 'showOrder']);
        Route::get('/driver/orders/{order}/tracking', [TrackingController::class, 'show']);
        Route::patch('/driver/orders/{order}/status', [DriverAppController::class, 'updateOrderStatus']);
        Route::post('/driver/orders/{order}/status', [DriverAppController::class, 'updateOrderStatus']);
        Route::post('/driver/orders/{order}/report', [DriverAppController::class, 'reportIssue']);
        Route::post('/driver/orders/{order}/no-show', [DriverAppController::class, 'reportNoShow']);

        Route::patch('/deliveries/{order}/location', [TrackingController::class, 'updateDeliveryLocation']);
        Route::post('/deliveries/{order}/location', [TrackingController::class, 'updateDeliveryLocation']);
        Route::get('/deliveries/{order}/location', [TrackingController::class, 'deliveryLocation']);

        Route::get('/mobile/me', [MobileAuthController::class, 'me']);

        Route::get('/notifications/unread-count', [NotificationController::class, 'unreadCount']);
        Route::get('/notifications', [NotificationController::class, 'index']);
        Route::patch('/notifications/{notification}/read', [NotificationController::class, 'markAsRead']);
        Route::post('/notifications/mark-all-read', [NotificationController::class, 'markAllAsRead']);
    });

    Route::get('/customer/orders/{order}/tracking', [TrackingController::class, 'show']);
    Route::post('/customer/orders/{order}/rate', [CustomerAppController::class, 'rateOrder']);

    Route::get('/me', [AuthController::class, 'me']);
    Route::get('/loyalty/rates', [LoyaltySettingController::class, 'rates']);
    Route::get('/store/prep-time', [StoreSettingController::class, 'show']);
    Route::post('/logout', [AuthController::class, 'logout']);

    Route::middleware('page.access:Dashboard')->group(function () {
        Route::get('/dashboard', [DashboardController::class, 'index']);
    });

    Route::middleware('page.access:Orders')->group(function () {
        Route::get('/orders/lookup-loyalty', [OrderController::class, 'lookupLoyalty']);
        Route::get('/orders/menu-options', [OrderController::class, 'menuOptions']);
        Route::get('/orders/by-key/{key}', [OrderController::class, 'showByKey']);
        Route::get('/orders', [OrderController::class, 'index']);
        Route::post('/orders', [OrderController::class, 'store']);
        Route::patch('/orders/{order}/status', [OrderController::class, 'updateStatus']);
        Route::post('/orders/{order}/confirm-no-show', [OrderController::class, 'confirmNoShow']);
        Route::post('/orders/{order}/resume-delivery', [OrderController::class, 'resumeDelivery']);
        Route::get('/orders/{order}/tracking', [TrackingController::class, 'show']);
    });

    Route::middleware('page.access:Menu')->group(function () {
        Route::get('/menu', [MenuController::class, 'index']);
        Route::post('/menu', [MenuController::class, 'store']);
        Route::put('/menu/{menu}', [MenuController::class, 'update']);
        Route::post('/menu/{menu}', [MenuController::class, 'update']);
        Route::patch('/menu/{menu}/availability', [MenuController::class, 'toggleAvailability']);
        Route::patch('/menu/{menu}/archive', [MenuController::class, 'archive']);
        Route::patch('/menu/{menu}/restore', [MenuController::class, 'restore']);
    });

    Route::middleware('page.access:Inventory')->group(function () {
        Route::get('/inventory/logs', [InventoryController::class, 'logs']);
        Route::get('/inventory/expiring', [ExpiringStockController::class, 'index']);
        Route::post('/inventory/batches/{batch}/expiring/waste', [ExpiringStockController::class, 'markWasteBatch']);
        Route::post('/inventory/batches/{batch}/expiring/kitchen-priority', [ExpiringStockController::class, 'setKitchenPriorityBatch']);
        Route::post('/inventory/batches/{batch}/expiring/promo', [ExpiringStockController::class, 'setPromoBatch']);
        Route::post('/inventory/batches/{batch}/expiring/resolve', [ExpiringStockController::class, 'resolveBatch']);
        Route::post('/inventory/{inventory}/expiring/waste', [ExpiringStockController::class, 'markWaste']);
        Route::post('/inventory/{inventory}/expiring/kitchen-priority', [ExpiringStockController::class, 'setKitchenPriority']);
        Route::post('/inventory/{inventory}/expiring/promo', [ExpiringStockController::class, 'setPromo']);
        Route::post('/inventory/{inventory}/expiring/resolve', [ExpiringStockController::class, 'resolve']);
        Route::get('/inventory', [InventoryController::class, 'index']);
        Route::post('/inventory', [InventoryController::class, 'store']);
        Route::put('/inventory/{inventory}', [InventoryController::class, 'update']);
        Route::post('/inventory/{inventory}/restock', [InventoryController::class, 'restock']);
        Route::patch('/inventory/{inventory}/archive', [InventoryController::class, 'archive']);
        Route::patch('/inventory/{inventory}/restore', [InventoryController::class, 'restore']);
        Route::delete('/inventory/{inventory}', [InventoryController::class, 'destroy']);
    });

    Route::middleware('page.access:Dispatch')->group(function () {
        Route::get('/dispatch', [DispatchController::class, 'index']);
        Route::get('/dispatch/fleet', [TrackingController::class, 'fleet']);
        Route::post('/dispatch/{order}/assign', [DispatchController::class, 'assign']);
    });

    Route::middleware('page.access:Reports')->group(function () {
        Route::get('/reports', [ReportController::class, 'index']);
        Route::get('/reports/customers', [ReportController::class, 'customers']);
        Route::post('/reports/generate', [ReportController::class, 'generate']);
        Route::post('/reports/log-export', [ReportController::class, 'logExport']);
        Route::delete('/reports/{report}', [ReportController::class, 'destroy']);
        Route::get('/gas-expenses', [GasExpenseController::class, 'index']);
        Route::post('/gas-expenses', [GasExpenseController::class, 'store']);
        Route::delete('/gas-expenses/{id}', [GasExpenseController::class, 'destroy']);
    });

    Route::middleware('page.access:Driver')->group(function () {
        Route::get('/drivers', [DriverController::class, 'index']);
        Route::get('/drivers/{user}', [DriverController::class, 'show']);
        Route::post('/drivers/{user}/suspend', [DriverController::class, 'suspend']);
        Route::post('/drivers/{user}/reactivate', [DriverController::class, 'reactivate']);
        Route::post('/drivers/{user}/unsuspend', [DriverController::class, 'reactivate']);
        Route::post('/drivers/{user}/blacklist', [DriverController::class, 'blacklist']);
    });

    Route::middleware(['page.access:Settings', 'not.cashier'])->group(function () {
        Route::post('/delivery-rates', [DeliveryRateController::class, 'store']);
        Route::put('/delivery-rates/{deliveryRate}', [DeliveryRateController::class, 'update']);
        Route::delete('/delivery-rates/{deliveryRate}', [DeliveryRateController::class, 'destroy']);
        Route::get('/loyalty-settings', [LoyaltySettingController::class, 'show']);
        Route::put('/loyalty-settings', [LoyaltySettingController::class, 'update']);
        Route::get('/loyalty-settings/history', [LoyaltySettingController::class, 'history']);
        Route::get('/loyalty/settings/history', [LoyaltySettingController::class, 'history']);
        Route::get('/store-settings/prep-time', [StoreSettingController::class, 'show']);
        Route::put('/store-settings/prep-time', [StoreSettingController::class, 'update']);
    });

    Route::middleware(['page.access:Customers', 'not.cashier:Customers'])->group(function () {
        Route::get('/customers', [CustomerController::class, 'index']);
        Route::get('/customers/{customer}', [CustomerController::class, 'show']);
        Route::post('/customers/{customer}/blocklist', [CustomerController::class, 'blocklist']);
        Route::post('/customers/{customer}/reinstate', [CustomerController::class, 'reinstate']);
    });

    Route::middleware(['page.access:Account', 'not.cashier'])->group(function () {
        Route::get('/accounts', [AccountController::class, 'index']);
        Route::post('/accounts/admins', [AccountController::class, 'storeAdmin']);
        Route::post('/accounts/drivers', [AccountController::class, 'storeDriver']);
        Route::post('/accounts/cashiers', [AccountController::class, 'storeCashier']);
        Route::put('/accounts/{user}', [AccountController::class, 'update']);
        Route::patch('/accounts/{user}/role-access', [AccountController::class, 'updateRoleAccess']);
        Route::patch('/accounts/{user}/allowed-pages', [AccountController::class, 'updateAllowedPages']);
        Route::post('/accounts/{user}/block', [AccountController::class, 'block']);

        Route::get('/blacklist', [BlacklistController::class, 'index']);
        Route::get('/blacklist/{blacklist}', [BlacklistController::class, 'show']);
        Route::patch('/blacklist/{blacklist}/notes', [BlacklistController::class, 'updateNotes']);
        Route::post('/blacklist/{blacklist}/unblacklist', [BlacklistController::class, 'unblacklist']);
        Route::post('/blacklist/{blacklist}/reinstate', [BlacklistController::class, 'unblacklist']);
        Route::delete('/blacklist/{blacklist}', [BlacklistController::class, 'unblacklist']);
        Route::get('/archive', [ArchiveController::class, 'index']);
        Route::post('/archive/{user}/restore', [ArchiveController::class, 'restore']);
        Route::delete('/archive/{user}', [ArchiveController::class, 'destroy']);
    });
});
