# From Codebase to App Store: Launch Checklist

## Phase 1: Accounts & API Keys (Day 1)
- [ ] **Apple Developer Account** — $99/year at developer.apple.com. Required for App Store + HealthKit entitlements
- [ ] **App Store Connect** — Create the app listing (name: "Nutrition Agent" or whatever you want to call it)
- [ ] **Instacart Developer Platform** — Apply at instacart.com/company/business/developers. ~1 week for dev key, submit demo for production key
- [ ] **USDA FoodData Central API key** — Free at fdc.nal.usda.gov/api-key-signup.html (replaces DEMO_KEY)
- [ ] **Anthropic API key** — api.anthropic.com, add billing with enough credits (~$20/month to start)
- [ ] **Railway account** — railway.app, add billing (Hobby plan $5/month is fine to start)
- [ ] **GitHub repo** — Push the code, set up the CI secrets

## Phase 2: Backend Deployment (Day 1-2)
- [ ] **Create Railway project** — `railway init` in the repo
- [ ] **Set environment variables on Railway**:
  ```
  ANTHROPIC_API_KEY=sk-ant-...
  INSTACART_API_KEY=...
  USDA_API_KEY=...
  AUTH_SECRET=<generate a random 64-char string>
  PORT=3000
  DATA_DIR=/data
  LOG_LEVEL=info
  CORS_ORIGIN=*   # tighten later
  ```
- [ ] **Attach persistent volume** — Railway Settings → Volumes → Mount at `/data` (this is where SQLite lives — without this, data is lost on redeploy)
- [ ] **Deploy** — `railway up` or push to GitHub (CI deploys automatically)
- [ ] **Verify** — Hit `https://your-app.railway.app/health` and `/api/status`
- [ ] **Custom domain** (optional) — `api.nutritionagent.app` or similar

## Phase 3: App Store Connect — Subscriptions (Day 2)
- [ ] **Create subscription group** — App Store Connect → Your App → Subscriptions → Create Group: "Nutrition Agent Premium"
- [ ] **Create monthly subscription**:
  - Reference name: "Monthly"
  - Product ID: `nutrition_agent_monthly`
  - Price: $9.99
  - Duration: 1 month
  - Free trial: None (we handle trial app-side)
- [ ] **Create annual subscription**:
  - Reference name: "Annual"
  - Product ID: `nutrition_agent_annual`
  - Price: $79.99
  - Duration: 1 year
  - Free trial: None
- [ ] **Set up App Store Server Notifications v2**:
  - URL: `https://your-app.railway.app/api/subscriptions/webhook`
  - Version: v2
  - This is in App Store Connect → General → App Information → App Store Server Notifications
- [ ] **Create sandbox test accounts** — Users and Access → Sandbox → Testers → Add 2 test accounts for testing purchases

## Phase 4: iOS App Configuration (Day 2-3)
- [ ] **Open the Xcode project** — `ios/NutritionAgent/NutritionAgent.xcodeproj`
- [ ] **Set your Team** — Xcode → NutritionAgent target → Signing & Capabilities → Select your Apple Developer team
- [ ] **Set Bundle ID** — Something like `com.yourname.nutritionagent`
- [ ] **Update API base URL** — In `APIClient.swift`, change the default `baseURL` to your Railway URL
- [ ] **Add StoreKit configuration file** (for testing):
  - File → New → StoreKit Configuration File
  - Add the two subscription products matching the IDs above
  - Enable StoreKit Testing in the scheme (Edit Scheme → Run → Options → StoreKit Configuration)
- [ ] **Build on a real device** — HealthKit doesn't work in simulator. Connect your iPhone, build and run
- [ ] **Test the full onboarding flow** on device
- [ ] **Test HealthKit authorization** — Should prompt for permissions
- [ ] **Test subscription purchase** with sandbox account
- [ ] **Test photo capture** and calorie estimation

## Phase 5: App Store Submission Prep (Day 3-5)
- [ ] **App icon** — Design a 1024x1024 icon, add to `Assets.xcassets/AppIcon`
- [ ] **Screenshots** — Take 5-6 screenshots on iPhone 15 Pro Max (6.7") and iPhone SE (4.7"):
  1. Onboarding welcome screen
  2. Meal plan selection (the 3 cards)
  3. Dashboard with today's meals
  4. Calorie ring + budget progress
  5. Photo calorie estimation
  6. Weekly plan view
- [ ] **App description** for App Store:
  ```
  Your weekly grocery autopilot. Plan meals, order groceries,
  track nutrition — all automated.

  • AI plans 3 meal options weekly based on your Apple Watch activity
  • Orders groceries through Instacart with one tap
  • Snap photos to track calories (no manual logging)
  • Zero food waste — every ingredient has a purpose
  • Batch cooking + no-prep foods for real life
  ```
- [ ] **Privacy policy** — Required. Create a simple page (can use a free privacy policy generator). Must disclose: health data collection, calorie tracking, grocery ordering. Host at your domain.
- [ ] **Terms of service** — Required for auto-renewing subscriptions
- [ ] **App Review information**:
  - Demo account credentials for the reviewer
  - Notes explaining: "This app requires HealthKit access and an Instacart account for full functionality. The subscription manages AI-powered meal planning."
- [ ] **Age rating** — 4+ (no objectionable content)
- [ ] **App category** — Health & Fitness or Food & Drink

## Phase 6: Required Apple Review Compliance (Day 4-5)
- [ ] **HealthKit review string** — Already in Info.plist but double-check the wording is clear and specific about what data you read and why
- [ ] **Subscription disclosure** — Apple requires:
  - Terms clearly visible before purchase (PaywallView has this)
  - Price and duration shown (PaywallView has this)
  - Auto-renewal disclosure (add to PaywallView footer if not already there)
  - Link to manage subscriptions (add a "Manage Subscription" button in Settings that opens `itms-apps://apps.apple.com/account/subscriptions`)
- [ ] **"Restore Purchases" button** — Must be visible (PaywallView has this)
- [ ] **No mention of trial being "free" without also mentioning what happens after** — Apple is strict about this

## Phase 7: TestFlight (Day 5-6)
- [ ] **Archive the app** — Xcode → Product → Archive
- [ ] **Upload to App Store Connect** — Xcode → Organizer → Distribute → App Store Connect
- [ ] **Create TestFlight group** — Add yourself + person 2 as testers
- [ ] **Test the full flow on TestFlight**:
  - [ ] Onboarding completes
  - [ ] HealthKit connects and syncs
  - [ ] Pantry scan works (Claude parses correctly)
  - [ ] 3 meal plans generate
  - [ ] Plan selection works
  - [ ] Instacart cart link generates and opens Instacart
  - [ ] Photo calorie estimation works
  - [ ] Dashboard shows correct data
  - [ ] Trial banner shows and counts down
  - [ ] Subscription purchase works (sandbox)
  - [ ] Push notifications arrive for approvals
  - [ ] WebSocket reconnects after backgrounding
  - [ ] Second household member can join and approve

## Phase 8: Submit for Review (Day 6-7)
- [ ] **Submit the build** — App Store Connect → select the TestFlight build → Submit for Review
- [ ] **Answer export compliance** — No (unless you added custom encryption beyond HTTPS)
- [ ] **Answer IDFA** — No (you don't use the ad identifier)
- [ ] **Wait** — Usually 24-48 hours, sometimes up to a week for first submission

## Phase 9: Post-Launch (Week 2+)
- [ ] **Monitor Railway** — Check `/api/status` for uptime, DB size, active subscriptions
- [ ] **Monitor App Store Connect** — Sales, subscription retention, crash reports
- [ ] **Set up Instacart affiliate tracking** — via Impact (Instacart's affiliate platform) to track commission revenue
- [ ] **Weekly check-in** — Is the weekly cycle running on time? Are Claude API costs in line with projections?
- [ ] **Backup strategy** — Set up a cron job to copy SQLite databases from Railway volume to cloud storage (S3/R2) daily

## Known Blockers / Risks

| Risk | Mitigation |
|------|-----------|
| Instacart API key takes > 1 week | Build and test everything else first, use mock data |
| Apple rejects for HealthKit usage | Be specific in review notes about what data is read and why |
| Apple rejects for subscription wording | Follow their guidelines exactly — no "free trial" without "then $X/month" |
| Railway persistent volume data loss | Daily SQLite backups to cloud storage |
| Claude API costs higher than expected | Monitor `/api/status` subscription stats vs Claude usage, add cost tracking |

## Timeline: ~7-10 days from now to App Store submission
- Days 1-2: Accounts, keys, backend deploy
- Days 2-3: Xcode setup, device testing
- Days 3-5: App Store assets, compliance
- Days 5-6: TestFlight testing
- Days 6-7: Submit for review
- Days 7-10: Review period
