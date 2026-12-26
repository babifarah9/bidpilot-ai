import type { OpportunityDocument } from '../types';

const placeholder = /^\[(?:Uploaded document:|Document |PDF Document Stream|PDF File\]|Word Document|Spreadsheet File)/i;

export function isDocumentReady(doc: OpportunityDocument): boolean {
  return Boolean(doc && doc.processingStatus === 'COMPLETED' && !doc.isScanned &&
    ((typeof doc.textContent === 'string' && doc.textContent.trim() !== '' && !placeholder.test(doc.textContent.trim())) ||
      (Array.isArray(doc.sheetsData) && doc.sheetsData.length > 0)));
}

/** Only an explicit, substantive parse response can complete an upload. */
export function documentParseUpdate(response: any, fileType: string): Partial<OpportunityDocument> {
  if (response?.success !== true || typeof response.textContent !== 'string') {
    throw new Error('The server did not confirm document extraction.');
  }
  const validCount = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n > 0;
  if (fileType === 'pdf' && !validCount(response.pageCount)) throw new Error('The server did not report a valid PDF page count.');
  if (['xlsx', 'xls', 'csv'].includes(fileType) && (!validCount(response.sheetCount) ||
    !Array.isArray(response.sheetsData) || response.sheetsData.length !== response.sheetCount)) {
    throw new Error('The server did not confirm extraction of every worksheet.');
  }
  if (!response.textContent.trim() || placeholder.test(response.textContent.trim())) {
    throw new Error('The server did not return extracted document content.');
  }
  const scanned = response.isScanned === true;
  return {
    pageCount: validCount(response.pageCount) ? response.pageCount : undefined,
    sheetCount: validCount(response.sheetCount) ? response.sheetCount : undefined,
    sheetsData: response.sheetsData,
    textContent: response.textContent,
    isScanned: scanned,
    processingStatus: scanned ? 'SCAN_DETECTED' : 'COMPLETED',
    processingError: scanned ? 'One or more PDF pages contain no extractable text. Provide a text-searchable PDF (OCR) or remove blank pages.' : undefined
  };
}
