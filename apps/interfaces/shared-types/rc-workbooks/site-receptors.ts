import type { RcSiteReceptors } from "interfaces-mef-types/rc/site-receptors";

export const receptorDistances = (site: RcSiteReceptors | undefined): number[] => site?.distancesMetres ?? [];
export function siteReceptorIssues(site: RcSiteReceptors | undefined): string[] {
  const issues: string[] = [];
  if (site?.settings.boundaryDistanceMetres === undefined && receptorDistances(site).length === 0) issues.push("Enter the EAB distance or a receptor distance in Step 02.");
  if (site?.settings.receptorHeightMetres === undefined) issues.push("Enter the receptor height in Step 02.");
  return issues;
}
