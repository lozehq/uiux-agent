import { readFileSync } from "node:fs";
import type { ReactPreviewFixture } from "./preview-fixtures.js";

const countryMap = readFileSync(new URL("../assets/webgl/ne-110m-20191107/ne_110m_admin_0_countries.geojson", import.meta.url), "utf8");

/** Original WebGL components with explicit host dimensions and real local resources. */
export const webglPreviewFixtures: Readonly<Record<string, ReactPreviewFixture>> = {
  "aceternity/globe": {
    exportName: "World",
    // The upstream alpha tag is not a stable runtime pin. Only this preview uses the reviewed local graph.
    dependencies: { three: "0.180.0", "@react-three/fiber": "9.8.2", "@react-three/drei": "10.7.7", "three-globe": "2.45.7" },
    files: [{ path: "data/globe.json", content: countryMap }],
    props: {
      globeConfig: {
        pointSize: 1, globeColor: "#16345b", emissive: "#16345b", emissiveIntensity: 0.1,
        shininess: 0.9, showAtmosphere: true, atmosphereColor: "#8ed1fc", atmosphereAltitude: 0.1,
        polygonColor: "#d7efff", ambientLight: "#ffffff", directionalLeftLight: "#ffffff",
        directionalTopLight: "#ffffff", pointLight: "#ffffff", arcTime: 2000, arcLength: 0.9,
        rings: 1, maxRings: 3, autoRotate: true, autoRotateSpeed: 1,
      },
      data: [
        { order: 1, startLat: 51.5072, startLng: -0.1276, endLat: 40.7128, endLng: -74.006, arcAlt: 0.25, color: "#38bdf8" },
        { order: 2, startLat: 35.6762, startLng: 139.6503, endLat: 1.3521, endLng: 103.8198, arcAlt: 0.2, color: "#a78bfa" },
        { order: 3, startLat: -33.8688, startLng: 151.2093, endLat: 37.7749, endLng: -122.4194, arcAlt: 0.3, color: "#34d399" },
      ],
    },
    render: `<section className="w-full min-w-0" style={{ maxWidth: 960 }}>
      <p className="mb-3 text-xs text-muted-foreground">Native Globe · Natural Earth map · sample routes</p>
      <div style={{ height: "min(72dvh, 640px)", background: "#071422", borderRadius: 16, overflow: "hidden" }}><Component {...props} /></div>
    </section>`,
  },
};
