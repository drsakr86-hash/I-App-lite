# برنامج الأندرويد لـ I-App Lite

برنامج أندرويد بيفتح النسخة المنشورة من الموقع (`app_url` في `app/src/main/res/values/strings.xml`)، وبيضيف: الطباعة، الكاميرا ورفع الملفات، الميكروفون، حفظ الملفات في التنزيلات، زر الرجوع، وإشعارات واتساب والبرنامج مقفول. تعديلات الموقع بتوصل للبرنامج من غير APK جديد.

## بناء APK
1. افتح الفولدر ده (`android`) في Android Studio.
2. زوّد `versionCode` و`versionName` في `app/build.gradle`.
3. من قائمة Build: ‏Generate App Bundles or APKs ثم Generate APKs. الملف في `app/build/outputs/apk/debug/`.

النسخة اللي على الموبايلات موقّعة بمفتاح debug الموجود على لاب العيادة (`.android/debug.keystore` في فولدر المستخدم). APK مبني من جهاز تاني مش هيتثبّت فوقها إلا لو المفتاح ده اتنقل للجهاز. المفتاح ما يترفعش هنا أبدًا.

## الملفات
- `assets/bridge.js`: بيوصل صفحة الموقع بالأندرويد (طباعة، حفظ، إشعارات).
- `WebActivity.java`: الشاشة الأساسية. `PageActivity.java`: الصفحات اللي بتفتح في نافذة منفصلة (شاشة قياس النظر).
- `Push.java` و`GmsRegistration.java`: التسجيل للإشعارات عن طريق Google Play services بمفتاح VAPID العام بتاع السيرفر، من غير Firebase.
