import { itemType } from "./instances";

export const isLargeCargo = (item: string) => itemType(item) === "launch_engine";
export const protectedPouchItems = (pack: readonly string[], slots: number) =>
  pack.slice(0, slots).filter(item => !isLargeCargo(item));
