import { useMemo, type JSX } from "react";
import { type PlantOperatingStatesAnalysis, type PosInputDistribution, type PosUncertainInput } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { familyText } from "../newly-developed-methods/shared/uncertainText";
import { PosListField } from "./posListField";
import { withOutageTypes, yearValueText } from "./posOutageTypes";
import { POS_CARDS, POS_FIELDS } from "./posPlaces";
import { PosRangeCells } from "./posRangeCells";
import { PosSectionHeading } from "./posSectionHeading";
import { PosSerialCell } from "./posSerialCell";
import { PosSignButton } from "./posSignButton";
import { PosTableFoot, usePosTablePages } from "./posTablePages";
import { PosTextBox } from "./posTextBox";
import {
  DISTRIBUTION_FAMILIES,
  INPUT_NAMES,
  PARAMETER_LABELS,
  PARAMETER_NAMES,
  inputRange,
  inputTarget,
  isPlantKind,
  kindChoices,
  parameterProblem,
  parameterText,
  targetChoices,
  targetMean,
  typedDistribution,
  uncertainInputs,
  withInputDistribution,
  withInputKind,
  withInputTarget,
  withUncertainInputAdded,
  withUncertainInputRemoved,
  type PosInputAddress,
} from "./posUncertainInputs";
import { usePosWorkbook } from "./posWorkbookContext";
import { type Mutator } from "./useMefPatch";

interface ParameterFieldProps {
  distribution: PosInputDistribution;
  mean: number | undefined;
  place: number;
  editable: boolean;
  onCommit: (distribution: PosInputDistribution) => void;
}

interface UncertainInputRowProps {
  pos: PlantOperatingStatesAnalysis;
  input: PosUncertainInput;
  place: number;
  editable: boolean;
  isLocked: boolean;
  change: (mutator: Mutator) => void;
}

interface PosUncertainInputsCardProps {
  pos: PlantOperatingStatesAnalysis;
  canEdit: boolean;
  mefPatch?: (mutator: Mutator) => void;
}

function targetId({ outageTypeId = "", posId = "" }: PosInputAddress): string {
  return `${outageTypeId}:${posId}`;
}

function ParameterField({ distribution, mean, place, editable, onCommit }: ParameterFieldProps): JSX.Element {
  const { family } = distribution;
  return (
    <div className="pos-parameter">
      <span>{PARAMETER_LABELS[family]}</span>
      <PosTextBox
        label={POS_FIELDS.inputParameter(PARAMETER_NAMES[family], place)}
        value={parameterText(distribution)}
        problem={parameterProblem(distribution, mean)}
        disabled={!editable}
        read={(text) => parameterText(typedDistribution(distribution, text))}
        onCommit={(text) => onCommit(typedDistribution(distribution, text))}
      />
    </div>
  );
}

function UncertainInputRow({ pos, input, place, editable, isLocked, change }: UncertainInputRowProps): JSX.Element {
  const { uuid, kind, distribution } = input;
  const target = inputTarget(pos, input);
  const mean = targetMean(target);
  const request = useMemo(() => inputRange(pos, input), [pos, input]);

  function commitDistribution(next: PosInputDistribution): void {
    change((draft) => withInputDistribution(draft, uuid, next));
  }

  return (
    <tr>
      <PosSerialCell place={place} />
      <td>
        <PosListField
          label={POS_FIELDS.input(place)}
          selectedId={kind}
          disabled={!editable}
          options={kindChoices(pos, input).map((option) => ({ id: option, text: INPUT_NAMES[option], onSelect: () => change((draft) => withInputKind(draft, uuid, option)) }))}
        />
      </td>
      <td className="pos-states__value">
        {kind !== undefined && isPlantKind(kind) && <span>{target?.name}</span>}
        {kind !== undefined && !isPlantKind(kind) && (
          <PosListField
            label={POS_FIELDS.inputTarget(place)}
            selectedId={target === undefined ? undefined : targetId(target)}
            disabled={!editable}
            options={targetChoices(pos, input).map((option) => ({ id: targetId(option), text: option.name, onSelect: () => change((draft) => withInputTarget(draft, uuid, option)) }))}
          />
        )}
      </td>
      <td className="pos-states__value">{target !== undefined && <span>{mean === undefined ? "—" : yearValueText(mean)}</span>}</td>
      <td>
        {target !== undefined && (
          <PosListField
            label={POS_FIELDS.inputDistribution(place)}
            selectedId={distribution?.family}
            disabled={!editable}
            options={DISTRIBUTION_FAMILIES.map((family) => ({ id: family, text: familyText(family), onSelect: () => commitDistribution({ family }) }))}
          />
        )}
      </td>
      <td>{target !== undefined && distribution !== undefined && <ParameterField distribution={distribution} mean={mean} place={place} editable={editable} onCommit={commitDistribution} />}</td>
      <PosRangeCells request={request} none="" />
      {!isLocked && <td>{editable && <PosSignButton sign="minus" label={`Remove input ${place}`} onClick={() => change((draft) => withUncertainInputRemoved(draft, uuid))} />}</td>}
    </tr>
  );
}

function PosUncertainInputsCard({ pos, canEdit, mefPatch }: PosUncertainInputsCardProps): JSX.Element {
  const { daOutages } = usePosWorkbook();
  const inputs = uncertainInputs(pos);
  const pages = usePosTablePages("uncertainty.inputs.page", inputs.length);
  const isLocked = !canEdit || mefPatch === undefined;
  const editable = !isLocked && daOutages !== undefined;

  function change(mutator: Mutator): void {
    if (mefPatch === undefined || daOutages === undefined) return;
    mefPatch((draft) => mutator(withOutageTypes(draft, daOutages)));
  }
  function addInput(): void {
    const uuid = crypto.randomUUID();
    change((draft) => withUncertainInputAdded(draft, uuid));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><PosSectionHeading title={POS_CARDS.uncertainInputs} /></div>
      <div className="pos-tablewrap">
        <table className="postable pos-datatable pos-inputs" aria-label={POS_CARDS.uncertainInputs}>
          <colgroup>
            <col className="pos-col--serial" />
            <col className="pos-col--input" />
            <col />
            <col className="pos-col--mean" />
            <col className="pos-col--distribution" />
            <col className="pos-col--parameter" />
            <col className="pos-col--percentile" />
            <col className="pos-col--percentile" />
            {!isLocked && <col className="pos-col--remove" />}
          </colgroup>
          <thead>
            <tr>
              <th aria-label="Number" />
              <th>Input</th>
              <th>State or outage type</th>
              <th>Mean</th>
              <th>Distribution</th>
              <th>Parameter</th>
              <th>5th</th>
              <th>95th</th>
              {!isLocked && <th aria-label="Remove" />}
            </tr>
          </thead>
          <tbody>
            {inputs.slice(pages.first, pages.end).map((input, offset) => (
              <UncertainInputRow key={input.uuid} pos={pos} input={input} place={pages.first + offset + 1} editable={editable} isLocked={isLocked} change={change} />
            ))}
          </tbody>
        </table>
      </div>
      <PosTableFoot pages={pages} noun="inputs" add={editable ? { label: POS_FIELDS.addInput, onAdd: addInput } : undefined} />
    </div>
  );
}

export { PosUncertainInputsCard };
