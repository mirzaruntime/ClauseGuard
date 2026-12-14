const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

module.exports = async function verifyTestRun() {
  const directory = process.env.UPLOAD_DIR;
  const marker = process.env.CLAUDEGUARD_TEST_UPLOAD_MARKER;
  if (!directory || !path.isAbsolute(directory) || !marker) {
    throw new Error('Jest must be launched through the safe test runner with a run-owned upload directory');
  }

  const details = fs.lstatSync(directory);
  const actual = fs.realpathSync(directory);
  const tempRoot = fs.realpathSync(os.tmpdir());
  if (
    !details.isDirectory() ||
    details.isSymbolicLink() ||
    path.dirname(actual) !== tempRoot ||
    !path.basename(actual).startsWith('clauseguard-phase1-uploads-')
  ) {
    throw new Error('Jest upload directory is outside the isolated per-run temporary root');
  }

  const markerPath = path.join(actual, '.codex-test-run');
  const markerDetails = fs.lstatSync(markerPath);
  if (!markerDetails.isFile() || markerDetails.isSymbolicLink()) {
    throw new Error('Jest upload directory ownership marker is invalid');
  }
  if (fs.readFileSync(markerPath, 'utf8') !== marker) {
    throw new Error('Jest upload directory ownership marker does not match this run');
  }
};
