# دامەزراندن

نزیکەی ٢٠ خولەک. هەنگاوی ١ تا ٣ بەسن بۆ ئەوەی کار دەست پێ بکات.

## ١. داتابەیس (Supabase)

1. لە [supabase.com](https://supabase.com) پڕۆژەیەکی نوێ دروست بکە. ناوچەی Frankfurt یان نزیکترین هەڵبژێرە.
2. **Authentication > Sign In / Providers**: بژاردەی **Allow new users to sign up** بکوژێنەرەوە. ئەمە پێش هەنگاوی دواتر بکە.
3. **SQL Editor > New query**: ناوەڕۆکی `supabase/setup.sql` بلکێنە و **Run** دابگرە. تەنها یەک جار.
4. **Authentication > Users > Add user > Create new user**: ئیمەیڵ و وشەی نهێنیی خۆت بنووسە و **Auto Confirm User** هەڵبژێرە.
   یەکەم هەژمار خۆکار دەبێتە **خاوەن**.
5. لە **Settings > API Keys** ئەم دوو نرخە کۆپی بکە: Project URL و Publishable key (`sb_publishable_...`).

> هەرگیز Secret key لە Vercel یان لە GitHub دامەنێ.

## ٢. ماڵپەڕ

لە Vercel، Cloudflare Pages یان Netlify ڕێپۆزیتۆرییەکەی GitHub ببەستەرەوە (Framework: Vite، Build: `npm run build`، Output: `dist`) و ئەم دوو گۆڕاوە زیاد بکە:

| ناو | نرخ |
|---|---|
| `VITE_SUPABASE_URL` | Project URL |
| `VITE_SUPABASE_KEY` | Publishable key |

دواتر هەر `git push` ێک بۆ `main` خۆکار بڵاو دەبێتەوە.

پلانی بێ‌بەرامبەری Vercel (Hobby) تەنها بۆ بەکارهێنانی نابازرگانییە. بۆ کاری بازرگانی Vercel Pro یان Cloudflare Pages بەکاربهێنە.

## ٣. یەکەم چوونەژوورەوە

بە هەژماری خاوەن بچۆ ژوورەوە. لیستی «پێش دەستپێکردن» سێ کار پیشان دەدات: ناوی کار، نرخەکان، کارمەندان.
نرخەکان لە سفرەوە دەست پێ دەکەن. پێشوازی ناتوانێت خزمەتگوزارییەک بفرۆشێت تا نرخی بۆ دانەنرێت.

لە مۆبایل: iPhone > Safari > Share > Add to Home Screen. Android > Chrome > Install app.

## ٤. فەنکشنەکانی سێرڤەر

پێویستن بۆ دروستکردنی کارمەند لەناو بەرنامەکە، WhatsApp API و push.

**بە GitHub:** لە Settings > Secrets and variables > Actions ئەمانە زیاد بکە: `SUPABASE_ACCESS_TOKEN`، `SUPABASE_PROJECT_REF`، `SUPABASE_DB_PASSWORD`. پاشان Actions > Deploy Supabase > Run workflow.

**بە کۆمپیوتەر:**

```bash
npx supabase login
npx supabase functions deploy --project-ref YOUR_REF
npx supabase secrets set APP_ORIGIN=https://your-site.example --project-ref YOUR_REF
```

پێش ئەوە، دەتوانیت کارمەند لە Supabase (وەک هەنگاوی ١.٤) زیاد بکەیت و لە پەڕەی «کارمەندان» ڕۆڵی بدەیتێ و چالاکی بکەیت.

## ٥. WhatsApp Business Cloud API (ئارەزوومەندانە)

1. لە [developers.facebook.com](https://developers.facebook.com) ئەپێکی Business دروست بکە و WhatsApp زیاد بکە.
2. کلیلەکان لە Supabase دابنێ (Edge Functions > Secrets):

| Secret | سەرچاوە |
|---|---|
| `WHATSAPP_TOKEN` | System User token ی هەمیشەیی |
| `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp > API Setup |
| `WHATSAPP_APP_SECRET` | App settings > Basic |
| `WHATSAPP_VERIFY_TOKEN` | وشەیەکی نهێنی کە خۆت دایدەنێیت |
| `WHATSAPP_API_VERSION` | ئارەزوومەندانە، بنەڕەت `v24.0` |

3. Webhook: `https://YOUR_REF.supabase.co/functions/v1/whatsapp-webhook` و خانەی `messages` چالاک بکە.
4. لە Meta قاڵبەکان بنێرە بۆ پەسەندکردن، پاشان ناوەکانیان لە «پەیامەکان > قاڵبەکان» بنووسە. دەرەوەی ٢٤ کاتژمێر، Meta تەنها قاڵبی پەسەندکراو دەگەیەنێت.
   ئەگەر کوردیی سۆرانی لە لیستی زمانەکانی Meta دا نەبوو، قاڵبەکە بە زمانێکی تر تۆمار بکە و کۆدەکەی لە خانەی «کۆدی زمانی قاڵب» بنووسە. پەسەندکردن بڕیاری Meta یە.
5. لە «ڕێکخستنەکان > واتساپ» چالاکی بکە.

## ٦. کاری خۆکار و push (ئارەزوومەندانە)

- `CRON_SECRET` لە Secrets دابنێ، پاشان `supabase/schedule.sql` بە دوو نرخەکەی خۆتەوە لە SQL Editor کارپێ بکە.
- `npx web-push generate-vapid-keys` کارپێ بکە. `VAPID_PUBLIC_KEY`، `VAPID_PRIVATE_KEY` و `VAPID_SUBJECT` (`mailto:...`) لە Supabase Secrets دابنێ، و کلیلی گشتی وەک `VITE_VAPID_PUBLIC_KEY` لە ماڵپەڕەکە.

## ٧. پاشەکەوت

- دەستی: ڕێکخستنەکان > پاشەکەوتی داتا.
- خۆکار: لە GitHub Secrets `SUPABASE_DB_URL` (Session pooler) و `BACKUP_PASSPHRASE` دابنێ. هەموو شەوێک پاشەکەوتێکی کۆدکراو دروست دەکرێت و ٣٠ ڕۆژ دەمێنێتەوە.
- پلانی بێ‌بەرامبەری Supabase پاشەکەوتی خۆکاری نییە و دوای هەفتەیەک بێ چالاکی پڕۆژەکە ڕادەگرێت.
