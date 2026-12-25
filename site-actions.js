import { App } from "./src/main.js";
import { ACTION_TEMPLATES } from "./src/data/actionTemplates.js";
import {
  APPROVAL_DURATIONS,
  APPROVAL_SCOPES,
  PERMISSION_LEVELS,
  RISK_LEVELS
} from "./src/engine/policyEngine.js";

const templateIds = ACTION_TEMPLATES.map(template => template.identifier);

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_policy_state",
      description: "Read the current unsaved workflow draft, its action settings, validation errors and warnings, plus the saved-workflow count and action-template catalog. It omits private notes and approval-message text. Call before answering about the current draft or exporting. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      execute: SiteActions.getPolicyState
    });
    actions.register({
      name: "create_workflow",
      description: "Create a named, unsaved policy workflow draft in the visible designer. Call only when the visitor asks to start a workflow. It refuses to replace an unsaved draft and does not save, export or enforce a policy.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["name"],
        properties: {
          name: {
            type: "string",
            minLength: 1,
            maxLength: 100,
            description: "Workflow name requested by the visitor."
          },
          description: {
            type: "string",
            maxLength: 300,
            description: "Optional description supplied by the visitor."
          }
        }
      },
      execute: SiteActions.createWorkflow
    });
    actions.register({
      name: "add_action",
      description: "Add one template action to the current unsaved workflow and show it in the designer. Call only when the visitor asks to add an action. Use an identifier from website_get_policy_state; this adds a policy description only and never executes that action.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["templateId"],
        properties: {
          templateId: {
            type: "string",
            enum: templateIds,
            description: "An action-template identifier from the action catalog returned by website_get_policy_state."
          }
        }
      },
      execute: SiteActions.addAction
    });
    actions.register({
      name: "configure_action",
      description: "Set the risk, permission and optional approval details for one action in the current draft. Call only when the visitor asks to configure that action. Use its action id from website_get_policy_state. A non-auto permission needs an approval message. This edits a policy draft only and does not enforce the policy.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["actionId", "risk", "permission"],
        properties: {
          actionId: {
            type: "string",
            description: "Internal action id from the current workflow returned by website_get_policy_state."
          },
          risk: {
            type: "string",
            enum: RISK_LEVELS.map(level => level.id),
            description: "Risk classification chosen by the visitor."
          },
          permission: {
            type: "string",
            enum: PERMISSION_LEVELS.map(level => level.id),
            description: "Permission level chosen by the visitor."
          },
          approvalMessage: {
            type: "string",
            maxLength: 500,
            description: "Visitor-approved explanation shown when approval is required. Required by the site for either approval permission."
          },
          approvalScope: {
            type: "string",
            enum: APPROVAL_SCOPES.map(scope => scope.id),
            description: "Ask User Once scope, if the visitor specifies one."
          },
          approvalDuration: {
            type: "string",
            enum: APPROVAL_DURATIONS.map(duration => duration.id),
            description: "Ask User Once duration, if the visitor specifies one."
          }
        }
      },
      execute: SiteActions.configureAction
    });
    actions.register({
      name: "save_workflow",
      description: "Save the current named policy draft to this browser's local workflow history. Call only when the visitor asks to save. It does not export a file or enforce the policy.",
      effect: "write",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      execute: SiteActions.saveWorkflow
    });
    actions.register({
      name: "export_policy",
      description: "Download the valid current workflow as a policy JSON file. Call only when the visitor asks to export or download. In the same turn, first call website_get_policy_state and pass its latest draftVersion as expectedVersion. The browser shows the policy name, action count and validation warnings and asks the visitor to confirm before downloading. This file describes a policy; it does not enforce it.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedVersion"],
        properties: {
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "The latest draftVersion returned by website_get_policy_state in this turn."
          }
        }
      },
      execute: SiteActions.exportPolicy
    });
  }

  static getPolicyState() {
    return App.page.getState();
  }

  static createWorkflow(args) {
    return App.page.createWorkflow(args.name, args.description || "");
  }

  static addAction(args) {
    return App.page.addAction(args.templateId);
  }

  static configureAction(args) {
    return App.page.configureAction(args);
  }

  static saveWorkflow() {
    return App.page.saveWorkflow({ focusOnError: false });
  }

  static exportPolicy(args) {
    return App.page.exportPolicy(args);
  }
}

export const registerActions = SiteActions.registerActions;
