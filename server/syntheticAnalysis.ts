import { Type, type Schema } from '@google/genai';
import { SYNTHETIC_TEST_FILENAME, SYNTHETIC_TEST_SOLICITATION } from '../src/utils/syntheticAiTest';

// The seller-only test needs a compact response rather than the full nested
// production schema. The exact same synthetic source is still sent to Gemini.
const string = { type: Type.STRING };
const boolean = { type: Type.BOOLEAN };
const number = { type: Type.NUMBER };
export const syntheticAnalysisSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    title: string, issuingOrganization: string, solicitationNumber: string,
    governingSubmissionDeadline: string, periodOfPerformance: string, contractType: string,
    contractValue: string, executiveAssessment: string, confidenceScore: number,
    disqualificationRisks: { type: Type.ARRAY, items: string },
    requirements: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          requirementId: string, requirement: string, category: string, isMandatory: boolean,
          status: string, companyEvidence: string, gapAnalysis: string,
          proposalSection: string, sourceDocument: string, sourcePage: string
        },
        required: ['requirementId', 'requirement', 'category', 'isMandatory', 'status', 'companyEvidence', 'gapAnalysis', 'proposalSection', 'sourceDocument', 'sourcePage']
      }
    }
  },
  required: ['title', 'issuingOrganization', 'solicitationNumber', 'governingSubmissionDeadline', 'executiveAssessment', 'requirements']
};

export const syntheticAnalysisTask = `For this fictional two-page test only, return the five explicit REQ-01 through REQ-05 mandatory requirements on Page 1, and the five required proposal contents on Page 2 (use REQ-SEC4A through REQ-SEC4E). Use exactly ten concise rows and exact filename and page citations. For each row use the canonical status and category values listed above. Distinguish demonstrated capability from missing evidence: encryption and RBAC/MFA are explicitly present in the fictional profile; the 365-day retention period is unverified; the named project manager and references are absent. Do not invent pricing, credentials or a proposal. Preserve the stated 17:00 Eastern deadline with offset. One short sentence for evidence and gap per row. Return only valid JSON.`;

export class AnalysisFailure extends Error {
  constructor(public code: string, public userMessage: string) {
    super(userMessage);
    this.name = 'AnalysisFailure';
  }
}

export function validateSyntheticResponse(text: unknown, finishReason?: string): any {
  if (finishReason === 'MAX_TOKENS') {
    throw new AnalysisFailure('BP-AI-TRUNCATED', 'Gemini reached its response limit. No partial analysis was used.');
  }
  if (finishReason && finishReason !== 'STOP') {
    throw new AnalysisFailure('BP-AI-INCOMPLETE', 'Gemini did not complete the response.');
  }
  if (typeof text !== 'string' || !text.trim()) {
    throw new AnalysisFailure('BP-AI-EMPTY', 'Gemini returned no analysis.');
  }
  let data: any;
  try { data = JSON.parse(text); } catch {
    throw new AnalysisFailure('BP-AI-JSON', 'Gemini returned an invalid JSON response. No partial analysis was used.');
  }
  if (data?.solicitationNumber !== SYNTHETIC_TEST_SOLICITATION) {
    throw new AnalysisFailure('BP-AI-SOLICITATION', 'Gemini did not identify the expected test solicitation.');
  }
  if (Date.parse(data?.governingSubmissionDeadline) !== Date.parse('2027-01-29T17:00:00-05:00')) {
    throw new AnalysisFailure('BP-AI-DEADLINE', 'Gemini did not return the expected test deadline.');
  }
  const ids = new Set(Array.isArray(data?.requirements) ? data.requirements
    .filter((r: any) => r?.isMandatory === true &&
      typeof r.requirement === 'string' && r.requirement.trim() &&
      r.sourceDocument === SYNTHETIC_TEST_FILENAME && /^(?:page\s*)?1$/i.test(String(r.sourcePage).trim()))
    .map((r: any) => r.requirementId) : []);
  if (!['REQ-01', 'REQ-02', 'REQ-03', 'REQ-04', 'REQ-05'].every(id => ids.has(id))) {
    throw new AnalysisFailure('BP-AI-REQUIREMENTS', 'Gemini did not return all five mandatory test requirements with valid source citations.');
  }
  return data;
}

export function classifyAnalysisFailure(error: unknown, stage: 'provider' | 'response' | 'mapping'): AnalysisFailure {
  if (error instanceof AnalysisFailure) return error;
  const status = Number((error as { status?: unknown } | undefined)?.status);
  if (status === 429) return new AnalysisFailure('BP-AI-RATE', 'Gemini rate or usage limit reached. Please wait; do not retry repeatedly.');
  if (status === 401 || status === 403) return new AnalysisFailure('BP-AI-AUTH', 'Gemini rejected the server credentials or access.');
  if (Number.isInteger(status) && status >= 400 && status < 600) {
    return new AnalysisFailure('BP-AI-HTTP-' + status, 'Gemini rejected the request or is temporarily unavailable.');
  }
  if (stage === 'provider') return new AnalysisFailure('BP-AI-PROVIDER', 'Unable to complete the Gemini request.');
  if (stage === 'response') return new AnalysisFailure('BP-AI-RESPONSE', 'Unable to read the Gemini response.');
  return new AnalysisFailure('BP-AI-MAPPING', 'Unable to map the Gemini analysis to the dashboard.');
}
