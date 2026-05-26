const fs = require("node:fs/promises");

const { UsageError } = require("./cli-errors");

async function readTextInput(source, label) {
  if (source === "-") {
    return new Promise((resolve, reject) => {
      let body = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (chunk) => {
        body += chunk;
      });
      process.stdin.on("end", () => resolve(body));
      process.stdin.on("error", reject);
    });
  }

  try {
    return await fs.readFile(source, "utf8");
  } catch (error) {
    throw new UsageError(`Could not read ${label} from ${source}: ${error.message}`, {
      code: "input_file_unreadable",
      hint: "Use a readable file path, or `-` to read from stdin.",
    });
  }
}

async function readJsonInput(source, label) {
  const text = await readTextInput(source, label);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new UsageError(`${label} must contain valid JSON: ${error.message}`, {
      code: "invalid_json_input",
      hint: "Pass a JSON object, for example `{ \"limit\": 5 }`.",
    });
  }
}

function collectIdsFromValue(value, ids) {
  if (value === undefined || value === null) {
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item) => collectIdsFromValue(item, ids));
    return;
  }

  if (typeof value === "object") {
    if (value.id !== undefined && value.id !== null) {
      collectIdsFromValue(value.id, ids);
    }
    return;
  }

  const text = String(value).trim();
  if (text) {
    ids.push(text);
  }
}

function parseIdsText(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) {
    return [];
  }

  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const ids = [];
    try {
      collectIdsFromValue(JSON.parse(trimmed), ids);
      return [...new Set(ids)];
    } catch (_error) {
      throw new UsageError("ID input must be newline-delimited IDs or JSON containing IDs.", {
        code: "invalid_ids_input",
        hint: "Use one ID per line, a JSON array of IDs, or objects with an `id` field.",
      });
    }
  }

  return [
    ...new Set(
      trimmed
        .split(/[\r\n,]+/)
        .map((line) => line.trim())
        .filter(Boolean)
    ),
  ];
}

async function readIdsInput(source) {
  return parseIdsText(await readTextInput(source, "ID input"));
}

module.exports = {
  parseIdsText,
  readIdsInput,
  readJsonInput,
  readTextInput,
};
