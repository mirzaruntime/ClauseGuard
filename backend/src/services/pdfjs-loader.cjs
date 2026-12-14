'use strict';

const { pathToFileURL } = require('node:url');

let modulePromise;

/** Load PDF.js from the Node module loader, outside Jest's per-file VM. */
function load(entry) {
  if (!modulePromise) {
    modulePromise = import(pathToFileURL(entry).href).catch((error) => {
      modulePromise = undefined;
      throw error;
    });
  }
  return modulePromise;
}

module.exports = { load };
