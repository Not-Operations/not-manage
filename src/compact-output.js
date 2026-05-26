const COMPACT_KEYS = new Set([
  "id",
  "data",
  "name",
  "first_name",
  "last_name",
  "email",
  "type",
  "status",
  "state",
  "priority",
  "date",
  "due_at",
  "start_at",
  "end_at",
  "created_at",
  "updated_at",
  "display_number",
  "number",
  "subject",
  "summary",
  "description",
  "balance",
  "total",
  "paid",
  "pending",
  "matter",
  "client",
  "contact",
  "user",
  "assignee",
  "assigner",
  "responsible_attorney",
  "responsible_staff",
  "originating_attorney",
]);

const NESTED_KEYS = new Set([
  "id",
  "name",
  "first_name",
  "last_name",
  "email",
  "type",
  "status",
  "state",
  "display_number",
  "number",
  "description",
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function compactObject(object, allowedKeys) {
  return Object.entries(object).reduce((output, [key, value]) => {
    if (!allowedKeys.has(key)) {
      return output;
    }

    output[key] = compactValue(value, key === "data" ? COMPACT_KEYS : NESTED_KEYS);
    return output;
  }, {});
}

function compactValue(value, allowedKeys = COMPACT_KEYS) {
  if (Array.isArray(value)) {
    return value.map((item) => compactValue(item, allowedKeys));
  }

  if (!isPlainObject(value)) {
    return value;
  }

  const compacted = compactObject(value, allowedKeys);
  return Object.keys(compacted).length > 0 ? compacted : value;
}

function maybeCompactPayload(payload, options = {}) {
  return options.compact ? compactValue(payload) : payload;
}

module.exports = {
  maybeCompactPayload,
  __private: {
    compactValue,
  },
};
