import { ACTION_CATEGORIES, ACTION_TEMPLATES } from "./data/actionTemplates.js";
import {
  APPROVAL_DURATIONS,
  APPROVAL_SCOPES,
  PERMISSION_LEVELS,
  RISK_LEVELS,
  buildPolicy,
  createEmptyWorkflow,
  createLinearConnections,
  createWorkflowAction,
  validateWorkflow,
  workflowFromPolicy
} from "./engine/policyEngine.js";
import { createId, loadStore, saveStore } from "./utils/storage.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const CATEGORY_LABELS = new Map(ACTION_CATEGORIES.map(item => [item.id, item.label]));
const PERMISSION_LABELS = new Map(PERMISSION_LEVELS.map(item => [item.id, item.label]));
const RISK_LABELS = new Map(RISK_LEVELS.map(item => [item.id, item.label]));
const MAX_POLICY_FILE_BYTES = 5 * 1024 * 1024;

let store = { workflows: [], exportedPolicies: [] };
let storageAvailable = true;
let activeWorkflow = null;
let selectedActionId = null;
let toastTimer = null;
let draftVersion = 0;

function touchDraft() {
  draftVersion += 1;
}

function escapeHTML(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function dateText(value) {
  if (!value) return "Not dated";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not dated" : date.toLocaleString();
}

function showToast(message, type = "success") {
  const toast = $("#app-toast");
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.className = type;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
}

function persistStore(nextStore = store) {
  if (!storageAvailable) {
    showToast("Browser storage is unavailable. Changes cannot be saved on this device.", "error");
    return false;
  }
  try {
    saveStore(nextStore);
    store = nextStore;
    return true;
  } catch (error) {
    showToast(error.message, "error");
    return false;
  }
}

function currentAction() {
  return activeWorkflow && activeWorkflow.actions.find(action => action.id === selectedActionId) || null;
}

function escapeAttribute(value) {
  return escapeHTML(value);
}

function renderPermissionOptions(action) {
  $("#permission-options").innerHTML = PERMISSION_LEVELS.map(level => `
    <label class="permission-choice choice-${level.color}">
      <input type="radio" name="action-permission" value="${level.id}" ${action.permission === level.id ? "checked" : ""}>
      <span><b>${level.label}</b><small>${level.description}</small></span>
    </label>`).join("");
}

function renderSelectOptions(select, options, currentValue, placeholder) {
  select.innerHTML = `${placeholder ? `<option value="">${escapeHTML(placeholder)}</option>` : ""}${options.map(option =>
    `<option value="${escapeAttribute(option.id)}">${escapeHTML(option.label)}</option>`).join("")}`;
  select.value = currentValue || "";
}

function renderActionLibrary() {
  const query = $("#action-search").value.trim().toLowerCase();
  const filtered = ACTION_TEMPLATES.filter(template =>
    `${template.name} ${template.description} ${CATEGORY_LABELS.get(template.category)}`.toLowerCase().includes(query)
  );
  const groups = ACTION_CATEGORIES.filter(category => category.id !== "custom").map(category => {
    const items = filtered.filter(template => template.category === category.id);
    if (!items.length) return "";
    return `<section class="library-category"><h4>${escapeHTML(category.label)}</h4>${items.map(template =>
      `<button class="library-action" data-add-template="${escapeAttribute(template.identifier)}" title="${escapeAttribute(template.description)}"><span>＋</span>${escapeHTML(template.name)}</button>`
    ).join("")}</section>`;
  }).join("");
  $("#action-library-list").innerHTML = groups || `<div class="library-empty">No matching actions. Create a custom action if needed.</div>`;
}

function permissionClass(permission) {
  return PERMISSION_LABELS.has(permission) ? `permission-${permission}` : "";
}

function renderWorkflowCanvas() {
  const canvas = $("#workflow-canvas");
  const actions = activeWorkflow ? activeWorkflow.actions : [];
  $("#canvas-count").textContent = `${actions.length} ACTION${actions.length === 1 ? "" : "S"}`;
  $("#workflow-empty").hidden = actions.length > 0;
  canvas.hidden = actions.length === 0;
  if (!actions.length) {
    canvas.replaceChildren();
    return;
  }

  canvas.innerHTML = actions.map((action, index) => {
    const selected = action.id === selectedActionId;
    const permissionLabel = PERMISSION_LABELS.get(action.permission);
    const riskLabel = RISK_LABELS.get(action.risk);
    const permissionBadge = permissionLabel
      ? `<span class="node-badge ${permissionClass(action.permission)}">${escapeHTML(permissionLabel)}</span>`
      : `<span class="node-badge missing">Permission needed</span>`;
    const riskBadge = riskLabel
      ? `<span class="node-badge">${escapeHTML(riskLabel)}</span>`
      : `<span class="node-badge missing">Risk needed</span>`;
    return `<div class="workflow-node-wrap">
      <article class="workflow-node ${permissionClass(action.permission)} ${selected ? "selected" : ""}" data-select-action="${escapeAttribute(action.id)}" tabindex="0" role="button" aria-label="Configure ${escapeAttribute(action.name || "unnamed action")}">
        <div class="node-topline"><span class="node-index">STEP ${String(index + 1).padStart(2, "0")}</span><span class="node-actions">
          <button type="button" data-node-action="up" data-action-id="${escapeAttribute(action.id)}" aria-label="Move ${escapeAttribute(action.name)} earlier" ${index === 0 ? "disabled" : ""}>↑</button>
          <button type="button" data-node-action="down" data-action-id="${escapeAttribute(action.id)}" aria-label="Move ${escapeAttribute(action.name)} later" ${index === actions.length - 1 ? "disabled" : ""}>↓</button>
          <button type="button" data-node-action="remove" data-action-id="${escapeAttribute(action.id)}" aria-label="Remove ${escapeAttribute(action.name)}">×</button>
        </span></div>
        <h4>${escapeHTML(action.name || "Unnamed action")}</h4><p>${escapeHTML(action.description || "No description provided.")}</p>
        <div class="node-badges">${permissionBadge}${riskBadge}</div>
      </article>
      ${index < actions.length - 1 ? '<span class="node-connector" aria-hidden="true"></span>' : ""}
    </div>`;
  }).join("");
}

function renderConfiguration(action = currentAction()) {
  const form = $("#action-config-form");
  $("#action-config-empty").hidden = !!action;
  $("#selected-action-hint").textContent = action ? `Editing ${action.name || "unnamed action"}` : "Select an action on the canvas to edit its settings.";
  form.hidden = !action;
  if (!action) return;

  $("#config-name").value = action.name;
  $("#config-identifier").value = action.identifier;
  $("#config-description").value = action.description;
  $("#config-parameters").value = action.parameters;
  $("#config-notes").value = action.notes;
  renderSelectOptions($("#config-category"), ACTION_CATEGORIES, action.category);
  renderSelectOptions($("#config-risk"), RISK_LEVELS, action.risk, "Choose risk");
  renderPermissionOptions(action);

  const approvalRequired = action.permission === "ask_user_once" || action.permission === "require_explicit_approval";
  $("#approval-config").hidden = !approvalRequired;
  $("#once-config").hidden = action.permission !== "ask_user_once";
  renderSelectOptions($("#approval-scope"), APPROVAL_SCOPES, action.approval.scope);
  renderSelectOptions($("#approval-duration"), APPROVAL_DURATIONS, action.approval.duration);
  $("#approval-reset").checked = !!action.approval.resetAfterSession;
  $("#approval-title").value = action.approval.title;
  $("#approval-message").value = action.approval.message;
  $("#approval-warning").value = action.approval.warning;
  $("#approval-approve-label").value = action.approval.approveLabel;
  $("#approval-deny-label").value = action.approval.denyLabel;
  const warning = (action.risk === "high" || action.risk === "critical") && action.permission === "auto_run";
  $("#risk-warning").hidden = !warning;
  $("#risk-warning").textContent = warning
    ? `${RISK_LABELS.get(action.risk)} action is assigned Auto-Run. Review and confirm this choice; PermissionGate will not change it automatically.`
    : "";
  $("#action-form-error").hidden = true;
}

function policyForActive() {
  if (!activeWorkflow) return null;
  return buildPolicy(activeWorkflow);
}

function renderPolicyAndValidation() {
  const workflow = activeWorkflow;
  if (!workflow) return;
  const result = validateWorkflow(workflow);
  const badge = $("#validation-badge");
  badge.className = `validation-badge ${result.valid ? "valid" : "invalid"}`;
  badge.textContent = result.valid ? "VALID" : `${result.errors.length} ISSUE${result.errors.length === 1 ? "" : "S"}`;
  $("#validation-summary").className = `validation-summary ${result.valid ? "valid" : ""}`;
  $("#validation-summary").textContent = result.valid
    ? result.warnings.length
      ? `Configuration is valid, with ${result.warnings.length} warning${result.warnings.length === 1 ? "" : "s"} to review.`
      : "Configuration is valid and ready to export."
    : `${result.errors.length} configuration issue${result.errors.length === 1 ? "" : "s"} to resolve before export.`;

  $("#validation-list").innerHTML = [
    ...result.errors.map(item => ({ ...item, warning: false })),
    ...result.warnings.map(item => ({ ...item, warning: true }))
  ].map(item => `<div class="validation-item ${item.warning ? "warning" : ""}">
    <span class="validation-item-icon">${item.warning ? "!" : "×"}</span><span>${escapeHTML(item.message)}</span>
    ${item.actionId ? `<button type="button" data-validation-action="${escapeAttribute(item.actionId)}">Review</button>` : ""}
  </div>`).join("");

  const policy = policyForActive();
  $("#policy-json").textContent = JSON.stringify(policy, null, 2);
  renderWorkflowCanvas();
}

function permissionCounts(workflows) {
  const counts = { auto_run: 0, ask_user_once: 0, require_explicit_approval: 0 };
  workflows.forEach(workflow => workflow.actions.forEach(action => {
    if (Object.prototype.hasOwnProperty.call(counts, action.permission)) counts[action.permission] += 1;
  }));
  return counts;
}

function distributionRow(label, count, total, className) {
  const percent = total ? Math.round(count / total * 100) : 0;
  return `<div class="distribution-row"><span>${escapeHTML(label)}</span><div class="bar-track"><div class="bar-fill ${className}" style="width:${percent}%"></div></div><b>${count}</b></div>`;
}

function riskCounts(workflows) {
  const counts = { low: 0, medium: 0, high: 0, critical: 0 };
  workflows.forEach(workflow => workflow.actions.forEach(action => {
    if (Object.prototype.hasOwnProperty.call(counts, action.risk)) counts[action.risk] += 1;
  }));
  return counts;
}

function workflowSummary(workflow) {
  const counts = permissionCounts([workflow]);
  return `${workflow.actions.length} action${workflow.actions.length === 1 ? "" : "s"} · ${counts.auto_run} auto · ${counts.ask_user_once} ask once · ${counts.require_explicit_approval} explicit`;
}

function renderDashboard() {
  const workflows = store.workflows;
  const actions = workflows.flatMap(workflow => workflow.actions);
  const permissions = permissionCounts(workflows);
  const risks = riskCounts(workflows);
  $("#history-count").textContent = String(workflows.length);
  $("#stat-actions").textContent = String(actions.length);
  $("#stat-auto").textContent = String(permissions.auto_run);
  $("#stat-once").textContent = String(permissions.ask_user_once);
  $("#stat-explicit").textContent = String(permissions.require_explicit_approval);
  $("#stat-workflows").textContent = String(workflows.length);

  $("#permission-distribution").innerHTML = [
    distributionRow("Auto-Run", permissions.auto_run, actions.length, "auto"),
    distributionRow("Ask User Once", permissions.ask_user_once, actions.length, "once"),
    distributionRow("Explicit approval", permissions.require_explicit_approval, actions.length, "explicit")
  ].join("");
  $("#permission-empty").classList.toggle("visible", actions.length === 0);

  const riskTotal = Object.values(risks).reduce((sum, count) => sum + count, 0);
  $("#risk-distribution").innerHTML = [
    distributionRow("Low risk", risks.low, riskTotal, "low"),
    distributionRow("Medium risk", risks.medium, riskTotal, "medium"),
    distributionRow("High risk", risks.high, riskTotal, "high"),
    distributionRow("Critical risk", risks.critical, riskTotal, "critical")
  ].join("");
  $("#risk-empty").classList.toggle("visible", riskTotal === 0);

  const recent = workflows.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
  $("#recent-workflows").innerHTML = recent.map(workflow => `
    <div class="recent-item"><div class="recent-item-main"><b>${escapeHTML(workflow.name || "Untitled workflow")}</b><small>${escapeHTML(workflowSummary(workflow))}</small></div>
      <div class="recent-actions"><button class="button button-quiet" data-open-workflow="${escapeAttribute(workflow.id)}">Open</button></div></div>`).join("");

  const exports = store.exportedPolicies.slice().sort((a, b) => b.exportedAt.localeCompare(a.exportedAt)).slice(0, 5);
  $("#recent-exports").innerHTML = exports.map(item => `
    <div class="recent-item"><div class="recent-item-main"><b>${escapeHTML(item.policyName)}</b><small>${escapeHTML(dateText(item.exportedAt))} · ${escapeHTML(item.actionCount)} action${item.actionCount === 1 ? "" : "s"}</small></div>
      <div class="recent-actions"><button class="button button-quiet" data-download-export="${escapeAttribute(item.id)}">Download</button></div></div>`).join("");
  $("#exports-empty").hidden = exports.length > 0;
}

function renderHistory() {
  const workflows = store.workflows.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  $("#history-empty").hidden = workflows.length > 0;
  $("#history-list").innerHTML = workflows.map(workflow => {
    const validation = validateWorkflow(workflow);
    const counts = permissionCounts([workflow]);
    return `<article class="history-card"><div class="history-card-top"><div><h3>${escapeHTML(workflow.name || "Untitled workflow")}</h3><p>${escapeHTML(workflow.description || "No workflow description.")}</p></div><span class="validation-badge ${validation.valid ? "valid" : "invalid"}">${validation.valid ? "VALID" : `${validation.errors.length} ISSUES`}</span></div>
      <div class="history-meta"><span>${workflow.actions.length} action${workflow.actions.length === 1 ? "" : "s"}</span><span>Created ${escapeHTML(dateText(workflow.createdAt))}</span><span>Updated ${escapeHTML(dateText(workflow.updatedAt))}</span></div>
      <div class="history-permissions"><span class="history-pill auto">${counts.auto_run} Auto-Run</span><span class="history-pill once">${counts.ask_user_once} Ask Once</span><span class="history-pill explicit">${counts.require_explicit_approval} Explicit</span></div>
      <div class="history-card-actions"><button class="button button-quiet" data-open-workflow="${escapeAttribute(workflow.id)}">Open and edit</button><button class="button button-quiet" data-history-export="${escapeAttribute(workflow.id)}">Export policy</button><button class="button button-danger" data-delete-workflow="${escapeAttribute(workflow.id)}">Delete</button></div>
    </article>`;
  }).join("");
}

function renderAll() {
  renderActionLibrary();
  renderDashboard();
  renderHistory();
  renderConfiguration();
  renderPolicyAndValidation();
}

function agentState() {
  const validation = activeWorkflow ? validateWorkflow(activeWorkflow) : null;
  return {
    workflow: activeWorkflow ? {
      id: activeWorkflow.id,
      name: activeWorkflow.name,
      description: activeWorkflow.description,
      version: draftVersion,
      actions: activeWorkflow.actions.map(action => ({
        id: action.id,
        identifier: action.identifier,
        name: action.name,
        description: action.description,
        category: action.category,
        risk: action.risk,
        permission: action.permission,
        approvalScope: action.approval.scope,
        approvalDuration: action.approval.duration,
        hasApprovalMessage: Boolean(action.approval.message.trim())
      })),
      connections: activeWorkflow.connections.map(connection => ({ ...connection }))
    } : null,
    draftVersion,
    savedWorkflowCount: store.workflows.length,
    actionTemplates: ACTION_TEMPLATES.map(({ identifier, name, description, category }) => ({
      identifier,
      name,
      description,
      category: CATEGORY_LABELS.get(category)
    })),
    validation: validation ? {
      valid: validation.valid,
      errors: validation.errors.map(({ code, message }) => ({ code, message })),
      warnings: validation.warnings.map(({ code, message }) => ({ code, message }))
    } : null
  };
}

function createAgentWorkflow(name, description) {
  if (activeWorkflow && hasUnsavedChanges(activeWorkflow)) {
    return { ok: false, reason: "Save or finish the current unsaved workflow before starting another." };
  }
  const cleanName = typeof name === "string" ? name.trim() : "";
  const cleanDescription = typeof description === "string" ? description.trim() : "";
  if (!cleanName || cleanName.length > 100) {
    return { ok: false, reason: "Workflow name must contain 1 to 100 characters.", field: "name" };
  }
  if (cleanDescription.length > 300) {
    return { ok: false, reason: "Workflow description must be 300 characters or fewer.", field: "description" };
  }
  activeWorkflow = createEmptyWorkflow(createId("workflow"));
  activeWorkflow.name = cleanName;
  activeWorkflow.description = cleanDescription;
  selectedActionId = null;
  touchDraft();
  syncWorkflowFields();
  renderAll();
  navigate("designer");
  return { ok: true, state: agentState() };
}

function addAgentAction(templateId) {
  if (!activeWorkflow) {
    return { ok: false, reason: "Create a workflow draft in the Permission designer before adding actions." };
  }
  const template = selectedTemplate(templateId);
  if (!template) return { ok: false, reason: "Choose an action template from the published action catalog." };
  addAction(template, { focus: false });
  return { ok: true, state: agentState() };
}

function configureAgentAction({ actionId, risk, permission, approvalMessage, approvalScope, approvalDuration }) {
  const action = activeWorkflow?.actions.find(item => item.id === actionId);
  if (!action) return { ok: false, reason: "That action is not in the current workflow.", field: "actionId" };
  if (!RISK_LABELS.has(risk)) return { ok: false, reason: "Choose a valid risk classification.", field: "risk" };
  if (!PERMISSION_LABELS.has(permission)) return { ok: false, reason: "Choose a valid permission level.", field: "permission" };
  if (approvalMessage !== undefined && (typeof approvalMessage !== "string" || approvalMessage.length > 500)) {
    return { ok: false, reason: "Approval message must be 500 characters or fewer.", field: "approvalMessage" };
  }
  if (approvalScope !== undefined && !APPROVAL_SCOPES.some(item => item.id === approvalScope)) {
    return { ok: false, reason: "Choose a valid approval scope.", field: "approvalScope" };
  }
  if (approvalDuration !== undefined && !APPROVAL_DURATIONS.some(item => item.id === approvalDuration)) {
    return { ok: false, reason: "Choose a valid approval duration.", field: "approvalDuration" };
  }
  const message = approvalMessage === undefined ? action.approval.message : approvalMessage;
  if (permission !== "auto_run" && !message.trim()) {
    return { ok: false, reason: "Provide an approval message for Ask User Once or Require Explicit Approval.", field: "approvalMessage" };
  }

  selectedActionId = action.id;
  action.risk = risk;
  action.permission = permission;
  action.approval.message = message;
  if (approvalScope !== undefined) action.approval.scope = approvalScope;
  if (approvalDuration !== undefined) action.approval.duration = approvalDuration;
  touchDraft();
  renderConfiguration(action);
  renderPolicyAndValidation();
  return { ok: true, state: agentState() };
}

function syncWorkflowFields() {
  if (!activeWorkflow) return;
  $("#workflow-name").value = activeWorkflow.name;
  $("#workflow-description").value = activeWorkflow.description;
}

function navigate(page, scrollToWorkspace = true) {
  const target = $(`#page-${page}`);
  if (!target) return;
  $$(".app-page").forEach(section => section.classList.toggle("active", section === target));
  $$(".side-link").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  $("#sidebar").classList.remove("open");
  if (scrollToWorkspace) $("#dashboard").scrollIntoView({ behavior: "smooth", block: "start" });
  if (page === "designer") {
    if (!activeWorkflow) {
      activeWorkflow = createEmptyWorkflow(createId("workflow"));
      touchDraft();
    }
    syncWorkflowFields();
    renderActionLibrary();
    renderConfiguration();
    renderPolicyAndValidation();
  }
  if (page === "dashboard") renderDashboard();
  if (page === "history") renderHistory();
}

function hasUnsavedChanges(workflow) {
  if (!workflow) return false;
  const saved = store.workflows.find(item => item.id === workflow.id);
  return saved
    ? JSON.stringify(saved) !== JSON.stringify(workflow)
    : !!(workflow.name.trim() || workflow.actions.length);
}

function prepareWorkflowChange(message) {
  if (hasUnsavedChanges(activeWorkflow) && !window.confirm(message)) return false;
  return true;
}

function startNewWorkflow() {
  if (!prepareWorkflowChange("Discard the current unsaved workflow changes and start another?")) return;
  activeWorkflow = createEmptyWorkflow(createId("workflow"));
  touchDraft();
  selectedActionId = null;
  syncWorkflowFields();
  renderAll();
  navigate("designer");
  $("#workflow-name").focus();
}

async function importPolicyFile(fileInput) {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".json") && file.type !== "application/json") {
    showToast("Choose a PermissionGate policy JSON file.", "error");
    return;
  }
  if (file.size > MAX_POLICY_FILE_BYTES) {
    showToast("That policy file exceeds the 5 MB limit.", "error");
    return;
  }

  let workflow;
  try {
    const text = await file.text();
    workflow = workflowFromPolicy(JSON.parse(text), createId("workflow"));
  } catch (error) {
    showToast(`Could not import policy: ${error.message}`, "error");
    return;
  }
  if (!prepareWorkflowChange("Importing this policy will discard the current unsaved workflow changes. Continue?")) return;

  activeWorkflow = workflow;
  selectedActionId = workflow.actions[0]?.id || null;
  touchDraft();
  syncWorkflowFields();
  renderAll();
  navigate("designer");
  showToast("Policy imported as an unsaved workflow. Save it when ready.");
}

function openWorkflow(id) {
  const workflow = store.workflows.find(item => item.id === id);
  if (!workflow) {
    showToast("That saved workflow could not be found.", "error");
    return;
  }
  if (activeWorkflow && activeWorkflow.id !== id) {
    if (!prepareWorkflowChange("Discard the current unsaved workflow changes and open another workflow?")) return;
  }
  activeWorkflow = JSON.parse(JSON.stringify(workflow));
  touchDraft();
  selectedActionId = activeWorkflow.actions[0] ? activeWorkflow.actions[0].id : null;
  syncWorkflowFields();
  renderAll();
  navigate("designer");
}

function saveWorkflow({ focusOnError = true } = {}) {
  if (!activeWorkflow) {
    showToast("Create a workflow before saving.", "error");
    return { ok: false, reason: "Create a workflow before saving." };
  }
  if (!activeWorkflow.name.trim()) {
    showToast("Add a workflow name before saving.", "error");
    if (focusOnError) $("#workflow-name").focus();
    return { ok: false, reason: "Add a workflow name before saving.", field: "name" };
  }
  activeWorkflow.updatedAt = new Date().toISOString();
  touchDraft();
  const workflows = store.workflows.filter(workflow => workflow.id !== activeWorkflow.id);
  workflows.unshift(JSON.parse(JSON.stringify(activeWorkflow)));
  if (!persistStore({ ...store, workflows })) return { ok: false, reason: "Browser storage could not save this workflow." };
  renderAll();
  showToast("Workflow saved in this browser.");
  return { ok: true, state: agentState() };
}

function uniqueIdentifier(base, actions) {
  const used = new Set(actions.map(action => action.identifier));
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}_${suffix}`)) suffix += 1;
  return `${base}_${suffix}`;
}

function addAction(template, { focus = true } = {}) {
  if (!activeWorkflow) activeWorkflow = createEmptyWorkflow(createId("workflow"));
  const action = createWorkflowAction(template, createId("action"));
  action.identifier = uniqueIdentifier(action.identifier, activeWorkflow.actions);
  activeWorkflow.actions.push(action);
  activeWorkflow.connections = createLinearConnections(activeWorkflow.actions);
  touchDraft();
  selectedActionId = action.id;
  renderConfiguration(action);
  renderPolicyAndValidation();
  if (focus) $("#config-name").focus();
}

function removeAction(actionId) {
  if (!activeWorkflow) return;
  activeWorkflow.actions = activeWorkflow.actions.filter(action => action.id !== actionId);
  activeWorkflow.connections = createLinearConnections(activeWorkflow.actions);
  touchDraft();
  if (selectedActionId === actionId) selectedActionId = activeWorkflow.actions[0] ? activeWorkflow.actions[0].id : null;
  renderConfiguration();
  renderPolicyAndValidation();
}

function moveAction(actionId, offset) {
  if (!activeWorkflow) return;
  const index = activeWorkflow.actions.findIndex(action => action.id === actionId);
  const destination = index + offset;
  if (index < 0 || destination < 0 || destination >= activeWorkflow.actions.length) return;
  const [action] = activeWorkflow.actions.splice(index, 1);
  activeWorkflow.actions.splice(destination, 0, action);
  activeWorkflow.connections = createLinearConnections(activeWorkflow.actions);
  touchDraft();
  selectedActionId = action.id;
  renderConfiguration(action);
  renderPolicyAndValidation();
}

function selectAction(actionId) {
  if (!activeWorkflow || !activeWorkflow.actions.some(action => action.id === actionId)) return;
  selectedActionId = actionId;
  renderConfiguration();
  renderPolicyAndValidation();
}

function updateSelected(mutator, rerenderForm = false) {
  const action = currentAction();
  if (!action) return;
  mutator(action);
  touchDraft();
  $("#action-form-error").hidden = true;
  renderPolicyAndValidation();
  if (rerenderForm) renderConfiguration(action);
}

function selectedTemplate(templateId) {
  return ACTION_TEMPLATES.find(template => template.identifier === templateId);
}

function loadExampleWorkflow() {
  if (!prepareWorkflowChange("Discard the current unsaved workflow changes and load the example workflow?")) return;
  const workflow = createEmptyWorkflow(createId("workflow"));
  workflow.name = "Support inbox assistant";
  workflow.description = "Find a public help article, draft a reply, and request review before sending.";
  const examples = [
    { templateId: "search_website", risk: "low", permission: "auto_run" },
    { templateId: "draft_email", risk: "medium", permission: "ask_user_once", message: "Review this draft before it is used in the support reply." },
    { templateId: "send_email", risk: "high", permission: "require_explicit_approval", message: "Confirm the recipient and message before sending this email.", warning: "Sending an email can disclose information outside your organization." }
  ];
  workflow.actions = examples.map(item => {
    const action = createWorkflowAction(selectedTemplate(item.templateId), createId("action"));
    action.risk = item.risk;
    action.permission = item.permission;
    if (item.message) action.approval.message = item.message;
    if (item.warning) action.approval.warning = item.warning;
    return action;
  });
  workflow.connections = createLinearConnections(workflow.actions);
  activeWorkflow = workflow;
  touchDraft();
  selectedActionId = workflow.actions[0].id;
  syncWorkflowFields();
  renderAll();
}

function addCustomAction() {
  if (!activeWorkflow) activeWorkflow = createEmptyWorkflow(createId("workflow"));
  $("#custom-action-form").reset();
  $("#custom-action-name").value = "";
  $("#custom-action-description").value = "";
  $("#custom-action-category").value = "custom";
  $("#custom-action-parameters").value = "{}";
  $("#custom-action-error").hidden = true;
  $("#custom-action-dialog").showModal();
  $("#custom-action-name").focus();
}

function createCustomActionFromForm(event) {
  event.preventDefault();
  const name = $("#custom-action-name").value.trim();
  const description = $("#custom-action-description").value.trim();
  const category = $("#custom-action-category").value;
  const rawParameters = $("#custom-action-parameters").value.trim() || "{}";
  let parameters;
  try {
    parameters = JSON.parse(rawParameters);
  } catch (error) {
    $("#custom-action-error").textContent = `Parameters must be valid JSON: ${error.message}`;
    $("#custom-action-error").hidden = false;
    return;
  }
  if (!parameters || typeof parameters !== "object" || Array.isArray(parameters)) {
    $("#custom-action-error").textContent = "Parameters must be a JSON object.";
    $("#custom-action-error").hidden = false;
    return;
  }
  if (!name) {
    $("#custom-action-error").textContent = "A custom action needs a name.";
    $("#custom-action-error").hidden = false;
    return;
  }
  let base = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!base) {
    $("#custom-action-error").textContent = "Use a name containing letters or numbers so it can form a valid action identifier.";
    $("#custom-action-error").hidden = false;
    return;
  }
  if (!/^[a-z]/.test(base)) base = `action_${base}`;
  const template = {
    name,
    identifier: uniqueIdentifier(base, activeWorkflow.actions),
    category: ACTION_CATEGORIES.some(item => item.id === category) ? category : "custom",
    description
  };
  const action = createWorkflowAction(template, createId("action"));
  action.parameters = JSON.stringify(parameters, null, 2);
  activeWorkflow.actions.push(action);
  activeWorkflow.connections = createLinearConnections(activeWorkflow.actions);
  touchDraft();
  selectedActionId = action.id;
  renderConfiguration(action);
  renderPolicyAndValidation();
  $("#custom-action-dialog").close();
  $("#config-name").focus();
  showToast("Custom action added. Configure its risk and permission before exporting.");
}

function validationForWorkflow(workflow) {
  return validateWorkflow(workflow);
}

function downloadJSON(policy, filename) {
  const blob = new Blob([`${JSON.stringify(policy, null, 2)}\n`], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFilename(name) {
  return name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "permission-policy";
}

function exportWorkflow(workflow, { skipWarningConfirmation = false, expectedVersion } = {}) {
  if (!workflow) return { ok: false, reason: "Create a workflow before exporting." };
  if (expectedVersion !== undefined && expectedVersion !== draftVersion) {
    return { ok: false, reason: "The workflow changed after it was reviewed. Read the current workflow and review the export again." };
  }
  if (!workflow || workflow.id !== activeWorkflow?.id) {
    activeWorkflow = JSON.parse(JSON.stringify(workflow));
    touchDraft();
    selectedActionId = activeWorkflow.actions[0] ? activeWorkflow.actions[0].id : null;
    syncWorkflowFields();
  }
  const validation = validationForWorkflow(activeWorkflow);
  renderAll();
  if (!validation.valid) {
    showToast("Resolve the policy validation errors before exporting.", "error");
    navigate("designer");
    const firstIssue = validation.errors.find(item => item.actionId);
    if (firstIssue) selectAction(firstIssue.actionId);
    return { ok: false, reason: "Resolve the policy validation errors before exporting." };
  }
  if (!skipWarningConfirmation && validation.warnings.length && !window.confirm(`${validation.warnings.map(item => item.message).join("\n\n")}\n\nExport this policy anyway?`)) {
    return { ok: false, reason: "The policy export was declined." };
  }

  activeWorkflow.updatedAt = new Date().toISOString();
  touchDraft();
  const policy = buildPolicy(activeWorkflow);
  const exportedAt = new Date().toISOString();
  const exportRecord = {
    id: createId("export"),
    workflowId: activeWorkflow.id,
    policyName: activeWorkflow.name,
    actionCount: activeWorkflow.actions.length,
    exportedAt,
    policy
  };
  const workflows = store.workflows.filter(item => item.id !== activeWorkflow.id);
  workflows.unshift(JSON.parse(JSON.stringify(activeWorkflow)));
  const nextStore = {
    workflows,
    exportedPolicies: [exportRecord, ...store.exportedPolicies].slice(0, 30)
  };
  if (!persistStore(nextStore)) return { ok: false, reason: "Browser storage could not save the policy export." };
  const fileName = `${safeFilename(activeWorkflow.name)}-permission-policy.json`;
  downloadJSON(policy, fileName);
  renderAll();
  showToast("Valid policy JSON downloaded. This file does not enforce permissions on an agent.");
  return { ok: true, fileName, policyName: activeWorkflow.name, actionCount: activeWorkflow.actions.length };
}

function preparePolicyExport({ expectedVersion } = {}) {
  if (!activeWorkflow) return { ok: false, reason: "Create a workflow before exporting." };
  if (expectedVersion !== draftVersion) {
    return { ok: false, reason: "The workflow changed after it was read. Read the current workflow and try again." };
  }
  const validation = validateWorkflow(activeWorkflow);
  if (!validation.valid) {
    return { ok: false, reason: validation.errors.map(item => item.message).join(" ") };
  }
  return {
    ok: true,
    policyName: activeWorkflow.name,
    actionCount: activeWorkflow.actions.length,
    fileName: `${safeFilename(activeWorkflow.name)}-permission-policy.json`,
    warnings: validation.warnings.map(item => item.message),
    version: draftVersion
  };
}

function exportAgentPolicy({ expectedVersion }) {
  const check = preparePolicyExport({ expectedVersion });
  if (!check.ok) return check;
  return exportWorkflow(activeWorkflow, { skipWarningConfirmation: true, expectedVersion });
}

async function copyPolicy() {
  if (!activeWorkflow) {
    showToast("Create a workflow to generate its policy JSON.", "error");
    return;
  }
  const policyText = JSON.stringify(buildPolicy(activeWorkflow), null, 2);
  try {
    await navigator.clipboard.writeText(policyText);
    showToast("Policy JSON copied to the clipboard.");
  } catch (error) {
    showToast(`Could not copy policy JSON: ${error.message}. Select the JSON and copy it manually.`, "error");
  }
}

function downloadCurrentPolicy() {
  if (!activeWorkflow) {
    showToast("Create a workflow to generate its policy JSON.", "error");
    return;
  }
  const validation = validationForWorkflow(activeWorkflow);
  renderPolicyAndValidation();
  if (!validation.valid) {
    showToast("Resolve the policy validation errors before downloading JSON.", "error");
    const firstIssue = validation.errors.find(item => item.actionId);
    if (firstIssue) selectAction(firstIssue.actionId);
    return;
  }
  if (validation.warnings.length && !window.confirm(`${validation.warnings.map(item => item.message).join("\n\n")}\n\nDownload this policy anyway?`)) return;
  downloadJSON(buildPolicy(activeWorkflow), `${safeFilename(activeWorkflow.name)}-permission-policy.json`);
  showToast("Policy JSON downloaded. This file does not enforce permissions on an agent.");
}

function deleteWorkflow(id) {
  const workflow = store.workflows.find(item => item.id === id);
  if (!workflow) return;
  if (!window.confirm(`Delete "${workflow.name || "Untitled workflow"}" from this browser? This cannot be undone.`)) return;
  const nextStore = { ...store, workflows: store.workflows.filter(item => item.id !== id) };
  if (!persistStore(nextStore)) return;
  if (activeWorkflow && activeWorkflow.id === id) {
    activeWorkflow = null;
    selectedActionId = null;
  }
  renderAll();
  showToast("Workflow deleted from this browser.");
}

function downloadSavedExport(id) {
  const record = store.exportedPolicies.find(item => item.id === id);
  if (!record) {
    showToast("That policy export is no longer in browser history.", "error");
    return;
  }
  downloadJSON(record.policy, `${safeFilename(record.policyName)}-permission-policy.json`);
  showToast("Saved policy JSON downloaded.");
}

function openApprovalPreview() {
  const action = currentAction();
  if (!action || !["ask_user_once", "require_explicit_approval"].includes(action.permission)) {
    showToast("Choose Ask User Once or Require Explicit Approval to preview a prompt.", "error");
    return;
  }
  const dialog = $("#approval-dialog");
  const explicit = action.permission === "require_explicit_approval";
  dialog.classList.toggle("explicit", explicit);
  $("#modal-risk-label").textContent = `${(RISK_LABELS.get(action.risk) || "UNCLASSIFIED").toUpperCase()} RISK · ${explicit ? "REQUIRES EACH TIME" : "ASK USER ONCE"}`;
  $("#modal-title").textContent = action.approval.title.trim() || "Approval required";
  $("#modal-description").textContent = action.description || "No action description provided.";
  $("#modal-action-name").textContent = action.name;
  const parsedParameters = (() => {
    try { return JSON.stringify(JSON.parse(action.parameters), null, 2); }
    catch { return action.parameters || "{}"; }
  })();
  $("#modal-parameters").textContent = parsedParameters;
  $("#modal-message").textContent = action.approval.message || "No reason provided yet. Add a confirmation message in the action configuration.";
  const scope = $("#modal-scope");
  scope.hidden = explicit;
  scope.textContent = explicit ? "" : `Approval applies to ${APPROVAL_SCOPES.find(item => item.id === action.approval.scope)?.label || "the selected scope"} · ${APPROVAL_DURATIONS.find(item => item.id === action.approval.duration)?.label || "selected duration"}${action.approval.resetAfterSession ? " · resets after each session" : ""}.`;
  const warning = $("#modal-warning");
  warning.hidden = !action.approval.warning;
  warning.textContent = action.approval.warning;
  $("#simulate-approve").textContent = action.approval.approveLabel.trim() || "Approve request";
  $("#simulate-deny").textContent = action.approval.denyLabel.trim() || "Deny";
  $("#modal-result").hidden = true;
  $("#modal-result").className = "modal-result";
  if (!dialog.open) dialog.showModal();
}

function simulateApproval(decision) {
  const result = $("#modal-result");
  result.hidden = false;
  result.classList.toggle("denied", decision === "denied");
  result.textContent = decision === "approved"
    ? "Simulation result: approved. No action was executed."
    : "Simulation result: denied. No action was executed.";
}

function handleActionConfigInput(event) {
  const target = event.target;
  const action = currentAction();
  if (!action || !target.id) return;
  const fields = {
    "config-name": ["name", false],
    "config-identifier": ["identifier", false],
    "config-description": ["description", false],
    "config-parameters": ["parameters", false],
    "config-notes": ["notes", false],
    "config-category": ["category", true],
    "config-risk": ["risk", true],
    "approval-scope": ["scope", false],
    "approval-duration": ["duration", false],
    "approval-title": ["title", false],
    "approval-message": ["message", false],
    "approval-warning": ["warning", false],
    "approval-approve-label": ["approveLabel", false],
    "approval-deny-label": ["denyLabel", false]
  };
  const field = fields[target.id];
  if (!field) return;
  const [property, rerender] = field;
  if (target.id.startsWith("approval-")) {
    action.approval[property] = target.type === "checkbox" ? target.checked : target.value;
  } else {
    action[property] = target.value;
  }
  touchDraft();
  $("#selected-action-hint").textContent = `Editing ${action.name || "unnamed action"}`;
  $("#risk-warning").hidden = !((action.risk === "high" || action.risk === "critical") && action.permission === "auto_run");
  if (!$("#risk-warning").hidden) {
    $("#risk-warning").textContent = `${RISK_LABELS.get(action.risk)} action is assigned Auto-Run. Review and confirm this choice; PermissionGate will not change it automatically.`;
  }
  $("#action-form-error").hidden = true;
  renderPolicyAndValidation();
  if (rerender) renderConfiguration(action);
}

function installEvents() {
  renderSelectOptions($("#custom-action-category"), ACTION_CATEGORIES, "custom");
  $("#mobile-menu").addEventListener("click", () => {
    const nav = $("#top-nav");
    const open = nav.classList.toggle("open");
    $("#mobile-menu").setAttribute("aria-expanded", String(open));
  });
  $("#sidebar-toggle").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  document.addEventListener("click", event => {
    const pageLink = event.target.closest("[data-page-link]");
    if (pageLink) {
      event.preventDefault();
      $("#top-nav").classList.remove("open");
      $("#mobile-menu").setAttribute("aria-expanded", "false");
      navigate(pageLink.dataset.pageLink);
      return;
    }
    const sideLink = event.target.closest(".side-link");
    if (sideLink) {
      navigate(sideLink.dataset.page);
      return;
    }
    const actionButton = event.target.closest("[data-action]");
    if (actionButton) {
      if (actionButton.dataset.action === "new-workflow") startNewWorkflow();
      if (actionButton.dataset.action === "load-example") loadExampleWorkflow();
      return;
    }
    const addTemplate = event.target.closest("[data-add-template]");
    if (addTemplate) {
      const template = selectedTemplate(addTemplate.dataset.addTemplate);
      if (template) addAction(template);
      return;
    }
    const nodeAction = event.target.closest("[data-node-action]");
    if (nodeAction) {
      event.stopPropagation();
      const id = nodeAction.dataset.actionId;
      if (nodeAction.dataset.nodeAction === "remove") removeAction(id);
      if (nodeAction.dataset.nodeAction === "up") moveAction(id, -1);
      if (nodeAction.dataset.nodeAction === "down") moveAction(id, 1);
      return;
    }
    const node = event.target.closest("[data-select-action]");
    if (node) {
      selectAction(node.dataset.selectAction);
      return;
    }
    const validationAction = event.target.closest("[data-validation-action]");
    if (validationAction) {
      selectAction(validationAction.dataset.validationAction);
      $("#action-config-panel").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const open = event.target.closest("[data-open-workflow]");
    if (open) {
      openWorkflow(open.dataset.openWorkflow);
      return;
    }
    const remove = event.target.closest("[data-delete-workflow]");
    if (remove) {
      deleteWorkflow(remove.dataset.deleteWorkflow);
      return;
    }
    const exportHistory = event.target.closest("[data-history-export]");
    if (exportHistory) {
      const workflow = store.workflows.find(item => item.id === exportHistory.dataset.historyExport);
      if (workflow) exportWorkflow(workflow);
      return;
    }
    const exportRecord = event.target.closest("[data-download-export]");
    if (exportRecord) downloadSavedExport(exportRecord.dataset.downloadExport);
  });

  $("#action-search").addEventListener("input", renderActionLibrary);
  $("#add-custom-action").addEventListener("click", addCustomAction);
  $("#custom-action-form").addEventListener("submit", createCustomActionFromForm);
  $("#close-custom-dialog").addEventListener("click", () => $("#custom-action-dialog").close());
  $("#cancel-custom-action").addEventListener("click", () => $("#custom-action-dialog").close());
  $("#workflow-name").addEventListener("input", event => {
    if (!activeWorkflow) activeWorkflow = createEmptyWorkflow(createId("workflow"));
    activeWorkflow.name = event.target.value;
    touchDraft();
    renderPolicyAndValidation();
  });
  $("#workflow-description").addEventListener("input", event => {
    if (!activeWorkflow) activeWorkflow = createEmptyWorkflow(createId("workflow"));
    activeWorkflow.description = event.target.value;
    touchDraft();
    renderPolicyAndValidation();
  });
  $("#save-workflow").addEventListener("click", saveWorkflow);
  $("#import-policy").addEventListener("click", () => $("#import-policy-file").click());
  $("#import-policy-file").addEventListener("change", event => importPolicyFile(event.target));
  $("#export-policy").addEventListener("click", () => exportWorkflow(activeWorkflow));
  $("#action-config-form").addEventListener("input", handleActionConfigInput);
  $("#action-config-form").addEventListener("change", event => {
    if (event.target.matches('input[name="action-permission"]')) {
      const action = currentAction();
      if (!action) return;
      action.permission = event.target.value;
      touchDraft();
      renderConfiguration(action);
      renderPolicyAndValidation();
      return;
    }
    if (event.target.id === "approval-reset") {
      updateSelected(selected => { selected.approval.resetAfterSession = event.target.checked; });
      return;
    }
    handleActionConfigInput(event);
  });
  $("#action-config-form").addEventListener("submit", event => event.preventDefault());
  $("#workflow-canvas").addEventListener("keydown", event => {
    const node = event.target.closest("[data-select-action]");
    if (node && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      selectAction(node.dataset.selectAction);
    }
  });
  $("#preview-approval").addEventListener("click", openApprovalPreview);
  $("#copy-policy").addEventListener("click", copyPolicy);
  $("#download-policy").addEventListener("click", downloadCurrentPolicy);
  $("#preview-approval").type = "button";
  $("#simulate-approve").addEventListener("click", () => simulateApproval("approved"));
  $("#simulate-deny").addEventListener("click", () => simulateApproval("denied"));
}

function initialize() {
  try {
    store = loadStore();
  } catch (error) {
    storageAvailable = false;
    showToast(`${error.message} Workflow editing remains available, but saving and export history are disabled.`, "error");
  }
  installEvents();
  renderAll();
}

initialize();

export const App = {
  page: {
    getState: agentState,
    createWorkflow: createAgentWorkflow,
    addAction: addAgentAction,
    configureAction: configureAgentAction,
    saveWorkflow: options => saveWorkflow(options),
    preparePolicyExport,
    exportPolicy: exportAgentPolicy
  }
};