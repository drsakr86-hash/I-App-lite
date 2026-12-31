# نسخة احتياطية أسبوعية مشفرة

1. أنشئ مستودعاً جديداً **Private** على GitHub (مثلاً `iapp-backups`).
2. انسخ `backup.yml` إلى `.github/workflows/backup.yml` فيه.
3. من Settings ← Secrets and variables ← Actions أضف:
   - `SUPABASE_DB_URL`: رابط الـ Session pooler من Supabase (زر Connect) وبه كلمة مرور القاعدة.
   - `BACKUP_PASSPHRASE`: جملة سر طويلة. احفظها خارج GitHub، فبدونها لا يمكن فتح النسخة.
4. من تبويب Actions شغّل `weekly-backup` مرة يدوياً وتأكد أن الملف ظهر.

الاسترجاع: `gpg -d iapp-DATE.dump.gpg > iapp.dump` ثم `pg_restore` على قاعدة **جديدة فارغة** (جرّبه مرة).

النسخة تشمل جداول `public` و `auth`. لا تشمل ملفات Storage (صور الأشعة الخاصة) ولا صور Cloudinary.
