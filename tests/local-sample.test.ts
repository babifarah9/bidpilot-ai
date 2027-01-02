import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeLocalSample, generateLocalSampleProposal } from '../server/localSample';
import { reviewSyntheticDraft } from '../server/syntheticReadiness';
import { isSyntheticProposalRequest, SYNTHETIC_PROPOSAL_PLACEHOLDERS } from '../server/syntheticProposal';
import { calculateQualification } from '../src/utils/qualification';
import { SYNTHETIC_TEST_PROFILE } from '../src/utils/syntheticAiTest';

test('fixed fictional sample assessment is deterministic and preserves mandatory evidence gaps',()=>{
  const a=analyzeLocalSample(), b=analyzeLocalSample();
  assert.equal(a.analysisMode,'LOCAL_SAMPLE');
  assert.deepEqual(a.requirements,b.requirements);
  assert.equal(a.requirements.length,10);
  assert.equal(a.requirements.filter(r=>r.status==='MET').length,2);
  assert.equal(a.bidRecommendation,'NO-GO');
  assert.deepEqual(a.fitScore,calculateQualification(a.requirements).fitScore);
  assert.equal(a.governingSubmissionDeadline,'2027-01-29T17:00:00-05:00');
  assert.equal(isSyntheticProposalRequest({analysis:a}),true);
});
test('fixed draft is explicitly local, has all five sections and markers, and stays NO-GO',()=>{
  const analysis=analyzeLocalSample(), proposal=generateLocalSampleProposal(analysis.opportunityId);
  assert.equal(proposal.generationMode,'LOCAL_SAMPLE');
  assert.equal(proposal.sections.length,5);
  for(const marker of Object.values(SYNTHETIC_PROPOSAL_PLACEHOLDERS)) assert.ok(proposal.sections.some(s=>s.content.includes(marker)));
  assert.equal(proposal.riskRegister.length,5);
  assert.equal(proposal.projectTimeline.length,4);
  const review=reviewSyntheticDraft({analysis,proposal,companyProfile:SYNTHETIC_TEST_PROFILE});
  assert.ok(review);
  assert.equal(review.overallScore,20);
  assert.equal(review.submissionReadinessScore,0);
  assert.match(review.executiveSummary!,/No external AI request/);
});
