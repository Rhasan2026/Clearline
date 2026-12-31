import type { SubscriptionTier } from '../lib/types';

export interface BillingPlan {
  id: SubscriptionTier;
  name: string;
  audience: string;
  priceMonthly: string;
  accountLimit: number;
  seatLimit: number;
  description: string;
  features: string[];
}

// INV-0.3: Software subscription & seat metadata only — zero engagement quantities.
export const BILLING_PLANS: BillingPlan[] = [
  {
    id: 'trial',
    name: 'Trial Workspace',
    audience: 'For solo evaluation',
    priceMonthly: '$0',
    accountLimit: 1,
    seatLimit: 1,
    description: 'Single connected social account and one agency seat for compliance verification.',
    features: [
      '1 connected social account cap',
      '1 workspace seat',
      'Full HMAC webhook & filter chain',
      'Client approval portal preview',
    ],
  },
  {
    id: 'agency',
    name: 'SMM Workspace — Agency Plan',
    audience: 'For growing agencies',
    priceMonthly: '$149',
    accountLimit: 25,
    seatLimit: 10,
    description: 'Multi-brand agency workspace with unified inbox, CRM pipeline, and HRM module.',
    features: [
      'Up to 25 connected social accounts',
      '10 workspace seats included',
      'Keyword automation & Private Reply guard',
      'HRM attendance & payroll CSV export',
    ],
  },
  {
    id: 'enterprise',
    name: 'Enterprise Compliance Plan',
    audience: 'For regulated multi-region teams',
    priceMonthly: 'Custom',
    accountLimit: 250,
    seatLimit: 100,
    description: 'Dedicated tenant infrastructure, custom retention policies, and audit export support.',
    features: [
      'Up to 250 connected social accounts',
      '100 workspace seats included',
      '90-day outbound action retention exports',
      'Dedicated App Review readiness support',
    ],
  },
];

export const BILLING_ADDONS = [
  {
    name: 'Inbox Seat — Monthly',
    price: '$29 / seat',
    description: 'Additional authenticated operator seat with role-based permissions.',
  },
  {
    name: 'HRM Module Add-on',
    price: '$49 / workspace',
    description: 'Employee directory, shift attendance tracking, and payroll export reporting.',
  },
];
