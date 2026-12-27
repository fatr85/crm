<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('animal_species', function (Blueprint $table) {
            $table->id();
            $table->foreignId('clinic_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->timestamps();
            $table->unique(['clinic_id', 'name']);
        });

        Schema::create('animal_breeds', function (Blueprint $table) {
            $table->id();
            $table->foreignId('species_id')->constrained('animal_species')->cascadeOnDelete();
            $table->string('name');
            $table->timestamps();
            $table->unique(['species_id', 'name']);
        });

        Schema::create('animals', function (Blueprint $table) {
            $table->id();
            $table->foreignId('clinic_id')->constrained()->cascadeOnDelete();
            $table->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $table->foreignId('species_id')->constrained('animal_species')->restrictOnDelete();
            $table->foreignId('breed_id')->nullable()->constrained('animal_breeds')->nullOnDelete();
            $table->string('name');
            $table->string('gender', 20);
            $table->date('birth_date')->nullable();
            $table->decimal('weight', 8, 2)->nullable();
            $table->string('color')->nullable();
            $table->string('microchip')->nullable()->unique();
            $table->text('allergies')->nullable();
            $table->text('notes')->nullable();
            $table->timestamp('visited_at')->nullable();
            $table->unsignedBigInteger('created_by')->nullable()->index();
            $table->timestamps();
            $table->softDeletes();
            $table->index(['customer_id', 'visited_at']);
        });

        Schema::create('animal_photos', function (Blueprint $table) {
            $table->id();
            $table->foreignId('animal_id')->constrained()->cascadeOnDelete();
            $table->string('path');
            $table->string('original_name');
            $table->string('mime_type', 100);
            $table->unsignedInteger('size');
            $table->unsignedBigInteger('created_by')->nullable()->index();
            $table->timestamps();
        });

        Schema::create('animal_insurances', function (Blueprint $table) {
            $table->id();
            $table->foreignId('animal_id')->constrained()->cascadeOnDelete();
            $table->string('number');
            $table->string('type')->nullable();
            $table->string('insurer')->nullable();
            $table->date('start_date')->nullable();
            $table->date('expiry_date')->nullable();
            $table->timestamps();
            $table->softDeletes();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('animal_insurances');
        Schema::dropIfExists('animal_photos');
        Schema::dropIfExists('animals');
        Schema::dropIfExists('animal_breeds');
        Schema::dropIfExists('animal_species');
    }
};
