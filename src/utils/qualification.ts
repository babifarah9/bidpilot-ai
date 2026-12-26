import type { ComplianceRequirement, FitScoreBreakdown, OpportunityAnalysis, RequirementStatus } from '../types';

export const REQUIREMENT_STATUSES: RequirementStatus[] = ['MET', 'PARTIALLY MET', 'NOT MET', 'UNKNOWN', 'HUMAN REVIEW REQUIRED'];
export const REQUIREMENT_CATEGORIES: ComplianceRequirement['category'][] = ['Eligibility', 'Technical', 'Management', 'Staffing', 'Past Performance', 'Security', 'Financial', 'Formatting & Submission', 'Delivery', 'Staffing / Past Performance', 'Other'];

const key = (value: unknown) => typeof value === 'string' ? value.trim().toUpperCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ') : '';

export function normalizeStatus(value: unknown): RequirementStatus {
  switch (key(value)) {
    case 'MET': case 'FULLY MET': case 'COMPLIANT': case 'FULLY COMPLIANT': return 'MET';
    case 'PARTIALLY MET': case 'PARTIAL': case 'PARTIALLY COMPLIANT': case 'PARTIAL COMPLIANCE': return 'PARTIALLY MET';
    case 'NOT MET': case 'UNMET': case 'NON COMPLIANT': case 'NOT COMPLIANT': return 'NOT MET';
    case 'UNKNOWN': return 'UNKNOWN';
    default: return 'HUMAN REVIEW REQUIRED';
  }
}
export function normalizeCategory(value: unknown): ComplianceRequirement['category'] {
  const match = REQUIREMENT_CATEGORIES.find(c => key(c) === key(value));
  if (match) return match;
  switch (key(value)) {
    case 'PROPOSAL FORMATTING': case 'FORMATTING': case 'SUBMISSION': return 'Formatting & Submission';
    case 'SCHEDULE': case 'DELIVERY FEASIBILITY': return 'Delivery';
    case 'PRICING': case 'COMMERCIAL': return 'Financial';
    default: return 'Other';
  }
}

type Requirement = Pick<ComplianceRequirement, 'status' | 'category' | 'isMandatory' | 'requirementId'>;
export function calculateQualification(requirements: Requirement[]) {
  const scoreStatus = (status: RequirementStatus) => ({ MET: 100, 'PARTIALLY MET': 50, 'NOT MET': 0, UNKNOWN: 25, 'HUMAN REVIEW REQUIRED': 25 })[status];
  const factor = (categories: ComplianceRequirement['category'][]) => {
    const matching = requirements.filter(r => categories.includes(r.category));
    return matching.length ? Math.round(matching.reduce((sum, r) => sum + scoreStatus(r.status), 0) / matching.length) : 50;
  };
  const eligibilityScore = factor(['Eligibility', 'Security']);
  const technicalCapabilityScore = factor(['Technical', 'Management']);
  const pastPerformanceScore = factor(['Past Performance', 'Staffing / Past Performance']);
  const commercialAttractivenessScore = factor(['Financial', 'Formatting & Submission']);
  const deliveryFeasibilityScore = factor(['Management', 'Staffing', 'Delivery', 'Staffing / Past Performance']);
  const overallFitScore = Math.round(eligibilityScore * .3 + technicalCapabilityScore * .25 + pastPerformanceScore * .15 + commercialAttractivenessScore * .15 + deliveryFeasibilityScore * .15);
  const fitScore: FitScoreBreakdown = { eligibilityScore, technicalCapabilityScore, pastPerformanceScore, commercialAttractivenessScore, deliveryFeasibilityScore, overallFitScore };
  const failed = requirements.filter(r => r.isMandatory && r.status === 'NOT MET');
  const unresolved = requirements.filter(r => r.isMandatory && r.status !== 'MET' && r.status !== 'NOT MET');
  const bidRecommendation: OpportunityAnalysis['bidRecommendation'] = failed.length || overallFitScore < 65 ? 'NO-GO' : unresolved.length || overallFitScore < 80 ? 'CONDITIONAL GO' : 'GO';
  const strategy = bidRecommendation === 'NO-GO'
    ? 'Do not submit a bid at this stage. Resolve mandatory gaps and reassess the opportunity.'
    : bidRecommendation === 'CONDITIONAL GO'
      ? 'Resolve outstanding conditions and verify the evidence before committing to a bid.'
      : 'Proceed with drafting, subject to final verification of evidence and submission requirements.';
  const rationale = [
    failed.length ? 'Unmet mandatory requirements: ' + failed.map(r => r.requirementId).join(', ') + '.' : '',
    unresolved.length ? 'Unresolved mandatory requirements: ' + unresolved.map(r => r.requirementId).join(', ') + '.' : '',
    'Weighted fit score: ' + overallFitScore + '/100.'
  ].filter(Boolean).join(' ');
  return { fitScore, bidRecommendation, strategy: rationale + ' ' + strategy };
}

export function formatDeadline(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) return value || 'Not specified';
  const wallTime = new Date(match[1] + 'T' + match[2] + ':00Z');
  const date = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(wallTime);
  return date + (match[3] === 'Z' ? ' UTC' : ' UTC' + match[3]);
}
