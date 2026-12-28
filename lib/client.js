window.__ModuleLoader__.load({id:"dsh-token-budget",factory:require=>{const module={exports:{}};const exports=module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client.tsx
var client_exports = {};
__export(client_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(client_exports);
var import_react = require("react");

// src/policy.ts
var K = 1024;
var defaults = { total: 512, growth: 384, margin: 64, first: 75, second: 85 };
function invalid(s) {
  const { total, growth, margin, first, second } = s;
  if (![total, growth, margin, first, second].every((n) => Number.isSafeInteger(n) && n > 0))
    return "\u8BF7\u586B\u5199\u6B63\u6574\u6570\u3002";
  if (total > 1024) return "\u603B\u9884\u7B97\u4E0D\u80FD\u8D85\u8FC7 1,024K\u3002";
  if (growth >= total) return "\u5355\u7A97\u53E3\u65B0\u589E\u9884\u7B97\u987B\u5C0F\u4E8E\u4E0A\u4E0B\u6587\u603B\u9884\u7B97\u3002";
  if (margin >= growth) return "\u4EA4\u63A5\u7F13\u51B2\u533A\u987B\u5C0F\u4E8E\u5355\u7A97\u53E3\u65B0\u589E\u9884\u7B97\u3002";
  if (first >= second || second >= 100) return "\u63D0\u9192\u6BD4\u4F8B\u5E94\u6EE1\u8DB3 0 < \u7B2C\u4E00\u6B21 < \u7B2C\u4E8C\u6B21 < 100\u3002";
}
function workLimits(s, capacity = Infinity) {
  const total = Math.min(s.total * K, capacity);
  const growth = s.growth * K;
  const margin = s.margin * K;
  const at = (pct) => ({
    context: Math.ceil(Math.max(0, total - margin) * pct / 100),
    window: Math.ceil((growth - margin) * pct / 100)
  });
  return { first: at(s.first), second: at(s.second), handoff: at(100) };
}

// src/client.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var css = ".tb-page{color:var(--dsw-alias-label-primary);font:inherit;max-width:690px;margin-inline:auto;padding:8px 2px 24px;font-variant-numeric:tabular-nums}.tb-page *{box-sizing:border-box}.tb-page h2{font-size:20px;font-weight:600;margin:4px 0 14px}.tb-page strong{font-weight:550}.tb-page .tb-head,.tb-page label,.tb-page footer,.tb-page .tb-flex{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:space-between}.tb-page label{border-bottom:1px solid var(--dsw-alias-border-l2);padding:13px 0;font-size:14px}.tb-page small,.tb-page .tb-soft{display:block;font-size:12px;color:var(--dsw-alias-label-secondary);margin-top:4px}.tb-page input{width:84px;padding:7px 8px;text-align:right;border-radius:8px;font:inherit;border:1px solid var(--dsw-alias-border-l4);color:inherit;background:var(--dsw-alias-bg-layer-3)}.tb-page .tb-preview{background:color-mix(in srgb,currentColor 5%,transparent);padding:14px 16px;border-radius:12px}.tb-page .tb-strip{height:9px;display:flex;gap:2px;border-radius:8px;overflow:hidden;margin:12px 0 8px}.tb-page .tb-strip span{min-width:1px}.tb-page .tb-key{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}.tb-page output{display:block;font-size:18px;font-weight:550;margin-top:3px}.tb-page summary{padding:14px 0;cursor:pointer;font-weight:500}.tb-page details{border-bottom:1px solid var(--dsw-alias-border-l2)}.tb-page footer{margin:12px 0}.tb-page button{cursor:pointer;font:inherit;padding:7px 13px;border:none;border-radius:8px;background:transparent;color:inherit}.tb-page button:disabled{opacity:.5;cursor:default}.tb-page button:enabled:hover{filter:brightness(.93);background-color:color-mix(in srgb,currentColor 8%,transparent)}.tb-page .tb-save,.tb-page .tb-save:enabled:hover{background:var(--dsw-alias-button-primary-fill,#4167e9);color:var(--dsw-alias-label-primary-foreground,#fff)}.tb-page [role=alert]{color:var(--dsw-alias-state-error-primary,#cc4949);margin:10px 0;font-size:13px}";
var text = {
  zh: {
    title: "\u4E0A\u4E0B\u6587\u9884\u7B97",
    total: "\u4E0A\u4E0B\u6587\u603B\u9884\u7B97",
    growth: "\u5355\u7A97\u53E3\u65B0\u589E\u9884\u7B97",
    margin: "\u4EA4\u63A5\u7F13\u51B2\u533A",
    first: "\u68C0\u67E5\u7B14\u8BB0",
    second: "\u51C6\u5907\u6362\u7A97",
    early: "\u8FDB\u5165\u4EA4\u63A5",
    shared: "\u8BA1\u5165\u4E24\u9879\u9884\u7B97\uFF0C\u53EA\u9884\u7559\u4E00\u6B21",
    init: "\u521D\u59CB\u5185\u5BB9\u4E0A\u9650",
    work: "\u6B63\u5E38\u65B0\u589E",
    spare: "\u4EA4\u63A5\u9884\u7559",
    preview: "\u6362\u7A97\u540E\u53EF\u7528\u7A7A\u95F4",
    reminders: "\u9636\u6BB5\u63D0\u9192",
    or: "\u6216\u65B0\u589E",
    overall: "\u603B\u91CF",
    reset: "\u6062\u590D\u9ED8\u8BA4",
    cancel: "\u64A4\u9500",
    save: "\u4FDD\u5B58",
    saved: "\u5DF2\u4FDD\u5B58",
    saving: "\u6B63\u5728\u4FDD\u5B58",
    error: "\u4FDD\u5B58\u5931\u8D25\u6216\u8BBE\u7F6E\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u64A4\u9500\u5E76\u91CD\u8BD5\u3002",
    readonly: "\u5F53\u524D\u914D\u7F6E\u53EA\u8BFB",
    basis: "\u6309\u6263\u9664\u4EA4\u63A5\u7F13\u51B2\u533A\u540E\u7684\u53EF\u5DE5\u4F5C\u989D\u5EA6\u8BA1\u7B97\uFF0C\u4EFB\u4E00\u9879\u5148\u5230\u5C31\u63D0\u9192\u3002",
    wait: "\u52A0\u8F7D\u8BBE\u7F6E\u4E2D\u2026"
  },
  en: {
    title: "Context budgets",
    total: "Total context budget",
    growth: "New tokens per window",
    margin: "Handoff reserve",
    first: "Review notes",
    second: "Prepare handoff",
    early: "Handoff at",
    shared: "One shared reserve inside both budgets",
    init: "Initial content cap",
    work: "Working tokens",
    spare: "Handoff reserve",
    preview: "Window allocation",
    reminders: "Reminders",
    or: "or new",
    overall: "Total",
    reset: "Restore defaults",
    cancel: "Discard",
    save: "Save",
    saved: "Saved",
    saving: "Saving",
    error: "Settings changed or save failed. Discard and retry.",
    readonly: "Read-only settings",
    basis: "Percentages exclude the reserve. The first limit reached triggers the reminder.",
    wait: "Loading settings\u2026"
  }
};
var keys = Object.keys(defaults);
function Panel({ form, t }) {
  const state = (0, import_react.useSyncExternalStore)(
    (cb) => form.subscribe(cb),
    () => form.getSnapshot()
  );
  const [draft, setDraft] = (0, import_react.useState)();
  const [status, report] = (0, import_react.useState)("");
  if (state.status !== "ready") return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("wait") });
  const s = draft?.values ?? state.value ?? defaults;
  const { total, growth, margin, first, second } = s;
  const error = invalid(s);
  const disabled = !state.writable || status === "saving";
  function change(k, v) {
    report("");
    setDraft({ values: { ...s, [k]: v }, revision: draft?.revision ?? state.revision, reset: false });
  }
  async function save() {
    if (!draft || error || disabled) return;
    report("saving");
    try {
      const ok = await form.mutate(
        keys.map(
          (k) => draft.reset ? { op: "unset", path: [k] } : { op: "set", path: [k], value: s[k] }
        ),
        draft.revision
      );
      if (ok) setDraft(void 0);
      report(ok ? "saved" : "error");
    } catch {
      report("error");
    }
  }
  const limits = workLimits(s);
  const threshold = (p) => error ? "\u2014" : t("overall") + " " + Number((p.context / K).toFixed(2)) + "K " + t("or") + " " + Number((p.window / K).toFixed(2)) + "K";
  const field = (k, hint, unit = "K") => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
      t(k),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { children: hint })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "input",
        {
          disabled,
          "aria-label": t(k),
          type: "number",
          step: "1",
          min: "1",
          max: unit === "K" ? 1024 : 99,
          value: Number.isNaN(s[k]) ? "" : s[k],
          onChange: (e) => change(k, e.currentTarget.valueAsNumber)
        }
      ),
      " ",
      unit
    ] })
  ] });
  const parts = [total - growth, growth - margin, margin];
  const colors = ["#86aaf9", "#456cf4", "#e09b39"];
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "tb-page", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("style", { children: css }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "tb-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { children: t("title") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { children: "1K = 1,024 tokens" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "tb-preview", "aria-live": "polite", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "tb-flex", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("preview") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { children: "Token Budget" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "tb-strip", children: parts.map((n, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "span",
        {
          style: { flexGrow: error ? 1 : n, background: colors[i], opacity: error ? 0.2 : 1 }
        },
        i
      )) }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "tb-flex", children: ["init", "work", "spare"].map((k, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("small", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("i", { className: "tb-key", style: { background: colors[i] } }),
          t(k)
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("output", { children: error ? "\u2014" : parts[i] + "K" })
      ] }, k)) })
    ] }),
    field("total", error ? "\u2014" : t("early") + " \xB7 " + (total - margin) + "K"),
    field("growth", error ? "\u2014" : t("early") + " \xB7 " + (growth - margin) + "K"),
    field("margin", t("shared")),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("details", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("summary", { children: [
        t("reminders"),
        "\u3000",
        error ? "" : first + "% \xB7 " + second + "%"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { children: t("basis") }),
      field("first", threshold(limits.first), "%"),
      field("second", threshold(limits.second), "%")
    ] }),
    (error || status === "error") && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { role: "alert", children: error ?? t("error") }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("footer", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          disabled,
          onClick: () => {
            report("");
            setDraft({
              values: { ...defaults, ...state.base },
              revision: state.revision,
              reset: true
            });
          },
          children: t("reset")
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "tb-flex", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { role: "status", children: !state.writable ? t("readonly") : status && status !== "error" ? t(status) : "" }),
        draft && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            disabled,
            onClick: () => {
              setDraft(void 0);
              report("");
            },
            children: t("cancel")
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "tb-save", disabled: disabled || !draft || !!error, onClick: save, children: t("save") })
      ] })
    ] })
  ] });
}
var inject = ["slots", "locale", "configForms"];
function apply(ctx) {
  const id = "token-budget", ns = "settings.tokenBudget";
  ctx.effect(() => ctx.locale.register(ns, text), "token-budget translations");
  const form = ctx.configForms.get(id);
  const t = ctx.locale.bind(ns);
  ctx.effect(
    () => ctx.configForms.whileServed(
      [id],
      () => ctx.slots.inject(
        "settings.section",
        () => ctx.slots.register(
          {
            name: "settings.section",
            id,
            order: 24,
            label: () => "Token Budget",
            locale: ns
          },
          () => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Panel, { form, t })
        )
      )
    ),
    "token-budget settings"
  );
}
;return module.exports;}});
