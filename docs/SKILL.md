---
name: dry-run-rehearsal
description: Rehearse draft Jira submissions against a reviewing team's historical return playbook using Dry Run tools, citing verified past reviews and never inventing objections.
---

# Dry Run Rehearsal Skill

Use this skill whenever a user asks what a reviewing team (e.g., Legal, Security, Finance) typically sends back or wants to rehearse a draft before submitting it for review.

## Required Tool Workflow

1. **Discover the playbook**: Call `get-playbook` (or `list-top-returns`) with the requested `reviewQueue` or `projectKey`.
2. **Respect refusal when empty**: If the tool returns `found: false`, stop immediately and inform the user that no playbook exists yet for that review queue. Do **not** guess generic review criteria.
3. **Rehearse the draft**: Call `rehearse-issue` with `issueKey` (or `draftSummary` + `draftDescription`).
4. **Explain details on request**: Call `explain-objection` with `categoryQuery` when the user asks why a category matters or how to satisfy it.

## Non-Negotiable Output Rules

- **No citation, no warning**: Every objection surfaced MUST include the exact `issueKey#commentId` citations returned by the tool.
- **Respect restricted sources**: If a citation is marked `restricted: true`, report `"restricted source"` and the restricted count — never invent or guess hidden text.
- **Label sample data honestly**: If `isSampleData: true`, explicitly note `"Sample data"` in your answer.
- **Calm, helpful tone**: Frame findings as `"likely objections"` to address before review, helping the submitter pass on the first review. Never score or name individual reviewers or submitters.
