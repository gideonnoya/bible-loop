import type { TranslationId } from "./bible";
import type { LoopConfiguration } from "./configuration";

export type PlaybackEventInput = {
  book: string;
  chapter: number;
  verse: number;
  translation: TranslationId;
  configuration: LoopConfiguration;
  heardSeconds: number;
  verseDuration: number;
  completed: boolean;
};
