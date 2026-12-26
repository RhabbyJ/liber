"use client";

import { useEffect } from "react";
import { startWay, type Place } from "./way";

/** A list from which the way through cases and people begins. */
export function StartWay({ href, label }: Place) {
  useEffect(() => startWay({ href, label }), [href, label]);
  return null;
}
