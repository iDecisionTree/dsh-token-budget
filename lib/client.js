window.__ModuleLoader__.load({id:"dsh-token-budget",factory:require=>{const module={exports:{}};const exports=module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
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

// package.json
var name = "dsh-token-budget";
var version = "0.1.10";

// src/updates.ts
var currentVersion = version;
var repo = "iDecisionTree/dsh-token-budget";
var changelog = "https://github.com/" + repo + "/blob/main/CHANGELOG.md";
var desktopUpdate = "dsh plugin --profile desktop update dsh-token-budget --ignore-scripts";
function parts(value) {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(value))
    throw new Error("Invalid release version");
  return value.split(".").map(Number);
}
async function read(file, signal) {
  const url = "https://raw.githubusercontent.com/" + repo + "/main/" + file;
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(1e4)])
  });
  if (!response.ok) throw new Error("GitHub request failed");
  return response;
}
async function checkVersion(signal) {
  const manifest = await (await read("package.json", signal)).json();
  if (manifest?.name !== name) throw new Error("Unexpected package");
  const latest = manifest.version;
  const local = parts(currentVersion);
  const remote = parts(latest);
  const difference = remote.map((v, i) => v - local[i]).find((v) => v !== 0) ?? 0;
  const status = difference > 0 ? "available" : difference < 0 ? "ahead" : "current";
  return { latest, status };
}
async function releaseNotes(latest, signal) {
  const log = await (await read("CHANGELOG.md", signal)).text();
  const section = log.split(/^## /m).find((s) => s.startsWith(latest + " "));
  return (section ?? "").split(/\r?\n/).filter((line) => line.startsWith("- ")).slice(0, 6).map((line) => line.slice(2, 402).replaceAll("`", ""));
}

// src/client.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var css = ".tb-page{color:var(--dsw-alias-label-primary);font:inherit;max-width:690px;margin-inline:auto;padding:8px 2px 24px;font-variant-numeric:tabular-nums}.tb-page *{box-sizing:border-box}.tb-page h2{font-size:20px;font-weight:600;margin:4px 0 14px}.tb-page strong{font-weight:550}.tb-page .tb-head,.tb-page label,.tb-page footer,.tb-page .tb-flex{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:space-between}.tb-page label{border-bottom:1px solid var(--dsw-alias-border-l2);padding:13px 0;font-size:14px}.tb-page small,.tb-page .tb-soft{display:block;font-size:12px;color:var(--dsw-alias-label-secondary);margin-top:4px}.tb-page input{width:84px;padding:7px 8px;text-align:right;border-radius:8px;font:inherit;border:1px solid var(--dsw-alias-border-l4);color:inherit;background:var(--dsw-alias-bg-layer-3)}.tb-page .tb-preview{background:color-mix(in srgb,currentColor 5%,transparent);padding:14px 16px;border-radius:12px}.tb-page .tb-strip{height:9px;display:flex;gap:2px;border-radius:8px;overflow:hidden;margin:12px 0 8px}.tb-page .tb-strip span{min-width:1px}.tb-page .tb-key{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}.tb-page output{display:block;font-size:18px;font-weight:550;margin-top:3px}.tb-page summary{padding:14px 0;cursor:pointer;font-weight:500}.tb-page details{border-bottom:1px solid var(--dsw-alias-border-l2)}.tb-page footer{margin:12px 0}.tb-page button{cursor:pointer;font:inherit;padding:7px 13px;border:none;border-radius:8px;background:transparent;color:inherit}.tb-page button:disabled{opacity:.5;cursor:default}.tb-page button:enabled:hover{filter:brightness(.93);background-color:color-mix(in srgb,currentColor 8%,transparent)}.tb-update{scroll-margin-bottom:22px;border-top:1px solid var(--dsw-alias-border-l2);padding-top:14px;font-size:13px;line-height:1.55;overflow-wrap:anywhere}.tb-update a{margin-inline-start:12px;color:inherit;text-decoration:underline;text-underline-offset:3px}.tb-update button{padding:5px 10px;border:1px solid var(--dsw-alias-border-l4)}.tb-update .tb-result{margin-top:10px}.tb-update ul{list-style:disc;margin:8px 0;padding-inline-start:18px}.tb-update li{margin:4px 0}.tb-update code{display:block;user-select:all;white-space:pre-wrap;font-size:12px;border-radius:8px;padding:10px;background:color-mix(in srgb,currentColor 6%,transparent);margin:8px 0}.tb-page .tb-save,.tb-page .tb-save:enabled:hover{background:var(--dsw-alias-button-primary-fill,#4167e9);color:var(--dsw-alias-label-primary-foreground,#fff)}.tb-page [role=alert]{color:var(--dsw-alias-state-error-primary,#cc4949);margin:10px 0;font-size:13px}";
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
    installed: "\u5F53\u524D\u7248\u672C",
    check: "\u68C0\u67E5\u66F4\u65B0",
    checking: "\u6B63\u5728\u68C0\u67E5\u2026",
    log: "\u66F4\u65B0\u65E5\u5FD7",
    available: "\u53D1\u73B0\u65B0\u7248\u672C",
    current: "\u5DF2\u662F\u6700\u65B0\u7248\u672C",
    ahead: "\u5F53\u524D\u7248\u672C\u8F83\u65B0\uFF0CGitHub \u6700\u65B0\u7248\u672C\u4E3A",
    failed: "\u65E0\u6CD5\u4ECE GitHub \u83B7\u53D6\u7248\u672C\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u540E\u91CD\u8BD5\u3002",
    instructions: "\u4EC5\u9002\u7528\u4E8E\u4ECE GitHub \u9ED8\u8BA4\u5206\u652F\u5B89\u88C5\u7684\u684C\u9762\u7248\u3002\u8BF7\u5148\u590D\u5236\u547D\u4EE4\uFF0C\u7B49\u5F85\u4EFB\u52A1\u7ED3\u675F\u5E76\u5B8C\u5168\u9000\u51FA DSH\uFF0C\u5728\u7EC8\u7AEF\u6267\u884C\u540E\u91CD\u65B0\u6253\u5F00\u3002",
    copy: "\u590D\u5236\u66F4\u65B0\u547D\u4EE4",
    copied: "\u5DF2\u590D\u5236",
    manual: "\u8BF7\u9009\u4E2D\u4E0A\u65B9\u547D\u4EE4\u624B\u52A8\u590D\u5236\u3002",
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
    installed: "Current version",
    check: "Check for updates",
    checking: "Checking\u2026",
    log: "Changelog",
    available: "Update available",
    current: "Up to date",
    ahead: "Local version is newer. Latest on GitHub",
    failed: "Could not read the version from GitHub. Check your connection and try again.",
    instructions: "Desktop installs from the default GitHub branch only. Copy the command, wait for tasks to finish and quit DSH. Run the command in a terminal, then reopen DSH.",
    copy: "Copy update command",
    copied: "Copied",
    manual: "Select and copy the command above manually.",
    wait: "Loading settings\u2026"
  }
};
var keys = Object.keys(defaults);
function UpdatePanel({ t }) {
  const [result, show] = (0, import_react.useState)("idle");
  const [notes, setNotes] = (0, import_react.useState)([]);
  const [copy, setCopy] = (0, import_react.useState)("copy");
  const request = (0, import_react.useRef)(null);
  const panel = (0, import_react.useRef)(null);
  (0, import_react.useEffect)(() => () => request.current?.abort(), []);
  (0, import_react.useEffect)(() => {
    if (result !== "idle" && result !== "checking") panel.current?.scrollIntoView({ block: "nearest" });
  }, [result, notes, copy]);
  async function check() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    show("checking");
    setNotes([]);
    setCopy("copy");
    try {
      const found = await checkVersion(signal);
      if (signal.aborted) return;
      show(found);
      if (found.status === "available") {
        const bullets = await releaseNotes(found.latest, signal).catch(() => []);
        if (!signal.aborted && bullets.length) setNotes(bullets);
      }
    } catch {
      if (!signal.aborted) show("failed");
    }
  }
  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(desktopUpdate);
      setCopy("copied");
    } catch {
      setCopy("manual");
    }
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "tb-update", ref: panel, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "tb-flex", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
        t("installed"),
        " ",
        currentVersion,
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("a", { href: changelog, target: "_blank", rel: "noopener noreferrer", children: [
          t("log"),
          " \u2197"
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: check, disabled: result === "checking", children: t(result === "checking" ? "checking" : "check") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { role: "status", children: [
      result === "failed" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "tb-result", children: t("failed") }),
      typeof result === "object" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "tb-result", children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("strong", { children: [
        t(result.status),
        " ",
        result.latest
      ] }) })
    ] }),
    typeof result === "object" && result.status === "available" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
      !!notes.length && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", { children: notes.map((line, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: line }, i)) }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { children: t("instructions") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("code", { children: desktopUpdate }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: copyCommand, children: t(copy === "copied" ? "copied" : "copy") }),
      copy === "manual" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { role: "status", children: t("manual") })
    ] })
  ] });
}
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
  const parts2 = [total - growth, growth - margin, margin];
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
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "tb-strip", children: parts2.map((n, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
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
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("output", { children: error ? "\u2014" : parts2[i] + "K" })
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
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(UpdatePanel, { t })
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
