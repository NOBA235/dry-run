# S9 — Atlassian Marketplace Listing Checklist & Review Timeline

**Spike Goal**: Verify what "submitted for listing" requires for a Forge app (for the Codegeist 2026 Marketplace bonus prize) and how long Atlassian review takes.
**Verification Source**: `developer.atlassian.com` (verified 2026-12-01).

---

## 1. Review Timeline & Codegeist Schedule Risk

- **Typical review kickoff**: **5 to 10 business days** from submission for Atlassian's Marketplace team to begin review.
- **Hidden blocker**: **Marketplace Partner verification** (business + identity verification) must be completed *before* app functionality review proceeds.
- **Codegeist 2026 Bonus Prize Requirement**: *"published or submitted for listing, with a listing or review-ticket link."*
  - Because "submitted for listing" with a **review-ticket link** (e.g., AMKT ticket) qualifies even while review is in progress, we do NOT need full approval before Dec 21 — **but we MUST complete Partner verification early** so we can submit cleanly during release hardening (Dec 15–18) and obtain a valid review-ticket link before Dec 21!

---

## 2. Pre-Submission Checklist

### A. Partner Account & Verification (Start Early)
- [ ] Create/verify Atlassian Marketplace Partner profile at `marketplace.atlassian.com`.
- [ ] Complete identity / business verification well ahead of release hardening.
- [ ] Configure a **generic, shared support email address** (not a personal email) on the partner profile.
- [ ] Publish support page with support hours, contact channel, and response SLA.

### B. Production Deployment & Distribution
- [ ] Run `forge deploy -e production` with minimum required manifest scopes (no unused permissions).
- [ ] In Atlassian Developer Console → **Distribution**: enable **Sharing / Marketplace** distribution for the production environment.
- [ ] Confirm **Runs on Atlassian** compliance (zero external egress, zero remote backends, Forge SQL + Forge LLMs only).
- [ ] Confirm app is listed as **Free** for Codegeist (avoids paid-app billing traps on test installs and licensing API overhead).

### C. Marketplace Listing Content & Visual Assets
- [ ] App name: **Dry Run**
- [ ] Concise tagline: *"Rehearse any review before you submit it."*
- [ ] Category: Jira / Business Teams / Workflow & Review Readiness.
- [ ] Detailed description covering problem, how it works, privacy/aggregate-only guarantee, and sample-data onboarding.
- [ ] Branding assets meeting Marketplace dimensions:
  - [ ] App icon / logo (high-res PNG/SVG)
  - [ ] 3–5 clean, high-resolution screenshots showing real labeled UI (no placeholder/dummy buttons — reviewers reject unlabeled or non-functional controls)
  - [ ] Demo video link (under 5 min YouTube link)

### D. Legal, Privacy & Security Tab (Mandatory for Forge Apps)
- [ ] Public **Privacy Policy** URL (backed by `docs/PRIVACY.md`).
- [ ] Public **End User License Agreement (EULA) / Terms of Service** URL.
- [ ] Complete the Partner Portal **Privacy & Security** tab:
  - [ ] Explicit justification for **every single permission scope** in `manifest.yml`.
  - [ ] Data storage disclosure: Forge SQL only; stores issue keys, comment IDs, short paraphrases, aggregate category stats — no raw comment text stored or logged.
  - [ ] AI disclosure: Uses Atlassian-hosted Forge LLMs (`@forge/llm`), billed to developer, hard budget cap + kill switch.
  - [ ] Permission model disclosure: Display-time reads execute `asUser()`; restricted sources never leak text.

### E. Clean-Instance Validation (Before Clicking Submit)
- [ ] Install the production distribution link onto a **fresh, unconfigured Atlassian Cloud test site** (not the primary dev site).
- [ ] Follow only `README.md` judge/admin setup instructions:
  - [ ] Complete 3-step onboarding wizard.
  - [ ] Load zero-LLM sample data and verify Playbooks, Backtest, and Issue Panel rehearsal in < 2 minutes.
  - [ ] Verify every empty/loading/error/capped state renders cleanly.
- [ ] Run `forge lint` with 0 errors and confirm automated tests pass.

### F. Submission & Evidence Capture
- [ ] Submit app for Marketplace approval in Partner Portal.
- [ ] Record the **Marketplace review-ticket URL** (or published listing URL) in `submission/` for the Codegeist Devpost entry.
- [ ] Monitor Partner Portal email notifications daily through Dec 21 & judging (Jan 5–Feb 3, 2027) to answer reviewer questions promptly.
