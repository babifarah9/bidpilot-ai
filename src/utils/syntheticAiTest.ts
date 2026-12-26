import type { CompanyProfile, OpportunityDocument } from '../types';

// Fixed input for the seller's isolated Gemini smoke test. No customer or
// employee data, contact information, secrets, or user-provided prompts.
export const SYNTHETIC_TEST_TITLE = 'Cloud Monitoring and Security Modernization';
export const SYNTHETIC_TEST_SOLICITATION = 'TEST-2027-001';
export const SYNTHETIC_TEST_ORGANIZATION = 'Example Valley Digital Services Authority (fictional)';
export const SYNTHETIC_TEST_FILENAME = 'BidPilot_Synthetic_RFP_TEST-2027-001.pdf';
export const SYNTHETIC_TEST_TEXT = `[Page 1]
FICTIONAL PROCUREMENT | TEST DATA ONLY
Request for Proposals
TEST-2027-001 | Not a real solicitation Page 1 of 2
1. Opportunity details
Title: Cloud Monitoring and Security Modernization
Solicitation number: TEST-2027-001
Issuing organization: Example Valley Digital Services Authority (fictional)
Proposal deadline: January 29, 2027, 17:00 Eastern Time.
Period of performance: 12 months from contract award.
2. Scope of work
The contractor shall design and deploy a cloud monitoring solution for a synthetic environment of 100
virtual servers. The solution shall provide centralized logs, infrastructure metrics, incident alerting and a
monthly service report.
The contractor shall provide a deployment plan, administrator training, operational documentation and a
30-day acceptance test.
3. Mandatory requirements
REQ-01: Encrypt data in transit and at rest.
REQ-02: Support role-based access control and multifactor authentication.
REQ-03: Retain security audit events for 365 days.
REQ-04: Deliver the initial implementation within 90 calendar days.
REQ-05: Provide a named project manager and two relevant project references.

[Page 2]
FICTIONAL PROCUREMENT | TEST DATA ONLY
Submission and evaluation
TEST-2027-001 | Not a real solicitation Page 2 of 2
4. Required proposal contents
A. Executive summary and understanding of requirements.
B. Technical approach, security architecture and implementation schedule.
C. Staffing plan, project manager qualifications and two relevant references.
D. Fixed-price implementation and monthly support pricing in USD.
E. Compliance matrix mapping REQ-01 through REQ-05 to proposal sections.
5. Evaluation criteria
Technical approach: 40 points.
Past performance and staffing: 25 points.
Price: 25 points.
Implementation schedule: 10 points.
Total possible score: 100 points. Missing mandatory requirements may result in rejection.
6. Deliverables and acceptance
Day 15: Project kickoff and detailed implementation plan.
Day 60: Monitoring and alerting platform deployed in the test environment.
Day 90: Acceptance testing, documentation and training completed.
Months 4-12: Monthly operational and security reports.
7. Testing notice
This document is wholly synthetic, created for a BidPilot AI functional test. All names, identifiers,
requirements and deadlines are fictional. No confidential, personal or restricted information is included.
`;

export const SYNTHETIC_TEST_PROFILE: CompanyProfile = {
  companyName: 'Fictional Cloud Test Company',
  companyDescription: 'Entirely synthetic capability profile for a software test, not a real business.',
  country: '', headquarters: '', companySize: '10 simulated staff', yearsInBusiness: 0,
  industry: 'Synthetic cloud monitoring implementation',
  coreCapabilities: ['Cloud monitoring', 'Encryption in transit and at rest', 'Role-based access control and multifactor authentication'],
  productsAndServices: [], technicalExpertise: ['Infrastructure monitoring and centralized logs'],
  certifications: [], licenses: [], securityClearances: [], pastPerformance: [], keyPersonnel: [],
  geographicEligibility: [], availableTeamSize: 3, partnersAndSubcontractors: [], differentiators: [],
  estimatedProposalBudget: '', preferredProposalTone: 'Professional',
  contactInformation: { email: '', phone: '', website: '', address: '' }
};

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

export function isSyntheticTestPackage(documents: unknown): boolean {
  if (!Array.isArray(documents) || documents.length !== 1) return false;
  const doc = documents[0];
  return Boolean(doc && doc.filename === SYNTHETIC_TEST_FILENAME && doc.fileType === 'pdf' &&
    doc.pageCount === 2 && doc.processingStatus === 'COMPLETED' && !doc.isScanned &&
    typeof doc.textContent === 'string' &&
    normalize(doc.textContent) === normalize(SYNTHETIC_TEST_TEXT));
}

export function syntheticTestInput() {
  const documents: OpportunityDocument[] = [{
    id: 'synthetic-test-doc', filename: SYNTHETIC_TEST_FILENAME, fileType: 'pdf', classification: 'RFP',
    fileSize: 4260, pageCount: 2, uploadDate: '2026-12-26', processingStatus: 'COMPLETED',
    priority: 'HIGH', version: 'v1.0', textContent: SYNTHETIC_TEST_TEXT, isScanned: false
  }];
  return { title: SYNTHETIC_TEST_TITLE, solicitationNumber: SYNTHETIC_TEST_SOLICITATION,
    issuingOrganization: SYNTHETIC_TEST_ORGANIZATION, documents,
    companyProfile: SYNTHETIC_TEST_PROFILE };
}
