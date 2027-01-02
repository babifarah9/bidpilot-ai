import type { Opportunity } from '../types';
import type { PDFFont } from 'pdf-lib';
import { formatDeadline, normalizeStatus } from './qualification';

import { inlineSpans, parseProposalContent, type Block, type InlineSpan } from './exportLayout';
export type { Block } from './exportLayout';
const text=(value:unknown,fallback='Not provided')=>typeof value==='string' && value.trim()?value:fallback;
const paragraph=(value:unknown):Block=>({kind:'paragraph',text:text(value)});
const heading=(value:string):Block=>({kind:'heading',text:value});
const dataNotice=(o:Opportunity)=>o.analysis?.analysisMode==="LOCAL_SAMPLE" ? "FICTIONAL TEST DATA — LOCAL SAMPLE TEMPLATE — NO EXTERNAL AI — NOT FOR SUBMISSION" : o.isDemo||o.solicitationNumber==='TEST-2027-001'
  ? 'FICTIONAL TEST DATA — DRAFT — NOT FOR SUBMISSION'
  : 'DRAFT — NOT FOR SUBMISSION — HUMAN VALIDATION REQUIRED';
export const exportStem=(o:Opportunity)=>'BidPilot_'+(o.solicitationNumber||'Opportunity').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80);
const bullets=(values:unknown[]|undefined):Block[]=>values?.length?values.map(v=>({kind:'list',marker:'•',depth:0,text:text(v).replace(/^\s*\d+[.)]\s+/,'')})):[paragraph('None recorded; verify before submission.')];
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
    paragraph((o.isDemo?'Historical demo recommendation: ':'Bid recommendation: ')+text(o.analysis?.bidRecommendation,'Not evaluated')),
    ...(o.isDemo?[paragraph('Preloaded fictional scenario; dates, scores and recommendations are illustrative, not current procurement advice.')]:[]),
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
      ...parseProposalContent(section.content),{kind:'citation',text:'Source references: '+(section.sourceReferences?.join('; ')||'None supplied — review required')});
  }
  blocks.push(heading('Pricing narrative'),paragraph(p.pricingNarrative),heading('Project risk register'));
  if(p.riskRegister?.length){
    for(const risk of p.riskRegister){
      blocks.push({kind:'subheading',text:risk.severity+' — '+risk.risk},
        paragraph('Likelihood: '+risk.probability+' | Impact: '+risk.impact),
        paragraph('Mitigation: '+text(risk.mitigation)),paragraph('Contingency: '+text(risk.contingency)),paragraph('Owner: '+text(risk.owner)));
    }
  }else blocks.push(paragraph('No risk register available; review required.'));
  blocks.push(heading('Proposed project timeline — unconfirmed'));
  if(p.projectTimeline?.length){
    for(const phase of p.projectTimeline){
      blocks.push({kind:'subheading',text:text(phase.phase)+' — '+text(phase.duration)},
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
  const {Document,Packer,Paragraph,TextRun,HeadingLevel,Header,Footer,PageNumber,AlignmentType,Table,TableRow,TableCell,WidthType,TableLayoutType,BorderStyle}=await import('docx');
  const bodyWidth=10320;
  const runStyle=(b:Block)=>({font:'Calibri',size:b.kind==='title'?40:b.kind==='heading'?28:b.kind==='subheading'?24:b.kind==='citation'?19:22,color:b.kind==='warning'?'9C2C24':b.kind==='citation'?'526477':b.kind==='title'||b.kind==='heading'||b.kind==='subheading'?'182D49':'253344'});
  const formattedRuns=(value:string,options:ConstructorParameters<typeof TextRun>[0] & object,forceBold=false)=>
    inlineSpans(value).map(span=>new TextRun({...options,text:span.text,bold:forceBold||!!span.bold,italics:!!span.italic}));
  const children:(InstanceType<typeof Paragraph>|InstanceType<typeof Table>)[]=[];
  for(const b of blocks){
    if(b.kind==='table'){
      const n=b.rows[0].length,widths=Array.from({length:n},(_,i)=>Math.floor(bodyWidth/n)+(i===n-1?bodyWidth%n:0));
      children.push(new Table({width:{size:bodyWidth,type:WidthType.DXA},layout:TableLayoutType.FIXED,columnWidths:widths,
        borders:{top:{style:BorderStyle.SINGLE,color:'CFD9E3',size:4},bottom:{style:BorderStyle.SINGLE,color:'CFD9E3',size:4},left:{style:BorderStyle.SINGLE,color:'CFD9E3',size:4},right:{style:BorderStyle.SINGLE,color:'CFD9E3',size:4},insideHorizontal:{style:BorderStyle.SINGLE,color:'CFD9E3',size:4},insideVertical:{style:BorderStyle.SINGLE,color:'CFD9E3',size:4}},
        rows:b.rows.map((row,i)=>new TableRow({tableHeader:i===0,cantSplit:true,children:row.map((cell,j)=>new TableCell({
          width:{size:widths[j],type:WidthType.DXA},margins:{top:95,bottom:95,left:95,right:95},shading:{fill:i===0?'182D49':i%2?'F4F7FA':'FFFFFF'},
          children:[new Paragraph({spacing:{after:0,line:240},children:formattedRuns(cell,{font:'Calibri',size:19,color:i===0?'FFFFFF':'253344'},i===0)})]
        }))}))}));
      continue;
    }
    const isHeading=b.kind==='title'||b.kind==='heading'||b.kind==='subheading';
    for(const line of b.text.split(/\r?\n/)){
      if(!line.trim())continue;
      const marker=b.kind==='list'?b.marker:'';
      const depth=b.kind==='list'?b.depth:0;
      const runs=formattedRuns(line,runStyle(b),isHeading||b.kind==='warning');
      children.push(new Paragraph({
        ...(b.kind==='title'?{heading:HeadingLevel.TITLE}:b.kind==='heading'?{heading:HeadingLevel.HEADING_1}:b.kind==='subheading'?{heading:HeadingLevel.HEADING_2}:{}),
        keepNext:isHeading,widowControl:true,
        spacing:{before:b.kind==='heading'?180:b.kind==='subheading'?100:0,after:b.kind==='list'?45:b.kind==='citation'?100:75,line:250},
        ...(b.kind==='list'&&marker==='•'?{bullet:{level:depth}}:b.kind==='list'?{indent:{left:360+depth*300,hanging:360}}:{}),
        children:[...(b.kind==='list'&&marker!=='•'?[new TextRun({...runStyle(b),text:marker+' '})]:[]),...runs]
      }));
    }
  }
  const doc=new Document({title:blocks[0]?.text||'BidPilot AI draft',creator:'BidPilot AI by Converture',
    styles:{default:{document:{run:{font:'Calibri',size:22},paragraph:{spacing:{line:250}}}}},
    sections:[{properties:{page:{size:{width:12240,height:15840},margin:{top:960,right:960,bottom:960,left:960,header:480,footer:480}}},
      headers:{default:new Header({children:[new Paragraph({children:[new TextRun({text:'BidPilot AI | DRAFT — HUMAN REVIEW REQUIRED',font:'Calibri',color:'62748A',size:17})]})]})},
      footers:{default:new Footer({children:[new Paragraph({alignment:AlignmentType.RIGHT,children:[new TextRun({children:['Page ',PageNumber.CURRENT],font:'Calibri',size:18,color:'62748A'})]})]})},
      children
    }]
  });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}

type PdfRun={text:string;font:PDFFont;width:number};
function richWrap(value:string,size:number,maxWidth:number,getFont:(s:InlineSpan)=>PDFFont,forceBold=false):PdfRun[][]{
 const lines:PdfRun[][]=[];let line:PdfRun[]=[],used=0;
 const next=()=>{while(line.length&&/^\s+$/.test(line[line.length-1].text))line.pop();lines.push(line);line=[];used=0;};
 for(const span of inlineSpans(value.replace(/\t/g,' ').replace(/[\u00A0\u202F]/g,' '))){
   const font=getFont(forceBold?{...span,bold:true}:span);
   for(const token of span.text.match(/\s+|\S+/gu)||[]){
     const whitespace=/^\s+$/.test(token);const word=whitespace?' ':token;
     const w=font.widthOfTextAtSize(word,size);
     if(whitespace){if(used&&used+w<=maxWidth){line.push({text:word,font,width:w});used+=w;}continue;}
     if(used+w>maxWidth&&used)next();
     if(w<=maxWidth){line.push({text:word,font,width:w});used+=w;continue;}
     for(const c of word){const cw=font.widthOfTextAtSize(c,size);if(used+cw>maxWidth&&used)next();line.push({text:c,font,width:cw});used+=cw;}
   }
 }
 if(line.length||!lines.length)next();return lines;
}
export async function makePdf(blocks:Block[]):Promise<Uint8Array> {
  const {PDFDocument,StandardFonts,rgb}=await import('pdf-lib');
  const doc=await PDFDocument.create();
  doc.setTitle(blocks[0]?.text||'BidPilot AI draft');doc.setCreator('BidPilot AI by Converture');
  const regular=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),italic=await doc.embedFont(StandardFonts.HelveticaOblique),boldItalic=await doc.embedFont(StandardFonts.HelveticaBoldOblique);
  const getFont=(s:InlineSpan)=>s.bold?(s.italic?boldItalic:bold):(s.italic?italic:regular);
  const width=612,height=792,margin=48,maxWidth=width-margin*2,bottom=52;
  const navy=rgb(.09,.17,.30),grey=rgb(.14,.20,.26),muted=rgb(.32,.39,.47),red=rgb(.65,.15,.12),white=rgb(1,1,1),border=rgb(.81,.85,.89);
  let page=doc.addPage([width,height]),y=height-52;
  const nextPage=()=>{page=doc.addPage([width,height]);y=height-52;};
  const drawLine=(line:PdfRun[],x:number,baseline:number,size:number,color:ReturnType<typeof rgb>)=>{
    // Merge adjacent runs of the same font, including intervening spaces, into a single text operator.
    let group='',groupFont:PDFFont|undefined,groupWidth=0;
    const flush=()=>{if(groupFont&&group.trim())page.drawText(group,{x,y:baseline,size,font:groupFont,color});x+=groupWidth;group='';groupWidth=0;};
    for(const run of line){if(groupFont!==run.font){flush();groupFont=run.font;}group+=run.text;groupWidth+=run.width;}flush();
  };
  function drawTable(rows:string[][]){
    const columns=rows[0].length,colWidth=maxWidth/columns,size=9,leading=12,pad=5;
    const wrapped=rows.map((row,i)=>row.map(cell=>richWrap(cell,size,colWidth-2*pad,getFont,i===0)));
    const headerLines=Math.max(...wrapped[0].map(c=>c.length));
    const headerHeight=2*pad+headerLines*leading;
    // Unusually tall headers cannot be repeated safely; render every cell in order as labelled rows.
    if(headerHeight>180||columns>8){
      for(const [i,row] of rows.entries()){
        for(const [j,cell] of row.entries()){
          const lines=richWrap(i?rows[0][j]+': '+cell:cell,10,maxWidth,getFont,i===0);
          for(const line of lines){if(y<bottom+14)nextPage();drawLine(line,margin,y,10,grey);y-=14;}
        }y-=5;
      }return;
    }
    const paint=(cells:PdfRun[][][],start:number,count:number,isHeader:boolean,rowIndex:number)=>{
      const h=2*pad+count*leading;
      for(let c=0;c<columns;c++){
        const x=margin+c*colWidth;
        page.drawRectangle({x,y:y-h,width:colWidth,height:h,color:isHeader?navy:rowIndex%2?rgb(.96,.97,.98):white,borderWidth:.45,borderColor:border});
        for(let j=0;j<count;j++){const line=cells[c][start+j];if(line)drawLine(line,x+pad,y-pad-size-j*leading,size,isHeader?white:grey);}
      }y-=h;
    };
    const header=()=>paint(wrapped[0],0,headerLines,true,0);
    if(y-bottom<headerHeight+2*pad+leading)nextPage();header();
    for(let i=1;i<wrapped.length;i++){
      const total=Math.max(...wrapped[i].map(c=>c.length));let start=0;
      // Keep ordinary rows intact; split only oversized rows and repeat header each page.
      if(2*pad+total*leading<=height-52-bottom-headerHeight&&y-bottom<2*pad+total*leading){nextPage();header();}
      while(start<total){
        let count=Math.floor((y-bottom-2*pad)/leading);
        if(count<1){nextPage();header();count=Math.floor((y-bottom-2*pad)/leading);}
        count=Math.min(count,total-start);paint(wrapped[i],start,count,false,i);start+=count;
      }
    }y-=10;
  }
  for(let i=0;i<blocks.length;i++){
    const b=blocks[i];if(b.kind==='table'){drawTable(b.rows);continue;}
    const heading=b.kind==='title'||b.kind==='heading'||b.kind==='subheading';
    const size=b.kind==='title'?22:b.kind==='heading'?15:b.kind==='subheading'?12:b.kind==='citation'?9.5:b.kind==='warning'?11:11;
    const leading=size*1.38,after=b.kind==='list'?3:b.kind==='citation'?9:6;
    const indent=b.kind==='list'?14+b.depth*12:0;
    const color=b.kind==='warning'?red:heading?navy:b.kind==='citation'?muted:grey;
    const lines=b.text.replace(/\r\n?/g,'\n').split('\n').flatMap(line=>richWrap(line,size,maxWidth-indent,getFont,heading||b.kind==='warning'));
    if(heading){
      // Reserve room for the following heading chain and two lines of content, or a table header.
      let reserve=28;
      for(let j=i+1;j<blocks.length&&['heading','subheading'].includes(blocks[j].kind);j++)reserve+=richWrap(blocks[j].text,15,maxWidth,getFont,true).length*21+8;
      if(blocks[i+1]?.kind==='table')reserve=Math.max(reserve,65);
      if(y-bottom<leading*lines.length+reserve)nextPage();
      if(b.kind!=='title')y-=4;
    }
    for(let n=0;n<lines.length;n++){
      if(y<bottom+leading)nextPage();
      if(n===0&&b.kind==='list')page.drawText(b.marker,{x:margin+b.depth*12,y,size,font:regular,color});
      drawLine(lines[n],margin+indent,y,size,color);y-=leading;
    }
    y-=after;
  }
  const pages=doc.getPages();
  for(let i=0;i<pages.length;i++){
    const p=pages[i];p.drawLine({start:{x:margin,y:34},end:{x:width-margin,y:34},thickness:.5,color:border});
    p.drawText('BidPilot AI | DRAFT — NOT FOR SUBMISSION',{x:margin,y:21,size:8,font:regular,color:muted});
    p.drawText('Page '+(i+1)+' / '+pages.length,{x:width-margin-63,y:21,size:8,font:regular,color:muted});
  }
  return await doc.save();
}
