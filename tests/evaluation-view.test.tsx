import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OpportunityWorkspaceView } from '../src/components/views/OpportunityWorkspaceView';
import { LandingView } from '../src/components/views/LandingView';
const noop=()=>{};
const common={opportunityTitle:'',setOpportunityTitle:noop,solicitationNumber:'',setSolicitationNumber:noop,
  issuingOrganization:'',setIssuingOrganization:noop,documents:[],setDocuments:noop,onStartAnalysis:noop,isAnalyzing:false};
test('external evaluation view has a fictional sample and no file upload control',()=>{
  const html=renderToStaticMarkup(<OpportunityWorkspaceView {...common} aiTestMode sampleOnly evaluationMode/>);
  assert.match(html,/Load Synthetic Test Package/);
  assert.match(html,/Custom uploads are disabled/);
  assert.doesNotMatch(html,/type="file"|Upload Files|browse computer/);
  assert.match(html,/Start AI Analysis/);
});
test('external walkthrough without invitation clearly disables live analysis',()=>{
  const html=renderToStaticMarkup(<OpportunityWorkspaceView {...common} sampleOnly evaluationMode/>);
  assert.match(html,/Live AI requires an approved test account/);
  assert.match(html,/<button[^>]*disabled=""[^>]*>[\s\S]*?Start AI Analysis/);
  const landing=renderToStaticMarkup(<LandingView onAnalyzeClick={noop} onTryDemoClick={noop} onOpenAboutTech={noop}
    onCompanyProfileClick={noop} evaluationMode/>);
  assert.match(landing,/Approved evaluators can run live Gemini/);
  assert.doesNotMatch(landing,/zero invented credentials|30\+/);
});
test('local sample view labels the action and hides customer upload controls',()=>{
  const html=renderToStaticMarkup(<OpportunityWorkspaceView {...common} localSampleMode sampleOnly evaluationMode/>);
  assert.match(html,/Run Sample Assessment/);
  assert.match(html,/No external AI requests/);
  assert.doesNotMatch(html,/type="file"|Upload Files|Start AI Analysis/);
  const landing=renderToStaticMarkup(<LandingView onAnalyzeClick={noop} onTryDemoClick={noop} onOpenAboutTech={noop} onCompanyProfileClick={noop} evaluationMode localSampleMode/>);
  assert.match(landing,/Run Interactive Sample/);
  assert.match(landing,/without external AI or custom uploads/);
});
