export type EventChannel = 'max' | 'email';
export type AudienceRole = 'participants' | 'leaders' | 'coordinators' | 'distributors';

export interface EventAudience {
  scope: 'campaign' | 'groups' | 'manual';
  roles: AudienceRole[];
  groups: number[];
  include: string[];
  exclude: string[];
}

export interface MessageContent {
  text: string;
  subject: string;
  files: string[];
}

export interface EventMessage {
  id: string;
  eventId: string;
  programId: string | null;
  eventDate: string;
  title: string;
  channel: EventChannel;
  content: MessageContent;
  audience: EventAudience;
  version: number;
  state: 'draft' | 'scheduled' | 'started' | 'cancelled';
  scheduledAt: string | null;
  status: string;
  accepted: number;
  pending: number;
  failed: number;
  unknown: number;
}

export interface EventTemplate {
  id: string;
  programId: string | null;
  title: string;
  channel: EventChannel;
  version: number;
  content: { content: MessageContent; audience: EventAudience };
}

export interface EventRecipient {
  personRef: string;
  name: string;
  address: string | null;
  reason: string | null;
  manuallyAdded: boolean;
}
