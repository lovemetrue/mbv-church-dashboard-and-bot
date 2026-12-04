import type { RequestTableFields } from '@contracts';

export function requestComment({ note, extra }: Pick<RequestTableFields, 'note' | 'extra'>): string {
  return [note, extra]
    .map((text) => text?.trim().replace(/\r\n?/g, '\n'))
    .filter(Boolean)
    .join('\n\n');
}
