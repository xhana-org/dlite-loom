import { globalStyle, style } from "@vanilla-extract/css";
import { vars as v } from "../tokens/theme.css";
const {color:c,space:p,control:u} = v;
export const track = style({
  display:"inline-grid",gridAutoFlow:"column",gridAutoColumns:"1fr",position:"relative",
  isolation:"isolate",background:c.bg,borderRadius:v.radius.pill,border:`${p.xs} solid ${c.bg}`,
});
export const thumb = style({
  position:"absolute",insetBlock:0,left:0,borderRadius:"inherit",background:c.mint,
  transition:`transform ${u.slide} ${u.ease}`,pointerEvents:"none",
});
globalStyle(`${track}${track} > button[aria-pressed]`,{
  display:"inline-flex",alignItems:"center",justifyContent:"center",gap:p.tight,position:"relative",
  color:c.textMuted,background:"transparent",border:0,padding:`${p.tight} ${p.md}`,
  borderRadius:v.radius.pill,fontWeight:600,transition:`color ${u.duration}`,
});
globalStyle(`${track}${track} > button[aria-pressed=false]:hover`,{color:c.text});
globalStyle(`${track}${track} > button[aria-pressed=true]`,{color:u.ink});
