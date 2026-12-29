import type { RcSourceTermValues } from "interfaces-mef-types/rc/source-term";
import type { RcDecayMode, RcDepositionData, RcGroupVelocity, RcTransportCategory, RcTransportInputs, RcTransportSettings } from "interfaces-mef-types/rc/transport";

type RcSourceGroup = RcSourceTermValues["groups"][number];

const DIGITS = "0123456789";
const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const NOBLE_GASES: readonly string[] = ["he", "ne", "ar", "kr", "xe", "rn"];
const VELOCITY_DECIMALS = 8;
export const decayModes: readonly RcDecayMode[] = ["parent", "ingrowth"];
export const decayModeNames: Record<RcDecayMode, string> = { parent: "Parent nuclides only", ingrowth: "Parent and daughter nuclides" };

function elementOf(nuclide: string): string {
  const characters = [...nuclide.toLowerCase()];
  const start = characters.findIndex(character => !DIGITS.includes(character));
  if (start < 0) return "";
  const rest = characters.slice(start);
  const end = rest.findIndex(character => !LETTERS.includes(character));
  return (end < 0 ? rest : rest.slice(0, end)).join("");
}
export function nobleGasGroup(source: RcSourceTermValues, id: number): boolean {
  const members = source.inventory.filter(nuclide => nuclide.group === id);
  return members.length > 0 && members.every(nuclide => NOBLE_GASES.includes(elementOf(nuclide.name)));
}
export function effectiveDepositionVelocity(data: RcDepositionData | undefined, groupId: number): number | undefined {
  const group = data?.groups.find(g => g.id === groupId);
  if (!data || !group || group.fractions.length !== data.velocities.length) return undefined;
  return group.fractions.reduce((total, fraction, index) => total + fraction * data.velocities[index], 0);
}
export function depositionMatchesSource(data: RcDepositionData, source: RcSourceTermValues): boolean {
  return data.groups.length === source.groups.length && source.groups.every(g => data.groups.some(d => d.id === g.id && d.name === g.name));
}
export function fileGroupVelocities(source: RcSourceTermValues, data: RcDepositionData): RcGroupVelocity[] {
  return source.groups.flatMap(group => {
    if (nobleGasGroup(source, group.id)) return [];
    const dryDepositionOff = data.groups.find(entry => entry.id === group.id)?.dry === false;
    const velocity = dryDepositionOff ? 0 : effectiveDepositionVelocity(data, group.id);
    return velocity === undefined ? [] : [{ groupId: group.id, name: group.name, velocity }];
  });
}
export const transportCategory = (inputs: RcTransportInputs | undefined, categoryId: string): RcTransportCategory | undefined =>
  inputs?.categories.find(category => category.categoryId === categoryId);
export const transportSettings = (category: RcTransportCategory | undefined): RcTransportSettings => category?.settings ?? { decayMode: "parent", groupVelocities: [] };
export function groupVelocity(source: RcSourceTermValues, settings: RcTransportSettings, group: RcSourceGroup): number | undefined {
  if (nobleGasGroup(source, group.id)) return 0;
  const saved = settings.groupVelocities.find(entry => entry.groupId === group.id && entry.name === group.name)?.velocity;
  return saved !== undefined && Number.isFinite(saved) && saved >= 0 ? saved : undefined;
}
export const groupsWithoutVelocity = (source: RcSourceTermValues, settings: RcTransportSettings): string[] =>
  source.groups.filter(group => groupVelocity(source, settings, group) === undefined && source.inventory.some(nuclide => nuclide.group === group.id)).map(group => group.name);
export const groupVelocityCount = (source: RcSourceTermValues, settings: RcTransportSettings): number =>
  source.groups.filter(group => groupVelocity(source, settings, group) !== undefined).length;
export function velocityText(value: number | undefined): string {
  if (value === undefined) return "";
  const rounded = Number(value.toFixed(VELOCITY_DECIMALS));
  return String(rounded === 0 && value !== 0 ? Number(value.toPrecision(VELOCITY_DECIMALS + 1)) : rounded);
}
