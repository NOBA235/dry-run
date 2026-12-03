import { describe, expect, it } from 'vitest';
import { validateCreateScopeInput, validateUpdateSettingsInput } from '../validation';

describe('validateCreateScopeInput', () => {
  it('accepts a valid review scope and normalizes project key & issue types', () => {
    const res = validateCreateScopeInput({
      name: '  Marketing -> Legal Review  ',
      projectKey: 'mkt',
      issueTypes: ['Task', ' Story ', 'Task'],
      reviewQueueName: 'Legal Review Queue',
      submittedStatus: 'In Legal Review',
      returnedStatus: 'Changes Requested',
      approvedStatus: 'Approved',
    });

    expect(res.ok).toBe(true);
    expect(res.value).toEqual({
      name: 'Marketing -> Legal Review',
      projectKey: 'MKT',
      issueTypes: ['Task', 'Story'],
      reviewQueueName: 'Legal Review Queue',
      submittedStatus: 'In Legal Review',
      returnedStatus: 'Changes Requested',
      approvedStatus: 'Approved',
      isSample: false,
    });
  });

  it('rejects duplicate workflow statuses, invalid project keys, and empty issue types', () => {
    const res = validateCreateScopeInput({
      name: 'X',
      projectKey: '123-bad',
      issueTypes: [],
      reviewQueueName: '',
      submittedStatus: 'Review',
      returnedStatus: 'review',
      approvedStatus: 'Approved',
    });

    expect(res.ok).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(4);
  });
});

describe('validateUpdateSettingsInput', () => {
  it('accepts valid budget, date, model, and threshold updates', () => {
    const res = validateUpdateSettingsInput({
      budgetCapUsd: 15,
      budgetPeriodEnd: '2027-02-03',
      killSwitch: false,
      defaultModel: 'claude-haiku-5-5',
      supportThreshold: 3,
      topK: 5,
    });

    expect(res.ok).toBe(true);
    expect(res.value?.budgetCapUsd).toBe(15);
  });

  it('rejects out-of-range budget cap, bad date, and non-Claude model IDs', () => {
    const res = validateUpdateSettingsInput({
      budgetCapUsd: -5,
      budgetPeriodEnd: 'not-a-date',
      defaultModel: 'gpt-4o',
      supportThreshold: 0,
      topK: 99,
    });

    expect(res.ok).toBe(false);
    expect(res.errors).toHaveLength(5);
  });
});
