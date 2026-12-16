import type { Input } from "../../../services/terminal";

/** Keep key order across asynchronous sends. Only combine text still waiting to be sent. */
export function inputQueue(send:(input:Input)=>Promise<boolean>){
  let tail=Promise.resolve();
  let waiting:{text:string; result:Promise<boolean>}|undefined;
  return (input:Input)=>{
    const text=typeof input==="object"&&"Text" in input&&!/[\x00-\x1f\x7f-\x9f]/.test(input.Text)
      ?input.Text:"";
    if(text&&waiting&&waiting.text.length+text.length<=4096){
      waiting.text+=text;
      return waiting.result;
    }
    const result:Promise<boolean>=tail.then(()=>{
      if(waiting===batch)waiting=undefined;
      return send(batch?{Text:batch.text}:input);
    });
    const batch=text?{text,result}:undefined;
    waiting=batch;
    tail=result.then(()=>{},()=>{});
    return result;
  };
}
