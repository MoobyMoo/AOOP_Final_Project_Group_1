import { parseAst } from "rolldown/parseAst";
import { createHash } from "node:crypto";
import { META } from "./rules.mjs";

const TEXT_FIELDS = new Set([
  "text",
  "title",
  "label",
  "name",
  "desc",
  "description",
  "hint",
  "reason",
  "line",
  "reply",
  "you",
  "offer",
  "done",
  "almost",
  "does",
  "where",
  "action",
  "noun",
  "deliver",
  "blurb",
  "caption",
  "subtitle",
  "placeholder",
  "content",
  "aria-label",
]);
const SINKS = /(?:toast|banner|bark|say|speak|dialogueHtml|trackerHtml|setAttribute)$/u;
const DOM_FIELDS = /(?:innerHTML|textContent|innerText|title|ariaLabel)$/u;
const VALUE_WRAPPERS = new Set(["TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression"]);
const TEXT_ATTRIBUTES = new Set(["title", "aria-label", "placeholder", "alt"]);

function folded(node, source) {
  if (VALUE_WRAPPERS.has(node.type)) return folded(node.expression, source);
  if (node.type === "Literal") return { text: String(node.value), substitutions: {} };
  if (node.type === "TemplateLiteral") {
    let text = node.quasis[0].value.cooked;
    const substitutions = {};
    for (const [index, expression] of node.expressions.entries()) {
      const part = folded(expression, source);
      text += part.text + node.quasis[index + 1].value.cooked;
      Object.assign(substitutions, part.substitutions);
    }
    return { text, substitutions };
  }
  if (node.type === "BinaryExpression" && node.operator === "+") {
    const left = folded(node.left, source);
    const right = folded(node.right, source);
    return { text: left.text + right.text, substitutions: { ...left.substitutions, ...right.substitutions } };
  }
  if (node.type === "CallExpression" && node.callee.type === "MemberExpression") {
    const method = node.callee.property.name;
    const receiver = node.callee.object;
    if (
      method === "join" &&
      receiver.type === "ArrayExpression" &&
      receiver.elements.every((element) => element?.type === "Literal") &&
      (!node.arguments.length || typeof node.arguments[0]?.value === "string")
    ) {
      const separator = node.arguments[0]?.value ?? ",";
      return { text: receiver.elements.map((element) => String(element.value)).join(separator), substitutions: {} };
    }
    if (method === "repeat" && typeof receiver.value === "string") {
      const count = node.arguments[0]?.value;
      if (Number.isSafeInteger(count) && count >= 0 && count <= 1000 && receiver.value.length * count <= 65536) {
        return { text: receiver.value.repeat(count), substitutions: {} };
      }
    }
  }
  const key = source.slice(node.start, node.end);
  return { text: "[value]", substitutions: { [key]: null } };
}

function markupText(text) {
  const labels = [...text.matchAll(/(?:title|aria-label|placeholder)=["']([^"']*)["']/gu)].map((match) => match[1]);
  const body = text
    .replace(/<[^>]*>/gu, " ")
    .replace(/&nbsp;/gu, " ")
    .replace(/&amp;/gu, "&");
  return [...labels, body].join(" ").replace(/\s+/gu, " ").trim();
}

export function scanSource(path, text) {
  const source = parseAst(text, { lang: path.endsWith(".tsx") ? "tsx" : "ts" }, path);
  const result = [];
  const consumed = new Set();
  const occurrences = new Map();
  function record(node, kind, delivery) {
    if (consumed.has(node)) return;
    const value = folded(node, text);
    if (!value.text.trim()) return;
    const hash = createHash("sha256").update(text.slice(node.start, node.end)).digest("hex").slice(0, 12);
    const ordinal = occurrences.get(hash) ?? 0;
    occurrences.set(hash, ordinal + 1);
    const line = text.slice(0, node.start).split("\n").length;
    result.push({
      id: `${path}:${hash}:${ordinal}`,
      source: `${path}:${line}`,
      text: markupText(value.text),
      kind,
      audience: "player-candidate",
      delivery,
      trigger: "source sink",
      speaker: "unreviewed",
      optional: null,
      substitutions: value.substitutions,
    });
    function recordBranches(child) {
      if (child.type === "ConditionalExpression") {
        record(child.consequent, kind, delivery);
        record(child.alternate, kind, delivery);
      } else {
        children(child).forEach(recordBranches);
      }
    }
    if (Object.keys(value.substitutions).length) recordBranches(node);
    function mark(child) {
      consumed.add(child);
      children(child).forEach(mark);
    }
    mark(node);
  }
  function visit(node) {
    if (VALUE_WRAPPERS.has(node.type)) {
      visit(node.expression);
      return;
    }
    if (node.type === "ImportDeclaration" || node.type.startsWith("TS")) return;
    if (node.type === "CallExpression") {
      const name = text.slice(node.callee.start, node.callee.end);
      if (/setAttribute$/u.test(name) && !TEXT_ATTRIBUTES.has(node.arguments[0]?.value)) return;
      if (/(?:querySelector(?:All)?|getElementById|classList\.(?:add|remove|toggle|contains))$/u.test(name)) return;
      if (/(?:lines|offer|done|paragraphs)\.slice$/u.test(name)) record(node, "truncation", "unknown");
    }
    if (node.type === "CallExpression" && SINKS.test(text.slice(node.callee.start, node.callee.end))) {
      const sink = text.slice(node.callee.start, node.callee.end);
      const radio = /toast$/u.test(sink) && node.arguments[1]?.value === "radio";
      const kind = radio
        ? "radio"
        : /toast|banner/u.test(sink)
          ? "toast"
          : /bark|speak/u.test(sink)
            ? "bark"
            : "required";
      const argument = /(?:setAttribute|speak)$/u.test(sink) ? node.arguments[1] : node.arguments[0];
      if (argument) record(argument, kind, "unknown");
    }
    if (node.type === "AssignmentExpression" && DOM_FIELDS.test(text.slice(node.left.start, node.left.end))) {
      record(node.right, "block", "unknown");
    }
    if (node.type === "Property" && TEXT_FIELDS.has(node.key.name ?? node.key.value)) {
      if (node.value.type === "Literal" || node.value.type === "TemplateLiteral") {
        record(node.value, "text", "unknown");
      }
    }
    if ((node.type === "Literal" && typeof node.value === "string") || node.type === "TemplateLiteral") {
      const value = folded(node, text).text;
      if (/<(?:button|div|span|p|label|h[1-6])\b/iu.test(value) || /\s/u.test(value) || META.test(value)) {
        record(node, "text", "unknown");
      }
    }
    children(node).forEach(visit);
  }
  visit(source);
  return result;
}

function children(node) {
  return Object.values(node).flatMap((value) => {
    if (Array.isArray(value)) return value.filter((child) => child?.type);
    return value?.type ? [value] : [];
  });
}
