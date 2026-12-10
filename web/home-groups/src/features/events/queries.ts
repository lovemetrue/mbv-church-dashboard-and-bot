import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../shared/api/client';
import { addEventDays } from '../../../../../src/home-groups/events/contracts';

export function useEventsQuery<T>(path: string, enabled = true) {
  return useQuery({ queryKey: ['events', path], queryFn: ({ signal }) => apiGet<T>('events/' + path, signal), enabled });
}
export function monthDays(month: string) {
  const first = month + '-01';
  const leading = (new Date(first).getUTCDay() + 6) % 7;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  return Array.from({ length: Math.ceil((leading + last) / 7) * 7 }, (_, index) => addEventDays(first, index - leading));
}
