import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { parseDocumentBuffer } from '../server/documentParser';
import { briefBlocks, makeCsv, makeDocx, makePdf, makeXlsx, matrixRows, proposalBlocks, safeCsvCell } from '../src/utils/exportPackage';
import { SYNTHETIC_TEST_FILENAME as filename, SYNTHETIC_TEST_TITLE as title, SYNTHETIC_TEST_SOLICITATION as solicitationNumber } from '../src/utils/syntheticAiTest';
import { SYNTHETIC_PROPOSAL_PLACEHOLDERS as m } from '../server/syntheticProposal';
import type { Opportunity } from '../src/types';

const f={
  id:'opp-1798453456123',title,solicitationNumber,issuingOrganization:'Example Valley Digital Services Authority (fictional)',documents:[{filename}],
  analysis:{bidRecommendation:'NO-GO',governingSubmissionDeadline:'2027-01-29T17:00:00-05:00',
    fitScore:{overallFitScore:41,eligibilityScore:40,technicalCapabilityScore:50,pastPerformanceScore:0,commercialAttractivenessScore:25,deliveryFeasibilityScore:25},
    executiveAssessment:'Mandatory gaps remain.',recommendedBidStrategy:'Do not submit.',amendments:[],conflicts:[],disqualificationRisks:['Missing project references'],
    requirements:[{requirementId:'REQ-01',requirement:'Encryption',category:'Security',isMandatory:true,status:'MET',companyEvidence:'Synthetic capability',gapAnalysis:'',recommendedAction:'Validate',proposalSection:'B',sourceDocument:filename,sourcePage:'1',sourceSection:'3'},
      {requirementId:'REQ-05',requirement:'Named project manager',category:'Staffing / Past Performance',isMandatory:true,status:'NOT MET',companyEvidence:'',gapAnalysis:m.manager,recommendedAction:'Supply evidence',proposalSection:'C',sourceDocument:filename,sourcePage:'1',sourceSection:'3'}]},
  proposalDraft:{id:'prop-1798453456124',opportunityId:'opp-1798453456123',createdDate:'2026-12-28',lastModified:'2026-12-28',title:'Synthetic test draft — not for submission',
    sections:['A','B','C','D','E'].map((sectionNumber,i)=>({sectionNumber,title:'Section '+sectionNumber,content:['Executive summary',m.retention+' '+m.schedule,m.manager+' '+m.references,m.price,'REQ-01 REQ-02 REQ-03 REQ-04 REQ-05'][i],sourceReferences:[filename+' — Page 2']})),
    riskRegister:[{severity:'CRITICAL',risk:'Missing manager',probability:'HIGH',impact:'HIGH',mitigation:'Confirm',contingency:'Do not submit',owner:'Proposal lead'}],
    projectTimeline:[{phase:'Acceptance',duration:'Day 90',activities:['Train'],deliverables:['Acceptance test report'],milestones:['Acceptance']}],
    pricingNarrative:m.price},
  readinessReview:{overallScore:20,submissionReadinessScore:0,executiveSummary:'NOT READY — NO-GO',disqualificationIssues:['REQ-05 missing project references'],keyRecommendations:['Provide evidence'],missingPricingInputs:['Fixed-price amount (USD)'],unsupportedClaims:['Verify all assertions']}
} as unknown as Opportunity;

test('generated PDF has real pages, all draft sections, citations, warnings and review score',async()=>{
  const blocks=proposalBlocks(f);
  const bytes=await makePdf(blocks);
  assert.ok(Buffer.from(bytes).subarray(0,5).toString()==='%PDF-');
  const result=await parseDocumentBuffer(Buffer.from(bytes),'test.pdf');
  assert.ok(result.pageCount!>=2);
  assert.match(result.text,/FICTIONAL TEST DATA/);
  assert.match(result.text,/NO-GO/);
  assert.match(result.text,/Section E/);
  assert.match(result.text,/BidPilot_Synthetic_RFP_TEST-2027-001.pdf/);
  assert.match(result.text,/USER INPUT REQUIRED/);
  assert.match(result.text,/Readiness score: 20\/100/);
  assert.match(result.text,/Submission readiness: 0\/100/);
  assert.match(result.text,/Acceptance test report/);
});
test('multi-page PDF wraps long text and refuses unsupported glyphs instead of corrupting output',async()=>{
  const blocks=proposalBlocks(f);
  blocks.push({kind:'paragraph',text:'Long paragraph '.repeat(900)+'ENDMARKER'});
  const result=await parseDocumentBuffer(Buffer.from(await makePdf(blocks)),'long.pdf');
  assert.ok(result.pageCount!>3);
  assert.match(result.text,/ENDMARKER/);
  await assert.rejects(makePdf([{kind:'paragraph',text:'日本語'}]));
});
test('editable Word includes all sections, evidence placeholders, citation and draft notice',async()=>{
  const bytes=await makeDocx(proposalBlocks(f));
  assert.equal(Buffer.from(bytes).subarray(0,2).toString(),'PK');
  const result=await parseDocumentBuffer(Buffer.from(bytes),'draft.docx');
  assert.match(result.text,/FICTIONAL TEST DATA/);
  assert.match(result.text,/Section E/);
  assert.match(result.text,/USER INPUT REQUIRED/);
  assert.match(result.text,/Readiness score: 20\/100/);
  assert.match(result.text,/BidPilot_Synthetic_RFP_TEST-2027-001.pdf/);
});
test('Excel and CSV include actual requirement status and sources, do not create formulas',async()=>{
  const mutated=structuredClone(f);
  mutated.analysis!.requirements[1].companyEvidence='=HYPERLINK("https://example.invalid")';
  const rows=matrixRows(mutated);assert.equal(rows.length,3);
  const wb=XLSX.read(await makeXlsx(mutated),{type:'array'});
  const ws=wb.Sheets['Compliance Matrix'];assert.equal(ws.A3.v,'REQ-05');assert.equal(ws.E3.v,'NOT MET');assert.equal(ws.J3.v,filename);
  assert.equal(ws.F3.t,'s');assert.equal(ws.F3.f,undefined);
  assert.match(wb.Sheets['Review notice'].A2.v,/NOT FOR SUBMISSION/);
  const csv=new TextDecoder().decode(makeCsv(mutated));
  assert.match(csv,/REQ-05/);assert.match(csv,/NOT MET/);assert.match(csv,/"'=HYPERLINK\(/);
  assert.equal(safeCsvCell('  @SUM(1,2)'),'"\'  @SUM(1,2)"');
  assert.equal(safeCsvCell('x,"y"'),'"x,""y"""');
});
test('executive brief exports real assessment and refuses missing input',async()=>{
  const result=await parseDocumentBuffer(Buffer.from(await makePdf(briefBlocks(f))),'brief.pdf');
  assert.match(result.text,/Overall fit: 41\/100/);
  assert.match(result.text,/Missing project references/);
  assert.match(result.text,/NO-GO/);
  assert.throws(()=>proposalBlocks({...f,proposalDraft:undefined}),/Generate a proposal/);
  assert.throws(()=>matrixRows({...f,analysis:undefined}),/Analyze an opportunity/);
});

test('demo export clearly identifies historical recommendation and parses Markdown tables',async()=>{
  const {DEMO_OPPORTUNITY}=await import('../src/data/demoData');
  const blocks=proposalBlocks(DEMO_OPPORTUNITY);
  const table=blocks.find(b=>b.kind==='table');
  assert.ok(table&&table.rows.length===5);
  assert.equal(table.rows[0][0],'Name');
  assert.ok(blocks.some(b=>b.kind==='subheading'&&b.text.includes('Key Personnel')));
  assert.ok(blocks.some(b=>b.kind==='list'));
  assert.ok(blocks.some(b=>b.text.includes('Historical demo recommendation: GO')));
  const docx=await makeDocx(blocks),pdf=await makePdf(blocks);
  const d=await parseDocumentBuffer(Buffer.from(docx),'demo.docx');
  const p=await parseDocumentBuffer(Buffer.from(pdf),'demo.pdf');
  for(const result of [d,p]){
    assert.match(result.text,/Marcus Vance/);
    assert.match(result.text,/USER INPUT REQUIRED/);
    assert.match(result.text,/Historical demo recommendation: GO/);
    assert.doesNotMatch(result.text,/\| :--- \|/);
    assert.doesNotMatch(result.text,/\*\*Zero-Downtime/);
    assert.doesNotMatch(result.text,/### 3\.2/);
  }
});
test('restricted Markdown parser retains non-table lines and escaped content',async()=>{
  const {parseProposalContent,inlineSpans}=await import('../src/utils/exportLayout');
  const result=parseProposalContent('## Header\n- **Strong** and *emphasis*\n| A | B |\n| --- | --- |\n| x \\| y | [USER INPUT REQUIRED] |\n| malformed |\n<script>alert(1)</script>');
  assert.equal(result[0].kind,'subheading');
  assert.equal(result[1].kind,'list');
  assert.ok(result[2].kind==='table'&&result[2].rows[1][0]==='x | y');
  assert.equal(result[3].text,'| malformed |');
  assert.equal(result[4].text,'<script>alert(1)</script>');
  assert.equal(inlineSpans('**Strong**')[0].bold,true);
  assert.equal(inlineSpans('*emphasis*')[0].italic,true);
});
