import type { ReadinessReview } from '../src/types';
import { SYNTHETIC_TEST_FILENAME as filename } from '../src/utils/syntheticAiTest';
import { isSyntheticProposalRequest, SYNTHETIC_PROPOSAL_PLACEHOLDERS as markers } from './syntheticProposal';

const letters=['A','B','C','D','E'];
const requiredIds=['REQ-01','REQ-02','REQ-03','REQ-04','REQ-05'];
const pct=(count:number,total:number)=>Math.round(100*count/total);
const str=(v:unknown):v is string=>typeof v==='string' && v.length<=18000;
const hasRef=(refs:string[],page:number)=>refs.some(r=>r.trim().toLowerCase().replace(/\s*[-–—]\s*page\s+/i,' — page ')=== (filename+' — Page '+page).toLowerCase());
const gapMarkers=[{key:'B',marker:markers.retention},{key:'B',marker:markers.schedule},{key:'C',marker:markers.manager},{key:'C',marker:markers.references},{key:'D',marker:markers.price}];

export function isSyntheticReadinessRequest(body:unknown):boolean {
  if(!isSyntheticProposalRequest(body)) return false;
  const {analysis,proposal}=body as any;
  if(!proposal || proposal.opportunityId!==analysis.opportunityId ||
    !/^prop-\d{10,15}$/.test(String(proposal.id)) || proposal.title!=='Synthetic test draft — not for submission' ||
    !Array.isArray(proposal.sections) || proposal.sections.length>5 ||
    !str(proposal.pricingNarrative) || !Array.isArray(proposal.riskRegister) || proposal.riskRegister.length>12) return false;
  const keys=new Set();
  for(const s of proposal.sections) {
    if(!s || !letters.includes(s.sectionNumber) || keys.has(s.sectionNumber) || !str(s.title) || !str(s.content) ||
       !Array.isArray(s.sourceReferences) || s.sourceReferences.length>10 || !s.sourceReferences.every(str)) return false;
    keys.add(s.sectionNumber);
  }
  return proposal.riskRegister.every((r:any)=>r && str(r.risk) && str(r.mitigation));
}

// This bounded checklist inspects actual draft text, but never forwards it to a model.
// Scores are structural/evidence checks, not a semantic certification or win probability.
// The fixed fictional profile cannot establish the unresolved credentials, cost or schedule.
export function reviewSyntheticDraft(body:unknown):ReadinessReview | null {
  if(!isSyntheticReadinessRequest(body)) return null;
  const {proposal}=body as any;
  const section=(letter:string)=>proposal.sections.find((s:any)=>s.sectionNumber===letter);
  const content=(letter:string)=>String(section(letter)?.content??'');
  const sectionsPresent=letters.filter(letter=>content(letter).trim()).length;
  const citationCount=letters.filter(letter=>{
    const s=section(letter);
    return s && hasRef(s.sourceReferences,2) && (!['B','C'].includes(letter)||hasRef(s.sourceReferences,1));
  }).length;
  const technical=content('B');
  const verifiedTechnical=[
    /encrypt/i.test(technical) && /transit/i.test(technical) && /at rest/i.test(technical),
    /role[- ]based access control|\bRBAC\b/i.test(technical) && /multi[- ]?factor authentication|\bMFA\b/i.test(technical)
  ];
  const evidenced=verifiedTechnical.filter(Boolean).length;
  const markerCount=gapMarkers.filter(m=>content(m.key).includes(m.marker)).length;
  const mapped=requiredIds.filter(id=>content('E').includes(id)).length;
  const risks=proposal.riskRegister.map((r:any)=>r.risk+' '+r.mitigation).join('\n');
  const riskChecks=[/365|retention/i,/90.day|deadline|schedule/i,/project manager|staffing|personnel/i,/reference|past performance/i,/pricing|price|cost/i];
  const coveredRisks=riskChecks.filter(rx=>rx.test(risks)).length;
  const missingRiskLabels=['audit retention','delivery schedule','staffing','project references','pricing'].filter((_,i)=>!riskChecks[i].test(risks));
  const blockers=[
    ...(verifiedTechnical[0]?[]:['REQ-01: Section B does not explicitly address encryption in transit and at rest.']),
    ...(verifiedTechnical[1]?[]:['REQ-02: Section B does not explicitly address RBAC and MFA.']),
    'REQ-03: 365-day security audit retention is not evidenced by the fictional company profile.',
    'REQ-04: 90-day delivery feasibility and staffing capacity are unconfirmed.',
    'REQ-05: Named project manager, qualifications and two relevant references are missing.',
    'REQ-SEC4D: Fixed-price implementation and monthly support amounts in USD are missing.',
    'REQ-SEC4A–E: The five drafted submission sections still require human review; structural presence is not proof of compliance.',
  ];
  if (markerCount<5) blockers.push('One or more required missing-evidence markers was removed or omitted. Removing a marker is not evidence.');
  if (citationCount<5) blockers.push('One or more draft sections lacks the required solicitation page citation.');
  if (mapped<5) blockers.push('Section E does not mention all five mandatory requirement IDs.');
  if(sectionsPresent<5) blockers.push('One or more required sections is absent or empty.');
  const claims=[
    'Human verification required: review any statements implying confirmed compliance, guaranteed delivery or available project personnel. This local checklist does not verify the truth of prose.'
  ];
  const recs=[
    'Confirm the 365-day log retention requirement with verifiable design evidence.',
    'Build and validate a resourced 90-day schedule, including acceptance testing.',
    'Provide a named project manager and qualifications; supply two relevant, verified references.',
    'Supply implementation and monthly support prices in USD; do not invent amounts.',
    'Review every draft section and confirm the compliance mapping against the solicitation.',
    ...(missingRiskLabels.length?['Add missing risk-register entries for: '+missingRiskLabels.join(', ')+'.']:[]),
    ...(markerCount<5?['Restore missing placeholders until evidence is supplied.']:[]),
    ...(citationCount<5?['Restore the required page citations.']:[])
  ];
  const categoryScores=[
    {categoryName:'Mandatory evidence coverage',score:pct(evidenced,5),findings:evidenced+' of 5 mandatory requirements backed by the fixed profile and mentioned in the draft; retention, schedule and staffing remain unresolved.'},
    {categoryName:'Required draft sections present',score:pct(sectionsPresent,5),findings:sectionsPresent+' of 5 required sections are present. Presence does not mean complete or approved.'},
    {categoryName:'Technical evidence coverage',score:pct(evidenced,4),findings:evidenced+' of 4 technical/delivery requirements have matching documented capability and draft text; no verified retention or delivery schedule.'},
    {categoryName:'Required source citations present',score:pct(citationCount,5),findings:citationCount+' of 5 sections have the expected RFP page references. Citation accuracy still needs human review.'},
    {categoryName:'Missing-evidence markers retained',score:pct(markerCount,5),findings:markerCount+' of 5 required markers are visible; a marker identifies missing evidence, not compliance.'},
    {categoryName:'Mandatory requirement IDs in Section E',score:pct(mapped,5),findings:mapped+' of 5 IDs appear in the mapping; correctness of the mapping needs review.'},
    {categoryName:'Commercial readiness',score:0,findings:'No verified implementation price or monthly support amount exists in the fixed synthetic profile.'},
    {categoryName:'Risk register coverage',score:pct(coveredRisks,5),findings:coveredRisks+' of 5 known risk themes mentioned. '+(missingRiskLabels.length?'Missing: '+missingRiskLabels.join(', ')+'.':'All themes mentioned; mitigations remain unverified.')}
  ];
  return {
    overallScore:pct(evidenced,10), complianceScore:categoryScores[0].score, completenessScore:categoryScores[1].score,
    technicalStrengthScore:categoryScores[2].score,evidenceScore:categoryScores[3].score,clarityScore:categoryScores[4].score,
    differentiationScore:categoryScores[5].score,riskScore:categoryScores[7].score,submissionReadinessScore:0,
    executiveSummary:'NOT READY — NO-GO. Local deterministic synthetic checklist: '+evidenced+' of 10 solicitation requirements have documented capability and matching draft text; five draft sections are not verified submission evidence. Mandatory gaps block submission. No external AI request was made. Human review is required.',
    categoryScores, unansweredRequirements:blockers, unsupportedClaims:claims,
    missingDocuments:['Named project manager qualifications','Two relevant verified project references','Confirmed schedule and audit retention evidence'],
    missingPricingInputs:['Fixed-price implementation amount (USD)','Monthly support amount (USD)'],
    incompleteSections:letters.map(letter=>'Section '+letter+' — requires human review'),
    disqualificationIssues:blockers,disqualificationTraps:blockers,keyRecommendations:recs,recommendedRemediations:recs,
  };
}
