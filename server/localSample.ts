import type { ComplianceRequirement, OpportunityAnalysis, ProposalData } from '../src/types';
import { calculateQualification } from '../src/utils/qualification';
import { syntheticTestInput, SYNTHETIC_TEST_FILENAME as filename } from '../src/utils/syntheticAiTest';
import { parseSyntheticProposal, SYNTHETIC_PROPOSAL_PLACEHOLDERS as markers } from './syntheticProposal';

// Curated, fixed fictional fixture; no model invocation or customer inputs.
export function analyzeLocalSample(): OpportunityAnalysis {
  const input = syntheticTestInput();
  const row = (requirementId: string, requirement: string, category: ComplianceRequirement['category'], status: ComplianceRequirement['status'], companyEvidence: string, gapAnalysis: string, proposalSection: string): ComplianceRequirement => ({
    id: requirementId, requirementId, requirement, category, status, companyEvidence, gapAnalysis, proposalSection,
    isMandatory: true, recommendedAction: gapAnalysis, sourceDocument: filename, sourcePage: requirementId.startsWith('REQ-SEC') ? '2' : '1',
    sourceSection: requirementId.startsWith('REQ-SEC') ? '4. Required proposal contents' : '3. Mandatory requirements', confidence: 0
  });
  const requirements = [
    row('REQ-01','Encrypt data in transit and at rest.','Security','MET','Explicit fictional profile capability.','No gap identified; implementation still needs verification.','B'),
    row('REQ-02','Support role-based access control and multifactor authentication.','Security','MET','Explicit fictional profile capability.','No gap identified; implementation still needs verification.','B'),
    row('REQ-03','Retain security audit events for 365 days.','Technical','UNKNOWN','Centralized log capability only.',markers.retention,'B'),
    row('REQ-04','Deliver the initial implementation within 90 calendar days.','Delivery','HUMAN REVIEW REQUIRED','Three simulated staff; no validated schedule.',markers.schedule,'B'),
    row('REQ-05','Provide a named project manager and two relevant project references.','Staffing / Past Performance','NOT MET','No named personnel or references.',markers.manager+' '+markers.references,'C'),
    row('REQ-SEC4A','Executive summary and understanding of requirements.','Formatting & Submission','NOT MET','No draft yet.','Prepare and review Section A.','A'),
    row('REQ-SEC4B','Technical approach, security architecture and implementation schedule.','Technical','PARTIALLY MET','Cloud monitoring and logs are listed.','Develop and validate design and schedule.','B'),
    row('REQ-SEC4C','Staffing plan, project manager qualifications and two relevant references.','Staffing','NOT MET','No qualifications or past performance entries.',markers.manager+' '+markers.references,'C'),
    row('REQ-SEC4D','Fixed-price implementation and monthly support pricing in USD.','Financial','NOT MET','No verified costs or rates.',markers.price,'D'),
    row('REQ-SEC4E','Compliance matrix mapping REQ-01 through REQ-05 to proposal sections.','Formatting & Submission','NOT MET','No proposal section mapping verified yet.','Prepare Section E and review each mapping.','E')
  ];
  const q = calculateQualification(requirements);
  return {
    opportunityId: 'opp-'+Date.now(), analysisMode:'LOCAL_SAMPLE', title:input.title, solicitationNumber:input.solicitationNumber,
    issuingOrganization:input.issuingOrganization, procurementType:'RFP', governingSubmissionDeadline:'2027-01-29T17:00:00-05:00',
    questionsDeadline:'Not specified', intentToBidDeadline:'Not specified', contractValue:'Not specified', periodOfPerformance:'12 months from award',
    placeOfPerformance:'Not specified', contractType:'Fixed-price', analysisCompleteness:'COMPLETE',
    completenessExplanation:'Fixed fictional two-page source with ten curated requirement rows; no live extraction or AI inference.',
    bidRecommendation:q.bidRecommendation, fitScore:q.fitScore, confidenceScore:0,
    executiveAssessment:'Deterministic fictional sample — no external AI request. The fixed profile documents encryption and RBAC/MFA. Audit retention and delivery feasibility are unknown, while named personnel, references and pricing are absent. Mandatory gaps prevent submission.',
    requirements, amendments:[], conflicts:[], missingDocuments:[], pricingFields:[], documents:input.documents,
    proposalEffortEstimate:'Not estimated', estimatedPreparationCost:'Not estimated', recommendedBidStrategy:q.strategy,
    disqualificationRisks:['365-day audit retention is unverified.','90-day delivery feasibility is unverified.','Named project manager and two project references are absent.','Pricing is absent.']
  };
}

export function generateLocalSampleProposal(opportunityId: string): ProposalData {
  const refs = (pages: number[]) => pages.map(p=>filename+' — Page '+p);
  const section=(sectionNumber:string,title:string,content:string,pages=[1,2])=>({sectionNumber,title,content,sourceReferences:refs(pages)});
  const risk=(risk:string,mitigation:string,owner:string)=>({risk,mitigation,owner,probability:'MEDIUM',impact:'HIGH',severity:'HIGH',contingency:'Do not submit until the gap is resolved.'});
  const phase=(phase:string,duration:string,deliverables:string[])=>({phase,duration,activities:['Proposed only; confirm resources and acceptance criteria.'],deliverables,milestones:[duration]});
  const raw = {
    sections:[
      section('A','Executive Summary and Understanding of Requirements','Fictional evaluation only — deterministic sample, not AI-generated. The solicitation requests centralized monitoring of 100 synthetic servers, infrastructure metrics, incident alerts, monthly reports, training, documentation and a 30-day acceptance test. The fictional profile lists monitoring and security capabilities. This preliminary template is not an offer or a submission-ready proposal.'),
      section('B','Technical Approach, Security Architecture and Implementation Schedule','Proposed design: centralized logs, metrics and alerting for the synthetic environment. The fixed profile lists encryption in transit and at rest, role-based access control and multifactor authentication. Confirm design evidence before claiming implementation compliance. '+markers.retention+' '+markers.schedule+' Proposed milestones: implementation plan day 15, test deployment day 60, acceptance and training day 90; reports months 4–12.'),
      section('C','Staffing Plan, Project Manager Qualifications and References','The fictional profile lists three available simulated staff, but does not identify a project manager or references. '+markers.manager+' '+markers.references+' Confirm resource commitments and qualifications before submission.'),
      section('D','Fixed-Price Implementation and Monthly Support Pricing','Prepare a fixed implementation price and monthly support price in USD based on a validated cost model. No amount or rate is established. '+markers.price,[2]),
      section('E','Compliance Matrix','REQ-01 → B: encryption capability listed; verify design. REQ-02 → B: RBAC/MFA listed; verify design. REQ-03 → B: audit retention unverified. REQ-04 → B: schedule unverified. REQ-05 → C: named manager and two references absent. This mapping is for human review; do not submit.')
    ],
    riskRegister:[
      risk('365-day audit retention unverified','Validate storage and retention policy.','Security lead'),
      risk('90-day delivery schedule unverified','Confirm capacity and schedule.','Delivery lead'),
      risk('Project manager not named','Obtain a verified resume and availability.','Staffing lead'),
      risk('Two project references absent','Obtain and verify relevant references.','Capture lead'),
      risk('Pricing not established','Create and validate cost model in USD.','Commercial lead')
    ],
    projectTimeline:[
      phase('Kickoff and planning','Day 15',['Detailed implementation plan']),
      phase('Deployment','Day 60',['Monitoring and alerting platform in the test environment']),
      phase('Acceptance and training','Day 90',['Acceptance testing','Documentation','Training']),
      phase('Operational support','Months 4–12',['Monthly operational and security reports'])
    ],
    pricingNarrative:'Unverified commercial inputs. '+markers.price
  };
  const date=new Date().toISOString().split('T')[0];
  return {...parseSyntheticProposal(JSON.stringify(raw),'STOP'), id:'prop-'+Date.now(),opportunityId,createdDate:date,lastModified:date,generationMode:'LOCAL_SAMPLE'};
}
