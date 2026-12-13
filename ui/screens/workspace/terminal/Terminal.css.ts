import { globalStyle, keyframes, style } from "@vanilla-extract/css";
import { vars as v } from "../../../shared/tokens/theme.css";
const c=v.color, p=v.space, u=v.control;
const border="1px solid "+c.border;
export const session=style({
  position:"relative",height:"100%",display:"flex",flexDirection:"column",padding:"0 clamp(14px,3vw,54px)",
});
export const header=style({
  display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",paddingBlock:14,borderBottom:border,
  color:c.textMuted,fontSize:v.font.size.sm,
});
globalStyle(header+" strong",{color:c.text,fontSize:v.font.size.md});
globalStyle(header+" [data-live=yes]",{color:c.mint});
export const tabs=style({marginLeft:"auto"});
export const output=style({position:"relative",flex:1,minHeight:0,marginTop:p.md,overflow:"clip"});
const slide={transition:`transform ${u.slide} ${u.ease}`};
export const chatPage=style({
  ...slide,position:"absolute",inset:0,display:"flex",flexDirection:"column",minHeight:0,
  selectors:{"&[aria-hidden=true]":{transform:"translateX(-102%)",pointerEvents:"none"}},
});
export const terminalHint=style({
  ...slide,position:"absolute",insetInline:0,bottom:0,minHeight:u.target,
  color:c.textMuted,fontSize:v.font.size.sm,paddingBlock:p.tight,borderTop:border,
  selectors:{"&[aria-hidden=true]":{transform:"translateX(102%)"}},
});
// Shown while files are dragged over the terminal; never takes the pointer.
export const dropHint=style({
  position:"absolute",inset:0,zIndex:2,display:"grid",placeItems:"center",pointerEvents:"none",
  borderRadius:12,border:"2px dashed "+c.accent,color:c.text,fontSize:v.font.size.md,
  background:"color-mix(in srgb, "+c.bg+" 72%, transparent)",
});
const pane=style({position:"absolute",inset:0,overflow:"auto",userSelect:"text",scrollbarGutter:"stable"});
export const surface=style([pane,{
  fontFamily:v.font.family.mono,fontSize:14,lineHeight:"22px",fontVariantLigatures:"none",cursor:"text",
  ...slide,bottom:u.target,
  selectors:{'&[aria-hidden=true]':{transform:"translateX(102%)",pointerEvents:"none"}},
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
export const feed=style([pane,{position:"relative",flex:1,minHeight:0,overflowAnchor:"none",padding:"8px max(4px, (100% - 880px) / 2) 32px",lineHeight:1.75}]);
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
globalStyle(calls+" details > summary",{cursor:"pointer",color:c.textMuted,fontSize:12});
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
globalStyle(activity+" [data-active=yes]::before",{background:c.mint,boxShadow:`0 0 0 ${v.space.xs} color-mix(in srgb, ${c.mint} 12%, transparent)`});
export const keys=style({display:"flex",flexWrap:"wrap",gap:5,width:"min(100%,880px)",margin:"auto"});
globalStyle(session+" ."+activity+" button:first-of-type",{marginLeft:"auto"});
globalStyle(session+" :is(."+activity+",."+keys+") button",{
  padding:`${p.xs} ${p.inset}`,fontWeight:500,color:c.textMuted,background:"transparent",borderRadius:v.radius.pill,
});
export const footer=style({minHeight:0,overflowY:"auto",paddingBlock:p.inset,gap:p.sm,display:"grid",alignItems:"center",borderTop:border,color:c.textMuted,fontSize:v.font.size.sm});
export const compose=style({});
globalStyle(footer+" ."+compose+":not([hidden])",{display:"flex",gap:10,width:"min(100%,880px)",margin:"auto"});
globalStyle(footer+" textarea",{flex:1,resize:"none",fontSize:v.font.size.md,lineHeight:1.6,background:c.surface,borderRadius:v.radius.panel,padding:p.md});
globalStyle(footer+" "+compose+" button",{alignSelf:"center",minHeight:u.target,background:c.mint,color:u.ink});
globalStyle(footer+" button:enabled:hover",{background:u.focus,color:u.ink});
globalStyle(footer+" button",{background:c.mint,color:u.ink,fontWeight:650,borderRadius:v.radius.pill,paddingInline:p.md});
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
export const narrow=style({display:"inline-block",width:"1ch",textAlign:"center",overflow:"visible"});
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
globalStyle(picker+" input",{
  background:c.surface,color:c.text,border,borderRadius:u.radius,padding:`${p.tight} ${p.sm}`,fontSize:v.font.size.sm,
});
globalStyle(picker+" input",{flex:"1 1 200px",minWidth:0});
globalStyle(footer+" "+picker+" button",{padding:`${p.tight} ${p.md}`,borderRadius:v.radius.pill,fontWeight:600});
globalStyle(footer+" "+picker+" button[data-quiet]",{background:"transparent",color:c.textMuted});
export const pickerNote=style({color:c.textMuted,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",minWidth:0,flex:"1 1 160px"});
// What the agent draws below its editor, pinned above the composer as it is.
export const agentInfo=style({
  width:"min(100%,880px)",margin:"auto",fontFamily:v.font.family.mono,fontSize:12,lineHeight:1.6,
  whiteSpace:"pre-wrap",overflowWrap:"anywhere",
});

const ready = `${chatPage}[data-preparing]`;
globalStyle(`${chatPage}[data-centered]`,{overflowY:"auto"});
globalStyle(`${chatPage}[data-centered] ${footer}`,{marginBlock:"auto",overflow:"visible"});
globalStyle(`${ready} ${footer}`,{
  width:`min(100%, ${u.composer})`,marginInline:"auto",borderTop:"none",
  display:"flex",flexDirection:"column",alignItems:"stretch",gap:p.md,
});
export const question=style({
  color:c.text,fontSize:`calc(${v.font.size.lg} * 1.5)`,letterSpacing:"-0.04em",
  fontWeight:550,margin:`0 0 ${p.sm}`,textAlign:"center",textWrap:"balance",
});
globalStyle(`${ready} ${footer} ${compose}:not([hidden])`,{
  width:"100%",margin:0,padding:p.md,display:"grid",gridTemplateColumns:"minmax(0,1fr) auto",
  alignItems:"end",gap:p.sm,background:c.surface,borderRadius:v.radius.panel,
  border:`${u.stroke} solid ${u.line}`,boxShadow:u.shadow,
});
globalStyle(`${ready} ${compose}:has(textarea:focus):not([hidden])`,{borderColor:c.mint});
globalStyle(`${ready} ${compose} textarea`,{
  gridColumn:"1 / -1",width:"100%",padding:p.sm,background:"transparent",border:0,
  fontSize:v.font.size.lg,color:c.text,outline:"none",
});
globalStyle(`${ready} ${compose} button[aria-label]`,{
  display:"grid",placeItems:"center",width:u.terminalRow,height:u.terminalRow,padding:0,alignSelf:"end",
});
export const choices=style({display:"flex",flexWrap:"wrap",alignItems:"center",gap:p.tight,minWidth:0});
export const guidance=style({textAlign:"center",fontSize:v.font.size.sm,color:c.textMuted});
export const customChoice=style({
  gridColumn:"1 / -1",flexBasis:"100%",minWidth:0,display:"flex",alignItems:"center",
  gap:p.sm,flexWrap:"wrap",paddingBlock:p.xs,borderTop:border,
});
globalStyle(`${customChoice} span`,{maxWidth:"100%",overflowWrap:"anywhere"});
globalStyle(`${customChoice} [role=alert]`,{color:c.danger,flexBasis:"100%"});
globalStyle(`${footer} ${customChoice} input`,{flex:"1 1 16em",minWidth:0,maxWidth:"100%",fontSize:v.font.size.md});
globalStyle(`${footer} ${customChoice} button[data-quiet]`,{background:"transparent",color:c.text});
export const startupDialog=style({
  background:c.surface,color:c.text,border,borderRadius:v.radius.panel,padding:p.inset,
  width:"min(42rem,94vw)",maxHeight:"86dvh",overflow:"auto",
  selectors:{"&[open]":{display:"grid",gap:p.md},"&::backdrop":{background:`rgb(from ${c.bg} r g b / .76)`}},
});
export const menuText=style({
  whiteSpace:"pre-wrap",overflowWrap:"anywhere",userSelect:"text",minWidth:0,overflow:"auto",maxHeight:"54dvh",
  background:c.bg,padding:p.md,borderRadius:u.radius,fontFamily:v.font.family.mono,fontSize:v.font.size.sm,
});
globalStyle(startupDialog+" button",{borderRadius:v.radius.pill,paddingInline:p.md,minHeight:u.target});
globalStyle(startupDialog+" button:last-child",{background:c.mint,color:u.ink,marginInlineStart:"auto"});
export const outgoing=style({whiteSpace:"pre-wrap",overflowWrap:"anywhere"});
export const delivery=style({
  display:"flex",justifyContent:"flex-end",alignItems:"center",gap:p.xs,flexWrap:"wrap",
  fontSize:v.font.size.sm,marginBlockEnd:p.md,
});
globalStyle(delivery+" button",{
  background:"transparent",color:c.textMuted,borderRadius:v.radius.pill,paddingInline:p.sm,minHeight:u.target,
});
globalStyle(delivery+" button:enabled:hover",{background:c.selected,color:c.text});
globalStyle(delivery+" button:first-child:not(:only-child)",{color:c.mint});
