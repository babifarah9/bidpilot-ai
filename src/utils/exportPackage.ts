import type { Opportunity } from '../types';
import type { PDFFont } from 'pdf-lib';
import { formatDeadline, normalizeStatus } from './qualification';

export type Block = { kind: 'title' | 'heading' | 'paragraph' | 'warning'; text: string };
const text=(value:unknown,fallback='Not provided')=>typeof value==='string' && value.trim()?value:fallback;
const paragraph=(value:unknown):Block=>({kind:'paragraph',text:text(value)});
const heading=(value:string):Block=>({kind:'heading',text:value});
const dataNotice=(o:Opportunity)=>o.isDemo||o.solicitationNumber==='TEST-2027-001'
  ? 'FICTIONAL TEST DATA — DRAFT — NOT FOR SUBMISSION'
  : 'DRAFT — NOT FOR SUBMISSION — HUMAN VALIDATION REQUIRED';
export const exportStem=(o:Opportunity)=>'BidPilot_'+(o.solicitationNumber||'Opportunity').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80);
const bullets=(values:unknown[]|undefined)=>values?.length?values.map(v=>paragraph('• '+text(v))):[paragraph('None recorded; verify before submission.')];
export function hasProposal(o:Opportunity):boolean {
  return !!(o.proposalDraft??o.proposal)?.sections?.some(s=>s.content.trim());
}
function introduction(o:Opportunity,label:string):Block[] {
  return [
    {kind:'title',text:label},
    {kind:'warning',text:dataNotice(o)},
    paragraph(text(o.title)),paragraph('Solicitation: '+text(o.solicitationNumber)),
    paragraph('Issuing organization: '+text(o.analysis?.issuingOrganization??o.issuingOrganization)),
    paragraph('Governing deadline: '+formatDeadline(o.analysis?.governingSubmissionDeadline??'')),
    paragraph('Bid recommendation: '+text(o.analysis?.bidRecommendation,'Not evaluated')),
    paragraph('Overall fit: '+(Number.isFinite(o.analysis?.fitScore?.overallFitScore)?o.analysis!.fitScore.overallFitScore+'/100':'Not evaluated'))
  ];
}
function readinessBlocks(o:Opportunity):Block[] {
  const review=o.readinessReview;
  if (!review) return [heading('Proposal readiness'),paragraph('Not evaluated. Human verification required.')];
  return [heading('Proposal readiness'),paragraph('Readiness score: '+review.overallScore+'/100'),
    paragraph('Submission readiness: '+review.submissionReadinessScore+'/100'),
    paragraph(review.executiveSummary??'Preliminary audit; verify all evidence.'),
    heading('Blocking issues'),...bullets(review.disqualificationIssues),
    heading('Recommended actions'),...bullets(review.keyRecommendations),
    heading('Missing pricing inputs'),...bullets(review.missingPricingInputs),
    heading('Claims requiring verification'),...bullets(review.unsupportedClaims)];
}
export function proposalBlocks(o:Opportunity):Block[] {
  const p=o.proposalDraft??o.proposal;
  if (!p||!hasProposal(o)) throw new Error('Generate a proposal draft before exporting.');
  const blocks:Block[]=[...introduction(o,'Solicitation-aligned proposal draft')];
  for(const section of p.sections){
    blocks.push(heading('Section '+text(section.sectionNumber)+' — '+text(section.title)),
      paragraph(section.content),paragraph('Source references: '+(section.sourceReferences?.join('; ')||'None supplied — review required')));
  }
  blocks.push(heading('Pricing narrative'),paragraph(p.pricingNarrative),heading('Project risk register'));
  if(p.riskRegister?.length){
    for(const risk of p.riskRegister){
      blocks.push(paragraph(risk.severity+' — '+risk.risk),
        paragraph('Likelihood: '+risk.probability+' | Impact: '+risk.impact),
        paragraph('Mitigation: '+text(risk.mitigation)),paragraph('Contingency: '+text(risk.contingency)),paragraph('Owner: '+text(risk.owner)));
    }
  }else blocks.push(paragraph('No risk register available; review required.'));
  blocks.push(heading('Proposed project timeline — unconfirmed'));
  if(p.projectTimeline?.length){
    for(const phase of p.projectTimeline){
      blocks.push(paragraph(text(phase.phase)+' — '+text(phase.duration)),
        paragraph('Activities: '+(phase.activities?.join('; ')||'Not provided')),
        paragraph('Deliverables: '+(phase.deliverables?.join('; ')||'Not provided')),
        paragraph('Milestones: '+(phase.milestones?.join('; ')||'Not provided')));
    }
  }else blocks.push(paragraph('No schedule available; review required.'));
  blocks.push(...readinessBlocks(o));
  return blocks;
}
export function briefBlocks(o:Opportunity):Block[] {
  const a=o.analysis;
  if(!a) throw new Error('Analyze an opportunity before exporting a brief.');
  const f=a.fitScore;
  const blocks=[...introduction(o,'Executive bid readiness brief'),
    heading('Executive assessment'),paragraph(a.executiveAssessment),heading('Recommended strategy'),paragraph(a.recommendedBidStrategy),
    heading('Qualification scoring'),
    ...[['Eligibility',f.eligibilityScore],['Technical capability',f.technicalCapabilityScore],['Past performance',f.pastPerformanceScore],['Commercial attractiveness',f.commercialAttractivenessScore],['Delivery feasibility',f.deliveryFeasibilityScore]].map(([label,score])=>paragraph(label+': '+(Number.isFinite(score)?score+'/100':'Not evaluated'))),
    paragraph('Met requirements: '+a.requirements.filter(r=>normalizeStatus(r.status)==='MET').length+' / '+a.requirements.length),
    paragraph('Source documents: '+o.documents.length+' | Amendments: '+a.amendments.length+' | Conflicts: '+a.conflicts.length),
    heading('Disqualification risks'),...bullets(a.disqualificationRisks),
    ...readinessBlocks(o)];
  return blocks;
}

export function matrixRows(o:Opportunity):string[][] {
  if(!o.analysis?.requirements?.length) throw new Error('Analyze an opportunity with requirements before exporting a matrix.');
  return [['Requirement ID','Requirement','Category','Mandatory','Compliance status','Company evidence','Gap analysis','Recommended action','Proposal section','Source document','Page','Source section'],
    ...o.analysis.requirements.map(r=>[text(r.requirementId),text(r.requirement),text(r.category),r.isMandatory?'Yes':'No',normalizeStatus(r.status),text(r.companyEvidence,''),text(r.gapAnalysis,''),text(r.recommendedAction,''),text(r.proposalSection,''),text(r.sourceDocument,''),text(r.sourcePage,''),text(r.sourceSection,'')])];
}
// Treat fields as text, not spreadsheet formulas, even when opening CSV in Excel.
export function safeCsvCell(v:string):string {
  const safe=/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(v)?"'"+v:v;
  return '"'+safe.replace(/"/g,'""')+'"';
}
export function makeCsv(o:Opportunity):Uint8Array {
  return new TextEncoder().encode('\uFEFF'+matrixRows(o).map(row=>row.map(safeCsvCell).join(',')).join('\r\n')+'\r\n');
}
export async function makeXlsx(o:Opportunity):Promise<Uint8Array> {
  const XLSX=await import('xlsx');
  const ws=XLSX.utils.aoa_to_sheet(matrixRows(o));
  ws['!cols']=[18,60,22,12,22,52,52,45,22,48,12,18].map(wch=>({wch}));
  ws['!autofilter']={ref:ws['!ref']!};
  const book=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,ws,'Compliance Matrix');
  const info=XLSX.utils.aoa_to_sheet([['BidPilot AI Compliance Matrix'],[dataNotice(o)],['Opportunity',o.title],['Solicitation',o.solicitationNumber],['Bid recommendation',o.analysis?.bidRecommendation??'Not evaluated']]);
  XLSX.utils.book_append_sheet(book,info,'Review notice');
  return new Uint8Array(XLSX.write(book,{type:'array',bookType:'xlsx'}));
}
export async function makeDocx(blocks:Block[]):Promise<Uint8Array> {
  const {Document,Packer,Paragraph,TextRun,HeadingLevel,Header,Footer,PageNumber,AlignmentType}=await import('docx');
  const doc=new Document({title:blocks[0]?.text||'BidPilot AI draft',creator:'BidPilot AI by Converture',
    sections:[{properties:{page:{size:{width:12240,height:15840},margin:{top:900,right:900,bottom:900,left:900}}},
      headers:{default:new Header({children:[new Paragraph({children:[new TextRun({text:'BidPilot AI | DRAFT — HUMAN REVIEW REQUIRED',color:'62748A',size:17})]})]})},
      footers:{default:new Footer({children:[new Paragraph({alignment:AlignmentType.RIGHT,children:[new TextRun({children:['Page ',PageNumber.CURRENT],size:18,color:'62748A'})]})]})},
      children:blocks.flatMap(block=>block.text.split(/\r?\n/).map(line=>new Paragraph({
        ...(block.kind==='title'?{heading:HeadingLevel.TITLE}:block.kind==='heading'?{heading:HeadingLevel.HEADING_1}:{}),
        spacing:{after:block.kind==='heading'?100:120},
        children:[new TextRun({text:line,bold:block.kind!=='paragraph',...(block.kind==='warning'?{color:'9C2C24'}:{}),...(block.kind==='paragraph'?{size:22}:{})})]
      })))
    }]
  });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}

// Wrap by actual embedded font metrics; long words are split to avoid clipping.
function wrap(line:string,font:PDFFont,size:number,maxWidth:number):string[]{
  const lines:string[]=[];let current='';
  for(const word of line.trim().split(/\s+/u)){
    if(!word)continue;
    const candidate=current?current+' '+word:word;
    if(font.widthOfTextAtSize(candidate,size)<=maxWidth){current=candidate;continue;}
    if(current)lines.push(current);
    current='';
    for(const c of word) {
      if(current && font.widthOfTextAtSize(current+c,size)>maxWidth){lines.push(current);current=c;}else current+=c;
    }
  }
  if(current||!lines.length)lines.push(current);return lines;
}
export async function makePdf(blocks:Block[]):Promise<Uint8Array> {
  const {PDFDocument,StandardFonts,rgb}=await import('pdf-lib');
  const doc=await PDFDocument.create();
  doc.setTitle(blocks[0]?.text||'BidPilot AI draft');
  doc.setCreator('BidPilot AI by Converture');
  const regular=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const width=612,height=792,margin=48,maxWidth=width-margin*2;
  const navy=rgb(.09,.17,.30),grey=rgb(.27,.33,.41),red=rgb(.65,.15,.12);
  let page=doc.addPage([width,height]),y=height-56;
  const nextPage=()=>{page=doc.addPage([width,height]);y=height-56;};
  // Standard PDF fonts support Western text; reject unsupported scripts rather than corrupt text.
  for(const b of blocks){
    const font=b.kind==='paragraph'?regular:bold, size=b.kind==='title'?22:b.kind==='heading'?14:b.kind==='warning'?11:10.5;
    const leading=size*1.45;
    const normalized=b.text.replace(/\r\n?/g,'\n').replace(/\t/g,' ').replace(/[\u00A0\u202F]/g,' ');
    const lines=normalized.split('\n').flatMap(line=>wrap(line,font,size,maxWidth));
    if((b.kind==='heading'||b.kind==='title')&&y<margin+leading*(lines.length+2))nextPage();
    for(const line of lines){
      if(y<margin+leading)nextPage();
      if(line)page.drawText(line,{x:margin,y,size,font,color:b.kind==='warning'?red:b.kind==='paragraph'?grey:navy});
      y-=leading;
    }
    y-=b.kind==='heading'?4:8;
  }
  const pages=doc.getPages();
  for(let i=0;i<pages.length;i++){
    const p=pages[i];
    p.drawLine({start:{x:margin,y:34},end:{x:width-margin,y:34},thickness:.5,color:rgb(.8,.84,.89)});
    p.drawText('BidPilot AI | DRAFT — NOT FOR SUBMISSION',{x:margin,y:21,size:8,font:regular,color:grey});
    p.drawText('Page '+(i+1)+' / '+pages.length,{x:width-margin-63,y:21,size:8,font:regular,color:grey});
  }
  return await doc.save();
}
