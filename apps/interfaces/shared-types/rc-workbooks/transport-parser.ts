import type { RcDepositionData } from "interfaces-mef-types/rc/transport";
import { RcDepositionDataSchema } from "interfaces-mef-types/zod/rc/transport";
import { rcCards, rcNumber } from "./source-term-parser";

export function parseRcDeposition(raw: string): RcDepositionData {
  const cards = rcCards(raw), list = (prefix: string) => [...cards].filter(([k]) => new RegExp(`^${prefix}\\d{3}$`).test(k)).sort(([a], [b]) => a.localeCompare(b));
  const values = (text: string | undefined, label: string) => (text?.trim().split(/\s+/) ?? []).map(n => rcNumber(n, label));
  const count = rcNumber(cards.get("DDNPSGRP001"), "DDNPSGRP001");
  const bins = list("DDVDEPOS");
  const velocities = bins.flatMap(([key, value]) => values(value, key));
  if (count !== velocities.length || !Number.isInteger(count) || count < 1 || count > 20) throw new Error("Check the particle-size bin count and deposition velocities");
  // Vectors may occupy one card or sequential cards. Gaps cannot identify the intended bin order.
  if (bins.some(([key], i) => Number(key.slice(-3)) !== i + 1)) throw new Error("Deposition velocity cards must have consecutive indices");
  const groupCards = list("ISGRPNAM");
  const declared = cards.get("ISMAXGRP001");
  if (declared !== undefined && rcNumber(declared, "ISMAXGRP001") !== groupCards.length) throw new Error("Deposition chemical-group count does not match the file");
  const groups = groupCards.map(([key, text]) => {
    const suffix = key.slice(-3), bits = cards.get(`ISDEPFLA${suffix}`)?.trim().split(/\s+/);
    if (bits && (bits.length !== 2 || bits.some(b => !/^\.(TRUE|FALSE)\.$/i.test(b)))) throw new Error("Check the wet/dry deposition flags");
    return { id: Number(suffix), name: text.trim().split(/\s+/)[0], fractions: values(cards.get(`RDPSDIST${suffix}`), `RDPSDIST${suffix}`),
      wet: bits ? /TRUE/i.test(bits[0]) : undefined, dry: bits ? /TRUE/i.test(bits[1]) : undefined };
  });
  if (list("RDPSDIST").some(([key]) => !groups.some(g => g.id === Number(key.slice(-3)))) || list("ISDEPFLA").some(([key]) => !groups.some(g => g.id === Number(key.slice(-3))))) throw new Error("Particle-size records refer to unknown chemical groups");
  return RcDepositionDataSchema.parse({ velocities, groups });
}
