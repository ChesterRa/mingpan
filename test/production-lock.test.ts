import { describe, expect, it } from "vitest";
import { productionPackages } from "../scripts/production-lock.mjs";

const peer = {
  peerDependencies: { compiler: "^1" },
  peerDependenciesMeta: { compiler: { optional: true } },
};
const lock = {
  "": { devDependencies: { compiler: "1" }, dependencies: { runtime: "1" } },
  "node_modules/runtime": peer,
  "node_modules/compiler": { devOptional: true },
  "node_modules/tests": { dev: true, dependencies: { compiler: "1" } },
};

describe("production package check", () => {
  it("drops a dev tool left with only optional peer references", () => {
    expect(Object.keys(productionPackages(lock))).toEqual(["", "node_modules/runtime"]);
  });

  it("keeps devOptional packages that are not root dev tools", () => {
    const packages = { ...lock, "": { dependencies: { runtime: "1" } } };
    expect(productionPackages(packages)).toHaveProperty("node_modules/compiler");
  });

  it.each(["dependencies", "optionalDependencies", "peerDependencies"])(
    "keeps a tool also referenced by %s", (field) => {
      const packages = { ...lock, "node_modules/runtime/node_modules/other": { [field]: { compiler: "1" } } };
      expect(productionPackages(packages)).toHaveProperty("node_modules/compiler");
    },
  );

  it("does not infer optional peers from devOptional alone", () => {
    expect(productionPackages({ ...lock, "node_modules/runtime": {} })).toHaveProperty("node_modules/compiler");
    expect(productionPackages({ ...lock, "node_modules/compiler": {} })).toHaveProperty("node_modules/compiler");
  });
});
