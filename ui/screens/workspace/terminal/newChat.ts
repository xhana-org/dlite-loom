import { createSignal } from "solid-js";
import { closeDialog, openDialog } from "../interactions/dialog";
import { buildNewChatDialog, catalogModels, chatRoles, STANDALONE, type ChatModel } from "../interactions/dialogs";
import { defaultCatalog } from "../state/models";
import { work as w } from "../state/workspaceStore";

// The last role and model picked stay picked for the next new chat in any tab.
const [role,setRole] = createSignal(STANDALONE);
const [model,setModel] = createSignal("");
const [busy,setBusy] = createSignal(false);
const [failure,setFailure] = createSignal("");

/** Opens the new-chat dialog for one tab. Roles and models come from the project open in the graph. */
export function openNewChat(tab:{ ready:()=>boolean; launch:(model:ChatModel, role:string)=>Promise<string|null> }) {
  setFailure(()=>"");
  openDialog("new-chat",()=>buildNewChatDialog({
    roles:chatRoles(w.state.project),
    catalog:catalogModels(w.state.project.catalog ?? defaultCatalog),
    role:role(), model:model(), ready:tab.ready(), busy:busy(), failure:failure(),
    pickRole:key=>{ setRole(()=>key); setModel(()=>""); },
    pickModel:key=>setModel(()=>key),
    create:(picked,as)=>void start(tab,picked,as),
    close:()=>closeDialog("new-chat"),
  }));
}

async function start(tab:{ launch:(model:ChatModel, role:string)=>Promise<string|null> }, picked:ChatModel, as:string) {
  if(busy())return;
  setBusy(()=>true);
  setFailure(()=>"");
  const problem = await tab.launch(picked,as);
  setBusy(()=>false);
  if(problem)setFailure(()=>problem);
  else closeDialog("new-chat");
}
