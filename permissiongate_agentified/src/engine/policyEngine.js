export const PERMISSION_LEVELS = [
  { id: "auto_run", label: "Auto-Run", color: "green", description: "Allowed to proceed without a confirmation in the designed policy." },
  { id: "ask_user_once", label: "Ask User Once", color: "yellow", description: "Request approval once within the configured scope and duration." },
  { id: "require_explicit_approval", label: "Require Explicit Approval", color: "red", description: "Request a fresh approval every time this action is requested." }
];

export const RISK_LEVELS = [
  { id: "low", label: "Low risk" },
  { id: "medium", label: "Medium risk" },
  { id: "high", label: "High risk" },
  { id: "critical", label: "Critical risk" }
];

export const APPROVAL_SCOPES = [
  { id: "session", label: "Current session" },
  { id: "workflow", label: "This workflow" },
  { id: "action", label: "This action only" }
];

export const APPROVAL_DURATIONS = [
  { id: "session", label: "Until the session ends" },
  { id: "1_hour", label: "1 hour" },
  { id: "24_hours", label: "24 hours" },
  { id: "7_days", label: "7 days" },
  { id: "until_revoked", label: "Until revoked" }
];

const validPermissions = new Set(PERMISSION_LEVELS.map(level => level.id));
const validRisks = new Set(RISK_LEVELS.map(level => level.id));
const validScopes = new Set(APPROVAL_SCOPES.map(scope => scope.id));
const validDurations = new Set(APPROVAL_DURATIONS.map(duration => duration.id));
const identifierPattern = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;

export function createEmptyWorkflow(id) {
  const now = new Date().toISOString();
  return {
    id,
    name: "",
    description: "",
    actions: [],
    connections: [],
    createdAt: now,
    updatedAt: now
  };
}

export function createWorkflowAction(template, id) {
  return {
    id,
    identifier: template.identifier,
    name: template.name,
    description: template.description,
    category: template.category,
    parameters: "{}",
    risk: "",
    permission: "",
    approval: {
      scope: "workflow",
      duration: "session",
      resetAfterSession: true,
      title: "Approval required",
      message: "",
      warning: "",
      approveLabel: "Approve request",
      denyLabel: "Deny"
    },
    notes: ""
  };
}

export function createLinearConnections(actions) {
  return actions.slice(0, -1).map((action, index) => ({
    source: action.id,
    target: actions[index + 1].id
  }));
}

function readParameters(value) {
  let parsed;
  try {
    parsed = JSON.parse(value);
  } catch (error) {
    return { value: null, error: error.message };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { value: null, error: "Parameters must be a JSON object." };
  }
  return { value: parsed, error: null };
}

export function validateWorkflow(workflow) {
  const errors = [];
  const warnings = [];
  const actions = Array.isArray(workflow.actions) ? workflow.actions : [];
  const actionIds = new Set();
  const identifiers = new Map();

  if (!workflow.name || !workflow.name.trim()) {
    errors.push({ code: "workflow_name", message: "Add a workflow name before saving or exporting." });
  }
  if (actions.length === 0) {
    errors.push({ code: "workflow_actions", message: "Add at least one action to the workflow." });
  }

  actions.forEach((action, index) => {
    const label = action.name && action.name.trim() ? action.name.trim() : `Action ${index + 1}`;
    if (!action.id || actionIds.has(action.id)) {
      errors.push({ code: "action_id", actionId: action.id, message: `${label} has a missing or duplicate internal identifier.` });
    } else {
      actionIds.add(action.id);
    }

    const identifier = typeof action.identifier === "string" ? action.identifier.trim() : "";
    if (!identifierPattern.test(identifier)) {
      errors.push({ code: "action_identifier", actionId: action.id, message: `${label} needs a valid action identifier (lowercase letters, numbers, and underscores; start with a letter).` });
    }
    if (identifier) {
      const duplicate = identifiers.get(identifier);
      if (duplicate) {
        errors.push({ code: "duplicate_action_identifier", actionId: action.id, message: `Action identifier "${identifier}" is used more than once. Give each action a unique identifier.` });
      } else {
        identifiers.set(identifier, action.id);
      }
    }

    if (!action.name || !action.name.trim()) {
      errors.push({ code: "action_name", actionId: action.id, message: `${label} needs a name.` });
    }
    if (!validPermissions.has(action.permission)) {
      errors.push({ code: "permission", actionId: action.id, message: `${label} needs one of the three permission levels.` });
    }
    if (!validRisks.has(action.risk)) {
      errors.push({ code: "risk", actionId: action.id, message: `${label} needs a risk classification.` });
    }

    const parameters = readParameters(action.parameters);
    if (parameters.error) {
      errors.push({ code: "parameters", actionId: action.id, message: `${label} parameters must be a valid JSON object: ${parameters.error}` });
    }

    if ((action.risk === "high" || action.risk === "critical") && action.permission === "auto_run") {
      warnings.push({
        code: "high_risk_auto_run",
        actionId: action.id,
        message: `${label} is ${action.risk} risk but set to Auto-Run. Review and confirm this choice; PermissionGate will not change it automatically.`
      });
    }

    if (action.permission === "ask_user_once") {
      if (!validScopes.has(action.approval && action.approval.scope)) {
        errors.push({ code: "approval_scope", actionId: action.id, message: `${label} needs a valid Ask User Once approval scope.` });
      }
      if (!validDurations.has(action.approval && action.approval.duration)) {
        errors.push({ code: "approval_duration", actionId: action.id, message: `${label} needs a valid approval duration.` });
      }
      if (!action.approval || !action.approval.message || !action.approval.message.trim()) {
        errors.push({ code: "approval_message", actionId: action.id, message: `${label} needs a confirmation message.` });
      }
    }

    if (action.permission === "require_explicit_approval") {
      if (!action.approval || !action.approval.message || !action.approval.message.trim()) {
        errors.push({ code: "approval_message", actionId: action.id, message: `${label} needs a confirmation message for each request.` });
      }
    }
  });

  const connections = Array.isArray(workflow.connections) ? workflow.connections : [];
  const edgeKeys = new Set();
  const adjacency = new Map(Array.from(actionIds, id => [id, []]));
  connections.forEach(connection => {
    if (!actionIds.has(connection.source) || !actionIds.has(connection.target)) {
      errors.push({ code: "connection_reference", message: "A workflow connection points to an action that no longer exists." });
      return;
    }
    if (connection.source === connection.target) {
      errors.push({ code: "connection_self", message: "An action cannot connect to itself." });
      return;
    }
    const key = `${connection.source}->${connection.target}`;
    if (edgeKeys.has(key)) {
      errors.push({ code: "connection_duplicate", message: "The workflow contains a duplicate connection." });
      return;
    }
    edgeKeys.add(key);
    adjacency.get(connection.source).push(connection.target);
  });

  const visited = new Set();
  const visiting = new Set();
  function visit(id) {
    if (visiting.has(id)) return false;
    if (visited.has(id)) return true;
    visiting.add(id);
    for (const target of adjacency.get(id) || []) {
      if (!visit(target)) return false;
    }
    visiting.delete(id);
    visited.add(id);
    return true;
  }
  for (const id of actionIds) {
    if (!visit(id)) {
      errors.push({ code: "connection_cycle", message: "Workflow connections must not contain a cycle." });
      break;
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function buildPolicy(workflow) {
  return {
    policy_name: workflow.name.trim(),
    version: "1.0",
    workflow_id: workflow.id,
    description: workflow.description.trim(),
    design_mode: "manual",
    created_at: workflow.createdAt,
    updated_at: workflow.updatedAt,
    actions: workflow.actions.map(action => ({
      action_id: action.id,
      action: action.identifier.trim(),
      name: action.name.trim(),
      description: action.description.trim(),
      category: action.category,
      parameters: readParameters(action.parameters).value,
      risk_level: action.risk || null,
      permission: action.permission || null,
      approval: action.permission === "ask_user_once"
        ? {
            scope: action.approval.scope,
            duration: action.approval.duration,
            reset_after_session: action.approval.resetAfterSession,
            title: action.approval.title.trim(),
            message: action.approval.message.trim(),
            warning_text: action.approval.warning.trim(),
            approve_label: action.approval.approveLabel.trim(),
            deny_label: action.approval.denyLabel.trim(),
            require_each_time: false
          }
        : action.permission === "require_explicit_approval"
          ? {
              title: action.approval.title.trim(),
              message: action.approval.message.trim(),
              warning_text: action.approval.warning.trim(),
              approve_label: action.approval.approveLabel.trim(),
              deny_label: action.approval.denyLabel.trim(),
              require_each_time: true
            }
          : null,
      notes: action.notes.trim()
    })),
    connections: workflow.connections.map(connection => ({
      from: connection.source,
      to: connection.target
    }))
  };
}

export function workflowFromPolicy(policy, workflowId) {
  const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
  if (!isRecord(policy) || policy.version !== "1.0" || policy.design_mode !== "manual"
      || typeof policy.policy_name !== "string" || typeof policy.workflow_id !== "string"
      || !Array.isArray(policy.actions) || !Array.isArray(policy.connections)) {
    throw new Error("Choose a PermissionGate policy JSON export.");
  }

  const actions = policy.actions.map((action, index) => {
    if (!isRecord(action) || typeof action.action_id !== "string" || typeof action.action !== "string"
        || typeof action.name !== "string" || typeof action.description !== "string"
        || typeof action.category !== "string" || !isRecord(action.parameters)) {
      throw new Error(`Action ${index + 1} is not a valid PermissionGate policy action.`);
    }
    const approval = isRecord(action.approval) ? action.approval : {};
    const stringValue = (value, fallback = "") => typeof value === "string" ? value : fallback;
    return {
      id: action.action_id,
      identifier: action.action,
      name: action.name,
      description: action.description,
      category: action.category,
      parameters: JSON.stringify(action.parameters, null, 2),
      risk: typeof action.risk_level === "string" ? action.risk_level : "",
      permission: typeof action.permission === "string" ? action.permission : "",
      approval: {
        scope: stringValue(approval.scope, "workflow"),
        duration: stringValue(approval.duration, "session"),
        resetAfterSession: typeof approval.reset_after_session === "boolean" ? approval.reset_after_session : true,
        title: stringValue(approval.title, "Approval required"),
        message: stringValue(approval.message),
        warning: stringValue(approval.warning_text),
        approveLabel: stringValue(approval.approve_label, "Approve request"),
        denyLabel: stringValue(approval.deny_label, "Deny")
      },
      notes: stringValue(action.notes)
    };
  });

  const connections = policy.connections.map((connection, index) => {
    if (!isRecord(connection) || typeof connection.from !== "string" || typeof connection.to !== "string") {
      throw new Error(`Connection ${index + 1} is not valid PermissionGate policy JSON.`);
    }
    return { source: connection.from, target: connection.to };
  });

  return {
    id: workflowId,
    name: policy.policy_name,
    description: typeof policy.description === "string" ? policy.description : "",
    actions,
    connections,
    createdAt: typeof policy.created_at === "string" ? policy.created_at : new Date().toISOString(),
    updatedAt: typeof policy.updated_at === "string" ? policy.updated_at : new Date().toISOString()
  };
}
