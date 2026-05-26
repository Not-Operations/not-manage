const { RESOURCE_ORDER, getResourceMetadata } = require("./resource-metadata");
const { version } = require("../package.json");

const SCHEMA_VERSION = 1;

function buildGlobalCommands() {
  return [
    {
      name: "setup",
      use: "not-manage setup",
      description: "Run guided setup and OAuth login.",
    },
    {
      name: "doctor",
      use: "not-manage doctor [--json] [--fail-on warn|error]",
      description: "Report local configuration, auth, and Clio connectivity status.",
      readOnly: true,
    },
    {
      name: "agent-context",
      use: "not-manage agent-context [--json]",
      description: "Emit this machine-readable command and resource catalog.",
      readOnly: true,
    },
    {
      name: "auth",
      use: "not-manage auth <setup|login|status|revoke>",
      description: "Manage local OAuth configuration and token state.",
    },
    {
      name: "whoami",
      use: "not-manage whoami [--json]",
      description: "Call Clio's current-user endpoint.",
      readOnly: true,
    },
    {
      name: "request",
      use: "not-manage request <method> <path> [--query k=v] [--write] [--dry-run] [--json]",
      description: "Raw API escape hatch that reuses saved auth and redaction.",
    },
  ];
}

function buildResourceCommand(command) {
  const metadata = getResourceMetadata(command);
  const subcommands = ["list", "get"]
    .filter((subcommand) => metadata.capabilities[subcommand].enabled)
    .map((subcommand) => ({
      name: subcommand,
      use:
        subcommand === "get"
          ? `not-manage ${command} get <id> [options]`
          : `not-manage ${command} list [options]`,
      description: metadata.help[subcommand],
      readOnly: true,
      requiredOptions: metadata.capabilities[subcommand].requiredOptions || [],
      options: Object.values(metadata.optionSchema?.[subcommand] || {})
        .filter((option) => option.positional === undefined)
        .map((option) => ({
          name: `--${option.option}`,
          kind: option.kind || "string",
        }))
        .concat(
          [
            { name: "--options-file", kind: "string" },
            subcommand === "get" ? { name: "--ids-file", kind: "string" } : null,
            subcommand === "get" ? { name: "--stdin", kind: "flag" } : null,
          ].filter(Boolean)
        ),
    }));

  return {
    name: command,
    aliases: metadata.aliases,
    subcommands,
  };
}

async function agentContext(options = {}) {
  const payload = {
    schemaVersion: SCHEMA_VERSION,
    cli: {
      name: "not-manage",
      version,
      description: "Unofficial command-line tool for Clio Manage integrations.",
    },
    defaults: {
      dataCommandsRedacted: true,
      agentFlagImplies: ["--json", "--compact", "--no-input", "--no-color", "--yes"],
    },
    auth: {
      mode: "oauth2_loopback",
      credentialStorage: "os_keychain",
      tokenStorage: "os_keychain",
    },
    globalOptions: [
      "--agent",
      "--json",
      "--compact",
      "--no-input",
      "--no-color",
      "--yes",
      "--force",
      "--redacted",
      "--unredacted",
    ],
    commands: buildGlobalCommands(),
    resources: RESOURCE_ORDER.map(buildResourceCommand),
  };

  console.log(JSON.stringify(payload, null, options.compact ? 0 : 2));
}

module.exports = {
  agentContext,
  __private: {
    buildResourceCommand,
  },
};
