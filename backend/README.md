# Photo calorie estimates: setup

Optional. The app works without it. Food photos you tap "Estimate calories" on go through your own
small backend (a free Cloudflare Worker) to Anthropic's Claude. The AI key stays in Cloudflare.
Never put the key in this repository, in a chat, or in the app.

**Cost:** about 1 to 3 US cents a photo (estimate, not yet measured). Cloudflare's free plan is enough.

## 1. AI key, with a spending limit
1. Sign in or sign up at https://platform.claude.com (billed separately from a Claude app plan; Max, Ultra and
   Team plans can link monthly API credits under claude.ai Settings > Billing > API credits).
2. If you have no linked credits: Billing > Buy credits. Leave auto-reload off.
3. https://platform.claude.com/spending/spend-limits : set a monthly limit, such as $5.
4. API keys > create a key named `fitness-photos`. Copy it straight into step 2.4 below.

## 2. Backend
1. Sign in or sign up at https://dash.cloudflare.com
2. Workers & Pages > Create application > Start with Hello World! Name it `food-photos`, then Deploy.
3. Workers KV > Create instance, name it `food-photos-usage`. Open the Worker > Bindings > Add binding >
   KV namespace. Variable name `USAGE`, pick that namespace.
4. Worker > Settings > Variables and Secrets > Add, type **Secret**, twice:
   - `ANTHROPIC_API_KEY`: the key from step 1
   - `APP_CODE`: a passphrase you make up, 12 characters or more, not used anywhere else
5. Worker > Edit code. Replace everything with `backend/worker.js`, then Deploy.
6. Copy the Worker's address (`https://food-photos.<your name>.workers.dev`).

Optional text variables: `MONTHLY_CAP_USD` (5) and `DAILY_PHOTOS` (25).

## 3. App
Settings > Food photo estimates > Set up: the address, the same app code, tick the box, Save and check.

## Limits and privacy
- The Console limit is the hard stop. The Worker's own caps are a second guard and can overshoot by a photo or two.
- The Worker saves only a photo count and a spending total.
- Anthropic says API data is not used for training by default and is normally deleted within 30 days
  (longer if flagged for a policy breach or required by law).
- To stop everything: delete the API key in the Console.
