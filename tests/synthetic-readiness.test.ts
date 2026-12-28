import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewSyntheticDraft } from '../server/syntheticReadiness';
import { SYNTHETIC_TEST_FILENAME as filename, SYNTHETIC_TEST_TITLE as title, SYNTHETIC_TEST_SOLICITATION as solicitationNumber } from '../src/utils/syntheticAiTest';
import { SYNTHETIC_PROPOSAL_PLACEHOLDERS as m } from '../server/syntheticProposal';

const ids=['REQ-01','REQ-02','REQ-03','REQ-04','REQ-05','REQ-SEC4A','REQ-SEC4B','REQ-SEC4C','REQ-SEC4D','REQ-SEC4E'];
const opportunityId='opp-1798453456123';
function fixture(){
  return {analysis:{title,solicitationNumber,opportunityId,governingSubmissionDeadline:'2027-01-29T17:00:00-05:00',
    requirements:ids.map(requirementId=>({requirementId,sourceDocument:filename,sourcePage:requirementId.startsWith('REQ-SEC')?'2':'1',status:'MET'}))},
    // Deliberately claim all requirements met in client state. The fixed profile controls evidence.
    companyProfile:{companyName:'Other company',pastPerformance:['unverified reference']},
    proposal:{id:'prop-1798453456124',opportunityId,title:'Synthetic test draft — not for submission',pricingNarrative:m.price,
      sections:['A','B','C','D','E'].map((sectionNumber,i)=>({sectionNumber,title:'Section '+sectionNumber,
        content:['Draft only','Encryption in transit and at rest; RBAC and MFA. '+m.retention+' '+m.schedule,m.manager+' '+m.references,m.price,ids.slice(0,5).join(' ')][i],
        sourceReferences:['B','C'].includes(sectionNumber)?[filename+' — Page 1',filename+' — Page 2']:[filename+' — Page 2']})),
      riskRegister:[{risk:'Failure to confirm 365-day audit retention capability',mitigation:'Verify storage capacity'},{risk:'Inability to meet 90-day implementation deadline',mitigation:'Develop schedule'}]
    }};
}

test('seller draft review accurately blocks submission, even with client-supplied MET flags',()=>{
  const review=reviewSyntheticDraft(fixture())!;
  assert.equal(review.overallScore,20);
  assert.equal(review.complianceScore,40);
  assert.equal(review.completenessScore,100);
  assert.equal(review.submissionReadinessScore,0);
  assert.equal(review.riskScore,40);
  assert.match(review.executiveSummary!,/NOT READY — NO-GO/);
  assert.match(review.executiveSummary!,/No external AI request/);
  assert.match(review.recommendedRemediations!.join(' '),/staffing, project references, pricing/);
  assert.equal(review.missingPricingInputs.length,2);
  assert.ok(review.disqualificationIssues.some(x=>x.includes('REQ-05')));
  assert.equal(review.categoryScores!.length,8);
});

test('removing placeholders, citations and mapping entries cannot improve readiness',()=>{
  const f=fixture();
  f.proposal.sections[1].content='Confirmed all capabilities';
  f.proposal.sections[1].sourceReferences=[];
  f.proposal.sections[2].content='Project manager assigned.';
  f.proposal.sections[4].content='REQ-01';
  const review=reviewSyntheticDraft(f)!;
  assert.equal(review.overallScore,0);
  assert.equal(review.submissionReadinessScore,0);
  assert.ok(review.disqualificationIssues.some(x=>x.includes('marker')));
  assert.ok(review.disqualificationIssues.some(x=>x.includes('citation')));
  assert.ok(review.disqualificationIssues.some(x=>x.includes('Section E')));
});

test('mismatched, malformed or non-synthetic proposals are rejected',()=>{
  const f=fixture();
  assert.equal(reviewSyntheticDraft({...f,analysis:{...f.analysis,solicitationNumber:'REAL'}}),null);
  assert.equal(reviewSyntheticDraft({...f,proposal:{...f.proposal,opportunityId:'opp-1798453456789'}}),null);
  assert.equal(reviewSyntheticDraft({...f,proposal:{...f.proposal,sections:[f.proposal.sections[0],f.proposal.sections[0]]}}),null);
  assert.equal(reviewSyntheticDraft({...f,proposal:{...f.proposal,riskRegister:[null]}}),null);
  assert.equal(reviewSyntheticDraft({...f,proposal:null}),null);
});
