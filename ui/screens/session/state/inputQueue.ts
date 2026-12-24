import type { Input } from "../../../services/terminal";

type Edit = { shift:number; erase:number; text:string };
const LONGEST = 4096;

/** Typing as an edit of the command line, which two in a row can be joined as; null for any other input. */
function asEdit(input:Input):Edit|null{
  const edit="Text" in input?{shift:0,erase:0,text:input.Text}:"Edit" in input?input.Edit:null;
  return edit&&!/[\x00-\x1f\x7f-\x9f]/.test(edit.text)?edit:null;
}

/** One input that does what `a` and then `b` do; null when they must go one by one. */
export function joined(a:Input,b:Input):Input|null{
  const first=asEdit(a),next=asEdit(b);
  if(!first||!next||next.shift)return null;
  const typed=[...first.text];
  const kept=typed.slice(0,Math.max(0,typed.length-next.erase)).join("");
  const erase=first.erase+Math.max(0,next.erase-typed.length),text=kept+next.text;
  if(text.length>LONGEST||erase>LONGEST)return null;
  return first.shift||erase?{Edit:{shift:first.shift,erase,text}}:{Text:text};
}

/** Keep key order across asynchronous sends. Only join typing still waiting to be sent. */
export function inputQueue(send:(input:Input)=>Promise<boolean>){
  let tail=Promise.resolve();
  let waiting:{input:Input; result:Promise<boolean>}|undefined;
  return (input:Input)=>{
    const both=waiting&&joined(waiting.input,input);
    if(waiting&&both){
      waiting.input=both;
      return waiting.result;
    }
    const result:Promise<boolean>=tail.then(()=>{
      if(waiting===batch)waiting=undefined;
      return send(batch.input);
    });
    const batch={input,result};
    waiting=batch;
    tail=result.then(()=>{},()=>{});
    return result;
  };
}
