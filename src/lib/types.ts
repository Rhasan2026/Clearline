import type { Timestamp } from 'firebase/firestore';

export type Platform = 'facebook' | 'instagram' | 'youtube' | 'tiktok' | 'linkedin' | 'x';
export type SubscriptionTier = 'trial' | 'agency' | 'enterprise';
export type TiktokAuditState = 'unaudited' | 'audited';
export type MemberRole = 'owner' | 'manager' | 'agent' | 'hr' | 'client';
export type ApprovalStatus = 'draft' | 'pending_client' | 'approved' | 'rejected' | 'published' | 'failed';
export type FilterStatus = 'pending' | 'approved' | 'rejected' | 'quarantined';
export type DispatchStatus = 'queued' | 'sent' | 'failed' | 'blocked';
export type DealStage = 'new' | 'contacted' | 'proposal' | 'won' | 'lost';
export type TaskStatus = 'todo' | 'in_progress' | 'done';

export interface UserProfile {
  uid: string;
  activeOrgId: string;
  displayName: string;
  email: string;
  updatedAt?: Timestamp;
}

export interface Organization {
  id: string;
  name: string;
  ownerUid: string;
  subscriptionTier: SubscriptionTier;
  tiktokAuditState: TiktokAuditState;
  accountLimit: number;
  seatLimit: number;
  stripeCustomerId?: string;
  sampleSeeded: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OrgMember {
  id: string;
  uid: string;
  orgId: string;
  role: MemberRole;
  displayName: string;
  email: string;
  joinedAt?: Timestamp;
}

export interface SocialAccount {
  id: string;
  orgId: string;
  platform: Platform;
  externalAccountId: string;
  displayName: string;
  accessTokenEnc: string;
  tokenNonce: string;
  tokenAuthTag: string;
  tokenKeyVersion: number;
  scopes: string[];
  status: 'active' | 'reauth_required' | 'disconnected';
  connectionMode: 'oauth_sandbox' | 'oauth_live';
  createdBy: string;
  createdAt?: Timestamp;
}

export interface ScheduledPost {
  id: string;
  orgId: string;
  socialAccountId: string;
  platform: Platform;
  accountName: string;
  content: string;
  publishAt: string;
  approvalStatus: ApprovalStatus;
  tiktokPrivacy: 'NONE' | 'SELF_ONLY' | 'PUBLIC_TO_EVERYONE' | 'MUTUAL_FOLLOW_FRIENDS';
  watermarkFreeConfirmed: boolean;
  externalPostId: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AutomationRule {
  id: string;
  orgId: string;
  name: string;
  platform: Platform;
  triggerType: 'comment_keyword' | 'dm_keyword';
  keywords: string[];
  actionType: 'reply_comment' | 'private_reply' | 'create_lead';
  replyTemplate: string;
  enabled: boolean;
  createdBy: string;
  createdAt?: Timestamp;
}

export interface WebhookLog {
  id: string;
  orgId: string;
  platform: Platform;
  eventId: string;
  signatureValid: boolean;
  httpStatus: number;
  summary: string;
  authorName: string;
  commentText: string;
  receivedAt?: Timestamp;
}

export interface CrmContact {
  id: string;
  orgId: string;
  platform: Platform | 'manual';
  externalUserId: string;
  displayName: string;
  source: 'comment_trigger' | 'dm_trigger' | 'manual';
  triggerEventId: string;
  lastMessage: string;
  createdAt?: Timestamp;
}

export interface CrmDeal {
  id: string;
  orgId: string;
  contactId: string;
  contactName: string;
  title: string;
  stage: DealStage;
  valueCents: number;
  updatedAt?: Timestamp;
}

export interface HrmEmployee {
  id: string;
  orgId: string;
  fullName: string;
  roleTitle: string;
  hourlyRateCents: number;
  active: boolean;
  createdAt?: Timestamp;
}

export interface HrmAttendance {
  id: string;
  orgId: string;
  employeeId: string;
  employeeName: string;
  clockInMs: number;
  clockOutMs: number;
  dateLabel: string;
  createdAt?: Timestamp;
}

export interface HrmTask {
  id: string;
  orgId: string;
  employeeName: string;
  platformLabel: string;
  title: string;
  status: TaskStatus;
  dueDate: string;
  createdAt?: Timestamp;
}

export interface OutboundAction {
  id: string;
  orgId: string;
  actionType: 'comment_reply' | 'private_reply' | 'publish';
  platform: Platform;
  socialAccountId: string;
  triggerEventId: string;
  targetCommentId: string;
  authorName: string;
  messageText: string;
  windowAllowed: boolean;
  windowReason: string;
  quotaCost: number;
  filterStatus: FilterStatus;
  filterReason: string;
  filterConfidence: number;
  dispatchStatus: DispatchStatus;
  externalCommentId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface QuotaUsage {
  id: string;
  orgId: string;
  platform: 'youtube' | 'meta' | 'tiktok';
  dayPt: string;
  bucket: 'default' | 'search' | 'videos_insert';
  unitsUsed: number;
  unitsLimit: number;
  updatedAt?: Timestamp;
}

export interface ComplianceIncident {
  id: string;
  orgId: string;
  invariantId: string;
  message: string;
  acknowledged: boolean;
  createdAt?: Timestamp;
}

export type NavSection =
  | 'overview'
  | 'analytics'
  | 'calendar'
  | 'inbox'
  | 'crm'
  | 'hrm'
  | 'rules'
  | 'accounts'
  | 'explorer'
  | 'portal'
  | 'billing'
  | 'blueprint'
  | 'settings';
