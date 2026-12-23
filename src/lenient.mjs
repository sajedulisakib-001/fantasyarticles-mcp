// Some AI apps send a list, number or yes/no as text ("[{\"url\":…}]", "38", "true"). Refusing that made an agent retry
// the same call 20 times. The text is turned into the real value before the schema checks it; the schema stays the same.
import { z } from 'zod';

const typeOf = (s) => s?._zod?.def?.type;
/** The schema inside optional/nullable/default. */
function inner(s) {
  let x = s;
  while (['optional', 'nullable', 'default'].includes(typeOf(x))) x = x._zod.def.innerType;
  return x;
}

const parse = (v) => { try { return JSON.parse(v); } catch { return undefined; } };

/** The key to fill when a list of objects gets plain text: the only required one, e.g. skills_used: ["humanizer"]. */
function onlyRequiredKey(item) {
  if (typeOf(item) !== 'object') return null;
  const required = Object.entries(item.shape).filter(([, s]) => typeOf(s) !== 'optional').map(([k]) => k);
  return required.length === 1 && typeOf(item.shape[required[0]]) === 'string' ? required[0] : null;
}

/** @returns a value of the kind the schema wants, or the value unchanged */
export function toExpected(schema, value) {
  const s = inner(schema);
  const type = typeOf(s);
  if (type === 'array') {
    let v = value;
    if (typeof v === 'string') {
      const parsed = parse(v);
      if (Array.isArray(parsed)) v = parsed;
      else if (parsed && typeof parsed === 'object') v = [parsed];
      else if (/^\s*[[{]/.test(v)) return value; // a broken list: the message below explains it
      else if (typeOf(s.element) === 'string' || onlyRequiredKey(s.element) || typeOf(s.element) === 'enum') v = v.split(/\s*[,\n]\s*/).filter(Boolean);
      else return value;
    }
    if (!Array.isArray(v)) return value;
    const key = onlyRequiredKey(s.element);
    return v.map((x) => (typeof x === 'string' && typeOf(s.element) === 'object' ? parse(x) ?? (key ? { [key]: x } : x) : x));
  }
  if (typeof value !== 'string') return value;
  if (type === 'number' && /^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  if (type === 'boolean' && /^(true|false)$/i.test(value.trim())) return value.trim().toLowerCase() === 'true';
  return value;
}

/** Why text that should be a list can't be read, in words an agent can act on. */
export function listProblem(name, value) {
  let where = '';
  try { JSON.parse(value); } catch (err) { where = ` (${err.message.slice(0, 120)})`; }
  return `${name} must be a list, but it arrived as text that is not valid JSON${where}. Don't send the same call again. The usual cause is a double quote inside a value: `
    + 'write it as \\" or choose a sentence without quotation marks. Then send the list itself, not a string.';
}

/** Makes every tool of this server accept lists, numbers and yes/no values that arrive as text. */
export function acceptTextValues(server) {
  const register = server.registerTool.bind(server);
  server.registerTool = (name, config, handler) => {
    const shape = Object.fromEntries(Object.entries(config.inputSchema || {}).map(([key, schema]) => {
      if (!['array', 'number', 'boolean'].includes(typeOf(inner(schema)))) return [key, schema];
      const loose = z.preprocess((v, ctx) => {
        if (v === undefined) return v;
        const out = toExpected(schema, v);
        if (typeof out === 'string' && typeOf(inner(schema)) === 'array') {
          ctx.addIssue({ code: 'custom', message: listProblem(key, out) });
          return z.NEVER;
        }
        return out;
      }, schema);
      return [key, typeOf(schema) === 'optional' ? loose.optional() : loose];
    }));
    return register(name, { ...config, ...(config.inputSchema ? { inputSchema: shape } : {}) }, handler);
  };
  return server;
}
