import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { Document, Packer, Paragraph } from 'docx';
import { parseDocumentBuffer, DocumentParseError, withParseTimeout } from '../server/documentParser.ts';
import { documentParseUpdate, isDocumentReady } from '../src/utils/documentProcessing.ts';
import type { OpportunityDocument } from '../src/types';
import { isSyntheticTestPackage, syntheticTestInput } from '../src/utils/syntheticAiTest.ts';

// A small, self-contained PDF fixture, with actual page objects and a valid xref.
function pdf(pages: string[]): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4+i*2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  for (const [i, content] of pages.entries()) {
    const stream = content ? `BT /F1 12 Tf 72 700 Td (${content}) Tj ET` : '';
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5+i*2} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  }
  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (const [i, obj] of objects.entries()) {
    offsets.push(Buffer.byteLength(body));
    body += `${i+1} 0 obj\n${obj}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) body += `${String(offset).padStart(10,'0')} 00000 n \n`;
  body += `trailer\n<< /Root 1 0 R /Size ${offsets.length} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body);
}

function workbook(data: (string | number)[][]): Buffer {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(data), 'Rates');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}
const doc = { processingStatus: 'PROCESSING', fileType: 'pdf' } as OpportunityDocument;
const response = (result: Awaited<ReturnType<typeof parseDocumentBuffer>>) => ({ success: true, ...result, textContent: result.text });

test('two-page PDF extracts actual page count and both pages, not a byte-size estimate', async () => {
  const buffer = pdf(['REQ-01 First page', 'Second page deadline']);
  const result = await parseDocumentBuffer(buffer, 'test.pdf');
  assert.equal(result.pageCount, 2);
  assert.match(result.text, /\[Page 1\]\nREQ-01 First page/);
  assert.match(result.text, /\[Page 2\]\nSecond page deadline/);
  assert.equal(result.isScanned, false);
  const update = documentParseUpdate(response(result), 'pdf');
  assert.equal(update.processingStatus, 'COMPLETED');
  assert.equal(isDocumentReady({ ...doc, ...update }), true);
});
test('PDF with a non-text page needs OCR and cannot enter analysis', async () => {
  const result = await parseDocumentBuffer(pdf(['First page', '']), 'mixed.pdf');
  assert.equal(result.pageCount, 2);
  assert.equal(result.isScanned, true);
  const update = documentParseUpdate(response(result), 'pdf');
  assert.equal(update.processingStatus, 'SCAN_DETECTED');
  assert.equal(isDocumentReady({ ...doc, ...update }), false);
});
test('invalid PDF and unsupported or empty file reject instead of returning a placeholder', async () => {
  for (const [buffer, filename] of [[Buffer.from('invalid pdf'), 'bad.pdf'], [Buffer.from('x'), 'bad.bin'], [Buffer.alloc(0), 'empty.pdf']] as const) {
    await assert.rejects(parseDocumentBuffer(buffer, filename), DocumentParseError);
  }
});
test('timeout rejects rather than resolving synthetic extracted text', async () => {
  await assert.rejects(withParseTimeout(new Promise(() => {}), 10), (e: any) => e instanceof DocumentParseError && e.status === 504);
  assert.equal(await withParseTimeout(Promise.resolve('actual result'), 100), 'actual result');
});
test('Word extracts real text without fabricating a page count', async () => {
  const bytes = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Sample requirements')] }] }));
  const result = await parseDocumentBuffer(bytes, 'test.docx');
  assert.match(result.text, /Sample requirements/);
  assert.equal(result.pageCount, undefined);
  assert.equal(documentParseUpdate(response(result), 'docx').processingStatus, 'COMPLETED');
});
test('spreadsheet extracts zero and all data rows; large sheets fail explicitly', async () => {
  const result = await parseDocumentBuffer(workbook([['Rate','Qty'],[0,1],[20,2]]), 'rates.xlsx');
  assert.equal(result.sheetCount, 1);
  assert.deepEqual(result.sheetsData?.[0].rows, [[0,1],[20,2]]);
  assert.match(result.text, /Row 2: 0 \| 1/);
  assert.equal(documentParseUpdate(response(result), 'xlsx').processingStatus, 'COMPLETED');
  await assert.rejects(parseDocumentBuffer(workbook([['Rate'], ...Array.from({length:101}, (_,i)=>[i])]), 'large.xlsx'), /100 data rows/);
});
test('client rejects ambiguous or fallback responses and disallows unready documents', () => {
  for (const data of [
    {success:false,textContent:'ignored',pageCount:2},
    {success:true,pageCount:2,textContent:'[Uploaded document: test.pdf]'},
    {success:true,pageCount:2,textContent:'[PDF Document Stream - 200 bytes extracted]'},
    {success:true,pageCount:2,textContent:'[PDF File]: failure'},
    {success:true,pageCount:2,textContent:''},
    {success:true,textContent:'real text'},
  ]) assert.throws(()=>documentParseUpdate(data, 'pdf'));
  assert.equal(isDocumentReady({...doc,processingStatus:'FAILED',textContent:'actual text'}),false);
  assert.equal(isDocumentReady({...doc,processingStatus:'COMPLETED',textContent:'[Document test.pdf]'}),false);
  assert.equal(isDocumentReady({...doc,processingStatus:'PROCESSING'}),false);
});

test('synthetic test accepts only exact two-page fixture and rebuilds fixed outbound fields', () => {
  const fixture = syntheticTestInput();
  const doc = fixture.documents[0];
  assert.equal(isSyntheticTestPackage(fixture.documents), true);
  assert.equal(isSyntheticTestPackage([{...doc,textContent:doc.textContent!.replace(/\s+/g,' ')}]), true);
  for (const bad of [
    [{...doc,textContent:doc.textContent+' extra private text'}],
    [{...doc,filename:'other.pdf'}],
    [{...doc,pageCount:1}],
    [{...doc,processingStatus:'FAILED'}],
    [doc,doc]
  ]) assert.equal(isSyntheticTestPackage(bad),false);
  assert.deepEqual(fixture.companyProfile.keyPersonnel,[]);
  assert.deepEqual(fixture.companyProfile.pastPerformance,[]);
  assert.deepEqual(fixture.companyProfile.contactInformation,{email:'',phone:'',website:'',address:''});
});
