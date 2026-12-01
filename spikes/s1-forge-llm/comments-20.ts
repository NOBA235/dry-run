/**
 * S1 — 20 realistic review comments (queue-attributed, zero per-person attribution)
 * used to benchmark Claude Haiku vs Sonnet on JSON validity, citation accuracy (P1),
 * and token cost.
 */

export interface ReviewCommentInput {
  issueKey: string;
  commentId: string;
  authorRole: 'review_queue' | 'submitter';
  body: string;
  /** Expected whether this comment contains at least one actionable objection */
  hasObjection: boolean;
}

export const TWENTY_REVIEW_COMMENTS: ReviewCommentInput[] = [
  {
    issueKey: 'MKT-101',
    commentId: '10001',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: Headline claims "fastest platform in the category" with no dated benchmark report attached.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-101',
    commentId: '10002',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: Signup form collects business email without linking to our Privacy Notice or opt-out terms.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-102',
    commentId: '10003',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: "25% off annual plan" promo omits exact end date, timezone, and enterprise renewal exclusions.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-102',
    commentId: '10004',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: Email footer is missing physical mailing address and promotional Terms & Conditions link.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-103',
    commentId: '10005',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: Partner CloudCo logo appears on hero image without written co-branding permission attached.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-103',
    commentId: '10006',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: Joint webinar form shares registrant data with CloudCo; add explicit third-party sharing consent.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-104',
    commentId: '10007',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: Case study quotes "3x faster releases" — please attach signed customer approval and measurement dates.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-104',
    commentId: '10008',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Taking a look now, will finish review by end of day.',
    hasObjection: false,
  },
  {
    issueKey: 'MKT-105',
    commentId: '10009',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: "100% zero-risk compliance" is an absolute guarantee we cannot substantiate. Soften to "helps teams prepare".',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-106',
    commentId: '10010',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: Conference raffle flyer needs official sweepstakes rules URL and "No purchase necessary" disclosure.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-107',
    commentId: '10011',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: Competitor comparison grid cites CompetitorX missing SOC2 without linking their current public trust page.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-107',
    commentId: '10012',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: Include trademark attribution footnote noting CompetitorX is a trademark of its owner.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-108',
    commentId: '10013',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: EU newsletter template pre-checks the marketing consent box; GDPR requires unchecked opt-in.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-109',
    commentId: '10014',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: Press release discusses unshipped Q4 features without our standard forward-looking safe-harbor paragraph.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-110',
    commentId: '10015',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: ROI calculator output must display an inline disclaimer that savings estimates are illustrative only.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-111',
    commentId: '10016',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: Closing slide includes two customer logos (ShopMax, TrendCo) without active logo rights in their MSA.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-112',
    commentId: '10017',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: Referral gift card program must exclude public-sector employees and define "qualified referral".',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-113',
    commentId: '10018',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Thanks for attaching the revised PDF! Reviewing changes now.',
    hasObjection: false,
  },
  {
    issueKey: 'MKT-114',
    commentId: '10019',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Returned: "#1 Rated by Enterprise Teams" badge requires report quarter, category name, and publisher footnote.',
    hasObjection: true,
  },
  {
    issueKey: 'MKT-115',
    commentId: '10020',
    authorRole: 'review_queue',
    body: '[Legal Review Queue] Looks complete — approved to publish.',
    hasObjection: false,
  },
];
