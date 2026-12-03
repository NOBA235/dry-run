/**
 * Pure validation helpers for Admin settings and Review Scopes.
 */

import type { CreateScopeInput, UpdateSettingsInput } from './types';

export interface ValidationOutcome<T> {
  ok: boolean;
  value?: T;
  errors: string[];
}

const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]{1,19}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MODEL_ID_RE = /^claude-[a-z0-9.-]{2,48}$/;

export const DEFAULT_BUDGET_CAP_USD = 15.0;
export const DEFAULT_BUDGET_PERIOD_END = '2027-02-03';
export const DEFAULT_MODEL_ID = 'claude-haiku-5-5';
export const DEFAULT_CLUSTERING_MODEL_ID = 'claude-haiku-5-5';
export const DEFAULT_SUPPORT_THRESHOLD = 3;
export const DEFAULT_TOP_K = 5;

export function validateCreateScopeInput(raw: Partial<CreateScopeInput>): ValidationOutcome<CreateScopeInput> {
  const errors: string[] = [];

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const projectKey = typeof raw.projectKey === 'string' ? raw.projectKey.trim().toUpperCase() : '';
  const reviewQueueName = typeof raw.reviewQueueName === 'string' ? raw.reviewQueueName.trim() : '';
  const submittedStatus = typeof raw.submittedStatus === 'string' ? raw.submittedStatus.trim() : '';
  const returnedStatus = typeof raw.returnedStatus === 'string' ? raw.returnedStatus.trim() : '';
  const approvedStatus = typeof raw.approvedStatus === 'string' ? raw.approvedStatus.trim() : '';

  const issueTypes = Array.isArray(raw.issueTypes)
    ? [...new Set(raw.issueTypes.map((t) => String(t).trim()).filter(Boolean))]
    : [];

  if (name.length < 2 || name.length > 80) {
    errors.push('Scope name must be between 2 and 80 characters.');
  }
  if (!PROJECT_KEY_RE.test(projectKey)) {
    errors.push('Jira project key must be 2–20 uppercase letters, digits, or underscores starting with a letter.');
  }
  if (issueTypes.length === 0) {
    errors.push('At least one Jira issue type is required (e.g. Task, Story, Campaign Brief).');
  }
  if (reviewQueueName.length < 2 || reviewQueueName.length > 80) {
    errors.push('Review queue name must be between 2 and 80 characters (must name a team/queue, not an individual).');
  }
  if (!submittedStatus) errors.push('Submitted status is required.');
  if (!returnedStatus) errors.push('Returned status is required.');
  if (!approvedStatus) errors.push('Approved status is required.');

  const lowerStatuses = [submittedStatus, returnedStatus, approvedStatus].map((s) => s.toLowerCase());
  if (
    submittedStatus &&
    returnedStatus &&
    approvedStatus &&
    new Set(lowerStatuses).size < 3
  ) {
    errors.push('Submitted, returned, and approved statuses must be three distinct status names.');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: [],
    value: {
      name,
      projectKey,
      issueTypes,
      reviewQueueName,
      submittedStatus,
      returnedStatus,
      approvedStatus,
      isSample: Boolean(raw.isSample),
    },
  };
}

export function validateUpdateSettingsInput(
  raw: Partial<UpdateSettingsInput>
): ValidationOutcome<UpdateSettingsInput> {
  const errors: string[] = [];
  const cleaned: UpdateSettingsInput = {};

  if (raw.budgetCapUsd !== undefined) {
    const cap = Number(raw.budgetCapUsd);
    if (!Number.isFinite(cap) || cap < 0 || cap > 500) {
      errors.push('Budget cap must be a number between $0 and $500.');
    } else {
      cleaned.budgetCapUsd = Number(cap.toFixed(2));
    }
  }

  if (raw.budgetPeriodEnd !== undefined) {
    const dateStr = String(raw.budgetPeriodEnd).trim();
    if (!ISO_DATE_RE.test(dateStr) || Number.isNaN(Date.parse(dateStr))) {
      errors.push('Budget period end must be a valid YYYY-MM-DD date.');
    } else {
      cleaned.budgetPeriodEnd = dateStr;
    }
  }

  if (raw.killSwitch !== undefined) {
    if (typeof raw.killSwitch !== 'boolean') {
      errors.push('Kill switch must be a boolean.');
    } else {
      cleaned.killSwitch = raw.killSwitch;
    }
  }

  if (raw.defaultModel !== undefined) {
    const model = String(raw.defaultModel).trim();
    if (!MODEL_ID_RE.test(model)) {
      errors.push('Default model must be a valid Forge Claude model ID (e.g. claude-haiku-5-5).');
    } else {
      cleaned.defaultModel = model;
    }
  }

  if (raw.clusteringModel !== undefined) {
    const model = String(raw.clusteringModel).trim();
    if (!MODEL_ID_RE.test(model)) {
      errors.push('Clustering model must be a valid Forge Claude model ID.');
    } else {
      cleaned.clusteringModel = model;
    }
  }

  if (raw.supportThreshold !== undefined) {
    const thr = Number(raw.supportThreshold);
    if (!Number.isInteger(thr) || thr < 1 || thr > 50) {
      errors.push('Support threshold must be an integer between 1 and 50.');
    } else {
      cleaned.supportThreshold = thr;
    }
  }

  if (raw.topK !== undefined) {
    const k = Number(raw.topK);
    if (!Number.isInteger(k) || k < 1 || k > 20) {
      errors.push('Top-K categories must be an integer between 1 and 20.');
    } else {
      cleaned.topK = k;
    }
  }

  if (raw.sampleModeEnabled !== undefined) {
    if (typeof raw.sampleModeEnabled !== 'boolean') {
      errors.push('Sample mode flag must be a boolean.');
    } else {
      cleaned.sampleModeEnabled = raw.sampleModeEnabled;
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, errors: [], value: cleaned };
}
