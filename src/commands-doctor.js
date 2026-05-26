const { fetchWhoAmI, getValidAccessToken } = require("./clio-api");
const { CliError, UsageError } = require("./cli-errors");
const { findConfig, getTokenSet } = require("./store");
const { version } = require("../package.json");

const SAFE_READ_COMMAND = "not-manage users list --limit 1 --json";

function maskEmail(email) {
  const text = String(email || "");
  const atIndex = text.indexOf("@");
  if (atIndex <= 1) {
    return text ? "[redacted email]" : null;
  }

  return `${text[0]}****${text.slice(atIndex)}`;
}

function tokenState(tokenSet) {
  if (!tokenSet || !tokenSet.accessToken) {
    return {
      loggedIn: false,
      status: "missing",
    };
  }

  const now = Math.floor(Date.now() / 1000);
  const expiresAt = tokenSet.expiresAt || null;
  const expiresSoon = expiresAt ? expiresAt <= now + 60 : false;

  return {
    loggedIn: true,
    source: tokenSet.source || "unknown",
    status: expiresSoon ? "expires_soon" : "present",
    expiresAt,
  };
}

function configState(config) {
  if (!config) {
    return {
      configured: false,
      status: "missing",
    };
  }

  return {
    configured: true,
    source: config.source,
    region: config.region,
    regionLabel: config.regionLabel,
    host: config.host,
    redirectUri: config.redirectUri,
    status: "present",
  };
}

function severity(report) {
  if (report.errors.length > 0) {
    return "error";
  }
  if (report.warnings.length > 0) {
    return "warn";
  }
  return "ok";
}

function maybeFail(report, failOn) {
  if (!failOn) {
    return;
  }

  if (!["warn", "error"].includes(failOn)) {
    throw new UsageError("`--fail-on` must be `warn` or `error`.", {
      code: "invalid_fail_on",
      hint: "not-manage doctor --help",
    });
  }

  const status = severity(report);
  const shouldFail = failOn === "warn" ? status !== "ok" : status === "error";
  if (!shouldFail) {
    return;
  }

  throw new CliError(`Doctor found ${status === "warn" ? "warnings" : "errors"}.`, {
    code: `doctor_${status}`,
    details: {
      status,
      warnings: report.warnings,
      errors: report.errors,
    },
  });
}

function printHuman(report) {
  console.log(`not-manage v${report.version}`);
  console.log(`Status: ${report.status}`);
  console.log(`Config: ${report.config.status}`);
  if (report.config.configured) {
    console.log(`Region: ${report.config.region} (${report.config.regionLabel})`);
    console.log(`Host: ${report.config.host}`);
    console.log(`Redirect URI: ${report.config.redirectUri}`);
  }
  console.log(`Auth: ${report.auth.status}`);
  if (report.api.status) {
    console.log(`API: ${report.api.status}`);
  }
  report.warnings.forEach((warning) => console.log(`Warning: ${warning}`));
  report.errors.forEach((error) => console.log(`Error: ${error}`));
  report.suggestions.forEach((suggestion) => console.log(`Suggestion: ${suggestion}`));
}

async function doctor(options = {}) {
  const warnings = [];
  const errors = [];
  const suggestions = [];
  const config = await findConfig();
  const configReport = configState(config);
  const tokenSet = await getTokenSet();
  const authReport = tokenState(tokenSet);
  const apiReport = {};

  if (!config) {
    warnings.push("Clio app credentials are not configured.");
    suggestions.push("Run `not-manage auth setup`.");
  }

  if (config && !authReport.loggedIn) {
    warnings.push("No local OAuth token was found.");
    suggestions.push("Run `not-manage auth login`.");
  }

  if (config && authReport.loggedIn) {
    try {
      const accessToken = await getValidAccessToken(config, tokenSet);
      const payload = await fetchWhoAmI(config, accessToken);
      const user = payload?.data || payload;
      apiReport.status = "reachable";
      apiReport.user = {
        id: user?.id || null,
        name: user?.name || null,
        email: maskEmail(user?.email),
      };
      suggestions.push(`Run \`${SAFE_READ_COMMAND}\` to verify a resource read.`);
    } catch (error) {
      apiReport.status = "failed";
      errors.push(error.message);
      suggestions.push("Run `not-manage auth login` if the token is expired or revoked.");
    }
  }

  const report = {
    version,
    status: "ok",
    config: configReport,
    auth: authReport,
    api: apiReport,
    warnings,
    errors,
    suggestions,
  };
  report.status = severity(report);

  if (options.json) {
    console.log(JSON.stringify(report, null, options.compact ? 0 : 2));
  } else {
    printHuman(report);
  }

  maybeFail(report, options.failOn);
}

module.exports = {
  doctor,
  __private: {
    severity,
  },
};
