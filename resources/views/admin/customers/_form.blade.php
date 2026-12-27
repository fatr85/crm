<div class="field"><label for="name">نام و نام خانوادگی</label><input id="name" name="name" value="{{ old('name', $customer->name ?? '') }}" required></div>
<div class="field"><label for="mobile">موبایل</label><input id="mobile" name="mobile" dir="ltr" value="{{ old('mobile', $customer->mobile ?? '') }}" required></div>
<div class="field"><label for="email">ایمیل</label><input id="email" name="email" type="email" dir="ltr" value="{{ old('email', $customer->email ?? '') }}"></div>
<div class="field"><label for="national_code">کد ملی</label><input id="national_code" name="national_code" dir="ltr" value="{{ old('national_code', $customer->national_code ?? '') }}"></div>
<div class="field"><label for="address">آدرس</label><textarea id="address" name="address">{{ old('address', $customer->address ?? '') }}</textarea></div>
<div class="field"><label for="notes">یادداشت</label><textarea id="notes" name="notes">{{ old('notes', $customer->notes ?? '') }}</textarea></div>
