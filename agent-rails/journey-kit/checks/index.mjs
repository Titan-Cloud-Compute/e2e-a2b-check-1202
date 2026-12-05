// End-check registry (journey spec R3): one plug-in file per kind, loaded by file name.
// aiReply and integrationConnected arrive with A7; until then they are refused, never skipped.
import * as endsOnPage from './endsOnPage.mjs';
import * as textVisible from './textVisible.mjs';
import * as apiResult from './apiResult.mjs';
import * as fileDownloaded from './fileDownloaded.mjs';
import * as fileUploaded from './fileUploaded.mjs';

const PLUGINS = Object.fromEntries([endsOnPage, textVisible, apiResult, fileDownloaded, fileUploaded].map((m) => [m.kind, m]));
const LATER = { aiReply: 'A7', integrationConnected: 'A7' };

export function checkFor(kind) {
  if (PLUGINS[kind]) return PLUGINS[kind];
  if (LATER[kind]) throw new Error(`end check "${kind}" is not available yet (journey-kit ${LATER[kind]}); remove it or wait for that release`);
  throw new Error(`unknown end check "${kind}"; known: ${Object.keys(PLUGINS).join(', ')}`);
}

export const KNOWN_CHECKS = Object.keys(PLUGINS);
