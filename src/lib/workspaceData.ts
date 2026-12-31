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
    // Encrypt a synthetic sandbox OAuth token via server vault (zero plaintext stored!)
    const vaultRes = await fetch('/api/vault/encrypt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: `oauth_sandbox_${Date.now()}_demo_token` }),
    });
    if (!vaultRes.ok) {
      throw new Error(`Token vault encryption failed (HTTP ${vaultRes.status}).`);
    }
    const vault = (await vaultRes.json()) as {
      accessTokenEnc: string;
      tokenNonce: string;
      tokenAuthTag: string;
      tokenKeyVersion: number;
    };

    const batch = writeBatch(db);
    const dayPt = getTodayPtClient();

    // 1. Sample Social Account (encrypted)
    const acctIgId = makeId('acc_ig');
    batch.set(doc(db, 'orgs', orgId, 'socialAccounts', acctIgId), {
      orgId,
      platform: 'instagram',
      externalAccountId: 'ig_biz_178414001234',
      displayName: '@northstar.studio',
      accessTokenEnc: vault.accessTokenEnc,
      tokenNonce: vault.tokenNonce,
      tokenAuthTag: vault.tokenAuthTag,
      tokenKeyVersion: vault.tokenKeyVersion,
      scopes: ['instagram_basic', 'instagram_content_publish', 'instagram_manage_comments', 'instagram_manage_messages'],
      status: 'active',
      connectionMode: 'oauth_sandbox',
      createdBy: uid,
      createdAt: serverTimestamp(),
    });

    // 2. Sample Automation Rule
    const ruleId = makeId('rule');
    batch.set(doc(db, 'orgs', orgId, 'automationRules', ruleId), {
      orgId,
      name: 'Pricing Inquiry Private Reply',
      platform: 'instagram',
      triggerType: 'comment_keyword',
      keywords: ['pricing', 'quote', 'plans'],
      actionType: 'private_reply',
      replyTemplate: 'Thanks for asking about pricing! Here is our agency workspace tier summary.',
      enabled: true,
      createdBy: uid,
      createdAt: serverTimestamp(),
    });

    // 3. Sample Scheduled Post (pending_client for Portal)
    const postId = makeId('post');
    batch.set(doc(db, 'orgs', orgId, 'scheduledPosts', postId), {
      orgId,
      socialAccountId: acctIgId,
      platform: 'instagram',
      accountName: '@northstar.studio',
      content: 'How our team structures compliant content calendars across Meta, YouTube, and TikTok without risking account health.',
      publishAt: `${dayPt}T16:00`,
      approvalStatus: 'pending_client',
      tiktokPrivacy: 'NONE',
      watermarkFreeConfirmed: true,
      externalPostId: '',
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 4. Sample CRM Contact & Deal
    const contactId = makeId('cnt');
    const triggerId = makeId('trg');
    batch.set(doc(db, 'orgs', orgId, 'crmContacts', contactId), {
      orgId,
      platform: 'instagram',
      externalUserId: 'ig_usr_88412',
      displayName: 'Elena Rostova',
      source: 'comment_trigger',
      triggerEventId: triggerId,
      lastMessage: 'Can you share pricing for the agency workspace?',
      createdAt: serverTimestamp(),
    });

    const dealId = makeId('deal');
    batch.set(doc(db, 'orgs', orgId, 'crmDeals', dealId), {
      orgId,
      contactId,
      contactName: 'Elena Rostova',
      title: 'Northstar Q1 Retainer',
      stage: 'proposal',
      valueCents: 450000,
      updatedAt: serverTimestamp(),
    });

    // 5. Sample Quarantined Outbound Action (ready for human review!)
    const quarantinedId = makeId('act');
    batch.set(doc(db, 'orgs', orgId, 'outboundActions', quarantinedId), {
      orgId,
      actionType: 'comment_reply',
      platform: 'instagram',
      socialAccountId: acctIgId,
      triggerEventId: triggerId,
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

    // 6. Sample HRM Employee, Shift & Task
    const empId = makeId('emp');
    batch.set(doc(db, 'orgs', orgId, 'hrmEmployees', empId), {
      orgId,
      fullName: 'Priya Nair',
      roleTitle: 'Social Operations Lead',
      hourlyRateCents: 6500,
      active: true,
      createdAt: serverTimestamp(),
    });

    const nowMs = Date.now();
    batch.set(doc(db, 'orgs', orgId, 'hrmAttendance', makeId('att')), {
      orgId,
      employeeId: empId,
      employeeName: 'Priya Nair',
      clockInMs: nowMs - 8 * 3600000,
      clockOutMs: nowMs,
      dateLabel: dayPt,
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'orgs', orgId, 'hrmTasks', makeId('tsk')), {
      orgId,
      employeeName: 'Priya Nair',
      platformLabel: 'TikTok',
      title: 'Verify creator_info disclosure before Q1 upload',
      status: 'in_progress',
      dueDate: dayPt,
      createdAt: serverTimestamp(),
    });

    // 7. Initial YouTube PT-day quota bucket docs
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
