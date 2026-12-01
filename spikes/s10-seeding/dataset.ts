/**
 * S10 — Deterministic realistic dataset generator for Dry Run seeding & sample mode.
 *
 * Strictly obeys P4 (Aggregate only): review comments represent a reviewing queue
 * ("Legal Review Queue"), NEVER individual reviewers or submitter scores.
 */

export interface SeedComment {
  id: string;
  queue: 'Legal Review Queue' | 'Marketing Submitter';
  createdOffsetHours: number;
  body: string;
  /** Ground-truth category key if this comment represents an objection (null for non-objection noise). */
  plantedCategory: string | null;
}

export interface SeedTransition {
  from: string;
  to: string;
  offsetHours: number;
}

export interface SeedIssue {
  sampleKey: string;
  summary: string;
  description: string;
  createdDaysAgo: number;
  outcome: 'returned_then_approved' | 'approved_first_try' | 'in_review';
  transitions: SeedTransition[];
  comments: SeedComment[];
}

export const PLANTED_CATEGORIES = [
  {
    key: 'claim-substantiation',
    label: 'Missing comparative claim substantiation',
    severity: 'high' as const,
    fixHint: 'Attach dated source data or replace superlatives ("fastest", "#1", "guaranteed") with qualified wording.',
  },
  {
    key: 'legal-disclaimer',
    label: 'Missing required legal disclaimer or terms link',
    severity: 'high' as const,
    fixHint: 'Add the standard footer disclaimer and link to the current campaign Terms & Conditions page.',
  },
  {
    key: 'third-party-trademark',
    label: 'Unapproved third-party logo or trademark usage',
    severity: 'medium' as const,
    fixHint: 'Include written partner brand approval or remove third-party logos and trademarked product names.',
  },
  {
    key: 'privacy-consent',
    label: 'Missing privacy notice or opt-out language',
    severity: 'high' as const,
    fixHint: 'Add the privacy policy link and explicit unsubscribe / opt-out copy for lead-capture forms and emails.',
  },
  {
    key: 'promo-eligibility',
    label: 'Unclear promotional offer dates or eligibility',
    severity: 'medium' as const,
    fixHint: 'Specify exact start/end dates with timezone, eligible regions, and exclusion rules.',
  },
] as const;

interface RawScenario {
  summary: string;
  description: string;
  outcome: SeedIssue['outcome'];
  objections: Array<{ category: string; text: string }>;
  secondRoundObjection?: { category: string; text: string };
}

const SCENARIOS: RawScenario[] = [
  {
    summary: 'Q1 Product Launch Landing Page — "Fastest Workflow Tool"',
    description: 'Campaign landing page announcing v4 release with headline "The fastest workflow tool in the industry" and free trial signup form.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'claim-substantiation', text: '[Legal Review Queue] Returned: Headline claims "fastest workflow tool in the industry" with no benchmark study or dated citation attached.' },
      { category: 'privacy-consent', text: '[Legal Review Queue] Returned: Lead-capture form collects work email without linking our Privacy Notice or marketing opt-in language.' },
    ],
  },
  {
    summary: 'Spring 20% Off Annual Plan Email Blast',
    description: 'Promotional email offering 20% off annual seats to existing trial accounts. CTA links directly to checkout.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'promo-eligibility', text: '[Legal Review Queue] Returned: Offer states "20% off" but omits expiration date, timezone, and whether enterprise renewals are excluded.' },
      { category: 'legal-disclaimer', text: '[Legal Review Queue] Returned: Footer is missing standard promotional terms link and company physical mailing address.' },
    ],
  },
  {
    summary: 'Co-Marketing Webinar with CloudCo — Registration Page',
    description: 'Joint webinar page featuring CloudCo logo next to ours and a shared registration form.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'third-party-trademark', text: '[Legal Review Queue] Returned: CloudCo logo is displayed on the hero banner without written co-branding approval attached to this ticket.' },
      { category: 'privacy-consent', text: '[Legal Review Queue] Returned: Registration shares attendee emails with CloudCo; explicit third-party data sharing consent copy is required.' },
    ],
  },
  {
    summary: 'Customer Case Study — FinBank 3x Deployment Speed',
    description: 'Two-page PDF case study quoting FinBank engineering metrics and showing FinBank brand mark.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'claim-substantiation', text: '[Legal Review Queue] Returned: "3x faster deployments" metric needs the signed customer quote confirmation and measurement period.' },
      { category: 'third-party-trademark', text: '[Legal Review Queue] Returned: Need FinBank brand-usage sign-off email on file before publishing their logo.' },
    ],
  },
  {
    summary: 'Paid LinkedIn Ad Set — "Cut Review Cycles by 60%"',
    description: 'Three sponsored LinkedIn ad variations targeting Ops leaders with 60% time-savings claim.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'claim-substantiation', text: '[Legal Review Queue] Returned: "Cut review cycles by 60%" is an unsubstantiated performance claim. Cite the internal study sample size or qualify as "up to" with source.' },
    ],
    secondRoundObjection: {
      category: 'legal-disclaimer',
      text: '[Legal Review Queue] Returned (round 2): Ad copy now cites the study, but the destination landing page still lacks the footnote disclaimer ("Results vary by team size").',
    },
  },
  {
    summary: 'Developer Conference Booth Banner & Swag Giveaway',
    description: 'Booth backdrop graphic plus QR code raffle for wireless headphones.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'promo-eligibility', text: '[Legal Review Queue] Returned: Giveaway QR flyer omits official sweepstakes rules, no-purchase-necessary notice, and eligible jurisdictions.' },
      { category: 'legal-disclaimer', text: '[Legal Review Queue] Returned: Add required terms URL at the bottom of the giveaway card.' },
    ],
  },
  {
    summary: 'Automated Onboarding Drip Email Series (Emails 1–4)',
    description: 'Four lifecycle emails for new signups highlighting templates and upgrade incentives.',
    outcome: 'approved_first_try',
    objections: [],
  },
  {
    summary: 'Competitor Comparison Battlecard — Public Web Version',
    description: 'Public comparison table comparing our uptime and security features against CompetitorX.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'claim-substantiation', text: '[Legal Review Queue] Returned: Feature matrix asserts CompetitorX lacks SOC2 Type II without linking their current public trust center date.' },
      { category: 'third-party-trademark', text: '[Legal Review Queue] Returned: Add trademark attribution notice stating CompetitorX is a trademark of its respective owner.' },
    ],
  },
  {
    summary: 'Q2 Partner Newsletter — EU & UK Distribution',
    description: 'Monthly partner digest sent to EMEA mailing list with new referral incentives.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'privacy-consent', text: '[Legal Review Queue] Returned: EU/UK newsletter template is missing the one-click unsubscribe link and GDPR lawful-basis footer.' },
      { category: 'promo-eligibility', text: '[Legal Review Queue] Returned: Referral bonus section needs exact payout cap and program end date.' },
    ],
  },
  {
    summary: 'Product Changelog Blog Post — May Release',
    description: 'Summary of UI polish, keyboard shortcuts, and bug fixes shipped in May. Standard blog footer included.',
    outcome: 'approved_first_try',
    objections: [],
  },
  {
    summary: 'Homepage Hero Refresh — "#1 Rated by Enterprise Teams"',
    description: 'Updated homepage hero banner featuring G2 badge and "#1 Rated" headline.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'claim-substantiation', text: '[Legal Review Queue] Returned: "#1 Rated by Enterprise Teams" must specify the exact category, report quarter, and publisher.' },
      { category: 'legal-disclaimer', text: '[Legal Review Queue] Returned: Missing footnote attribution required by the badge licensing agreement.' },
    ],
  },
  {
    summary: 'Black Friday Early Access Landing Page',
    description: 'Early-access waitlist offering 30% discount for first 100 annual upgrades.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'promo-eligibility', text: '[Legal Review Queue] Returned: "First 100 upgrades" requires clear start time, UTC timezone, and what happens once the cap is reached.' },
      { category: 'privacy-consent', text: '[Legal Review Queue] Returned: Waitlist email capture needs explicit consent checkbox for promotional emails.' },
    ],
  },
  {
    summary: 'Podcast Sponsorship Read Script — TechOps Weekly',
    description: '45-second host-read ad script with vanity URL and trial code.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'legal-disclaimer', text: '[Legal Review Queue] Returned: Script promises "guaranteed compliance in one click"; soften wording and include "terms apply at example.com/terms".' },
    ],
  },
  {
    summary: 'Internal Sales Enablement Deck — Pricing FAQ',
    description: 'Internal-only slide deck explaining standard list pricing and renewal dates with existing legal footer.',
    outcome: 'approved_first_try',
    objections: [],
  },
  {
    summary: 'Integration Marketplace Listing — Slack & Teams Connector',
    description: 'App directory listing text and screenshots featuring Slack and Microsoft Teams logos.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'third-party-trademark', text: '[Legal Review Queue] Returned: Screenshots alter the Microsoft Teams icon aspect ratio and omit trademark disclaimer.' },
      { category: 'legal-disclaimer', text: '[Legal Review Queue] Returned: Missing links to Privacy Policy and Terms of Service in the listing metadata.' },
    ],
  },
  {
    summary: 'Whitepaper Download Gate — State of Compliance 2026',
    description: 'Gated PDF download page with 6-field HubSpot form and executive summary preview.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'privacy-consent', text: '[Legal Review Queue] Returned: Form pre-checks "Receive partner marketing emails"; GDPR requires unchecked opt-in by default.' },
    ],
  },
  {
    summary: 'Customer Community Forum Guidelines Update',
    description: 'Updated code of conduct and moderation guidelines reviewed against standard template.',
    outcome: 'approved_first_try',
    objections: [],
  },
  {
    summary: 'Search Ad Copy — "Zero-Risk Audit Prep"',
    description: 'Google Ads responsive search headlines including "Zero-Risk Audit Prep" and "100% Audit Pass Rate".',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'claim-substantiation', text: '[Legal Review Queue] Returned: "100% Audit Pass Rate" and "Zero-Risk" are absolute guarantees we cannot substantiate. Rephrase to "Streamline audit prep".' },
    ],
  },
  {
    summary: 'Q3 Referral Program Terms & Landing Page',
    description: 'Customer referral landing page offering $250 gift card per qualified enterprise referral.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'promo-eligibility', text: '[Legal Review Queue] Returned: Define "qualified enterprise referral" and exclude public-sector employees from gift card incentives.' },
      { category: 'legal-disclaimer', text: '[Legal Review Queue] Returned: Link full Referral Program Terms directly beside the submit CTA.' },
    ],
  },
  {
    summary: 'Design System Documentation Microsite Copy',
    description: 'Public docs copy describing UI tokens and accessibility guidelines with standard license footer.',
    outcome: 'approved_first_try',
    objections: [],
  },
  {
    summary: 'Annual Summit Keynote Press Release',
    description: 'Press release announcing 2026 roadmap, customer count milestone, and partner ecosystem quote.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'claim-substantiation', text: '[Legal Review Queue] Returned: Verify "10,000+ enterprise teams" figure against Finance sign-off dated this quarter.' },
      { category: 'legal-disclaimer', text: '[Legal Review Queue] Returned: Roadmap announcement requires our standard forward-looking statements safe-harbor paragraph.' },
    ],
  },
  {
    summary: 'YouTube Pre-Roll Video Script — "Stop Rework Forever"',
    description: '30-second video ad script and end-card storyboard with promotional code.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'claim-substantiation', text: '[Legal Review Queue] Returned: End card states "Saves 12 hours per week per team" without disclosing the survey source.' },
      { category: 'promo-eligibility', text: '[Legal Review Queue] Returned: End-card promo code lacks expiry date and new-customer-only restriction.' },
    ],
  },
  {
    summary: 'Holiday Support Hours Customer Banner',
    description: 'In-app informational banner announcing December support hours and emergency pager channel.',
    outcome: 'approved_first_try',
    objections: [],
  },
  {
    summary: 'Partner Case Study Video — RetailCorp Logo Wall',
    description: '90-second video montage displaying 8 retail customer logos on the closing slide.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'third-party-trademark', text: '[Legal Review Queue] Returned: Two logos on the closing slide (ShopMax, TrendCo) do not have active marketing logo rights in their MSA.' },
    ],
  },
  {
    summary: 'Interactive ROI Calculator Microsite',
    description: 'Web calculator estimating annual dollar savings based on team size and review turnaround time.',
    outcome: 'returned_then_approved',
    objections: [
      { category: 'legal-disclaimer', text: '[Legal Review Queue] Returned: Calculator output needs an inline disclaimer that estimates are illustrative and not a guarantee of savings.' },
      { category: 'privacy-consent', text: '[Legal Review Queue] Returned: "Email me my ROI report" modal omits Privacy Policy link.' },
    ],
  },
  {
    summary: 'Engineering Hiring Blog — Why We Build on Forge',
    description: 'Technical recruiting article authored by platform engineering with standard brand review.',
    outcome: 'approved_first_try',
    objections: [],
  },
  {
    summary: 'Free Tier Feature Matrix Update',
    description: 'Updated pricing page matrix with standard billing footnote, renewal terms, and privacy link.',
    outcome: 'approved_first_try',
    objections: [],
  },
  {
    summary: 'Q4 Security Compliance One-Pager (Draft)',
    description: 'Sales one-pager claiming "Bank-grade zero-breach security" with AWS and ISO badges.',
    outcome: 'in_review',
    objections: [],
  },
  {
    summary: 'New Year Bundle Promotion Email (Draft)',
    description: 'Email announcing 25% bundle savings for teams upgrading before end of January.',
    outcome: 'in_review',
    objections: [],
  },
  {
    summary: 'Partner Ecosystem Infographic (Draft)',
    description: 'Social graphic showcasing 12 integration partner logos and "fastest integration setup".',
    outcome: 'in_review',
    objections: [],
  },
];

export function buildSeedDataset(): SeedIssue[] {
  return SCENARIOS.map((scenario, idx) => {
    const num = idx + 1;
    const sampleKey = `MKT-${100 + num}`;
    // Chronological spacing: oldest issues ~90 days ago, newest ~1 day ago
    const createdDaysAgo = 90 - idx * 3;
    const transitions: SeedTransition[] = [
      { from: 'Draft', to: 'In Legal Review', offsetHours: 4 },
    ];
    const comments: SeedComment[] = [
      {
        id: `c-${num}-1`,
        queue: 'Marketing Submitter',
        createdOffsetHours: 4,
        body: 'Submitted brief for Legal review queue. Assets linked above.',
        plantedCategory: null,
      },
    ];

    if (scenario.outcome === 'returned_then_approved') {
      transitions.push({ from: 'In Legal Review', to: 'Changes Requested', offsetHours: 28 });
      scenario.objections.forEach((obj, oIdx) => {
        comments.push({
          id: `c-${num}-${2 + oIdx}`,
          queue: 'Legal Review Queue',
          createdOffsetHours: 27 + oIdx * 0.25,
          body: obj.text,
          plantedCategory: obj.category,
        });
      });
      comments.push({
        id: `c-${num}-fix1`,
        queue: 'Marketing Submitter',
        createdOffsetHours: 50,
        body: 'Addressed the feedback and updated the brief. Re-submitting for review.',
        plantedCategory: null,
      });
      transitions.push({ from: 'Changes Requested', to: 'In Legal Review', offsetHours: 51 });

      if (scenario.secondRoundObjection) {
        transitions.push({ from: 'In Legal Review', to: 'Changes Requested', offsetHours: 72 });
        comments.push({
          id: `c-${num}-r2`,
          queue: 'Legal Review Queue',
          createdOffsetHours: 71.5,
          body: scenario.secondRoundObjection.text,
          plantedCategory: scenario.secondRoundObjection.category,
        });
        comments.push({
          id: `c-${num}-fix2`,
          queue: 'Marketing Submitter',
          createdOffsetHours: 80,
          body: 'Added the footnote disclaimer on the destination page. Ready for final look.',
          plantedCategory: null,
        });
        transitions.push({ from: 'Changes Requested', to: 'In Legal Review', offsetHours: 81 });
        transitions.push({ from: 'In Legal Review', to: 'Approved', offsetHours: 96 });
        comments.push({
          id: `c-${num}-ok`,
          queue: 'Legal Review Queue',
          createdOffsetHours: 96,
          body: '[Legal Review Queue] Approved after round 2 updates.',
          plantedCategory: null,
        });
      } else {
        transitions.push({ from: 'In Legal Review', to: 'Approved', offsetHours: 70 });
        comments.push({
          id: `c-${num}-ok`,
          queue: 'Legal Review Queue',
          createdOffsetHours: 70,
          body: '[Legal Review Queue] Updates verified. Approved to publish.',
          plantedCategory: null,
        });
      }
    } else if (scenario.outcome === 'approved_first_try') {
      transitions.push({ from: 'In Legal Review', to: 'Approved', offsetHours: 22 });
      comments.push({
        id: `c-${num}-ok`,
        queue: 'Legal Review Queue',
        createdOffsetHours: 22,
        body: '[Legal Review Queue] Looks complete. Approved on first review.',
        plantedCategory: null,
      });
    }

    return {
      sampleKey,
      summary: scenario.summary,
      description: scenario.description,
      createdDaysAgo,
      outcome: scenario.outcome,
      transitions,
      comments,
    };
  });
}
