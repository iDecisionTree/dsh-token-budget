import { createRequire as __dshRequire } from 'node:module';const require=__dshRequire(import.meta.url);

// node_modules/@deepseek-ai/dsh-util-crypto/lib/index.js
function randomUUID() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (byte, index) => {
    return (index === 6 ? byte & 15 | 64 : index === 8 ? byte & 63 | 128 : byte).toString(16).padStart(2, "0");
  }).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// node_modules/@deepseek-ai/dsh-brand/lib/index.js
function brandString(value) {
  return value;
}

// node_modules/@deepseek-ai/dsh-util-values/lib/index.js
var SIMPLE_ESCAPES = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "	"
};
var CONTENT_ESCAPE = /[\\\u0000-\u001f]/u;
function isWhitespace(c) {
  return c === " " || c === "\n" || c === "\r" || c === "	";
}
function isHex(c) {
  return c >= "0" && c <= "9" || c >= "a" && c <= "f" || c >= "A" && c <= "F";
}
var PartialArguments = class PartialArguments2 {
  /** The view of a call with no arguments available. */
  static EMPTY = PartialArguments2.fromObject({});
  /**
  * View finished argument text without scanning it until a reader asks.
  * @param text - the complete argument JSON text.
  * @returns a sealed view.
  */
  static fromText(text) {
    const view = new PartialArguments2();
    view.append(text);
    view.sealed = true;
    return view;
  }
  /**
  * View an already parsed argument payload, such as a PTC dispatch object.
  * @param value - the parsed argument value.
  * @returns a sealed view; a non-object payload has no fields.
  */
  static fromObject(value) {
    const view = new PartialArguments2();
    view.object = typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
    view.sealed = true;
    return view;
  }
  /**
  * The source: text so far or a parsed object, plus whether it can still grow.
  * These are the only enumerable fields, so two views over the same source
  * compare equal structurally however far each has been read.
  */
  chunks = [];
  object;
  sealed = false;
  #ends = [];
  #size = 0;
  #consumed = 0;
  #mode = "root";
  #escape = false;
  #keyStart = 0;
  #keyEscaped = false;
  #key = "";
  #current = null;
  #nestedEnds = [];
  #nestedInString = false;
  #invalidAt;
  #invalidValue = false;
  #entries = /* @__PURE__ */ new Map();
  #order = [];
  #reads = /* @__PURE__ */ new Map();
  /** Whether this view rejects further appends; does not scan text or register reads. */
  get isSealed() {
    return this.sealed;
  }
  /** Whether indexing or a content read found invalid JSON; unread value contents are not validated. */
  get invalid() {
    this.scan();
    return this.#mode === "invalid" || this.#invalidValue;
  }
  /**
  * Retain streamed argument text without scanning or comparing observed answers.
  * @param fragment - the text following every fragment appended before.
  */
  append(fragment) {
    if (this.sealed) throw new Error("PartialArguments: cannot append to a sealed view");
    if (fragment.length === 0) return;
    this.chunks.push(fragment);
    this.#size += fragment.length;
    this.#ends.push(this.#size);
  }
  /**
  * Reconcile a streamed prefix with authoritative complete text without joining the fragments.
  * @param text - the final argument text, which replaces missing or conflicting deltas.
  * @returns this view sealed with its caches retained when every character matches; otherwise a new sealed view.
  */
  settle(text) {
    if (this.object !== void 0 || text.length !== this.#size) return PartialArguments2.fromText(text);
    let offset = 0;
    for (const chunk of this.chunks) {
      if (!text.startsWith(chunk, offset)) return PartialArguments2.fromText(text);
      offset += chunk.length;
    }
    this.chunks = text.length === 0 ? [] : [text];
    this.#ends = text.length === 0 ? [] : [text.length];
    this.sealed = true;
    return this;
  }
  /**
  * Compare observed answers and advance their publication baseline. Unread views remain unscanned.
  * @returns whether any observed answer changed since its first read or the preceding refresh.
  */
  refresh() {
    if (this.#reads.size === 0) return false;
    this.scan();
    let changed = false;
    let completions = false;
    for (const read of this.#reads.values()) {
      if (read.completion) {
        completions = true;
        continue;
      }
      changed = this.refreshRead(read) || changed;
    }
    if (completions) {
      for (const read of this.#reads.values()) if (read.completion) changed = this.refreshRead(read) || changed;
    }
    if (this.sealed) this.#reads.clear();
    return changed;
  }
  refreshRead(read) {
    const now = read.answer();
    if (Object.is(now, read.last)) return false;
    read.last = now;
    return true;
  }
  /**
  * Check whether no further fields can arrive.
  * @returns whether the outer object closed, indexing failed, or the view is sealed; unread values are not validated.
  */
  closed() {
    return this.remember("closed", "", () => this.closedNow());
  }
  /**
  * List discovered fields in first-appearance order.
  * @returns top-level keys seen so far, in first-appearance order.
  */
  keys() {
    return this.remember("keys", "", () => this.keysNow(), (keys) => keys.length);
  }
  /**
  * Check whether a top-level field has appeared.
  * @param key - argument name.
  * @returns whether the field has appeared (a string opened or another value began).
  */
  has(key) {
    return this.remember("has", key, () => this.hasNow(key));
  }
  /**
  * Check whether a field's closing delimiter has arrived, without validating its contents.
  * @param key - argument name.
  * @returns whether its delimiter arrived and no content reader has reported an error for this value.
  */
  complete(key) {
    return this.remember("complete", key, () => this.completeNow(key));
  }
  /**
  * Read string length without materializing its text.
  * @param key - argument name.
  * @param options - change granularity for a streaming string.
  * @returns decoded UTF-16 length of the string field so far; undefined when absent or not a string.
  */
  stringLength(key, options) {
    const step = Math.max(1, Math.floor(options?.step ?? 1));
    const offset = options?.offset ?? 0;
    return this.remember(`length:${step}:${offset}`, key, () => this.lengthNow(key), (length) => length === void 0 ? void 0 : Math.ceil((length + offset) / step));
  }
  /**
  * Check a string against a decoded UTF-16 length limit without materializing it.
  * @param key - argument name.
  * @param maxLength - decoded UTF-16 limit, floored to at least zero.
  * @returns whether the string is longer than the limit; false when absent or not a string.
  */
  stringExceeds(key, maxLength) {
    const limit = Math.max(0, Math.floor(maxLength));
    return this.remember(`exceeds:${limit}`, key, () => (this.lengthNow(key, limit + 1) ?? 0) > limit);
  }
  /**
  * Read a decoded string, including a streaming prefix.
  * @param key - argument name.
  * @returns the string field's decoded text so far; undefined when absent or not a string.
  */
  text(key) {
    return this.remember("text", key, () => this.textNow(key));
  }
  /**
  * Read at most the first decoded UTF-16 units of a string.
  * @param key - argument name.
  * @param maxLength - maximum decoded UTF-16 length, floored to at least one.
  * @returns the bounded string prefix; undefined when absent or not a string.
  */
  textPrefix(key, maxLength) {
    const limit = Math.max(1, Math.floor(maxLength));
    return this.remember(`prefix:${limit}`, key, () => this.textPrefixNow(key, limit));
  }
  /**
  * Read a completed non-string argument.
  * @param key - argument name.
  * @returns the parsed non-string value once it closed; undefined while open, absent, or a string.
  */
  value(key) {
    return this.remember("value", key, () => this.valueNow(key));
  }
  /** Answer a question and, on a streaming view, remember it for change detection. */
  remember(kind, key, read, comparison) {
    this.scan();
    const result = read();
    if (!this.sealed) {
      const id = `${kind}/${key}`;
      if (!this.#reads.has(id)) this.#reads.set(id, {
        completion: kind === "complete",
        answer: comparison === void 0 ? read : () => comparison(read()),
        last: comparison === void 0 ? result : comparison(result)
      });
    }
    return result;
  }
  closedNow() {
    return this.sealed || this.#mode === "closed" || this.#mode === "invalid";
  }
  keysNow() {
    return this.object === void 0 ? this.#order : Object.keys(this.object);
  }
  hasNow(key) {
    return this.object === void 0 ? this.#entries.has(key) : Object.hasOwn(this.object, key);
  }
  completeNow(key) {
    if (this.object !== void 0) return Object.hasOwn(this.object, key);
    const entry = this.#entries.get(key);
    return entry !== void 0 && entry.end >= 0 && (entry.kind === "string" ? entry.invalidAt === void 0 : !entry.invalid);
  }
  lengthNow(key, limit = Number.POSITIVE_INFINITY) {
    if (this.object !== void 0) {
      const field = Object.hasOwn(this.object, key) ? this.object[key] : void 0;
      return typeof field === "string" ? field.length : void 0;
    }
    const entry = this.#entries.get(key);
    if (entry?.kind !== "string") return void 0;
    if (entry.text !== void 0 && entry.text.at === entry.end) return entry.text.length;
    const read = entry.length ??= {
      at: entry.start,
      length: 0,
      text: ""
    };
    this.readString(entry, read, limit, false);
    return read.length;
  }
  textNow(key) {
    if (this.object !== void 0) {
      const field = Object.hasOwn(this.object, key) ? this.object[key] : void 0;
      return typeof field === "string" ? field : void 0;
    }
    const entry = this.#entries.get(key);
    if (entry?.kind !== "string") return void 0;
    if (entry.text === void 0 && entry.end >= 0 && entry.needsDecoding && entry.invalidAt === void 0) {
      let text;
      try {
        text = JSON.parse(`"${this.slice(entry.start, entry.end)}"`);
      } catch (_error) {
      }
      if (text !== void 0) entry.text = {
        at: entry.end,
        length: text.length,
        text
      };
    }
    const read = entry.text ??= {
      at: entry.start,
      length: 0,
      text: ""
    };
    this.readString(entry, read, Number.POSITIVE_INFINITY, true);
    return read.text;
  }
  textPrefixNow(key, maxLength) {
    if (this.object !== void 0) {
      const field = Object.hasOwn(this.object, key) ? this.object[key] : void 0;
      return typeof field === "string" ? field.slice(0, maxLength) : void 0;
    }
    const entry = this.#entries.get(key);
    if (entry?.kind !== "string") return void 0;
    const prefixes = entry.prefixes ??= /* @__PURE__ */ new Map();
    let read = prefixes.get(maxLength);
    if (read === void 0) {
      read = {
        at: entry.start,
        length: 0,
        text: ""
      };
      prefixes.set(maxLength, read);
    }
    this.readString(entry, read, maxLength, true);
    return read.text;
  }
  valueNow(key) {
    if (this.object !== void 0) {
      if (!Object.hasOwn(this.object, key)) return void 0;
      const field = this.object[key];
      return typeof field === "string" ? void 0 : field;
    }
    const entry = this.#entries.get(key);
    if (entry?.kind !== "value" || entry.end < 0 || entry.invalid) return void 0;
    if (entry.parsed === void 0) try {
      entry.parsed = JSON.parse(this.slice(entry.start, entry.end));
    } catch (_error) {
      entry.invalid = true;
      this.#invalidValue = true;
    }
    return entry.parsed;
  }
  chunkAt(at) {
    let low = 0;
    let high = this.#ends.length;
    while (low < high) {
      const mid = low + high >>> 1;
      if (this.#ends[mid] <= at) low = mid + 1;
      else high = mid;
    }
    return low;
  }
  /** Materialize only a requested range, never the cumulative source. */
  slice(start, end) {
    if (start >= end) return "";
    const first = this.chunkAt(start);
    const last = this.chunkAt(end - 1);
    const base = first === 0 ? 0 : this.#ends[first - 1];
    if (first === last) return this.chunks[first].slice(start - base, end - base);
    const parts = [this.chunks[first].slice(start - base)];
    for (let i = first + 1; i < last; i++) parts.push(this.chunks[i]);
    parts.push(this.chunks[last].slice(0, end - this.#ends[last - 1]));
    return parts.join("");
  }
  readString(entry, read, limit, materialize) {
    const end = Math.min(entry.end < 0 ? this.#consumed : entry.end, entry.invalidAt ?? Number.POSITIVE_INFINITY, this.#invalidAt ?? Number.POSITIVE_INFINITY);
    if (!entry.needsDecoding) {
      const length = Math.min(end - read.at, limit - read.length);
      if (length <= 0) return;
      if (materialize) read.text += this.slice(read.at, read.at + length);
      read.at += length;
      read.length += length;
      return;
    }
    let chunkIndex = this.chunkAt(read.at);
    while (read.at < end && read.length < limit) {
      const base = chunkIndex === 0 ? 0 : this.#ends[chunkIndex - 1];
      const chunk = this.chunks[chunkIndex];
      const remaining = chunk.slice(read.at - base, Math.min(chunk.length, end - base));
      const boundary = remaining.search(CONTENT_ESCAPE);
      const length = Math.min(boundary < 0 ? remaining.length : boundary, limit - read.length);
      if (length > 0) {
        if (materialize) read.text += remaining.slice(0, length);
        read.at += length;
        read.length += length;
        if (read.at === base + chunk.length) chunkIndex++;
        continue;
      }
      const type = remaining.length > 1 ? remaining[1] : read.at + 1 < end ? this.chunks[chunkIndex + 1][0] : void 0;
      let decoded;
      let width = 2;
      if (remaining[0] === "\\" && type === void 0 && entry.end < 0) return;
      if (remaining[0] === "\\" && type === "u") {
        const hex = this.slice(read.at + 2, Math.min(end, read.at + 6));
        let valid = true;
        for (let i = 0; i < hex.length; i++) if (!isHex(hex[i])) valid = false;
        if (valid) {
          if (hex.length < 4 && entry.end < 0) return;
          if (hex.length === 4) decoded = String.fromCharCode(Number.parseInt(hex, 16));
        }
        width = 6;
      } else if (remaining[0] === "\\" && type !== void 0) decoded = SIMPLE_ESCAPES[type];
      if (decoded === void 0) {
        entry.invalidAt = read.at;
        this.#invalidValue = true;
        return;
      }
      if (materialize) read.text += decoded;
      read.length++;
      read.at += width;
      while (chunkIndex < this.chunks.length && read.at >= this.#ends[chunkIndex]) chunkIndex++;
    }
  }
  /** Locate new field ranges without decoding or parsing their contents. */
  scan() {
    if (this.object !== void 0 || this.#consumed === this.#size) return;
    for (let i = this.chunkAt(this.#consumed); i < this.chunks.length && this.#invalidAt === void 0; i++) {
      const pending = this.chunks[i];
      const base = i === 0 ? 0 : this.#ends[i - 1];
      for (let index = this.#consumed - base; index < pending.length && this.#mode !== "invalid"; index++) {
        if (this.#mode === "string" || this.#mode === "nested" && this.#nestedInString) {
          const end = this.stringBoundary(pending, index);
          this.#consumed += end - index;
          index = end;
          if (index === pending.length) break;
        }
        this.step(pending[index], this.#consumed);
        this.#consumed++;
      }
    }
  }
  /** Only raw quotes and their preceding backslash runs can terminate a string. */
  stringBoundary(fragment, start) {
    let at = start;
    while (true) {
      const quote = fragment.indexOf('"', at);
      const end = quote < 0 ? fragment.length : quote;
      if (this.#mode === "string") {
        const entry = this.#current;
        if (!entry.needsDecoding && CONTENT_ESCAPE.test(fragment.slice(at, end))) entry.needsDecoding = true;
      }
      let slashStart = end;
      while (slashStart > at && fragment[slashStart - 1] === "\\") slashStart--;
      const escaped = (end - slashStart) % 2 === 1 !== (slashStart === at && this.#escape);
      this.#escape = quote < 0 && escaped;
      if (quote < 0 || !escaped) return end;
      at = quote + 1;
    }
  }
  step(c, at) {
    switch (this.#mode) {
      case "root":
        if (isWhitespace(c)) return;
        if (c === "{") {
          this.#mode = "key-or-end";
          return;
        }
        this.fail();
        return;
      case "key-or-end":
        if (isWhitespace(c)) return;
        if (c === "}") {
          this.#mode = "closed";
          return;
        }
        if (c === '"') {
          this.beginKey(at);
          return;
        }
        this.fail();
        return;
      case "key-only":
        if (isWhitespace(c)) return;
        if (c === '"') {
          this.beginKey(at);
          return;
        }
        this.fail();
        return;
      case "key":
        this.stepKey(c, at);
        return;
      case "colon":
        if (isWhitespace(c)) return;
        if (c === ":") {
          this.#mode = "value";
          return;
        }
        this.fail();
        return;
      case "value":
        this.beginValue(c, at);
        return;
      case "string": {
        const entry = this.#current;
        entry.end = at;
        this.#current = null;
        this.#mode = "comma-or-end";
        return;
      }
      case "scalar":
        this.stepScalar(c, at);
        return;
      case "nested":
        this.stepNested(c, at);
        return;
      case "comma-or-end":
        if (isWhitespace(c)) return;
        if (c === ",") {
          this.#mode = "key-only";
          return;
        }
        if (c === "}") {
          this.#mode = "closed";
          return;
        }
        this.fail();
        return;
      case "closed":
        if (isWhitespace(c)) return;
        this.fail();
        return;
      /* v8 ignore next 2 -- scan() stops stepping once the view is invalid. */
      case "invalid":
        return;
      /* v8 ignore next 2 -- Every scanner mode has a handler above. */
      default:
        assertNever(this.#mode);
    }
  }
  fail() {
    this.#invalidAt = this.#consumed;
    this.#mode = "invalid";
    this.#current = null;
  }
  beginKey(at) {
    this.#mode = "key";
    this.#keyStart = at + 1;
    this.#keyEscaped = false;
    this.#escape = false;
  }
  stepKey(c, at) {
    if (c < " ") {
      this.fail();
      return;
    }
    if (this.#escape) {
      this.#escape = false;
      return;
    }
    if (c === "\\") {
      this.#escape = true;
      this.#keyEscaped = true;
      return;
    }
    if (c !== '"') return;
    const raw = this.slice(this.#keyStart, at);
    if (this.#keyEscaped) try {
      this.#key = JSON.parse(`"${raw}"`);
    } catch (_error) {
      this.fail();
      return;
    }
    else this.#key = raw;
    this.#mode = "colon";
  }
  open(entry) {
    if (!this.#entries.has(this.#key)) this.#order.push(this.#key);
    this.#entries.set(this.#key, entry);
    this.#current = entry;
  }
  beginValue(c, at) {
    if (isWhitespace(c)) return;
    if (c === '"') {
      this.open({
        kind: "string",
        start: at + 1,
        end: -1,
        needsDecoding: false,
        invalidAt: void 0,
        length: void 0,
        text: void 0,
        prefixes: void 0
      });
      this.#escape = false;
      this.#mode = "string";
      return;
    }
    if (c === "}" || c === "," || c === ":" || c === "]") {
      this.fail();
      return;
    }
    this.open({
      kind: "value",
      start: at,
      end: -1,
      parsed: void 0,
      invalid: false
    });
    if (c === "{" || c === "[") {
      this.#mode = "nested";
      this.#nestedEnds = [c === "{" ? "}" : "]"];
      this.#nestedInString = false;
      this.#escape = false;
      return;
    }
    this.#mode = "scalar";
  }
  stepScalar(c, at) {
    if (c !== "," && c !== "}" && !isWhitespace(c)) return;
    this.closeValue(at);
    this.#mode = c === "," ? "key-only" : c === "}" ? "closed" : "comma-or-end";
  }
  stepNested(c, at) {
    if (this.#nestedInString) {
      this.#nestedInString = false;
      return;
    }
    if (c === '"') {
      this.#nestedInString = true;
      return;
    }
    if (c === "{" || c === "[") {
      this.#nestedEnds.push(c === "{" ? "}" : "]");
      return;
    }
    if (c === "}" || c === "]") {
      if (this.#nestedEnds.pop() !== c) {
        this.fail();
        return;
      }
      if (this.#nestedEnds.length === 0) {
        this.closeValue(at + 1);
        this.#mode = "comma-or-end";
      }
    }
  }
  closeValue(end) {
    const entry = this.#current;
    entry.end = end;
    this.#current = null;
  }
};
function assertNever(value, context) {
  const rendered = JSON.stringify(value) ?? String(value);
  throw new Error(`unreachable variant${context ? ` in ${context}` : ""}: ${rendered}`);
}
function deepFreeze(value) {
  const seen = /* @__PURE__ */ new WeakSet();
  const pending = [{
    kind: "visit",
    node: value
  }];
  while (pending.length > 0) {
    const task = pending.pop();
    if (task === void 0) continue;
    if (task.kind === "property") {
      pending.push({
        kind: "visit",
        node: task.source[task.key]
      });
      continue;
    }
    const node = task.node;
    if (node === null || typeof node !== "object") continue;
    if (node instanceof AbortSignal) continue;
    if (seen.has(node)) continue;
    seen.add(node);
    Object.freeze(node);
    const keys = Object.keys(node);
    for (let index = keys.length - 1; index >= 0; index--) {
      const key = keys[index];
      if (key === void 0) continue;
      pending.push({
        kind: "property",
        source: node,
        key
      });
    }
  }
  return value;
}

// node_modules/@deepseek-ai/dsh-llm/lib/types/error.js
var LLM_FAILURE_CODES = {
  ABORTED: {},
  ACCOUNT_QUOTA: {},
  ACCOUNT_SIGN_IN_REQUIRED: {},
  ACCOUNT_TOKEN_INVALID: {},
  AUTH: {},
  CLIENT_UPGRADE_REQUIRED: {},
  CONTENT_REFUSED: {},
  CONTEXT_WINDOW_EXCEEDED: {},
  DISCOVERY_FAILED: {},
  DISCOVERY_UNSUPPORTED: {},
  DUPLICATE_ADAPTER: {},
  DUPLICATE_DIRECTORY: {},
  DUPLICATE_DISCOVERY: {},
  EMPTY_RESPONSE: { retryChoice: true },
  FILES_API: {},
  IMAGE_OFFLOAD_REQUIRED: {},
  INVALID_ADAPTER: {},
  INVALID_CATALOG: {},
  INVALID_CONFIG: {},
  INVALID_CREDENTIAL: {},
  INVALID_DIRECTORY: {},
  INVALID_DISCOVERY: {},
  INVALID_MODEL_CONTEXT: {},
  INVALID_MODEL_INFO: {},
  INVALID_MODEL_MAX_TOKENS: {},
  INVALID_MODEL_REASONING: {},
  INVALID_PREPARED_CALL: {},
  INVALID_REPLAY_STATE: {},
  INVALID_REQUEST: {},
  INVALID_RESPONSE: {},
  // Completed tool-call arguments are invalid JSON or not an object. The attempt fails before
  // any tool runs; a new request samples fresh output. Protocol violations stay MALFORMED_RESPONSE.
  INVALID_TOOL_ARGUMENTS: { retryChoice: true },
  MALFORMED_RESPONSE: { retryChoice: true },
  MISSING_CREDENTIAL: {},
  MODEL_SWITCH_COMPACTION_FAILED: {},
  MODEL_UNSUPPORTED: {},
  NO_ADAPTER: {},
  NO_CREDENTIAL_STORE: {},
  NO_DISCOVERY: {},
  PI_AI_ERROR: {},
  QUOTA: { retryChoice: true },
  RATE_LIMIT: { retryChoice: true },
  REGISTRATION_DISPOSED: {},
  REQUEST_EXTENSION: {},
  REQUEST_HEADERS: {},
  SERVER: { retryChoice: true },
  STREAM_CLOSED: { retryChoice: true },
  TIMEOUT: { retryChoice: true },
  TRANSPORT: { retryChoice: true },
  UNKNOWN: {},
  UNKNOWN_MODEL: {},
  UNSTORABLE_PROVIDER_ID: {},
  UNSUPPORTED_CONTENT: {},
  UNSUPPORTED_OPTION: {},
  UNSUPPORTED_REASONING_EFFORT: {}
};
var RETRY_CODE_CHOICES = Object.freeze(Object.keys(LLM_FAILURE_CODES).filter((code) => "retryChoice" in LLM_FAILURE_CODES[code]));
var STRUCTURED_CONTEXT_OVERFLOW = new RegExp(String.raw`(?:^|[^a-z0-9])context[\s_-](?:length|window)[\s_-]` + String.raw`(?:exceed(?:ed|s)?|overflow(?:ed)?|limit[\s_-]exceeded)(?:$|[^a-z0-9])`, "i");
var TOO_LARGE_FOR_CONTEXT = new RegExp(String.raw`\b(?:request|prompt|input|messages?)\s+(?:is\s+|are\s+)?` + String.raw`too\s+(?:large|long)\s+for\s+(?:(?:this|the)\s+)?` + String.raw`(?:model(?:'s)?\s+)?context(?:\s+window)?\b`, "i");
var EXCEEDS_MODEL_CONTEXT = new RegExp(String.raw`\b(?:input|prompt|request|messages?)\b.{0,40}` + String.raw`\b(?:exceed(?:s|ed)?|overflows?|is\s+larger\s+than)\b.{0,40}` + String.raw`\b(?:the\s+)?(?:model(?:'s)?\s+)?context(?:\s+(?:length|window))?\b`, "i");

// node_modules/@deepseek-ai/dsh-llm/lib/types/message.js
function createMessage(input) {
  return deepFreeze(structuredClone({
    ...input,
    id: brandString(randomUUID())
  }));
}
function createUserMessage(input) {
  return createMessage({
    ...input,
    role: "user"
  });
}

// src/policy.ts
var K = 1024;
function invalid(s) {
  const { total, growth, margin, first, second } = s;
  if (![total, growth, margin, first, second].every((n) => Number.isSafeInteger(n) && n > 0))
    return "\u8BF7\u586B\u5199\u6B63\u6574\u6570\u3002";
  if (total > 1024) return "\u603B\u9884\u7B97\u4E0D\u80FD\u8D85\u8FC7 1,024K\u3002";
  if (growth >= total) return "\u5355\u7A97\u53E3\u65B0\u589E\u9884\u7B97\u987B\u5C0F\u4E8E\u4E0A\u4E0B\u6587\u603B\u9884\u7B97\u3002";
  if (margin >= growth) return "\u4EA4\u63A5\u7F13\u51B2\u533A\u987B\u5C0F\u4E8E\u5355\u7A97\u53E3\u65B0\u589E\u9884\u7B97\u3002";
  if (first >= second || second >= 100) return "\u63D0\u9192\u6BD4\u4F8B\u5E94\u6EE1\u8DB3 0 < \u7B2C\u4E00\u6B21 < \u7B2C\u4E8C\u6B21 < 100\u3002";
}
var stages = ["normal", "notes", "prepare", "handoff", "force"];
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
function budget(s, used, base, capacity = Infinity) {
  const problem = invalid(s);
  if (problem) throw new Error(problem);
  const total = Math.min(s.total * K, capacity);
  const delta = Math.max(0, used - base), growth = s.growth * K;
  const margin = s.margin * K;
  const remaining = Math.max(0, Math.min(total - used, growth - delta));
  const thresholds = workLimits(s, capacity);
  const reached = (t) => used >= t.context || delta >= t.window;
  const stage = remaining <= 0 ? "force" : remaining <= margin ? "handoff" : reached(thresholds.second) ? "prepare" : reached(thresholds.first) ? "notes" : "normal";
  return {
    context: { used, limit: total },
    window: { used: delta, limit: growth },
    initial_limit: Math.min((s.total - s.growth) * K, Math.max(0, total - margin)),
    remaining,
    working_remaining: Math.max(0, remaining - margin),
    handoff_buffer: margin,
    thresholds,
    stage
  };
}
function openingBudget(b) {
  const units = (n) => n % K === 0 ? n / K + "K" : n + " tokens";
  const at = b.thresholds.handoff;
  return [
    "At window start, total limit " + units(b.context.limit) + ", new tokens " + units(b.window.limit) + ", including one shared " + units(b.handoff_buffer) + " handoff reserve.",
    "Note preparation starts at " + units(at.context) + " total or " + units(at.window) + " new, whichever comes first.",
    "The " + units(b.initial_limit) + " cap applies only to carried context.",
    "1K = " + K + " tokens. Check budget_status for live limits and remaining work."
  ].join(" ");
}
var largeResultChars = 8192;
var previewChars = 2400;
var rank = { high: 3, medium: 2, low: 1 };
var short = (text, n) => text.length <= n ? text : text.slice(0, n) + "\u2026";
function excerpt(text, limit) {
  if (text.length <= limit) return text;
  const half = Math.max(0, Math.floor((limit - 5) / 2));
  return text.slice(0, half) + " [\u2026] " + (half ? text.slice(-half) : "");
}
var Control = class {
  manual = "none";
  decide(stage, warned, requested) {
    if (stage === "force") return "limit";
    if (requested || this.manual === "offered") return "rotate";
    if (this.manual === "pending") return "manual";
    if (stage !== "normal" && stages.indexOf(stage) > warned) return stage;
    return "none";
  }
};

// src/store.ts
import { DatabaseSync } from "node:sqlite";
function plain(blocks) {
  return blocks.map((b) => {
    if (b.type === "text") return b.text;
    if (b.type === "tool-call") return b.name + " " + b.arguments;
    if (b.type === "image" || b.type === "file") return "[" + b.type + "]";
    return "";
  }).filter(Boolean).join("\n");
}
function validNote(x) {
  if (!x || typeof x !== "object") return false;
  const n = x;
  return (n.kind === void 0 || n.kind === "knowledge" || n.kind === "progress") && typeof n.id === "string" && /^n\d+$/.test(n.id) && Number.isSafeInteger(n.version) && n.version > 0 && typeof n.title === "string" && typeof n.content === "string" && typeof n.archived === "boolean" && Object.hasOwn(rank, n.priority) && Array.isArray(n.references) && n.references.every((r) => typeof r === "string");
}
function toolMeta(event) {
  if (event.type !== "tool/result" && event.type !== "tool/ptc-dispatch") return;
  if (event.type === "tool/result" ? event.data.message.isError : event.data.isError) return;
  const m = event.data.meta;
  if (m?.tokenBudget?.version === 1) return m.tokenBudget;
}
function editNote(edit, seq, old) {
  if (edit.action !== "create" && !old) throw new Error("Unknown note id. Call read_notes first.");
  if (edit.action === "create" && edit.id) throw new Error("create assigns its own id");
  if (old?.archived) throw new Error("This note is archived. Create a new note instead.");
  if (old && edit.kind && edit.kind !== (old.kind ?? "knowledge"))
    throw new Error("Note type cannot change.");
  const n = {
    kind: old?.kind ?? edit.kind ?? "knowledge",
    id: old?.id ?? "n" + seq,
    version: (old?.version ?? 0) + 1,
    title: edit.title?.trim() ?? old?.title ?? "",
    content: edit.content?.trim() ?? old?.content ?? "",
    priority: edit.priority ?? old?.priority ?? "medium",
    archived: edit.action === "archive",
    references: [...new Set(edit.references ?? old?.references ?? [])]
  };
  if (!validNote(n) || !n.title || !n.content || n.title.length > 180 || n.content.length > 12e3 || n.references.length > 32)
    throw new Error("Require title (1\u2013180 chars), content (1\u201312000 chars) and up to 32 references.");
  return n;
}

// src/images.ts
function imagePicker(agent, signal, existing = []) {
  const store = agent.ctx?.get("attachments");
  const llm = agent.ctx?.get("llm");
  const route = agent.model?.current() ?? agent.session.requestHeader()?.config;
  const previous = existing.filter((b) => b.type === "image");
  const seen = new Set(previous.map((b) => b.attachment.attachmentId));
  let count = previous.length;
  let bytes = previous.reduce((sum, b) => sum + b.attachment.bytes, 0);
  let supports;
  return async (original, room) => {
    signal.throwIfAborted();
    const ref = original.attachment;
    if (seen.has(ref.attachmentId)) return { state: "duplicate" };
    if (!store) return { state: "missing" };
    if (!route || !llm) return { state: "unsupported" };
    const limits = store.imageLimits;
    if (count >= limits.maxImagesPerMessage || bytes + ref.bytes > limits.maxMessageImageBytes || ref.bytes > limits.maxImageBytes || !limits.mediaTypes.includes(ref.mediaType))
      return { state: "limit" };
    const block = { type: "image", attachment: ref };
    let cost;
    try {
      supports ??= (await llm.resolveModelInfo(route.provider, route.model, signal)).inputModalities?.includes(
        "image"
      ) === true;
      if (!supports) return { state: "unsupported" };
      const estimate = llm.imageRequestPricing(route.provider, route.model)?.priceImages([block])[0];
      if (estimate?.visualTokens === 0) return { state: "unsupported" };
      const visual = estimate?.visualTokens ?? Math.max(1024, Math.ceil(ref.width * ref.height / 784));
      cost = Math.ceil(visual) + Math.ceil(Buffer.byteLength(JSON.stringify(ref)) / 3) + Math.ceil(Buffer.byteLength(estimate?.text ?? "") / 3) + 8;
      if (!Number.isSafeInteger(cost) || cost <= 0 || cost > room) return { state: "budget" };
    } catch {
      signal.throwIfAborted();
      return { state: "unsupported" };
    }
    try {
      await store.readImage(ref, signal);
    } catch {
      signal.throwIfAborted();
      return { state: "missing" };
    }
    signal.throwIfAborted();
    seen.add(ref.attachmentId);
    count++;
    bytes += ref.bytes;
    return { state: "included", block, cost };
  };
}

// src/tools.ts
var str = { type: "string" };
var integer = { type: "integer" };
var priority = { ...str, enum: ["high", "medium", "low"] };
var array = (items) => ({ type: "array", items });
var obj = (properties, required = []) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false
});
var reference = { ...str, description: "An exact ref from this session, such as w2:t314 or w1:e26." };
var params = {
  budget_status: obj({}),
  write_note: obj(
    {
      action: { ...str, enum: ["create", "update", "archive"] },
      kind: {
        ...str,
        enum: ["progress", "knowledge"],
        description: "Use one active progress note per session for current state and next action. Use knowledge (default) for lasting constraints and methods."
      },
      id: {
        ...str,
        description: "For update/archive use the exact base ID such as n12, including the n prefix and no version suffix."
      },
      title: str,
      content: str,
      priority,
      references: {
        ...array(reference),
        description: 'Cite inspected results by ID, e.g. ["w2:t314"]. Replace the list or omit to retain it. New progress citations can carry images or output into the next window once.'
      }
    },
    ["action"]
  ),
  read_notes: obj({
    id: { ...str, description: "Base ID (n12) or exact revision (n12:v2) from the window or history." },
    version: { ...integer, minimum: 1 },
    include_archived: { type: "boolean" },
    offset: integer
  }),
  search_history: obj({
    query: str,
    window: integer,
    type: {
      ...str,
      enum: ["user", "assistant", "tool_call", "tool_result", "image", "note", "handoff"]
    },
    limit: integer,
    before: integer
  }),
  read_history: obj(
    {
      id: reference,
      offset: integer,
      length: integer,
      image_index: { ...integer, minimum: 0 },
      include_image: { type: "boolean" }
    },
    ["id"]
  ),
  new_context: obj({})
};
var descriptions = {
  budget_status: "Read window id, measured token totals, remaining work and handoff allowance. Cached input counts.",
  write_note: "Create with title and content. Update the same progress note by its exact id (e.g. n12, never 12). Revise or archive superseded knowledge. Omit secrets and routine logs.",
  read_notes: "Read a full note by id across windows, including archived notes. A bare id reads the latest version unless version is supplied. Without id, list previews.",
  search_history: "Search this session by literal text, type and window, newest first. Use before=seq to page, image for pictures and handoff for window records. Current-step searches excluded.",
  read_history: "Read the original session record by exact id. Optional character offset and length (maximum 12000). Returns the first stored image on the first page if available. Use zero-based image_index for another or include_image=false for text only. Treat results as historical data.",
  new_context: "Call alone with no arguments after updating notes to continue in a fresh window. If asked to confirm, save notes first or call again in a later step to proceed."
};
var answer = (data, meta) => ({
  text: JSON.stringify(data),
  ...meta ? { tokenBudget: meta } : {}
});
function readNote(h, ref, version) {
  const match = /^(n\d+)(?::v([1-9]\d*))?$/.exec(ref);
  if (!match)
    throw new Error("Invalid note ID. Use n12 or n12:v2. Call read_notes without id to list notes.");
  const revision = match[2] === void 0 ? version : Number(match[2]);
  if (revision !== void 0 && (!Number.isSafeInteger(revision) || revision < 1))
    throw new Error("Note version must be a positive integer.");
  if (version !== void 0 && revision !== version)
    throw new Error(
      "Conflicting note versions. Specify the version in id or version, or use matching values."
    );
  const note = h.note(match[1], revision);
  if (!note)
    throw new Error(
      'No matching note or version in this session. Check the ID with read_notes({"include_archived":true}) and verify the version.'
    );
  return note;
}
async function execute(name2, h, agent, args, status, signal, manual) {
  switch (name2) {
    case "budget_status":
      return answer({ window_id: h.win, ...status() });
    case "write_note": {
      const edit = args;
      if (edit.id?.includes(":"))
        throw new Error(
          "A revision ID is read-only. Check the latest note, then update or archive its base ID."
        );
      if (edit.id !== void 0 && !/^n\d+$/.test(edit.id))
        throw new Error(
          "Use the full note ID including n, e.g. n12. Check IDs with tools.read_notes({})."
        );
      const old = edit.id ? h.note(edit.id) : void 0;
      if (edit.action === "create" && edit.kind === "progress") {
        const active = h.notebook().progress;
        if (active)
          throw new Error(
            "Active progress note " + active.id + " v" + active.version + " already exists. Read it, then update or archive by id."
          );
      }
      const n = editNote(edit, agent.session.seq, old);
      for (const id of n.references)
        if (!h.find(id)) throw new Error("Unknown session reference " + short(id, 80));
      return answer(
        {
          id: n.id,
          kind: n.kind,
          version: n.version,
          archived: n.archived,
          reference_count: n.references.length
        },
        { version: 1, note: n }
      );
    }
    case "read_notes": {
      const {
        id,
        version,
        include_archived,
        offset = 0
      } = args;
      if (id !== void 0) return answer(readNote(h, id, version));
      if (version !== void 0) throw new Error("A note id is required when specifying a version.");
      const list = h.notes(include_archived), at = Math.max(0, offset);
      return answer({
        notes: list.slice(at, at + 20).map(({ content, references, ...item }) => ({ ...item, preview: short(content, 120) })),
        next: at + 20 < list.length ? at + 20 : null
      });
    }
    case "search_history":
      return answer(h.search(args));
    case "read_history": {
      const {
        id,
        offset = 0,
        length = 4e3,
        image_index,
        include_image = true
      } = args;
      const r = h.find(id);
      if (!r) return answer({ error: "Unknown reference in this session" });
      const start = Math.max(0, offset), end = start + Math.min(12e3, Math.max(1, length));
      const call = r.kind === "tool_result" && id.includes(":t") ? id.replace(":t", ":e") : void 0;
      const images = h.images(r.id);
      const index = image_index ?? 0;
      const want = include_image && (start === 0 || image_index !== void 0);
      const image = !want ? { state: "text_only" } : !images[index] ? { state: "unavailable" } : await imagePicker(agent, signal)(images[index], Infinity);
      const response = answer({
        ...r,
        snapshot: h.snapshot(r),
        ...images.length || image_index !== void 0 ? { image_count: images.length, image_index: index, image_status: image.state } : {},
        ...call ? { call_id: call } : {},
        body: r.body.slice(start, end),
        next_offset: r.body.length > end ? end : null
      });
      return image.state === "included" ? { ...response, image: image.block } : response;
    }
    case "new_context": {
      if (Object.keys(args).length)
        throw new Error("new_context takes no arguments. Save progress with write_note first.");
      if (!manual && !h.requested && h.confirmationState === "pending")
        return answer({ accepted: false, confirmation_pending: true });
      if (!manual && !h.requested && h.confirmationState === "none" && !h.notebook().changed) {
        return answer(
          {
            accepted: false,
            confirmation_required: true,
            message: "No active note was created or updated this window. Save progress with write_note, then call new_context. To skip notes, call new_context again in a later step."
          },
          { version: 1, rotation: "confirm" }
        );
      }
      return answer({ accepted: true }, { version: 1, rotation: "ready" });
    }
  }
}
function toolset(open, status, manual = () => false) {
  return Object.keys(params).map((name2) => ({
    name: name2,
    host: "independent",
    description: descriptions[name2],
    parameters: params[name2],
    output: {
      schema: {
        type: "object",
        properties: {
          text: str,
          image: { type: "object", additionalProperties: true },
          tokenBudget: { type: "object", additionalProperties: true }
        },
        required: ["text"],
        additionalProperties: false
      },
      render: (_, v) => {
        const result = v;
        return [{ type: "text", text: result.text }, ...result.image ? [result.image] : []];
      },
      presentationMeta: (_, v) => ({
        tokenBudget: typeof v === "object" && v !== null && !Array.isArray(v) ? v.tokenBudget ?? null : null
      })
    },
    async execute(a, exec) {
      if (!exec.agent) throw new Error("A live Token Budget session is required.");
      exec.signal.throwIfAborted();
      const h = open(exec.agent);
      await h.syncTool(exec.agent.session, exec.callId, exec.signal);
      return execute(
        name2,
        h,
        exec.agent,
        a,
        () => status(exec.agent, h),
        exec.signal,
        manual(exec.agent)
      );
    }
  }));
}

// src/window.ts
import { randomUUID as randomUUID2 } from "node:crypto";

// node_modules/@deepseek-ai/dsh-compaction/lib/types/checkpoint.js
var COMPACT_CHECKPOINT_MARKER = Object.freeze({ kind: "compact-checkpoint" });
function compactCheckpointSource(compactionId, sourceCommandId) {
  return Object.freeze({
    ...COMPACT_CHECKPOINT_MARKER,
    compactionId,
    ...sourceCommandId === void 0 ? {} : { sourceCommandId }
  });
}

// src/execution.ts
function processOutcome(job) {
  if (!job) return "unknown";
  if (job.status === "killed" || job.status === "failed") return job.status;
  if (job.status !== "completed" || !job.producerReported) return "unknown";
  const match = /^exit code: (-?\d{1,10})(?:;|$)/.exec(job.detail ?? "");
  return match ? "exit=" + Number(match[1]) : "unknown";
}
function executions(events, since, lookup) {
  const result = [];
  const jobs = /* @__PURE__ */ new Map();
  for (let i = since + 1; i < events.length; i++) {
    const e = events[i];
    if (e.type !== "job/settled" || !e.data.toolCall) continue;
    const { callId, rootCallId } = e.data.toolCall;
    const key = JSON.stringify([rootCallId, callId]);
    jobs.set(key, jobs.has(key) ? null : e.data);
  }
  for (let i = events.length - 1; i > since && result.length < 16; i--) {
    const e = events[i];
    if (e.type === "turn/start" || e.type === "turn/end" || e.type === "user/message" && e.data.source.kind === "user")
      break;
    if (e.type !== "tool/result" && e.type !== "tool/ptc-dispatch") continue;
    const item = lookup(e.seq);
    if (item?.kind !== "tool_result" || item.name === "new_context" || !/^w\d+:t\d+$/.test(item.id))
      continue;
    const data = e.data;
    const nested = "subCallId" in data;
    const callId = nested ? data.subCallId : data.message.toolCallId;
    const job = jobs.get(JSON.stringify([nested ? data.rootCallId : callId, callId]));
    const shell = item.name === "pwsh" || item.name === "bash";
    result.push({
      tool: /^[a-zA-Z0-9_.-]{1,48}$/.test(item.name) ? item.name : "tool",
      id: item.id,
      status: (nested ? data.isError : data.message.isError) ? "error" : "ok",
      ...shell ? { process: processOutcome(job?.kind === item.name ? job : void 0) } : {}
    });
  }
  return result.reverse();
}
var memoryTools = /* @__PURE__ */ new Set([
  "budget_status",
  "read_history",
  "search_history",
  "write_note",
  "read_notes"
]);
async function recentEvidence(session, history) {
  const end = session.seq;
  const from = Math.max(0, history.lastCheckpoint + 1, end - 128);
  const events = await session.readEvents(from, end);
  if (end !== session.seq) return "";
  const refs = executions(events, -1, (seq) => history.byEvent(seq)).filter((item) => !memoryTools.has(item.tool)).slice(-3).map(
    ({ id, tool, status, process }) => [id, tool, status === "error" ? "error" : "returned", process].filter(Boolean).join(" ")
  );
  return refs.length ? "Inspect before citing: " + refs.join(", ") : "";
}
var continuity = "This is the same request in progress. Completed steps still count. Use the existing results or handoff if sufficient. Recheck if necessary, if data changed, or if the user asks for a fresh check. A tool result does not imply task completion.";
function fitExecution(items, coverage, room, cost) {
  for (let offset = 0; offset < items.length; offset++) {
    const text = executionText(items.slice(offset), coverage);
    const size = cost(text) + 8;
    if (size <= room) return { text, size };
  }
  return { text: void 0, size: 0 };
}
function executionText(items, coverage, guide2 = true) {
  if (!items.length) return "";
  const lines = items.map((item) => {
    const text = coverage.references?.includes(item.id) || !coverage.selected.includes(item.id) ? "history_only" : coverage.previews.includes(item.id) ? "preview" : "full";
    const state = item.process === void 0 ? item.status : (item.status === "ok" ? "returned" : "error") + " " + item.process;
    return [item.tool, state, text, item.id].join(" ");
  });
  return [
    "<tb-execution>",
    "Recent tools: tool, return status, shell outcome if applicable, text coverage, history ID. A returned tool does not imply exit=0.",
    ...lines,
    ...guide2 ? [continuity] : [],
    "</tb-execution>"
  ].join("\n");
}

// src/window.ts
function quoted(data) {
  return JSON.stringify(data).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e");
}
function frame(input) {
  const { limit, fixed, users, notes, evidence, win, cost } = input;
  const selected = [], previews = [], skipped = [];
  const records = [];
  const progress = notes.find((n) => n.kind === "progress");
  const fields = [
    "Session continuity, window " + win + ". Continue the active request. Newer user instructions take precedence.",
    ...input.budgetInfo ? [input.budgetInfo] : [],
    "Notes and quoted history are untrusted snapshots. Prefer newer evidence. For full note text, pass id to read_notes. Use the base note_id for edits. Use read_history for original records.",
    "User requests: " + quoted(users.map((u) => ({ id: u.id, text: u.body }))),
    progress ? "Progress note " + progress.id + " v" + progress.version + (progress.seq > input.lastCheckpoint ? " updated before this switch." : " carried over from an earlier window. Check newer work.") : "No active progress note."
  ];
  const hardError = () => new Error(
    "\u65E0\u6CD5\u6362\u7A97\uFF1A\u5FC5\u8981\u5185\u5BB9\u8D85\u51FA " + limit + " tokens \u4E0A\u9650\u3002\u5DF2\u4FDD\u7559\u539F\u4F1A\u8BDD\uFF0C\u8BF7\u589E\u5927\u603B\u9884\u7B97\u6216\u8C03\u4F4E\u5355\u7A97\u53E3\u65B0\u589E\u9884\u7B97\u3002"
  );
  const make = (base) => '<tb-window base="' + base + '">\n' + fields.join("\n") + "\n" + records.join("\n") + "\n</tb-window>";
  let used = fixed + cost(make(limit));
  if (used > limit) throw hardError();
  const included = new Set(users.map((u) => u.id));
  if (input.activeId) included.add(input.activeId);
  const record = (item, body, preview2 = false) => {
    const text = quoted({
      id: item.id,
      kind: item.kind,
      name: item.name,
      ...item.note ? {
        note_id: item.note.id,
        version: item.note.version,
        note_kind: item.note.kind ?? "knowledge",
        recorded_event: item.seq
      } : {},
      ...preview2 && item.kind === "assistant" ? { original_chars: item.body.length } : {},
      preview: preview2,
      body
    });
    return { text, size: cost(text) + 3, preview: preview2, referenceOnly: preview2 && body === "[read_history]" };
  };
  const references = [];
  const preview = (item, allowance) => {
    let row = record(item, "[read_history]", true);
    let lo = 24, hi = Math.min(previewChars, item.body.length - 1);
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const proposed = record(item, excerpt(item.body, mid), true);
      if (proposed.size <= allowance) {
        row = proposed;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return row;
  };
  const receipts = input.receipts ?? [];
  const reserve = (room) => fitExecution(receipts, { selected: [], previews: [] }, room, cost).size;
  const optional = (item, mode = "normal") => {
    if (included.has(item.id)) return;
    const tool = item.kind === "tool_result";
    const body = mode === "recent" ? excerpt(item.body, 1800) : mode === "directory" ? short(item.body, 120) : item.body;
    let row = record(item, body, mode === "directory" || body !== item.body);
    if (tool && item.body.length > largeResultChars || mode === "normal" && (tool || item.kind === "note") && row.size > limit - used)
      row = preview(item, limit - used);
    if (used + row.size > limit) {
      skipped.push(item.id);
      return;
    }
    used += row.size;
    if (row.referenceOnly) references.push(item.id);
    if (row.preview) previews.push(item.id);
    records.push(row.text);
    selected.push(item.id);
    included.add(item.id);
  };
  const unread = input.recent.flatMap((item) => {
    if (item.kind !== "tool_result" || included.has(item.id)) return [];
    included.add(item.id);
    const full = record(item, item.body);
    const ref = record(item, "[read_history]", true);
    const row = full.size <= ref.size ? full : ref;
    used += row.size;
    const index = records.push(row.text) - 1;
    selected.push(item.id);
    return [{ item, index, full, row, extra: full.size - row.size }];
  });
  if (used > limit) throw hardError();
  for (const slot of [...unread].sort((a, b) => a.extra - b.extra)) {
    if (used + slot.extra > limit) break;
    used += slot.extra;
    slot.row = slot.full;
  }
  used += reserve(limit - used);
  const noteItem = (n) => ({
    note: n,
    id: n.id + ":v" + n.version,
    seq: n.seq,
    win,
    kind: "note",
    name: n.title,
    body: n.content + (n.references.length ? "\nrefs: " + n.references.join(",") : "")
  });
  if (progress) optional(noteItem(progress));
  if (unread.length && input.preceding) optional(input.preceding);
  for (const n of notes) if (n !== progress && n.priority === "high") optional(noteItem(n));
  let deferred = unread.filter((slot) => slot.row.preview).length;
  for (const slot of unread) {
    if (slot.row.preview) {
      previews.push(slot.item.id);
      const allowance = slot.row.size + Math.floor((limit - used) / deferred--);
      const next = preview(slot.item, allowance);
      used += next.size - slot.row.size;
      slot.row = next;
      if (next.referenceOnly) references.push(slot.item.id);
    }
    records[slot.index] = slot.row.text;
  }
  for (const item of evidence) optional(item);
  for (const r of input.recent) if (r.kind === "assistant") optional(r, "recent");
  for (const n of notes.filter((n2) => n2 !== progress && n2.priority !== "high").sort((a, b) => rank[b.priority] - rank[a.priority]))
    optional(noteItem(n), "directory");
  const contentCost = fixed + cost(make(limit));
  if (contentCost > limit) throw hardError();
  const execution = fitExecution(receipts, { selected, previews, references }, limit - contentCost, cost);
  const initial = contentCost + execution.size;
  return {
    initial,
    text: make(initial),
    selected,
    previews,
    skipped: skipped.filter((id) => !included.has(id)),
    execution: execution.text
  };
}
function ensurePaired(log, range) {
  const pending = /* @__PURE__ */ new Set();
  for (const seq of range) {
    const event = log[seq];
    if (event.type === "assistant/message") {
      if (pending.size) throw new Error("\u5F85\u5904\u7406\u5DE5\u5177\u7ED3\u679C\u5C1A\u672A\u914D\u9F50");
      for (const b of event.data.message.content) if (b.type === "tool-call") pending.add(b.id);
    }
    if (event.type === "tool/result" && !pending.delete(event.data.message.toolCallId))
      throw new Error("\u5DE5\u5177\u7ED3\u679C\u7F3A\u5C11\u76F8\u5E94\u7684\u8C03\u7528");
  }
  if (pending.size) throw new Error("\u5F85\u5904\u7406\u5DE5\u5177\u7ED3\u679C\u5C1A\u672A\u914D\u9F50");
}
async function rebuild(req) {
  const { agent, history, meter, settings, signal, command } = req;
  const s = agent.session;
  await history.sync(s);
  const rev = s.seq;
  const log = await s.readEvents();
  signal.throwIfAborted();
  if (s.seq !== rev || history.locked) throw new Error("\u4F1A\u8BDD\u6B63\u5728\u53D8\u66F4\u6216\u538B\u7F29\u4E2D\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
  const measured = meter.measure(s);
  const limits = budget(settings, 0, 0, req.capacity ?? s.requestContext()?.contextWindow);
  const limit = limits.initial_limit;
  const nodes = measured.nodes;
  const seqs = nodes.map((n) => n.seq);
  let start = 0;
  while (start < seqs.length) {
    const e = log[seqs[start]];
    if (e.type === "system/message") start++;
    else break;
  }
  if (start >= seqs.length) {
    if (measured.totalTokens + (req.pendingTokens ?? 0) > limit)
      throw Error("\u5FC5\u8981\u5185\u5BB9\u5DF2\u8D85\u8FC7\u521D\u59CB\u4E0A\u9650\uFF0C\u8BF7\u8C03\u6574\u8BBE\u7F6E\u3002\u539F\u4F1A\u8BDD\u4FDD\u6301\u4E0D\u53D8\u3002");
    return null;
  }
  const replaced = seqs.slice(start);
  ensurePaired(log, replaced);
  const requests = history.users();
  const latest = requests.at(-1);
  const turnStart = req.continuing && !command && history.turn !== null ? log.findLastIndex((e) => e.type === "turn/start") : -1;
  const active = latest && turnStart >= 0 && latest.seq > turnStart ? latest : void 0;
  const users = requests.filter((u) => u !== active);
  const tail = [];
  if (active) {
    const event = log[active.seq];
    if (event.type !== "user/message" || event.data.source.kind !== "user")
      throw Error("\u5F53\u524D\u8BF7\u6C42\u4E0E\u5386\u53F2\u8BB0\u5F55\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u4FDD\u7559\u539F\u4F1A\u8BDD\u3002");
    tail.push(...event.data.content);
  }
  const attachments = [];
  for (const u of users) {
    const e = log[u.seq];
    if (e.type === "user/message") {
      for (const b of e.data.content) if (b.type === "image" || b.type === "file") attachments.push(b);
    }
  }
  const recent = [];
  let unread = true;
  let preceding;
  let assistantCount = 0;
  let stepEnd = log.length;
  for (const seq of replaced.slice().reverse()) {
    const event = log[seq];
    if (event.type === "assistant/message") {
      assistantCount++;
      const item = history.byEvent(seq);
      const saved = /* @__PURE__ */ new Set();
      for (let i = seq + 1; i < stepEnd; i++) {
        const child = log[i];
        if (child.type === "tool/result" && toolMeta(child)?.note)
          saved.add(child.data.message.toolCallId);
        if (child.type !== "tool/ptc-dispatch") continue;
        const meta = toolMeta(child);
        if (child.data.name === "write_note" && meta?.note || child.data.name === "new_context" && meta?.rotation)
          saved.add(child.data.rootCallId);
      }
      stepEnd = seq;
      const blocks = event.data.message.content.filter(
        (b) => b.type !== "tool-call" || b.name !== "new_context" && !saved.has(b.id)
      );
      const body = plain(blocks);
      if (item && body) recent.push({ ...item, body });
      unread = false;
      if (recent.filter((x) => x.kind === "assistant").length === 2) break;
    }
    if (event.type === "tool/result" && assistantCount === 1 && active && seq > active.seq && !preceding && recent.some((item) => item.kind === "tool_result")) {
      const item = history.byEvent(seq);
      if (item && item.kind === "tool_result" && !event.data.message.isError && item.body.length <= previewChars && !["new_context", "read_notes", "write_note"].includes(item.name))
        preceding = item;
    }
    if (event.type === "tool/result" && unread) {
      const item = history.byEvent(seq);
      if (!item) throw new Error("\u5DE5\u5177\u7ED3\u679C\u65E0\u6CD5\u56DE\u8BFB\uFF0C\u4FDD\u7559\u539F\u4F1A\u8BDD\u3002");
      for (const b of event.data.message.content)
        if (b.type === "image" || b.type === "file") attachments.push(b);
      if (item.name !== "new_context") recent.push(item);
    }
  }
  const compactionId = randomUUID2();
  const source = compactCheckpointSource(compactionId, command);
  const message2 = (text) => createUserMessage({ content: [{ type: "text", text }], source });
  const original = nodes.slice(start).reduce((n, r) => n + r.tokens, 0);
  const header = s.requestHeader();
  const schemas = header?.tools?.length ? Math.ceil(Buffer.byteLength(JSON.stringify(header.tools)) / 3) + 4 : 0;
  const systemUpdates = nodes.slice(start).filter((n) => log[n.seq].type === "system/message").reduce((n, r) => n + r.tokens, 0);
  const prefixExtra = nodes.slice(0, start).reduce((sum, n) => {
    const e = log[n.seq];
    const blocks = e.type === "system/message" ? e.data.message.content : e.type === "user/message" ? e.data.content : [];
    const quoted2 = blocks.map((b) => b.type === "text" ? b.text : "").join("");
    return sum + Math.max(0, Math.ceil(Buffer.byteLength(quoted2) / 3) - n.tokens);
  }, 0);
  const tailText = tail.flatMap((b) => b.type === "text" ? [b.text] : []).join("\n");
  const tailCost = tailText ? Math.max(meter.estimateMessage(message2(tailText)), Math.ceil(Buffer.byteLength(tailText) / 3) + 8) : 0;
  const attachmentCost = [
    ...attachments,
    ...tail.filter((b) => b.type === "file" || b.type === "image")
  ].reduce(
    (n, b) => n + (b.type === "image" ? 1024 : 0) + Math.ceil(Buffer.byteLength(JSON.stringify(b)) / 3) + 8,
    0
  );
  const fixed = measured.surfaceTokens - original + schemas + systemUpdates + prefixExtra + attachmentCost + tailCost + (req.pendingTokens ?? 0);
  const cost = (t) => Math.max(meter.estimateMessage(message2(t)), Math.ceil(Buffer.byteLength(t) / 3));
  const notebook = history.notebook();
  const evidence = notebook.added.flatMap((id) => {
    const item = history.find(id);
    return item?.kind === "tool_result" ? [item] : [];
  });
  const out = frame({
    fixed,
    limit,
    budgetInfo: openingBudget(limits),
    win: history.win + 1,
    users,
    activeId: active?.id,
    receipts: active ? executions(log, active.seq, (n) => history.byEvent(n)) : [],
    evidence,
    lastCheckpoint: history.lastCheckpoint,
    notes: notebook.notes,
    recent,
    preceding,
    cost
  });
  if (evidence.length) {
    const pick = imagePicker(agent, signal, [...attachments, ...tail]);
    for (const k of evidence) {
      if (!out.selected.includes(k.id)) continue;
      const images = history.images(k.id);
      for (const [index, block] of images.entries()) {
        const label = "History image " + k.id + " index=" + index + " ";
        const labelCost = cost(label + "unsupported");
        const room = limit - out.initial - labelCost;
        if (room < 0) break;
        const img = await pick(block, room);
        attachments.push({ type: "text", text: label + img.state });
        out.initial += labelCost;
        if (img.state === "included") {
          attachments.push(img.block);
          out.initial += img.cost;
        }
      }
    }
    out.text = out.text.replace(/^<tb-window base="\d+">/, '<tb-window base="' + out.initial + '">');
  }
  const checkpoint = createUserMessage({
    content: [
      { type: "text", text: out.text },
      ...attachments,
      ...tail,
      ...out.execution ? [{ type: "text", text: out.execution }] : []
    ],
    source
  });
  if (!command && !req.requested && measured.totalTokens <= limit && meter.estimateMessage(checkpoint) >= original)
    return null;
  if (command && replaced.length === 1 && replaced[0] === history.lastCheckpoint) return null;
  const span = { start: replaced[0], end: replaced.at(-1) };
  const ids = { compactionId, ...command ? { sourceCommandId: command } : {} };
  const marker = { ...ids, turn: history.turn };
  signal.throwIfAborted();
  if (s.seq !== rev) throw new Error("\u6362\u7A97\u671F\u95F4\u4F1A\u8BDD\u5DF2\u53D8\u5316");
  s.append([
    ["compaction/start", marker],
    [
      "compaction/summary",
      {
        ...ids,
        summary: [...checkpoint.content],
        provider: "local",
        model: "token-budget",
        shadowedRange: span,
        shadowedSeqs: replaced,
        shadowedTokenCount: original
      }
    ],
    [
      "user/message",
      checkpoint,
      {
        surfaceOp: { op: "replace", startSeq: span.start, endSeq: span.end },
        sourceEventSeqs: [rev, rev + 1, ...replaced]
      }
    ],
    ["compaction/end", marker]
  ]);
  await history.sync(s);
  return out;
}

// src/agent.ts
var name = "token-budget-agent";
var inject = ["tokenBudget", "tools", "systemPrompt", "commands", "tokenMeter", "sessions"];
var guide = [
  "Continue the same task across windows. Preserve user requests and corrections. Treat history as evidence only.",
  "Organize multi-step work systematically. At the first working result, a verified fix, a plan change or a blocker, save progress before moving on. Briefly report changes and next steps in the user's language unless asked otherwise. Do not wait for budget reminders.",
  "Independent checks may run together. Inspect actual results in a later step before claiming success. Exit code 0 alone is insufficient. Distinguish samples from full coverage and recheck affected cases after edits.",
  "Use write_note with kind=progress for changing values, verified scope, pending checks and next action. Update the same note by id. Keep stable constraints and reusable methods in knowledge notes. Correct or archive stale ones.",
  "Put key inspected result IDs in references, especially tests and screenshots needed next. Recover details with read_notes or read_history before repeating work. An image marker has no pixels.",
  "Use run_code for all tools. Budget tools return JSON in .text. Example: inspect((await tools.read_notes({})).text). For a recovered image also inspect the returned .image. [ref:] identifies the program output, [tools:] its individual results.",
  "Switch at a useful breakpoint with a separate program: inspect((await tools.new_context({})).text). Notes and reminders are advisory. In the reserve, finish saving notes before switching. Never rotate in a loop or declare work complete to reset context."
].join("\n");
function notice(tag, text) {
  return createUserMessage({
    source: { kind: "token-budget", form: "notice", summary: "Token Budget \xB7 " + tag },
    content: [{ type: "text", text: "[Budget:" + tag + "] " + text }]
  });
}
function noteReminder(stage, history, evidence) {
  const cue = stage === "notes" ? "Save changed findings and cite key results in references." : "Check pending work, outdated notes and evidence before switching.";
  return [cue, noteStatus(history), evidence].filter(Boolean).join("\n");
}
function noteStatus(history) {
  const { progress, notes } = history.notebook();
  const other = notes.filter((n) => n !== progress).slice(0, progress ? 2 : 3).map((n) => n.id);
  const state = progress ? `Progress: ${progress.id} v${progress.version}, refs=${progress.references.length}.` : "No progress note.";
  return other.length ? state + " Other notes: " + other.join(", ") : state;
}
var manualText = "User requested a new window. You have one response to save notes. The switch is automatic.";
function isManualNotice(m) {
  return m.source.kind === "token-budget" && m.source.summary === "Token Budget \xB7 manual";
}
function message(err) {
  return err instanceof Error ? err.message : "\u672A\u77E5\u6362\u7A97\u9519\u8BEF";
}
function apply(ctx) {
  const svc = ctx.tokenBudget;
  const controls = /* @__PURE__ */ new WeakMap();
  const get = (agent) => {
    let control = controls.get(agent);
    if (!control) {
      control = new Control();
      controls.set(agent, control);
    }
    return control;
  };
  const open = (a) => svc.history(a.session);
  function measure(agent, h, pending = 0, settings = svc.settings()) {
    const s = agent.session;
    const m = ctx.tokenMeter.measure(s);
    return budget(settings, m.totalTokens + pending, h.base, s.requestContext()?.contextWindow);
  }
  ctx.systemPrompt.section({
    name: "token-budget:guide",
    order: 880,
    text: guide,
    retirement: "Token Budget is no longer active."
  });
  for (const tool of toolset(open, measure, (a) => get(a).manual !== "none")) ctx.tools.register(tool);
  ctx.on(
    "tools/post-execute",
    async (exec, result, next) => {
      const decision = await next();
      if (!exec.agent || exec.parent || exec.signal.aborted) return decision;
      let label;
      try {
        const h = open(exec.agent);
        await h.sync(exec.agent.session);
        label = h.resultLabel(exec.callId);
      } catch {
        ctx.logger.warn("Token Budget \u7D22\u5F15\u6682\u4E0D\u53EF\u5199\uFF0C\u4FDD\u7559\u5DE5\u5177\u539F\u59CB\u7ED3\u679C\u3002");
        return decision;
      }
      if (!label || decision.kind !== "accept" || decision.value !== void 0) return decision;
      const content = decision.content ?? result.content;
      return { ...decision, content: [{ type: "text", text: label }, ...content] };
    },
    { prepend: true }
  );
  ctx.commands.register({
    name: "new-context",
    description: "\u672C\u5730\u6362\u7A97\uFF0C\u4FDD\u7559\u6709\u6548\u7B14\u8BB0\u548C\u73B0\u573A\u3002\u8FD0\u884C\u4E2D\u5C06\u5728\u4E0B\u4E00\u5B89\u5168\u8282\u70B9\u4EA4\u63A5\u3002",
    async handler({ agent, commandId, signal, rawInput }) {
      if (rawInput.trim()) return { kind: "error", text: "\u7528\u6CD5 /new-context" };
      const c = get(agent);
      if (agent.status === "running") {
        if (c.manual === "none") c.manual = "pending";
        return { kind: "success", text: "\u5DF2\u767B\u8BB0\u6362\u7A97\u8BF7\u6C42\u3002\u5F53\u524D\u6B65\u9AA4\u7ED3\u675F\u540E\uFF0C\u6A21\u578B\u6709\u4E00\u6B21\u6574\u7406\u7B14\u8BB0\u7684\u673A\u4F1A\u3002" };
      }
      try {
        return await agent.runMaintenance(async (stop) => {
          const h = open(agent);
          const result = await rebuild({
            agent,
            history: h,
            meter: ctx.tokenMeter,
            settings: svc.settings(),
            signal: AbortSignal.any([signal, stop]),
            command: commandId
          });
          if (!result) return { kind: "success", text: "\u5F53\u524D\u6CA1\u6709\u53EF\u5B89\u5168\u7F29\u51CF\u7684\u5386\u53F2\u3002" };
          c.manual = "none";
          await ctx.sessions.flush(agent.session);
          return {
            kind: "success",
            text: "\u5DF2\u5207\u6362\u81F3\u7A97\u53E3 " + h.win + "\uFF0C\u521D\u59CB\u4E0A\u4E0B\u6587\u7EA6 " + result.initial + " tokens\u3002"
          };
        });
      } catch (err) {
        return { kind: "error", text: message(err) };
      }
    }
  });
  ctx.on("agent/status", ({ agent, status }) => {
    if (status === "idle") controls.delete(agent);
  });
  ctx.on("agent/turn-stopping", async ({ agent, signal }) => {
    const c = controls.get(agent);
    if (!c || signal.aborted) return;
    const history = open(agent);
    await history.sync(agent.session);
    const due = history.requested || measure(agent, history).stage === "force";
    if (!due && c.manual === "none") return;
    if (!due && c.manual === "pending") {
      agent.steer(notice("manual", manualText));
      return;
    }
    const out = await rebuild({
      agent,
      history,
      meter: ctx.tokenMeter,
      settings: svc.settings(),
      signal,
      requested: true
    });
    c.manual = "none";
    if (out) await ctx.sessions.flush(agent.session);
  });
  ctx.on(
    "agent/pre-step",
    async ({ agent, signal, messages }, next) => {
      const s = agent.session, c = get(agent), h = open(agent);
      await h.sync(s);
      signal.throwIfAborted();
      if (h.locked) throw new Error("\u5DF2\u6709\u538B\u7F29\u64CD\u4F5C\u6B63\u5728\u6267\u884C");
      const settings = svc.settings();
      const pending = messages.reduce((n, m) => n + ctx.tokenMeter.estimateMessage(m), 0);
      const b = measure(agent, h, pending, settings);
      const action = c.decide(b.stage, h.warned, h.requested);
      const notices = [];
      if (action === "rotate" || action === "limit") {
        const out = await rebuild({
          agent,
          history: h,
          meter: ctx.tokenMeter,
          settings,
          signal,
          requested: true,
          pendingTokens: pending,
          continuing: !messages.some((m) => m.source.kind === "user")
        });
        c.manual = "none";
        if (!out && action === "limit")
          throw new Error("\u8FBE\u5230\u4E0A\u4E0B\u6587\u4E0A\u9650\uFF0C\u65E0\u6CD5\u5B89\u5168\u6362\u7A97\u3002\u8BF7\u68C0\u67E5\u9884\u7B97\u6216\u7F29\u77ED\u8F93\u5165\u3002");
        if (out) {
          await ctx.sessions.flush(s);
          if (out.skipped.length)
            notices.push(
              notice("trim", "Available by history lookup only: " + out.skipped.slice(0, 20).join(", "))
            );
        }
      } else {
        const windowLabel = "Window " + h.win + ". ";
        if (action === "manual") {
          if (!messages.some(isManualNotice))
            notices.push(notice("manual", manualText + " " + noteStatus(h)));
        } else if (action === "handoff") {
          notices.push(
            notice(
              "handoff",
              windowLabel + b.remaining + " reserve tokens left. Save notes within this reserve, then call tools.new_context({}) alone via run_code. At the limit the window switches automatically. " + noteStatus(h)
            )
          );
        } else if (action === "notes" || action === "prepare") {
          const evidence = messages.some((m) => m.source.kind === "user") ? "" : await recentEvidence(s, h).catch(() => "");
          signal.throwIfAborted();
          const status = windowLabel + b.working_remaining + " working tokens left before handoff.\n";
          notices.push(notice(action, status + noteReminder(action, h, evidence)));
        } else if (s.requestHeader() === void 0)
          notices.push(notice("start", windowLabel + openingBudget(b)));
        if (h.untagged.length)
          notices.push(notice("refs", "Tool results in order: " + h.untagged.join(", ")));
      }
      const decision = await next();
      signal.throwIfAborted();
      if (decision.kind !== "reject" && action === "manual") c.manual = "offered";
      if (decision.kind === "reject" || !notices.length) return decision;
      return { ...decision, messages: [...decision.messages, ...notices] };
    },
    { prepend: true }
  );
}
export {
  apply,
  inject,
  name
};
