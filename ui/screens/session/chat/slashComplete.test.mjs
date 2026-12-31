import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchSlashCommand } from "./slashComplete.ts";

const COMMANDS = [
  { name: "compact", description: "Compact conversation", hint: "optional instructions" },
  { name: "clear", description: "Clear conversation" },
  { name: "/review", description: "Review changes" },
];

describe("matchSlashCommand", () => {
  it("suggests the first provider command when only `/` is typed", () => {
    const hit = matchSlashCommand("/", COMMANDS);
    assert.deepEqual(hit, {
      command: COMMANDS[0],
      typed: "/",
      completion: "compact",
      accepted: "/compact ",
      hint: "optional instructions",
    });
  });

  it("completes prefix matches case-insensitively and preserves typed prefix", () => {
    const hit = matchSlashCommand("/Cl", COMMANDS);
    assert.deepEqual(hit, {
      command: COMMANDS[1],
      typed: "/Cl",
      completion: "ear",
      accepted: "/clear",
      hint: "",
    });
  });

  it("strips any leading slash from provider command names", () => {
    const hit = matchSlashCommand("/re", COMMANDS);
    assert.equal(hit?.completion, "view");
    assert.equal(hit?.accepted, "/review");
  });

  it("returns null once a command without arguments is fully typed", () => {
    assert.equal(matchSlashCommand("/clear", COMMANDS), null);
  });

  it("offers trailing space + hint when a command with arguments is fully typed", () => {
    const hit = matchSlashCommand("/compact", COMMANDS);
    assert.equal(hit?.completion, "");
    assert.equal(hit?.accepted, "/compact ");
    assert.equal(hit?.hint, "optional instructions");
  });

  it("shows non-insertable hint after the trailing space until arguments are typed", () => {
    const afterSpace = matchSlashCommand("/compact ", COMMANDS);
    assert.equal(afterSpace?.completion, "");
    assert.equal(afterSpace?.accepted, "");
    assert.equal(afterSpace?.hint, "optional instructions");

    assert.equal(matchSlashCommand("/compact focus on tests", COMMANDS), null);
    assert.equal(matchSlashCommand("/clear ", COMMANDS), null);
  });

  it("ignores non-slash text, multiline drafts, empty lists, and unmatched queries", () => {
    assert.equal(matchSlashCommand("", COMMANDS), null);
    assert.equal(matchSlashCommand("hello /compact", COMMANDS), null);
    assert.equal(matchSlashCommand("/co\nmore", COMMANDS), null);
    assert.equal(matchSlashCommand("/co", []), null);
    assert.equal(matchSlashCommand("/zzz", COMMANDS), null);
  });
});
