import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { JSX } from "react";
import { RIIcon } from "./riIcons";

function DrawerHead({ cap, title, onClose }: { cap?: string; title: string; onClose: () => void }): JSX.Element {
  return (
    <div className="modal__head">
      <div>
        {cap !== undefined && <div className="posdrawer__cap">{cap}</div>}
        <WorkbookSectionHeading title={title} level={2} className="modal__title" />
      </div>
      <button type="button" className="modal__close" onClick={onClose} aria-label="Close"><RIIcon.Close /></button>
    </div>
  );
}

export { DrawerHead };
