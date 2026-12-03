import {
  ScopeForbiddenDomainException,
  ValidationDomainException,
} from '../errors/domain.exceptions';
import type { BankingStream, ChildSegment, EopPortfolio } from './hierarchy-policy';

export const ROLE_CODES = [
  'GE_RETAIL',
  'RBH_RETAIL',
  'RBH_SME',
  'AREA_HEAD',
  'CLUSTER_MANAGER',
  'HUB_MANAGER',
  'BRANCH',
] as const;

export type RoleCode = (typeof ROLE_CODES)[number];

export type LockedPortfolioCode = 'RETAIL' | 'SME' | null;

const ROLE_ALIASES: Readonly<Record<string, RoleCode>> = {
  GE_RETAIL: 'GE_RETAIL',
  GE: 'GE_RETAIL',
  RBH_RETAIL: 'RBH_RETAIL',
  RBH_SME: 'RBH_SME',
  AREA_HEAD: 'AREA_HEAD',
  AH: 'AREA_HEAD',
  CLUSTER_MANAGER: 'CLUSTER_MANAGER',
  CM: 'CLUSTER_MANAGER',
  HUB_MANAGER: 'HUB_MANAGER',
  HM: 'HUB_MANAGER',
  BRANCH: 'BRANCH',
};

const DEFAULT_PERSON_BY_ROLE: Readonly<Record<RoleCode, string>> = {
  GE_RETAIL: 'Head Office',
  RBH_RETAIL: 'Wasif Tanwir',
  RBH_SME: 'Nouman Mughal',
  AREA_HEAD: 'Soorat Khan',
  CLUSTER_MANAGER: 'Muhammad Aamir Meraj',
  HUB_MANAGER: 'Tariq Mehmood',
  BRANCH: 'IBB - Quetta',
};

const ROLE_DISPLAY_LABELS: Readonly<Record<RoleCode, string>> = {
  GE_RETAIL: 'GE Retail',
  RBH_RETAIL: 'RBH (Retail)',
  RBH_SME: 'RBH (SME)',
  AREA_HEAD: 'Area Head',
  CLUSTER_MANAGER: 'Cluster Manager',
  HUB_MANAGER: 'Hub Manager',
  BRANCH: 'Branch',
};

const LOCKED_PORTFOLIO_BY_ROLE: Readonly<Record<RoleCode, LockedPortfolioCode>> = {
  GE_RETAIL: null,
  RBH_RETAIL: 'RETAIL',
  RBH_SME: 'SME',
  AREA_HEAD: 'RETAIL',
  CLUSTER_MANAGER: 'RETAIL',
  HUB_MANAGER: 'SME',
  BRANCH: null,
};

export function parseChildSegment(raw: string, fieldName = 'x-dev-segment'): ChildSegment {
  const normalized = raw.trim().toUpperCase();
  if (normalized === 'RETAIL' || normalized === 'SME') {
    return normalized;
  }
  throw new ValidationDomainException(
    `Invalid ${fieldName} "${raw}". Allowed values: RETAIL, SME.`,
    { field: fieldName, received: raw },
  );
}

export class UserRoleScope {
  readonly role: RoleCode;
  readonly roleCode: RoleCode;
  readonly personName: string;
  readonly person: string;
  readonly anchorId: string;
  readonly label: string;
  readonly lockedPortfolio: LockedPortfolioCode;
  readonly isWholeBook: boolean;
  readonly isWholeBookLogin: boolean;
  readonly token: string;

  private constructor(params: {
    readonly role: RoleCode;
    readonly person: string;
    readonly anchorId: string;
    readonly lockedPortfolio: LockedPortfolioCode;
    readonly isWholeBook: boolean;
    readonly token: string;
  }) {
    this.role = params.role;
    this.roleCode = params.role;
    this.personName = params.person;
    this.person = params.person;
    this.anchorId = params.anchorId;
    this.label = ROLE_DISPLAY_LABELS[params.role];
    this.lockedPortfolio = params.lockedPortfolio;
    this.isWholeBook = params.isWholeBook;
    this.isWholeBookLogin = params.isWholeBook;
    this.token = params.token;
    Object.freeze(this);
  }

  static geRetail(token = 'dev-token', person?: string): UserRoleScope {
    const resolvedPerson = person?.trim() || DEFAULT_PERSON_BY_ROLE.GE_RETAIL;
    return new UserRoleScope({
      role: 'GE_RETAIL',
      person: resolvedPerson,
      anchorId: '',
      lockedPortfolio: null,
      isWholeBook: true,
      token,
    });
  }

  static fromRaw(
    rawRole?: string,
    rawPerson?: string,
    token = 'dev-token',
    rawSegment?: string,
  ): UserRoleScope {
    const normalizedKey = rawRole
      ?.trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    const cleanSegmentRaw = rawSegment?.trim();
    const parsedSegment = cleanSegmentRaw
      ? parseChildSegment(cleanSegmentRaw, 'x-dev-segment')
      : undefined;

    if (!normalizedKey) {
      return UserRoleScope.geRetail(token, rawPerson);
    }

    const roleCode = ROLE_ALIASES[normalizedKey];
    if (!roleCode) {
      throw new ValidationDomainException(
        `Invalid x-dev-role "${rawRole}". Expected one of: ${ROLE_CODES.join(', ')}.`,
      );
    }

    const fixedLocked = LOCKED_PORTFOLIO_BY_ROLE[roleCode];
    if (parsedSegment && roleCode !== 'BRANCH' && fixedLocked && parsedSegment !== fixedLocked) {
      throw new ValidationDomainException(
        `x-dev-segment "${parsedSegment}" conflicts with role ${roleCode}, which is locked to ${fixedLocked}.`,
        { field: 'x-dev-segment', role: roleCode, expected_segment: fixedLocked },
      );
    }

    const person = rawPerson?.trim() || DEFAULT_PERSON_BY_ROLE[roleCode];
    const lockedPortfolio: LockedPortfolioCode =
      roleCode === 'BRANCH' ? (parsedSegment ?? null) : fixedLocked;

    return new UserRoleScope({
      role: roleCode,
      person,
      anchorId: roleCode === 'GE_RETAIL' ? '' : person,
      lockedPortfolio,
      isWholeBook: roleCode === 'GE_RETAIL',
      token,
    });
  }

  get isRetailOnly(): boolean {
    return this.lockedPortfolio === 'RETAIL';
  }

  get isSmeOnly(): boolean {
    return this.lockedPortfolio === 'SME';
  }

  get isBelowRbh(): boolean {
    return (
      this.role === 'AREA_HEAD' ||
      this.role === 'CLUSTER_MANAGER' ||
      this.role === 'HUB_MANAGER' ||
      this.role === 'BRANCH'
    );
  }

  get shareSuffix(): string {
    if (this.isWholeBook || this.personName.length === 0) {
      return '';
    }
    return ` · ${this.personName}\u2019s share`;
  }

  showsWholeBookNtbFigures(params: {
    readonly pathLength: number;
    readonly stream: BankingStream;
  }): boolean {
    return this.isWholeBook && params.pathLength === 0 && params.stream === 'BOTH';
  }

  resolveEopPortfolio(requested?: EopPortfolio | null): EopPortfolio {
    if (this.isWholeBook) {
      return requested ?? 'ALL';
    }
    const locked = this.lockedPortfolio ?? 'RETAIL';
    if (requested && requested !== locked) {
      throw new ScopeForbiddenDomainException(
        `Role ${this.role} is restricted to the ${locked} portfolio and cannot access ${requested}.`,
        { role: this.role, locked_portfolio: locked, requested_portfolio: requested },
      );
    }
    return locked;
  }

  eopStartDepth(segment: ChildSegment): number {
    switch (this.role) {
      case 'GE_RETAIL':
        return 0;
      case 'RBH_RETAIL':
      case 'RBH_SME':
        return 1;
      case 'AREA_HEAD':
        return 2;
      case 'CLUSTER_MANAGER':
        return 3;
      case 'HUB_MANAGER':
        return 2;
      case 'BRANCH':
        return segment === 'SME' ? 2 : 3;
    }
  }
}

export { UserRoleScope as RoleScope };
