// In a v3 lockfile npm marks a dev dependency also reachable by an optional edge as
// devOptional, not dev. After removing the root devDependencies, an optional
// peer alone does not install it. A regular optionalDependency still can.
//
// Only omit unambiguous root dev tools. Check every non-dev entry, even
// nested packages: a same-name hard dependency keeps the check conservative.
function isDevToolWithOnlyOptionalPeers(path, entry, packages) {
  if (!entry.devOptional) return false;
  const name = path.slice("node_modules/".length);
  if (!Object.hasOwn(packages[""].devDependencies ?? {}, name)) return false;

  let hasOptionalPeer = false;
  for (const parent of Object.values(packages)) {
    if (parent.dev) continue;
    if (Object.hasOwn(parent.dependencies ?? {}, name) ||
        Object.hasOwn(parent.optionalDependencies ?? {}, name)) return false;
    if (!Object.hasOwn(parent.peerDependencies ?? {}, name)) continue;
    if (parent.peerDependenciesMeta?.[name]?.optional !== true) return false;
    hasOptionalPeer = true;
  }
  return hasOptionalPeer;
}

export function productionPackages(packages) {
  return Object.fromEntries(Object.entries(packages).filter(([path, entry]) =>
    !entry.dev && !isDevToolWithOnlyOptionalPeers(path, entry, packages)
  ));
}
