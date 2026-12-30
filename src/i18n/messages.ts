import { en } from "./en";
import type { Locale } from "./format";
import { pt, type Messages } from "./pt";

export type { Messages };
export const MESSAGES: Record<Locale, Messages> = { "pt-BR": pt, en };
