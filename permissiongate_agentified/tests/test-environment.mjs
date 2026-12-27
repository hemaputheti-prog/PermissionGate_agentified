import { readFile } from "node:fs/promises";
import { ActionRegistry } from "../runtime/actions.js";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";
import { StubOption } from "./stub_option.mjs";

const BASE = "http://localhost:8080";
const storedValues = new Map();
const classes = new WeakMap();
const chartContext = {
  scale() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
  fillRect() {}, save() {}, translate() {}, rotate() {}, fillText() {}, restore() {}
};

Object.defineProperty(StubElement.prototype, "classList", {
  get() {
    if (!classes.has(this)) classes.set(this, new Set());
    const values = classes.get(this);
    return {
      add: (...names) => names.forEach(name => values.add(name)),
      remove: (...names) => names.forEach(name => values.delete(name)),
      contains: name => values.has(name),
      toggle(name, force) {
        const enabled = force === undefined ? !values.has(name) : Boolean(force);
        if (enabled) values.add(name);
        else values.delete(name);
        return enabled;
      }
    };
  }
});
StubElement.prototype.getContext = () => chartContext;
StubElement.prototype.scrollIntoView = function () {};
StubElement.prototype.click = function () { this.clicked = true; };
Object.defineProperty(StubElement.prototype, "parentElement", {
  get() {
    if (!this.testParent) this.testParent = new StubElement("div");
    return this.testParent;
  }
});

globalThis.document = StubDocument.fromHtml(
  await readFile(new URL("../index.html", import.meta.url), "utf8"),
  `${BASE}/`
);
globalThis.document.readyState = "complete";
globalThis.document.querySelectorAll = () => [];
globalThis.Option = StubOption;
globalThis.localStorage = {
  getItem: key => storedValues.has(key) ? storedValues.get(key) : null,
  setItem: (key, value) => storedValues.set(key, String(value)),
  removeItem: key => storedValues.delete(key)
};
globalThis.window = {
  devicePixelRatio: 1,
  confirm: () => true,
  setTimeout,
  clearTimeout
};

export async function installPromptShieldGlobals() {
  for (const path of [
    "../src/data/attackTemplates.js",
    "../src/engine/securityEngine.js",
    "../src/utils/storage.js",
    "../src/utils/reports.js"
  ]) {
    await import(new URL(path, import.meta.url));
  }
}

export async function registerSiteActions(network) {
  const scope = { base: BASE, network };
  const registry = new ActionRegistry();
  const { registerActions } = await import("../site-actions.js");
  await registerActions({
    register: registry.register.bind(registry, scope)
  });
  return {
    registry,
    scope,
    async invoke(name, args = {}, confirm = async () => true) {
      const entry = registry.catalog(scope).find(action => action.name === name);
      if (!entry) throw new Error(`Action ${name} is not registered.`);
      const plan = registry.prepare({
        kind: "action",
        action: entry.ref,
        arguments: args
      });
      const receipts = await registry.execute(plan, confirm, `test-${name}`);
      return receipts[0];
    }
  };
}

export async function runFrontAgentRead(registry, network, actionName) {
  const [config, manifest] = await Promise.all([
    readFile(new URL(`../${network}.network.json`, import.meta.url), "utf8").then(JSON.parse),
    readFile(new URL("../agent-manifest.json", import.meta.url), "utf8").then(JSON.parse)
  ]);
  const [{ AgentNetwork }, { runAgent }, { TraceBus }, { ScriptedModel }] = await Promise.all([
    import("../runtime/kernel.js"),
    import("../runtime/runner.js"),
    import("../runtime/trace.js"),
    import("./scripted_model.mjs")
  ]);
  const model = new ScriptedModel([
    { tool: `website_${actionName}`, arguments: {} },
    { text: "I read the current page state." }
  ]);
  const agentNetwork = new AgentNetwork(config, network);
  const context = {
    network: agentNetwork,
    manifest,
    actions: registry,
    baseOrigin: BASE,
    displayOrigin: new URL(BASE).host,
    trace: new TraceBus(),
    isTop: true,
    frontMan: agentNetwork.findFrontMan(),
    history: [],
    llm: model,
    confirmWebsiteActions: async () => true
  };
  const result = await runAgent(context, context.frontMan, "Read the current page state.", null, []);
  return { model, result };
}
