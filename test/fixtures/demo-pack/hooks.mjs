// The made-up pack's version rule: package.json keeps the version in "version", the config file in a `version:` line.
export function normalizeVersion(file, text) {
  if (file.endsWith('package.json')) return text.replace(/("version"\s*:\s*)"[^"]*"/, '$1"<version>"');
  if (/\.ya?ml$/.test(file)) return text.replace(/^(version:\s*).*$/m, '$1<version>');
  return text;
}
