
/** Coordinates are relative to the first rendered cell, including scroll and scaling. */
export function terminalCell(x:number,y:number,cell:Pick<DOMRect,"left"|"top"|"width"|"height">){
  return {x:1+Math.floor((x-cell.left)/cell.width),y:1+Math.floor((y-cell.top)/cell.height)};
}
