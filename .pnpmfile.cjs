module.exports = {
  hooks: {
    readPackage(pkg) {
      if (pkg.name === "@animate-ui/react" && pkg.version === "2.4.6") {
        // Studio keeps Motion 12; this reviewed runtime requires its own Motion 14 graph.
        pkg.dependencies = { ...pkg.dependencies, motion: "14.14.0" };
        delete pkg.peerDependencies.motion;
      }
      return pkg;
    },
  },
};
