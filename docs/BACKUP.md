# النسخ الاحتياطي اليومي لقاعدة البيانات

الـ workflow: `.github/workflows/db-backup.yml`. يعمل يوميًا، ويفحص أن النسخة سليمة وفيها جداول بيانات،
ثم يشفّرها بمفتاح age العام ويرفعها كـ Artifact لمدة 30 يومًا.

## الإعداد (مرة واحدة)
1. على جهازك: ثبّت age (`brew install age` أو `apt install age`) ثم `age-keygen -o iapp-backup.key`.
   - السطر الذي يبدأ بـ `age1...` = المفتاح العام.
   - الملف `iapp-backup.key` = المفتاح الخاص: احفظه في مدير كلمات المرور ونسخة خارج الجهاز. بدونه لا يمكن فك النسخ.
2. Supabase → Project Settings → Database → Connection string (Session pooler، يعمل على IPv4) → انسخ الرابط مع كلمة المرور.
3. GitHub → Settings → Secrets and variables → Actions → أضف:
   - `SUPABASE_DB_URL` = الرابط
   - `BACKUP_AGE_PUBLIC_KEY` = المفتاح العام (age1...)
4. Actions → DB Backup → Run workflow، وتأكد أنه نجح.

## الاستعادة
```
age -d -i iapp-backup.key iapp-2026-12-11.dump.age > backup.dump
pg_restore --no-owner -d "$TARGET_DB_URL" backup.dump
```
جرّب الاستعادة على مشروع Supabase تجريبي مرة على الأقل. النسخة غير المجرّبة ليست نسخة موثوقة.

## ملاحظات
- النسخة تغطي schema `public` فقط (بيانات العيادة). لا تشمل ملفات Storage ولا مستخدمي Auth.
- الريبو public: الـ Artifacts قابلة للتنزيل من أي حساب GitHub، لذلك التشفير إجباري، ولا تعطّله أبدًا.
  الأفضل لاحقًا رفع النسخة إلى تخزين خاص (ريبو private أو Bucket) بدل الـ Artifact.
