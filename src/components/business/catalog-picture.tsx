// Decorative illustrations only. Use the same die thumbnail on both screens.
export function CatalogPicture({ id, process }: { id: string; process?: string }) {
  const machine = ["machining", "grinding", "wire"].indexOf(process ?? "");
  const slot = machine >= 0 ? 6 + machine : Array.from(id).reduce((sum, c) => sum + c.charCodeAt(0), 0) % 6;
  return <span className="catalog-tile" aria-hidden="true">
    <span style={{ backgroundPosition: `${slot % 3 * 50}% ${Math.floor(slot / 3) * 50}%` }} />
  </span>;
}
