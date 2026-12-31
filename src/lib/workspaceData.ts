import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { Organization, Platform, SubscriptionTier } from './types';

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function getTodayPtClient(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export async function bootstrapUserWorkspace(
  user: User,
  orgName?: string,
): Promise<{ orgId: string; org: Organization }> {
  const userPath = `users/${user.uid}`;
  try {
    const userSnap = await getDoc(doc(db, 'users', user.uid));
    if (userSnap.exists()) {
      const existingOrgId = String(userSnap.data().activeOrgId || '');
      if (existingOrgId) {
        const orgSnap = await getDoc(doc(db, 'orgs', existingOrgId));
        if (orgSnap.exists()) {
          return {
            orgId: existingOrgId,
            org: { id: orgSnap.id, ...(orgSnap.data() as Omit<Organization, 'id'>) },
          };
        }
      }
    }

    // Also recover an existing org owned by this user
    const ownedQuery = query(
      collection(db, 'orgs'),
      where('ownerUid', '==', user.uid),
      limit(1),
    );
    const ownedSnap = await getDocs(ownedQuery);
    if (!ownedSnap.empty) {
      const found = ownedSnap.docs[0];
      await setDoc(doc(db, 'users', user.uid), {
        uid: user.uid,
        activeOrgId: found.id,
        displayName: (user.displayName || 'Workspace Owner').slice(0, 120),
        email: (user.email || '').slice(0, 200),
        updatedAt: serverTimestamp(),
      });
      return {
        orgId: found.id,
        org: { id: found.id, ...(found.data() as Omit<Organization, 'id'>) },
      };
    }

    // Create org + owner member + user pointer atomically (matches getAfter rules)
    const orgId = makeId('org');
    const finalName = (orgName || `${user.displayName?.split(' ')[0] || 'Agency'} Compliance Studio`).slice(0, 120);
    const batch = writeBatch(db);

    batch.set(doc(db, 'orgs', orgId), {
      name: finalName,
      ownerUid: user.uid,
      subscriptionTier: 'agency',
      tiktokAuditState: 'unaudited',
      accountLimit: 25,
      seatLimit: 10,
      sampleSeeded: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'orgs', orgId, 'members', user.uid), {
      uid: user.uid,
      orgId,
      role: 'owner',
      displayName: (user.displayName || 'Workspace Owner').slice(0, 120),
      email: (user.email || 'owner@example.com').slice(0, 200),
      joinedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'users', user.uid), {
      uid: user.uid,
      activeOrgId: orgId,
      displayName: (user.displayName || 'Workspace Owner').slice(0, 120),
      email: (user.email || 'owner@example.com').slice(0, 200),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      orgId,
      org: {
        id: orgId,
        name: finalName,
        ownerUid: user.uid,
        subscriptionTier: 'agency',
        tiktokAuditState: 'unaudited',
        accountLimit: 25,
        seatLimit: 10,
        sampleSeeded: false,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function loadSampleWorkspace(orgId: string, uid: string): Promise<void> {
  try {
    // Encrypt synthetic sandbox OAuth tokens via server vault (zero plaintext stored!)
    const encryptSandboxToken = async (label: string) => {
      const vaultRes = await fetch('/api/vault/encrypt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: `oauth_sandbox_${label}_${Date.now()}_demo` }),
      });
      if (!vaultRes.ok) {
        throw new Error(`Token vault encryption failed for ${label} (HTTP ${vaultRes.status}).`);
      }
      return (await vaultRes.json()) as {
        accessTokenEnc: string;
        tokenNonce: string;
        tokenAuthTag: string;
        tokenKeyVersion: number;
      };
    };

    const [vIg, vFb, vYt, vTt, vLi, vX] = await Promise.all([
      encryptSandboxToken('ig'),
      encryptSandboxToken('fb'),
      encryptSandboxToken('yt'),
      encryptSandboxToken('tt'),
      encryptSandboxToken('li'),
      encryptSandboxToken('x'),
    ]);

    const batch = writeBatch(db);
    const dayPt = getTodayPtClient();
    const nowMs = Date.now();

    // 1. Six encrypted official social accounts (all INV-0.2 vault-compliant)
    const acctIgId = makeId('acc_ig');
    const acctFbId = makeId('acc_fb');
    const acctYtId = makeId('acc_yt');
    const acctTtId = makeId('acc_tt');
    const acctLiId = makeId('acc_li');
    const acctXId = makeId('acc_x');

    const seedAccounts: Array<{
      id: string;
      platform: Platform;
      externalAccountId: string;
      displayName: string;
      scopes: string[];
      vault: typeof vIg;
    }> = [
      { id: acctIgId, platform: 'instagram', externalAccountId: 'ig_biz_178414001234', displayName: '@northstar.studio', scopes: PLATFORM_SCOPES.instagram, vault: vIg },
      { id: acctFbId, platform: 'facebook', externalAccountId: 'fb_pg_1092837465', displayName: 'Northstar Studio Page', scopes: PLATFORM_SCOPES.facebook, vault: vFb },
      { id: acctYtId, platform: 'youtube', externalAccountId: 'UCnorthstarAgency01', displayName: 'Northstar Creative Lab', scopes: PLATFORM_SCOPES.youtube, vault: vYt },
      { id: acctTtId, platform: 'tiktok', externalAccountId: 'tt_open_9918273', displayName: '@northstar.agency', scopes: PLATFORM_SCOPES.tiktok, vault: vTt },
      { id: acctLiId, platform: 'linkedin', externalAccountId: 'urn:li:organization:8472910', displayName: 'Northstar Digital Group', scopes: PLATFORM_SCOPES.linkedin, vault: vLi },
      { id: acctXId, platform: 'x', externalAccountId: 'x_usr_55441122', displayName: '@northstarhq', scopes: PLATFORM_SCOPES.x, vault: vX },
    ];

    for (const acc of seedAccounts) {
      batch.set(doc(db, 'orgs', orgId, 'socialAccounts', acc.id), {
        orgId,
        platform: acc.platform,
        externalAccountId: acc.externalAccountId,
        displayName: acc.displayName,
        accessTokenEnc: acc.vault.accessTokenEnc,
        tokenNonce: acc.vault.tokenNonce,
        tokenAuthTag: acc.vault.tokenAuthTag,
        tokenKeyVersion: acc.vault.tokenKeyVersion,
        scopes: acc.scopes,
        status: 'active',
        connectionMode: 'oauth_sandbox',
        createdBy: uid,
        createdAt: serverTimestamp(),
      });
    }

    // 2. Four multi-platform automation rules
    const sampleRules: Array<{
      name: string;
      platform: Platform;
      triggerType: 'comment_keyword' | 'dm_keyword';
      keywords: string[];
      actionType: 'reply_comment' | 'private_reply' | 'create_lead';
      replyTemplate: string;
    }> = [
      {
        name: 'IG Pricing Inquiry Private Reply',
        platform: 'instagram',
        triggerType: 'comment_keyword',
        keywords: ['pricing', 'quote', 'plans'],
        actionType: 'private_reply',
        replyTemplate: 'Thanks for asking about pricing! Here is our agency workspace tier summary.',
      },
      {
        name: 'YouTube Demo Request Comment Reply',
        platform: 'youtube',
        triggerType: 'comment_keyword',
        keywords: ['demo', 'walkthrough', 'trial'],
        actionType: 'reply_comment',
        replyTemplate: 'Appreciate your comment! Book a guided walkthrough from our workspace overview page.',
      },
      {
        name: 'LinkedIn Audit Lead Capture',
        platform: 'linkedin',
        triggerType: 'comment_keyword',
        keywords: ['audit', 'checklist', 'review'],
        actionType: 'create_lead',
        replyTemplate: 'Thanks for requesting our App Review checklist—our team will follow up.',
      },
      {
        name: 'FB Support DM Routing',
        platform: 'facebook',
        triggerType: 'dm_keyword',
        keywords: ['support', 'billing', 'seats'],
        actionType: 'private_reply',
        replyTemplate: 'Got your message! Seat and billing support is handled directly inside Clearline.',
      },
    ];
    for (const r of sampleRules) {
      batch.set(doc(db, 'orgs', orgId, 'automationRules', makeId('rule')), {
        orgId,
        ...r,
        enabled: true,
        createdBy: uid,
        createdAt: serverTimestamp(),
      });
    }

    // 3. Four scheduled posts spanning approval stages & platforms
    const samplePosts = [
      {
        socialAccountId: acctIgId,
        platform: 'instagram' as Platform,
        accountName: '@northstar.studio',
        content: 'How our team structures compliant content calendars across Meta, YouTube, and TikTok without risking account health.',
        publishAt: `${dayPt}T16:00`,
        approvalStatus: 'pending_client',
        tiktokPrivacy: 'NONE',
        watermarkFreeConfirmed: true,
        externalPostId: '',
      },
      {
        socialAccountId: acctTtId,
        platform: 'tiktok' as Platform,
        accountName: '@northstar.agency',
        content: 'Behind the scenes: how agency editors confirm watermark-free exports before queuing Direct Post uploads.',
        publishAt: `${dayPt}T18:30`,
        approvalStatus: 'draft',
        tiktokPrivacy: 'SELF_ONLY',
        watermarkFreeConfirmed: true,
        externalPostId: '',
      },
      {
        socialAccountId: acctLiId,
        platform: 'linkedin' as Platform,
        accountName: 'Northstar Digital Group',
        content: 'Q1 Platform Readiness Report: zero password storage, raw-body HMAC verification, and traceable CRM leads.',
        publishAt: `${dayPt}T11:00`,
        approvalStatus: 'approved',
        tiktokPrivacy: 'NONE',
        watermarkFreeConfirmed: true,
        externalPostId: '',
      },
      {
        socialAccountId: acctYtId,
        platform: 'youtube' as Platform,
        accountName: 'Northstar Creative Lab',
        content: 'Walkthrough: Tracking 10,000/day YouTube PT-day quota buckets inside Clearline.',
        publishAt: `${dayPt}T09:00`,
        approvalStatus: 'published',
        tiktokPrivacy: 'NONE',
        watermarkFreeConfirmed: true,
        externalPostId: 'yt_vid_demo_9842',
      },
    ];
    for (const p of samplePosts) {
      batch.set(doc(db, 'orgs', orgId, 'scheduledPosts', makeId('post')), {
        orgId,
        ...p,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 4. Three traceable CRM Contacts (INV-1) & four Deals across pipeline stages
    const cnt1Id = makeId('cnt');
    const cnt2Id = makeId('cnt');
    const cnt3Id = makeId('cnt');
    const trg1Id = makeId('trg');
    const trg2Id = makeId('trg');
    const trg3Id = makeId('trg');

    batch.set(doc(db, 'orgs', orgId, 'crmContacts', cnt1Id), {
      orgId,
      platform: 'instagram',
      externalUserId: 'ig_usr_88412',
      displayName: 'Elena Rostova',
      source: 'comment_trigger',
      triggerEventId: trg1Id,
      lastMessage: 'Can you share pricing for the agency workspace?',
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'orgs', orgId, 'crmContacts', cnt2Id), {
      orgId,
      platform: 'youtube',
      externalUserId: 'yt_ch_31109',
      displayName: 'Marcus Chen',
      source: 'comment_trigger',
      triggerEventId: trg2Id,
      lastMessage: 'Would love a quick demo of your YouTube quota tracker.',
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'orgs', orgId, 'crmContacts', cnt3Id), {
      orgId,
      platform: 'linkedin',
      externalUserId: 'li_urn_50214',
      displayName: 'Sora Takahashi',
      source: 'comment_trigger',
      triggerEventId: trg3Id,
      lastMessage: 'Please send over the App Review compliance checklist.',
      createdAt: serverTimestamp(),
    });

    const sampleDeals = [
      { contactId: cnt3Id, contactName: 'Sora Takahashi', title: 'Kestrel Media Audit Prep', stage: 'new', valueCents: 280000 },
      { contactId: cnt2Id, contactName: 'Marcus Chen', title: 'Channel Ops Team Rollout', stage: 'contacted', valueCents: 360000 },
      { contactId: cnt1Id, contactName: 'Elena Rostova', title: 'Northstar Q1 Retainer', stage: 'proposal', valueCents: 450000 },
      { contactId: cnt1Id, contactName: 'Elena Rostova', title: 'Client Portal Onboarding', stage: 'won', valueCents: 180000 },
    ];
    for (const deal of sampleDeals) {
      batch.set(doc(db, 'orgs', orgId, 'crmDeals', makeId('deal')), {
        orgId,
        ...deal,
        updatedAt: serverTimestamp(),
      });
    }

    // 5. Three Outbound Audit Actions (sent, quarantined awaiting review, blocked red-line)
    batch.set(doc(db, 'orgs', orgId, 'outboundActions', makeId('act')), {
      orgId,
      actionType: 'private_reply',
      platform: 'instagram',
      socialAccountId: acctIgId,
      triggerEventId: trg1Id,
      targetCommentId: 'cmt_sample_881',
      authorName: 'Elena Rostova',
      messageText: 'Thanks for asking about pricing! Here is our agency workspace tier summary.',
      windowAllowed: true,
      windowReason: 'Within Meta 7-day Private Reply window; first reply to this comment.',
      quotaCost: 0,
      filterStatus: 'approved',
      filterReason: 'Clean compliant message approved by deterministic rules.',
      filterConfidence: 0.96,
      dispatchStatus: 'sent',
      externalCommentId: 'ext_ig_sample_4401',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'orgs', orgId, 'outboundActions', makeId('act')), {
      orgId,
      actionType: 'comment_reply',
      platform: 'instagram',
      socialAccountId: acctIgId,
      triggerEventId: trg1Id,
      targetCommentId: 'cmt_sample_991',
      authorName: 'Jordan Park',
      messageText: 'DM for promo details and our Q1 agency workspace checklist!',
      windowAllowed: true,
      windowReason: 'Public comment reply tied to a user-initiated comment.',
      quotaCost: 0,
      filterStatus: 'quarantined',
      filterReason: 'Borderline sensitive score (0.35): matched dm for promo — awaiting human decision.',
      filterConfidence: 0.65,
      dispatchStatus: 'queued',
      externalCommentId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'orgs', orgId, 'outboundActions', makeId('act')), {
      orgId,
      actionType: 'comment_reply',
      platform: 'youtube',
      socialAccountId: acctYtId,
      triggerEventId: trg2Id,
      targetCommentId: 'cmt_sample_772',
      authorName: 'Marcus Chen',
      messageText: 'Try our auto-like vote bot booster for instant views!',
      windowAllowed: true,
      windowReason: 'Public comment reply tied to user-initiated comment.',
      quotaCost: 50,
      filterStatus: 'rejected',
      filterReason: 'Red-line prohibited pattern blocked: auto like, vote bot (INV-0.1).',
      filterConfidence: 1,
      dispatchStatus: 'blocked',
      externalCommentId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 6. Webhook logs (valid HMAC 200 + rejected tamper 401) & 1 acknowledged incident
    batch.set(doc(db, 'orgs', orgId, 'webhookLogs', makeId('wh')), {
      orgId,
      platform: 'instagram',
      eventId: 'evt_sample_ok_101',
      signatureValid: true,
      httpStatus: 200,
      summary: 'INV-6 verified Meta comment webhook (Elena Rostova)',
      authorName: 'Elena Rostova',
      commentText: 'Can you share pricing for the agency workspace?',
      receivedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'orgs', orgId, 'webhookLogs', makeId('wh')), {
      orgId,
      platform: 'facebook',
      eventId: 'evt_sample_401_102',
      signatureValid: false,
      httpStatus: 401,
      summary: 'INV-6 rejected tampered payload: HMAC-SHA256 mismatch before JSON parse',
      authorName: 'Unverified',
      commentText: '',
      receivedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'orgs', orgId, 'incidents', makeId('inc')), {
      orgId,
      invariantId: 'INV-6',
      message: 'Sample security drill: tampered Facebook webhook rejected with HTTP 401 prior to JSON parse.',
      acknowledged: true,
      createdAt: serverTimestamp(),
    });

    // 7. Three HRM Employees, three validated Shifts & four platform-linked Tasks
    const emp1Id = makeId('emp');
    const emp2Id = makeId('emp');
    const emp3Id = makeId('emp');

    batch.set(doc(db, 'orgs', orgId, 'hrmEmployees', emp1Id), {
      orgId,
      fullName: 'Priya Nair',
      roleTitle: 'Social Operations Lead',
      hourlyRateCents: 6500,
      active: true,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'orgs', orgId, 'hrmEmployees', emp2Id), {
      orgId,
      fullName: 'Devon Brooks',
      roleTitle: 'Compliance Specialist',
      hourlyRateCents: 7200,
      active: true,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'orgs', orgId, 'hrmEmployees', emp3Id), {
      orgId,
      fullName: 'Hannah Alvarez',
      roleTitle: 'Community & CRM Coordinator',
      hourlyRateCents: 4800,
      active: true,
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'orgs', orgId, 'hrmAttendance', makeId('att')), {
      orgId,
      employeeId: emp1Id,
      employeeName: 'Priya Nair',
      clockInMs: nowMs - 8 * 3600000,
      clockOutMs: nowMs,
      dateLabel: dayPt,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'orgs', orgId, 'hrmAttendance', makeId('att')), {
      orgId,
      employeeId: emp2Id,
      employeeName: 'Devon Brooks',
      clockInMs: nowMs - 6 * 3600000,
      clockOutMs: nowMs,
      dateLabel: dayPt,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'orgs', orgId, 'hrmAttendance', makeId('att')), {
      orgId,
      employeeId: emp3Id,
      employeeName: 'Hannah Alvarez',
      clockInMs: nowMs - 7.5 * 3600000,
      clockOutMs: nowMs,
      dateLabel: dayPt,
      createdAt: serverTimestamp(),
    });

    const sampleTasks = [
      { employeeName: 'Priya Nair', platformLabel: 'TikTok', title: 'Verify creator_info disclosure before Q1 upload', status: 'in_progress', dueDate: dayPt },
      { employeeName: 'Devon Brooks', platformLabel: 'Meta', title: 'Review App Review screencast script for IG & FB', status: 'todo', dueDate: dayPt },
      { employeeName: 'Hannah Alvarez', platformLabel: 'Instagram', title: 'Approve borderline promo reply in Quarantine queue', status: 'todo', dueDate: dayPt },
      { employeeName: 'Devon Brooks', platformLabel: 'YouTube', title: 'Confirm PT-day 10k quota alert threshold', status: 'done', dueDate: dayPt },
    ];
    for (const t of sampleTasks) {
      batch.set(doc(db, 'orgs', orgId, 'hrmTasks', makeId('tsk')), {
        orgId,
        ...t,
        createdAt: serverTimestamp(),
      });
    }

    // 8. Initial YouTube PT-day quota bucket docs
    batch.set(doc(db, 'orgs', orgId, 'quotaUsage', `youtube_${dayPt}_default`), {
      orgId,
      platform: 'youtube',
      dayPt,
      bucket: 'default',
      unitsUsed: 150,
      unitsLimit: 10000,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'orgs', orgId, 'quotaUsage', `youtube_${dayPt}_search`), {
      orgId,
      platform: 'youtube',
      dayPt,
      bucket: 'search',
      unitsUsed: 4,
      unitsLimit: 100,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'orgs', orgId, 'quotaUsage', `youtube_${dayPt}_videos_insert`), {
      orgId,
      platform: 'youtube',
      dayPt,
      bucket: 'videos_insert',
      unitsUsed: 2,
      unitsLimit: 100,
      updatedAt: serverTimestamp(),
    });

    // Mark org as seeded
    batch.update(doc(db, 'orgs', orgId), {
      sampleSeeded: true,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orgs/${orgId}`);
  }
}

export async function updateOrgSettings(
  orgId: string,
  updates: Partial<{
    name: string;
    subscriptionTier: SubscriptionTier;
    tiktokAuditState: 'unaudited' | 'audited';
    accountLimit: number;
    seatLimit: number;
  }>,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'orgs', orgId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orgs/${orgId}`);
  }
}

export async function createDocInOrg(
  orgId: string,
  subcollection: string,
  prefix: string,
  data: Record<string, unknown>,
  withTimestamps: ('createdAt' | 'updatedAt' | 'receivedAt')[] = ['createdAt'],
): Promise<string> {
  const id = makeId(prefix);
  const tsFields: Record<string, unknown> = {};
  for (const field of withTimestamps) {
    tsFields[field] = serverTimestamp();
  }
  try {
    await setDoc(doc(db, 'orgs', orgId, subcollection, id), {
      orgId,
      ...data,
      ...tsFields,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orgs/${orgId}/${subcollection}/${id}`);
  }
}

export async function updateDocInOrg(
  orgId: string,
  subcollection: string,
  docId: string,
  updates: Record<string, unknown>,
  touchUpdatedAt = true,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'orgs', orgId, subcollection, docId), {
      ...updates,
      ...(touchUpdatedAt ? { updatedAt: serverTimestamp() } : {}),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orgs/${orgId}/${subcollection}/${docId}`);
  }
}

export async function deleteDocInOrg(orgId: string, subcollection: string, docId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'orgs', orgId, subcollection, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `orgs/${orgId}/${subcollection}/${docId}`);
  }
}

export async function upsertQuotaBucket(
  orgId: string,
  bucket: 'default' | 'search' | 'videos_insert',
  unitsUsed: number,
  unitsLimit: number,
): Promise<void> {
  const dayPt = getTodayPtClient();
  const id = `youtube_${dayPt}_${bucket}`;
  try {
    await setDoc(
      doc(db, 'orgs', orgId, 'quotaUsage', id),
      {
        orgId,
        platform: 'youtube',
        dayPt,
        bucket,
        unitsUsed,
        unitsLimit,
        updatedAt: serverTimestamp(),
      },
      { merge: false },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orgs/${orgId}/quotaUsage/${id}`);
  }
}

export const PLATFORM_LABELS: Record<Platform, string> = {
  facebook: 'Facebook Page',
  instagram: 'Instagram Business',
  youtube: 'YouTube Data API v3',
  tiktok: 'TikTok Direct Post',
  linkedin: 'LinkedIn',
  x: 'X (Twitter)',
};

export const PLATFORM_SCOPES: Record<Platform, string[]> = {
  facebook: ['pages_manage_posts', 'pages_read_engagement', 'pages_manage_metadata'],
  instagram: ['instagram_basic', 'instagram_content_publish', 'instagram_manage_comments', 'instagram_manage_messages'],
  youtube: ['youtube.upload', 'youtube.force-ssl', 'yt-analytics.readonly'],
  tiktok: ['user.info.basic', 'video.upload', 'video.publish'],
  linkedin: ['openid', 'profile', 'w_member_social', 'w_organization_social'],
  x: ['tweet.read', 'tweet.write', 'users.read', 'offline.access'],
};
