import { readFileSync } from "fs";
import { resolve } from "path";
import { RC_RECEPTOR_LIMIT, RcReceptorDistancesSchema, RcSiteReceptorsSchema, RcSiteSettingsSchema } from "interfaces-mef-types/zod/rc/site-receptors";
import { parseRcReceptorDistances } from "../site-receptor-parser";
import { receptorDistances, siteReceptorIssues } from "../site-receptors";

const fixture = (name: string) => readFileSync(resolve(__dirname, "fixtures", name), "utf8");
const secpop = fixture("SecPop-Noah-published-site-excerpt.txt");
const points = fixture("ANCH_MIXED_CrossZone.ROU");
const grid = fixture("AERMAP_NAD27_DEM.REC");
const secpopFile = (count: number) => `${count} SPATIAL INTERVALS\nSPATIAL DISTANCES KILOMETERS\n${Array.from({ length: count }, (_, index) => String(index + 1)).join(" ")}`;
const unknownFile = "Import a SecPop site file or one AERMAP polar grid";
describe("Receptor distance file contracts", () => {
  it("reads only the 14 spatial distances of the published SecPop file, in metres", () => {
    expect(parseRcReceptorDistances(secpop)).toEqual([746, 1609.3, 2355.3, 3218.7, 8046.7, 11265.4, 16093.4, 24140.2, 32186.9, 40233.6, 48280.3, 64373.8, 80467.2, 160934.4]);
    expect(parseRcReceptorDistances("2 SPATIAL INTERVALS\n2 WIND DIRECTIONS\nSPATIAL DISTANCES KILOMETERS\n1 2\nPOPULATION\n10 20\n30 40")).toEqual([1000, 2000]);
    expect(parseRcReceptorDistances("2 spatial intervals\r\nspatial distances kilometers\r\n0.5\r\n1.5D0\r\n10 20")).toEqual([500, 1500]);
  });
  it("reads the ring distances of the real AERMAP polar grid", () => {
    expect(parseRcReceptorDistances(grid)).toEqual([100, 200, 300, 500, 1000]);
    expect(parseRcReceptorDistances("RE GRIDPOLR RING STA\nRE GRIDPOLR RING DIST 50 150.5\nRE GRIDPOLR RING END")).toEqual([50, 150.5]);
  });
  it("rejects a file that is neither a SecPop site file nor a polar grid", () => {
    expect(() => parseRcReceptorDistances(points)).toThrow(unknownFile);
    expect(() => parseRcReceptorDistances("not a site file")).toThrow(unknownFile);
    expect(() => parseRcReceptorDistances("")).toThrow(unknownFile);
  });
  it("rejects a SecPop file with other units, no interval count or too few distances", () => {
    expect(() => parseRcReceptorDistances(secpop.replace("KILOMETERS", "MILES"))).toThrow("The SecPop site file must give its spatial distances in kilometers");
    expect(() => parseRcReceptorDistances(secpop.replace("14 SPATIAL INTERVALS", ""))).toThrow("The SecPop site file must give its number of spatial intervals");
    expect(() => parseRcReceptorDistances(secpop.replace("14 SPATIAL", "1.5 SPATIAL"))).toThrow("The SecPop site file must give its number of spatial intervals");
    expect(() => parseRcReceptorDistances(secpop.replace("14 SPATIAL", "15 SPATIAL"))).toThrow("The SecPop site file must give all of its 15 spatial distances");
  });
  it("rejects a polar grid file with a second grid, no single DIST record or malformed distances", () => {
    expect(() => parseRcReceptorDistances(`${grid}\nRE GRIDPOLR POL2 STA\n`)).toThrow("Import a site file with one AERMAP polar grid");
    expect(() => parseRcReceptorDistances(grid.replace("POL1 DIST", "POL1 DISX"))).toThrow("The polar grid needs one DIST record");
    expect(() => parseRcReceptorDistances(grid.replace("POL1 GDIR", "POL1 DIST"))).toThrow("The polar grid needs one DIST record");
    expect(() => parseRcReceptorDistances("GRIDPOLR POL1 STA\nPOL1 DIST\nGRIDPOLR POL1 END")).toThrow("The site file gives no receptor distance");
    expect(() => parseRcReceptorDistances("GRIDPOLR A STA\nA DIST 5 ten")).toThrow("Invalid number in the polar grid distances.");
  });
  it("accepts at most 100 distances and only distances greater than 0", () => {
    expect(RC_RECEPTOR_LIMIT).toBe(100);
    expect(parseRcReceptorDistances(secpopFile(100))).toHaveLength(100);
    expect(() => parseRcReceptorDistances(secpopFile(101))).toThrow("A site file gives at most 100 receptor distances");
    expect(() => parseRcReceptorDistances("2 SPATIAL INTERVALS\nSPATIAL DISTANCES KILOMETERS\n0 1")).toThrow("The receptor distances in the site file must be greater than 0");
    expect(() => parseRcReceptorDistances("GRIDPOLR A STA\nA DIST -5 10")).toThrow("The receptor distances in the site file must be greater than 0");
  });
  it("asks for a distance and a receptor height", () => {
    const distance = "Enter the EAB distance or a receptor distance in Step 02.", height = "Enter the receptor height in Step 02.";
    expect(receptorDistances(undefined)).toEqual([]); expect(receptorDistances({ revision: 1, settings: {} })).toEqual([]);
    expect(receptorDistances({ revision: 1, settings: {}, distancesMetres: [80000, 425] })).toEqual([80000, 425]);
    expect(siteReceptorIssues(undefined)).toEqual([distance, height]);
    expect(siteReceptorIssues({ revision: 1, settings: {}, distancesMetres: [] })).toEqual([distance, height]);
    expect(siteReceptorIssues({ revision: 1, settings: { boundaryDistanceMetres: 425 } })).toEqual([height]);
    expect(siteReceptorIssues({ revision: 1, settings: { receptorHeightMetres: 1.5 }, distancesMetres: [] })).toEqual([distance]);
    expect(siteReceptorIssues({ revision: 1, settings: { receptorHeightMetres: 0 }, distancesMetres: [100] })).toEqual([]);
    expect(siteReceptorIssues({ revision: 1, settings: { boundaryDistanceMetres: 425, receptorHeightMetres: 1.5 } })).toEqual([]);
  });
  it("validates the typed receptor inputs and drops the keys that the schema does not name", () => {
    expect(RcSiteSettingsSchema.safeParse({ receptorHeightMetres: 0, boundaryDistanceMetres: 425 }).success).toBe(true);
    expect(RcSiteSettingsSchema.safeParse({ receptorHeightMetres: -1 }).success).toBe(false);
    expect(RcSiteSettingsSchema.safeParse({ boundaryDistanceMetres: 0 }).success).toBe(false);
    expect(RcSiteSettingsSchema.parse({ receptorHeightMetres: 1.5, other: "value" })).toEqual({ receptorHeightMetres: 1.5 });
    expect(RcReceptorDistancesSchema.safeParse([]).success).toBe(true);
    expect(RcReceptorDistancesSchema.safeParse([0]).success).toBe(false);
    expect(RcReceptorDistancesSchema.safeParse(Array.from({ length: 100 }, (_, index) => index + 1)).success).toBe(true);
    expect(RcReceptorDistancesSchema.safeParse(Array.from({ length: 101 }, (_, index) => index + 1)).success).toBe(false);
    expect(RcSiteReceptorsSchema.parse({ revision: 1, settings: { receptorHeightMetres: 1.5 }, distancesMetres: [425], other: { value: 1 } }))
      .toEqual({ revision: 1, settings: { receptorHeightMetres: 1.5 }, distancesMetres: [425] });
  });
});
