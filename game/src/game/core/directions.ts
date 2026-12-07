/** World axes: north is negative Z, east is positive X. */
export function compassDirection(dx: number, dz: number) {
  const directions = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
  return directions[(Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) + 8) % 8];
}
