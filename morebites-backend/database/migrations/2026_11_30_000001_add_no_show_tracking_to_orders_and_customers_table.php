<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            if (! Schema::hasColumn('orders', 'no_show_reported_at')) {
                $table->timestamp('no_show_reported_at')->nullable()->after('cancellation_reason');
            }
            if (! Schema::hasColumn('orders', 'no_show_reported_by')) {
                $table->foreignId('no_show_reported_by')->nullable()->after('no_show_reported_at')->constrained('users')->nullOnDelete();
            }
            if (! Schema::hasColumn('orders', 'no_show_notes')) {
                $table->text('no_show_notes')->nullable()->after('no_show_reported_by');
            }
            if (! Schema::hasColumn('orders', 'no_show_proof')) {
                $table->string('no_show_proof')->nullable()->after('no_show_notes');
            }
            if (! Schema::hasColumn('orders', 'no_show_confirmed_at')) {
                $table->timestamp('no_show_confirmed_at')->nullable()->after('no_show_proof');
            }
            if (! Schema::hasColumn('orders', 'no_show_confirmed_by')) {
                $table->foreignId('no_show_confirmed_by')->nullable()->after('no_show_confirmed_at')->constrained('users')->nullOnDelete();
            }
        });

        Schema::table('customers', function (Blueprint $table) {
            if (! Schema::hasColumn('customers', 'no_show_count')) {
                $table->unsignedInteger('no_show_count')->default(0)->after('status');
            }
            if (! Schema::hasColumn('customers', 'last_no_show_at')) {
                $table->timestamp('last_no_show_at')->nullable()->after('no_show_count');
            }
            if (! Schema::hasColumn('customers', 'is_blocklisted')) {
                $table->boolean('is_blocklisted')->default(false)->after('last_no_show_at');
            }
            if (! Schema::hasColumn('customers', 'blocklisted_at')) {
                $table->timestamp('blocklisted_at')->nullable()->after('is_blocklisted');
            }
            if (! Schema::hasColumn('customers', 'blocklist_reason')) {
                $table->text('blocklist_reason')->nullable()->after('blocklisted_at');
            }
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            foreach (['no_show_confirmed_by', 'no_show_reported_by'] as $fkCol) {
                if (Schema::hasColumn('orders', $fkCol)) {
                    $table->dropConstrainedForeignId($fkCol);
                }
            }
            $dropCols = array_values(array_filter([
                'no_show_reported_at',
                'no_show_notes',
                'no_show_proof',
                'no_show_confirmed_at',
            ], fn ($col) => Schema::hasColumn('orders', $col)));
            if (! empty($dropCols)) {
                $table->dropColumn($dropCols);
            }
        });

        Schema::table('customers', function (Blueprint $table) {
            $dropCols = array_values(array_filter([
                'no_show_count',
                'last_no_show_at',
                'is_blocklisted',
                'blocklisted_at',
                'blocklist_reason',
            ], fn ($col) => Schema::hasColumn('customers', $col)));
            if (! empty($dropCols)) {
                $table->dropColumn($dropCols);
            }
        });
    }
};
