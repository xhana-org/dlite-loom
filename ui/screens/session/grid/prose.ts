/** Shrink the presentation only. The terminal's cell and row counts stay unchanged. */
export function fitScale(available:number,natural:number){
  return available>0&&natural>available ? available/natural : 1;
}

/** Coordinates are relative to the first rendered cell, including scroll and scaling. */
export function terminalCell(x:number,y:number,cell:Pick<DOMRect,"left"|"top"|"width"|"height">){
  return {x:1+Math.floor((x-cell.left)/cell.width),y:1+Math.floor((y-cell.top)/cell.height)};
}
