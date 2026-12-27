<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('vaccine_types', function (Blueprint $table) {
            $table->id();
            $table->foreignId('clinic_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->unsignedInteger('repeat_interval_months')->nullable();
            $table->text('description')->nullable();
            $table->timestamps();
            $table->unique(['clinic_id', 'name']);
        });

        Schema::create('appointment_series', function (Blueprint $table) {
            $table->id();
            $table->foreignId('clinic_id')->constrained()->cascadeOnDelete();
            $table->foreignId('doctor_id')->constrained()->cascadeOnDelete();
            $table->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $table->foreignId('animal_id')->constrained()->cascadeOnDelete();
            $table->foreignId('vaccine_type_id')->nullable()->constrained('vaccine_types')->nullOnDelete();
            $table->string('frequency');
            $table->unsignedInteger('interval_days')->nullable();
            $table->date('start_date');
            $table->date('end_date')->nullable();
            $table->boolean('active')->default(true);
            $table->timestamps();
            $table->softDeletes();
            $table->index(['doctor_id', 'start_date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('appointment_series');
        Schema::dropIfExists('vaccine_types');
    }
};
