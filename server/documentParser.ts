import * as XLSX from 'xlsx';
import { PDFParse } from 'pdf-parse';
import mammoth from 'mammoth';

export type ParsedDocumentContent = {
  text: string;
  pageCount?: number;
  sheetCount?: number;
  sheetsData?: Array<{
    sheetName: string;
    rows: Array<Array<string | number>>;
    headers: string[];
  }>;
  isScanned?: boolean;
};

/** Safe, actionable errors that can be returned to the browser without document content. */
export class DocumentParseError extends Error {
  constructor(message: string, public readonly status: number = 422) {
    super(message);
  }
}

const PARSE_TIMEOUT_MS = 25_000;

export async function withParseTimeout<T>(operation: Promise<T>, timeoutMs = PARSE_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DocumentParseError(
          'Document extraction timed out. Remove the file and retry, or split it into smaller files.', 504
        )), timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function requireText(text: string, maxLength: number): string {
  if (!text.trim()) throw new DocumentParseError('No extractable text was found. Use a text-searchable document.');
  if (text.length > maxLength) throw new DocumentParseError('Document exceeds the extraction text limit. Split it into smaller files to avoid losing content.');
  return text;
}

export async function parseDocumentBuffer(buffer: Buffer, filename: string): Promise<ParsedDocumentContent> {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (!buffer.length) throw new DocumentParseError('The uploaded file is empty.');
  try {
    if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') return parseSpreadsheetBuffer(buffer, ext);
    if (ext === 'pdf') return await parsePdfBuffer(buffer);
    if (ext === 'docx') return await parseWordBuffer(buffer);
    throw new DocumentParseError('Unsupported document format.', 400);
  } catch (error) {
    if (error instanceof DocumentParseError) throw error;
    // Avoid leaking contents, filenames, library internals or error metadata.
    throw new DocumentParseError('Document extraction failed. Check that the file opens and is not damaged or password-protected.');
  }
}

function parseSpreadsheetBuffer(buffer: Buffer, ext: string): ParsedDocumentContent {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellFormula: false, cellHTML: false, dense: true });
  const sheetCount = workbook.SheetNames.length;
  if (!sheetCount) throw new DocumentParseError('No worksheets were found.');
  if (sheetCount > 10) throw new DocumentParseError('Workbooks are limited to 10 sheets per file. Split the workbook to extract all sheets.');
  const sheetsData: NonNullable<ParsedDocumentContent['sheetsData']> = [];
  let combinedText = `Spreadsheet Document (${ext.toUpperCase()})\nSheet Count: ${sheetCount}\n\n`;
  let hasContent = false;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const range = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']) : null;
    if (range && range.e.r - range.s.r > 100) {
      throw new DocumentParseError('Worksheets are limited to 100 data rows plus a header. Split the workbook to extract all rows.');
    }
    const jsonData = XLSX.utils.sheet_to_json<(string | number)[]>(sheet, { header: 1, blankrows: true });
    const headers = (jsonData[0] || []).map(h => String(h ?? ''));
    const rows = jsonData.slice(1);
    hasContent ||= jsonData.some(row => row.some(cell => cell !== undefined && cell !== null && String(cell).trim() !== ''));
    const firstRow = (range?.s.r ?? 0) + 1;
    sheetsData.push({ sheetName, headers, rows });
    combinedText += `--- Sheet: ${sheetName} ---\nHeader (row ${firstRow}): ${headers.join(' | ')}\n`;
    rows.forEach((row, idx) => { combinedText += `Row ${firstRow + idx + 1}: ${row.join(' | ')}\n`; });
    combinedText += '\n';
    if (combinedText.length > 50_000) throw new DocumentParseError('Workbook exceeds the extraction text limit. Split it into smaller files.');
  }
  if (!hasContent) throw new DocumentParseError('No data was found in the workbook.');
  return { text: combinedText, sheetCount, sheetsData };
}

async function parsePdfBuffer(buffer: Buffer): Promise<ParsedDocumentContent> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await withParseTimeout(parser.getText());
    if (!Number.isInteger(result.total) || result.total < 1 || result.pages.length !== result.total) {
      throw new DocumentParseError('Not all PDF pages could be extracted. Check the file and retry.');
    }
    // Never substitute a file-size estimate for a real PDF page count.
    const isScanned = result.pages.some(page => !page.text.trim());
    const text = result.pages.map(page => `[Page ${page.num}]\n${page.text}`).join('\n\n');
    if (isScanned) {
      // Return true page count; the UI must flag this document as needing OCR,
      // not mark it as successfully extracted.
      return { text: text.slice(0, 100_000), pageCount: result.total, isScanned: true };
    }
    return { text: requireText(text, 100_000), pageCount: result.total, isScanned: false };
  } finally {
    try { await parser.destroy(); } catch { /* cleanup must not hide the extraction result */ }
  }
}

async function parseWordBuffer(buffer: Buffer): Promise<ParsedDocumentContent> {
  const result = await withParseTimeout(mammoth.extractRawText({ buffer }));
  // DOCX page count is layout-dependent; no estimated page count is reported.
  return { text: requireText(result.value || '', 100_000) };
}
