import type { FunctionsErrorCode } from 'firebase-functions/https';
import type { Need } from '../../src/clips/api.ts';

/** A plain "no", with the words the person sees. Anything else that's thrown is a fault of ours. */
export class Refused extends Error {
  code: FunctionsErrorCode;
  need: Need | undefined;
  constructor(code: FunctionsErrorCode, message: string, need?: Need) {
    super(message);
    this.code = code;
    this.need = need;
  }
}
