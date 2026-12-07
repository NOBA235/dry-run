# Codegeist 2026 — Final Submission Gate Checklist

- **Target Submission Time**: Evening of **Dec 21, 2026 IST** (at least 1 day ahead of the Dec 22, 2026 12:00 PM Pacific deadline).
- **Judging Window**: **Jan 5 – Feb 3, 2027** (app must stay live and total Forge LLM spend capped `<= \$15.00`).

---

## 1. Key Submission Links (Fill In Before Clicking Submit on Devpost)

| Artifact | Link / Value |
|---|---|
| **GitHub Repository** | `https://github.com/NOBA235/dry-run` |
| **Production Forge Installation Link** | `<INSERT_PRODUCTION_FORGE_INSTALL_LINK>` |
| **Atlassian Marketplace Listing / AMKT Review Ticket** | `<INSERT_MARKETPLACE_LISTING_OR_AMKT_TICKET_URL>` |
| **YouTube Demo Video (Public, < 4:45)** | `<INSERT_YOUTUBE_PUBLIC_URL>` |
| **Devpost Submission URL** | `<INSERT_DEVPOST_SUBMISSION_URL>` |

---

## 2. Automated & Repository Verification (Verified Locally)

| Check | Status | Evidence |
|---|---|---|
| Manifest valid against `@forge/manifest@13.9.1` | **PASS** | `pnpm run validate:manifest` (`exit 0`) |
| TypeScript clean build | **PASS** | `pnpm run typecheck` (`tsc --noEmit`, `exit 0`) |
| Full automated test & hardening audit suite | **PASS** | `pnpm test` (`vitest run`, all test files passing) |
| Runs on Atlassian (zero external egress, zero 3P LLM SDKs) | **PASS** | Verified by `src/lib/__tests__/hardening-audit.test.ts` |
| Minimum manifest scopes (`storage:app`, `read:jira-work`) | **PASS** | Verified by `manifest.yml` & automated scope audit |
| No hardcoded secrets or credentials in repo | **PASS** | Verified by automated secret scan across `src/`, `docs/`, `submission/`, `manifest.yml`, `README.md` |
| Default hard LLM budget cap (`\$15.00` through `2027-02-03`) & kill switch | **PASS** | Verified in `src/lib/validation.ts`, `src/lib/llm-gateway.ts`, and 80-call burst cap test |
| Sample-data zero-LLM path (`< 2 min` first run) | **PASS** | Verified in `src/lib/sample-loader.ts`, `src/frontend/components/onboarding-wizard.tsx`, and unit tests |
| Privacy, Security, Cost, MCP, Skill & Marketplace docs complete | **PASS** | `docs/PRIVACY.md`, `docs/SECURITY.md`, `docs/COST_AND_LIMITS.md`, `docs/MARKETPLACE_SUBMISSION.md`, `docs/MCP_SETUP.md`, `docs/SKILL.md` |
| Devpost write-up, `< 4:45` demo script & judge guide complete | **PASS** | `submission/DEVPOST.md`, `submission/DEMO_SCRIPT.md`, `submission/JUDGE_INSTALL_GUIDE.md` |

---

## 3. Live Pre-Submit Final Checks (Required Actions for Noba Before Dec 21 Evening IST)

| Final Check | Status | Exact Action |
|---|---|---|
| **Node.js & Forge CLI login** | **PENDING** | Upgrade local Node.js to `>=24.22.1`, run `npx forge login` and `npx forge register` |
| **Production Forge lint & deploy** | **PENDING** | Run `npx forge lint` and `npx forge deploy -e production` |
| **Production install link tested in Incognito** | **PENDING** | Enable Sharing/Distribution in Atlassian Developer Console, open link in an Incognito browser on a fresh Jira Cloud site, verify Sample Data mode loads in `< 2 min` with `\$0.00` spend |
| **Verify Admin cost cap live** | **PENDING** | Open **Dry Run Admin** on production site, confirm hard budget cap is `\$15.00` through `2027-02-03` and kill switch toggles cleanly |
| **Marketplace listing submitted** | **PENDING** | Complete Partner Portal verification and submit Free app using `docs/MARKETPLACE_SUBMISSION.md`; paste listing / AMKT ticket URL above & in `submission/DEVPOST.md` |
| **Demo video recorded, public & under 5 minutes** | **PENDING** | Record `< 4:45` walkthrough following `submission/DEMO_SCRIPT.md`, upload as **Public** on YouTube, verify playback in Incognito, paste URL above & in `submission/DEVPOST.md` |
| **Devpost submission submitted** | **PENDING** | Paste `submission/DEVPOST.md` + `submission/JUDGE_INSTALL_GUIDE.md` + all verified links on Devpost, select **Apps for Business Teams** + applicable Bonus Prizes, and submit by evening of **Dec 21, 2026 IST** |
