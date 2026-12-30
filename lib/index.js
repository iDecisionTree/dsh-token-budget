import { createRequire as __dshRequire } from 'node:module';const require=__dshRequire(import.meta.url);

// node_modules/@deepseek-ai/cosmokit/lib/index.js
function isNullable(value) {
  return value === null || value === void 0;
}
function isPlainObject(data) {
  return data && typeof data === "object" && !Array.isArray(data);
}
function filterKeys(object, filter) {
  return Object.fromEntries(Object.entries(object).filter(([key, value]) => filter(key, value)));
}
function mapValues(object, transform) {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [key, transform(value, key)]));
}
function pick(source, keys, forced) {
  if (!keys) return { ...source };
  const result = {};
  for (const key of keys) if (forced || source[key] !== void 0) result[key] = source[key];
  return result;
}
var write = /* @__PURE__ */ Symbol.for("cosmokit.volatile.write");
function snapshot(value, ancestors = /* @__PURE__ */ new Set()) {
  if (typeof value === "function") throw new TypeError("volatile config cannot contain functions");
  if (value === null || typeof value !== "object") return value;
  if (ancestors.has(value)) throw new TypeError("volatile config cannot contain cycles");
  ancestors.add(value);
  try {
    if (Array.isArray(value)) return Object.freeze(value.map((item) => snapshot(item, ancestors)));
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) throw new TypeError("volatile config objects must be plain objects or arrays");
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, snapshot(item, ancestors)])));
  } finally {
    ancestors.delete(value);
  }
}
function createVolatile(value) {
  let current = snapshot(value);
  return Object.freeze({
    get: () => current,
    [write]: (value2) => {
      current = value2;
    }
  });
}
function isVolatile(value) {
  return typeof value === "object" && value !== null && write in value;
}
function is(type, value) {
  if (arguments.length === 1) return (value2) => is(type, value2);
  return type in globalThis && value instanceof globalThis[type] || Object.prototype.toString.call(value).slice(8, -1) === type;
}
function isArrayBufferLike(value) {
  return is("ArrayBuffer", value) || is("SharedArrayBuffer", value);
}
function isArrayBufferSource(value) {
  return isArrayBufferLike(value) || ArrayBuffer.isView(value);
}
var Binary;
(function(Binary2) {
  Binary2.is = isArrayBufferLike;
  Binary2.isSource = isArrayBufferSource;
  function fromSource(source) {
    if (ArrayBuffer.isView(source)) return source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
    else return source;
  }
  Binary2.fromSource = fromSource;
  function toBase64(source) {
    source = fromSource(source);
    if (typeof Buffer !== "undefined") return Buffer.from(source).toString("base64");
    let binary = "";
    const bytes = new Uint8Array(source);
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }
  Binary2.toBase64 = toBase64;
  function fromBase64(source) {
    if (typeof Buffer !== "undefined") return fromSource(Buffer.from(source, "base64"));
    return Uint8Array.from(atob(source), (c) => c.charCodeAt(0));
  }
  Binary2.fromBase64 = fromBase64;
  function toHex(source) {
    source = fromSource(source);
    if (typeof Buffer !== "undefined") return Buffer.from(source).toString("hex");
    return Array.from(new Uint8Array(source), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  Binary2.toHex = toHex;
  function fromHex(source) {
    if (typeof Buffer !== "undefined") return fromSource(Buffer.from(source, "hex"));
    const hex = source.length % 2 === 0 ? source : source.slice(0, source.length - 1);
    const buffer = [];
    for (let i = 0; i < hex.length; i += 2) buffer.push(parseInt(`${hex[i]}${hex[i + 1]}`, 16));
    return Uint8Array.from(buffer).buffer;
  }
  Binary2.fromHex = fromHex;
})(Binary || (Binary = {}));
var base64ToArrayBuffer = Binary.fromBase64;
var arrayBufferToBase64 = Binary.toBase64;
var hexToArrayBuffer = Binary.fromHex;
var arrayBufferToHex = Binary.toHex;
function clone(source, refs = /* @__PURE__ */ new Map()) {
  if (!source || typeof source !== "object") return source;
  if (is("Date", source)) return new Date(source.valueOf());
  if (is("RegExp", source)) return new RegExp(source.source, source.flags);
  if (isArrayBufferLike(source)) return source.slice(0);
  if (ArrayBuffer.isView(source)) return source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
  const cached = refs.get(source);
  if (cached) return cached;
  if (Array.isArray(source)) {
    const result2 = [];
    refs.set(source, result2);
    source.forEach((value, index) => {
      result2[index] = Reflect.apply(clone, null, [value, refs]);
    });
    return result2;
  }
  const result = Object.create(Object.getPrototypeOf(source));
  refs.set(source, result);
  for (const key of Reflect.ownKeys(source)) {
    const descriptor = { ...Reflect.getOwnPropertyDescriptor(source, key) };
    if ("value" in descriptor) descriptor.value = Reflect.apply(clone, null, [descriptor.value, refs]);
    Reflect.defineProperty(result, key, descriptor);
  }
  return result;
}
function deepEqual(a, b, strict) {
  const ancestors = /* @__PURE__ */ new Set();
  function compare(a2, b2) {
    if (a2 === b2) return true;
    if (isVolatile(a2) || isVolatile(b2)) return isVolatile(a2) && isVolatile(b2);
    if (!strict && isNullable(a2) && isNullable(b2)) return true;
    if (typeof a2 !== typeof b2 || typeof a2 !== "object" || !a2 || !b2) return false;
    if (ancestors.has(a2)) return false;
    function check(test, then) {
      return test(a2) ? test(b2) ? then(a2, b2) : false : test(b2) ? false : void 0;
    }
    ancestors.add(a2);
    try {
      return check(Array.isArray, (a3, b3) => {
        if (a3.length !== b3.length) return false;
        for (let index = 0; index < a3.length; index++) if (!compare(a3[index], b3[index])) return false;
        return true;
      }) ?? check(is("Date"), (a3, b3) => a3.valueOf() === b3.valueOf()) ?? check(is("URL"), (a3, b3) => a3.href === b3.href) ?? check(is("RegExp"), (a3, b3) => a3.source === b3.source && a3.flags === b3.flags) ?? check(isArrayBufferLike, (a3, b3) => {
        if (a3.byteLength !== b3.byteLength) return false;
        const viewA = new Uint8Array(a3);
        const viewB = new Uint8Array(b3);
        for (let i = 0; i < viewA.length; i++) if (viewA[i] !== viewB[i]) return false;
        return true;
      }) ?? ((!strict || [a2, b2].every((value) => Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) && Object.keys({
        ...a2,
        ...b2
      }).every((key) => compare(a2[key], b2[key])));
    } finally {
      ancestors.delete(a2);
    }
  }
  return compare(a, b);
}
var Time;
(function(Time2) {
  Time2.millisecond = 1;
  Time2.second = 1e3;
  Time2.minute = Time2.second * 60;
  Time2.hour = Time2.minute * 60;
  Time2.day = Time2.hour * 24;
  Time2.week = Time2.day * 7;
  let timezoneOffset = (/* @__PURE__ */ new Date()).getTimezoneOffset();
  function setTimezoneOffset(offset) {
    timezoneOffset = offset;
  }
  Time2.setTimezoneOffset = setTimezoneOffset;
  function getTimezoneOffset() {
    return timezoneOffset;
  }
  Time2.getTimezoneOffset = getTimezoneOffset;
  function getDateNumber(date2 = /* @__PURE__ */ new Date(), offset) {
    if (typeof date2 === "number") date2 = new Date(date2);
    if (offset === void 0) offset = timezoneOffset;
    return Math.floor((date2.valueOf() / Time2.minute - offset) / 1440);
  }
  Time2.getDateNumber = getDateNumber;
  function fromDateNumber(value, offset) {
    const date2 = new Date(value * Time2.day);
    if (offset === void 0) offset = timezoneOffset;
    return new Date(+date2 + offset * Time2.minute);
  }
  Time2.fromDateNumber = fromDateNumber;
  const numeric = /\d+(?:\.\d+)?/.source;
  const timeRegExp = new RegExp(`^${[
    "w(?:eek(?:s)?)?",
    "d(?:ay(?:s)?)?",
    "h(?:our(?:s)?)?",
    "m(?:in(?:ute)?(?:s)?)?",
    "s(?:ec(?:ond)?(?:s)?)?"
  ].map((unit) => `(${numeric}${unit})?`).join("")}$`);
  function parseTime(source) {
    const capture = timeRegExp.exec(source);
    if (!capture) return 0;
    return (parseFloat(capture[1]) * Time2.week || 0) + (parseFloat(capture[2]) * Time2.day || 0) + (parseFloat(capture[3]) * Time2.hour || 0) + (parseFloat(capture[4]) * Time2.minute || 0) + (parseFloat(capture[5]) * Time2.second || 0);
  }
  Time2.parseTime = parseTime;
  function parseDate(date2) {
    const parsed = parseTime(date2);
    if (parsed) date2 = Date.now() + parsed;
    else if (/^\d{1,2}(:\d{1,2}){1,2}$/.test(date2)) date2 = `${(/* @__PURE__ */ new Date()).toLocaleDateString()}-${date2}`;
    else if (/^\d{1,2}-\d{1,2}-\d{1,2}(:\d{1,2}){1,2}$/.test(date2)) date2 = `${(/* @__PURE__ */ new Date()).getFullYear()}-${date2}`;
    return date2 ? new Date(date2) : /* @__PURE__ */ new Date();
  }
  Time2.parseDate = parseDate;
  function format(ms) {
    const abs = Math.abs(ms);
    if (abs >= Time2.day - Time2.hour / 2) return Math.round(ms / Time2.day) + "d";
    else if (abs >= Time2.hour - Time2.minute / 2) return Math.round(ms / Time2.hour) + "h";
    else if (abs >= Time2.minute - Time2.second / 2) return Math.round(ms / Time2.minute) + "m";
    else if (abs >= Time2.second) return Math.round(ms / Time2.second) + "s";
    return ms + "ms";
  }
  Time2.format = format;
  function toDigits(source, length = 2) {
    return source.toString().padStart(length, "0");
  }
  Time2.toDigits = toDigits;
  function template(template2, time = /* @__PURE__ */ new Date()) {
    return template2.replace("yyyy", time.getFullYear().toString()).replace("yy", time.getFullYear().toString().slice(2)).replace("MM", toDigits(time.getMonth() + 1)).replace("dd", toDigits(time.getDate())).replace("hh", toDigits(time.getHours())).replace("mm", toDigits(time.getMinutes())).replace("ss", toDigits(time.getSeconds())).replace("SSS", toDigits(time.getMilliseconds(), 3));
  }
  Time2.template = template;
})(Time || (Time = {}));

// node_modules/@deepseek-ai/schemastery/lib/index.mjs
var kSchema = /* @__PURE__ */ Symbol.for("schemastery");
var kValidationError = /* @__PURE__ */ Symbol.for("ValidationError");
globalThis.__schemastery_index__ ??= 0;
globalThis.__schemastery_refs__ = void 0;
var ValidationError = class extends TypeError {
  options;
  name = "ValidationError";
  constructor(message, options) {
    let prefix = "$";
    for (const segment of options.path || []) if (typeof segment === "string") prefix += "." + segment;
    else if (typeof segment === "number") prefix += "[" + segment + "]";
    else if (typeof segment === "symbol") prefix += `[Symbol(${segment.toString()})]`;
    if (prefix.startsWith(".")) prefix = prefix.slice(1);
    super((prefix === "$" ? "" : `${prefix} `) + message);
    this.options = options;
  }
  static is(error) {
    return !!error?.[kValidationError];
  }
};
Object.defineProperty(ValidationError.prototype, kValidationError, { value: true });
var Schema = function(options) {
  const schema = function(data, options2 = {}) {
    return Schema.resolve(data, schema, options2)[0];
  };
  if (options.refs) {
    const refs = mapValues(options.refs, (options2) => new Schema(options2));
    const getRef = (uid) => refs[uid];
    for (const key in refs) {
      const options2 = refs[key];
      options2.sKey = getRef(options2.sKey);
      options2.inner = getRef(options2.inner);
      options2.list = options2.list && options2.list.map(getRef);
      options2.dict = options2.dict && mapValues(options2.dict, getRef);
    }
    return refs[options.uid];
  }
  Object.assign(schema, options);
  if (typeof schema.callback === "string") try {
    schema.callback = new Function("return " + schema.callback)();
  } catch {
  }
  Object.defineProperty(schema, "uid", { value: globalThis.__schemastery_index__++ });
  Object.setPrototypeOf(schema, Schema.prototype);
  schema.meta ||= {};
  schema.toString = schema.toString.bind(schema);
  return schema;
};
Schema.prototype = Object.create(Function.prototype);
Schema.prototype[kSchema] = true;
Object.defineProperty(Schema.prototype, "~standard", { get() {
  return {
    version: 1,
    vendor: "schemastery",
    validate: (value) => {
      try {
        return { value: Schema.resolve(value, this, {})[0] };
      } catch (error) {
        if (ValidationError.is(error)) return { issues: [{
          message: error.message,
          path: error.options.path
        }] };
        throw error;
      }
    }
  };
} });
Schema.ValidationError = ValidationError;
Schema.prototype.toJSON = function toJSON() {
  if (globalThis.__schemastery_refs__) {
    globalThis.__schemastery_refs__[this.uid] ??= JSON.parse(JSON.stringify({ ...this }));
    return this.uid;
  }
  globalThis.__schemastery_refs__ = { [this.uid]: { ...this } };
  globalThis.__schemastery_refs__[this.uid] = JSON.parse(JSON.stringify({ ...this }));
  const result = {
    uid: this.uid,
    refs: globalThis.__schemastery_refs__
  };
  globalThis.__schemastery_refs__ = void 0;
  return result;
};
Schema.prototype.set = function set(key, value) {
  this.dict[key] = value;
  return this;
};
Schema.prototype.push = function push(value) {
  this.list.push(value);
  return this;
};
function mergeDesc(original, messages) {
  const result = typeof original === "string" ? { "": original } : { ...original };
  for (const locale in messages) {
    const value = messages[locale];
    if (value?.$description || value?.$desc) result[locale] = value.$description || value.$desc;
    else if (typeof value === "string") result[locale] = value;
  }
  return result;
}
function getInner(value) {
  return value?.$value ?? value?.$inner;
}
function extractKeys(data) {
  return filterKeys(data ?? {}, (key) => !key.startsWith("$"));
}
Schema.prototype.i18n = function i18n(messages) {
  const schema = Schema(this);
  const desc = mergeDesc(schema.meta.description, messages);
  if (Object.keys(desc).length) schema.meta.description = desc;
  if (schema.dict) schema.dict = mapValues(schema.dict, (inner, key) => {
    return inner.i18n(mapValues(messages, (data) => getInner(data)?.[key] ?? data?.[key]));
  });
  if (schema.list) schema.list = schema.list.map((inner, index) => {
    return inner.i18n(mapValues(messages, (data = {}) => {
      if (Array.isArray(getInner(data))) return getInner(data)[index];
      if (Array.isArray(data)) return data[index];
      return extractKeys(data);
    }));
  });
  if (schema.inner) schema.inner = schema.inner.i18n(mapValues(messages, (data) => {
    if (getInner(data)) return getInner(data);
    return extractKeys(data);
  }));
  if (schema.sKey) schema.sKey = schema.sKey.i18n(mapValues(messages, (data) => data?.$key));
  return schema;
};
Schema.prototype.extra = function extra(key, value) {
  const schema = Schema(this);
  schema.meta = {
    ...schema.meta,
    [key]: value
  };
  return schema;
};
for (const key of [
  "required",
  "disabled",
  "collapse",
  "hidden",
  "loose"
]) Object.assign(Schema.prototype, { [key](value = true) {
  const schema = Schema(this);
  schema.meta = {
    ...schema.meta,
    [key]: value
  };
  return schema;
} });
Schema.prototype.deprecated = function deprecated() {
  const schema = Schema(this);
  schema.meta.badges ||= [];
  schema.meta.badges.push({
    text: "deprecated",
    type: "danger"
  });
  return schema;
};
Schema.prototype.experimental = function experimental() {
  const schema = Schema(this);
  schema.meta.badges ||= [];
  schema.meta.badges.push({
    text: "experimental",
    type: "warning"
  });
  return schema;
};
Schema.prototype.pattern = function pattern(regexp) {
  const schema = Schema(this);
  const pattern2 = pick(regexp, ["source", "flags"]);
  schema.meta = {
    ...schema.meta,
    pattern: pattern2
  };
  return schema;
};
Schema.prototype.simplify = function simplify(value) {
  if (isVolatile(value)) value = value.get();
  if (deepEqual(value, this.meta.default, this.type === "dict")) return null;
  if (isNullable(value)) return value;
  if (this.type === "object" || this.type === "dict") {
    const result = {};
    for (const key in value) {
      const item = (this.type === "object" ? this.dict[key] : this.inner)?.simplify(value[key]);
      if (this.type === "dict" || !isNullable(item)) result[key] = item;
    }
    if (deepEqual(result, this.meta.default, this.type === "dict")) return null;
    return result;
  } else if (this.type === "array" || this.type === "tuple") {
    const result = [];
    value.forEach((value2, index) => {
      const schema = this.type === "array" ? this.inner : this.list[index];
      const item = schema ? schema.simplify(value2) : value2;
      result.push(item);
    });
    return result;
  } else if (this.type === "intersect") {
    const result = {};
    for (const item of this.list) Object.assign(result, item.simplify(value));
    return result;
  } else if (this.type === "union") for (const schema of this.list) try {
    Schema.resolve(value, schema, {});
    return schema.simplify(value);
  } catch {
  }
  return value;
};
Schema.prototype.toString = function toString(inline) {
  return formatters[this.type]?.(this, inline) ?? `Schema<${this.type}>`;
};
Schema.prototype.role = function role(role, extra2) {
  const schema = Schema(this);
  schema.meta = {
    ...schema.meta,
    role,
    extra: extra2
  };
  return schema;
};
for (const key of [
  "default",
  "link",
  "comment",
  "description",
  "max",
  "min",
  "step"
]) Object.assign(Schema.prototype, { [key](value) {
  const schema = Schema(this);
  schema.meta = {
    ...schema.meta,
    [key]: value
  };
  return schema;
} });
Schema.prototype.volatile = function volatile() {
  if (this.meta.volatile) throw new TypeError("volatile schema is already wrapped");
  return this.extra("volatile", true);
};
var resolvers = {};
var checkedVolatile = /* @__PURE__ */ Symbol("checked-volatile-schema");
function validateVolatileSchema(schema, path = [], blocked = false, seen = /* @__PURE__ */ new Map()) {
  const states = seen.get(schema) ?? /* @__PURE__ */ new Set();
  if (states.has(blocked)) return;
  states.add(blocked);
  seen.set(schema, states);
  if (schema.meta?.volatile && blocked) throw new ValidationError("volatile fields require a fixed object path without an enclosing volatile field", { path });
  const nested = blocked || !!schema.meta?.volatile;
  if (schema.dict) for (const [key, child] of Object.entries(schema.dict)) validateVolatileSchema(child, [...path, key], nested, seen);
  if (schema.sKey) validateVolatileSchema(schema.sKey, [...path, "<key>"], true, seen);
  if (schema.inner && (schema.type !== "lazy" || schema.inner[kSchema])) validateVolatileSchema(schema.inner, [...path, "*"], true, seen);
  if (schema.list) for (let index = 0; index < schema.list.length; index++) validateVolatileSchema(schema.list[index], [...path, String(index)], true, seen);
}
Schema.extend = function extend(type, resolve2) {
  resolvers[type] = resolve2;
};
Schema.resolve = function resolve(data, schema, options = {}, strict = false) {
  if (!schema) return [data];
  if (!options[checkedVolatile]) {
    validateVolatileSchema(schema, options.path);
    options = {
      ...options,
      [checkedVolatile]: true
    };
  }
  if (schema.meta?.volatile) {
    const inner = Schema(schema);
    inner.meta = {
      ...schema.meta,
      volatile: false
    };
    const [value, adapted] = Schema.resolve(data, inner, options, strict);
    try {
      return [createVolatile(value), adapted];
    } catch (error) {
      throw new ValidationError(error instanceof Error ? error.message : String(error), options);
    }
  }
  if (options.ignore?.(data, schema)) return [data];
  if (isNullable(data) && schema.type !== "lazy") {
    if (schema.meta.required) throw new ValidationError(`missing required value`, options);
    let current = schema;
    let fallback = schema.meta.default;
    while (current?.type === "intersect" && isNullable(fallback)) {
      current = current.list[0];
      fallback = current?.meta.default;
    }
    if (isNullable(fallback)) return [data];
    data = clone(fallback);
  }
  const callback = resolvers[schema.type];
  if (!callback) throw new ValidationError(`unsupported type "${schema.type}"`, options);
  try {
    return callback(data, schema, options, strict);
  } catch (error) {
    if (!schema.meta.loose) throw error;
    return [schema.meta.default];
  }
};
Schema.from = function from(source) {
  if (isNullable(source)) return Schema.any();
  else if ([
    "string",
    "number",
    "boolean"
  ].includes(typeof source)) return Schema.const(source).required();
  else if (source[kSchema]) return source;
  else if (typeof source === "function") switch (source) {
    case String:
      return Schema.string().required();
    case Number:
      return Schema.number().required();
    case Boolean:
      return Schema.boolean().required();
    case Function:
      return Schema.function().required();
    default:
      return Schema.is(source).required();
  }
  else throw new TypeError(`cannot infer schema from ${source}`);
};
Schema.lazy = function lazy(builder) {
  const toJSON2 = () => {
    if (!schema.inner[kSchema]) {
      schema.inner = schema.builder();
      schema.inner.meta = {
        ...schema.meta,
        ...schema.inner.meta
      };
    }
    return schema.inner.toJSON();
  };
  const schema = new Schema({
    type: "lazy",
    builder,
    inner: { toJSON: toJSON2 }
  });
  return schema;
};
Schema.natural = function natural() {
  return Schema.number().step(1).min(0);
};
Schema.percent = function percent() {
  return Schema.number().step(0.01).min(0).max(1).role("slider");
};
Schema.date = function date() {
  return Schema.union([Schema.is(Date), Schema.transform(Schema.string().role("datetime"), (value, options) => {
    const date2 = new Date(value);
    if (isNaN(+date2)) throw new ValidationError(`invalid date "${value}"`, options);
    return date2;
  }, true)]);
};
Schema.regExp = function regExp(flag = "") {
  return Schema.union([Schema.is(RegExp), Schema.transform(Schema.string().role("regexp", { flag }), (value, options) => {
    try {
      return new RegExp(value, flag);
    } catch (e) {
      throw new ValidationError(e.message, options);
    }
  }, true)]);
};
Schema.arrayBuffer = function arrayBuffer(encoding) {
  return Schema.union([
    Schema.is(ArrayBuffer),
    Schema.is(SharedArrayBuffer),
    Schema.transform(Schema.any(), (value, options) => {
      if (Binary.isSource(value)) return Binary.fromSource(value);
      throw new ValidationError(`expected ArrayBufferSource but got ${value}`, options);
    }, true),
    ...encoding ? [Schema.transform(Schema.string(), (value, options) => {
      try {
        return encoding === "base64" ? Binary.fromBase64(value) : Binary.fromHex(value);
      } catch (e) {
        throw new ValidationError(e.message, options);
      }
    }, true)] : []
  ]);
};
Schema.extend("lazy", (data, schema, options, strict) => {
  if (!schema.inner[kSchema]) {
    schema.inner = schema.builder();
    schema.inner.meta = {
      ...schema.meta,
      ...schema.inner.meta
    };
    validateVolatileSchema(schema.inner, options.path, true);
  }
  return Schema.resolve(data, schema.inner, options, strict);
});
Schema.extend("any", (data) => {
  return [data];
});
Schema.extend("never", (data, _, options) => {
  throw new ValidationError(`expected nullable but got ${data}`, options);
});
Schema.extend("const", (data, { value }, options) => {
  if (deepEqual(data, value)) return [value];
  throw new ValidationError(`expected ${value} but got ${data}`, options);
});
function checkWithinRange(data, meta, description, options, skipMin = false) {
  const { max = Infinity, min = -Infinity } = meta;
  if (data > max) throw new ValidationError(`expected ${description} <= ${max} but got ${data}`, options);
  if (data < min && !skipMin) throw new ValidationError(`expected ${description} >= ${min} but got ${data}`, options);
}
Schema.extend("string", (data, { meta }, options) => {
  if (typeof data !== "string") throw new ValidationError(`expected string but got ${data}`, options);
  if (meta.pattern) {
    const regexp = new RegExp(meta.pattern.source, meta.pattern.flags);
    if (!regexp.test(data)) throw new ValidationError(`expect string to match regexp ${regexp}`, options);
  }
  checkWithinRange(data.length, meta, "string length", options);
  return [data];
});
function decimalShift(data, digits) {
  const str = data.toString();
  if (str.includes("e")) return data * Math.pow(10, digits);
  const index = str.indexOf(".");
  if (index === -1) return data * Math.pow(10, digits);
  const frac = str.slice(index + 1);
  const integer = str.slice(0, index);
  if (frac.length <= digits) return +(integer + frac.padEnd(digits, "0"));
  return +(integer + frac.slice(0, digits) + "." + frac.slice(digits));
}
function isMultipleOf(data, min, step) {
  step = Math.abs(step);
  if (!/^\d+\.\d+$/.test(step.toString())) return (data - min) % step === 0;
  const index = step.toString().indexOf(".");
  const digits = step.toString().slice(index + 1).length;
  return Math.abs(decimalShift(data, digits) - decimalShift(min, digits)) % decimalShift(step, digits) === 0;
}
Schema.extend("number", (data, { meta }, options) => {
  if (typeof data !== "number") throw new ValidationError(`expected number but got ${data}`, options);
  checkWithinRange(data, meta, "number", options);
  const { step } = meta;
  if (step && !isMultipleOf(data, meta.min ?? 0, step)) throw new ValidationError(`expected number multiple of ${step} but got ${data}`, options);
  return [data];
});
Schema.extend("boolean", (data, _, options) => {
  if (typeof data === "boolean") return [data];
  throw new ValidationError(`expected boolean but got ${data}`, options);
});
Schema.extend("bitset", (data, { bits, meta }, options) => {
  let value = 0, keys = [];
  if (typeof data === "number") {
    value = data;
    for (const key in bits) if (data & bits[key]) keys.push(key);
  } else if (Array.isArray(data)) {
    keys = data;
    for (const key of keys) {
      if (typeof key !== "string") throw new ValidationError(`expected string but got ${key}`, options);
      if (key in bits) value |= bits[key];
    }
  } else throw new ValidationError(`expected number or array but got ${data}`, options);
  if (value === meta.default) return [value];
  return [value, keys];
});
Schema.extend("function", (data, _, options) => {
  if (typeof data === "function") return [data];
  throw new ValidationError(`expected function but got ${data}`, options);
});
Schema.extend("is", (data, { constructor }, options) => {
  if (typeof constructor === "function") {
    if (data instanceof constructor) return [data];
    throw new ValidationError(`expected ${constructor.name} but got ${data}`, options);
  } else {
    if (isNullable(data)) throw new ValidationError(`expected ${constructor} but got ${data}`, options);
    let prototype = Object.getPrototypeOf(data);
    while (prototype) {
      if (prototype.constructor?.name === constructor) return [data];
      prototype = Object.getPrototypeOf(prototype);
    }
    throw new ValidationError(`expected ${constructor} but got ${data}`, options);
  }
});
function property(data, key, schema, options) {
  try {
    const [value, adapted] = Schema.resolve(data[key], schema, {
      ...options,
      path: [...options.path || [], key]
    });
    if (adapted !== void 0) data[key] = adapted;
    return value;
  } catch (e) {
    if (!options?.autofix) throw e;
    delete data[key];
    return schema.meta.volatile ? createVolatile(schema.meta.default) : schema.meta.default;
  }
}
Schema.extend("array", (data, { inner, meta }, options) => {
  if (!Array.isArray(data)) throw new ValidationError(`expected array but got ${data}`, options);
  checkWithinRange(data.length, meta, "array length", options, !isNullable(inner.meta.default));
  return [data.map((_, index) => property(data, index, inner, options))];
});
Schema.extend("dict", (data, { inner, sKey }, options, strict) => {
  if (!isPlainObject(data)) throw new ValidationError(`expected object but got ${data}`, options);
  const result = {};
  for (const key in data) {
    let rKey;
    try {
      rKey = Schema.resolve(key, sKey, options)[0];
    } catch (error) {
      if (strict) continue;
      throw error;
    }
    result[rKey] = property(data, key, inner, options);
    data[rKey] = data[key];
    if (key !== rKey) delete data[key];
  }
  return [result];
});
Schema.extend("tuple", (data, { list }, options, strict) => {
  if (!Array.isArray(data)) throw new ValidationError(`expected array but got ${data}`, options);
  const result = list.map((inner, index) => property(data, index, inner, options));
  if (strict) return [result];
  result.push(...data.slice(list.length));
  return [result];
});
function merge(result, data) {
  for (const key in data) {
    if (key in result) continue;
    result[key] = data[key];
  }
}
Schema.extend("object", (data, { dict }, options, strict) => {
  if (!isPlainObject(data)) throw new ValidationError(`expected object but got ${data}`, options);
  const result = {};
  for (const key in dict) {
    const value = property(data, key, dict[key], options);
    if (!isNullable(value) || key in data) result[key] = value;
  }
  if (!strict) merge(result, data);
  return [result];
});
Schema.extend("union", (data, { list, toString: toString2 }, options, strict) => {
  const messages = [];
  for (const inner of list) try {
    return Schema.resolve(data, inner, options, strict);
  } catch (error) {
    messages.push(error);
  }
  throw new ValidationError(`expected ${toString2()} but got ${JSON.stringify(data)}`, options);
});
Schema.extend("intersect", (data, { list, toString: toString2 }, options, strict) => {
  if (!list.length) return [data];
  let result;
  for (const inner of list) {
    const value = Schema.resolve(data, inner, options, true)[0];
    if (isNullable(value)) continue;
    if (isNullable(result)) result = value;
    else if (typeof result !== typeof value) throw new ValidationError(`expected ${toString2()} but got ${JSON.stringify(data)}`, options);
    else if (typeof value === "object") merge(result ??= {}, value);
    else if (result !== value) throw new ValidationError(`expected ${toString2()} but got ${JSON.stringify(data)}`, options);
  }
  if (!strict && isPlainObject(data)) merge(result, data);
  return [result];
});
Schema.extend("transform", (data, { inner, callback, preserve }, options) => {
  const [result, adapted = data] = Schema.resolve(data, inner, options, true);
  if (preserve) return [callback(result)];
  else return [callback(result), callback(adapted)];
});
var formatters = {};
function defineMethod(name2, keys, format) {
  formatters[name2] = format;
  Object.assign(Schema, { [name2](...args) {
    const schema = new Schema({ type: name2 });
    keys.forEach((key, index) => {
      switch (key) {
        case "sKey":
          schema.sKey = args[index] ?? Schema.string();
          break;
        case "inner":
          schema.inner = Schema.from(args[index]);
          break;
        case "list":
          schema.list = args[index].map(Schema.from);
          break;
        case "dict":
          schema.dict = mapValues(args[index], Schema.from);
          break;
        case "bits":
          schema.bits = {};
          for (const key2 in args[index]) {
            if (typeof args[index][key2] !== "number") continue;
            schema.bits[key2] = args[index][key2];
          }
          break;
        case "callback": {
          const callback = schema.callback = args[index];
          callback["toJSON"] ||= () => callback.toString();
          break;
        }
        case "constructor": {
          const constructor = schema.constructor = args[index];
          if (typeof constructor === "function") constructor["toJSON"] ||= () => constructor["name"];
          break;
        }
        default:
          schema[key] = args[index];
      }
    });
    if (name2 === "object" || name2 === "dict") schema.meta.default = {};
    else if (name2 === "array" || name2 === "tuple") schema.meta.default = [];
    else if (name2 === "bitset") schema.meta.default = 0;
    return schema;
  } });
}
defineMethod("is", ["constructor"], ({ constructor }) => {
  if (typeof constructor === "function") return constructor.name;
  else return constructor;
});
defineMethod("any", [], () => "any");
defineMethod("never", [], () => "never");
defineMethod("const", ["value"], ({ value }) => typeof value === "string" ? JSON.stringify(value) : value);
defineMethod("string", [], () => "string");
defineMethod("number", [], () => "number");
defineMethod("boolean", [], () => "boolean");
defineMethod("bitset", ["bits"], () => "bitset");
defineMethod("function", [], () => "function");
defineMethod("array", ["inner"], ({ inner }) => `${inner.toString(true)}[]`);
defineMethod("dict", ["inner", "sKey"], ({ inner, sKey }) => `{ [key: ${sKey.toString()}]: ${inner.toString()} }`);
defineMethod("tuple", ["list"], ({ list }) => `[${list.map((inner) => inner.toString()).join(", ")}]`);
defineMethod("object", ["dict"], ({ dict }) => {
  if (Object.keys(dict).length === 0) return "{}";
  return `{ ${Object.entries(dict).map(([key, inner]) => {
    return `${key}${inner.meta.required ? "" : "?"}: ${inner.toString()}`;
  }).join(", ")} }`;
});
defineMethod("union", ["list"], ({ list }, inline) => {
  const result = list.map(({ toString: format }) => format()).join(" | ");
  return inline ? `(${result})` : result;
});
defineMethod("intersect", ["list"], ({ list }) => {
  return `${list.map((inner) => inner.toString(true)).join(" & ")}`;
});
defineMethod("transform", [
  "inner",
  "callback",
  "preserve"
], ({ inner }, isInner) => inner.toString(isInner));

// src/index.ts
import { join as join2 } from "node:path";

// src/policy.ts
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
var rank = { high: 3, medium: 2, low: 1 };
var short = (text, n) => text.length <= n ? text : text.slice(0, n) + "\u2026";

// src/store.ts
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
var ref = (win, seq, tool = false) => "w" + win + ":" + (tool ? "t" : "e") + seq;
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
function label(id, call) {
  const children = call?.children;
  return "[ref:" + id + "]" + (children?.length ? "\n[tools: " + children.join(", ") + "]" : "");
}
function database(file) {
  const db = new DatabaseSync(file);
  try {
    db.exec(
      "PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA temp_store=MEMORY;"
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS events(rowid INTEGER PRIMARY KEY, id TEXT UNIQUE, win INTEGER, seq INTEGER, kind TEXT, name TEXT, body TEXT);CREATE INDEX IF NOT EXISTS history_window ON events(win,seq);CREATE INDEX IF NOT EXISTS event_seq ON events(seq);CREATE VIRTUAL TABLE IF NOT EXISTS history_fts USING fts5(body, content='events',content_rowid='rowid',tokenize='trigram');CREATE TABLE IF NOT EXISTS note_versions(id TEXT, version INTEGER, seq INTEGER, note TEXT, PRIMARY KEY(id,version));CREATE TABLE IF NOT EXISTS windows(win INTEGER PRIMARY KEY,seq INTEGER,base INTEGER,origin TEXT);CREATE TABLE IF NOT EXISTS refs(id TEXT,version INTEGER,related TEXT,PRIMARY KEY(id,version,related));CREATE TABLE IF NOT EXISTS window_progress(win INTEGER PRIMARY KEY, snapshot TEXT NOT NULL);CREATE TEMP TABLE session_images(id TEXT PRIMARY KEY, blocks TEXT NOT NULL);"
    );
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}
var History = class {
  db;
  position = 0;
  initialized = false;
  busy = Promise.resolve();
  pending = /* @__PURE__ */ new Map();
  closed = false;
  win = 1;
  base = 0;
  openingTools = 0;
  openingSystem = 0;
  firstRequestDone = false;
  warned = 0;
  turn = null;
  untagged = [];
  locked = false;
  lastCheckpoint = -1;
  step;
  confirmation = -1;
  checkpoint;
  requested = false;
  // The confirmation must be visible to a later model response. A sibling
  // tool call in the same batch cannot have seen it.
  get confirmationState() {
    if (this.confirmation < 0) return "none";
    return (this.step?.seq ?? -1) > this.confirmation ? "seen" : "pending";
  }
  resetRequests() {
    this.step = void 0;
    this.requested = false;
    this.confirmation = -1;
  }
  constructor(root, sid) {
    const file = root === ":memory:" ? root : join(root, createHash("sha256").update(sid).digest("hex") + ".sqlite");
    if (root !== ":memory:") mkdirSync(root, { recursive: true, mode: 448 });
    try {
      this.db = database(file);
    } catch (e) {
      if (root === ":memory:" || !(e instanceof Error) || !/not a database|malformed/i.test(e.message))
        throw e;
      const suffix = ".damaged-" + randomUUID();
      for (const ext of ["", "-wal", "-shm"]) {
        try {
          renameSync(file + ext, file + ext + suffix);
        } catch (err) {
          if (err.code !== "ENOENT") throw err;
        }
      }
      this.db = database(file);
    }
  }
  close() {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }
  sync(s) {
    const work = this.busy.then(async () => {
      if (this.closed) throw new Error("Session store closed");
      const end = s.seq;
      if (this.initialized && end === this.position) return;
      const batch = await s.readEvents(this.position, end);
      if (batch.length !== end - this.position) throw new Error("Incomplete history snapshot");
      this.ingest(batch);
    });
    this.busy = work.catch(() => {
    });
    return work;
  }
  // PTC resolves the JS promise before the optional log writer appends the
  // dispatch. Wait for earlier mutations in this program, never for our own
  // result or a later sibling. Don't act on stale state if logging stalls.
  async syncTool(session, callId, signal) {
    for (let wait = 4; ; wait *= 2) {
      await this.sync(session);
      signal.throwIfAborted();
      const current = this.pending.get(callId);
      if (!current?.root || !Array.from(this.pending.values()).some(
        (p) => p.root === current.root && p.seq < current.seq && (p.name === "write_note" || p.name === "new_context")
      ))
        return;
      if (wait > 2048)
        throw new Error("Earlier note or window request still being recorded. Retry in a later step.");
      await delay(wait, void 0, { signal });
    }
  }
  ingest(batch) {
    const db = this.db;
    if (this.initialized && batch.every(
      (e) => ![
        "step/end",
        "request/header",
        "system/message",
        "tool/call",
        "tool/result",
        "tool/ptc-dispatch-start",
        "tool/ptc-dispatch",
        "user/message",
        "assistant/message",
        "turn/start",
        "turn/end",
        "session/end-seed",
        "compaction/start",
        "compaction/end"
      ].includes(e.type)
    )) {
      this.position += batch.length;
      return;
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      if (!this.initialized) {
        db.exec(
          "INSERT INTO history_fts(history_fts) VALUES('delete-all'); DELETE FROM events; DELETE FROM windows; DELETE FROM window_progress; DELETE FROM note_versions; DELETE FROM refs; DELETE FROM session_images;"
        );
        this.win = 1;
        this.base = 0;
        this.openingTools = this.openingSystem = 0;
        this.firstRequestDone = false;
        this.turn = null;
        this.warned = 0;
        this.locked = false;
        this.checkpoint = void 0;
        this.resetRequests();
        this.lastCheckpoint = -1;
        this.untagged = [];
        this.pending.clear();
      }
      const insert = db.prepare("INSERT INTO events(id,win,seq,kind,name,body) VALUES(?,?,?,?,?,?)");
      const index = db.prepare("INSERT INTO history_fts(rowid,body) VALUES(?,?)");
      const media = db.prepare("INSERT INTO session_images VALUES(?,?)");
      const images = (id, content) => {
        const refs = content.filter((b) => b.type === "image" && b.attachment?.attachmentId);
        if (refs.length) media.run(id, JSON.stringify(refs));
      };
      const add = (id, seq, kind, body, name2 = "") => {
        const row = insert.run(id, this.win, seq, kind, name2, body);
        index.run(row.lastInsertRowid, body);
      };
      for (const e of batch) {
        const seq = e.seq, eid = ref(this.win, seq);
        switch (e.type) {
          case "request/header":
            if (!this.firstRequestDone && this.win === 1) {
              const tools = e.data.header.tools;
              this.openingTools = tools?.length ? Math.ceil(JSON.stringify(tools).length / 4) + 4 : 0;
              this.base = this.openingSystem + this.openingTools;
            }
            break;
          case "system/message":
            if (!this.firstRequestDone && this.win === 1) {
              this.openingSystem += Math.ceil(plain(e.data.message.content).length / 4);
              this.base = this.openingSystem + this.openingTools;
            }
            break;
          case "step/end":
            this.step = void 0;
            break;
          case "turn/start":
            this.turn = e.data.turn;
            this.resetRequests();
            break;
          case "turn/end":
            this.turn = null;
            this.resetRequests();
            break;
          case "session/end-seed":
            this.locked = false;
            this.resetRequests();
            break;
          case "compaction/start":
            this.checkpoint = void 0;
            this.locked = true;
            break;
          case "compaction/end":
            if (!e.data.error && this.checkpoint?.owner === e.data.compactionId)
              db.prepare("INSERT INTO window_progress VALUES(?,?)").run(
                this.win,
                this.checkpoint.snapshot
              );
            this.checkpoint = void 0;
            this.locked = false;
            break;
          case "user/message": {
            const m = e.data, body = plain(m.content);
            if (m.source.kind === "compact-checkpoint") {
              if (this.locked && body.startsWith("<tb-window ")) {
                const { progress, added } = this.notebook();
                this.checkpoint = {
                  owner: m.source.compactionId,
                  snapshot: JSON.stringify({
                    from: this.win,
                    progress: progress ? {
                      id: progress.id,
                      version: progress.version,
                      updated: progress.seq > this.lastCheckpoint,
                      references: added
                    } : null
                  })
                };
              }
              this.untagged = [];
              this.win++;
              this.warned = 0;
              this.resetRequests();
              this.lastCheckpoint = seq;
              const header = /^<tb-window base="(\d+)">/.exec(body);
              this.base = header ? Number(header[1]) : this.openingSystem + this.openingTools + Math.ceil(body.length / 4);
              db.prepare("INSERT INTO windows VALUES(?,?,?,?)").run(
                this.win,
                seq,
                this.base,
                header ? "local" : "compact"
              );
              add(ref(this.win, seq), seq, "handoff", body);
            } else if (m.source.kind === "user") {
              add(eid, seq, "user", body);
              images(eid, m.content);
            } else if (m.source.kind === "token-budget") {
              if (body.startsWith("[Budget:handoff]")) this.warned = 3;
              if (body.startsWith("[Budget:prepare]")) this.warned = Math.max(this.warned, 2);
              if (body.startsWith("[Budget:notes]")) this.warned = Math.max(this.warned, 1);
            }
            break;
          }
          case "assistant/message": {
            this.firstRequestDone = true;
            this.untagged = [];
            const blocks = e.data.message.content;
            const body = plain(blocks);
            const visible = blocks.filter(
              (b) => b.type !== "tool-call" || b.name !== "search_history" && b.name !== "run_code"
            );
            this.step = {
              seq,
              withoutSearch: visible.length === blocks.length ? void 0 : plain(visible)
            };
            if (body) add(eid, seq, "assistant", body);
            break;
          }
          case "tool/call":
          case "tool/ptc-dispatch-start": {
            const d = e.data;
            this.step ??= { seq };
            const nested = "subCallId" in d;
            this.pending.set(nested ? d.subCallId : d.callId, {
              seq,
              name: d.name,
              root: nested ? d.rootCallId : void 0
            });
            add(
              eid,
              seq,
              "tool_call",
              d.name + " " + (nested ? JSON.stringify(d.arguments) : d.arguments),
              d.name
            );
            break;
          }
          case "tool/result":
          case "tool/ptc-dispatch": {
            const d = e.data;
            const nested = "subCallId" in d;
            const callId = nested ? d.subCallId : d.message.toolCallId;
            const call = this.pending.get(callId);
            const paired = call && (nested ? call.root === d.rootCallId && call.name === d.name : call.root === void 0);
            if (paired) this.pending.delete(callId);
            const id = ref(this.win, paired ? call.seq : seq, !!paired);
            const content = nested ? d.content : d.message.content;
            images(id, content);
            const meta = paired ? toolMeta(e) : void 0;
            let body = plain(content);
            if (nested) {
              const root = this.pending.get(d.rootCallId);
              let entry = d.name + "=" + id + (d.isError ? " error" : "");
              if (call?.name === "new_context" && meta?.rotation === "confirm")
                entry += " confirmation required: save notes or ask again next step";
              if (root) (root.children ??= []).push(entry);
              else this.untagged.push(entry);
            } else {
              const prefix = label(id, call);
              if (body === prefix) body = "";
              else if (body.startsWith(prefix + "\n")) body = body.slice(prefix.length + 1);
              else this.untagged.push((call?.name ?? "result") + "=" + id, ...call?.children ?? []);
            }
            add(id, seq, "tool_result", body, paired ? call.name : void 0);
            if (call?.name === "write_note" && validNote(meta?.note)) {
              const n = meta.note;
              db.prepare("INSERT INTO note_versions VALUES(?,?,?,?)").run(
                n.id,
                n.version,
                seq,
                JSON.stringify(n)
              );
              for (const r of n.references)
                db.prepare("INSERT INTO refs VALUES(?,?,?)").run(n.id, n.version, r);
              add(n.id + ":v" + n.version, seq, "note", n.title + "\n" + n.content, n.id);
            }
            if (call?.name === "new_context") {
              if (meta?.rotation === "ready") this.requested = true;
              if (meta?.rotation === "confirm" && this.confirmation < 0) this.confirmation = seq;
            }
            break;
          }
        }
      }
      db.exec("COMMIT");
      this.position += batch.length;
      this.initialized = true;
    } catch (e) {
      db.exec("ROLLBACK");
      this.position = 0;
      this.initialized = false;
      throw e;
    }
  }
  resultLabel(callId) {
    const call = this.pending.get(callId);
    if (call) return label(ref(this.win, call.seq, true), call);
  }
  users() {
    return this.db.prepare("SELECT * FROM events WHERE kind='user' ORDER BY seq").all();
  }
  byEvent(seq) {
    return this.db.prepare("SELECT * FROM events WHERE seq=? AND kind!='note' LIMIT 1").get(seq);
  }
  find(id) {
    if (/^n\d+$/.test(id)) {
      const note = this.note(id);
      if (!note) return;
      id += ":v" + note.version;
    }
    return this.db.prepare("SELECT id,win,seq,kind,name,body FROM events WHERE id=?").get(id);
  }
  images(id) {
    const row = this.db.prepare("SELECT blocks FROM session_images WHERE id=?").get(id);
    return row ? JSON.parse(String(row.blocks)) : [];
  }
  note(id, version) {
    const row = version === void 0 ? this.db.prepare("SELECT note FROM note_versions WHERE id=? ORDER BY version DESC LIMIT 1").get(id) : this.db.prepare("SELECT note FROM note_versions WHERE id=? AND version=?").get(id, version);
    if (row) return JSON.parse(String(row.note));
  }
  notes(includeArchived = false) {
    const rows = this.db.prepare(
      "SELECT seq,note FROM note_versions n WHERE version=(SELECT max(version) FROM note_versions v WHERE n.id=v.id) ORDER BY seq DESC"
    ).all();
    return rows.map((r) => ({ ...JSON.parse(String(r.note)), seq: Number(r.seq) })).filter((n) => includeArchived || !n.archived);
  }
  notebook() {
    const notes = this.notes();
    const progress = notes.find((n) => n.kind === "progress");
    const changed = notes.some((n) => n.seq > this.lastCheckpoint);
    let added = [];
    if (progress && progress.seq > this.lastCheckpoint) {
      const row = this.db.prepare("SELECT note FROM note_versions WHERE id=? AND seq<=? ORDER BY version DESC LIMIT 1").get(progress.id, this.lastCheckpoint);
      const previous = row && JSON.parse(String(row.note));
      added = progress.references.filter((id) => !previous?.references.includes(id));
    }
    return { notes, progress, changed, added };
  }
  snapshot(item) {
    if (item.kind !== "handoff") return;
    const row = this.db.prepare("SELECT snapshot FROM window_progress WHERE win=?").get(item.win);
    return row && JSON.parse(String(row.snapshot));
  }
  search(filter) {
    const q = filter.query?.trim() ?? "";
    if (q.length > 512 || q.includes("\0")) throw new Error("Invalid search text");
    const args = [], conditions = [];
    const indexed = [...q].length >= 3;
    if (q) {
      if (indexed) {
        conditions.push("rowid IN (SELECT rowid FROM history_fts WHERE history_fts MATCH ?)");
        args.push('"' + q.replaceAll('"', '""') + '"');
      } else {
        conditions.push("instr(lower(body),lower(?)) > 0");
        args.push(q);
      }
    }
    if (filter.type === "image") conditions.push("id IN (SELECT id FROM session_images)");
    for (const [field2, v] of [
      ["win", filter.window],
      ["kind", filter.type === "image" ? void 0 : filter.type]
    ]) {
      if (v !== void 0) {
        conditions.push(field2 + "=?");
        args.push(v);
      }
    }
    if (filter.before !== void 0) {
      conditions.push("seq<?");
      args.push(filter.before);
    }
    const step = this.step;
    if (step) {
      conditions.push(
        "NOT (seq>=? AND name IN ('search_history','run_code') AND kind IN ('tool_call','tool_result'))"
      );
      args.push(step.seq);
      if (step.withoutSearch !== void 0) {
        conditions.push("(seq<>? OR (length(?)>0 AND instr(lower(?),lower(?))>0))");
        args.push(step.seq, step.withoutSearch, step.withoutSearch, q);
      }
    }
    const where = conditions.length ? " WHERE " + conditions.join(" AND ") : "";
    const limit = Math.min(25, Math.max(1, Math.floor(filter.limit ?? 8)));
    const rows = this.db.prepare(
      "SELECT id,win,seq,kind,name,body FROM events" + where + " ORDER BY seq DESC, rowid DESC LIMIT ?"
    ).all(...args, limit);
    return rows.map(({ body, ...item }) => {
      if (step && item.seq === step.seq && step.withoutSearch !== void 0) body = step.withoutSearch;
      const at = q ? Math.max(0, body.toLowerCase().indexOf(q.toLowerCase()) - 72) : 0;
      const count = this.images(item.id).length;
      return {
        ...item,
        snapshot: this.snapshot(item),
        ...count ? { image_count: count } : {},
        preview: (at ? "\u2026" : "") + short(body.slice(at), 240)
      };
    });
  }
};

// src/index.ts
var name = "token-budget";
var field = (n, max = 1024) => Schema.number().step(1).min(1).max(max).default(n).volatile();
var Config = Schema.object({
  total: field(defaults.total),
  growth: field(defaults.growth),
  margin: field(defaults.margin),
  first: field(defaults.first, 99),
  second: field(defaults.second, 99)
});
function agentPreset(ctx) {
  const source = [...ctx.loader.entries()].find(
    ({ options: row }) => row.name === "@deepseek-ai/dsh-agent-preset" && row.config?.id === "ptc" && !row.disabled
  );
  const plugins = structuredClone(source?.options.config?.plugins);
  if (!Array.isArray(plugins) || !plugins.some((row) => row.name === "@deepseek-ai/dsh-tool-registry-ptc" && row.disabled !== true))
    throw new Error("Token Budget \u9700\u8981\u5BBF\u4E3B\u63D0\u4F9B\u53EF\u7528\u7684\u667A\u80FD\u4F53\u6A21\u5F0F\uFF08ptc\uFF09\u3002");
  const group = plugins.find((row) => row.id === "compaction" && row.group && row.disabled !== true);
  if (!Array.isArray(group?.config))
    throw new Error("\u667A\u80FD\u4F53\u6A21\u5F0F\u7F3A\u5C11\u72EC\u7ACB\u7684\u538B\u7F29\u7EC4\uFF0C\u65E0\u6CD5\u5B89\u5168\u542F\u7528 Token Budget\u3002");
  group.config.unshift({ id: "token-budget-agent", name: "dsh-token-budget/agent" });
  return {
    id: "token-budget",
    name: "Token Budget",
    description: "\u7EE7\u627F\u667A\u80FD\u4F53\u6A21\u5F0F\uFF0C\u652F\u6301\u53CC\u91CD\u9884\u7B97\u3001\u8DE8\u7A97\u7B14\u8BB0\u548C\u5386\u53F2\u56DE\u8BFB\u3002",
    order: 12,
    plugins
  };
}
var inject = ["dshHomePath", "agentPresets", "loader"];
async function apply(ctx, c) {
  const sessions = /* @__PURE__ */ new Map();
  const folder = ctx.dshHomePath("state", "dsh-token-budget");
  const service = {
    settings() {
      const s = {
        total: c.total.get(),
        growth: c.growth.get(),
        margin: c.margin.get(),
        first: c.first.get(),
        second: c.second.get()
      };
      const error = invalid(s);
      if (error) throw new Error(error);
      return s;
    },
    history(session) {
      const existing = sessions.get(session);
      if (existing) return existing;
      const db = new History(join2(folder, "sessions"), session.id);
      sessions.set(session, db);
      return db;
    },
    release(s) {
      sessions.get(s)?.close();
      sessions.delete(s);
    }
  };
  service.settings();
  ctx.provide("tokenBudget", service);
  ctx.on("agent/disposed", ({ agent }) => service.release(agent.session));
  ctx.effect(() => () => {
    for (const db of sessions.values()) db.close();
    sessions.clear();
  });
  return ctx.agentPresets.register(agentPreset(ctx));
}
export {
  Config,
  apply,
  inject,
  name
};
