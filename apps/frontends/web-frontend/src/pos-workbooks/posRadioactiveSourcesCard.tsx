import { type JSX } from "react";
import { barrierNames, barrierText } from "./posBarriers";
import { POS_CARDS, POS_FIELDS } from "./posPlaces";
import {
  SOURCE_LOCATIONS,
  SOURCE_LOCATION_NAMES,
  radioactiveSources,
  withSourceAdded,
  withSourceEdited,
  withSourceRemoved,
  type RadioactiveSourceEdit,
} from "./posRadioactiveSources";
import { PosSectionHeading } from "./posSectionHeading";
import { PosSerialCell } from "./posSerialCell";
import { PosSignButton } from "./posSignButton";
import { PosTableFoot, usePosTablePages } from "./posTablePages";
import { PosTextBox } from "./posTextBox";
import { usePosWorkbook } from "./posWorkbookContext";
import { type Mutator } from "./useMefPatch";

function PosRadioactiveSourcesCard({ canEdit, mefPatch }: { canEdit: boolean; mefPatch?: (mutator: Mutator) => void }): JSX.Element {
  const { pos } = usePosWorkbook();
  const sources = radioactiveSources(pos);
  const pages = usePosTablePages("scope.sources.page", sources.length);
  const editable = canEdit && mefPatch !== undefined;

  function change(mutator: Mutator): void {
    if (!canEdit || mefPatch === undefined) return;
    mefPatch(mutator);
  }
  function addSource(): void {
    const uuid = crypto.randomUUID();
    change((draft) => withSourceAdded(draft, uuid));
  }
  function edit(uuid: string, next: RadioactiveSourceEdit): void {
    change((draft) => withSourceEdited(draft, uuid, next));
  }

  return (
    <div className="poscard">
      <div className="poscard__head"><PosSectionHeading title={POS_CARDS.sources} /></div>
      <div className="pos-tablewrap">
        <table className="postable pos-radsources" aria-label={POS_CARDS.sources}>
          <thead>
            <tr><th aria-label="Number" /><th>Source</th><th>Location</th><th>Barriers</th><th aria-label="Remove" /></tr>
          </thead>
          <tbody>
            {sources.slice(pages.first, pages.end).map((source, offset) => {
              const place = pages.first + offset + 1;
              return (
                <tr key={source.uuid}>
                  <PosSerialCell place={place} />
                  <td><PosTextBox label={POS_FIELDS.sourceName(place)} value={source.name} disabled={!editable} onCommit={(name) => edit(source.uuid, { name })} /></td>
                  <td>
                    <select
                      className="posfield__select"
                      aria-label={`Location of source ${place}`}
                      value={source.location}
                      disabled={!editable}
                      onChange={(event) => {
                        const location = SOURCE_LOCATIONS.find((option) => option === event.target.value);
                        if (location !== undefined) edit(source.uuid, { location });
                      }}
                    >
                      {SOURCE_LOCATIONS.map((option) => <option key={option} value={option}>{SOURCE_LOCATION_NAMES[option]}</option>)}
                    </select>
                  </td>
                  <td>
                    <PosTextBox
                      label={`Barriers of source ${place}`}
                      value={barrierText(source.barriers)}
                      disabled={!editable}
                      read={(text) => barrierText(barrierNames(text))}
                      onCommit={(text) => edit(source.uuid, { barriers: barrierNames(text) })}
                    />
                  </td>
                  <td>{editable && <PosSignButton sign="minus" label={`Remove ${source.name.length > 0 ? source.name : `source ${place}`}`} onClick={() => change((draft) => withSourceRemoved(draft, source.uuid))} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <PosTableFoot pages={pages} noun="sources" add={editable ? { label: POS_FIELDS.addSource, onAdd: addSource } : undefined} />
    </div>
  );
}

export { PosRadioactiveSourcesCard };
