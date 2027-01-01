import { Fragment, createElement, type ReactNode } from "react";
import { pieces } from "../lib/words";

/** As `t` (lib/words.ts), with elements in the sentence, in the order its language puts them. */
export function tx(text: string, values: Readonly<Record<string, ReactNode>>): ReactNode {
  return createElement(Fragment, null, ...pieces(text).map((part, i) => (i % 2 === 0 ? part : part in values ? values[part] : `{${part}}`)));
}
