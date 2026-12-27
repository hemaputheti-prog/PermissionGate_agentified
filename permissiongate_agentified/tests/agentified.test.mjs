import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { buildPolicy, validateWorkflow, workflowFromPolicy } from "../src/engine/policyEngine.js";
import { ACTION_TEMPLATES } from "../src/data/actionTemplates.js";
import { registerSiteActions, runFrontAgentRead } from "./test-environment.mjs";

const { registry, scope, invoke } = await registerSiteActions("permissiongate");
const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));

test("manifest actions are registered as local-only page actions", () => {
  const actions = registry.catalog(scope);
  assert.deepEqual(manifest.actions.agentTools, actions.map(action => action.name));
  assert.ok(actions.every(action => action.availability === "local-only"));
  assert.equal(actions.find(action => action.name === "export_policy").effect, "irreversible");
  assert.ok(actions.every(action => !action.description.includes("TODO")));
});

test("front agent can call the state reader through the runtime", async () => {
  const { model, result } = await runFrontAgentRead(registry, "permissiongate", "get_policy_state");
  assert.ok(model.toolNames(0).includes("website_get_policy_state"));
  assert.equal(model.toolResults(1)[0].status, "succeeded");
  assert.match(result.text, /read the current page state/i);
});

test("PermissionGate policy exports can be imported as a new editable workflow", () => {
  const now = "2026-01-01T00:00:00.000Z";
  const template = ACTION_TEMPLATES.find(action => action.identifier === "draft_email");
  const workflow = {
    id: "workflow-source",
    name: "Support workflow",
    description: "Review support email drafts.",
    createdAt: now,
    updatedAt: now,
    actions: [{
      id: "action-draft",
      identifier: template.identifier,
      name: template.name,
      description: template.description,
      category: template.category,
      parameters: "{\"recipient\":\"support\"}",
      risk: "medium",
      permission: "require_explicit_approval",
      approval: {
        scope: "workflow",
        duration: "session",
        resetAfterSession: true,
        title: "Approval required",
        message: "Review every message before use.",
        warning: "Check the recipient.",
        approveLabel: "Approve request",
        denyLabel: "Deny"
      },
      notes: "Keep review in the loop."
    }],
    connections: []
  };
  const policy = buildPolicy(workflow);
  const imported = workflowFromPolicy(policy, "workflow-imported");

  assert.equal(imported.id, "workflow-imported");
  assert.equal(imported.actions[0].approval.message, workflow.actions[0].approval.message);
  assert.equal(validateWorkflow(imported).valid, true);
  assert.deepEqual(buildPolicy(imported), { ...policy, workflow_id: "workflow-imported" });
  assert.throws(() => workflowFromPolicy({ actions: [] }, "workflow-invalid"), /PermissionGate policy JSON export/);
});

test("workflow tools create, configure, save and protect a policy export", async () => {
  const initial = await invoke("get_policy_state");
  assert.equal(initial.status, "succeeded");
  assert.equal(initial.result.workflow, null);

  const created = await invoke("create_workflow", {
    name: "Support workflow",
    description: "A local draft"
  });
  assert.equal(created.result.ok, true);

  const nameField = document.getElementById("workflow-name");
  nameField.value = "";
  nameField.dispatch("input", { target: nameField });
  nameField.focused = false;
  const rejectedSave = await invoke("save_workflow");
  assert.equal(rejectedSave.result.ok, false);
  assert.equal(nameField.focused, false, "An agent save must not move focus into the page form.");

  document.getElementById("save-workflow").dispatch("click");
  assert.equal(nameField.focused, true, "The manual save button should retain its focus-on-error behavior.");
  nameField.value = "Support workflow";
  nameField.dispatch("input", { target: nameField });

  const added = await invoke("add_action", { templateId: "draft_email" });
  assert.equal(added.result.ok, true);
  const actionId = added.result.state.workflow.actions[0].id;
  const configured = await invoke("configure_action", {
    actionId,
    risk: "medium",
    permission: "require_explicit_approval",
    approvalMessage: "PRIVATE_APPROVAL_MESSAGE"
  });
  assert.equal(configured.result.ok, true);
  assert.equal(configured.result.state.workflow.actions[0].hasApprovalMessage, true);
  assert.doesNotMatch(JSON.stringify(configured.result), /PRIVATE_APPROVAL_MESSAGE/);

  const saved = await invoke("save_workflow");
  assert.equal(saved.result.ok, true);
  assert.equal(saved.result.state.savedWorkflowCount, 1);

  const state = await invoke("get_policy_state");
  const stale = await invoke("export_policy", { expectedVersion: state.result.draftVersion - 1 });
  assert.equal(stale.status, "succeeded");
  assert.equal(stale.result.ok, false);
  assert.match(stale.result.reason, /changed after it was read/i);

  const latest = await invoke("get_policy_state");
  let confirmedAction;
  const exported = await invoke("export_policy", {
    expectedVersion: latest.result.draftVersion
  }, async items => {
    confirmedAction = items[0];
    return true;
  });
  assert.equal(confirmedAction.action, "export_policy");
  assert.equal(confirmedAction.effect, "irreversible");
  assert.equal(exported.status, "succeeded");
  assert.equal(exported.result.ok, true);
  assert.equal(exported.result.actionCount, 1);
});

test("manual policy import confirms before replacing unsaved work", async () => {
  const policy = {
    policy_name: "Imported policy",
    version: "1.0",
    workflow_id: "source-workflow",
    description: "Imported for editing.",
    design_mode: "manual",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    actions: [{
      action_id: "source-action",
      action: "read_file",
      name: "Read File",
      description: "Read the contents of a file.",
      category: "file_operations",
      parameters: {},
      risk_level: "low",
      permission: "auto_run",
      approval: null,
      notes: ""
    }],
    connections: []
  };
  const fileInput = document.getElementById("import-policy-file");
  const nameField = document.getElementById("workflow-name");
  nameField.value = "Unsaved workflow";
  nameField.dispatch("input", { target: nameField });
  fileInput.files = [{
    name: "policy.json",
    type: "application/json",
    size: JSON.stringify(policy).length,
    text: async () => JSON.stringify(policy)
  }];
  let confirmation;
  const previousConfirm = window.confirm;
  window.confirm = message => {
    confirmation = message;
    return true;
  };
  try {
    fileInput.dispatch("change", { target: fileInput });
    await new Promise(resolve => setImmediate(resolve));
  } finally {
    window.confirm = previousConfirm;
  }

  assert.match(confirmation, /discard the current unsaved workflow changes/i);
  const imported = await invoke("get_policy_state");
  assert.equal(imported.result.workflow.name, "Imported policy");
  assert.notEqual(imported.result.workflow.id, policy.workflow_id);
});
