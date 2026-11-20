export function systemsPortAllowed(base) {
  const { origin, port } = new URL(base);
  return (Number(port) >= 5352 && Number(port) <= 5359) || origin === "http://127.0.0.1:5362";
}
