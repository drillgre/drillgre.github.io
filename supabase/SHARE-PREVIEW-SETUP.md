# Dynamic social previews for shared questions

This feature provides a crawler-readable Open Graph page for each published question and stores its generated PNG in a dedicated public Storage bucket. The public page remains `question.html?id=...`; the social-share URL is the Supabase Edge Function URL.

## One-time deployment

The repository contains the function at `supabase/functions/share-question/index.ts`.

The repository configuration sets `verify_jwt = false` so Facebook, Reddit, and other unauthenticated crawlers can request the GET metadata page. The POST image-upload route performs its own signed-in-user verification.\n\nDeploy it from the Supabase project linked to DrillGRE:

```bash
supabase functions deploy share-question
supabase secrets set SUPABASE_ANON_KEY="YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY"
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are supplied by the Supabase Edge Functions runtime. Do not put the service-role key in the website or repository, and do not add it to GitHub. The function creates the public `question-share-images` bucket on first authenticated image upload.

The upload endpoint requires a signed-in learner session and checks that the question is publicly available through `get_shared_gre_question`. Only PNG files are accepted, with a size limit. The GET endpoint returns Open Graph and Twitter metadata for social crawlers and redirects human visitors to the normal question page.

## Validation

1. Sign in to DrillGRE and open a published Question Bank item.
2. Choose Share question. Wait until the preview image is generated and uploaded.
3. Copy the social link and paste it into a private Facebook post or use Facebook Sharing Debugger to scrape it.
4. Open the social link in a normal browser. It should redirect to the question page.
5. Confirm the image URL is publicly accessible and shows the question image.

Social networks cache previews. After replacing an image or metadata, request a fresh scrape in the platform's sharing debugger.
\n\nThe social preview link has this form: `https://aayzpcfryixauwsytphd.supabase.co/functions/v1/share-question?id=QUESTION_UUID`. This endpoint is intentionally used instead of the static GitHub Pages question URL because social crawlers need server-rendered, question-specific Open Graph tags. Human visitors are redirected to the normal `https://drillgre.com/question.html?id=...` page.\n