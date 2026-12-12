import type { JSX } from "@solidjs/web";
import { Lexer, type Token, type Tokens } from "marked";
import * as css from "./Terminal.css";

/** An answer as the model wrote it (markdown, from the agent's own log), drawn as elements: the text
 * is never read as HTML, so nothing in it can run, load or restyle the page. Tables are real tables,
 * so the terminal's width never shapes them. */
export function Markdown(props:{text:string}){
  return <div class={css.markdown}>{blocks(Lexer.lex(props.text,{gfm:true}))}</div>;
}

function blocks(tokens:Token[]):JSX.Element[]{
  return tokens.map(block);
}

function block(token:Token):JSX.Element{
  const t=token as Tokens.Generic;
  switch(token.type){
    case "space": case "def": return null;
    case "hr": return <hr/>;
    case "heading": return heading((t as Tokens.Heading).depth,inline(t.tokens));
    case "paragraph": return <p>{inline(t.tokens)}</p>;
    case "blockquote": return <blockquote>{blocks(t.tokens??[])}</blockquote>;
    case "code": return <pre class={css.codeBlock} data-lang={(t as Tokens.Code).lang||undefined}><code>{t.text}</code></pre>;
    case "list": {
      const list=t as Tokens.List;
      const items=list.items.map(item=>
        <li data-task={item.task?(item.checked?"done":"open"):undefined}>{blocks(item.tokens.filter(i=>i.type!=="checkbox"))}</li>);
      return list.ordered?<ol start={typeof list.start==="number"?list.start:undefined}>{items}</ol>:<ul>{items}</ul>;
    }
    case "table": {
      const table=t as Tokens.Table;
      const align=(a:Tokens.TableCell["align"])=>a?{"text-align":a}:undefined;
      // A wide table scrolls on its own; the page around it never does.
      return <div class={css.table}><table>
        <thead><tr>{table.header.map(cell=><th style={align(cell.align)}>{inline(cell.tokens)}</th>)}</tr></thead>
        <tbody>{table.rows.map(row=><tr>{row.map(cell=><td style={align(cell.align)}>{inline(cell.tokens)}</td>)}</tr>)}</tbody>
      </table></div>;
    }
    // Text at block level (a tight list item) and HTML both stay text.
    case "text": return t.tokens?<p>{inline(t.tokens)}</p>:<p>{t.text}</p>;
    default: return <p>{token.raw}</p>;
  }
}

function heading(depth:number,children:JSX.Element){
  switch(depth){
    case 1: return <h1>{children}</h1>;
    case 2: return <h2>{children}</h2>;
    case 3: return <h3>{children}</h3>;
    case 4: return <h4>{children}</h4>;
    case 5: return <h5>{children}</h5>;
    default: return <h6>{children}</h6>;
  }
}

function inline(tokens:Token[]|undefined):JSX.Element[]{
  return (tokens??[]).map(token=>{
    const t=token as Tokens.Generic;
    switch(token.type){
      case "strong": return <strong>{inline(t.tokens)}</strong>;
      case "em": return <em>{inline(t.tokens)}</em>;
      case "del": return <del>{inline(t.tokens)}</del>;
      case "codespan": return <code>{t.text}</code>;
      case "br": return <br/>;
      // A link never navigates the app's own page: its address shows on hover and copies with the text.
      case "link": return <span class={css.mdLink} title={(t as Tokens.Link).href}>{inline(t.tokens)}</span>;
      // An image is not loaded: its alt text and address stay text.
      case "image": return <span>{t.text}</span>;
      case "text": return t.tokens?inline(t.tokens):t.text;
      case "escape": return t.text;
      default: return token.raw;
    }
  });
}
