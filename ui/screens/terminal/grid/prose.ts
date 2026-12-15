import type { Row } from "../../../services/terminal";

/** Shrink the presentation only. The terminal's cell and row counts stay unchanged. */
export function fitScale(available:number,natural:number){
  return available>0&&natural>available ? available/natural : 1;
}

/** Coordinates are relative to the first rendered cell, including scroll and scaling. */
export function terminalCell(x:number,y:number,cell:Pick<DOMRect,"left"|"top"|"width"|"height">){
  return {x:1+Math.floor((x-cell.left)/cell.width),y:1+Math.floor((y-cell.top)/cell.height)};
}

/** A repeated column divider supplies the table's schema. Spaces alone are
 * also present in source code and aligned terminal logs. */
export function tableCells(rows:Row[]){
  if(rows.length<3)return null;
  const cells:string[][]=[];
  let count=0, divided=false;
  for(const row of rows){
    if(row.wrap||row.runs.some(run=>run.link))return null;
    const text=row.runs.map(run=>run.text).join("").trim();
    const fields=text.split(/ {2,}/);
    // Very wide tables use the same fitted overview and original view as drawings.
    if(fields.length<2||fields.length>8||count&&fields.length!==count)return null;
    count=fields.length;
    if(fields.every(field=>/^[─━=\-]{2,}$/.test(field))){
      if(!cells.length)return null;
      divided=true;
      continue;
    }
    if(/[\u2500-\u259f|]/u.test(text))return null;
    cells.push(fields);
  }
  return divided&&cells.length>=2?cells:null;
}

/** A tree's left rail takes up an inset. Only geometry beyond it needs a grid. */
export function needsGrid(row:Row){
  if(!row.aligned)return false;
  const text=row.runs.map(run=>run.text).join("").trim();
  let inset=false, body=false;
  for(const c of text){
    if(c===" ")continue;
    if(c>="\u2500"&&c<="\u259f"||c==="⎿"){
      if(body)return true;
      inset=true;
    }else{
      body=true;
    }
  }
  return !inset||!body;
}

/** Some TUIs wrap prose themselves and repeat their inset on every physical line.
 * Only reflow runs with two consecutive lines reaching the right margin. */
export function proseContinuations(rows:Row[], start:number, end:number, columns:number){
  const joins=new Set<number>();
  let previous=-1, streak=0;
  for(let i=start;i<end;i++){
    const row=rows[i]!;
    const raw=row.runs.map(run=>run.text).join("");
    const text=raw.trimEnd();
    const inset=text.length-text.trimStart().length;
    const eligible=!row.aligned&&inset>0&&inset<=3&&text.trimStart().includes(" ")
      && !/^\s*(?:[-*+•●]|\(?\d+[.)])\s/.test(text);
    if(eligible&&inset===previous&&streak){
      if(streak===2)joins.add(i-1);
      if(streak>=2)joins.add(i);
    }else streak=0;
    const width=row.runs.reduce((n,run)=>n+run.width,0)-(raw.length-text.length);
    streak=eligible&&!row.wrap&&width>=columns-8&&width<=columns?streak+1:0;
    previous=eligible?inset:-1;
  }
  return joins;
}
