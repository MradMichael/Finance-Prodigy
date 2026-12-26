"use client";

import { useEffect, useState } from "react";
import { canSealUpload } from "../lib/backupKey";
import { keysHere } from "../lib/sealedAhead";

/**
 * Whether this device encrypts what it uploads for the signed-in account; null until that's known. Looked at again when
 * `after` changes: a new recovery code or an upload can change the answer.
 */
export function useEncryptsBackup(email: string | undefined, after?: unknown): boolean | null {
  const [encrypts, setEncrypts] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    const look = async () => {
      const here = email ? keysHere(email) : null;
      const yes = here && await canSealUpload(here.userId, here.dek);
      if (live && yes !== null) setEncrypts(yes);
    };
    look().catch(() => { /* not known: nothing is said */ });
    return () => { live = false; };
  }, [email, after]);
  return encrypts;
}
