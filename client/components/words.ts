import { Fragment, createElement, type ReactNode } from "react";
import { apart, pieces } from "../lib/words";

/** As `t` (lib/words.ts), with elements in the sentence, in the order its language puts them. */
export function tx(text: string, values: Readonly<Record<string, ReactNode>>): ReactNode {
  const held = (part: string) => { const value = part in values ? values[part] : `{${part}}`; return typeof value === "string" ? apart(value) : value; };
  return createElement(Fragment, null, ...pieces(text).map((part, i) => (i % 2 === 0 ? part : held(part))));
}
