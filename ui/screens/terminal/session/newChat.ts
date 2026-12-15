import type { Catalog } from "../../../services/agents";
import type { Project, Provider as CatalogProvider } from "../../../services/bake";

/** 새 채팅이 시작할 에이전트 — 터미널의 Choice와 같은 모양(빈 effort는 CLI 기본). */
export interface ChatModel { provider: string; model: string; effort: string; when?: string }
/** 프로젝트의 역할 하나. key는 bake가 라우팅에 쓰는 이름(키가 비면 노드 이름). */
export interface ChatRole { key: string; name: string; models: ChatModel[] }

/** 단독 세션. 이 키의 역할 노드는 목록에서 빠진다. */
export const STANDALONE = "standalone";

/** Entry 노드와 엣지로 바로 이어진 역할 노드들과, 각 역할 아래 모델 노드에서 켠 모델. 같은 키는 처음 것만. */
export function chatRoles(project: Pick<Project, "nodes" | "edges">): ChatRole[] {
  const entries = new Set(project.nodes.filter((n) => n.kind === "Entry").map((n) => n.id));
  const linked = new Set(project.edges.flatMap((e) =>
    entries.has(e.from) ? [e.to] : entries.has(e.to) ? [e.from] : []));
  const roles: ChatRole[] = [];
  for (const node of project.nodes) {
    if (node.kind !== "Role" || !linked.has(node.id)) continue;
    const key = node.key?.trim() || node.name.trim();
    if (!key || key === STANDALONE || roles.some((role) => role.key === key)) continue;
    const models = (node.docked ?? [])
      .map((id) => project.nodes.find((n) => n.id === id))
      .filter((n) => n?.kind === "Model")
      .flatMap((n) => n?.choices ?? [])
      .filter((c) => !c.off && c.provider && c.model)
      .map((c) => ({ provider: c.provider, model: c.model, effort: c.effort ?? "", when: c.when }));
    roles.push({ key, name: node.name.trim() || key, models });
  }
  return roles;
}

/** 모델 노드들이 함께 쓰는 모델 정의를 provider · model · effort 한 줄씩 펼친 것. */
export function catalogModels(catalog: readonly CatalogProvider[]): ChatModel[] {
  return catalog.flatMap((p) => p.models.flatMap((m) =>
    m.efforts.length
      ? m.efforts.map((e) => ({ provider: p.name, model: m.name, effort: e.name, when: e.when ?? m.when }))
      : [{ provider: p.name, model: m.name, effort: "", when: m.when }]));
}

export const modelKey = (m: ChatModel) => [m.provider, m.model, m.effort].join("\t");

export const familyKey = (m:ChatModel) => [m.provider,m.model].join("\t");

export function chatSelection(roles:ChatRole[], catalog:ChatModel[], roleKey:string, selected:string, agents?:Catalog, trial?:ChatModel) {
  const role = roles.find(r=>r.key===roleKey);
  const models = [...(role?.models.length ? role.models : catalog)];
  const keys = new Set(models.map(modelKey));
  for(const provider of agents?.providers??[]){
    for(const model of provider.models){
      // A listed model gains only the efforts typed in for it; a typed-in model brings all of its own.
      const family=familyKey({provider:provider.key,model:model.id,effort:""});
      if(!model.custom&&!models.some(m=>familyKey(m)===family))continue;
      // A typed-in model runs without an effort only when its CLI takes none.
      for(const effort of model.custom?(model.efforts.length?model.efforts:[""]):model.custom_efforts){
        const extra={provider:provider.key,model:model.id,effort};
        if(keys.has(modelKey(extra)))continue;
        keys.add(modelKey(extra));
        models.push(extra);
      }
    }
  }
  if(trial){
    const provider=agents?.providers.find(p=>p.key===trial.provider);
    const levels=provider?.models.find(m=>m.id===trial.model)?.efforts??provider?.efforts??[];
    for(const effort of new Set(["",...levels,trial.effort])){
      const extra={...trial,effort};
      if(!keys.has(modelKey(extra)))models.push(extra);
    }
  }
  const picked = models.find(m=>modelKey(m)===selected)
    ?? (agents?.recent??[]).map(r=>models.find(m=>modelKey(m)===modelKey(r))).find(Boolean)
    ?? models[0];
  const families = [...new Map(models.map(m=>[familyKey(m),m])).values()];
  const efforts = picked ? models.filter(m=>familyKey(m)===familyKey(picked)) : [];
  return {role:role?.key ?? STANDALONE,models,picked,families,efforts,fallback:!!role&&!role.models.length};
}

/** Providers, and the models under each, the most recently started first; the rest keep their order. */
export function recentFirst(models:ChatModel[], recent:readonly Pick<ChatModel,"provider"|"model">[]){
  const rank=(found:(r:Pick<ChatModel,"provider"|"model">)=>boolean)=>{
    const at=recent.findIndex(found);
    return at<0?recent.length:at;
  };
  const order=<T,>(items:T[],score:(item:T)=>number)=>items
    .map((item,i)=>({item,score:score(item),i}))
    .sort((a,b)=>a.score-b.score||a.i-b.i)
    .map(x=>x.item);
  const providers=[...new Set(models.map(m=>m.provider))];
  return order(providers,p=>rank(r=>r.provider===p)).map(provider=>({
    provider,
    families:order([...new Map(models.filter(m=>m.provider===provider).map(m=>[familyKey(m),m])).values()],
      m=>rank(r=>r.provider===provider&&r.model===m.model)),
  }));
}
