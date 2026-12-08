import type { Role, TeamRoleKind } from '../contracts.js';

export function eventRights(viewer: { role: Role; person: { teamKinds: readonly TeamRoleKind[] } | null }) {
  const write = viewer.role === 'super';
  const calendar = viewer.role !== 'registration';
  const campaign = calendar && (write || viewer.person?.teamKinds.includes('catalyst') === true);
  return { calendar, campaign, write };
}

export interface CampaignFields {
  title: string;
  description: string;
  startDate: string;
  durationDays: number;
  registrationOpen: string;
  registrationClose: string;
}

export interface CampaignSummary extends CampaignFields {
  id: string;
  version: number;
  endDate: string;
  archived: boolean;
  registered: number;
  kitsIssued: number;
  placed: number;
  newGroups: number;
}

export interface CampaignBreakdown {
  channels: { label: string; count: number }[];
  answers: { label: string; count: number }[];
}

export interface CampaignPreview {
  current: { id: string; version: number; title: string; cancelling: number } | null;
}

export interface CalendarEvent {
  id: string;
  programId: string | null;
  date: string;
  day: number | null;
  title: string;
  description: string;
  location: string;
  linkUrl: string;
  linkLabel: string;
  startsAt: string | null;
  endsAt: string | null;
  version: number;
  archived: boolean;
}

export interface EventFile {
  id: string;
  filename: string;
  mime: 'image/jpeg' | 'image/png' | 'application/pdf';
  size: number;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isEventDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addEventDays(date: string, days: number): string {
  const result = new Date(date + 'T00:00:00Z');
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function moscowDate(now = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(now);
}
