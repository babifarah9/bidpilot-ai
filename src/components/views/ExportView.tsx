import React, { useState } from 'react';
import { Opportunity } from '../../types';
import { Download, FileText, CheckSquare, Printer, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';
import { proposalBlocks, briefBlocks, makeDocx, makePdf, makeCsv, makeXlsx, hasProposal, exportStem } from '../../utils/exportPackage';

import { inlineSpans } from '../../utils/exportLayout';

type Props = { opportunity: Opportunity };
type Format='pdf'|'docx'|'xlsx'|'csv'|'brief';

function startDownload(bytes:Uint8Array, mime:string, filename:string) {
  const blob=new Blob([new Uint8Array(bytes).buffer],{type:mime});
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement('a');
  anchor.href=url;anchor.download=filename;document.body.appendChild(anchor);
  try{anchor.click();}finally{anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
}

export const ExportView: React.FC<Props> = ({ opportunity }) => {
  const [status,setStatus]=useState<string|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [busy,setBusy]=useState<Format|null>(null);
  const draftReady=hasProposal(opportunity);
  const matrixReady=!!opportunity.analysis?.requirements.length;
  const stem=exportStem(opportunity);

  const handleDownload=async(format:Format)=>{
    if(busy)return;
    setError(null);setStatus(null);setBusy(format);
    try{
      let bytes:Uint8Array,mime:string,filename:string;
      switch(format){
        case 'pdf':
          bytes=await makePdf(proposalBlocks(opportunity));mime='application/pdf';filename=stem+'_Draft.pdf';break;
        case 'docx':
          bytes=await makeDocx(proposalBlocks(opportunity));mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';filename=stem+'_Draft.docx';break;
        case 'xlsx':
          bytes=await makeXlsx(opportunity);mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';filename=stem+'_Compliance.xlsx';break;
        case 'csv':
          bytes=makeCsv(opportunity);mime='text/csv;charset=utf-8';filename=stem+'_Compliance.csv';break;
        case 'brief':
          bytes=await makePdf(briefBlocks(opportunity));mime='application/pdf';filename=stem+'_Readiness_Brief.pdf';break;
      }
      if(!bytes.length)throw new Error('Export was empty.');
      startDownload(bytes,mime,filename);
      setStatus('Download started: '+filename);
    }catch(e){
      const message=e instanceof Error?e.message:'';
      setError(/WinAnsi|cannot encode|unicode/i.test(message)
        ?'This PDF font cannot represent some characters. Use Print / Save PDF for the proposal or download the editable Word draft.'
        :'Unable to create this export. Check the input and try again.');
    }finally{setBusy(null);}
  };

  // Separate print document containing the draft, never the application controls.
  // Use textContent, not HTML interpolation, so imported source text cannot inject markup.
  const handlePrint=()=>{
    setError(null);
    if(!draftReady)return;
    const w=window.open('','_blank');
    if(!w){setError('Print window blocked. Allow pop-ups and retry, or use Download Proposal PDF.');return;}
    try{
      w.opener=null;
      const doc=w.document;doc.title=stem+'_Draft';
      const style=doc.createElement('style');
      style.textContent='body{font:14px/1.55 system-ui,sans-serif;color:#15243d;max-width:800px;margin:32px auto;padding:24px}h1{font-size:28px}h2{font-size:19px;break-after:avoid;margin-top:24px}h3{font-size:16px;break-after:avoid}p{white-space:pre-wrap;overflow-wrap:anywhere}.warning{display:block;color:#9c2c24;font-weight:bold;margin:16px 0}.citation{font-size:12px;color:#526477}table{width:100%;border-collapse:collapse;table-layout:fixed;margin:12px 0}td,th{border:1px solid #cfd9e3;padding:6px;text-align:left;overflow-wrap:anywhere;vertical-align:top;font-size:12px}th{background:#182d49;color:white}thead{display:table-header-group}tr{break-inside:avoid}.list{margin:4px 0; padding-left:20px;text-indent:-16px}button{padding:10px 16px;cursor:pointer}@media print{button{display:none}body{margin:0;padding:0}h2,h3{break-after:avoid}}@page{margin:18mm}';
      doc.head.appendChild(style);
      const button=doc.createElement('button');button.textContent='Print / Save PDF';button.addEventListener('click',()=>w.print());doc.body.appendChild(button);
      const appendInline=(node:HTMLElement,value:string)=>{
        for(const span of inlineSpans(value)){
          const child=doc.createElement(span.bold?'b':span.italic?'i':'span');
          child.textContent=span.text;node.appendChild(child);
        }
      };
      for(const block of proposalBlocks(opportunity)){
        if(block.kind==='table'){
          const table=doc.createElement('table'),head=doc.createElement('thead'),body=doc.createElement('tbody');
          for(const [i,row] of block.rows.entries()){
            const tr=doc.createElement('tr');
            for(const value of row){const cell=doc.createElement(i===0?'th':'td');appendInline(cell,value);tr.appendChild(cell);}
            (i===0?head:body).appendChild(tr);
          }table.append(head,body);doc.body.appendChild(table);continue;
        }
        const node=doc.createElement(block.kind==='title'?'h1':block.kind==='heading'?'h2':block.kind==='subheading'?'h3':'p');
        if(block.kind==='warning'||block.kind==='citation'||block.kind==='list')node.className=block.kind;
        if(block.kind==='list'){node.style.marginLeft=block.depth*18+'px';node.append(doc.createTextNode(block.marker+' '));}
        appendInline(node,block.text);doc.body.appendChild(node);
      }
      w.focus();
      setStatus('Opened printable draft. Select Print / Save PDF in the new tab.');
    }catch{w.close();setError('Unable to open the printable draft.');}
  };

  const base='w-full py-2.5 text-xs rounded-xl font-semibold transition flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed';
  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Export & Draft Package</h1>
          <p className="text-sm text-slate-600 mt-1">Download draft documents with source citations and unresolved requirements. Human validation is required before submission.</p>
        </div>
        <button onClick={handlePrint} disabled={!draftReady||!!busy} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs rounded-xl flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"><Printer className="w-4 h-4"/><span>Print / Save PDF</span></button>
      </div>
      {status&&<div role="status" className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-bold flex items-center gap-2"><CheckCircle2 className="w-4 h-4"/><span>{status}</span></div>}
      {error&&<div role="alert" className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-900 text-sm flex items-center gap-2"><AlertCircle className="w-5 h-5"/>{error}</div>}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4 flex flex-col justify-between">
          <div><div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mb-4"><FileText className="w-5 h-5"/></div>
            <h3 className="text-lg font-bold text-slate-900">Full Proposal Draft</h3><p className="text-xs text-slate-600 mt-1">All draft sections, citations, pricing narrative, risk register, timeline and available readiness findings.</p></div>
          <div className="space-y-2 pt-4">
            <button disabled={!draftReady||!!busy} onClick={()=>handleDownload('pdf')} className={base+' bg-teal-500 hover:bg-teal-400 text-slate-950'}><Download className="w-4 h-4"/>{busy==='pdf'?'Creating PDF…':'Download Proposal PDF'}</button>
            <button disabled={!draftReady||!!busy} onClick={()=>handleDownload('docx')} className={base+' bg-slate-100 hover:bg-slate-200 text-slate-800'}>{busy==='docx'?'Creating Word file…':'Download Editable Word (.docx)'}</button>
            {!draftReady&&<p className="text-xs text-slate-500">Generate a proposal first.</p>}
          </div>
        </div>
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4 flex flex-col justify-between">
          <div><div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center mb-4"><CheckSquare className="w-5 h-5"/></div><h3 className="text-lg font-bold text-slate-900">Compliance Matrix</h3><p className="text-xs text-slate-600 mt-1">Requirement-by-requirement evidence, status, gaps and source citations.</p></div>
          <div className="space-y-2 pt-4">
            <button disabled={!matrixReady||!!busy} onClick={()=>handleDownload('xlsx')} className={base+' bg-indigo-600 hover:bg-indigo-500 text-white'}><Download className="w-4 h-4"/>{busy==='xlsx'?'Creating Excel file…':'Download Excel (.xlsx)'}</button>
            <button disabled={!matrixReady||!!busy} onClick={()=>handleDownload('csv')} className={base+' bg-slate-100 hover:bg-slate-200 text-slate-800'}>{busy==='csv'?'Creating CSV…':'Download CSV Matrix'}</button>
            {!matrixReady&&<p className="text-xs text-slate-500">Analyze an opportunity first.</p>}
          </div>
        </div>
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4 flex flex-col justify-between">
          <div><div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center mb-4"><Sparkles className="w-5 h-5"/></div><h3 className="text-lg font-bold text-slate-900">Bid Readiness Brief</h3><p className="text-xs text-slate-600 mt-1">Executive qualification summary, fit score, disqualification risks and available review findings.</p></div>
          <button disabled={!opportunity.analysis||!!busy} onClick={()=>handleDownload('brief')} className={base+' bg-slate-900 hover:bg-slate-800 text-white'}><Download className="w-4 h-4"/>{busy==='brief'?'Creating brief…':'Download Executive Brief (PDF)'}</button>
        </div>
      </div>
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
        <h3 className="text-base font-bold text-slate-900 mb-3">Draft Package Manifest</h3>
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-2 text-slate-700">
          <div><strong>Opportunity:</strong> {opportunity.title} ({opportunity.solicitationNumber})</div>
          <div><strong>{opportunity.isDemo?'Historical demo recommendation:':'Bid recommendation:'}</strong> {opportunity.analysis?.bidRecommendation??'Not evaluated'}</div>
          <div><strong>Source documents:</strong> {opportunity.documents.length}</div>
          <div><strong>Draft sections:</strong> {(opportunity.proposalDraft??opportunity.proposal)?.sections.length??0}</div>
          <div><strong>Compliance requirements:</strong> {opportunity.analysis?.requirements.length??0}</div>
          <div><strong>Readiness:</strong> {opportunity.readinessReview ? opportunity.readinessReview.overallScore+'/100 — review findings included' : 'Not evaluated'}</div>
        </div>
      </div>
    </div>
  );
};
