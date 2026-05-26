const { activitiesGet, activitiesList } = require("./commands-activities");
const { practiceAreasGet, practiceAreasList } = require("./commands-practice-areas");
const {
  createDetailPrinter,
  createListPrinter,
} = require("./resource-display");
const { buildListQueryFromResource } = require("./resource-query-builder");
const { createGetCommand, createListCommand } = require("./resource-command-runner");
const { getResourceMetadata } = require("./resource-metadata");

const RESOURCE_HANDLERS = {
  activities: {
    get: activitiesGet,
    list: activitiesList,
  },
  "practice-areas": {
    get: practiceAreasGet,
    list: practiceAreasList,
  },
};

const GENERIC_HANDLER_CACHE = new Map();

function createGenericHandlers(resourceMetadata) {
  if (!resourceMetadata) {
    return null;
  }

  const cached = GENERIC_HANDLER_CACHE.get(resourceMetadata.handlerKey);
  if (cached) {
    return cached;
  }

  const displayMetadata =
    resourceMetadata.display
      ? resourceMetadata
      : getResourceMetadata(resourceMetadata.handlerKey);
  if (!displayMetadata?.display) {
    return null;
  }

  const handlers = {};

  if (resourceMetadata.capabilities.list.enabled && displayMetadata.display.list) {
    const printList = createListPrinter(displayMetadata.display.list);
    handlers.list = createListCommand({
      apiPath: resourceMetadata.apiPath,
      buildQuery: (options) =>
        buildListQueryFromResource(resourceMetadata, options, resourceMetadata.listQuery),
      formatRow: displayMetadata.display.list.formatRow,
      pluralLabel: resourceMetadata.summaryLabels.plural,
      printList,
      redactionResourceType: resourceMetadata.redaction.resourceType,
      singularLabel: resourceMetadata.summaryLabels.singular,
    });
  }

  if (resourceMetadata.capabilities.get.enabled && displayMetadata.display.get) {
    const printItem = createDetailPrinter(displayMetadata.display.get);
    handlers.get = createGetCommand({
      apiPath: resourceMetadata.apiPath,
      defaultFields: resourceMetadata.defaultFields.get,
      printItem,
      redactionResourceType: resourceMetadata.redaction.resourceType,
      usage: `Usage: not-manage ${resourceMetadata.handlerKey} get <id> [--fields ...] [--json]`,
    });
  }

  GENERIC_HANDLER_CACHE.set(resourceMetadata.handlerKey, handlers);
  return handlers;
}

function getResourceHandler(resourceMetadata, subcommand) {
  if (!resourceMetadata) {
    return null;
  }

  const explicitHandler = RESOURCE_HANDLERS[resourceMetadata.handlerKey]?.[subcommand];
  if (explicitHandler) {
    return explicitHandler;
  }

  const genericHandlers = createGenericHandlers(resourceMetadata);
  return genericHandlers?.[subcommand] || null;
}

module.exports = {
  RESOURCE_HANDLERS,
  getResourceHandler,
};
