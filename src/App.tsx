import React, { useState } from 'react';
import { CompanyProfile, Opportunity, OpportunityDocument } from './types';
import { isDocumentReady } from './utils/documentProcessing';
import { SYNTHETIC_TEST_PROFILE, SYNTHETIC_TEST_TITLE, SYNTHETIC_TEST_SOLICITATION, SYNTHETIC_TEST_ORGANIZATION, syntheticTestInput } from './utils/syntheticAiTest';
import { DEMO_COMPANY_PROFILE, DEMO_OPPORTUNITY, DEMO_DOCUMENTS, DEMO_PROPOSAL } from './data/demoData';

import { Navbar, ActiveTab } from './components/Navbar';
import { AboutTechModal } from './components/AboutTechModal';

import { LandingView } from './components/views/LandingView';
import { CompanyProfileView } from './components/views/CompanyProfileView';
import { OpportunityWorkspaceView } from './components/views/OpportunityWorkspaceView';
import { AnalysisProgressView } from './components/views/AnalysisProgressView';
import { DashboardView } from './components/views/DashboardView';
import { DocumentsView } from './components/views/DocumentsView';
import { SpreadsheetViewer } from './components/views/SpreadsheetViewer';
import { PricingReviewView } from './components/views/PricingReviewView';
import { AmendmentsConflictsView } from './components/views/AmendmentsConflictsView';
import { ComplianceMatrixView } from './components/views/ComplianceMatrixView';
import { BidDecisionView } from './components/views/BidDecisionView';
import { ProposalEditorView } from './components/views/ProposalEditorView';
import { RequirementCoverageView } from './components/views/RequirementCoverageView';
import { ReadinessReviewView } from './components/views/ReadinessReviewView';
import { ExportView } from './components/views/ExportView';
import { HistoryView } from './components/views/HistoryView';

export default function App() {
  // State
  const [activeTab, setActiveTab] = useState<ActiveTab>('landing');
  const [isAboutTechOpen, setIsAboutTechOpen] = useState<boolean>(false);

  const [companyProfile, setCompanyProfile] = useState<CompanyProfile>(DEMO_COMPANY_PROFILE);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([DEMO_OPPORTUNITY]);
  const [activeOpportunityId, setActiveOpportunityId] = useState<string>(DEMO_OPPORTUNITY.id);

  // Form state for creating a new opportunity in Workspace
  const [newTitle, setNewTitle] = useState<string>('');
  const [newSolicitation, setNewSolicitation] = useState<string>('');
  const [newIssuingOrg, setNewIssuingOrg] = useState<string>('');
  const [newDocs, setNewDocs] = useState<OpportunityDocument[]>([]);

  const [evaluation, setEvaluation] = useState({enabled:false, permitted:false, sampleOnly:false, localSample:false, sampleAccountLimit:0, sampleGlobalLimit:0, accountLimit:0, globalLimit:0});
  const aiTestMode = evaluation.permitted;
  const localSampleMode = evaluation.localSample;
  const canEvaluate = aiTestMode || localSampleMode;
  React.useEffect(() => {
    fetch('/marketplace/session', { cache: 'no-store' }).then(res => res.ok && res.headers.get('content-type')?.includes('application/json') ? res.json() : null)
      .then(data => setEvaluation({enabled:data?.evaluationMode===true, permitted:data?.aiTestMode===true,
        sampleOnly:data?.sampleOnly===true, localSample:data?.localSampleMode===true, sampleAccountLimit:Number(data?.sampleAccountLimit)||0, sampleGlobalLimit:Number(data?.sampleGlobalLimit)||0, accountLimit:Number(data?.aiAccountLimit)||0, globalLimit:Number(data?.aiGlobalLimit)||0})).catch(() => {});
  }, []);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [isGeneratingProposal, setIsGeneratingProposal] = useState<boolean>(false);
  const [isReviewingReadiness, setIsReviewingReadiness] = useState<boolean>(false);

  const activeOpportunity = opportunities.find((o) => o.id === activeOpportunityId) || opportunities[0] || null;

  // Handlers
  const handleLoadDemo = () => {
    // Add demo if not present or select it
    if (!opportunities.some((o) => o.id === DEMO_OPPORTUNITY.id)) {
      setOpportunities((prev) => [DEMO_OPPORTUNITY, ...prev]);
    }
    setActiveOpportunityId(DEMO_OPPORTUNITY.id);
    setActiveTab('dashboard');
  };

  const handleNewOpportunity = () => {
  setNewTitle('');
  setNewSolicitation('');
  setNewIssuingOrg('');
  setNewDocs([]);
  setActiveTab('upload');
};

  const handleStartAnalysis = async (docs: OpportunityDocument[] = newDocs) => {
    if (evaluation.enabled && !canEvaluate) return;
    if (evaluation.sampleOnly) docs=syntheticTestInput().documents;
    if (docs.length === 0 || docs.some(doc => !isDocumentReady(doc))) return;

    setIsAnalyzing(true);
    if (!localSampleMode) setActiveTab('progress');

    let analysisResult = null;
    let syntheticTest = false;
    let analysisError = "Opportunity analysis failed. Please try again.";

    try {
      const sample = evaluation.sampleOnly ? syntheticTestInput() : null;
      const res = await fetch('/api/analyze-opportunity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: sample?.title ?? newTitle,
          solicitationNumber: sample?.solicitationNumber ?? newSolicitation,
          issuingOrganization: sample?.issuingOrganization ?? newIssuingOrg,
          companyProfile: canEvaluate ? SYNTHETIC_TEST_PROFILE : companyProfile,
          documents: docs
        })
      });

      const data = await res.json();
      if (data.success && data.analysis) {
        analysisResult = data.analysis;
        syntheticTest = data.syntheticTest === true;
        if (syntheticTest) setCompanyProfile(SYNTHETIC_TEST_PROFILE);
      } else if (typeof data.error === "string") {
        analysisError = data.error;
      }
    } catch (err) {
      console.error('Error analyzing opportunity:', err);
    }

    if (!analysisResult) {
  setIsAnalyzing(false);
  setActiveTab('upload');

  alert(analysisError);

  return;
}

    const newOpp: Opportunity = {
      id: `opp-${Date.now()}`,
      title: syntheticTest ? SYNTHETIC_TEST_TITLE : newTitle || 'Analyzed Procurement Package',
      solicitationNumber: syntheticTest ? SYNTHETIC_TEST_SOLICITATION : newSolicitation || 'SOL-2026-001',
      issuingOrganization: syntheticTest ? SYNTHETIC_TEST_ORGANIZATION : newIssuingOrg || 'Issuing Agency',
      createdAt: new Date().toISOString().split('T')[0],
      isDemo: false,
      documents: docs,
      analysis: analysisResult
    };

    setOpportunities((prev) => [newOpp, ...prev]);
    setActiveOpportunityId(newOpp.id);
    setIsAnalyzing(false);
    if (localSampleMode) setActiveTab('dashboard');
  };

  const handleGenerateProposal = async () => {
    if (!activeOpportunity || !activeOpportunity.analysis) return;
    if (evaluation.enabled && activeOpportunity.isDemo) {
      setOpportunities(prev=>prev.map(o=>o.id===activeOpportunity.id ? {...o,proposalDraft:DEMO_PROPOSAL}:o));
      setActiveTab('proposal');
      return;
    }
    if (evaluation.enabled && !canEvaluate) return;

    setIsGeneratingProposal(true);

    try {
      const res = await fetch('/api/generate-proposal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyProfile: canEvaluate ? SYNTHETIC_TEST_PROFILE : companyProfile,
          analysis: activeOpportunity.analysis
        })
      });

      const data = await res.json();
      const draft = data.proposalDraft || data.proposal;

      if (data.success && draft) {
        setOpportunities((prev) =>
          prev.map((o) =>
            o.id === activeOpportunity.id
              ? { ...o, proposalDraft: draft, readinessReview: undefined }
              : o
          )
        );
        setActiveTab('proposal');
      } else {
        throw new Error(data.error || "Proposal generation failed.");
      }
    } catch (err) {
      console.error('Proposal generation failed.');
      if (activeOpportunity.isDemo) {
        setOpportunities((prev) => prev.map((o) => o.id === activeOpportunity.id ? { ...o, proposalDraft: DEMO_PROPOSAL } : o));
        setActiveTab('proposal');
      } else {
        alert(err instanceof Error ? err.message : 'Proposal generation failed.');
      }
    } finally {
      setIsGeneratingProposal(false);
    }
  };

  const handleUpdateProposalSection = (sectionId: string, newContent: string) => {
    if (!activeOpportunity || !activeOpportunity.proposalDraft) return;

    const updatedSections = activeOpportunity.proposalDraft.sections.map((s) =>
      s.id === sectionId ? { ...s, content: newContent } : s
    );

    setOpportunities((prev) =>
      prev.map((o) =>
        o.id === activeOpportunity.id
          ? {
              ...o,
              readinessReview: undefined,
              proposalDraft: {
                ...o.proposalDraft!,
                sections: updatedSections,
                lastUpdated: new Date().toISOString()
              }
            }
          : o
      )
    );
  };

  const handleRegenerateSection = async (sectionId: string, instruction: string) => {
    if (evaluation.enabled) { alert('AI section refinement is disabled during limited evaluation. You can edit fictional text locally.'); return; }
    if (!activeOpportunity || !activeOpportunity.proposalDraft) return;

    setIsGeneratingProposal(true);

    // Call API to refine section
    try {
      const targetSection = activeOpportunity.proposalDraft.sections.find((s) => s.id === sectionId);
      if (!targetSection) return;

      const res = await fetch('/api/generate-proposal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyProfile,
          analysis: activeOpportunity.analysis,
          additionalNotes: `Refine Section '${targetSection.title}': ${instruction}`
        })
      });

      const data = await res.json();
      if (data.success && data.proposalDraft) {
        setOpportunities((prev) =>
          prev.map((o) =>
            o.id === activeOpportunity.id
              ? { ...o, proposalDraft: data.proposalDraft }
              : o
          )
        );
      } else {
        alert(data.error || 'Proposal refinement failed.');
      }
    } catch (err) {
      alert('Proposal refinement failed. Please try again.');
    } finally {
      setIsGeneratingProposal(false);
    }
  };

  const handleUpdatePricingField = (fieldId: string, newValue: number) => {
    if (!activeOpportunity || !activeOpportunity.analysis) return;

    const updatedFields = activeOpportunity.analysis.pricingFields.map((f) =>
      f.id === fieldId ? { ...f, value: newValue, isMissingInput: false } : f
    );

    setOpportunities((prev) =>
      prev.map((o) =>
        o.id === activeOpportunity.id
          ? {
              ...o,
              analysis: {
                ...o.analysis!,
                pricingFields: updatedFields
              }
            }
          : o
      )
    );
  };

  const handleRunReadinessReview = async () => {
    if (!activeOpportunity || !activeOpportunity.analysis || !activeOpportunity.proposalDraft) return;
    if (evaluation.enabled && activeOpportunity.isDemo) { alert("The preloaded walkthrough has a precomputed readiness review. Use the fictional sample workspace for an interactive checklist."); return; }
    if (evaluation.enabled && !canEvaluate) return;

    setIsReviewingReadiness(true);

    try {
      const res = await fetch('/api/readiness-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyProfile: canEvaluate ? SYNTHETIC_TEST_PROFILE : companyProfile,
          analysis: activeOpportunity.analysis,
          proposal: activeOpportunity.proposalDraft
        })
      });

      const data = await res.json();

      if (data.success && data.readinessReview) {
        setOpportunities((prev) =>
          prev.map((o) =>
            o.id === activeOpportunity.id
              ? { ...o, readinessReview: data.readinessReview }
              : o
          )
        );
      } else {
        alert(data.error || 'Readiness review failed.');
      }
    } catch (err) {
      alert('Readiness review failed. Please try again.');
    } finally {
      setIsReviewingReadiness(false);
    }
  };

  const handleDeleteOpportunity = (id: string) => {
    setOpportunities((prev) => prev.filter((o) => o.id !== id));
    if (activeOpportunityId === id) {
      setActiveOpportunityId(opportunities[0]?.id || '');
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 font-sans flex flex-col">
      {/* Top Navbar */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        activeOpportunity={activeOpportunity}
        opportunities={opportunities}
        onSelectOpportunity={(opp) => {
          setActiveOpportunityId(opp.id);
          setActiveTab('dashboard');
        }}
        onLoadDemo={handleLoadDemo}
        onOpenAboutTech={() => setIsAboutTechOpen(true)}
        onNewOpportunity={handleNewOpportunity}
      />

      {evaluation.enabled && <aside className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status">
        <strong>Limited evaluation — fictional data only.</strong> {aiTestMode ?
          `Live AI on the fixed synthetic RFP: up to ${evaluation.accountLimit} actions per AWS account and ${evaluation.globalLimit} shared daily (UTC), subject to provider availability. Readiness review is local. ${evaluation.sampleOnly ? "Custom uploads are disabled. " : ""}` :
          localSampleMode ? `Interactive fixed fictional sample; no external AI. Up to ${evaluation.sampleAccountLimit} sample actions per account and ${evaluation.sampleGlobalLimit} shared daily (UTC). Custom uploads and live AI are disabled. ` :
          "Preloaded walkthrough only; live AI requires an approved test account. Custom uploads are disabled. "}
        Do not submit real bids or enter personal or confidential information. Results require human review.
      </aside>}
      {/* Main Content Area */}
      <main className="flex-1 w-full min-w-0">
        {activeTab === 'landing' && (
          <LandingView
            onAnalyzeClick={handleNewOpportunity}
            onTryDemoClick={handleLoadDemo}
            onOpenAboutTech={() => setIsAboutTechOpen(true)}
            onCompanyProfileClick={() => setActiveTab('company')}
            evaluationMode={evaluation.enabled}
            liveEvaluation={aiTestMode}
            localSampleMode={localSampleMode}
          />
        )}

        {activeTab === 'company' && (
          <CompanyProfileView
            companyProfile={companyProfile}
            onSaveProfile={(prof) => setCompanyProfile(prof)}
          />
        )}

        {activeTab === 'upload' && (
          <OpportunityWorkspaceView
            opportunityTitle={newTitle}
            setOpportunityTitle={setNewTitle}
            solicitationNumber={newSolicitation}
            setSolicitationNumber={setNewSolicitation}
            issuingOrganization={newIssuingOrg}
            setIssuingOrganization={setNewIssuingOrg}
            documents={newDocs}
            setDocuments={setNewDocs}
            onStartAnalysis={handleStartAnalysis}
            aiTestMode={aiTestMode}
            localSampleMode={localSampleMode}
            sampleOnly={evaluation.sampleOnly}
            evaluationMode={evaluation.enabled}
            isAnalyzing={isAnalyzing}
          />
        )}

        {activeTab === 'progress' && (
          <AnalysisProgressView
            documents={newDocs.length > 0 ? newDocs : DEMO_DOCUMENTS}
            isAnalyzing={isAnalyzing}
            onComplete={() => setActiveTab('dashboard')}
          />
        )}

        {activeOpportunity && (
          <>
            {activeTab === 'dashboard' && (
              <DashboardView
                opportunity={activeOpportunity}
                onGenerateProposalClick={() => {
                  if (!activeOpportunity.proposalDraft) {
                    handleGenerateProposal();
                  } else {
                    setActiveTab('proposal');
                  }
                }}
                onNavigateToTab={setActiveTab}
              />
            )}

            {activeTab === 'documents' && (
              <DocumentsView
                documents={activeOpportunity.documents}
                setDocuments={(updater) => {
                  setOpportunities((prev) =>
                    prev.map((o) =>
                      o.id === activeOpportunity.id
                        ? {
                            ...o,
                            documents: typeof updater === 'function' ? updater(o.documents) : updater
                          }
                        : o
                    )
                  );
                }}
              />
            )}

            {activeTab === 'spreadsheet' && (
              <SpreadsheetViewer documents={activeOpportunity.documents} />
            )}

            {activeTab === 'pricing' && activeOpportunity.analysis && (
              <PricingReviewView
                analysis={activeOpportunity.analysis}
                onUpdatePricingField={handleUpdatePricingField}
              />
            )}

            {activeTab === 'amendments' && activeOpportunity.analysis && (
              <AmendmentsConflictsView analysis={activeOpportunity.analysis} />
            )}

            {activeTab === 'compliance' && activeOpportunity.analysis && (
              <ComplianceMatrixView requirements={activeOpportunity.analysis.requirements} />
            )}

            {activeTab === 'bid' && (
              <BidDecisionView
                isDemo={activeOpportunity?.isDemo}
                analysis={activeOpportunity?.analysis}
                onProceedToProposal={() => {
                  if (!activeOpportunity?.proposalDraft) {
                    handleGenerateProposal();
                  } else {
                    setActiveTab('proposal');
                  }
                }}
                isAnalyzing={isAnalyzing}
              />
            )}

            {activeTab === 'proposal' && activeOpportunity.proposalDraft && (
              <ProposalEditorView
                proposal={activeOpportunity.proposalDraft}
                onUpdateSection={handleUpdateProposalSection}
                onRegenerateSection={handleRegenerateSection}
                isGenerating={isGeneratingProposal}
                disableAiRefinement={evaluation.enabled}
              />
            )}

            {activeTab === 'coverage' && activeOpportunity.analysis && (
              <RequirementCoverageView requirements={activeOpportunity.analysis.requirements} />
            )}

            {activeTab === 'readiness' && (
              <ReadinessReviewView
                proposal={activeOpportunity?.proposalDraft}
                readinessReview={activeOpportunity?.readinessReview}
                onRunReadinessReview={handleRunReadinessReview}
                onGenerateProposal={() => {
                  if (!activeOpportunity?.proposalDraft) {
                    handleGenerateProposal();
                  } else {
                    setActiveTab('proposal');
                  }
                }}
                isReviewing={isReviewingReadiness}
              />
            )}

            {activeTab === 'export' && (
              <ExportView opportunity={activeOpportunity} />
            )}
          </>
        )}

        {activeTab === 'history' && (
          <HistoryView
            opportunities={opportunities}
            activeOpportunity={activeOpportunity}
            onSelectOpportunity={(opp) => {
              setActiveOpportunityId(opp.id);
              setActiveTab('dashboard');
            }}
            onDeleteOpportunity={handleDeleteOpportunity}
          />
        )}
      </main>

      {/* About Technology Modal */}
      <AboutTechModal
        isOpen={isAboutTechOpen}
        onClose={() => setIsAboutTechOpen(false)}
      />
    </div>
  );
}
