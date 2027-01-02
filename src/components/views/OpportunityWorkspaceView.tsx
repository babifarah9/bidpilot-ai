import React, { useState, useRef } from 'react';
import { OpportunityDocument, DocumentType } from '../../types';
import { documentParseUpdate, isDocumentReady } from '../../utils/documentProcessing';
import { 
  Upload, 
  FileText, 
  FileSpreadsheet, 
  File, 
  Trash2, 
  RefreshCw, 
  Sparkles, 
  AlertCircle, 
  CheckCircle2, 
  Layers, 
  Plus, 
  ArrowRight,
  Info,
  Loader2
} from 'lucide-react';

import { DEMO_DOCUMENTS } from '../../data/demoData';
import { syntheticTestInput } from '../../utils/syntheticAiTest';

type Props = {
  opportunityTitle: string;
  setOpportunityTitle: (title: string) => void;
  solicitationNumber: string;
  setSolicitationNumber: (num: string) => void;
  issuingOrganization: string;
  setIssuingOrganization: (org: string) => void;
  documents: OpportunityDocument[];
  setDocuments: React.Dispatch<React.SetStateAction<OpportunityDocument[]>>;
  onStartAnalysis: (docs: OpportunityDocument[]) => void;
  isAnalyzing: boolean;
  aiTestMode?: boolean;
  localSampleMode?: boolean;
  sampleOnly?: boolean;
  evaluationMode?: boolean;
};

const DOCUMENT_TYPES: DocumentType[] = [
  'Main Solicitation',
  'RFP',
  'RFQ',
  'Grant Notice',
  'Tender',
  'Amendment',
  'Addendum',
  'Questions and Answers',
  'Statement of Work',
  'Statement of Objectives',
  'Performance Work Statement',
  'Technical Appendix',
  'Pricing Document',
  'Pricing Schedule',
  'Cost Workbook',
  'Bill of Quantities',
  'Compliance Matrix',
  'Staffing Plan',
  'Deliverables Schedule',
  'Evaluation Worksheet',
  'Financial Template',
  'Required Form',
  'Contract Terms',
  'Security Requirements',
  'Evaluation Criteria',
  'Submission Instructions',
  'Certifications',
  'Other'
];

export const OpportunityWorkspaceView: React.FC<Props> = ({
  opportunityTitle,
  setOpportunityTitle,
  solicitationNumber,
  setSolicitationNumber,
  issuingOrganization,
  setIssuingOrganization,
  documents,
  setDocuments,
  onStartAnalysis,
  isAnalyzing,
  aiTestMode = false, localSampleMode = false, sampleOnly = false, evaluationMode = false
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploading = useRef(false);
  const [isUploading, setIsUploading] = useState(false);
  const hasUnreadyDocuments = documents.some(doc => !isDocumentReady(doc));

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const handleFileSelect = async (files: FileList | null) => {
    if (sampleOnly || !files || files.length === 0 || uploading.current) return;
    setUploadError(null);

    const allowedExtensions = ['pdf', 'docx', 'xlsx', 'xls', 'csv'];
    const selectedFiles = Array.from(files);
    const validBatch: { file: File; ext: string; id: string; initialClass: DocumentType }[] = [];
    const invalidNames: string[] = [];

    for (const file of selectedFiles) {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (!allowedExtensions.includes(ext)) {
        invalidNames.push(file.name);
      } else {
        let initialClass: DocumentType = 'Main Solicitation';
        const nameUpper = file.name.toUpperCase();
        if (nameUpper.includes('AMENDMENT') || nameUpper.includes('ADDENDUM')) initialClass = 'Amendment';
        else if (nameUpper.includes('SOW') || nameUpper.includes('STATEMENT_OF_WORK')) initialClass = 'Statement of Work';
        else if (nameUpper.includes('PRICING') || nameUpper.includes('COST') || nameUpper.includes('SCHEDULE') || nameUpper.includes('RATES')) initialClass = 'Pricing Schedule';
        else if (nameUpper.includes('COMPLIANCE') || nameUpper.includes('MATRIX')) initialClass = 'Compliance Matrix';
        else if (nameUpper.includes('RFP')) initialClass = 'RFP';
        else if (nameUpper.includes('RFQ')) initialClass = 'RFQ';

        validBatch.push({
          file,
          ext,
          id: `doc-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
          initialClass
        });
      }
    }

    if (invalidNames.length > 0) {
      setUploadError(`Skipped ${invalidNames.length} unsupported file(s): ${invalidNames.join(', ')}. Supported formats: PDF, Word, Excel, CSV.`);
    }

    if (validBatch.length === 0) return;

    // Process one file at a time to avoid memory spikes on the free instance.
    uploading.current = true;
    setIsUploading(true);

    // Instantly display all selected valid files in the queue as 'PROCESSING'
    const pendingDocs: OpportunityDocument[] = validBatch.map(({ file, ext, id, initialClass }) => ({
      id,
      filename: file.name,
      fileType: ext as any,
      classification: initialClass,
      fileSize: file.size,
      uploadDate: new Date().toISOString().split('T')[0],
      processingStatus: 'PROCESSING',
      priority: initialClass === 'Amendment' || initialClass === 'RFP' ? 'HIGH' : 'MEDIUM',
      version: 'v1.0'
    }));

    setDocuments((prev) => [...prev, ...pendingDocs]);

    // Reset file input value so re-selecting same files works
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }

    try {
      for (const { file, id, ext } of validBatch) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const controller = new AbortController();
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const result = String(reader.result ?? '');
              resolve(result.split(',')[1] || '');
            };
            reader.onerror = () => reject(new Error('Failed to read file.'));
            reader.readAsDataURL(file);
          });
          // Free hosting can need time to wake up. Wait for an actual result.
          timer = setTimeout(() => controller.abort(), 90_000);
          const res = await fetch('/api/parse-document', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: file.name, fileBase64: base64 }),
            signal: controller.signal
          });
          const parsed = await res.json().catch(() => null);
          if (!res.ok) {
            const fallback = res.status === 413 ? 'File is too large for this service.' : 'Document extraction failed. Please retry.';
            throw new Error(typeof parsed?.error === 'string' ? parsed.error : fallback);
          }
          const update = documentParseUpdate(parsed, ext);
          setDocuments(prev => prev.map(doc => doc.id === id ? { ...doc, ...update } : doc));
        } catch (err) {
          const message = controller.signal.aborted
            ? 'Document extraction timed out. Remove this file and retry.'
            : err instanceof Error ? err.message : 'Document extraction failed. Please retry.';
          setDocuments(prev => prev.map(doc => doc.id === id ? {
            ...doc,
            pageCount: undefined,
            sheetCount: undefined,
            sheetsData: undefined,
            textContent: undefined,
            processingError: message,
            processingStatus: 'FAILED'
          } : doc));
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
    } finally {
      uploading.current = false;
      setIsUploading(false);
    }
  };

  const handleRemoveDoc = (id: string) => {
    setDocuments((prev) => prev.filter((d) => d.id !== id));
  };

  const handleReclassify = (id: string, newClass: DocumentType) => {
    setDocuments((prev) =>
      prev.map((d) => (d.id === id ? { ...d, classification: newClass } : d))
    );
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      {localSampleMode && <div className="mb-5 rounded-xl border border-teal-300 bg-teal-50 p-4 text-sm text-teal-950" role="status"><strong>Interactive fictional sample.</strong> Run the fixed assessment, proposal template and local readiness checklist. No external AI requests. Custom uploads are disabled.</div>}
      {aiTestMode && (
        <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" role="status">
          <strong>Limited Gemini evaluation.</strong> {sampleOnly ? "Load the built-in fictional test package. Custom uploads are disabled." : "Upload the original synthetic TEST-2027-001 PDF or load the fixed, pre-extracted fictional test package."} Analysis and proposal generation use only fixed fictional source data; the readiness checklist runs locally. Custom-section AI refinement is disabled.
        </div>
      )}
      {/* Title Header */}
      <div className="mb-8">
        <div className="flex items-center gap-2 text-teal-700 text-xs font-semibold uppercase tracking-wider mb-1">
          <Layers className="w-4 h-4" />
          <span>Opportunity Workspace</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">Multi-Document Procurement Package</h1>
        <p className="text-sm text-slate-600 mt-1">
          {sampleOnly ? "Explore the provided fictional procurement package. No real documents or company information are required." : "Upload all RFPs, RFQs, SOWs, amendments, pricing workbooks, and compliance attachments. BidPilot AI analyzes all files together."}
        </p>
      </div>

      {/* Opportunity Details Form */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm mb-8 space-y-4">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <span>Opportunity Details</span>
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Opportunity Title *
            </label>
            <input
              type="text"
              required
              disabled={sampleOnly}
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              placeholder="e.g. Enterprise Cloud Modernization"
              value={opportunityTitle}
              onChange={(e) => setOpportunityTitle(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Solicitation Number
            </label>
            <input
              type="text"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              disabled={sampleOnly}
              placeholder="e.g. VA-26-00412"
              value={solicitationNumber}
              onChange={(e) => setSolicitationNumber(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Issuing Organization
            </label>
            <input
              type="text"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              disabled={sampleOnly}
              placeholder="e.g. Department of Veterans Affairs"
              value={issuingOrganization}
              onChange={(e) => setIssuingOrganization(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Multi-File Drag & Drop Uploader */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm mb-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">{sampleOnly ? "Fictional Procurement Package" : "Upload Procurement Documents"}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {sampleOnly ? "Built-in sample only; custom file uploads disabled." : <><span className="font-semibold text-teal-700">Supported files:</span> PDF (.pdf), Word (.docx), Excel (.xlsx, .xls), CSV (.csv)</>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!sampleOnly && <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs rounded-xl shadow-sm transition flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Files</span>
            </button>}
            <button
              type="button"
              onClick={() => {
                
                if (aiTestMode || localSampleMode) {
                  const sample=syntheticTestInput();
                  setOpportunityTitle(sample.title);
                  setSolicitationNumber(sample.solicitationNumber);
                  setIssuingOrganization(sample.issuingOrganization);
                  setDocuments(sample.documents);
                } else setDocuments(DEMO_DOCUMENTS);
              }}
              disabled={isUploading}
              className="px-3.5 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold text-xs rounded-xl border border-teal-200 transition flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-teal-600" />
              <span>{aiTestMode || localSampleMode ? "Load Synthetic Test Package" : "Load Sample RFP Package"}</span>
            </button>
          </div>
        </div>

        {uploadError && (
          <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}

        {/* Drop Zone */}
        {!sampleOnly && <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFileSelect(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition ${
            isDragging
              ? 'border-teal-500 bg-teal-50/50'
              : 'border-slate-300 hover:border-slate-400 bg-slate-50/50 hover:bg-slate-50'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.xlsx,.xls,.csv"
            className="hidden"
            disabled={isUploading}
            onChange={(e) => handleFileSelect(e.target.files)}
          />

          <div className="w-12 h-12 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center mx-auto mb-3">
            <Upload className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-slate-900">
            Drag & drop opportunity files here, or <span className="text-teal-600 underline">browse computer</span>
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Multiple file selection supported. Select all RFP, SOW, Amendment, and Pricing files together.
          </p>
        </div>}
      </div>

      {/* Uploaded Files Table */}
      {documents.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mb-8">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <span>Opportunity Package Queue</span>
              <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 font-bold text-xs">
                {documents.length} File{documents.length > 1 ? 's' : ''}
              </span>
            </h3>
            <p className="text-xs text-slate-500">Classify files accurately for optimal requirement extraction</p>
          </div>

          <div className="divide-y divide-slate-200 overflow-x-auto">
            {documents.map((doc) => (
              <div key={doc.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/80 transition">
                <div className="flex items-start gap-3">
                  <div className={`p-2.5 rounded-xl shrink-0 ${
                    doc.fileType === 'pdf' ? 'bg-rose-50 text-rose-600' :
                    doc.fileType === 'docx' ? 'bg-blue-50 text-blue-600' :
                    'bg-emerald-50 text-emerald-600'
                  }`}>
                    {doc.fileType === 'xlsx' || doc.fileType === 'xls' || doc.fileType === 'csv' ? (
                      <FileSpreadsheet className="w-5 h-5" />
                    ) : (
                      <FileText className="w-5 h-5" />
                    )}
                  </div>

                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 text-sm">{doc.filename}</span>
                      {doc.isScanned && (
                        <span className="text-[10px] bg-amber-100 text-amber-800 font-medium px-1.5 py-0.5 rounded">
                          Scanned PDF
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 mt-1">
                      <span>Size: {formatFileSize(doc.fileSize)}</span>
                      {doc.pageCount && <span>• {doc.pageCount} Pages</span>}
                      {doc.sheetCount && <span>• {doc.sheetCount} Sheets</span>}
                      <span>• Format: {doc.fileType.toUpperCase()}</span>
                      <span className="flex items-center gap-1">
                        •
                        <span className={`font-semibold px-2 py-0.5 rounded text-[10px] uppercase tracking-wide inline-flex items-center gap-1 ${
                          doc.processingStatus === 'COMPLETED' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                          doc.processingStatus === 'PROCESSING' ? 'bg-blue-50 text-blue-700 border border-blue-200 animate-pulse' :
                          'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}>
                          {doc.processingStatus === 'PROCESSING' && <Loader2 className="w-3 h-3 animate-spin shrink-0 text-blue-600" />}
                          {doc.processingStatus === 'PROCESSING' ? 'PARSING...' : doc.processingStatus === 'SCAN_DETECTED' ? 'OCR REQUIRED' : doc.processingStatus}
                        </span>
                      </span>
                    </div>
                    {doc.processingError && (
                      <p className="mt-2 text-xs text-rose-700" role="status">{doc.processingError}</p>
                    )}
                    {doc.processingStatus === 'COMPLETED' && doc.textContent && (
                      <details className="mt-2 text-xs text-slate-700">
                        <summary className="cursor-pointer font-medium text-teal-700">Inspect extracted text</summary>
                        <pre className="mt-2 p-2 max-h-60 max-w-lg overflow-auto whitespace-pre-wrap break-words bg-slate-50 border border-slate-200 rounded">{doc.textContent}</pre>
                      </details>
                    )}
                  </div>
                </div>

                {/* Right Controls */}
                <div className="flex items-center gap-3 shrink-0">
                  {/* Reclassify Dropdown */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-slate-400 hidden lg:inline">Type:</span>
                    <select
                      className="bg-slate-100 text-slate-800 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-1 focus:ring-teal-500 cursor-pointer"
                      value={doc.classification}
                      onChange={(e) => handleReclassify(doc.id, e.target.value as DocumentType)}
                    >
                      {DOCUMENT_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveDoc(doc.id)}
                    disabled={isUploading}
                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                    title="Remove file"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Start Analysis Button */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-slate-900 p-6 rounded-2xl text-white">
        <div>
          <h3 className="font-bold text-base">{isUploading ? "Extracting documents" : hasUnreadyDocuments ? "Document extraction needs attention" : "Ready for Package Reconciliation & Fit Evaluation"}</h3>
          <p className="text-xs text-slate-400 mt-1">
            {evaluationMode && !aiTestMode && !localSampleMode ? 'Live AI requires an approved test account. Use Try Demo to explore preloaded results.' : hasUnreadyDocuments ? 'Wait for extraction to finish, or remove and replace failed or scanned documents.' : documents.length > 0
              ? `${documents.length} document(s) extracted and ready for ${localSampleMode ? "sample assessment" : "AI analysis"}.`
              : 'No files uploaded yet? Load a sample package to evaluate.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (isUploading || hasUnreadyDocuments) return;
            const docs = documents.length ? documents : aiTestMode || localSampleMode ? syntheticTestInput().documents : DEMO_DOCUMENTS;
            if (!documents.length) setDocuments(docs);
            onStartAnalysis(docs);
          }}
          disabled={isAnalyzing || isUploading || hasUnreadyDocuments || (evaluationMode && !aiTestMode && !localSampleMode)}
          className="px-8 py-3.5 bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-base rounded-xl transition flex items-center gap-2.5 shadow-lg shadow-teal-500/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0 w-full sm:w-auto justify-center"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Analyzing Package...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-5 h-5" />
              <span>{localSampleMode ? "Run Sample Assessment" : "Start AI Analysis"} {documents.length === 0 ? '(With Sample Package)' : ''}</span>
              <ArrowRight className="w-5 h-5" />
            </>
          )}
        </button>
      </div>
    </div>
  );
};
