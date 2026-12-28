import test from 'node:test';
import assert from 'node:assert/strict';
import { FinishReason } from '@google/genai';
import { generateSyntheticProposal, parseSyntheticProposal, isSyntheticProposalRequest, SYNTHETIC_PROPOSAL_PLACEHOLDERS as m } from '../server/syntheticProposal';
import { SYNTHETIC_TEST_FILENAME as filename, SYNTHETIC_TEST_TITLE as title, SYNTHETIC_TEST_SOLICITATION as solicitationNumber } from '../src/utils/syntheticAiTest';

const ids=['REQ-01','REQ-02','REQ-03','REQ-04','REQ-05','REQ-SEC4A','REQ-SEC4B','REQ-SEC4C','REQ-SEC4D','REQ-SEC4E'];
const request={companyProfile:{private:'must not be sent'},analysis:{
  title,solicitationNumber,opportunityId:'opp-1798453456123',
  governingSubmissionDeadline:'2027-01-29T17:00:00-05:00',
  requirements:ids.map(requirementId=>({requirementId,sourceDocument:filename,sourcePage:requirementId.startsWith('REQ-SEC')?'2':'1'}))
}};
const makeResponse=()=>({
  sections:['A','B','C','D','E'].map((sectionNumber,i)=>({
    sectionNumber,title:'Section '+sectionNumber,
    content:['NO-GO, fictional draft only.',m.retention+' '+m.schedule,m.manager+' '+m.references,m.price,ids.slice(0,5).join(' ')][i],
    sourceReferences:['B','C'].includes(sectionNumber)?[filename+' — Page 1',filename+' — Page 2']:[filename+' — Page 2']
  })),
  riskRegister:[{risk:'Staffing gap',probability:'HIGH',impact:'HIGH',severity:'CRITICAL',mitigation:'Confirm staffing',contingency:'Do not submit',owner:'Proposal lead'}],
  projectTimeline:['Day 15','Day 60','Day 90','Months 4-12'].map(phase=>({phase,duration:phase,activities:['Plan'],deliverables:['Draft'],milestones:[phase]})),
  pricingNarrative:m.price
});

test('identifies the exact fictional analysis and excludes other requests or additional instructions',()=>{
  assert.ok(isSyntheticProposalRequest(request));
  assert.ok(isSyntheticProposalRequest({...request,analysis:{...request.analysis,requirements:request.analysis.requirements.map(r=>({...r,sourcePage:'Page '+r.sourcePage}))}}));
  assert.equal(isSyntheticProposalRequest({...request,additionalNotes:'custom data'}),false);
  assert.equal(isSyntheticProposalRequest({...request,analysis:{...request.analysis,solicitationNumber:'REAL'}}),false);
  assert.equal(isSyntheticProposalRequest({...request,analysis:{...request.analysis,requirements:request.analysis.requirements.slice(1)}}),false);
  assert.equal(isSyntheticProposalRequest({...request,analysis:{...request.analysis,requirements:request.analysis.requirements.map(r=>({...r,sourcePage:'2'}))}}),false);
  assert.equal(isSyntheticProposalRequest({...request,analysis:{...request.analysis,requirements:request.analysis.requirements.map(r=>({...r,sourceDocument:'different.pdf'}))}}),false);
});

test('one provider call uses only synthetic sources and returns five traceable draft sections',async()=>{
  let calls=0;
  const result=await generateSyntheticProposal(request.analysis.opportunityId,async input=>{
    calls++;
    assert.match(String(input.contents),/FICTIONAL PROCUREMENT/);
    assert.match(String(input.contents),/Fictional Cloud Test Company/);
    assert.match(String(input.contents),/NO-GO/);
    assert.doesNotMatch(String(input.contents),/must not be sent|opp-1798453456123/);
    return {text:JSON.stringify(makeResponse()),candidates:[{finishReason:FinishReason.STOP}]};
  });
  assert.equal(calls,1);
  assert.equal(result.opportunityId,request.analysis.opportunityId);
  assert.deepEqual(result.sections.map(s=>s.status),['DRAFT','NEEDS INPUT','NEEDS INPUT','NEEDS INPUT','DRAFT']);
  assert.deepEqual(result.sections.map(s=>s.sectionNumber),['A','B','C','D','E']);
  assert.match(result.title,/not for submission/);
  assert.equal(result.riskRegister.length,1);
  assert.equal(result.projectTimeline.length,4);
  assert.equal(result.pricingNarrative,m.price);
});

test('fails closed on invalid JSON, partial outputs, missing markers, citations or mappings',()=>{
  assert.throws(()=>parseSyntheticProposal('{','STOP'),{code:'BP-PROPOSAL-JSON'});
  assert.throws(()=>parseSyntheticProposal('','MAX_TOKENS'),{code:'BP-PROPOSAL-TRUNCATED'});
  const bad=makeResponse(); bad.sections[1].content='Unsupported claims';
  assert.throws(()=>parseSyntheticProposal(JSON.stringify(bad)),{code:'BP-PROPOSAL-VALIDATION'});
  const refs=makeResponse(); refs.sections[2].sourceReferences=[filename+' — Page 2'];
  assert.throws(()=>parseSyntheticProposal(JSON.stringify(refs)),{code:'BP-PROPOSAL-VALIDATION'});
  const map=makeResponse(); map.sections[4].content='REQ-01';
  assert.throws(()=>parseSyntheticProposal(JSON.stringify(map)),{code:'BP-PROPOSAL-VALIDATION'});
  const partial=makeResponse(); partial.sections.pop();
  assert.throws(()=>parseSyntheticProposal(JSON.stringify(partial)),{code:'BP-PROPOSAL-VALIDATION'});
});

test('one failed provider call produces a privacy-safe diagnostic without retry',async()=>{
  let calls=0;
  await assert.rejects(generateSyntheticProposal(request.analysis.opportunityId,async()=>{
    calls++;throw {status:503,message:'private data'};
  }),{code:'BP-AI-HTTP-503'});
  assert.equal(calls,1);
});
