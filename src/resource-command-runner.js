const {
  fetchResourceById,
  fetchResourcePage,
  getValidAccessToken,
} = require("./clio-api");
const { readIdsInput } = require("./agent-input");
const { fetchPages } = require("./resource-utils");
const { maybeCompactPayload } = require("./compact-output");
const { UsageError } = require("./cli-errors");
const { maybeRedactData, maybeRedactPayload } = require("./redaction");
const { getConfig, getTokenSet } = require("./store");

async function getAuthContext() {
  const config = await getConfig();
  const tokenSet = await getTokenSet();
  const accessToken = await getValidAccessToken(config, tokenSet);
  return { accessToken, config };
}

function buildListJsonEnvelope(result, data, extraMeta = {}) {
  return {
    data,
    meta: {
      next_page_url: result.nextPageUrl || null,
      pages_fetched: result.pagesFetched,
      returned_count: data.length,
      ...extraMeta,
    },
  };
}

function buildSummaryMessage(count, pagesFetched, singularLabel, pluralLabel) {
  const label = count === 1 ? singularLabel : pluralLabel;
  return `Returned ${count} ${label} across ${pagesFetched} page${pagesFetched === 1 ? "" : "s"}.`;
}

async function fetchDefaultListResult({ accessToken, apiPath, config, options, query }) {
  return fetchPages(
    (pageQuery, nextPageUrl) =>
      fetchResourcePage(config, accessToken, apiPath, pageQuery, nextPageUrl),
    query,
    Boolean(options.all)
  );
}

async function fetchDefaultItemPayload({ accessToken, apiPath, config, id, query }) {
  return fetchResourceById(config, accessToken, apiPath, id, query);
}

function buildGetJsonEnvelope(items, requestedCount) {
  return {
    data: items,
    meta: {
      requested_count: requestedCount,
      returned_count: items.length,
    },
  };
}

function createListCommand(commandConfig) {
  const {
    apiPath,
    buildJsonMeta,
    buildListPrintOptions,
    buildQuery,
    fetchListResult = fetchDefaultListResult,
    formatRow,
    pluralLabel,
    printList,
    printSummary,
    redactionResourceType,
    singularLabel,
  } = commandConfig;

  return async function listCommand(options = {}) {
    const query = buildQuery(options);
    const { accessToken, config } = await getAuthContext();
    const result = await fetchListResult({
      accessToken,
      apiPath,
      config,
      options,
      query,
    });
    const data = maybeCompactPayload(
      maybeRedactData(result.data, options, redactionResourceType),
      options
    );

    if (options.json) {
      const jsonMeta = buildJsonMeta ? buildJsonMeta({ data, options, result }) : {};
      console.log(JSON.stringify(buildListJsonEnvelope(result, data, jsonMeta), null, 2));
      return;
    }

    const rows = data.map(formatRow);
    const printOptions = buildListPrintOptions
      ? buildListPrintOptions({ options, result })
      : { all: Boolean(options.all), nextPageUrl: result.nextPageUrl };

    printList(rows, printOptions);
    console.log("");

    if (printSummary) {
      printSummary({ options, result, rows });
      return;
    }

    console.log(buildSummaryMessage(rows.length, result.pagesFetched, singularLabel, pluralLabel));
  };
}

function createGetCommand(commandConfig) {
  const {
    apiPath,
    defaultFields,
    fetchItemPayload = fetchDefaultItemPayload,
    printItem,
    redactionResourceType,
    usage,
  } = commandConfig;

  return async function getCommand(options = {}) {
    if (!options.id && !options.idsFile) {
      throw new UsageError(usage, {
        code: "missing_resource_id",
        hint: usage.replace(/^Usage:\s*/, ""),
        details: { missing: ["id"] },
      });
    }

    const { accessToken, config } = await getAuthContext();

    if (options.idsFile) {
      if (options.id) {
        throw new UsageError("Pass either an ID argument or `--ids-file`, not both.", {
          code: "conflicting_id_inputs",
          hint: "Use `not-manage <resource> get <id>` or `not-manage <resource> get --ids-file ids.txt --json`.",
        });
      }
      if (!options.json) {
        throw new UsageError("Bulk `get` from `--ids-file` requires `--json`.", {
          code: "json_required_for_bulk_get",
          hint: "Re-run with `--json` or `--agent`.",
        });
      }

      const ids = await readIdsInput(options.idsFile);
      if (ids.length === 0) {
        throw new UsageError("Bulk `get` did not receive any IDs.", {
          code: "missing_resource_id",
          hint: "Provide one ID per line, a JSON array of IDs, or objects with an `id` field.",
          details: { missing: ["id"] },
        });
      }

      const items = [];
      for (const id of ids) {
        const payload = await fetchItemPayload({
          accessToken,
          apiPath,
          config,
          id,
          options,
          query: {
            fields: options.fields || defaultFields,
          },
        });
        const redactedPayload = maybeCompactPayload(
          maybeRedactPayload(payload, options, redactionResourceType),
          options
        );
        items.push(redactedPayload?.data ?? redactedPayload);
      }

      console.log(JSON.stringify(buildGetJsonEnvelope(items, ids.length), null, options.compact ? 0 : 2));
      return;
    }

    const payload = await fetchItemPayload({
      accessToken,
      apiPath,
      config,
      id: options.id,
      options,
      query: {
        fields: options.fields || defaultFields,
      },
    });
    const redactedPayload = maybeCompactPayload(
      maybeRedactPayload(payload, options, redactionResourceType),
      options
    );

    if (options.json) {
      console.log(JSON.stringify(redactedPayload, null, 2));
      return;
    }

    printItem(redactedPayload?.data || {});
  };
}

module.exports = {
  buildGetJsonEnvelope,
  buildListJsonEnvelope,
  buildSummaryMessage,
  createGetCommand,
  createListCommand,
  fetchDefaultItemPayload,
  fetchDefaultListResult,
  getAuthContext,
};
