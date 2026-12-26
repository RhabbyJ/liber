"use client";

import { useEffect, useState, type DragEvent as ReactDragEvent } from "react";

const hasFiles = ({ dataTransfer }: { dataTransfer: DataTransfer | null }) => Boolean(dataTransfer?.types.includes("Files"));

/** Files dragged in from the desktop. Spread `props` on the element that takes them; `over` is true while one is above it. */
export function useFileDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);

  useEffect(() => {
    // Let go next to the box, a file would open in this tab and take the page and everything typed with it.
    const keepPage = (event: DragEvent) => {
      if (event.defaultPrevented || !hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = "none";
    };
    window.addEventListener("dragover", keepPage);
    window.addEventListener("drop", keepPage);
    return () => {
      window.removeEventListener("dragover", keepPage);
      window.removeEventListener("drop", keepPage);
    };
  }, []);

  return {
    over,
    props: {
      onDragLeave: (event: ReactDragEvent) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false);
      },
      onDragOver: (event: ReactDragEvent) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setOver(true);
      },
      onDrop: (event: ReactDragEvent) => {
        setOver(false);
        if (!hasFiles(event)) return;
        event.preventDefault();
        onFiles(Array.from(event.dataTransfer.files));
      },
    },
  };
}
