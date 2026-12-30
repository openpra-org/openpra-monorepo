import { useCallback, useLayoutEffect, useRef } from "react";
import { type PlantOperatingStatesAnalysis } from "interfaces-mef-types/pos/plant-operating-state-analysis";
import { createWorkbookPatch } from "interfaces-shared-types/workbooks";
import { patchPosWorkbook } from "./posWorkbookApi";

type Mutator = (draft: PlantOperatingStatesAnalysis) => PlantOperatingStatesAnalysis;

interface MefPatcher {
  patch: (mutator: Mutator) => Promise<void>;
  patchDebounced: (mutator: Mutator) => void;
}

function useMefPatch(
  workbookId: string,
  current: PlantOperatingStatesAnalysis | null,
  onChange: (next: PlantOperatingStatesAnalysis) => void,
  onError: (message: string) => void,
): MefPatcher {
  const saved = useRef(current);
  const waiting = useRef<Mutator[]>([]);
  const lastSave = useRef<Promise<void>>(Promise.resolve());

  useLayoutEffect(() => {
    if (waiting.current.length === 0) saved.current = current;
  }, [current]);

  const showEdits = useCallback((): void => {
    if (saved.current === null) return;
    onChange(waiting.current.reduce((draft, mutator) => mutator(draft), saved.current));
  }, [onChange]);

  const patch = useCallback((mutator: Mutator): Promise<void> => {
    const save = async (): Promise<void> => {
      const before = saved.current;
      try {
        const draft = before === null ? null : mutator(before);
        if (before !== null && draft !== null && createWorkbookPatch(before, draft).length > 0) {
          saved.current = (await patchPosWorkbook(workbookId, before, draft)).mef;
        }
      } catch (err: unknown) {
        onError((err as { message?: string }).message ?? "Save failed");
      }
      waiting.current = waiting.current.filter((edit) => edit !== mutator);
      showEdits();
    };
    waiting.current = [...waiting.current, mutator];
    showEdits();
    lastSave.current = lastSave.current.then(save);
    return lastSave.current;
  }, [workbookId, onError, showEdits]);

  const patchDebounced = useCallback((mutator: Mutator): void => { void patch(mutator); }, [patch]);

  return { patch, patchDebounced };
}

export { useMefPatch, type MefPatcher, type Mutator };
