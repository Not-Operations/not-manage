const fs = require("node:fs/promises");

const { __private, getValidAccessToken } = require("./clio-api");
const { UsageError } = require("./cli-errors");
const { maybeRedactPayload } = require("./redaction");
const { getConfig, getTokenSet } = require("./store");

const READ_METHODS = new Set(["GET", "HEAD"]);
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function parseQuery(queryText) {
  if (!queryText) {
    return {};
  }

  return String(queryText)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((query, part) => {
      const separatorIndex = part.search(/[:=]/);
      if (separatorIndex <= 0) {
        throw new UsageError("`--query` entries must look like `key=value`.", {
          code: "invalid_query",
        });
      }

      query[part.slice(0, separatorIndex).trim()] = part.slice(separatorIndex + 1).trim();
      return query;
    }, {});
}

function normalizePath(config, path, query) {
  if (!path) {
    throw new UsageError("Usage: not-manage request <method> <path> [options]", {
      code: "missing_request_path",
      hint: "not-manage request --help",
    });
  }

  const base = `https://${config.host}`;
  const url = path.startsWith("http://") || path.startsWith("https://")
    ? path
    : `${base}${path.startsWith("/") ? "" : "/"}${path}`;

  const trusted = __private.parseTrustedApiUrl(config, url, "/api/v4/");
  return __private.buildUrlWithQuery(trusted, query);
}

async function readBody(bodyFile) {
  if (!bodyFile) {
    return undefined;
  }

  const text = bodyFile === "-"
    ? await new Promise((resolve, reject) => {
        let body = "";
        process.stdin.setEncoding("utf8");
        process.stdin.on("data", (chunk) => {
          body += chunk;
        });
        process.stdin.on("end", () => resolve(body));
        process.stdin.on("error", reject);
      })
    : await fs.readFile(bodyFile, "utf8");

  return text ? JSON.parse(text) : undefined;
}

function buildDryRunOutput(method, url, body) {
  return {
    dry_run: true,
    would_send: {
      method,
      url: __private.sanitizeUrlForError(url),
      write: WRITE_METHODS.has(method),
      has_body: body !== undefined,
    },
  };
}

async function rawRequest(options = {}) {
  const method = String(options.method || "").toUpperCase();
  if (!READ_METHODS.has(method) && !WRITE_METHODS.has(method)) {
    throw new UsageError("Usage: not-manage request <method> <path> [options]", {
      code: "invalid_request_method",
      hint: "Use GET, HEAD, POST, PUT, PATCH, or DELETE.",
    });
  }

  if (WRITE_METHODS.has(method) && options.write !== true && options.dryRun !== true) {
    throw new UsageError("Write methods require `--write`.", {
      code: "write_confirmation_required",
      hint: "Re-run with `--dry-run` to preview, or `--write` only when you intend to modify Clio data.",
    });
  }

  const config = await getConfig();
  const url = normalizePath(config, options.path, parseQuery(options.query));
  const body = await readBody(options.bodyFile);

  if (options.dryRun === true) {
    console.log(JSON.stringify(buildDryRunOutput(method, url, body), null, options.compact ? 0 : 2));
    return;
  }

  const tokenSet = await getTokenSet();
  const accessToken = await getValidAccessToken(config, tokenSet);
  const response = await fetch(url, {
    method,
    headers: {
      accept: "application/json",
      authorization: `Bearer ${accessToken}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = method === "HEAD" ? "" : await response.text();
  let payload = text;

  if (text) {
    try {
      payload = JSON.parse(text);
    } catch (_error) {
      payload = { body: text };
    }
  }

  const output = {
    status: response.status,
    ok: response.ok,
    data: maybeRedactPayload(payload, options, "request"),
  };

  console.log(JSON.stringify(output, null, options.compact ? 0 : 2));
}

module.exports = {
  rawRequest,
  __private: {
    buildDryRunOutput,
    parseQuery,
  },
};
