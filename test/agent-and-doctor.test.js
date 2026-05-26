const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const assert = require("node:assert/strict");

const { captureConsole, loadWithMocks } = require("./helpers/module-test-utils");
const { parseIdsText } = require("../src/agent-input");
const { maybeCompactPayload } = require("../src/compact-output");

const ROOT = path.resolve(__dirname, "..");

test("compact output keeps high-signal fields and trims noisy nested fields", () => {
  const compacted = maybeCompactPayload(
    {
      data: [
        {
          id: 1,
          name: "Matter A",
          secret_note: "omit me",
          client: {
            id: 2,
            name: "Client A",
            primary_phone_number: "omit me too",
          },
        },
      ],
      meta: {
        paging: {
          next: "cursor",
        },
      },
    },
    { compact: true }
  );

  assert.deepStrictEqual(compacted, {
    data: [
      {
        id: 1,
        name: "Matter A",
        client: {
          id: 2,
          name: "Client A",
        },
      },
    ],
  });
});

test("agent-context emits machine-readable command metadata", async () => {
  const { agentContext } = require("../src/commands-agent-context");
  const { logs } = await captureConsole(() => agentContext({ compact: true }));
  const payload = JSON.parse(logs.join(""));

  assert.equal(payload.cli.name, "not-manage");
  assert.ok(payload.defaults.agentFlagImplies.includes("--compact"));
  assert.ok(payload.globalOptions.includes("--force"));
  assert.ok(payload.commands.some((command) => command.name === "agent-context"));
  assert.match(
    payload.commands.find((command) => command.name === "request").use,
    /--write.*--dry-run/
  );
  assert.ok(payload.resources.some((resource) => resource.name === "contacts"));
});

test("missing resource id is a structured JSON usage error in agent mode", () => {
  const result = spawnSync(
    process.execPath,
    [path.join(ROOT, "bin/not-manage.js"), "--agent", "contacts", "get"],
    { encoding: "utf8" }
  );

  assert.equal(result.status, 2);
  const payload = JSON.parse(result.stderr.trim());
  assert.equal(payload.error.code, "missing_resource_id");
  assert.equal(payload.error.category, "usage");
  assert.equal(payload.error.exit_code, 2);
});

test("auth setup validation is a structured JSON usage error in agent mode", () => {
  const result = spawnSync(
    process.execPath,
    [path.join(ROOT, "bin/not-manage.js"), "--agent", "auth", "setup"],
    { encoding: "utf8" }
  );

  assert.equal(result.status, 2);
  const payload = JSON.parse(result.stderr.trim());
  assert.equal(payload.error.code, "missing_interactive_setup_flag");
  assert.equal(payload.error.category, "usage");
  assert.deepStrictEqual(payload.error.details.missing_flags, ["--confirm-confidentiality"]);
});

test("request dry-run validates and prints a plan without fetching a token", async () => {
  const { module, restore } = loadWithMocks(path.join(ROOT, "src/commands-request.js"), {
    "./store": {
      getConfig: async () => ({
        host: "app.clio.com",
      }),
      getTokenSet: async () => {
        throw new Error("dry-run should not read tokens");
      },
    },
    "./clio-api": {
      ...require("../src/clio-api"),
      getValidAccessToken: async () => {
        throw new Error("dry-run should not fetch tokens");
      },
    },
  });

  try {
    const { logs } = await captureConsole(() =>
      module.rawRequest({
        method: "post",
        path: "/api/v4/activities.json",
        dryRun: true,
        compact: true,
      })
    );
    const payload = JSON.parse(logs.join(""));

    assert.equal(payload.dry_run, true);
    assert.equal(payload.would_send.method, "POST");
    assert.equal(payload.would_send.write, true);
    assert.equal(payload.would_send.has_body, false);
  } finally {
    restore();
  }
});

test("agent ID input accepts newline, comma, and JSON object shapes", () => {
  assert.deepStrictEqual(parseIdsText("123\n456,789\n123"), ["123", "456", "789"]);
  assert.deepStrictEqual(parseIdsText('[{"id": "123"}, {"id": 456}]'), ["123", "456"]);
});

test("resource get can read multiple IDs from an ids file", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "not-manage-agent-"));
  const idsPath = path.join(tempDir, "ids.json");
  await fs.writeFile(idsPath, JSON.stringify([{ id: "123" }, { id: "456" }]));
  const fetchedIds = [];
  const { module, restore } = loadWithMocks(path.join(ROOT, "src/resource-command-runner.js"), {
    "./clio-api": {
      fetchResourceById: async (_config, _accessToken, _apiPath, id) => {
        fetchedIds.push(id);
        return { data: { id, name: `Contact ${id}` } };
      },
      fetchResourcePage: async () => ({ data: [] }),
      getValidAccessToken: async () => "fresh-token",
    },
    "./store": {
      getConfig: async () => ({ host: "app.clio.com" }),
      getTokenSet: async () => ({ accessToken: "stored-token" }),
    },
  });

  try {
    const command = module.createGetCommand({
      apiPath: "contacts",
      defaultFields: "id,name",
      printItem: () => {},
      redactionResourceType: "contacts",
      usage: "Usage: not-manage contacts get <id> [--fields ...] [--json]",
    });
    const { logs } = await captureConsole(() =>
      command({ idsFile: idsPath, json: true, redacted: false })
    );
    const payload = JSON.parse(logs.join(""));

    assert.deepStrictEqual(fetchedIds, ["123", "456"]);
    assert.deepStrictEqual(payload.meta, {
      requested_count: 2,
      returned_count: 2,
    });
    assert.deepStrictEqual(payload.data.map((item) => item.id), ["123", "456"]);
  } finally {
    restore();
    await fs.rm(tempDir, { force: true, recursive: true });
  }
});

test("auth setup preserves tokens when saved config is unchanged", async () => {
  let clearCalls = 0;
  const savedConfig = {
    source: "keychain",
    region: "us",
    regionLabel: "United States",
    host: "app.clio.com",
    clientId: "client-id",
    clientSecret: "client-secret",
    redirectUri: "http://127.0.0.1:51372/callback",
  };
  const { module, restore } = loadWithMocks(path.join(ROOT, "src/commands-auth.js"), {
    "./store": {
      clearTokenSet: async () => {
        clearCalls += 1;
      },
      findConfig: async () => savedConfig,
      getConfig: async () => savedConfig,
      getTokenSet: async () => null,
      normalizeRegion: (value) => value,
      parseRedirectUri: (value) => value,
      saveConfig: async () => savedConfig,
      saveTokenSet: async () => null,
    },
  });

  try {
    await captureConsole(() =>
      module.authSetup({
        confirmConfidentiality: true,
        clientId: "client-id",
        clientSecret: "client-secret",
        openBrowser: false,
        redirectUri: "http://127.0.0.1:51372/callback",
        region: "us",
        skipNextStepHint: true,
      })
    );

    assert.equal(clearCalls, 0);
  } finally {
    restore();
  }
});

test("doctor reports missing local setup without throwing by default", async () => {
  const { module, restore } = loadWithMocks(path.join(ROOT, "src/commands-doctor.js"), {
    "./store": {
      findConfig: async () => null,
      getTokenSet: async () => null,
    },
    "./clio-api": {
      fetchWhoAmI: async () => {
        throw new Error("should not call API without config");
      },
      getValidAccessToken: async () => "token",
    },
  });

  try {
    const { logs } = await captureConsole(() => module.doctor({ json: true, compact: true }));
    const payload = JSON.parse(logs.join(""));

    assert.equal(payload.status, "warn");
    assert.equal(payload.config.configured, false);
    assert.ok(payload.suggestions.includes("Run `not-manage auth setup`."));
  } finally {
    restore();
  }
});
