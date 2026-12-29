import { useCallback, useEffect, useRef, useState } from "react";
import type { RcConsequenceRun } from "interfaces-mef-types/rc/consequence-runs";
import { rcRunActive } from "./rcConsequenceRows";
import type { RcConsequenceRunActions } from "./rcWorkbookContext";

interface RcRunFeed {
  runs: RcConsequenceRun[];
  loaded: boolean;
  error: string;
  refresh: () => void;
  keep: (run: RcConsequenceRun) => void;
  drop: (runId: string) => void;
}

interface RcRunData<T> {
  data?: T;
  error?: string;
}

const ACTIVE_POLL_MS = 2_000;
const IDLE_POLL_MS = 15_000;

function useRcRunData<T>(scope: string, key: string, load: () => Promise<T>): RcRunData<T> {
  const loader = useRef(load);
  loader.current = load;
  const [state, setState] = useState<{ scope: string; key: string; data?: T; error?: string }>({ scope: "", key: "" });
  useEffect(() => {
    if (key === "") return undefined;
    let disposed = false;
    loader
      .current()
      .then((data) => {
        if (!disposed) setState({ scope, key, data });
      })
      .catch((failure: Error) => {
        if (!disposed) setState({ scope, key, error: failure.message || "The run could not be read." });
      });
    return () => {
      disposed = true;
    };
  }, [scope, key]);
  if (key === "" || state.scope !== scope) return {};
  return { data: state.data, error: state.key === key ? state.error : undefined };
}

function useRcConsequenceRuns(actions: RcConsequenceRunActions | undefined): RcRunFeed {
  const [runs, setRuns] = useState<RcConsequenceRun[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const reload = useRef<() => void>(() => undefined);

  useEffect(() => {
    setRuns([]);
    setError("");
    setLoaded(actions === undefined);
    if (actions === undefined) return undefined;
    let disposed = false;
    let busy = false;
    let again = false;
    let timer: number | undefined;
    const load = async (): Promise<void> => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      window.clearTimeout(timer);
      let next: RcConsequenceRun[] | null = null;
      let failure = "";
      try {
        next = await actions.list();
      } catch (caught) {
        failure = caught instanceof Error ? caught.message : "The OpenRC runs could not be loaded.";
      }
      busy = false;
      if (disposed) return;
      if (again) {
        again = false;
        void load();
        return;
      }
      setError(failure);
      setLoaded(true);
      if (next !== null) setRuns(next);
      timer = window.setTimeout(() => {
        void load();
      }, next !== null && next.some(rcRunActive) ? ACTIVE_POLL_MS : IDLE_POLL_MS);
    };
    reload.current = () => {
      void load();
    };
    void load();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      reload.current = () => undefined;
    };
  }, [actions]);

  const refresh = useCallback(() => reload.current(), []);
  const keep = useCallback((run: RcConsequenceRun): void => {
    setRuns((current) => [run, ...current.filter((entry) => entry.id !== run.id)]);
  }, []);
  const drop = useCallback((runId: string): void => {
    setRuns((current) => current.filter((entry) => entry.id !== runId));
  }, []);
  return { runs, loaded, error, refresh, keep, drop };
}

export { useRcConsequenceRuns, useRcRunData };
export type { RcRunFeed };
