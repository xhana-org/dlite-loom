import type { Row } from "../../../services/terminal";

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
    const eligible=!row.aligned&&inset>0&&inset<=3&&text.trimStart().includes(" ");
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
