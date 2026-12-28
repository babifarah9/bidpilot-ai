// Restricted, text-only Markdown subset for proposal documents. No HTML, URL fetching,
// or executable content. Unknown/malformed constructs remain visible as plain text.
export type InlineSpan={text:string;bold?:boolean;italic?:boolean};
export type Block=
 | {kind:'title'|'heading'|'subheading'|'paragraph'|'warning'|'citation';text:string}
 | {kind:'list';text:string;marker:string;depth:number}
 | {kind:'table';text:string;rows:string[][]};

export function inlineSpans(value:string):InlineSpan[]{
 const out:InlineSpan[]=[];
 const re=/\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;
 let end=0;
 for(const m of value.matchAll(re)){
   const at=m.index!;
   if(at>end)out.push({text:value.slice(end,at)});
   out.push(m[1]!==undefined?{text:m[1],bold:true}:{text:m[2],italic:true});
   end=at+m[0].length;
 }
 if(end<value.length)out.push({text:value.slice(end)});
 return out.length?out:[{text:value}];
}
const cells=(line:string)=>line.trim().replace(/^\|/,'').replace(/\|$/,'').split(/(?<!\\)\|/).map(s=>s.trim().replace(/\\\|/g,'|'));
const tableLine=(line:string)=>/^\s*\|.+\|\s*$/.test(line);
export function parseProposalContent(content:string):Block[]{
 const lines=content.replace(/\r\n?/g,'\n').split('\n');
 const blocks:Block[]=[];
 for(let i=0;i<lines.length;i++){
   const line=lines[i]; if(!line.trim())continue;
   if(tableLine(line)&&i+1<lines.length&&tableLine(lines[i+1])){
     const header=cells(line), rule=cells(lines[i+1]);
     if(header.length>=2&&header.length===rule.length&&rule.every(s=>/^:?-{3,}:?$/.test(s))){
       const rows=[header];let j=i+2;
       for(;j<lines.length&&tableLine(lines[j]);j++){
         const row=cells(lines[j]);if(row.length!==header.length)break;
         rows.push(row);
       }
       blocks.push({kind:'table',rows,text:rows.map(r=>r.join(' | ')).join('\n')});i=j-1;continue;
     }
   }
   const heading=/^\s*#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
   if(heading){blocks.push({kind:'subheading',text:heading[1]});continue;}
   const list=/^(\s*)([-+*]|\d+[.)])\s+(.+)$/.exec(line);
   if(list){
     blocks.push({kind:'list',marker:/^\d/.test(list[2])?list[2]:'•',depth:Math.min(2,Math.floor(list[1].replace(/\t/g,'  ').length/2)),text:list[3]});continue;
   }
   blocks.push({kind:'paragraph',text:line});
 }
 return blocks;
}
