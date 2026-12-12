import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { vars as v } from "../../../shared/tokens/theme.css";
const c=v.color;
const border="1px solid "+c.border;
export const session=style({
  height:"100%",display:"flex",flexDirection:"column",padding:"0 clamp(14px,3vw,54px)",
});
export const header=style({
  display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",paddingBlock:14,borderBottom:border,
  color:c.textMuted,fontSize:v.font.size.sm,
});
globalStyle(header+" strong",{color:c.text,fontSize:v.font.size.md});
globalStyle(header+" [data-live=yes]",{color:c.mint});
export const tabs=style({display:"flex",gap:4,marginLeft:"auto"});
globalStyle(session+" "+tabs+" button",{padding:"8px 18px",borderRadius:9});
export const output=style({position:"relative",flex:1,minHeight:0,marginTop:14});
// Shown while files are dragged over the terminal; never takes the pointer.
export const dropHint=style({
  position:"absolute",inset:0,zIndex:2,display:"grid",placeItems:"center",pointerEvents:"none",
  borderRadius:12,border:"2px dashed "+c.accent,color:c.text,fontSize:v.font.size.md,
  background:"color-mix(in srgb, "+c.bg+" 72%, transparent)",
});
const pane=style({position:"absolute",inset:0,overflow:"auto",userSelect:"text",scrollbarGutter:"stable"});
export const surface=style([pane,{
  fontFamily:v.font.family.mono,fontSize:14,lineHeight:"22px",fontVariantLigatures:"none",cursor:"text",
  selectors:{'&[aria-hidden=true]':{visibility:"hidden"}},
}]);
export const row=style({display:"block",whiteSpace:"pre",height:22,lineHeight:"22px"});
export const measure=style({position:"absolute",visibility:"hidden"});
export const cursor=style({position:"absolute",height:21,width:"1ch",background:c.mint,opacity:.65,pointerEvents:"none"});
export const preedit=style({
  position:"absolute",height:22,lineHeight:"22px",whiteSpace:"pre",zIndex:1,pointerEvents:"none",
  color:c.text,background:c.bg,textDecoration:"underline",textUnderlineOffset:"4px",
});
export const keyboard=style({});
globalStyle(session+" textarea."+keyboard,{
  position:"absolute",top:0,left:0,width:1,height:1,padding:0,border:0,opacity:0,resize:"none",
});
export const feed=style([pane,{overflowAnchor:"none",padding:"8px max(4px, (100% - 880px) / 2) 32px",lineHeight:1.75}]);
// Agent output reads as plain text on the page, like the agents' own terminals; only the
// user's input keeps a bubble.
globalStyle(feed+" article",{position:"relative",maxWidth:"100%",marginBlock:10});
globalStyle(feed+" article[data-kind=input]",{
  width:"fit-content",maxWidth:"94%",marginLeft:"auto",padding:"11px 17px 13px",
  borderRadius:"18px 5px 18px 18px",background:c.selected,
  border:"1px solid color-mix(in srgb, "+c.accent+" 40%, transparent)",
});
export const copy=style({
  position:"absolute",top:-4,right:0,padding:"2px 8px",fontSize:12,fontWeight:500,
  color:c.textMuted,background:c.bg,border,borderRadius:6,opacity:0,userSelect:"none",
  selectors:{"article:hover > &, &:focus-visible":{opacity:1}},
});
globalStyle(feed+" article[data-kind=prompt]",{padding:"6px 0",color:c.textMuted});
globalStyle(feed+" article[data-kind=gap]",{padding:0,height:3,margin:0,border:0});
globalStyle(feed+" article[data-kind=choice]",{
  padding:"8px 0",fontFamily:v.font.family.mono,fontSize:14,lineHeight:1.7,
});
globalStyle(feed+" article:is([data-kind=progress],[data-kind=note])",{
  marginBlock:6,fontSize:v.font.size.sm,color:c.textMuted,
});
globalStyle(feed+" article[data-kind=note]",{cursor:"pointer"});
globalStyle(feed+" article[data-kind=progress]",{width:"100%"});
// What a turn read and ran, from the agent's own log, under the note or fold that sums it up.
export const calls=style({
  margin:"4px 0 2px",padding:"0 0 0 14px",listStyle:"none",borderLeft:border,
  fontFamily:v.font.family.mono,fontSize:13,lineHeight:1.55,color:c.text,
});
export const call=style({marginBlock:6});
export const callName=style({fontWeight:650,color:c.accent});
export const callText=style({margin:0,whiteSpace:"pre-wrap",overflowWrap:"anywhere"});
globalStyle(callText+"[data-output]",{marginTop:6,color:c.textMuted});
export const callSummary=style({color:c.textMuted,fontFamily:v.font.family.mono,fontSize:13});
globalStyle(feed+" article[data-kind=call]",{marginBlock:6,fontSize:v.font.size.sm});
globalStyle(calls+" details > summary",{cursor:"pointer",color:c.textMuted,fontSize:12});
export const label=style({fontSize:12,fontWeight:650,color:c.textMuted,marginBottom:3,userSelect:"none"});
globalStyle(feed+" [data-kind=input] ."+label,{color:c.accent});
export const content=style({whiteSpace:"pre-wrap",overflowWrap:"anywhere",overflowX:"auto"});
export const children=style({
  marginTop:6,paddingLeft:14,whiteSpace:"pre-wrap",overflowWrap:"anywhere",
  fontFamily:v.font.family.mono,fontSize:14,fontVariantLigatures:"none",
});
globalStyle(feed+" :is([data-kind=surface],[data-kind=fixed],[data-kind=status],[data-kind=prompt]) ."+content,{
  fontFamily:v.font.family.mono,fontSize:14,fontVariantLigatures:"none",
});
globalStyle(feed+" [data-kind=fixed] ."+content,{overflowX:"hidden"});
globalStyle(feed+" details",{overflow:"clip"});
globalStyle(feed+" summary",{cursor:"pointer",fontWeight:500,whiteSpace:"pre-wrap",overflowWrap:"anywhere"});
globalStyle(feed+" progress",{display:"block",width:"100%",height:6,accentColor:c.mint,marginTop:10});
export const activity=style({
  display:"flex",gap:12,alignItems:"center",width:"min(100%,880px)",margin:"auto",
  fontVariantNumeric:"tabular-nums",flexWrap:"wrap",
});
globalStyle(activity+" [role=status]",{color:c.text});
globalStyle(activity+" [role=status]::before",{
  content:'""',display:"inline-block",width:7,height:7,borderRadius:"50%",background:c.textMuted,marginRight:8,
});
globalStyle(activity+" [data-active=yes]::before",{background:c.mint,boxShadow:"0 0 0 4px #69d9b91f"});
export const keys=style({display:"flex",flexWrap:"wrap",gap:5,width:"min(100%,880px)",margin:"auto"});
globalStyle(session+" ."+activity+" button:first-of-type",{marginLeft:"auto"});
globalStyle(session+" :is(."+activity+",."+keys+") button",{
  padding:"4px 10px",fontWeight:500,color:c.textMuted,background:"transparent",borderRadius:7,
});
export const footer=style({minHeight:132,paddingBlock:10,gap:8,display:"grid",alignItems:"center",borderTop:border,color:c.textMuted,fontSize:v.font.size.sm});
export const compose=style({});
globalStyle(footer+" ."+compose+":not([hidden])",{display:"flex",gap:10,width:"min(100%,880px)",margin:"auto"});
globalStyle(footer+" textarea",{flex:1,resize:"none",fontSize:v.font.size.md,lineHeight:1.6,background:c.surface,borderRadius:12,padding:12});
globalStyle(footer+" button",{background:c.mint,color:c.bg,fontWeight:700,borderRadius:12,paddingInline:18});
export const current=style({
  flex:"1 1 0",minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",color:c.mint,
});
globalStyle(output+" [data-link]",{cursor:"pointer",textUnderlineOffset:"3px",textDecorationColor:c.accent});
globalStyle(output+" [data-link]:hover",{outline:"1px solid "+c.accent,borderRadius:2});
export const grid=style({
  display:"block",overflowX:"auto",overflowY:"hidden",
  fontFamily:v.font.family.mono,fontSize:14,fontVariantLigatures:"none",
});
export const aligned=style({display:"block",whiteSpace:"pre",width:"max-content"});
export const wide=style({display:"inline-block",width:"2ch",textAlign:"center",overflow:"visible"});
export const dots=style({display:"inline-flex",gap:5,alignItems:"center",height:18});
const blink=keyframes({"0%, 80%, 100%":{opacity:.25,transform:"translateY(0)"},"40%":{opacity:1,transform:"translateY(-2px)"}});
globalStyle(dots+" i",{
  width:6,height:6,borderRadius:"50%",background:c.textMuted,animation:`${blink} 1.2s infinite ease-in-out`,
});
globalStyle(dots+" i:nth-child(2)",{animationDelay:".15s"});
globalStyle(dots+" i:nth-child(3)",{animationDelay:".3s"});
globalStyle(feed+" article[data-kind=pending]",{padding:"9px 16px"});
// Provider → model → effort row above the chat composer.
export const picker=style({display:"flex",flexWrap:"wrap",gap:8,alignItems:"center",width:"min(100%,880px)",margin:"auto"});
globalStyle(picker+" :is(select,input)",{
  background:c.surface,color:c.text,border,borderRadius:8,padding:"5px 8px",fontSize:v.font.size.sm,
});
globalStyle(picker+" input",{flex:"1 1 200px",minWidth:0});
globalStyle(footer+" "+picker+" button",{padding:"5px 12px",borderRadius:8,fontWeight:600});
globalStyle(footer+" "+picker+" button[data-quiet]",{background:"transparent",color:c.textMuted});
export const pickerNote=style({color:c.textMuted,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",minWidth:0,flex:"1 1 160px"});
// What the agent draws below its editor, pinned above the composer as it is.
export const agentInfo=style({
  width:"min(100%,880px)",margin:"auto",fontFamily:v.font.family.mono,fontSize:12,lineHeight:1.6,
  whiteSpace:"pre-wrap",overflowWrap:"anywhere",
});
// An answer from the agent's own log, drawn from its markdown.
export const markdown=style({whiteSpace:"normal",overflowWrap:"anywhere"});
globalStyle(markdown+" > :first-child",{marginTop:0});
globalStyle(markdown+" > :last-child",{marginBottom:0});
globalStyle(markdown+" :is(p,ul,ol,blockquote,pre)",{marginBlock:"0.55em"});
globalStyle(markdown+" :is(h1,h2,h3,h4,h5,h6)",{marginBlock:"0.9em 0.4em",lineHeight:1.35});
globalStyle(markdown+" h1",{fontSize:"1.35em"});
globalStyle(markdown+" h2",{fontSize:"1.2em"});
globalStyle(markdown+" :is(h3,h4,h5,h6)",{fontSize:"1.05em"});
globalStyle(markdown+" :is(ul,ol)",{paddingLeft:"1.4em"});
globalStyle(markdown+" li[data-task=done]",{listStyle:"'☑ '"});
globalStyle(markdown+" li[data-task=open]",{listStyle:"'☐ '"});
globalStyle(markdown+" li > p",{marginBlock:"0.15em"});
globalStyle(markdown+" blockquote",{margin:0,paddingLeft:12,borderLeft:"3px solid "+c.border,color:c.textMuted});
globalStyle(markdown+" hr",{border:0,borderTop:border,marginBlock:"0.9em"});
globalStyle(markdown+" :not(pre) > code",{
  fontFamily:v.font.family.mono,fontSize:"0.9em",padding:"1px 5px",borderRadius:5,background:c.surface,
});
export const codeBlock=style({
  padding:"10px 12px",borderRadius:8,background:c.surface,overflowX:"auto",whiteSpace:"pre",
  fontFamily:v.font.family.mono,fontSize:13,lineHeight:1.55,fontVariantLigatures:"none",
});
export const mdLink=style({color:c.accent,textDecoration:"underline",textUnderlineOffset:"3px",cursor:"help"});
// Only the table scrolls sideways when it is wider than the chat.
export const table=style({overflowX:"auto",marginBlock:"0.55em",maxWidth:"100%"});
globalStyle(table+" table",{borderCollapse:"collapse",fontVariantNumeric:"tabular-nums"});
globalStyle(table+" :is(th,td)",{border,padding:"5px 10px",verticalAlign:"top",textAlign:"left"});
globalStyle(table+" th",{fontWeight:650,background:c.surface});
