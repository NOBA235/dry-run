# Backlog

Deferred enhancements and future roadmap items outside the active milestone.

## Upcoming & Deferred Items
- [ ] **Optional Workflow Validator Soft-Check** (S2): Offer a company-managed `jira:workflowValidator` module that checks whether a Dry Run rehearsal has been run for the current issue version hash (off by default; never hard-blocks without admin opt-in).
- [ ] **Confluence Page Linked-Doc Extraction**: Extend rehearsal input beyond Jira fields to fetch linked Confluence page bodies via `asUser()` when remote issue links point to Confluence on the same site (scheduled for the Rehearsal Engine milestone).
- [ ] **Rovo Reusable Skill (`rovo:skill`)**: Evaluate packaging Dry Run's rehearsal instructions as a reusable `rovo:skill` alongside `rovo:agent` and `rovo:mcp` during the Agent Surface milestone (verify GA/preview stability first).
- [ ] **Early Marketplace Partner Verification**: Start Atlassian Marketplace Partner identity/business verification during Foundation/Ingestion rather than waiting for release hardening, since Marketplace review takes 5–10 business days and blocks on pending partner verification (flagged in S9).
- [ ] **Multi-Scope Playbook Comparison**: Compare objection distributions across multiple review queues (e.g., Legal vs Security) in one view.
