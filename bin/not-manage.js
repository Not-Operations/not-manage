#!/usr/bin/env node

const { run } = require("../src/cli");
const { CliError, reportError } = require("../src/cli-errors");

const args = process.argv.slice(2);
const jsonMode = args.includes("--agent") ||
  args.includes("--json") ||
  args.some((arg) => arg === "--json=true" || arg === "--agent=true");

run(args).catch((error) => {
  if (error instanceof CliError) {
    const exitCode = reportError(error, { json: jsonMode });
    process.exit(exitCode);
    return;
  }

  const message = error && error.message ? error.message : "Error: command failed.";
  console.error(message);
  process.exit(1);
});
