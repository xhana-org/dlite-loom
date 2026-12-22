import { createEffect, createSignal } from "solid-js";
import { can } from "../../services/host";
import type { AgentInfo, XhanaRule } from "../../services/agents";
import { closeDialog, openDialog, openedDialog } from "../../shared/interactions/dialog";
import { buildXhanaRuleDialog } from "../../shared/interactions/dialogs";
import { allowXhanaFor, refreshRegistry, registry } from "../../shared/state/agentRegistry";
import { changeSetting, setting } from "../../shared/state/settings";

// Offers, once a run, to add the rule that lets `xhana` run without asking to an installed agent's
// own rules file, when the backend says the file lacks it. Nothing is written until the user
// presses 허용. 허용 안 함 is kept in the settings, so the offer stops for that agent; closing
// writes nothing and asks again next run. The agent permission section of the settings can still
// add it at any time.

const ID = "xhana-rule";
const KEY = "agents.xhanaRule";
const asked = new Set<string>();
const [failure, setFailure] = createSignal<string | null>(null);

/** The first installed agent whose rules file lacks the rule, not declined and not asked this run. */
function waiting() {
  const current = registry();
  if (!current) return;
  const declined = setting(KEY) ?? {};
  for (const agent of current.agents) {
    const rule = current.rules[agent.key];
    if (rule?.present === false && declined[agent.key] !== "declined" && !asked.has(agent.key)) return { agent, rule };
  }
}

function offer(agent: AgentInfo, rule: XhanaRule) {
  asked.add(agent.key);
  setFailure(() => null);
  const close = () => closeDialog(ID);
  openDialog(ID, () => buildXhanaRuleDialog({
    name: agent.name,
    file: rule.file,
    rule: rule.rule,
    failure: failure(),
    allow: () => allowXhanaFor(agent.key).then(close, (code) => setFailure(() => typeof code === "string" ? code : "WRITE")),
    decline: () => { close(); void changeSetting(KEY, { [agent.key]: "declined" }).catch(console.error); },
    close,
  }));
}

/** Watches the agents from the calling component; only a caller who may change things is offered.
 * Another dialog on screen holds the offer back until it closes. */
export function offerXhanaRule() {
  createEffect(() => can("manage") && !registry(), needed => {
    if (needed) void refreshRegistry().catch(() => {});
  });
  createEffect(() => can("manage"), allowed => {
    if (!allowed) closeDialog(ID);
  });
  createEffect(() => can("manage") && !openedDialog() ? waiting() : undefined, candidate => {
    if (candidate) offer(candidate.agent, candidate.rule);
  });
}
