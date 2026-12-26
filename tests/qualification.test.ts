import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { normalizeStatus, normalizeCategory, calculateQualification, formatDeadline } from '../src/utils/qualification';
import { DashboardView } from '../src/components/views/DashboardView';
import { DEMO_OPPORTUNITY } from '../src/data/demoData';
import type { ComplianceRequirement } from '../src/types';

test('canonicalize known statuses; unknown wording cannot become MET', () => {
  assert.equal(normalizeStatus('COMPLIANT'), 'MET');
  assert.equal(normalizeStatus('fully met'), 'MET');
  assert.equal(normalizeStatus('partially_compliant'), 'PARTIALLY MET');
  assert.equal(normalizeStatus('non-compliant'), 'NOT MET');
  assert.equal(normalizeStatus('NOT MET'), 'NOT MET');
  assert.equal(normalizeStatus('MET but missing references'), 'HUMAN REVIEW REQUIRED');
  assert.equal(normalizeStatus(undefined), 'HUMAN REVIEW REQUIRED');
  assert.equal(normalizeCategory('Proposal Formatting'), 'Formatting & Submission');
  assert.equal(normalizeCategory('Delivery'), 'Delivery');
  assert.equal(normalizeCategory('Staffing / Past Performance'), 'Staffing / Past Performance');
  assert.equal(normalizeCategory('unrecognized'), 'Other');
});

const row = (requirementId: string, category: ComplianceRequirement['category'], status: ComplianceRequirement['status'], isMandatory = true) => ({ requirementId, category, status, isMandatory });

test('missing mandatory references block GO and category mappings affect scores', () => {
  const result = calculateQualification([
    row('REQ-01', 'Security', 'MET'),
    row('REQ-02', 'Security', 'MET'),
    row('REQ-03', 'Security', 'HUMAN REVIEW REQUIRED'),
    row('REQ-04', 'Delivery', 'PARTIALLY MET'),
    row('REQ-05', 'Staffing / Past Performance', 'NOT MET'),
    row('SEC4D', 'Financial', 'NOT MET')
  ]);
  assert.equal(result.fitScore.eligibilityScore, 75);
  assert.equal(result.fitScore.pastPerformanceScore, 0);
  assert.equal(result.fitScore.deliveryFeasibilityScore, 25);
  assert.equal(result.bidRecommendation, 'NO-GO');
  assert.match(result.strategy, /REQ-05/);
  assert.match(result.strategy, /Do not submit/);
});

test('even high overall scores cannot authorize GO with partially met mandatory requirements', () => {
  const result = calculateQualification([
    row('REQ-01', 'Security', 'PARTIALLY MET'),
    row('REQ-02', 'Security', 'MET'),
    row('REQ-03', 'Technical', 'MET'),
    row('REQ-04', 'Past Performance', 'MET'),
    row('REQ-05', 'Financial', 'MET'),
    row('REQ-06', 'Delivery', 'MET')
  ]);
  assert.ok(result.fitScore.overallFitScore >= 80);
  assert.equal(result.bidRecommendation, 'CONDITIONAL GO');
  assert.match(result.strategy, /REQ-01/);
});

test('deadline displays solicitation timezone instead of browser timezone', () => {
  process.env.TZ = 'Asia/Beirut';
  assert.match(formatDeadline('2027-01-29T17:00:00-05:00'), /Jan 29, 2027.*5:00 PM UTC-05:00/);
  assert.equal(formatDeadline('Not specified'), 'Not specified');
});

test('dashboard counts unknowns as unresolved and does not fabricate readiness', () => {
  const analysis = { ...DEMO_OPPORTUNITY.analysis!, requirements: DEMO_OPPORTUNITY.analysis!.requirements.slice(0,2).map(r => ({ ...r, status: 'HUMAN REVIEW REQUIRED' as const })), governingSubmissionDeadline: '2027-01-29T17:00:00-05:00' };
  const opportunity = { ...DEMO_OPPORTUNITY, isDemo: false, analysis, proposal: undefined, proposalDraft: undefined, readinessReview: undefined };
  const html = renderToStaticMarkup(React.createElement(DashboardView, { opportunity, onGenerateProposalClick() {}, onNavigateToTab() {} }));
  assert.match(html, /Jan 29, 2027.*5:00 PM UTC-05:00/);
  assert.match(html, /Not evaluated/);
  assert.match(html, /Generate a draft first/);
  assert.match(html, /2 Unmet, partial or awaiting review/);
  assert.doesNotMatch(html, /90 \/ 100|Draft Ready for Review/);
});
