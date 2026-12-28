import React from 'react';
import { 
  LayoutDashboard, 
  Files, 
  Table, 
  DollarSign, 
  GitCompare, 
  CheckSquare, 
  TrendingUp, 
  PenTool, 
  Map, 
  ShieldCheck, 
  Download, 
  History, 
  Cpu, 
  Building2,
  PlusCircle,
  Play,
  ChevronDown
} from 'lucide-react';
import { Opportunity } from '../types';

export type ActiveTab =
  | 'landing'
  | 'company'
  | 'upload'
  | 'progress'
  | 'dashboard'
  | 'documents'
  | 'spreadsheet'
  | 'pricing'
  | 'amendments'
  | 'compliance'
  | 'bid'
  | 'proposal'
  | 'coverage'
  | 'readiness'
  | 'export'
  | 'history';

type Props = {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  activeOpportunity: Opportunity | null;
  opportunities: Opportunity[];
  onSelectOpportunity: (opp: Opportunity) => void;
  onLoadDemo: () => void;
  onOpenAboutTech: () => void;
  onNewOpportunity: () => void;
};

export const Navbar: React.FC<Props> = ({
  activeTab,
  setActiveTab,
  activeOpportunity,
  opportunities,
  onSelectOpportunity,
  onLoadDemo,
  onOpenAboutTech,
  onNewOpportunity,
}) => {
  const [marketplaceAccount, setMarketplaceAccount] = React.useState(false);
  React.useEffect(() => {
    fetch('/marketplace/session', { credentials: 'same-origin', cache: 'no-store' })
      .then(res => res.ok && res.headers.get('content-type')?.includes('application/json') ? res.json() : null)
      .then(data => setMarketplaceAccount(Boolean(data?.enabled && data?.signedIn)))
      .catch(() => {});
  }, []);

  const tabs = [
    { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
    { id: 'documents', label: 'Documents (' + (activeOpportunity?.documents.length ?? 0) + ')', Icon: Files },
    { id: 'spreadsheet', label: 'Spreadsheets', Icon: Table },
    { id: 'pricing', label: 'Pricing Review', Icon: DollarSign },
    { id: 'amendments', label: 'Amendments & Conflicts', Icon: GitCompare },
    { id: 'compliance', label: 'Compliance Matrix', Icon: CheckSquare },
    { id: 'bid', label: 'Bid Decision', Icon: TrendingUp },
    { id: 'proposal', label: 'Proposal Generator', Icon: PenTool },
    { id: 'coverage', label: 'Traceability', Icon: Map },
    { id: 'readiness', label: 'Readiness Review', Icon: ShieldCheck },
    { id: 'export', label: 'Export', Icon: Download },
    { id: 'history', label: 'History', Icon: History },
  ] as const;
  const activeSection = tabs.find(tab => tab.id === activeTab)?.id ?? '';

  return (
    <header className="bg-slate-900 text-white border-b border-slate-800 md:sticky md:top-0 z-40 shadow-md w-full min-w-0">
      <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-6 py-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <button type="button" className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-teal-400" onClick={() => setActiveTab('landing')} aria-label="BidPilot AI home">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-gradient-to-tr from-teal-500 to-teal-400 flex items-center justify-center font-black text-slate-950 text-xl shadow-lg shadow-teal-500/20">BP</div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-bold text-lg text-white tracking-tight">BidPilot AI</span>
                <span className="text-[10px] font-semibold bg-teal-500/20 text-teal-300 border border-teal-500/30 px-1.5 py-0.5 rounded uppercase tracking-wider">Enterprise</span>
              </div>
              <p className="text-xs text-slate-400 hidden lg:block max-w-[340px]">Government & Enterprise Opportunity Qualification & Draft Proposal Engine</p>
            </div>
          </button>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0 max-w-full">
            {marketplaceAccount && (
              <a href="/marketplace/account" className="px-2.5 py-2 rounded-lg bg-slate-800 border border-slate-700 text-xs text-teal-300 whitespace-nowrap">Account</a>
            )}
            <button type="button" onClick={onLoadDemo} className="flex items-center gap-1.5 px-2.5 py-2 bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs rounded-lg transition shadow-sm whitespace-nowrap" title="Load full pre-configured fictional demo opportunity">
              <Play className="w-3.5 h-3.5 shrink-0 fill-slate-950" /><span>Try Demo</span>
            </button>
            <button type="button" onClick={onNewOpportunity} className="flex items-center gap-1.5 px-2.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium text-xs rounded-lg transition whitespace-nowrap">
              <PlusCircle className="w-3.5 h-3.5 shrink-0 text-teal-400" /><span>New Bid</span>
            </button>
            <button type="button" onClick={() => setActiveTab('company')} aria-current={activeTab === 'company' ? 'page' : undefined} aria-label="Company Profile" className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium transition whitespace-nowrap ${activeTab === 'company' ? 'bg-slate-800 text-teal-300 border border-teal-500/40' : 'bg-slate-800/60 hover:bg-slate-800 text-slate-300'}`}>
              <Building2 className="w-3.5 h-3.5 shrink-0" /><span>Company Profile</span>
            </button>
            <button type="button" onClick={onOpenAboutTech} className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg border border-slate-700 transition" title="About the Technology / Gemini Hackathon" aria-label="About the technology">
              <Cpu className="w-4 h-4 text-teal-400" />
            </button>
          </div>
          {opportunities.length > 0 && (
            <div className="flex items-center gap-2 bg-slate-800 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 min-w-0 max-w-full w-full sm:w-auto sm:max-w-md">
              <label htmlFor="active-opportunity" className="text-slate-400 font-medium shrink-0">Opportunity:</label>
              <select id="active-opportunity" className="min-w-0 flex-1 bg-slate-800 text-white font-medium cursor-pointer truncate w-full focus-visible:outline-teal-400" value={activeOpportunity?.id || ''} onChange={(e) => {
                const opp = opportunities.find((o) => o.id === e.target.value);
                if (opp) onSelectOpportunity(opp);
              }}>
                {opportunities.map((opp) => <option key={opp.id} value={opp.id} className="bg-slate-900 text-white">{opp.title}{opp.isDemo && !opp.title.includes('(DEMO)') ? ' (DEMO)' : ''}</option>)}
              </select>
            </div>
          )}
        </div>
      </div>

      {activeOpportunity && (
        <nav aria-label="Opportunity sections" className="bg-slate-950 border-t border-slate-800 w-full min-w-0">
          {/* A compact native selector on phones; Export is also directly accessible. */}
          <div className="sm:hidden px-3 py-2 flex items-center gap-2 w-full min-w-0">
            <div className="relative flex-1 min-w-0">
              <label htmlFor="opportunity-section" className="sr-only">Opportunity section</label>
              <select id="opportunity-section" value={activeSection} onChange={e => { if (e.target.value) setActiveTab(e.target.value as ActiveTab); }} className="appearance-none w-full min-w-0 bg-slate-800 border border-slate-700 rounded-lg px-3 pr-8 py-2.5 text-xs text-white font-medium truncate focus-visible:outline-teal-400">
                <option value="" disabled>Go to section…</option>
                {tabs.map(tab => <option key={tab.id} value={tab.id}>{tab.label}</option>)}
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            </div>
            <button type="button" onClick={() => setActiveTab('export')} aria-current={activeTab === 'export' ? 'page' : undefined} className={`shrink-0 flex items-center gap-1.5 px-3 py-2.5 rounded-lg text-xs font-semibold border transition focus-visible:outline-teal-400 ${activeTab === 'export' ? 'bg-teal-500/20 text-teal-300 border-teal-400' : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'}`}><Download aria-hidden="true" className="w-4 h-4" />Export</button>
          </div>
          {/* Wrap full navigation into as many rows as needed; never hide items offscreen. */}
          <div className="hidden sm:flex flex-wrap items-center gap-1 max-w-7xl mx-auto px-3 sm:px-4 py-1.5 text-xs font-medium min-w-0">
            {tabs.map(({ id, label, Icon }) => (
              <button key={id} type="button" onClick={() => setActiveTab(id)} aria-current={activeTab === id ? 'page' : undefined} className={`shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-md whitespace-nowrap transition border-b-2 focus-visible:outline-2 focus-visible:outline-teal-400 ${activeTab === id ? 'bg-teal-500/20 text-teal-300 font-semibold border-teal-400' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900 border-transparent'}`}>
                <Icon aria-hidden="true" className={`w-3.5 h-3.5 shrink-0 ${id === 'proposal' ? 'text-teal-400' : id === 'readiness' ? 'text-emerald-400' : ''}`} />
                <span>{label}</span>
                {id === 'amendments' && !!activeOpportunity.analysis?.amendments.length && <span aria-label="Amendments detected" className="w-2 h-2 rounded-full bg-amber-400" />}
              </button>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
};
