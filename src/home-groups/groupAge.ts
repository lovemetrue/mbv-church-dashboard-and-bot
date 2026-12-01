/** Возраст группы вводится одним непрерывным диапазоном включительно. */
export function validGroupAge(value: string | null | undefined): boolean {
  const raw = value?.trim();
  if (!raw) return true;
  const match = /^(\d{1,3})(?:-(\d{1,3})|(\+))$/.exec(raw);
  if (!match) return false;
  const from = Number(match[1]);
  const to = match[3] ? 120 : Number(match[2]);
  return from >= 0 && from <= to && to <= 120;
}
