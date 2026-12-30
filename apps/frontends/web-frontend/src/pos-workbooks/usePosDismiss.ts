import { useEffect, useLayoutEffect, useRef } from "react";

interface PosDismissal {
  isOpen: boolean;
  isInside: (node: Node) => boolean;
  onDismiss: (byKey: boolean) => void;
}

function usePosDismiss({ isOpen, isInside, onDismiss }: PosDismissal): void {
  const latest = useRef({ isInside, onDismiss });

  useLayoutEffect(() => {
    latest.current = { isInside, onDismiss };
  }, [isInside, onDismiss]);

  useEffect(() => {
    if (!isOpen) return undefined;
    function onPointerDown(event: PointerEvent): void {
      if (event.target instanceof Node && !latest.current.isInside(event.target)) latest.current.onDismiss(false);
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      latest.current.onDismiss(true);
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [isOpen]);
}

export { usePosDismiss };
