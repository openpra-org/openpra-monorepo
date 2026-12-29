import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { WorkbookInput } from "../workbooks/commitOnDeactivateFields";
import { JSX } from "react";
import { RCIcon } from "./rcIcons";

function DrawerHead({ cap, title, onClose }: { cap: string; title: string; onClose: () => void }): JSX.Element {
  return (
    <div className="modal__head">
      <div>
        <div className="posdrawer__cap">{cap}</div>
        <WorkbookSectionHeading title={title} level={2} className="modal__title" />
      </div>
      <button type="button" className="modal__close" onClick={onClose} aria-label="Close"><RCIcon.Close /></button>
    </div>
  );
}

function RcTextField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled: boolean }): JSX.Element {
  return (
    <div className="posfield">
      <label className="posfield__label">{label}</label>
      <WorkbookInput className="posfield__input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function SrChips({ srs }: { srs: { sr: string }[] }): JSX.Element {
  return (
    <div>
      <div className="essec">Standard requirements</div>
      <div className="posdrawer__srs">{srs.map((s) => <span key={s.sr} className="poschip posmono">{s.sr}</span>)}</div>
    </div>
  );
}

export {
  DrawerHead,
  RcTextField,
  SrChips,
};
