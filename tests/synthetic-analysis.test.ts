import test from 'node:test';
import assert from 'node:assert/strict';
import { FinishReason } from '@google/genai';
import { analyzeOpportunityPackage } from '../server/geminiService';
import { syntheticTestInput, SYNTHETIC_TEST_FILENAME } from '../src/utils/syntheticAiTest';
import { validateSyntheticResponse, classifyAnalysisFailure, syntheticAnalysisSchema } from '../server/syntheticAnalysis';

const { title, solicitationNumber, documents, companyProfile } = syntheticTestInput();
const sample = {
  title, solicitationNumber, issuingOrganization: 'Example Valley Digital Services Authority (fictional)',
  governingSubmissionDeadline: '2027-01-29T22:00:00Z', executiveAssessment: 'Synthetic evidence check.',
  requirements: ['MET', 'COMPLIANT', 'UNKNOWN', 'PARTIALLY MET', 'NOT MET'].map((status, index) => ({
    requirementId: 'REQ-0' + (index + 1),
    requirement: 'Example requirement ' + (index + 1),
    category: index < 3 ? 'Security' : index === 3 ? 'Delivery' : 'Staffing / Past Performance',
    isMandatory: true, status, companyEvidence: 'Fictional evidence', gapAnalysis: 'Fictional gap',
    sourceDocument: SYNTHETIC_TEST_FILENAME, sourcePage: 'Page 1', proposalSection: 'Technical'
  }))
};

test('compact synthetic model request passes real response mapping with one mocked provider call', async () => {
  process.env.MARKETPLACE_ENABLED = 'true';
  process.env.MARKETPLACE_AI_TEST_MODE = 'true';
  let calls = 0;
  const result = await analyzeOpportunityPackage(title, solicitationNumber, documents, companyProfile, async request => {
    calls++;
    assert.deepEqual(request.config?.responseSchema, syntheticAnalysisSchema);
    assert.match(String(request.contents), /MET, PARTIALLY MET, NOT MET, UNKNOWN, HUMAN REVIEW REQUIRED/);
    assert.match(String(request.contents), /REQ-SEC4A through REQ-SEC4E/);
    return { text: JSON.stringify(sample), candidates: [{ finishReason: FinishReason.STOP }] };
  });
  assert.equal(calls, 1);
  assert.equal(result.requirements.length, 5);
  assert.equal(result.requirements[1].status, 'MET');
  assert.equal(result.bidRecommendation, 'NO-GO');
  assert.equal(result.governingSubmissionDeadline, '2027-01-29T17:00:00-05:00');
  assert.equal(result.estimatedPreparationCost, 'Not estimated');
});

test('malformed or incomplete Gemini replies fail closed without reparsing or fabricating results', () => {
  assert.throws(() => validateSyntheticResponse('{', 'STOP'), { code: 'BP-AI-JSON' });
  assert.throws(() => validateSyntheticResponse('', 'MAX_TOKENS'), { code: 'BP-AI-TRUNCATED' });
  assert.throws(() => validateSyntheticResponse(JSON.stringify({ ...sample, governingSubmissionDeadline: '2027-01-30T22:00Z' })), { code: 'BP-AI-DEADLINE' });
  assert.throws(() => validateSyntheticResponse(JSON.stringify({ ...sample, requirements: sample.requirements.slice(0,4) })), { code: 'BP-AI-REQUIREMENTS' });
  assert.throws(() => validateSyntheticResponse(JSON.stringify({ ...sample, requirements: sample.requirements.map(r => ({ ...r, sourcePage: 'Page 2' })) })), { code: 'BP-AI-REQUIREMENTS' });
});

test('provider and quota errors yield bounded privacy-safe diagnostic codes', async () => {
  assert.equal(classifyAnalysisFailure({ status: 429, message: 'private' }, 'provider').code, 'BP-AI-RATE');
  assert.equal(classifyAnalysisFailure({ status: 400 }, 'provider').code, 'BP-AI-HTTP-400');
  assert.equal(classifyAnalysisFailure(new Error('secret'), 'response').code, 'BP-AI-RESPONSE');
  let calls = 0;
  await assert.rejects(analyzeOpportunityPackage(title, solicitationNumber, documents, companyProfile, async () => {
    calls++;
    throw { status: 429, message: 'private' };
  }), { code: 'BP-AI-RATE' });
  assert.equal(calls, 1);
});
