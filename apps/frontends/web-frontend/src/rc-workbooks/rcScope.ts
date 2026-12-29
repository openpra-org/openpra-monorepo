import type {
  RadiologicalConsequenceAnalysis,
  RcEvaluationSubElement,
} from "interfaces-mef-types/rc/radiological-consequence-analysis";
import { receptorDistances } from "interfaces-shared-types/rc-workbooks/site-receptors";
import { weatherModel, weatherTrialCount } from "interfaces-shared-types/rc-workbooks/weather";
import { weatherTreatmentNames } from "interfaces-shared-types/rc-workbooks/weather-trials";
import { decayModeNames, decayModes, groupVelocityCount, transportCategory, transportSettings } from "interfaces-shared-types/rc-workbooks/transport";

export const RC_SCOPE_ASPECTS = [
  { subElement: "RCPA", label: "Receptors", step: "02" },
  { subElement: "RCME", label: "Meteorology", step: "03" },
  { subElement: "RCAD", label: "Atmospheric dispersion", step: "04" },
  { subElement: "RCQ", label: "Consequence quantification", step: "05" },
] as const satisfies readonly { subElement: RcEvaluationSubElement; label: string; step: string }[];

function count(value: number, singular: string, plural = `${singular}s`): string {
  return `${value} ${value === 1 ? singular : plural}`;
}

export function rcScopeTreatment(rc: RadiologicalConsequenceAnalysis, aspect: RcEvaluationSubElement): string {
  const parts: string[] = [];
  switch (aspect) {
    case "RCPA": {
      const site = rc.protectiveActionParameters.siteAndReceptors;
      const receptors = receptorDistances(site).length;
      if (receptors) parts.push(count(receptors, "receptor"));
      if (site?.settings.boundaryDistanceMetres !== undefined) parts.push(`EAB distance ${site.settings.boundaryDistanceMetres} m`);
      break;
    }
    case "RCME": {
      const weather = rc.meteorologicalData.weatherInputs, trials = weatherTrialCount(weather);
      if (trials) parts.push(`${count(trials, "weather trial")} · ${weatherTreatmentNames[weatherModel(weather).mode]}`);
      break;
    }
    case "RCAD": {
      const inputs = rc.atmosphericTransportAndDispersion.transportInputs;
      const categories = rc.releaseCategoryToConsequence.releaseCategoryInputs;
      const settingsOf = (categoryId: string) => transportSettings(transportCategory(inputs, categoryId));
      const velocities = categories.reduce((total, category) => {
        const source = category.sourceTerm?.values;
        return source === undefined ? total : total + groupVelocityCount(source, settingsOf(category.releaseCategory));
      }, 0);
      if (velocities) parts.push(count(velocities, "deposition velocity", "deposition velocities"));
      const used = decayModes.filter((mode) => categories.some((category) => settingsOf(category.releaseCategory).decayMode === mode));
      if (used.length) parts.push(used.map((mode) => decayModeNames[mode]).join(", "));
      break;
    }
    case "RCQ": {
      const quantification = rc.consequenceQuantification;
      const results = new Set((quantification.caseRecords?.results ?? []).map((result) => `${result.categoryId}/${result.metricId}`)).size;
      if (results) parts.push(count(results, "result of record", "results of record"));
      if (quantification.eventSequenceConsequences.length) parts.push(count(quantification.eventSequenceConsequences.length, "event sequence family", "event sequence families"));
      break;
    }
  }
  return parts.join(" · ");
}
