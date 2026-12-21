import { type JSX } from "react";
import { WorkbookSectionHeading } from "../workbooks/workbookSectionHeading";
import { RCIcon } from "./rcIcons";
import { RcProvenanceChip } from "./rcShared";
import { useRcWorkbook } from "./rcWorkbookContext";
import type { RcDrawerContext } from "./rcScreens";

function RcRiFeedbackCard({ openDrawer }: { openDrawer: (ctx: RcDrawerContext) => void }): JSX.Element {
  const { rc, editable, mutateRc } = useRcWorkbook();
  const rif = rc.riskIntegrationFeedback;

  function addRif(): void {
    mutateRc((d) => ({ ...d, riskIntegrationFeedback: { analysisRef: "", feedbackDate: "", metricFeedback: [], releaseCategoryFeedback: [], generalFeedback: "", response: { description: "", changes: [], status: "IN_PROGRESS" } } }));
    openDrawer({ kind: "rifeedback", id: "rif" });
  }

  return (
    <div className="poscard">
      <div className="poscard__head">
        <WorkbookSectionHeading title="Risk-integration feedback" level={3} />
        <div className="posrow rc-rifeedback__actions">
          <RcProvenanceChip>RCQ-B3 · RI-C1</RcProvenanceChip>
          {editable && rif !== undefined && <button type="button" className="posnav__btn posnav__btn--sm" onClick={() => openDrawer({ kind: "rifeedback", id: "rif" })}><RCIcon.Settings /> Edit</button>}
          {editable && rif === undefined && <button type="button" className="posnav__btn posnav__btn--sm posnav__btn--primary" onClick={addRif}><RCIcon.Plus /> Add feedback</button>}
        </div>
      </div>
      {rif === undefined ? (
        <p className="rc-step08-empty">No feedback recorded yet.</p>
      ) : (
        <div className="rc-rifeedback__summary">
          <div><span className="possubtle rc-rifeedback__label">Analysis: </span><span className="posmono">{rif.analysisRef}</span></div>
          {(rif.generalFeedback ?? "").length > 0 && <p className="possubtle rc-rifeedback__text">{rif.generalFeedback}</p>}
          {rif.response !== undefined && <p className="possubtle rc-rifeedback__text"><strong>Response:</strong> {rif.response.description}</p>}
          <div className="posrow posrow--wrap rc-rifeedback__chips">
            <span className="poschip">{(rif.releaseCategoryFeedback ?? []).length} category items</span>
            <span className="poschip">{(rif.metricFeedback ?? []).length} metric items</span>
          </div>
        </div>
      )}
    </div>
  );
}

export { RcRiFeedbackCard };
